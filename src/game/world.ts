// The game world: hub village and dungeon floors, combat, pickups, scripts
// (boss intros, sword evolution, death) and the full render pipeline.

import type { Frame, PostFX, Renderer, Tex } from '../core/gl';
import type { Assets } from '../core/assets';
import type { Input } from '../core/input';
import { audio, type Sfx } from '../core/audio';
import { Rng, TAU, clamp, damp, dist, angleDiff, lerp, easeOutCubic } from '../core/math';
import { REGIONS, SWORDS, MOBS, BOSSES, SHOP_ITEMS, SLOTS, EQUIP_NAMES, TIER_COLOR, equipBonus, type Region, type Stats, type Equip, type Slot, type SwordDef } from './data';
import { generateFloor, TILE, type Floor, type RoomNode, type Dir, type PropPlace, type RoomKind } from './dungeon';
import { Particles, TextSprites, makeShadowTex } from './fx';
import { updateEnemy, enemyFrame } from './enemy';
import { makeBoss, updateBoss, bossFrame, type Boss } from './boss';
import { disc, ring, sector, crescent, beam } from './draw';
import { BOSS_LINES, EVOLVE_LINES, HUB_FIRST, FIRST_DEATH, TALKS, DEATH_TIPS, type Line } from './story';
import { writeSave, type SaveData } from './save';
import type { UI } from '../ui/ui';
import type { Player, Enemy, Bullet, Tele, Pickup, PropInst, Npc, RunState, RGB, PickupKind } from './types';

type Step = number | 'ui';
type Script = Generator<Step, void, void>;

interface Ghost { f: Frame; x: number; y: number; sx: number; t: number; max: number; c: RGB; a: number }
interface Slash { x: number; y: number; a0: number; a1: number; rad: number; width: number; t: number; dur: number; c: RGB; follow: boolean }
interface Shock { x: number; y: number; t: number; dur: number; s: number }
interface Beam { x: number; y: number; ang: number; len: number; w: number; t: number; dur: number; c: RGB }
interface Interact { label: string; x: number; y: number; act: () => void }

const PSPEED = 118;
const DASH_SPEED = 430;
const DASH_T = 0.16;
const DASH_IF = 0.26;
const DASH_CD = 0.62;
const DOOR = 46; // half width of a door gap
const SKILL_COST = 100;
const VILLAGE = { cols: 23, rows: 13 };

const HUB_AMBIENT: RGB = [0.5, 0.48, 0.62];

export class World {
  rng = new Rng();
  parts = new Particles();
  text: TextSprites;
  shadow: Tex;
  time = 0;
  real = 0;
  mode: 'hub' | 'run' = 'hub';
  regionIndex = 0;
  region: Region = REGIONS[0];
  tileset = 'village';
  floor: Floor | null = null;
  room!: RoomNode;
  W = 0;
  H = 0;
  player!: Player;
  run!: RunState;
  stats!: Stats;
  enemies: Enemy[] = [];
  boss: Boss | null = null;
  bullets: Bullet[] = [];
  pickups: Pickup[] = [];
  props: PropInst[] = [];
  teles: Tele[] = [];
  npcs: Npc[] = [];
  ghosts: Ghost[] = [];
  slashes: Slash[] = [];
  shocks: Shock[] = [];
  beams: Beam[] = [];
  shopStock = new Map<number, string[]>();
  locked = false;
  wavesLeft = 0;
  waveT = -1;
  cam = { x: 0, y: 0, sx: 0, sy: 0 };
  trauma = 0;
  hitstop = 0;
  slow = { t: 0, k: 1 };
  flashFx: [number, number, number, number] = [1, 1, 1, 0];
  hurtFx = 0;
  fade = 1;
  fadeTarget = 0;
  fadeSpeed = 2.5;
  fadeColor = 0; // 0 black, 1 white
  desat = 0;
  cine = false;
  transit: { dir: Dir; t: number; done: boolean } | null = null;
  private script: Script | null = null;
  private scriptWait = 0;
  private scriptUi = false;
  interact: Interact | null = null;
  god = false;
  ambientAcc = 0;
  fireT = 0;
  onEnding: () => void = () => {};
  onTitle: () => void = () => {};
  private healHits = 0;
  private stepAcc = 0;
  private emberPitch = 0;
  private emberPitchT = 0;
  private lastDeflect = 0;
  private pendingBark: { at: number; who: Line['who']; text: string; boss: Boss } | null = null;

  constructor(public r: Renderer, public a: Assets, public input: Input, public ui: UI, public save: SaveData) {
    this.text = new TextSprites(r);
    this.shadow = makeShadowTex(r);
    this.run = this.newRun();
    this.computeStats();
    this.player = this.newPlayer();
  }

  get sword(): SwordDef {
    return SWORDS[this.run.stage];
  }

  // ------------------------------------------------------------ state setup
  newRun(): RunState {
    return {
      stage: 0, equips: {}, embers: 0, gems: 0, potions: 1 + (this.save.upgrades.flask ?? 0), kills: 0, time: 0,
      bonusHp: 0, phoenixUsed: false, combo: 0, comboT: 0, bestCombo: 0, hits: 0, region: 0,
    };
  }

  newPlayer(): Player {
    return {
      x: 0, y: 0, r: 8, vx: 0, vy: 0, face: 1, aim: 0, hp: this.stats.maxHp, shield: this.stats.maxShield, energy: 0,
      inv: 0, dashT: 0, dashCd: 0, dashX: 1, dashY: 0, swingT: 9, swingCd: 0, swingFrom: 0, swingTo: 0, swingSide: 1, swingId: 0,
      walkT: 0, hurtT: 0, skillT: 0, sinceHit: 9, shieldAcc: 0, alive: true, pose: '', ghostT: 0, stepT: 0,
    };
  }

  computeStats() {
    const u = (id: string) => this.save.upgrades[id] ?? 0;
    const s: Stats = {
      maxHp: 6 + u('heart') + (this.run?.bonusHp ?? 0),
      maxShield: 2 + u('ward'),
      maxEnergy: 100 + 20 * u('ember'),
      speed: 1 + 0.05 * u('stride'),
      atkSpeed: 1,
      dmg: 1 + 0.1 * u('whet'),
      crit: 0.05,
      critDmg: 1.8,
      dodge: 0,
      dashCd: 1,
      lifesteal: 0,
      shadowCape: false,
      phoenix: u('phoenix') > 0,
      shieldRegen: 2.2,
      dropRate: 1 + 0.15 * u('luck'),
    };
    const rec = s as unknown as Record<string, number | boolean>;
    for (const slot of SLOTS) {
      const e = this.run?.equips[slot];
      if (!e) continue;
      const b = equipBonus(e) as Record<string, number | boolean | string>;
      for (const [k, v] of Object.entries(b)) {
        if (k === 'label') continue;
        if (typeof v === 'number') rec[k] = (rec[k] as number) + v;
        else if (v === true) rec[k] = true;
      }
    }
    s.shieldRegen = Math.max(0.8, s.shieldRegen);
    s.dashCd = Math.max(0.5, s.dashCd);
    this.stats = s;
    if (this.player) {
      this.player.hp = Math.min(this.player.hp, s.maxHp);
      this.player.shield = Math.min(this.player.shield, s.maxShield);
      this.player.energy = Math.min(this.player.energy, s.maxEnergy);
    }
  }

  private clearRoomState() {
    this.enemies = [];
    this.boss = null;
    this.bullets = [];
    this.teles = [];
    this.ghosts = [];
    this.slashes = [];
    this.shocks = [];
    this.beams = [];
    this.npcs = [];
    this.pickups = [];
    this.parts.list.length = 0;
    this.parts.texts.length = 0;
    this.locked = false;
    this.wavesLeft = 0;
    this.waveT = -1;
    this.ui.boss(null);
  }

  // ------------------------------------------------------------ hub
  goHub(reason: 'boot' | 'death' | 'quit' | 'clear') {
    this.mode = 'hub';
    this.floor = null;
    this.run = this.newRun();
    this.computeStats();
    this.player = this.newPlayer();
    this.region = REGIONS[0];
    this.regionIndex = 0;
    this.tileset = 'village';
    this.room = this.makeVillage();
    this.W = this.room.cols * TILE;
    this.H = this.room.rows * TILE;
    this.clearRoomState();
    this.props = this.room.props.map((p) => this.propInst(p));
    const st = this.save.story;
    this.npcs.push({ id: 'hamel', x: 176, y: 176, face: -1, t: 0, r: 10, talkT: 0 });
    this.npcs.push({ id: 'pipi', x: 548, y: 182, face: -1, t: 1, r: 10, talkT: 0 });
    if (st.deaths >= 1 || st.cleared) this.npcs.push({ id: 'eiren', x: 420, y: 246, face: -1, t: 2, r: 8, spirit: true, talkT: 0 });
    this.player.x = this.W / 2 - 58;
    this.player.y = 286;
    this.player.face = 1;
    this.player.aim = -Math.PI / 2;
    this.cine = false;
    this.desat = 0;
    this.slow.t = 0;
    this.snapCamera();
    this.fade = 1;
    this.fadeColor = reason === 'clear' ? 1 : 0;
    this.fadeTarget = 0;
    this.fadeSpeed = 1.4;
    audio.music('hub');
    this.ui.showHud(true);
    this.ui.minimap(null, 0);
    this.ui.banner('등불마을', reason === 'death' ? '화톳불 곁에서 눈을 떴다' : '마지막 등불이 남은 곳');
    this.play(this.hubArrive(reason));
  }

  private *hubArrive(reason: string): Script {
    const st = this.save.story;
    yield 0.9;
    if (!st.seen.includes('hub_first')) {
      st.seen.push('hub_first');
      writeSave(this.save);
      this.ui.say(HUB_FIRST);
      yield 'ui';
    } else if (reason === 'death' && !st.seen.includes('first_death')) {
      st.seen.push('first_death');
      writeSave(this.save);
      this.ui.say(FIRST_DEATH);
      yield 'ui';
    }
  }

  private makeVillage(): RoomNode {
    const { cols, rows } = VILLAGE;
    const floor = new Uint8Array(cols * rows);
    for (let i = 0; i < floor.length; i++) floor[i] = this.rng.weighted([[0, 6], [1, 3], [2, 2], [3, 2], [4, 1], [5, 1]]);
    const P = (frame: string, x: number, y: number, r: number, kind: PropPlace['kind'] = 'solid', flip = false): PropPlace => ({ frame, x, y, r, kind, flip });
    const props: PropPlace[] = [
      P('village.forge', 118, 150, 30),
      P('village.barrels', 66, 238, 18),
      P('village.wagon', 612, 156, 32, 'solid', true),
      P('village.board', 262, 52, 18),
      P('village.shrine', 478, 58, 22),
      P('village.well', 640, 330, 24),
      P('village.bench', 470, 356, 18),
      P('village.lamp', 236, 236, 6, 'light'),
      P('village.lamp', 504, 236, 6, 'light'),
      P('village.lamp', 110, 352, 6, 'light'),
      P('village.lamp', 600, 30, 6, 'light'),
      P('village.barrels', 690, 240, 18, 'solid', true),
    ];
    for (let i = 0; i < 16; i++) {
      const x = this.rng.range(30, cols * TILE - 30);
      const y = this.rng.range(80, rows * TILE - 20);
      if (Math.abs(x - 368) < 70 && Math.abs(y - 250) < 50) continue;
      props.unshift({ frame: `village.decal${this.rng.int(0, 5)}`, x, y, r: 0, kind: 'decor', flip: this.rng.chance(0.5) });
    }
    return {
      id: -1, gx: 0, gy: 0, kind: 'start', doors: {}, dist: 0, visited: true, seen: true, cleared: true, cols, rows, floor, props,
      loot: [], chestOpened: false, shopSold: [], waves: 0,
    };
  }

  startRun() {
    this.save.stats.runs++;
    writeSave(this.save);
    this.run = this.newRun();
    this.computeStats();
    const keep = { x: this.player.x, y: this.player.y };
    this.player = this.newPlayer();
    this.player.x = keep.x;
    this.player.y = keep.y;
    this.startRegion(0);
  }

  private startRegion(i: number) {
    this.mode = 'run';
    this.regionIndex = i;
    this.region = REGIONS[i];
    this.tileset = this.region.id;
    this.run.region = i;
    this.floor = generateFloor(this.region, this.rng);
    this.shopStock.clear();
    const st = this.save.story;
    if (i > st.furthest) st.furthest = i;
    if (i > this.save.stats.bestRegion) this.save.stats.bestRegion = i;
    writeSave(this.save);
    this.room = undefined as unknown as RoomNode;
    this.enterRoom(this.floor.start, null);
    audio.music(this.region.music);
    this.ui.banner(this.region.name, this.region.sub);
    this.fade = 1;
    this.fadeColor = 0;
    this.fadeTarget = 0;
    this.fadeSpeed = 1.6;
  }

  // ------------------------------------------------------------ rooms
  private propInst(p: PropPlace): PropInst {
    // collider follows the art: wide props get wider feet
    if (p.kind === 'solid' || p.kind === 'break') {
      const f = this.a.f(p.frame);
      p.r = clamp(Math.round(f.w * 0.3), 7, 26);
    }
    return { p, hp: p.hp ?? 0, flash: 0, wob: 0, dead: false };
  }

