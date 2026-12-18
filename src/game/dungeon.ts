import { Rng } from '../core/math';
import type { Region } from './data';

export type RoomKind = 'start' | 'combat' | 'elite' | 'treasure' | 'shop' | 'boss';
export type Dir = 'n' | 's' | 'e' | 'w';
export const DIRS: Dir[] = ['n', 's', 'e', 'w'];
export const OPP: Record<Dir, Dir> = { n: 's', s: 'n', e: 'w', w: 'e' };
const DV: Record<Dir, [number, number]> = { n: [0, -1], s: [0, 1], e: [1, 0], w: [-1, 0] };

export const TILE = 32;

export interface PropPlace {
  frame: string;
  x: number;
  y: number;
  r: number; // collider radius (0 = walkable)
  kind: 'solid' | 'break' | 'light' | 'decor';
  hp?: number;
  flip?: boolean;
  gone?: boolean;
}

export interface RoomNode {
  id: number;
  gx: number;
  gy: number;
  kind: RoomKind;
  doors: Partial<Record<Dir, number>>;
  dist: number;
  visited: boolean;
  seen: boolean;
  cleared: boolean;
  cols: number;
  rows: number;
  floor: Uint8Array; // floor variant per tile
  props: PropPlace[];
  /** persisted loot left on the floor when leaving */
  loot: { type: string; x: number; y: number; data?: unknown }[];
  chestOpened: boolean;
  shopSold: boolean[];
  waves: number;
}

export interface Floor {
  region: Region;
  rooms: RoomNode[];
  start: number;
  boss: number;
}

const SIZES: Record<RoomKind, [number, number][]> = {
  start: [[13, 9]],
  combat: [[15, 11], [17, 11], [17, 13], [19, 13], [15, 13]],
  elite: [[17, 13], [19, 13]],
  treasure: [[11, 9]],
  shop: [[13, 9]],
  boss: [[21, 15]],
};

export function generateFloor(region: Region, rng: Rng): Floor {
  const target = 8 + Math.min(2, region.index);
  let cells: [number, number][] = [];
  for (let attempt = 0; attempt < 200; attempt++) {
    cells = [[0, 0]];
    const set = new Set(['0,0']);
    let guard = 0;
    while (cells.length < target && guard++ < 500) {
      const [cx, cy] = rng.pick(cells);
      const d = rng.pick(DIRS);
      const nx = cx + DV[d][0];
      const ny = cy + DV[d][1];
      const k = `${nx},${ny}`;
      if (set.has(k) || Math.abs(nx) > 3 || Math.abs(ny) > 3) continue;
      // avoid dense blobs: at most 2 existing neighbours
      let nb = 0;
      for (const dd of DIRS) if (set.has(`${nx + DV[dd][0]},${ny + DV[dd][1]}`)) nb++;
      if (nb > 1 && rng.chance(0.75)) continue;
      set.add(k);
      cells.push([nx, ny]);
    }
    // need at least 3 dead ends for boss/shop/treasure
    const ends = cells.filter(([x, y]) => DIRS.filter((d) => set.has(`${x + DV[d][0]},${y + DV[d][1]}`)).length === 1);
    if (cells.length >= target && ends.length >= 3) break;
  }
  const index = new Map(cells.map(([x, y], i) => [`${x},${y}`, i]));
  const rooms: RoomNode[] = cells.map(([gx, gy], id) => ({
    id, gx, gy, kind: 'combat', doors: {}, dist: 0, visited: false, seen: false, cleared: false,
    cols: 0, rows: 0, floor: new Uint8Array(0), props: [], loot: [], chestOpened: false, shopSold: [], waves: 2,
  }));
  for (const r of rooms) {
    for (const d of DIRS) {
      const j = index.get(`${r.gx + DV[d][0]},${r.gy + DV[d][1]}`);
      if (j !== undefined) r.doors[d] = j;
    }
  }
  // BFS distances from start
  const start = 0;
  const q = [start];
  const seen = new Set([start]);
  while (q.length) {
    const c = q.shift()!;
    for (const d of DIRS) {
      const n = rooms[c].doors[d];
      if (n !== undefined && !seen.has(n)) {
        seen.add(n);
        rooms[n].dist = rooms[c].dist + 1;
        q.push(n);
      }
    }
  }
  const leaves = rooms.filter((r) => r.id !== start && Object.keys(r.doors).length === 1).sort((a, b) => b.dist - a.dist);
  const boss = leaves[0] ?? rooms.slice().sort((a, b) => b.dist - a.dist)[0];
  boss.kind = 'boss';
  rooms[start].kind = 'start';
  const rest = leaves.filter((r) => r !== boss);
  if (rest[0]) rest[0].kind = 'treasure';
  if (rest[1]) rest[1].kind = 'shop';
  const combats = rooms.filter((r) => r.kind === 'combat' && r.dist >= 2);
  if (combats.length) rng.pick(combats).kind = 'elite';
  for (const r of rooms) layoutRoom(r, region, rng);
  rooms[start].visited = rooms[start].seen = rooms[start].cleared = true;
  return { region, rooms, start, boss: boss.id };
}