  private enterRoom(id: number, via: Dir | null) {
    const fl = this.floor!;
    const prev = this.room;
    if (prev) {
      for (const k of this.pickups) if (!k.dead && (k.kind === 'ember' || k.kind === 'gem')) this.collect(k);
      prev.loot = this.pickups
        .filter((k) => !k.dead && k.kind !== 'ember' && k.kind !== 'gem' && k.kind !== 'shop' && k.kind !== 'portal' && !(k.kind === 'goldchest'))
        .map((k) => ({ type: k.kind, x: k.x, y: k.y, data: { equip: k.equip, opened: k.opened, value: k.value } }));
    }
    const room = fl.rooms[id];
    this.room = room;
    room.visited = true;
    room.seen = true;
    for (const d of Object.keys(room.doors) as Dir[]) fl.rooms[room.doors[d]!].seen = true;
    this.W = room.cols * TILE;
    this.H = room.rows * TILE;
    this.clearRoomState();
    this.props = room.props.filter((p) => !p.gone).map((p) => this.propInst(p));
    for (const l of room.loot) {
      const data = (l.data ?? {}) as { equip?: Equip; opened?: boolean; value?: number };
      this.pickups.push(this.mkPickup(l.type as PickupKind, l.x, l.y, { equip: data.equip, opened: data.opened, value: data.value ?? 1, settle: true }));
    }
    room.loot = [];
    const p = this.player;
    const W = this.W, H = this.H;
    if (via === 'n') { p.x = W / 2; p.y = H - 22; }
    else if (via === 's') { p.x = W / 2; p.y = 30; }
    else if (via === 'e') { p.x = 24; p.y = H / 2 + 6; }
    else if (via === 'w') { p.x = W - 24; p.y = H / 2 + 6; }
    else { p.x = W / 2; p.y = H / 2 + 30; }
    p.dashT = 0;
    if (room.kind === 'shop') {
      this.npcs.push({ id: 'pipi', x: W / 2, y: H / 2 - 34, face: 1, t: 0, r: 10, talkT: 0 });
      let stock = this.shopStock.get(room.id);
      if (!stock) {
        stock = this.rng.shuffle(SHOP_ITEMS.map((s) => s.id)).slice(0, 3);
        this.shopStock.set(room.id, stock);
      }
      stock.forEach((sid, i) => {
        if (room.shopSold[i]) return;
        const item = SHOP_ITEMS.find((s) => s.id === sid)!;
        const k = this.mkPickup('shop', W / 2 + (i - 1) * 64, H / 2 + 30, { settle: true });
        k.item = sid;
        k.value = i;
        k.price = Math.round(item.price * (1 + this.regionIndex * 0.3));
        this.pickups.push(k);
      });
    }
    if (room.kind === 'treasure' && !room.chestOpened) this.pickups.push(this.mkPickup('goldchest', W / 2, H / 2 + 8, { settle: true }));
    if (room.kind === 'boss' && room.cleared && this.regionIndex < REGIONS.length - 1) this.pickups.push(this.mkPickup('portal', W / 2, H / 2, { settle: true }));
    if ((room.kind === 'combat' || room.kind === 'elite') && !room.cleared) {
      this.locked = true;
      this.wavesLeft = room.waves;
      this.waveT = 0.55;
      this.sfx('lock');
    } else if (room.kind === 'boss' && !room.cleared) {
      this.locked = true;
      this.sfx('lock');
      this.play(this.bossIntro());
    }
    this.snapCamera();
    this.ui.minimap(fl, id);
  }

  private snapCamera() {
    const t = this.camTarget();
    this.cam.x = t.x;
    this.cam.y = t.y;
  }

  private doorOpen(d: Dir) {
    if (this.mode !== 'run') return false;
    return this.room.doors[d] !== undefined && !this.locked;
  }

  /** room bounds collision; only the player may pass open doors */
  moveBody(o: { x: number; y: number; r: number }, dx: number, dy: number, flying: boolean, isPlayer = false) {
    const W = this.W, H = this.H;
    const steps = Math.max(1, Math.ceil(Math.max(Math.abs(dx), Math.abs(dy)) / 6));
    for (let s = 0; s < steps; s++) {
      o.x += dx / steps;
      o.y += dy / steps;
      const inNS = Math.abs(o.x - W / 2) < DOOR - o.r;
      const inEW = Math.abs(o.y - H / 2 - 6) < DOOR - o.r - 6;
      const nOpen = isPlayer && this.doorOpen('n') && inNS;
      const sOpen = isPlayer && this.doorOpen('s') && inNS;
      const wOpen = isPlayer && this.doorOpen('w') && inEW;
      const eOpen = isPlayer && this.doorOpen('e') && inEW;
      const minY = nOpen ? -80 : 10;
      const maxY = sOpen ? H + 80 : H - 4;
      const minX = wOpen ? -80 : o.r;
      const maxX = eOpen ? W + 80 : W - o.r;
      // inside a corridor: keep to the gap
      if (o.y < 10 || o.y > H - 4) o.x = clamp(o.x, W / 2 - DOOR + o.r, W / 2 + DOOR - o.r);
      if (o.x < o.r || o.x > W - o.r) o.y = clamp(o.y, H / 2 + 6 - DOOR + o.r + 6, H / 2 + 6 + DOOR - o.r - 6);
      o.x = clamp(o.x, minX, maxX);
      o.y = clamp(o.y, minY, maxY);
      if (!flying) {
        for (const pr of this.props) {
          if (pr.dead || pr.p.r <= 0) continue;
          const ddx = o.x - pr.p.x;
          const ddy = o.y - pr.p.y;
          const m = pr.p.r + o.r * 0.8;
          const d2 = ddx * ddx + ddy * ddy;
          if (d2 < m * m) {
            const d = Math.sqrt(d2) || 0.01;
            o.x = pr.p.x + (ddx / d) * m;
            o.y = pr.p.y + (ddy / d) * m;
          }
        }
        if (this.mode === 'hub') {
          const fx = this.W / 2, fy = 250;
          const d = dist(o.x, o.y, fx, fy);
          if (d < 18 + o.r) {
            o.x = fx + ((o.x - fx) / (d || 1)) * (18 + o.r);
            o.y = fy + ((o.y - fy) / (d || 1)) * (18 + o.r);
          }
        }
      }
    }
  }

  clampToRoom(x: number, y: number, r: number) {
    return { x: clamp(x, r + 6, this.W - r - 6), y: clamp(y, 18 + r * 0.5, this.H - 10) };
  }

  freeSpot(minFromPlayer: number) {
    for (let i = 0; i < 40; i++) {
      const x = this.rng.range(40, this.W - 40);
      const y = this.rng.range(48, this.H - 28);
      if (dist(x, y, this.player.x, this.player.y) < minFromPlayer) continue;
      let ok = true;
      for (const pr of this.props) if (!pr.dead && pr.p.r > 0 && dist(x, y, pr.p.x, pr.p.y) < pr.p.r + 18) ok = false;
      if (ok) return { x, y };
    }
    return { x: this.W / 2, y: this.H / 2 };
  }

  liveMobs() {
    let n = 0;
    for (const e of this.enemies) if (e.state !== 'dead') n++;
    return n;
  }

  // ------------------------------------------------------------ spawning
  spawnMob(id: string, x: number, y: number, o: { elite?: boolean; clone?: boolean; noLoot?: boolean; hp?: number; small?: boolean; instant?: boolean } = {}) {
    const def = MOBS[id];
    const hpMul = (1 + this.regionIndex * 0.12) * (o.elite ? 3.2 : 1);
    const scale = o.elite ? 1.25 : o.small ? 0.62 : 1;
    const hp = o.hp ?? def.hp * hpMul * (o.small ? 0.3 : 1);
    const e: Enemy = {
      def, x, y, vx: 0, vy: 0, kx: 0, ky: 0, hp, maxHp: hp, r: def.radius * scale, face: x < this.player.x ? 1 : -1,
      state: o.instant ? 'move' : 'spawn', t: 0, cd: this.rng.range(0.5, 1.5), flash: 0, elite: !!o.elite, scale, burn: 0, burnT: 0,
      frameT: this.rng.range(0, 2), alpha: o.instant ? 1 : 0, z: 0, ax: this.rng.next(), ay: 0, lastSwing: -1, shell: 0,
      small: o.small, clone: o.clone, noLoot: o.noLoot, deadT: 0,
    };
    this.enemies.push(e);
    if (!o.instant) this.fxSummon(x, y, o.clone ? [0.5, 1, 0.6] : this.region.lightColor);
    return e;
  }

  private spawnWave() {
    this.wavesLeft--;
    const elite = this.room.kind === 'elite';
    const ri = this.regionIndex;
    const n = elite ? 2 + ri : 3 + Math.floor(ri * 0.8) + this.rng.int(0, 2) + (this.room.cols >= 19 ? 1 : 0);
    const [m0, m1] = this.region.mobs;
    for (let i = 0; i < n; i++) {
      const id = this.rng.weighted([[m0, 3], [m1, 2 + ri * 0.3]]);
      const s = this.freeSpot(120);
      this.spawnMob(id, s.x, s.y);
    }
    if (elite) {
      const s = this.freeSpot(140);
      this.spawnMob(this.rng.pick(this.region.mobs), s.x, s.y, { elite: true });
    }
    this.sfx('spawn');
  }

  private roomCleared() {
    this.locked = false;
    this.room.cleared = true;
    this.sfx('open');
    this.ui.toast(null, '방을 정리했다', '#e9d7a6');
    const W = this.W, H = this.H;
    if (this.room.kind === 'elite') {
      this.pickups.push(this.mkPickup('chest', W / 2, H / 2, { value: 1 }));
    } else if (this.rng.chance(0.28 * this.stats.dropRate)) {
      this.pickups.push(this.mkPickup('chest', W / 2, H / 2, { value: 0 }));
    }
    this.ui.minimap(this.floor, this.room.id);
  }

  // ------------------------------------------------------------ pickups
  mkPickup(kind: PickupKind, x: number, y: number, o: { equip?: Equip; opened?: boolean; value?: number; settle?: boolean; burst?: number } = {}): Pickup {
    const a = this.rng.range(0, TAU);
    const sp = o.settle ? 0 : this.rng.range(30, o.burst ?? 90);
    return {
      kind, x, y, vx: Math.cos(a) * sp, vy: Math.sin(a) * sp * 0.7, z: o.settle ? 0 : 4, vz: o.settle ? 0 : this.rng.range(90, 160),
      t: o.settle ? 1 : 0, value: o.value ?? 1, equip: o.equip, opened: o.opened,
    };
  }

  private dropEquip(x: number, y: number, minTier = 0) {
    const ri = this.regionIndex;
    const luck = this.save.upgrades.luck ?? 0;
    let tier = this.rng.weighted<number>([[0, Math.max(10, 60 - ri * 12)], [1, 28 + ri * 5], [2, 9 + ri * 4 + luck * 3], [3, 2 + ri * 2 + luck * 2]]);
    tier = Math.max(tier, minTier);
    const slot = this.rng.pick(SLOTS);
    this.pickups.push(this.mkPickup('equip', x, y, { equip: { slot, tier, plus: 0 } }));
  }

  private dropLoot(x: number, y: number, embers: number, extra = true) {
    for (let i = 0; i < embers; i++) this.pickups.push(this.mkPickup('ember', x, y - 6));
    if (!extra) return;
    const dr = this.stats.dropRate;
    if (this.rng.chance(0.03 * dr)) this.pickups.push(this.mkPickup('potion', x, y));
    if (this.rng.chance(0.06 * dr)) this.pickups.push(this.mkPickup('mana', x, y));
    if (this.rng.chance(0.025 * dr)) this.pickups.push(this.mkPickup('heart', x, y));
    if (this.rng.chance(0.022 * dr)) this.dropEquip(x, y);
  }

  private collect(k: Pickup) {
    if (k.dead) return;
    k.dead = true;
    const p = this.player;
    switch (k.kind) {
      case 'ember': {
        this.run.embers += k.value;
        this.emberPitch = this.emberPitchT > 0 ? Math.min(this.emberPitch + 1, 14) : 0;
        this.emberPitchT = 0.35;
        this.sfx('ember', { pitch: 1 + this.emberPitch * 0.05, vol: 0.5 });
        break;
      }
      case 'gem': {
        this.save.gems += k.value;
        this.run.gems += k.value;
        writeSave(this.save);
        this.sfx('item', { pitch: 1.3 });
        this.parts.burst(p.x, p.y - 20, 8, [0.8, 0.5, 1], { speed: 60, life: 0.4 });
        break;
      }
      case 'heart':
        p.hp = Math.min(this.stats.maxHp, p.hp + 2);
        this.sfx('heal');
        this.floatText(p.x, p.y - 64, '+2', [1, 0.4, 0.45]);
        break;
      case 'mana':
        p.energy = Math.min(this.stats.maxEnergy, p.energy + 50);
        this.sfx('heal', { pitch: 1.4 });
        this.floatText(p.x, p.y - 64, '불씨 +50', [1, 0.7, 0.3]);
        break;
      case 'potion':
        this.run.potions++;
        this.sfx('item');
        this.ui.toast('pk.potion', '회복 물약을 주웠다  (Q로 사용)', '#ff8f8f');
        break;
      case 'equip':
        if (k.equip) this.gainEquip(k.equip);
        break;
      default:
        break;
    }
  }

  equipName(e: Equip) {
    return EQUIP_NAMES[e.slot][e.tier] + (e.plus ? ` +${e.plus}` : '');
  }

  private gainEquip(e: Equip) {
    const cur = this.run.equips[e.slot];
    const icon = `eq.${e.slot}${e.tier}`;
    if (!cur || e.tier > cur.tier) {
      this.run.equips[e.slot] = { ...e };
      this.ui.toast(icon, `${this.equipName(e)} 장착 · ${equipBonus(e).label}`, TIER_COLOR[e.tier]);
      this.sfx('item', { pitch: 0.9 + e.tier * 0.1 });
    } else if (e.tier === cur.tier && cur.plus < 3) {
      cur.plus++;
      this.ui.toast(icon, `${this.equipName(cur)} 강화 · ${equipBonus(cur).label}`, TIER_COLOR[e.tier]);
      this.sfx('evolve', { vol: 0.5, pitch: 1.4 });
    } else {
      const v = 4 + e.tier * 4;
      this.run.embers += v;
      this.ui.toast(icon, `${EQUIP_NAMES[e.slot][e.tier]} 분해 · 잿불 조각 +${v}`, '#bfb6a4');
      this.sfx('ember');
    }
    this.computeStats();
  }

  private openChest(k: Pickup) {
    if (k.opened) return;
    k.opened = true;
    this.sfx('chest');
    this.shake(0.15);
    this.parts.burst(k.x, k.y - 14, 16, [1, 0.85, 0.4], { speed: 120, life: 0.6 });
    const gold = k.kind === 'goldchest';
    if (gold) {
      this.room.chestOpened = true;
      this.dropEquip(k.x, k.y - 6, 1);
      for (let i = 0; i < this.rng.int(8, 14); i++) this.pickups.push(this.mkPickup('ember', k.x, k.y - 10));
      if (this.rng.chance(0.5)) this.pickups.push(this.mkPickup('potion', k.x, k.y));
    } else {
      if (k.value === 1 || this.rng.chance(0.55)) this.dropEquip(k.x, k.y - 6, k.value === 1 ? 1 : 0);
      else this.pickups.push(this.mkPickup(this.rng.chance(0.5) ? 'potion' : 'mana', k.x, k.y));
      for (let i = 0; i < this.rng.int(3, 6); i++) this.pickups.push(this.mkPickup('ember', k.x, k.y - 10));
      if (k.value === 1) this.pickups.push(this.mkPickup('gem', k.x, k.y - 10));
    }
  }

  private buy(k: Pickup) {
    const item = SHOP_ITEMS.find((s) => s.id === k.item);
    if (!item || k.sold) return;
    const price = k.price ?? item.price;
    if (this.run.embers < price) {
      this.sfx('deny');
      this.ui.toast('pk.ember', `잿불 조각이 ${price - this.run.embers}개 모자라요`, '#ff9a7a');
      return;
    }
    this.run.embers -= price;
    k.sold = true;
    k.dead = true;
    this.room.shopSold[k.value] = true;
    this.sfx('buy');
    const p = this.player;
    switch (item.id) {
      case 'potion': this.run.potions++; break;
      case 'mana': p.energy = Math.min(this.stats.maxEnergy, p.energy + 60); break;
      case 'heart': this.run.bonusHp++; this.computeStats(); p.hp = Math.min(this.stats.maxHp, p.hp + 1); break;
      case 'gear': this.dropEquip(k.x, k.y - 4, 1); break;
    }
    this.ui.toast(item.frame, `${item.name} 구입`, '#ffd27a');
    this.ui.bark('pipi', this.rng.pick(['고마워요! 또 와요.', '좋은 눈이에요.', '그거 피피가 아끼던 건데요.']));
  }

  // ------------------------------------------------------------ combat API (used by mobs and bosses)
  sfx(name: Sfx, o: { pitch?: number; vol?: number; tier?: number } = {}) {
    audio.play(name, o);
  }

  shake(n: number) {
    this.trauma = Math.min(1, this.trauma + n);
  }

  shoot(x: number, y: number, ang: number, speed: number, o: Partial<Bullet> & { kind: Bullet['kind']; color: RGB }) {
    const life = o.life ?? 6;
    const b: Bullet = {
      x, y, vx: Math.cos(ang) * speed, vy: Math.sin(ang) * speed, r: 4, dmg: 1, friendly: false, t: 0,
      ...o, life, max: life,
    };
    this.bullets.push(b);
    return b;
  }

  lob(x: number, y: number, tx: number, ty: number, dur: number, o: Partial<Bullet> & { kind: Bullet['kind']; color: RGB }, splash: number) {
    const p = this.clampToRoom(tx, ty, 6);
    this.tele({ kind: 'circle', x: p.x, y: p.y, r: splash, dur, color: o.color });
    this.shoot(x, y, 0, 0, { ...o, lob: { sx: x, sy: y, tx: p.x, ty: p.y, dur, h: 70 }, life: dur + 0.05, ignoreWalls: true, r: splash });
  }

  tele(t: Partial<Tele> & { kind: Tele['kind']; x: number; y: number; dur: number }) {
    this.teles.push({ r: 30, ang: 0, len: 100, w: 20, t: 0, color: [1, 0.22, 0.18], ...t });
  }

  hurtPlayer(dmg: number, sx: number, sy: number) {
    const p = this.player;
    if (!p.alive || p.inv > 0 || this.god || this.cine) return;
    if (this.rng.chance(this.stats.dodge)) {
      p.inv = 0.35;
      this.floatText(p.x, p.y - 64, '회피', [0.7, 0.9, 1]);
      this.sfx('dash', { pitch: 1.5, vol: 0.4 });
      return;
    }
    let left = dmg;
    const hadShield = p.shield > 0;
    const sh = Math.min(p.shield, left);
    p.shield -= sh;
    left -= sh;
    p.hp -= left;
    p.inv = 0.95 + (this.stats.shadowCape ? 0.45 : 0);
    p.sinceHit = 0;
    p.shieldAcc = 0;
    p.hurtT = 0.28;
    const a = Math.atan2(p.y - sy, p.x - sx);
    p.vx += Math.cos(a) * 160;
    p.vy += Math.sin(a) * 160;
    this.hitstop = Math.max(this.hitstop, 0.09);
    this.shake(0.4);
    this.run.combo = 0;
    if (left > 0) {
      this.hurtFx = 1;
      this.sfx('hurt');
      if (this.save.settings.flashes) this.flashFx = [1, 0.2, 0.15, 0.22];
      this.parts.burst(p.x, p.y - 24, 10, [0.85, 0.1, 0.12], { speed: 110, life: 0.4, add: false });
      this.floatText(p.x, p.y - 64, `-${left}`, [1, 0.35, 0.35]);
    } else {
      this.sfx('shield');
      this.parts.burst(p.x, p.y - 24, 10, [0.6, 0.85, 1], { speed: 110, life: 0.4 });
      if (hadShield && p.shield === 0) this.floatText(p.x, p.y - 64, '수호 파괴', [0.6, 0.85, 1]);
    }
    if (p.hp <= 0) this.playerDown();
  }

  hurtCircle(x: number, y: number, r: number, dmg: number) {
    const p = this.player;
    if (dist(x, y, p.x, p.y - 6) < r + 5) this.hurtPlayer(dmg, x, y);
  }

  hurtCone(x: number, y: number, ang: number, length: number, width: number, dmg: number) {
    const p = this.player;
    const d = dist(x, y, p.x, p.y - 8);
    if (d > length + 6) return;
    if (d < 14 || Math.abs(angleDiff(ang, Math.atan2(p.y - 8 - y, p.x - x))) < width / 2) this.hurtPlayer(dmg, x, y);
  }

  hurtLine(x: number, y: number, ang: number, length: number, w: number, dmg: number) {
    const p = this.player;
    const dx = p.x - x, dy = p.y - 8 - y;
    const along = dx * Math.cos(ang) + dy * Math.sin(ang);
    const across = -dx * Math.sin(ang) + dy * Math.cos(ang);
    if (along > -6 && along < length + 6 && Math.abs(across) < w / 2 + 5) this.hurtPlayer(dmg, p.x - Math.cos(ang) * 10, p.y - Math.sin(ang) * 10);
  }

  damageEnemy(e: Enemy, dmg: number, o: { crit?: boolean; burn?: boolean; kx?: number; ky?: number } = {}) {
    if (e.state === 'dead' || e.state === 'spawn') return;
    let d = dmg;
    if (e.shell) {
      d *= 0.15;
      this.sfx('block', { pitch: 1.2, vol: 0.4 });
    }
    e.hp -= d;
    e.flash = 1;
    if (o.kx !== undefined) {
      const kb = e.elite ? 0.35 : e.def.behavior === 'brute' || e.def.behavior === 'shell' ? 0.4 : 1;
      e.kx += o.kx * kb;
      e.ky += (o.ky ?? 0) * kb;
    }
    const shown = Math.max(1, Math.round(d));
    const col: RGB = o.crit ? [1, 0.8, 0.28] : o.burn ? [1, 0.55, 0.2] : [1, 1, 1];
    this.parts.text(e.x + this.rng.range(-6, 6), e.y - 30 * e.scale - 8, this.text.layout(String(shown), !!o.crit), col, o.crit ? 1.35 : o.burn ? 0.8 : 1);
    if (!o.burn) this.parts.burst(e.x, e.y - 12 * e.scale, o.crit ? 9 : 4, e.def.blood, { speed: 100, life: 0.35, add: false, size: 2 });
    if (e.hp <= 0) this.killEnemy(e);
  }

  private killEnemy(e: Enemy) {
    e.state = 'dead';
    const p = this.player;
    const f = this.a.f(enemyFrame(this, e));
    this.ghosts.push({ f, x: e.x, y: e.y - e.z, sx: e.face * e.scale, t: 0, max: 0.22, c: [1, 1, 1], a: 1 });
    this.parts.burst(e.x, e.y - 14 * e.scale, e.elite ? 26 : 14, e.def.blood, { speed: 150, life: 0.55, add: false, size: 3 });
    this.parts.burst(e.x, e.y - 14 * e.scale, 8, [1, 0.85, 0.6], { speed: 180, life: 0.25, size: 2 });
    this.dustFx(e.x, e.y, 3);
    this.sfx('kill', { pitch: this.rng.range(0.9, 1.1) * (e.elite ? 0.7 : 1) });
    this.hitstop = Math.max(this.hitstop, e.elite ? 0.11 : 0.055);
    this.shake(e.elite ? 0.35 : 0.12);
    if (!e.noLoot) {
      const [lo, hi] = e.def.ember;
      this.dropLoot(e.x, e.y, this.rng.int(lo, hi) * (e.elite ? 3 : 1), true);
      if (e.elite) {
        this.pickups.push(this.mkPickup('gem', e.x, e.y));
        this.dropEquip(e.x, e.y, 1);
      }
      this.run.kills++;
      this.save.stats.kills++;
    }
    p.energy = Math.min(this.stats.maxEnergy, p.energy + 8);
    if (p.skillT > 0) p.skillT += 0.35;
    if (e.def.id === 'slime' && !e.small && !e.clone) {
      for (const s of [-1, 1]) {
        const c = this.spawnMob('slime', e.x + s * 10, e.y, { small: true, noLoot: true, instant: true });
        c.kx = s * 140;
        c.cd = 0.6;
      }
    }
  }

  damageBoss(b: Boss, dmg: number, o: { crit?: boolean; burn?: boolean } = {}) {
    if (b.dead || b.inv || !b.awake) return;
    b.hp -= dmg;
    b.flash = 1;
    const shown = Math.max(1, Math.round(dmg));
    const col: RGB = o.crit ? [1, 0.8, 0.28] : o.burn ? [1, 0.55, 0.2] : [1, 1, 1];
    const h = this.a.f(bossFrame(b)).h;
    this.parts.text(b.x + this.rng.range(-14, 14), b.y - h * 0.6 - b.z, this.text.layout(String(shown), !!o.crit), col, o.crit ? 1.35 : 1);
    if (!o.burn) this.parts.burst(b.x, b.y - h * 0.4 - b.z, o.crit ? 8 : 4, [1, 0.85, 0.6], { speed: 120, life: 0.3, size: 2 });
    if (b.hp <= 0) {
      b.hp = 0;
      b.dead = true;
      this.play(this.bossDefeat(b));
    }
  }

  // ------------------------------------------------------------ fx helpers
  floatText(x: number, y: number, s: string, c: RGB, scale = 1) {
    this.parts.text(x, y, this.text.layout(s), c, scale, 1.0);
  }

  slashFx(x: number, y: number, ang: number, rad: number, c: RGB) {
    this.slashes.push({ x, y, a0: ang - 1.1, a1: ang + 1.1, rad, width: 12, t: 0, dur: 0.18, c, follow: false });
  }

  shockwave(x: number, y: number, s: number) {
    this.shocks.push({ x, y, t: 0, dur: 0.55, s });
  }

  impact(x: number, y: number, size: number, c: RGB = [1, 0.7, 0.4]) {
    this.shockwave(x, y, 0.6 * size + 0.3);
    this.shake(0.25 + size * 0.3);
    this.dustFx(x, y, Math.round(6 * size + 2));
    this.parts.burst(x, y - 4, Math.round(14 * size + 4), c, { speed: 140 * Math.sqrt(size), life: 0.5, size: 2 });
    this.parts.spawn({ x, y: y - 4, anim: this.a.anim('fx.boom'), life: 0.42, size: Math.max(0.6, size * 0.9), size1: Math.max(0.6, size * 0.9), add: true, r: c[0] + 0.3, gc: c[1] + 0.2, b: c[2] + 0.1 });
    this.sfx('boom', { pitch: 1.2 - Math.min(0.5, size * 0.3), vol: Math.min(1, 0.4 + size * 0.4) });
  }

  fxSummon(x: number, y: number, c: RGB) {
    this.parts.spawn({ x, y: y - 6, anim: this.a.anim('fx.summon'), life: 0.55, size: 1, size1: 1, add: true, r: c[0], gc: c[1], b: c[2] });
    this.parts.burst(x, y - 8, 8, c, { speed: 50, life: 0.5, g: -60, up: 20 });
  }

  dustFx(x: number, y: number, n: number) {
    for (let i = 0; i < n; i++) {
      this.parts.spawn({
        x: x + this.rng.range(-10, 10), y: y + this.rng.range(-3, 3), anim: this.a.anim('fx.dust'), life: this.rng.range(0.35, 0.55),
        size: this.rng.range(0.5, 0.9), size1: this.rng.range(0.5, 0.9), add: false, vx: this.rng.range(-40, 40), vy: this.rng.range(-10, 10), drag: 4, r: 0.9, gc: 0.85, b: 0.8,
      });
    }
  }

  fogFx(x: number, y: number) {
    for (let i = 0; i < 14; i++) {
      this.parts.spawn({
        x: x + this.rng.range(-16, 16), y: y + this.rng.range(-6, 6), z: this.rng.range(0, 40), anim: this.a.anim('fx.dust'), life: this.rng.range(0.5, 0.8),
        size: this.rng.range(0.7, 1.1), size1: 1.2, add: false, vx: this.rng.range(-30, 30), vz: this.rng.range(5, 30), r: 0.55, gc: 0.6, b: 0.8, a: 0.8,
      });
    }
  }

  spinFx(b: Boss) {
    const a = b.t * 18;
    for (let i = 0; i < 2; i++) {
      const aa = a + i * Math.PI;
      this.parts.spawn({ x: b.x + Math.cos(aa) * 40, y: b.y + Math.sin(aa) * 20, z: 24, vx: -Math.sin(aa) * 120, vy: Math.cos(aa) * 60, drag: 3, life: 0.25, size: 3, size1: 1, r: 1, gc: 0.75, b: 0.45 });
    }
  }

  meteorFx(x: number, y: number, dur: number) {
    this.parts.spawn({ x: x - 60, y, z: 260, vx: 60 / dur, vz: -260 / dur, g: 0, life: dur, size: 4, size1: 6, r: 1, gc: 0.55, b: 0.2, add: true });
  }

  beamFx(x: number, y: number, ang: number, length: number, c: RGB) {
    this.beams.push({ x, y, ang, len: length, w: 26, t: 0, dur: 0.35, c });
    this.shake(0.2);
    this.sfx('boom', { pitch: 1.4, vol: 0.4 });
  }

  ghostBoss(b: Boss, c: RGB) {
    this.ghosts.push({ f: this.a.f(bossFrame(b)), x: b.x, y: b.y - b.z, sx: b.face, t: 0, max: 0.3, c, a: 0.6 });
  }

  bossPhase(b: Boss) {
    const lines = BOSS_LINES[b.id];
    if (lines.phase[0]) this.ui.bark(lines.phase[0].who, lines.phase[0].text);
    if (lines.phase2?.[0]) {
      const l = lines.phase2[0];
      // game-time delay: pausing, dying or leaving the fight cancels it
      this.pendingBark = { at: this.time + 2.6, who: l.who, text: l.text, boss: b };
    }
    this.sfx('roar', { pitch: 0.8 });
    this.shake(0.6);
    this.shockwave(b.x, b.y - 30, 1.4);
    if (this.save.settings.flashes) this.flashFx = [1, 0.95, 0.85, 0.5];
    for (const e of this.enemies) {
      const a = Math.atan2(e.y - b.y, e.x - b.x);
      e.kx += Math.cos(a) * 200;
      e.ky += Math.sin(a) * 200;
    }
    const p = this.player;
    const a = Math.atan2(p.y - b.y, p.x - b.x);
    p.vx += Math.cos(a) * 260;
    p.vy += Math.sin(a) * 260;
  }