function layoutRoom(r: RoomNode, region: Region, rng: Rng) {
  const [cols, rows] = rng.pick(SIZES[r.kind]);
  r.cols = cols;
  r.rows = rows;
  r.floor = new Uint8Array(cols * rows);
  for (let i = 0; i < r.floor.length; i++) r.floor[i] = rng.weighted([[0, 5], [1, 3], [2, 3], [3, 2], [4, 1], [5, 1]]);
  r.waves = r.kind === 'elite' ? 1 : r.kind === 'combat' ? (rng.chance(0.3 + region.index * 0.1) ? 3 : 2) : 0;
  if (r.kind === 'start' || r.kind === 'combat' || r.kind === 'elite') r.cleared = r.kind === 'start';
  else r.cleared = r.kind !== 'boss';
  const W = cols * TILE;
  const H = rows * TILE;
  const blocked: [number, number, number][] = []; // x,y,r keep-out circles
  // keep door lanes and centre open
  const lane = (x: number, y: number) => blocked.push([x, y, 46]);
  for (let t = 0; t <= 1; t += 0.12) {
    if (r.doors.n !== undefined) lane(W / 2, t * H / 2);
    if (r.doors.s !== undefined) lane(W / 2, H - t * H / 2);
    if (r.doors.w !== undefined) lane(t * W / 2, H / 2);
    if (r.doors.e !== undefined) lane(W - t * W / 2, H / 2);
  }
  blocked.push([W / 2, H / 2, r.kind === 'boss' ? 140 : 64]);
  const free = (x: number, y: number, rad: number) => {
    if (x < rad + 8 || y < rad + 14 || x > W - rad - 8 || y > H - rad - 6) return false;
    for (const [bx, by, br] of blocked) if (Math.hypot(bx - x, by - y) < br + rad) return false;
    for (const p of r.props) if (p.r > 0 && Math.hypot(p.x - x, p.y - y) < p.r + rad + 10) return false;
    return true;
  };
  const place = (frame: string, kind: PropPlace['kind'], rad: number, tries = 30) => {
    for (let i = 0; i < tries; i++) {
      const x = rng.range(24, W - 24);
      const y = rng.range(30, H - 16);
      if (free(x, y, rad)) {
        r.props.push({ frame, x, y, r: kind === 'decor' ? 0 : rad, kind, hp: kind === 'break' ? 3 : undefined, flip: rng.chance(0.5) });
        return true;
      }
    }
    return false;
  };
  // decals first (walkable)
  const decals = Math.floor((cols * rows) / 14);
  for (let i = 0; i < decals; i++) {
    r.props.push({ frame: rng.pick(region.decor), x: rng.range(16, W - 16), y: rng.range(16, H - 8), r: 0, kind: 'decor', flip: rng.chance(0.5) });
  }
  // wall lights along the top wall
  const nLights = r.kind === 'boss' ? 4 : 2;
  for (let i = 0; i < nLights; i++) {
    const fx = ((i + 0.5) / nLights) * W + rng.range(-20, 20);
    if (Math.abs(fx - W / 2) < 50) continue;
    r.props.push({ frame: rng.pick(region.lights), x: fx, y: 22, r: 9, kind: 'light' });
  }
  if (r.kind === 'shop' || r.kind === 'treasure' || r.kind === 'start') return;
  const symmetric = rng.chance(0.45);
  const nSolid = r.kind === 'boss' ? 4 : rng.int(3, 6);
  if (symmetric) {
    const frame = rng.pick(region.obstacles);
    const ox = rng.range(W * 0.2, W * 0.32);
    const oy = rng.range(H * 0.25, H * 0.34);
    for (const [sx, sy] of [[-1, -1], [1, -1], [-1, 1], [1, 1]]) {
      const x = W / 2 + sx * ox;
      const y = H / 2 + sy * oy;
      if (free(x, y, 14)) r.props.push({ frame, x, y, r: 14, kind: 'solid', flip: sx > 0 });
    }
  } else {
    for (let i = 0; i < nSolid; i++) place(rng.pick(region.obstacles), 'solid', 14);
  }
  const nBreak = rng.int(1, 4);
  for (let i = 0; i < nBreak; i++) place(rng.pick(region.breakables), 'break', 10);
}