  private hitSpark(x: number, y: number, ang: number, crit: boolean) {
    this.parts.spawn({ x, y, anim: this.a.anim('fx.spark'), life: 0.2, size: crit ? 0.8 : 0.55, size1: crit ? 0.8 : 0.55, rot: ang, add: true, r: 1, gc: crit ? 0.85 : 0.95, b: crit ? 0.5 : 0.85 });
    for (let i = 0; i < (crit ? 6 : 3); i++) {
      const a = ang + this.rng.range(-0.6, 0.6);
      const s = this.rng.range(120, 260);
      this.parts.spawn({ x, y, vx: Math.cos(a) * s, vy: Math.sin(a) * s, drag: 7, life: 0.18, size: 2, size1: 1, r: 1, gc: 0.9, b: 0.6 });
    }
  }

  // ------------------------------------------------------------ scripts
  play(s: Script) {
    this.script = s;
    this.scriptWait = 0;
    this.scriptUi = false;
  }

  get scripted() {
    return !!this.script;
  }

  private tickScript(dt: number) {
    if (!this.script) return;
    if (this.scriptUi) {
      if (this.ui.busy) return;
      this.scriptUi = false;
    }
    this.scriptWait -= dt;
    let guard = 0;
    while (this.script && !this.scriptUi && this.scriptWait <= 0 && guard++ < 20) {
      const r = this.script.next();
      if (r.done) {
        this.script = null;
        break;
      }
      if (r.value === 'ui') this.scriptUi = true;
      else this.scriptWait += r.value;
    }
  }

  private *bossIntro(): Script {
    this.cine = true;
    const id = this.region.boss;
    const def = BOSSES[id];
    audio.music(null);
    yield 0.7;
    const b = makeBoss(def, this.W / 2, this.H * 0.36, 1 + 0.0);
    this.boss = b;
    this.fxSummon(b.x, b.y, this.region.lightColor);
    this.shockwave(b.x, b.y - 20, 1);
    this.sfx('roar');
    this.shake(0.5);
    yield 1.1;
    const lines = BOSS_LINES[id];
    const seen = this.save.seenBoss.includes(id);
    if (id === 'baldak') {
      this.ui.say([lines.intro[0]]);
      yield 'ui';
      yield* this.evolveSeq(5);
      this.ui.say(seen ? lines.repeat : [lines.intro[1]]);
      yield 'ui';
    } else {
      this.ui.say(seen ? lines.repeat : lines.intro);
      yield 'ui';
    }
    if (!seen) {
      this.save.seenBoss.push(id);
      writeSave(this.save);
    }
    audio.music(id === 'baldak' ? 'final' : 'boss');
    b.awake = true;
    b.inv = false;
    b.alpha = 1;
    this.cine = false;
  }

  private *bossDefeat(b: Boss): Script {
    this.cine = true;
    for (const e of this.enemies) if (e.state !== 'dead') {
      e.noLoot = true;
      this.killEnemy(e);
    }
    this.bullets = [];
    this.teles = [];
    b.gen = null;
    b.vx = b.vy = 0;
    b.z = 0;
    b.pose = 'down';
    this.slow = { t: 1.3, k: 0.25 };
    this.ui.boss(null);
    audio.music(null);
    this.sfx('death', { pitch: 0.7 });
    if (this.save.settings.flashes) this.flashFx = [1, 1, 1, 0.7];
    for (let i = 0; i < 9; i++) {
      const h = this.a.f(bossFrame(b)).h;
      this.impact(b.x + this.rng.range(-30, 30), b.y - this.rng.range(0, h * 0.7), 0.5, [1, 0.8, 0.5]);
      yield 0.13;
    }
    yield 0.6;
    const lines = BOSS_LINES[b.id];
    this.ui.say(lines.defeat);
    yield 'ui';
    const st = this.save.story;
    if (!st.bossesDown.includes(b.id)) st.bossesDown.push(b.id);
    writeSave(this.save);
    if (b.id === 'baldak') {
      b.pose = 'spirit';
      if (this.save.settings.flashes) this.flashFx = [1, 0.95, 0.8, 0.6];
      this.shockwave(b.x, b.y - 40, 1.2);
      yield 1.0;
      this.ui.say(lines.after);
      yield 'ui';
      audio.music('ending');
      this.fadeColor = 1;
      this.fadeTarget = 1;
      this.fadeSpeed = 0.5;
      yield 2.4;
      st.cleared = true;
      this.save.stats.clears++;
      if (!this.save.stats.bestTime || this.run.time < this.save.stats.bestTime) this.save.stats.bestTime = this.run.time;
      writeSave(this.save);
      this.cine = false;
      this.onEnding();
      return;
    }
    // fade the boss out in a column of embers
    for (let i = 0; i < 12; i++) {
      b.alpha = 1 - i / 12;
      this.parts.burst(b.x + this.rng.range(-20, 20), b.y - this.rng.range(0, 60), 3, [1, 0.75, 0.4], { speed: 30, g: -120, up: 40, life: 0.8 });
      yield 0.06;
    }
    this.boss = null;
    const gems = 3 + this.regionIndex * 2;
    for (let i = 0; i < gems; i++) this.pickups.push(this.mkPickup('gem', b.x, b.y - 10, { burst: 120 }));
    this.pickups.push(this.mkPickup('heart', b.x, b.y));
    for (let i = 0; i < 12; i++) this.pickups.push(this.mkPickup('ember', b.x, b.y - 10, { burst: 140 }));
    yield 0.8;
    this.ui.say(lines.after);
    yield 'ui';
    const next = Math.min(4, this.regionIndex + 1);
    if (next > this.run.stage) yield* this.evolveSeq(next);
    this.room.cleared = true;
    this.locked = false;
    this.pickups.push(this.mkPickup('portal', this.W / 2, this.H / 2, { settle: true }));
    this.shockwave(this.W / 2, this.H / 2 - 20, 1);
    this.sfx('open');
    this.ui.toast('pk.portal', '다음 지역으로 가는 문이 열렸다', '#9fe3ff');
    this.ui.minimap(this.floor, this.room.id);
    audio.music(this.region.music);
    this.cine = false;
  }

  private *evolveSeq(stage: number): Script {
    this.cine = true;
    const p = this.player;
    p.pose = 'raise';
    p.vx = p.vy = 0;
    this.sfx('evolve');
    audio.setDuck(0.35);
    const sw = SWORDS[stage];
    for (let i = 0; i < 24; i++) {
      const a = this.rng.range(0, TAU);
      const r = this.rng.range(60, 120);
      const sx = p.x + Math.cos(a) * r, sy = p.y - 70 + Math.sin(a) * r * 0.7;
      this.parts.spawn({ x: sx, y: sy, vx: (p.x - sx) * 2.2, vy: (p.y - 70 - sy) * 2.2, drag: 0.5, life: 0.45, size: 3, size1: 1, r: sw.color[0], gc: sw.color[1], b: sw.color[2] });
      yield 0.05;
    }
    this.run.stage = stage;
    if (this.save.settings.flashes) this.flashFx = [1, 0.98, 0.9, 0.85];
    this.shockwave(p.x, p.y - 60, 1.5);
    this.shake(0.5);
    this.parts.burst(p.x, p.y - 70, 40, sw.color, { speed: 220, life: 0.8, g: 60 });
    this.sfx('boom', { pitch: 0.7, vol: 0.5 });
    yield 0.5;
    this.ui.evolve(sw, this.a);
    yield 'ui';
    const lines = EVOLVE_LINES[stage];
    if (lines) {
      this.ui.say(lines);
      yield 'ui';
    }
    audio.setDuck(1);
    p.pose = '';
    this.cine = false;
  }

  private playerDown() {
    const p = this.player;
    if (!p.alive) return;
    const canRevive = !this.run.phoenixUsed && this.stats.phoenix;
    if (canRevive) {
      this.run.phoenixUsed = true;
      p.hp = 3;
      p.inv = 2;
      this.shockwave(p.x, p.y - 20, 1.5);
      this.impact(p.x, p.y, 0.8, [1, 0.6, 0.25]);
      for (const e of this.enemies) this.damageEnemy(e, 30, { kx: Math.sign(e.x - p.x) * 300, ky: Math.sign(e.y - p.y) * 200 });
      this.bullets = this.bullets.filter((b) => b.friendly);
      this.ui.toast('pk.heart', '되살아나는 불씨가 다시 일으켜 세웠다', '#ffb36b');
      this.sfx('evolve', { pitch: 1.2 });
      return;
    }
    p.alive = false;
    p.hp = 0;
    this.play(this.deathSeq());
  }

  private *deathSeq(): Script {
    this.cine = true;
    const p = this.player;
    p.pose = 'kneel';
    this.slow = { t: 1.6, k: 0.3 };
    this.sfx('death');
    audio.music(null);
    this.ui.boss(null);
    yield 0.4;
    for (let k = 0; k < 20; k++) {
      this.desat = k / 20;
      yield 0.05;
    }
    yield 0.5;
    this.fadeColor = 0;
    this.fadeTarget = 1;
    this.fadeSpeed = 1.5;
    yield 0.8;
    const st = this.save.story;
    st.deaths++;
    writeSave(this.save);
    this.ui.results({
      title: '쓰러졌다',
      region: this.region.name,
      time: this.run.time,
      kills: this.run.kills,
      gems: this.run.gems,
      embers: this.run.embers,
      sword: this.sword.name,
      combo: this.run.bestCombo,
      tip: this.rng.pick(DEATH_TIPS),
    });
    yield 'ui';
    this.goHub('death');
  }

  private *giveUpSeq(): Script {
    this.cine = true;
    this.fadeColor = 0;
    this.fadeTarget = 1;
    this.fadeSpeed = 2;
    audio.music(null);
    yield 0.5;
    this.ui.results({
      title: '마을로 돌아왔다',
      region: this.region.name,
      time: this.run.time,
      kills: this.run.kills,
      gems: this.run.gems,
      embers: this.run.embers,
      sword: this.sword.name,
      combo: this.run.bestCombo,
      tip: this.rng.pick(DEATH_TIPS),
    });
    yield 'ui';
    this.goHub('quit');
  }

  private *portalSeq(): Script {
    this.cine = true;
    const p = this.player;
    this.sfx('evolve', { pitch: 1.5, vol: 0.6 });
    for (let i = 0; i < 10; i++) {
      this.parts.burst(p.x, p.y - 30, 3, [0.6, 0.9, 1], { speed: 60, g: -100, life: 0.6 });
      yield 0.04;
    }
    this.fadeColor = 1;
    this.fadeTarget = 1;
    this.fadeSpeed = 3;
    yield 0.45;
    this.startRegion(this.regionIndex + 1);
    this.fadeColor = 1;
    this.cine = false;
  }

  private *gateSeq(): Script {
    this.cine = true;
    this.sfx('open');
    this.fadeColor = 0;
    this.fadeTarget = 1;
    this.fadeSpeed = 2.4;
    audio.music(null);
    yield 0.5;
    this.startRun();
    this.cine = false;
  }

  /** dev only: start a run at region i, optionally in a room of the given kind */
  devJump(i: number, kind?: RoomKind) {
    this.ui.closeAll();
    this.script = null;
    this.cine = false;
    if (this.mode !== 'run') {
      this.run = this.newRun();
      this.player = this.newPlayer();
    }
    this.run.stage = Math.max(this.run.stage, Math.min(4, i));
    this.computeStats();
    this.player.hp = this.stats.maxHp;
    this.startRegion(i);
    if (kind) {
      const room = this.floor!.rooms.find((x) => x.kind === kind);
      if (room) this.enterRoom(room.id, null);
    }
  }

  devKillAll() {
    for (const e of this.enemies) if (e.state !== 'dead') this.damageEnemy(e, 1e6);
    if (this.boss && this.boss.awake) this.damageBoss(this.boss, 1e6);
  }

  quitRun() {
    if (this.mode === 'run') this.play(this.giveUpSeq());
  }

  // ------------------------------------------------------------ talking
  private talk(n: Npc) {
    const st = this.save.story;
    n.talkT = 0.5;
    n.face = this.player.x < n.x ? -1 : 1;
    if (this.mode === 'run' && n.id === 'pipi') {
      this.ui.bark('pipi', this.rng.pick(['골라 봐요! 잿불 조각만 있으면 다 팔아요.', '던전 안이라 배송비는 없어요.', '세린 님 단골이니까 덤으로 웃어 줄게요.']));
      return;
    }
    const avail = TALKS.filter((t) => t.who === n.id && t.when(st) && !(t.once && st.seen.includes(t.id)));
    const t = avail.find((x) => x.once) ?? this.rng.pick(avail.filter((x) => !x.once));
    if (!t) return;
    if (t.once) {
      st.seen.push(t.id);
      writeSave(this.save);
    }
    this.ui.say(t.lines, () => {
      if (n.id === 'hamel') this.ui.openForge(() => this.afterForge());
    });
  }

  private afterForge() {
    this.computeStats();
    this.player.hp = this.stats.maxHp;
    this.player.shield = this.stats.maxShield;
    this.run.potions = Math.max(this.run.potions, 1 + (this.save.upgrades.flask ?? 0));
  }

  private narrate(lines: string[]) {
    this.ui.say(lines.map((text): Line => ({ who: 'narration', text })));
  }

  private findInteract(): Interact | null {
    const p = this.player;
    let best: Interact | null = null;
    let bd = 1e9;
    const consider = (d: number, range: number, it: Interact) => {
      if (d < range && d < bd) {
        bd = d;
        best = it;
      }
    };
    for (const n of this.npcs) {
      const d = dist(p.x, p.y, n.x, n.y);
      const name = n.id === 'hamel' ? '하멜' : n.id === 'pipi' ? '피피' : '에이렌';
      consider(d, 42, { label: `${name}와 대화`, x: n.x, y: n.y - 70, act: () => this.talk(n) });
    }
    for (const k of this.pickups) {
      if (k.dead) continue;
      const d = dist(p.x, p.y, k.x, k.y);
      if ((k.kind === 'chest' || k.kind === 'goldchest') && !k.opened) consider(d, 34, { label: '상자 열기', x: k.x, y: k.y - 36, act: () => this.openChest(k) });
      if (k.kind === 'portal') consider(d, 40, { label: '다음 지역으로', x: k.x, y: k.y - 78, act: () => this.play(this.portalSeq()) });
      if (k.kind === 'shop' && !k.sold) {
        const item = SHOP_ITEMS.find((s) => s.id === k.item)!;
        consider(d, 28, { label: `${item.name} · 잿불 ${k.price}  (${item.desc})`, x: k.x, y: k.y - 52, act: () => this.buy(k) });
      }
    }
    if (this.mode === 'hub') {
      consider(dist(p.x, p.y, this.W / 2, 22), 56, { label: '모험을 떠난다', x: this.W / 2, y: -70, act: () => this.play(this.gateSeq()) });
      consider(dist(p.x, p.y, 262, 60), 44, {
        label: '기록 게시판', x: 262, y: -10, act: () => {
          const s = this.save.stats;
          const best = REGIONS[Math.min(4, s.bestRegion)].name;
          this.narrate([`출정 ${s.runs}회 · 쓰러뜨린 적 ${s.kills}`, `가장 멀리 간 곳: ${best}`, s.clears ? `흑요성을 ${s.clears}번 밝혔다. 최단 기록 ${fmtTime(s.bestTime)}` : '흑요성의 어둠은 아직 걷히지 않았다.']);
        },
      });
      consider(dist(p.x, p.y, 478, 66), 44, { label: '사당', x: 478, y: -10, act: () => this.narrate(['목검이 천 년 동안 꽂혀 있던 자리다.', '받침돌 옆면에 지워져 가는 글씨가 있다. 「그를 혼자 두지 않는다」.']) });
      consider(dist(p.x, p.y, this.W / 2, 250), 40, {
        label: '화톳불 쬐기', x: this.W / 2, y: 196, act: () => {
          this.player.hp = this.stats.maxHp;
          this.sfx('heal', { pitch: 0.8 });
          this.narrate(['불 앞에 앉으니 손끝까지 온기가 돈다.']);
        },
      });
    }
    return best;
  }

  // ------------------------------------------------------------ update
  update(rawDt: number) {
    this.real += rawDt;
    this.fade = damp(this.fade, this.fadeTarget, this.fadeSpeed * 2.2, rawDt);
    if (Math.abs(this.fade - this.fadeTarget) < 0.004) this.fade = this.fadeTarget;
    this.flashFx[3] = Math.max(0, this.flashFx[3] - rawDt * 2.6);
    this.hurtFx = Math.max(0, this.hurtFx - rawDt * 1.6);
    this.trauma = Math.max(0, this.trauma - rawDt * 1.7);
    this.tickScript(rawDt);
    if (this.ui.busy) {
      this.ui.prompt(null);
      this.updateCamera(rawDt);
      return;
    }
    if (!this.cine && !this.transit && this.player.alive) {
      if (this.input.hit('pause')) {
        this.ui.openPause({ inRun: this.mode === 'run', quit: () => this.quitRun(), title: () => this.onTitle() });
        return;
      }
      if (this.input.hit('inventory')) {
        this.ui.openInventory(this);
        return;
      }
    }
    if (this.hitstop > 0) {
      this.hitstop -= rawDt;
      this.updateCamera(rawDt);
      return;
    }
    let ts = 1;
    if (this.slow.t > 0) {
      this.slow.t -= rawDt;
      ts = this.slow.t > 0.3 ? this.slow.k : lerp(1, this.slow.k, this.slow.t / 0.3);
    }
    const dt = Math.min(rawDt * ts, 1 / 30);
    this.time += dt;
    if (this.mode === 'run' && this.player.alive && !this.cine) this.run.time += dt;
    this.fireT += dt;
    this.emberPitchT -= dt;

    this.updatePlayer(dt);
    this.updateAttack(dt);
    for (const e of this.enemies) if (e.state !== 'dead') updateEnemy(this, e, dt);
    this.enemies = this.enemies.filter((e) => e.state !== 'dead');
    if (this.boss) updateBoss(this, this.boss, dt);
    const pb = this.pendingBark;
    if (pb && this.time >= pb.at) {
      this.pendingBark = null;
      if (this.boss === pb.boss && !pb.boss.dead && this.player.alive) this.ui.bark(pb.who, pb.text);
    }
    this.updateBullets(dt);
    this.updateTeles(dt);
    this.updatePickups(dt);
    this.updateProps(dt);
    for (const n of this.npcs) {
      n.t += dt;
      n.talkT -= dt;
    }
    for (const g of this.ghosts) g.t += dt;
    this.ghosts = this.ghosts.filter((g) => g.t < g.max);
    for (const s of this.slashes) {
      s.t += dt;
      if (s.follow) {
        s.x = this.player.x;
        s.y = this.player.y - 14;
      }
    }
    this.slashes = this.slashes.filter((s) => s.t < s.dur);
    for (const s of this.shocks) s.t += dt;
    this.shocks = this.shocks.filter((s) => s.t < s.dur);
    for (const b of this.beams) b.t += dt;
    this.beams = this.beams.filter((b) => b.t < b.dur);
    this.parts.update(dt);
    this.ambient(dt);
    if (this.run.comboT > 0) {
      this.run.comboT -= dt;
      if (this.run.comboT <= 0) this.run.combo = 0;
    }
    if (this.mode === 'run') {
      this.updateWaves(dt);
      this.checkExit(dt);
    }
    this.interact = !this.cine && this.player.alive ? this.findInteract() : null;
    if (this.interact && this.input.hit('interact')) {
      const it = this.interact;
      this.interact = null;
      it.act();
    }
    this.updateCamera(rawDt);
    const it = this.interact as Interact | null;
    if (it && !this.ui.busy) {
      const s = this.r.cssPx;
      this.ui.prompt(it.label, (it.x - this.cam.x) * s, (it.y - this.cam.y) * s);
    } else this.ui.prompt(null);
  }

  private updatePlayer(dt: number) {
    const p = this.player;
    const s = this.stats;
    p.inv -= dt;
    p.hurtT -= dt;
    p.dashCd -= dt;
    p.sinceHit += dt;
    p.skillT = Math.max(0, p.skillT - dt);
    if (p.sinceHit > 3 && p.shield < s.maxShield && p.alive) {
      p.shieldAcc += dt;
      if (p.shieldAcc >= s.shieldRegen) {
        p.shieldAcc = 0;
        p.shield++;
        this.sfx('shield', { pitch: 1.6, vol: 0.25 });
      }
    }
    if (!p.alive || this.cine) {
      p.vx = damp(p.vx, 0, 10, dt);
      p.vy = damp(p.vy, 0, 10, dt);
      this.moveBody(p, p.vx * dt, p.vy * dt, false, true);
      return;
    }
    const [mx, my] = this.transit ? [0, 0] : this.input.move();
    if (p.dashT > 0) {
      p.dashT -= dt;
      p.vx = p.dashX * DASH_SPEED;
      p.vy = p.dashY * DASH_SPEED;
      p.ghostT -= dt;
      if (p.ghostT <= 0) {
        p.ghostT = 0.022;
        this.ghosts.push({ f: this.a.f('hero.dash'), x: p.x, y: p.y, sx: p.face, t: 0, max: 0.22, c: [0.55, 0.8, 1], a: 0.55 });
      }
    } else {
      const sp = PSPEED * s.speed * (p.skillT > 0 ? 1.12 : 1);
      p.vx = damp(p.vx, mx * sp, 16, dt);
      p.vy = damp(p.vy, my * sp, 16, dt);
      if (this.input.hit('dash') && p.dashCd <= 0) {
        let dx = mx, dy = my;
        if (!dx && !dy) { dx = Math.cos(p.aim); dy = Math.sin(p.aim); }
        const l = Math.hypot(dx, dy) || 1;
        p.dashX = dx / l;
        p.dashY = dy / l;
        p.dashT = DASH_T;
        p.dashCd = DASH_CD * s.dashCd;
        p.inv = Math.max(p.inv, DASH_IF);
        if (Math.abs(p.dashX) > 0.2) p.face = p.dashX > 0 ? 1 : -1;
        this.sfx('dash');
        this.dustFx(p.x, p.y, 3);
      }
    }
    if (this.input.hit('potion')) {
      if (this.run.potions > 0 && p.hp < s.maxHp) {
        this.run.potions--;
        p.hp = Math.min(s.maxHp, p.hp + 3);
        this.sfx('heal');
        this.parts.burst(p.x, p.y - 30, 14, [0.5, 1, 0.55], { speed: 60, g: -80, life: 0.7 });
        this.floatText(p.x, p.y - 64, '+3', [0.55, 1, 0.6]);
      } else this.sfx('deny');
    }
    if (this.input.hit('skill') && this.mode === 'run') {
      if (p.energy >= SKILL_COST && p.skillT <= 0) this.releaseEmber();
      else this.sfx('deny');
    }
    const moving = Math.abs(p.vx) + Math.abs(p.vy) > 12;
    if (moving) {
      p.walkT += dt;
      this.stepAcc += dt;
      if (this.stepAcc > 0.3 && p.dashT <= 0) {
        this.stepAcc = 0;
        this.sfx('step', { vol: 0.18, pitch: this.rng.range(0.9, 1.1) });
      }
    } else p.walkT = 0;
    if (p.swingT < 0.25) p.face = Math.cos(p.aim) >= 0 ? 1 : -1;
    else if (Math.abs(p.vx) > 8) p.face = p.vx > 0 ? 1 : -1;
    this.moveBody(p, p.vx * dt, p.vy * dt, false, true);
  }

  private releaseEmber() {
    const p = this.player;
    p.energy -= SKILL_COST;
    p.skillT = 6.5;
    this.sfx('skill');
    this.shake(0.45);
    this.shockwave(p.x, p.y - 20, 1.3);
    if (this.save.settings.flashes) this.flashFx = [1, 0.6, 0.25, 0.35];
    this.parts.burst(p.x, p.y - 24, 40, [1, 0.6, 0.2], { speed: 240, life: 0.6 });
    const base = this.sword.dmg * this.stats.dmg * 2;
    for (const e of this.enemies) {
      const d = dist(p.x, p.y, e.x, e.y);
      if (d < 100) {
        const a = Math.atan2(e.y - p.y, e.x - p.x);
        this.damageEnemy(e, base, { kx: Math.cos(a) * 320, ky: Math.sin(a) * 320 });
      }
    }
    if (this.boss && dist(p.x, p.y, this.boss.x, this.boss.y) < 100 + this.boss.r) this.damageBoss(this.boss, base);
    this.bullets = this.bullets.filter((b) => b.friendly || dist(b.x, b.y, p.x, p.y) > 110);
  }

  comboMul() {
    return 1 + Math.min(0.5, this.run.combo * 0.01);
  }

  private updateAttack(dt: number) {
    const p = this.player;
    p.swingT += dt;
    p.swingCd -= dt;
    if (!p.alive || this.cine) return;
    const sw = this.sword;
    const cx = p.x, cy = p.y - 14;
    let bd = 1e9, tx = 0, ty = 0, tr = 0;
    for (const e of this.enemies) {
      if (e.state === 'spawn' || e.alpha < 0.5) continue;
      const ey = e.y - 10 * e.scale - e.z;
      const d = dist(cx, cy, e.x, ey) - e.r;
      if (d < bd) { bd = d; tx = e.x; ty = ey; tr = e.r; }
    }
    const b = this.boss;
    if (b && b.awake && !b.dead && b.alpha > 0.5 && b.z < 20) {
      const by = b.y - Math.min(30, b.r);
      const d = dist(cx, cy, b.x, by) - b.r;
      if (d < bd) { bd = d; tx = b.x; ty = by; tr = b.r; }
    }
    if (bd > sw.range) {
      for (const pr of this.props) {
        if (pr.dead || pr.p.kind !== 'break') continue;
        const d = dist(cx, cy, pr.p.x, pr.p.y - 8) - 8;
        if (d < bd) { bd = d; tx = pr.p.x; ty = pr.p.y - 8; tr = 8; }
      }
    }
    if (bd < sw.range + 70) {
      p.aim = Math.atan2(ty - cy, tx - cx);
    } else if (Math.abs(p.vx) + Math.abs(p.vy) > 20) {
      const a = Math.atan2(p.vy, p.vx);
      p.aim += angleDiff(p.aim, a) * Math.min(1, dt * 12);
    }
    void tr;
    if (bd <= sw.range - 6 && p.swingCd <= 0 && p.dashT <= 0) this.swing();
  }

  private swing() {
    const p = this.player;
    const sw = this.sword;
    const s = this.stats;
    const skill = p.skillT > 0;
    const rate = sw.rate * s.atkSpeed * (skill ? 1.65 : 1);
    p.swingCd = 1 / rate;
    p.swingT = 0;
    p.swingSide = (p.swingSide * -1) as 1 | -1;
    p.swingId++;
    const arc = sw.arc * (skill ? 1.15 : 1);
    p.swingFrom = p.aim - (p.swingSide * arc) / 2;
    p.swingTo = p.aim + (p.swingSide * arc) / 2;
    const cx = p.x, cy = p.y - 14;
    const color: RGB = skill ? [1, 0.58, 0.22] : sw.color;
    this.slashes.push({ x: cx, y: cy, a0: p.swingFrom, a1: p.swingTo, rad: sw.range + 2, width: 12 + this.run.stage * 1.5, t: 0, dur: 0.17, c: color, follow: true });
    this.sfx('swing', { pitch: this.rng.range(0.94, 1.06) * (1 - this.run.stage * 0.04), vol: 0.55 });
    const base = sw.dmg * s.dmg * (skill ? 1.35 : 1) * this.comboMul();
    const half = arc / 2 + 0.2;
    let hits = 0;
    let crits = false;
    for (const e of this.enemies) {
      if (e.state === 'dead' || e.state === 'spawn' || e.alpha < 0.5) continue;
      const ey = e.y - 10 * e.scale - e.z;
      const d = dist(cx, cy, e.x, ey);
      if (d > sw.range + e.r) continue;
      const ka = Math.atan2(ey - cy, e.x - cx);
      if (d > e.r + 12 && Math.abs(angleDiff(p.aim, ka)) > half) continue;
      const crit = this.rng.chance(s.crit);
      this.damageEnemy(e, base * (crit ? s.critDmg : 1) * this.rng.range(0.9, 1.1), { crit, kx: Math.cos(ka) * 170, ky: Math.sin(ka) * 170 });
      if (sw.burn && (e.state as string) !== 'dead') { e.burnT = 2; e.burn = 0.5; }
      this.hitSpark(e.x - Math.cos(ka) * e.r * 0.5, ey - Math.sin(ka) * e.r * 0.5, ka, crit);
      hits++;
      crits ||= crit;
    }
    const b = this.boss;
    if (b && b.awake && !b.dead && !b.inv && b.z < 20) {
      const by = b.y - Math.min(30, b.r);
      const d = dist(cx, cy, b.x, by);
      const ka = Math.atan2(by - cy, b.x - cx);
      if (d < sw.range + b.r && (d < b.r + 12 || Math.abs(angleDiff(p.aim, ka)) < half + 0.3)) {
        const crit = this.rng.chance(s.crit);
        this.damageBoss(b, base * (crit ? s.critDmg : 1) * this.rng.range(0.9, 1.1), { crit });
        if (sw.burn) { b.burnT = 2; b.burn = 0.5; }
        this.hitSpark(b.x - Math.cos(ka) * b.r * 0.6, by - Math.sin(ka) * b.r * 0.4, ka, crit);
        hits++;
        crits ||= crit;
      }
    }
    for (const pr of this.props) {
      if (pr.dead || pr.p.kind !== 'break') continue;
      if (dist(cx, cy, pr.p.x, pr.p.y - 8) < sw.range + 6) this.hitProp(pr);
    }
    // the blade cuts bullets out of the air
    let cut = 0;
    for (const bl of this.bullets) {
      if (bl.friendly || bl.dead || bl.lob) continue;
      const d = dist(cx, cy, bl.x, bl.y);
      if (d > sw.range + 4) continue;
      if (Math.abs(angleDiff(p.aim, Math.atan2(bl.y - cy, bl.x - cx))) > half) continue;
      bl.dead = true;
      cut++;
      this.parts.burst(bl.x, bl.y, 4, bl.color, { speed: 90, life: 0.25 });
    }
    if (cut && this.time - this.lastDeflect > 0.08) {
      this.lastDeflect = this.time;
      this.sfx('block', { pitch: 1.3, vol: 0.45 });
    }
    if (sw.wave || skill) {
      const wv = sw.wave ?? { dmg: 0.5, speed: 240, range: 120 };
      this.shoot(cx + Math.cos(p.aim) * 18, cy + Math.sin(p.aim) * 18, p.aim, wv.speed, {
        kind: 'wave', friendly: true, dmg: base * wv.dmg, r: 12, pierce: true, life: wv.range / wv.speed, color, hit: new Set(),
      });
    }
    if (hits) {
      p.energy = Math.min(s.maxEnergy, p.energy + Math.min(9, hits * 3));
      this.hitstop = Math.max(this.hitstop, crits ? 0.07 : 0.045);
      this.shake(crits ? 0.16 : 0.07);
      this.run.combo += hits;
      this.run.comboT = 2.6;
      this.run.bestCombo = Math.max(this.run.bestCombo, this.run.combo);
      this.run.hits += hits;
      this.sfx(crits ? 'crit' : 'hit', { pitch: this.rng.range(0.92, 1.08) });
      const per = sw.heal ? 24 : s.lifesteal;
      if (per > 0) {
        this.healHits += hits;
        if (this.healHits >= per) {
          this.healHits = 0;
          if (p.hp < s.maxHp) {
            p.hp++;
            this.floatText(p.x, p.y - 64, '+1', [0.55, 1, 0.6]);
          }
        }
      }
    }
    p.vx += Math.cos(p.aim) * 30;
    p.vy += Math.sin(p.aim) * 30;
  }

  private hitProp(pr: PropInst) {
    pr.hp--;
    pr.flash = 1;
    pr.wob = 1;
    this.sfx('hit', { pitch: 0.7, vol: 0.5 });
    const f = this.a.f(pr.p.frame);
    this.parts.burst(pr.p.x, pr.p.y - f.h * 0.5, 5, [0.6, 0.45, 0.3], { speed: 90, life: 0.4, add: false, size: 2 });
    if (pr.hp <= 0) {
      pr.dead = true;
      pr.p.gone = true;
      this.parts.burst(pr.p.x, pr.p.y - f.h * 0.5, 14, [0.55, 0.4, 0.28], { speed: 150, life: 0.6, add: false, size: 3 });
      this.dustFx(pr.p.x, pr.p.y, 3);
      this.sfx('kill', { pitch: 0.6, vol: 0.6 });
      this.shake(0.1);
      const roll = this.rng.next();
      if (roll < 0.5) for (let i = 0; i < this.rng.int(1, 3); i++) this.pickups.push(this.mkPickup('ember', pr.p.x, pr.p.y - 8));
      else if (roll < 0.58) this.pickups.push(this.mkPickup('mana', pr.p.x, pr.p.y));
      else if (roll < 0.62) this.pickups.push(this.mkPickup('potion', pr.p.x, pr.p.y));
    }
  }

  private updateBullets(dt: number) {
    const p = this.player;
    for (const b of this.bullets) {
      if (b.dead) continue;
      b.t += dt;
      b.life -= dt;
      if (b.lob) {
        const k = Math.min(1, b.t / b.lob.dur);
        b.x = lerp(b.lob.sx, b.lob.tx, k);
        b.y = lerp(b.lob.sy, b.lob.ty, k);
        if (k >= 1) {
          b.dead = true;
          this.hurtCircle(b.x, b.y, b.r, b.dmg);
          this.impact(b.x, b.y, 0.3, b.color);
        }
        continue;
      }
      if (b.turn && !b.friendly) {
        const a = Math.atan2(b.vy, b.vx);
        const want = Math.atan2(p.y - 14 - b.y, p.x - b.x);
        const na = a + clamp(angleDiff(a, want), -b.turn * dt, b.turn * dt);
        const sp = Math.hypot(b.vx, b.vy);
        b.vx = Math.cos(na) * sp;
        b.vy = Math.sin(na) * sp;
      }
      b.x += b.vx * dt;
      b.y += b.vy * dt;
      if (!b.ignoreWalls && (b.x < 2 || b.x > this.W - 2 || b.y < 2 || b.y > this.H)) {
        b.dead = true;
        if (!b.friendly) this.parts.burst(b.x, b.y, 3, b.color, { speed: 60, life: 0.2 });
        continue;
      }
      if (!b.ignoreWalls) {
        for (const pr of this.props) {
          if (pr.dead || pr.p.r <= 0) continue;
          if (dist(b.x, b.y + 6, pr.p.x, pr.p.y) < pr.p.r + 2) {
            if (b.friendly && pr.p.kind === 'break') this.hitProp(pr);
            if (!b.friendly || pr.p.kind !== 'break') {
              b.dead = true;
              this.parts.burst(b.x, b.y, 3, b.color, { speed: 60, life: 0.2 });
            }
            break;
          }
        }
        if (b.dead) continue;
      }
      if (b.friendly) {
        for (const e of this.enemies) {
          if (e.state === 'dead' || e.state === 'spawn' || b.hit?.has(e)) continue;
          if (dist(b.x, b.y, e.x, e.y - 10 * e.scale) < b.r + e.r) {
            b.hit?.add(e);
            const a = Math.atan2(b.vy, b.vx);
            this.damageEnemy(e, b.dmg, { kx: Math.cos(a) * 90, ky: Math.sin(a) * 90 });
            if (this.sword.burn && (e.state as string) !== 'dead') { e.burnT = 2; e.burn = 0.5; }
            if (!b.pierce) { b.dead = true; break; }
          }
        }
        const bs = this.boss;
        if (bs && !b.dead && bs.awake && !bs.dead && !bs.inv && bs.z < 20 && !b.hit?.has(bs)) {
          if (dist(b.x, b.y, bs.x, bs.y - Math.min(30, bs.r)) < b.r + bs.r) {
            b.hit?.add(bs);
            this.damageBoss(bs, b.dmg);
            if (!b.pierce) b.dead = true;
          }
        }
      } else if (p.alive && dist(b.x, b.y, p.x, p.y - 14) < b.r + 5) {
        b.dead = true;
        this.hurtPlayer(b.dmg, b.x - b.vx * 0.05, b.y - b.vy * 0.05);
      }
      if (b.life <= 0) b.dead = true;
    }
    this.bullets = this.bullets.filter((b) => !b.dead);
  }

  private updateTeles(dt: number) {
    for (const t of this.teles) {
      t.t += dt;
      if (t.t >= t.dur) t.done?.();
    }
    this.teles = this.teles.filter((t) => t.t < t.dur);
  }

  private updatePickups(dt: number) {
    const p = this.player;
    for (const k of this.pickups) {
      if (k.dead) continue;
      k.t += dt;
      const magnet = (k.kind === 'ember' || k.kind === 'gem') && k.t > 0.45 && p.alive;
      if (magnet) {
        const dx = p.x - k.x, dy = p.y - 16 - k.y;
        const d = Math.hypot(dx, dy) || 1;
        const sp = 120 + (k.t - 0.45) * 520;
        k.vx = (dx / d) * sp;
        k.vy = (dy / d) * sp;
        k.z = damp(k.z, 0, 8, dt);
        k.x += k.vx * dt;
        k.y += k.vy * dt;
        if (d < 10) this.collect(k);
        continue;
      }
      if (k.z > 0 || k.vz !== 0) {
        k.vz -= 460 * dt;
        k.z += k.vz * dt;
        if (k.z <= 0) {
          k.z = 0;
          if (k.vz < -70) {
            k.vz *= -0.38;
            k.vx *= 0.6;
            k.vy *= 0.6;
          } else k.vz = 0;
        }
      }
      const fr = Math.exp(-3 * dt);
      k.vx *= fr;
      k.vy *= fr;
      k.x = clamp(k.x + k.vx * dt, 10, this.W - 10);
      k.y = clamp(k.y + k.vy * dt, 22, this.H - 8);
      const d = dist(k.x, k.y, p.x, p.y);
      if (p.alive && k.t > 0.35 && d < 16 && (k.kind === 'heart' || k.kind === 'mana' || k.kind === 'potion' || k.kind === 'equip')) this.collect(k);
    }
    this.pickups = this.pickups.filter((k) => !k.dead);
  }

  private updateProps(dt: number) {
    for (const pr of this.props) {
      pr.flash = Math.max(0, pr.flash - dt * 8);
      pr.wob = Math.max(0, pr.wob - dt * 5);
    }
    this.props = this.props.filter((pr) => !pr.dead);
  }

  private updateWaves(dt: number) {
    if (!this.locked || this.room.kind === 'boss') return;
    if (this.waveT > 0) {
      this.waveT -= dt;
      if (this.waveT <= 0) this.spawnWave();
      return;
    }
    if (this.liveMobs() === 0) {
      if (this.wavesLeft > 0) this.waveT = 0.75;
      else this.roomCleared();
    }
  }

  private checkExit(dt: number) {
    const p = this.player;
    if (this.transit || this.cine || !p.alive) {
      if (this.transit) {
        this.transit.t += dt;
        if (this.transit.t > 0.2 && !this.transit.done) {
          this.transit.done = true;
          const d = this.transit.dir;
          this.enterRoom(this.room.doors[d]!, d);
          this.fadeTarget = 0;
          this.fadeSpeed = 4;
          this.transit = null;
        }
      }
      return;
    }
    let dir: Dir | null = null;
    if (p.y < -16) dir = 'n';
    else if (p.y > this.H + 16) dir = 's';
    else if (p.x < -16) dir = 'w';
    else if (p.x > this.W + 16) dir = 'e';
    if (dir && this.room.doors[dir] !== undefined) {
      this.transit = { dir, t: 0, done: false };
      this.fadeColor = 0;
      this.fadeTarget = 1;
      this.fadeSpeed = 6;
    }
  }

  // ------------------------------------------------------------ camera
  private camTarget() {
    const p = this.player;
    const vw = this.r.vw, vh = this.r.vh;
    let tx = p.x + Math.cos(p.aim) * 14 - vw / 2;
    let ty = p.y - 26 + Math.sin(p.aim) * 10 - vh / 2;
    const minX = -44, maxX = this.W + 44 - vw;
    const minY = -116, maxY = this.H + 40 - vh;
    tx = maxX < minX ? (minX + maxX) / 2 : clamp(tx, minX, maxX);
    ty = maxY < minY ? (minY + maxY) / 2 : clamp(ty, minY, maxY);
    return { x: tx, y: ty };
  }

  private updateCamera(dt: number) {
    const t = this.camTarget();
    this.cam.x = damp(this.cam.x, t.x, 7, dt);
    this.cam.y = damp(this.cam.y, t.y, 7, dt);
    const amt = this.trauma * this.trauma * 7 * this.save.settings.shake;
    const tt = this.real * 37;
    this.cam.sx = amt * (Math.sin(tt * 1.13) * 0.6 + Math.sin(tt * 2.71) * 0.4);
    this.cam.sy = amt * (Math.sin(tt * 1.37 + 1.7) * 0.6 + Math.sin(tt * 3.1) * 0.4);
  }

  // ------------------------------------------------------------ ambience
  private ambient(dt: number) {
    const vw = this.r.vw, vh = this.r.vh;
    const kind = this.mode === 'hub' ? 'fireflies' : this.region.particle;
    const rate = kind === 'embers' ? 14 : kind === 'fireflies' ? 3 : 7;
    this.ambientAcc += dt * rate;
    while (this.ambientAcc > 1) {
      this.ambientAcc--;
      const x = this.cam.x + this.rng.range(-20, vw + 20);
      const y = this.cam.y + this.rng.range(0, vh + 40);
      switch (kind) {
        case 'leaves':
          this.parts.spawn({ x, y: y - 40, z: 120, vx: this.rng.range(8, 24), vy: this.rng.range(-4, 4), vz: -24, g: 0, life: 5, size: 2, size1: 2, r: 0.55, gc: 0.62, b: 0.25, add: false, a: 0.9 });
          break;
        case 'ash':
          this.parts.spawn({ x, y: y - 40, z: 130, vx: this.rng.range(-6, 10), vz: -18, g: 0, life: 6, size: 1, size1: 1, r: 0.72, gc: 0.7, b: 0.72, add: false, a: 0.8 });
          break;
        case 'spores':
          this.parts.spawn({ x, y, z: 2, vx: this.rng.range(-6, 6), vz: this.rng.range(8, 16), g: 0, life: 4, size: 2, size1: 1, r: 0.45, gc: 1, b: 0.55, add: true, a: 0.7 });
          break;
        case 'embers':
          this.parts.spawn({ x, y, z: 0, vx: this.rng.range(-10, 14), vz: this.rng.range(25, 55), g: 0, life: 3, size: 2, size1: 1, r: 1, gc: 0.5, b: 0.15, add: true });
          break;
        case 'void':
          this.parts.spawn({ x, y, z: 0, vx: this.rng.range(-5, 5), vz: this.rng.range(10, 22), g: 0, life: 4, size: 2, size1: 1, r: 0.7, gc: 0.35, b: 1, add: true, a: 0.8 });
          break;
        case 'fireflies':
          this.parts.spawn({ x, y, z: this.rng.range(10, 40), vx: this.rng.range(-12, 12), vy: this.rng.range(-8, 8), vz: this.rng.range(-4, 4), g: 0, life: 5, size: 2, size1: 1, r: 0.9, gc: 1, b: 0.45, add: true, a: 0.8 });
          break;
      }
    }
    if (this.mode === 'hub' && this.rng.chance(dt * 9)) {
      this.parts.spawn({ x: this.W / 2 + this.rng.range(-8, 8), y: 250, z: 22, vx: this.rng.range(-10, 10), vz: this.rng.range(30, 60), g: 0, life: 1.6, size: 2, size1: 1, r: 1, gc: 0.6, b: 0.2, add: true });
    }
    if (this.player.skillT > 0 && this.rng.chance(dt * 40)) {
      const p = this.player;
      const a = this.rng.range(0, TAU);
      this.parts.spawn({ x: p.x + Math.cos(a) * 14, y: p.y + Math.sin(a) * 6, z: this.rng.range(0, 30), vz: this.rng.range(30, 70), g: 0, life: 0.6, size: 2, size1: 1, r: 1, gc: 0.55, b: 0.2, add: true });
    }
  }

  // ------------------------------------------------------------ render
  render() {
    const r = this.r;
    const A = this.a;
    const camX = this.cam.x + this.cam.sx;
    const camY = this.cam.y + this.cam.sy;
    r.setCamera(camX, camY);
    const hub = this.mode === 'hub';
    const clear: RGB = hub ? [0.03, 0.03, 0.06] : this.region.clear;
    r.beginScene(clear[0], clear[1], clear[2]);
    this.drawRoomBack();
    // decals
    for (const pr of this.props) if (pr.p.kind === 'decor') r.draw(A.f(pr.p.frame), pr.p.x, pr.p.y, { sx: pr.p.flip ? -1 : 1, a: 0.9 });
    // shadows
    const sh = (x: number, y: number, w: number, a = 1) => r.drawRect(this.shadow, x - w / 2, y - w * 0.18, w, w * 0.36, { a });
    const p = this.player;
    sh(p.x, p.y, 26);
    for (const e of this.enemies) sh(e.x, e.y, e.r * 2.6, e.alpha * (e.def.flying ? 0.6 : 1));
    if (this.boss) sh(this.boss.x, this.boss.y, this.boss.r * 2.6 * (1 - Math.min(0.6, this.boss.z / 300)), this.boss.alpha || (this.boss.z > 0 ? 1 : 0));
    for (const k of this.pickups) if (k.kind !== 'portal' && k.kind !== 'shop') sh(k.x, k.y, k.kind === 'chest' || k.kind === 'goldchest' ? 30 : 12, 0.7);
    for (const n of this.npcs) if (!n.spirit) sh(n.x, n.y, 26);
    for (const b of this.bullets) if (b.lob) sh(b.x, b.y, 12, 0.6);
    if (hub) sh(this.W / 2, 252, 44, 0.8);

    // y-sorted sprites
    type D = { y: number; f: () => void };
    const list: D[] = [];
    for (const pr of this.props) {
      if (pr.p.kind === 'decor') continue;
      list.push({ y: pr.p.y, f: () => this.drawProp(pr) });
    }
    for (const k of this.pickups) list.push({ y: k.y, f: () => this.drawPickup(k) });
    for (const e of this.enemies) list.push({ y: e.y, f: () => this.drawEnemy(e) });
    if (this.boss) {
      const b = this.boss;
      list.push({ y: b.y, f: () => this.drawBoss(b) });
    }
    for (const n of this.npcs) list.push({ y: n.y, f: () => this.drawNpc(n) });
    list.push({ y: p.y, f: () => this.drawPlayer() });
    if (hub) list.push({ y: 250, f: () => r.draw(A.f(`village.fire${Math.floor(this.fireT * 9) % 4}`), this.W / 2, 252) });
    list.sort((a, b) => a.y - b.y);
    for (const d of list) d.f();
    this.drawRoomFront();

    // ---- lights
    const amb: RGB = hub ? HUB_AMBIENT : this.region.ambient;
    r.beginLights(amb[0], amb[1], amb[2]);
    const skill = p.skillT > 0;
    r.lightAt(p.x, p.y - 10, skill ? 180 : 165, 1, skill ? 0.7 : 0.86, skill ? 0.42 : 0.68, skill ? 0.55 : 0.36);
    const sc = this.sword.color;
    if (this.run.stage >= 2) r.lightAt(p.x, p.y - 24, 80, sc[0], sc[1], sc[2], 0.12 + this.run.stage * 0.03);
    const lc = hub ? ([1, 0.68, 0.38] as RGB) : this.region.lightColor;
    for (const pr of this.props) {
      if (pr.p.kind !== 'light') continue;
      const f = A.f(pr.p.frame);
      const fl = 0.85 + Math.sin(this.real * 9 + pr.p.x) * 0.06 + Math.sin(this.real * 23 + pr.p.y) * 0.04;
      r.lightAt(pr.p.x, pr.p.y - f.h * 0.75, 130, lc[0], lc[1], lc[2], fl * 0.42);
    }
    if (hub) {
      const fl = 1 + Math.sin(this.real * 11) * 0.06 + Math.sin(this.real * 27) * 0.05;
      r.lightAt(this.W / 2, 240, 210, 1, 0.6, 0.3, 0.52 * fl);
    }
    let nb = 0;
    for (const b of this.bullets) {
      if (nb++ > 70) break;
      r.lightAt(b.x, b.y, b.friendly ? 50 : 34, b.color[0], b.color[1], b.color[2], 0.28);
    }
    for (const k of this.pickups) {
      if (k.kind === 'portal') r.lightAt(k.x, k.y - 30, 150, 0.55, 0.85, 1, 0.55);
      else if (k.kind === 'gem') r.lightAt(k.x, k.y - 6, 26, 0.8, 0.5, 1, 0.35);
      else if (k.kind === 'equip' && k.equip && k.equip.tier >= 2) {
        const c = hexRgb(TIER_COLOR[k.equip.tier]);
        r.lightAt(k.x, k.y - 8, 40, c[0], c[1], c[2], 0.35);
      }
    }
    for (const n of this.npcs) if (n.spirit) r.lightAt(n.x, n.y - 30, 70, 1, 0.9, 0.6, 0.3);
    if (this.boss && this.boss.id === 'caldera' && this.boss.pose === 'breath') r.lightAt(this.boss.x + this.boss.face * 50, this.boss.y - 30, 160, 1, 0.5, 0.15, 0.45);
    for (const s of this.slashes) {
      const k = 1 - s.t / s.dur;
      const am = (s.a0 + s.a1) / 2;
      r.lightAt(s.x + Math.cos(am) * s.rad * 0.6, s.y + Math.sin(am) * s.rad * 0.6, 60, s.c[0], s.c[1], s.c[2], 0.3 * k);
    }
    for (const t of this.teles) r.lightAt(t.x, t.y, Math.min(90, t.r + 20), t.color[0], t.color[1] * 0.6, t.color[2] * 0.6, 0.14);

    // ---- emissive
    r.beginEmissive();
    this.drawTeles();
    for (const pr of this.props) {
      if (pr.p.kind !== 'light') continue;
      const f = A.f(pr.p.frame);
      const fl = 0.75 + Math.sin(this.real * 13 + pr.p.x) * 0.15;
      r.glowAt(pr.p.x, pr.p.y - f.h * 0.8, 12, lc[0] * fl, lc[1] * fl, lc[2] * fl, 0.9);
    }
    if (hub) {
      const fl = 0.8 + Math.sin(this.real * 17) * 0.1;
      r.glowAt(this.W / 2, 232, 34, 1 * fl, 0.55 * fl, 0.2 * fl, 0.8);
    }
    for (const g of this.ghosts) {
      const k = 1 - g.t / g.max;
      r.draw(g.f, g.x, g.y, { sx: g.sx, flash: 1, fr: g.c[0], fg: g.c[1], fb: g.c[2], a: g.a * k });
    }
    for (const s of this.slashes) {
      const k = s.t / s.dur;
      const prog = s.follow ? easeOutCubic(Math.min(1, k * 1.6)) : 1;
      const a1 = s.a0 + (s.a1 - s.a0) * prog;
      const a0 = s.a0 + (s.a1 - s.a0) * Math.max(0, prog - 0.85 + k * 0.6);
      const al = (1 - k) * 0.95;
      crescent(r, s.x, s.y, s.rad, s.width, a0, a1, s.c, al);
      crescent(r, s.x, s.y, s.rad - 2, s.width * 0.35, a0, a1, [1, 1, 1], al * 0.8);
    }
    for (const bm of this.beams) {
      const k = 1 - bm.t / bm.dur;
      beam(r, bm.x, bm.y, bm.ang, bm.len, bm.w * k, bm.c, 0.9 * k);
      beam(r, bm.x, bm.y, bm.ang, bm.len, bm.w * 0.3 * k, [1, 1, 1], 0.9 * k);
    }
    this.drawBullets();
    this.parts.draw(r, true, r.white);
    if (skill) {
      const k = 0.5 + Math.sin(this.real * 10) * 0.15;
      r.glowAt(p.x, p.y - 22, 34, 1 * k, 0.5 * k, 0.15 * k, 0.8);
    }
    if (this.run.stage >= 3 && p.alive) {
      const tip = this.swordTip();
      r.glowAt(tip.x, tip.y, 8 + this.run.stage, sc[0] * 0.8, sc[1] * 0.8, sc[2] * 0.8, 0.9);
    }
    for (const k of this.pickups) {
      if (k.kind === 'ember') r.glowAt(k.x, k.y - 5 - k.z, 6, 1, 0.5, 0.15, 0.7);
      if (k.kind === 'portal') {
        const pulse = 0.7 + Math.sin(this.real * 4) * 0.2;
        r.glowAt(k.x, k.y - 34, 38, 0.3 * pulse, 0.6 * pulse, 1 * pulse, 0.8);
      }
    }
    for (const n of this.npcs) if (n.spirit) r.glowAt(n.x, n.y - 30 + Math.sin(n.t * 2) * 3, 24, 0.32, 0.28, 0.18, 0.45);
    this.drawDoorBarriers();

    // ---- unlit overlay
    r.overlayNormal();
    this.parts.draw(r, false, r.white);
    this.parts.drawTexts(r);

    const fx: PostFX = {
      bloom: 0.7,
      bloomThreshold: 0.74,
      vignette: 0.55,
      aberration: 0.15 + this.trauma * 1.2 + this.hurtFx * 0.8,
      saturation: (hub ? 1.02 : this.region.saturation) * (1 - this.desat * 0.85) * (skill ? 1.12 : 1),
      contrast: 1.06,
      tint: hub ? [1.02, 0.99, 1.0] : this.region.tint,
      flash: this.save.settings.flashes ? this.flashFx : [1, 1, 1, Math.min(0.15, this.flashFx[3])],
      hurt: this.hurtFx * 0.8 + (p.alive && p.hp <= 1 && this.mode === 'run' ? 0.25 + Math.sin(this.real * 5) * 0.12 : 0),
      waves: this.shocks.map((s) => {
        const k = s.t / s.dur;
        return { x: s.x - camX, y: s.y - camY, r: 10 + easeOutCubic(k) * 150, s: s.s * 3 * (1 - k) };
      }),
      fade: this.fadeColor ? 0 : this.fade,
      grain: 0.03,
    };
    if (this.fadeColor && this.fade > 0) fx.flash = [1, 0.98, 0.94, Math.max(fx.flash[3], this.fade)];
    r.present(fx, this.real);
  }

  private tile(name: string, x: number, y: number, dim = 1) {
    this.r.draw(this.a.f(name), x, y, dim === 1 ? undefined : { r: dim, g: dim, b: dim });
  }

  private drawRoomBack() {
    const T = TILE;
    const ts = this.tileset;
    const room = this.room;
    const cols = room.cols, rows = room.rows;
    const c = (cols - 1) / 2;
    const m = (rows - 1) / 2;
    const hasN = room.doors.n !== undefined, hasS = room.doors.s !== undefined, hasW = room.doors.w !== undefined, hasE = room.doors.e !== undefined;
    for (let ty = 0; ty < rows; ty++)
      for (let tx = 0; tx < cols; tx++) this.tile(`${ts}.floor${room.floor[ty * cols + tx]}`, tx * T, ty * T);
    // corridors
    const v = (a: number, b: number) => ((a * 7 + b * 13) & 0xffff) % 3;
    for (let k = -1; k <= 1; k++) {
      if (hasN) { this.tile(`${ts}.floor${v(k, 1)}`, (c + k) * T, -T, 0.75); this.tile(`${ts}.floor${v(k, 2)}`, (c + k) * T, -2 * T, 0.45); }
      if (hasS) { this.tile(`${ts}.floor${v(k, 3)}`, (c + k) * T, rows * T, 0.75); this.tile(`${ts}.floor${v(k, 4)}`, (c + k) * T, (rows + 1) * T, 0.45); }
      if (hasW) { this.tile(`${ts}.floor${v(k, 5)}`, -T, (m + k) * T, 0.75); this.tile(`${ts}.floor${v(k, 6)}`, -2 * T, (m + k) * T, 0.45); }
      if (hasE) { this.tile(`${ts}.floor${v(k, 7)}`, cols * T, (m + k) * T, 0.75); this.tile(`${ts}.floor${v(k, 8)}`, (cols + 1) * T, (m + k) * T, 0.45); }
    }
    // north wall face
    for (let tx = 0; tx < cols; tx++) {
      if (hasN && Math.abs(tx - c) <= 1) continue;
      this.tile(`${ts}.wall${v(tx, 9) % 3}`, tx * T, -2 * T);
    }
    if (hasN && this.locked) this.r.draw(this.a.f('pk.gate'), (c + 0.5) * T, 6);
    if (this.mode === 'hub') this.r.draw(this.a.f('pk.gate'), (c + 0.5) * T, 6);
  }

  private drawRoomFront() {
    const T = TILE;
    const ts = this.tileset;
    const room = this.room;
    const cols = room.cols, rows = room.rows;
    const c = (cols - 1) / 2;
    const m = (rows - 1) / 2;
    const hasN = room.doors.n !== undefined, hasS = room.doors.s !== undefined, hasW = room.doors.w !== undefined, hasE = room.doors.e !== undefined;
    const v = (a: number, b: number) => ((a * 5 + b * 11) & 0xffff) % 3;
    for (let tx = -1; tx <= cols; tx++) {
      if (!(hasN && Math.abs(tx - c) <= 1)) this.tile(`${ts}.top${v(tx, 1)}`, tx * T, -3 * T);
      if (!(hasS && Math.abs(tx - c) <= 1)) this.tile(`${ts}.top${v(tx, 2)}`, tx * T, rows * T);
    }
    for (let ty = -2; ty < rows; ty++) {
      if (!(hasW && Math.abs(ty - m) <= 1)) this.tile(`${ts}.top${v(ty, 3)}`, -T, ty * T);
      if (!(hasE && Math.abs(ty - m) <= 1)) this.tile(`${ts}.top${v(ty, 4)}`, cols * T, ty * T);
    }
  }

  private drawDoorBarriers() {
    if (!this.locked || this.mode !== 'run') return;
    const room = this.room;
    const W = this.W, H = this.H;
    const c = this.region.lightColor;
    const k = 0.55 + Math.sin(this.real * 6) * 0.15;
    const bar = (x0: number, y0: number, x1: number, y1: number) => {
      const ang = Math.atan2(y1 - y0, x1 - x0);
      const l = Math.hypot(x1 - x0, y1 - y0);
      for (let i = 0; i < 3; i++) beam(this.r, x0, y0 + i * 3 - 3, ang, l, 2, c, k * (i === 1 ? 1 : 0.5));
    };
    if (room.doors.s !== undefined) bar(W / 2 - DOOR, H + 2, W / 2 + DOOR, H + 2);
    if (room.doors.w !== undefined) for (let i = 0; i < 3; i++) beam(this.r, -2 + i * 3, H / 2 + 6 - DOOR, Math.PI / 2, DOOR * 2, 2, c, k * (i === 1 ? 1 : 0.5));
    if (room.doors.e !== undefined) for (let i = 0; i < 3; i++) beam(this.r, W - 1 + i * 3, H / 2 + 6 - DOOR, Math.PI / 2, DOOR * 2, 2, c, k * (i === 1 ? 1 : 0.5));
  }

  private drawProp(pr: PropInst) {
    const f = this.a.f(pr.p.frame);
    const p = this.player;
    // see-through when the hero walks behind something tall
    let a = 1;
    if (f.h > 50 && p.y < pr.p.y && p.y > pr.p.y - f.h && Math.abs(p.x - pr.p.x) < f.w * 0.5) a = 0.55;
    const wob = pr.wob ? Math.sin(pr.wob * 30) * pr.wob * 2 : 0;
    this.r.draw(f, pr.p.x + wob, pr.p.y, { sx: pr.p.flip ? -1 : 1, flash: pr.flash, a });
  }

  private drawPickup(k: Pickup) {
    const r = this.r;
    const A = this.a;
    const bob = k.kind === 'ember' || k.kind === 'gem' || k.kind === 'equip' || k.kind === 'heart' || k.kind === 'mana' || k.kind === 'potion' ? Math.sin(this.real * 4 + k.x) * 1.5 : 0;
    const y = k.y - k.z + (k.z === 0 ? bob - 1 : 0);
    switch (k.kind) {
      case 'ember': r.draw(A.f('pk.ember'), k.x, y); break;
      case 'gem': r.draw(A.f('pk.gem'), k.x, y); break;
      case 'heart': r.draw(A.f('pk.heart'), k.x, y); break;
      case 'mana': r.draw(A.f('pk.mana'), k.x, y); break;
      case 'potion': r.draw(A.f('pk.potion'), k.x, y); break;
      case 'equip': if (k.equip) r.draw(A.f(`eq.${k.equip.slot}${k.equip.tier}`), k.x, y + 10); break;
      case 'chest': r.draw(A.f(k.opened ? 'pk.chestopen' : 'pk.chest'), k.x, k.y); break;
      case 'goldchest': r.draw(A.f(k.opened ? 'pk.goldchestopen' : 'pk.goldchest'), k.x, k.y); break;
      case 'portal': r.draw(A.f('pk.portal'), k.x, k.y); break;
      case 'shop': {
        r.draw(A.f('pk.pedestal'), k.x, k.y);
        const item = SHOP_ITEMS.find((s) => s.id === k.item);
        if (item && !k.sold) r.draw(A.f(item.frame), k.x, k.y - 22 + Math.sin(this.real * 3 + k.x) * 2);
        break;
      }
    }
  }

  private drawEnemy(e: Enemy) {
    const r = this.r;
    let name = enemyFrame(this, e);
    let tint: RGB = [1, 1, 1];
    if (e.clone) {
      name = 'niren.clone';
      tint = [0.7, 1, 0.8];
    }
    const f = this.a.f(name);
    const shake = e.state === 'windup' ? Math.sin(this.time * 60) * 1 : 0;
    const flash = e.state === 'spawn' ? 1 - e.alpha : e.flash;
    const fr = e.shell ? 0.8 : 1, fg = e.shell ? 0.8 : 1, fb = e.shell ? 0.9 : 1;
    if (e.elite) {
      const k = 0.5 + Math.sin(this.real * 6) * 0.2;
      r.draw(f, e.x - 1, e.y - e.z, { sx: e.face * e.scale, sy: e.scale, flash: 1, fr: 1, fg: 0.35, fb: 0.2, a: k * e.alpha });
      r.draw(f, e.x + 1, e.y - e.z, { sx: e.face * e.scale, sy: e.scale, flash: 1, fr: 1, fg: 0.35, fb: 0.2, a: k * e.alpha });
    }
    r.draw(f, e.x + shake, e.y - e.z, { sx: e.face * e.scale, sy: e.scale, flash: Math.max(flash, e.shell * 0.35), fr, fg, fb, a: e.alpha * (e.clone ? 0.75 : 1), r: tint[0], g: tint[1], b: tint[2] });
    if (e.burnT > 0 && this.rng.chance(0.3)) this.parts.spawn({ x: e.x + this.rng.range(-6, 6), y: e.y, z: this.rng.range(4, f.h * e.scale), vz: 40, g: 0, life: 0.4, size: 2, size1: 1, r: 1, gc: 0.5, b: 0.15 });
    if (e.elite || e.hp < e.maxHp) {
      const w = Math.max(18, e.r * 2.2);
      const y = e.y - f.h * e.scale - 6 - e.z;
      r.drawRect(r.white, e.x - w / 2 - 1, y - 1, w + 2, 4, { r: 0.05, g: 0.03, b: 0.04, a: 0.85 });
      r.drawRect(r.white, e.x - w / 2, y, Math.max(0, w * (e.hp / e.maxHp)), 2, e.elite ? { r: 1, g: 0.55, b: 0.2 } : { r: 0.9, g: 0.2, b: 0.22 });
    }
  }

  private drawBoss(b: Boss) {
    const f = this.a.f(bossFrame(b));
    const spirit = b.pose === 'spirit';
    const bob = b.pose === 'idle' || b.pose === 'walk' ? Math.round(Math.sin(b.t * 3) * 1) : 0;
    const hover = b.flying ? Math.sin(b.t * 2) * 4 + 6 : 0;
    this.r.draw(f, b.x, b.y - b.z - hover + bob, {
      sx: b.face, flash: spirit ? 0.25 : b.flash, fr: 1, fg: spirit ? 0.95 : 1, fb: spirit ? 0.8 : 1, a: spirit ? 0.85 : b.alpha,
    });
  }

  private drawNpc(n: Npc) {
    const id = n.id;
    let name = `${id}.idle${Math.floor(n.t * 1.6) % 2}`;
    if (n.talkT > 0) name = id === 'hamel' ? 'hamel.up' : id === 'pipi' ? 'pipi.wave' : 'eiren.point';
    const y = n.spirit ? n.y + Math.sin(n.t * 2) * 3 - 6 : n.y;
    this.r.draw(this.a.f(name), n.x, y, { sx: n.face, a: n.spirit ? 0.85 : 1 });
  }

  swordTip() {
    const { ang, hx, hy } = this.swordPose();
    const f = this.a.f(this.sword.frame);
    return { x: hx + Math.cos(ang) * (f.w - 4), y: hy + Math.sin(ang) * (f.w - 4) };
  }

  private swordPose() {
    const p = this.player;
    const hx = p.x + p.face * 5;
    const hy = p.y - 24;
    let ang: number;
    const dur = 0.15;
    if (p.pose === 'raise') ang = -Math.PI / 2;
    else if (p.swingT < dur) ang = lerp(p.swingFrom, p.swingTo, easeOutCubic(p.swingT / dur));
    else if (p.swingT < dur + 0.12) ang = p.swingTo;
    else {
      // ready stance: blade raised up and forward
      const sway = Math.sin(this.real * 2) * 0.05;
      ang = p.face > 0 ? -0.75 + sway : Math.PI + 0.75 - sway;
    }
    return { ang, hx, hy };
  }

  private drawPlayer() {
    const p = this.player;
    const r = this.r;
    const A = this.a;
    let name: string;
    if (!p.alive || p.pose === 'kneel') name = 'hero.kneel';
    else if (p.pose === 'raise') name = 'hero.raise';
    else if (p.dashT > 0) name = 'hero.dash';
    else if (p.hurtT > 0) name = 'hero.hurt';
    else if (Math.abs(p.vx) + Math.abs(p.vy) > 12) name = `hero.walk${Math.floor(p.walkT * 10) % 4}`;
    else name = `hero.idle${Math.floor(this.real * 2.2) % 2}`;
    const blink = p.inv > 0 && p.dashT <= 0 && p.alive && Math.floor(this.real * 20) % 2 === 0;
    const { ang, hx, hy } = this.swordPose();
    const sf = A.f(this.sword.frame);
    const showSword = p.alive && p.pose !== 'kneel' && p.dashT <= 0;
    const behind = p.swingT < 0.27 && Math.sin(ang) < -0.35;
    const raiseY = p.pose === 'raise' ? -22 : 0;
    if (showSword && behind) r.draw(sf, hx, hy + raiseY, { rot: ang });
    r.draw(A.f(name), p.x, p.y, { sx: p.face, a: blink ? 0.45 : 1, flash: p.hurtT > 0 ? 0.6 : 0, fr: 1, fg: 0.3, fb: 0.3 });
    if (showSword && !behind) r.draw(sf, hx, hy + raiseY, { rot: ang });
  }

  private drawTeles() {
    const r = this.r;
    for (const t of this.teles) {
      const k = t.t / t.dur;
      const pulse = 0.75 + Math.sin(this.real * 30) * 0.25;
      const c = t.color;
      const base = 0.1 + k * 0.22;
      switch (t.kind) {
        case 'circle':
          disc(r, t.x, t.y, t.r, c, base);
          disc(r, t.x, t.y, t.r * k, c, 0.18);
          ring(r, t.x, t.y, t.r, 2, c, 0.9 * pulse);
          break;
        case 'ring':
          ring(r, t.x, t.y, t.r * (1.4 - k * 0.4), 2, c, 0.8 * pulse);
          break;
        case 'line':
          beam(r, t.x, t.y, t.ang, t.len, t.w, c, base);
          beam(r, t.x, t.y, t.ang, t.len * k, t.w, c, 0.2);
          beam(r, t.x, t.y, t.ang, t.len, 1.5, c, 0.9 * pulse);
          break;
        case 'cone':
          sector(r, t.x, t.y, 0, t.len, t.ang - t.w / 2, t.ang + t.w / 2, c, base);
          sector(r, t.x, t.y, 0, t.len * k, t.ang - t.w / 2, t.ang + t.w / 2, c, 0.18);
          sector(r, t.x, t.y, t.len - 2, t.len, t.ang - t.w / 2, t.ang + t.w / 2, c, 0.9 * pulse);
          break;
      }
    }
  }

  private drawBullets() {
    const r = this.r;
    for (const b of this.bullets) {
      const c = b.color;
      const fade = Math.min(1, b.life / 0.15);
      if (b.lob) {
        const k = Math.min(1, b.t / b.lob.dur);
        const z = Math.sin(k * Math.PI) * b.lob.h;
        r.glowAt(b.x, b.y - z, 14, c[0], c[1], c[2], 0.8);
        r.glowAt(b.x, b.y - z, 6, 1, 0.9, 0.6, 1);
        continue;
      }
      const ang = Math.atan2(b.vy, b.vx);
      switch (b.kind) {
        case 'wave': {
          const k = b.t / b.max;
          const al = (1 - k) * 0.9 + 0.1;
          crescent(r, b.x - Math.cos(ang) * 10, b.y - Math.sin(ang) * 10, 16, 7, ang - 1.0, ang + 1.0, c, al);
          crescent(r, b.x - Math.cos(ang) * 10, b.y - Math.sin(ang) * 10, 15, 3, ang - 0.9, ang + 0.9, [1, 1, 1], al * 0.7);
          break;
        }
        case 'arrow':
          beam(r, b.x - Math.cos(ang) * 10, b.y - Math.sin(ang) * 10, ang, 12, 2, c, fade);
          r.glowAt(b.x, b.y, 8, c[0], c[1], c[2], 0.5 * fade);
          break;
        case 'shard':
          r.glowAt(b.x, b.y, b.r * 2.6, c[0], c[1], c[2], 0.55 * fade);
          beam(r, b.x - Math.cos(ang) * 5, b.y - Math.sin(ang) * 5, ang, 10, 3, [1, 0.95, 0.85], fade);
          break;
        case 'fire': {
          const fl = 0.8 + Math.sin(b.t * 40 + b.x) * 0.2;
          r.glowAt(b.x, b.y, b.r * 3, c[0] * fl, c[1] * fl, c[2] * fl, 0.75 * fade);
          r.glowAt(b.x, b.y, b.r * 1.2, 1, 0.9, 0.55, fade);
          break;
        }
        default: {
          r.glowAt(b.x, b.y, b.r * 2.8, c[0], c[1], c[2], 0.6 * fade);
          const s = Math.max(2, Math.round(b.r * 1.3));
          r.drawRect(r.white, b.x - s / 2, b.y - s / 2, s, s, { r: 0.5 + c[0] * 0.5, g: 0.5 + c[1] * 0.5, b: 0.5 + c[2] * 0.5, a: fade });
        }
      }
    }
  }
}

export function fmtTime(s: number) {
  const m = Math.floor(s / 60);
  const ss = Math.floor(s % 60);
  return `${m}:${String(ss).padStart(2, '0')}`;
}

function hexRgb(h: string): RGB {
  const n = parseInt(h.slice(1), 16);
  return [((n >> 16) & 255) / 255, ((n >> 8) & 255) / 255, (n & 255) / 255];
}

export type { Slot, Region };
