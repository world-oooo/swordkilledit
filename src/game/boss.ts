// Boss scripts as generators: each `yield n` waits n seconds of game time.
// Patterns always open with a telegraph (pose + floor marker) before damage.

import { TAU, lerp, len } from '../core/math';
import type { BossDef } from './data';
import type { RGB } from './types';
import type { World } from './world';

export type BossPose = 'idle' | 'walk' | 'windup' | 'spin' | 'slam' | 'rage' | 'thrust' | 'fog' | 'down' | 'cast' | 'curse' | 'clone' | 'breath' | 'fly' | 'land' | 'true' | 'spirit';

export interface Boss {
  def: BossDef;
  id: string;
  x: number;
  y: number;
  vx: number;
  vy: number;
  kx: number;
  ky: number;
  hp: number;
  maxHp: number;
  r: number;
  face: 1 | -1;
  pose: BossPose;
  t: number;
  flash: number;
  alpha: number;
  z: number;
  phase: 1 | 2;
  gen: Generator<number, void, void> | null;
  wait: number;
  inv: boolean;
  dead: boolean;
  deadT: number;
  burn: number;
  burnT: number;
  contact: boolean;
  last: string;
  awake: boolean;
  count: number;
  flying: boolean;
  lockFace: boolean;
}

type Gen = Generator<number, void, void>;

export function makeBoss(def: BossDef, x: number, y: number, hpMul: number): Boss {
  return {
    def, id: def.id, x, y, vx: 0, vy: 0, kx: 0, ky: 0, hp: def.hp * hpMul, maxHp: def.hp * hpMul, r: def.radius, face: -1,
    pose: 'idle', t: 0, flash: 0, alpha: 0, z: 0, phase: 1, gen: null, wait: 0, inv: true, dead: false, deadT: 0,
    burn: 0, burnT: 0, contact: true, last: '', awake: false, count: 0, flying: def.id === 'niren', lockFace: false,
  };
}

const angTo = (w: World, b: Boss) => Math.atan2(w.player.y - 4 - b.y, w.player.x - b.x);
const distTo = (w: World, b: Boss) => len(w.player.x - b.x, w.player.y - b.y);

function stop(b: Boss) {
  b.vx = 0;
  b.vy = 0;
}

function* approach(w: World, b: Boss, speed: number, dur: number, keep = 0): Gen {
  b.pose = 'walk';
  for (let t = 0; t < dur; t += 0.1) {
    const a = angTo(w, b);
    const d = distTo(w, b);
    const s = d > keep ? speed : -speed * 0.6;
    b.vx = Math.cos(a) * s;
    b.vy = Math.sin(a) * s;
    yield 0.1;
  }
  stop(b);
  b.pose = 'idle';
}

function ring(w: World, x: number, y: number, n: number, speed: number, color: RGB, kind: 'orb' | 'shard' | 'fire' | 'dark' | 'leaf', off = 0, r = 5) {
  for (let i = 0; i < n; i++) w.shoot(x, y, off + (i / n) * TAU, speed, { kind, color, dmg: 1, r });
}

function* afterDash(w: World, b: Boss, a: number, speed: number, dur: number, tint: RGB): Gen {
  b.lockFace = true;
  b.face = Math.cos(a) >= 0 ? 1 : -1;
  for (let t = 0; t < dur; t += 0.05) {
    b.vx = Math.cos(a) * speed;
    b.vy = Math.sin(a) * speed;
    w.ghostBoss(b, tint);
    yield 0.05;
  }
  stop(b);
  b.lockFace = false;
}

// ---------------- Grok ----------------
function* grokSlam(w: World, b: Boss): Gen {
  stop(b);
  b.pose = 'windup';
  w.sfx('roar', { pitch: 1.3, vol: 0.4 });
  yield 0.4;
  const tx = w.player.x;
  const ty = w.player.y;
  const R = b.phase === 2 ? 64 : 52;
  w.tele({ kind: 'circle', x: tx, y: ty, r: R, dur: 0.9 });
  b.pose = 'slam';
  b.contact = false;
  const sx = b.x, sy = b.y;
  for (let k = 1; k <= 12; k++) {
    const t = k / 12;
    b.x = lerp(sx, tx, t);
    b.y = lerp(sy, ty, t);
    b.z = Math.sin(t * Math.PI) * 70;
    yield 0.075;
  }
  b.z = 0;
  b.contact = true;
  w.hurtCircle(tx, ty, R, 2);
  ring(w, tx, ty - 6, b.phase === 2 ? 18 : 12, 120, [1, 0.62, 0.3], 'shard', Math.random());
  w.impact(tx, ty, 1);
  yield b.phase === 2 ? 0.55 : 0.8;
  b.pose = 'idle';
}

function* grokSpin(w: World, b: Boss): Gen {
  stop(b);
  b.pose = 'windup';
  w.tele({ kind: 'ring', x: b.x, y: b.y, r: b.r + 22, dur: 0.5 });
  yield 0.5;
  b.pose = 'spin';
  const dur = b.phase === 2 ? 2.6 : 2.0;
  let a = Math.random() * TAU;
  let k = 0;
  for (let t = 0; t < dur; t += 0.1) {
    const at = angTo(w, b);
    const sp = b.phase === 2 ? 110 : 92;
    b.vx = Math.cos(at) * sp;
    b.vy = Math.sin(at) * sp;
    if (k++ % 3 === 0) w.sfx('swing', { pitch: 0.55, vol: 0.5 });
    if (b.phase === 2 && k % 2 === 0) {
      for (const o of [0, Math.PI]) w.shoot(b.x, b.y - 20, a + o, 105, { kind: 'leaf', color: [1, 0.7, 0.35], dmg: 1, r: 5 });
      a += 0.55;
    }
    w.spinFx(b);
    yield 0.1;
  }
  stop(b);
  b.pose = 'idle';
  yield 0.7; // dizzy: the punish window
}

function* grokSummon(w: World, b: Boss): Gen {
  stop(b);
  b.pose = 'rage';
  w.sfx('roar', { pitch: 1.1, vol: 0.6 });
  w.shake(0.3);
  yield 0.4;
  if (w.liveMobs() < 4) {
    for (let i = 0; i < 2; i++) {
      const s = w.freeSpot(90);
      w.spawnMob('goblin', s.x, s.y, { noLoot: true });
    }
  }
  yield 0.6;
  b.pose = 'idle';
}

// ---------------- Raven ----------------
function* ravenThrust(w: World, b: Boss): Gen {
  const n = b.phase === 2 ? 3 : 1;
  for (let i = 0; i < n; i++) {
    stop(b);
    b.pose = 'windup';
    const a = angTo(w, b);
    const dur = b.phase === 2 ? 0.5 : 0.6;
    w.tele({ kind: 'line', x: b.x, y: b.y - 8, ang: a, len: 290, w: 26, dur });
    yield dur;
    b.pose = 'thrust';
    w.sfx('dash', { pitch: 0.7 });
    yield* afterDash(w, b, a, 640, 0.4, [0.55, 0.7, 1]);
    yield 0.22;
  }
  b.pose = 'idle';
  yield 0.5;
}

function* ravenFog(w: World, b: Boss): Gen {
  stop(b);
  b.pose = 'fog';
  w.fogFx(b.x, b.y);
  w.sfx('dash', { pitch: 0.5, vol: 0.5 });
  for (let k = 0; k < 6; k++) {
    b.alpha = 1 - k / 6;
    yield 0.05;
  }
  b.alpha = 0;
  b.inv = true;
  b.contact = false;
  yield 0.35;
  const pa = w.player.aim + Math.PI;
  const s = w.clampToRoom(w.player.x + Math.cos(pa) * 56, w.player.y + Math.sin(pa) * 46, b.r);
  b.x = s.x;
  b.y = s.y;
  w.fogFx(b.x, b.y);
  const a = angTo(w, b);
  b.face = Math.cos(a) >= 0 ? 1 : -1;
  // he lands behind you: give an ear cue and enough time to read it (was 0.48s, unreadable for new players)
  const tele = b.phase === 2 ? 0.55 : 0.65;
  w.tele({ kind: 'cone', x: b.x, y: b.y, ang: a, len: 80, w: 2.2, dur: tele });
  w.sfx('block', { pitch: 0.55, vol: 0.55 });
  b.alpha = 0.55;
  yield tele;
  b.alpha = 1;
  b.inv = false;
  b.contact = true;
  b.pose = 'thrust';
  w.hurtCone(b.x, b.y, a, 80, 2.2, b.phase === 2 ? 2 : 1);
  w.slashFx(b.x, b.y - 14, a, 64, [0.6, 0.75, 1]);
  w.sfx('swing', { pitch: 0.8 });
  yield 0.55;
  b.pose = 'idle';
}

function* ravenVolley(w: World, b: Boss): Gen {
  stop(b);
  b.pose = 'windup';
  yield 0.45;
  b.pose = 'thrust';
  const waves = b.phase === 2 ? 2 : 1;
  for (let v = 0; v < waves; v++) {
    const a = angTo(w, b);
    const n = b.phase === 2 ? 7 : 5;
    for (let i = 0; i < n; i++) w.shoot(b.x, b.y - 18, a + (i - (n - 1) / 2) * 0.2, 175, { kind: 'shard', color: [0.65, 0.8, 1], dmg: 1, r: 5 });
    w.sfx('wave', { pitch: 0.8 });
    yield 0.35;
  }
  yield 0.4;
  b.pose = 'idle';
}

function* ravenCircle(w: World, b: Boss): Gen {
  b.pose = 'walk';
  const dir = Math.random() < 0.5 ? 1 : -1;
  for (let t = 0; t < 1.1; t += 0.1) {
    const a = angTo(w, b);
    const d = distTo(w, b);
    const inward = d > 130 ? 0.6 : d < 80 ? -0.6 : 0;
    b.vx = (-Math.sin(a) * dir + Math.cos(a) * inward) * 85;
    b.vy = (Math.cos(a) * dir + Math.sin(a) * inward) * 85;
    yield 0.1;
  }
  stop(b);
  b.pose = 'idle';
}

// ---------------- Niren ----------------
function* nirenSpiral(w: World, b: Boss): Gen {
  stop(b);
  b.pose = 'cast';
  w.sfx('skill', { pitch: 0.6, vol: 0.5 });
  yield 0.45;
  const arms = b.phase === 2 ? 3 : 2;
  let a = Math.random() * TAU;
  for (let t = 0; t < 2.4; t += 0.1) {
    for (let k = 0; k < arms; k++) w.shoot(b.x, b.y - 26, a + (k * TAU) / arms, 92, { kind: 'orb', color: [0.5, 1, 0.6], dmg: 1, r: 5 });
    a += 0.34;
    yield 0.1;
  }
  b.pose = 'idle';
  yield 0.6;
}

function* nirenCurse(w: World, b: Boss): Gen {
  stop(b);
  b.pose = 'curse';
  yield 0.35;
  const n = b.phase === 2 ? 7 : 5;
  for (let i = 0; i < n; i++) {
    const ox = i ? (Math.random() - 0.5) * 150 : 0;
    const oy = i ? (Math.random() - 0.5) * 110 : 0;
    const s = w.clampToRoom(w.player.x + ox, w.player.y + oy, 10);
    const burst = b.phase === 2;
    w.tele({
      kind: 'circle', x: s.x, y: s.y, r: 30, dur: 0.95, color: [0.5, 1, 0.55],
      done: () => {
        w.hurtCircle(s.x, s.y, 30, 1);
        w.impact(s.x, s.y, 0.35, [0.5, 1, 0.55]);
        if (burst) ring(w, s.x, s.y - 4, 6, 80, [0.6, 1, 0.5], 'orb', Math.random());
      },
    });
    yield 0.16;
  }
  yield 1.0;
  b.pose = 'idle';
}

function* nirenClone(w: World, b: Boss): Gen {
  stop(b);
  b.pose = 'clone';
  w.sfx('spawn', { pitch: 0.8 });
  yield 0.5;
  if (w.liveMobs() < 3) {
    for (let i = 0; i < 2; i++) {
      const s = w.freeSpot(100);
      w.spawnMob('wraith', s.x, s.y, { clone: true, noLoot: true, hp: 36 });
    }
  }
  yield 0.4;
  yield* nirenBlink(w, b);
}

function* nirenBlink(w: World, b: Boss): Gen {
  stop(b);
  for (let k = 0; k < 5; k++) {
    b.alpha = 1 - k / 5;
    yield 0.04;
  }
  b.inv = true;
  const a = Math.random() * TAU;
  const s = w.clampToRoom(w.player.x + Math.cos(a) * 150, w.player.y + Math.sin(a) * 110, b.r + 10);
  b.x = s.x;
  b.y = s.y;
  w.fxSummon(b.x, b.y, [0.5, 1, 0.6]);
  yield 0.2;
  for (let k = 1; k <= 5; k++) {
    b.alpha = k / 5;
    yield 0.04;
  }
  b.inv = false;
  b.pose = 'idle';
  yield 0.3;
}

// ---------------- Caldera ----------------
function* calderaBreath(w: World, b: Boss): Gen {
  stop(b);
  const a0 = angTo(w, b);
  b.face = Math.cos(a0) >= 0 ? 1 : -1;
  b.lockFace = true;
  b.pose = 'breath';
  w.tele({ kind: 'cone', x: b.x + b.face * 34, y: b.y - 30, ang: a0, len: 250, w: 1.0, dur: 0.7, color: [1, 0.5, 0.15] });
  w.sfx('roar', { pitch: 0.7, vol: 0.6 });
  yield 0.7;
  const dur = b.phase === 2 ? 2.0 : 1.6;
  const sweep = b.phase === 2 ? 0.75 : 0.5;
  for (let t = 0; t < dur; t += 0.06) {
    const a = a0 + Math.sin((t / dur) * Math.PI * 2) * sweep;
    w.shoot(b.x + b.face * 40, b.y - 34, a + (Math.random() - 0.5) * 0.12, 190 + Math.random() * 40, { kind: 'fire', color: [1, 0.5, 0.12], dmg: 1, r: 6 });
    if (Math.random() < 0.3) w.sfx('boom', { pitch: 1.8, vol: 0.15 });
    yield 0.06;
  }
  b.lockFace = false;
  b.pose = 'idle';
  yield 0.7;
}

function* calderaFly(w: World, b: Boss): Gen {
  stop(b);
  b.pose = 'fly';
  w.sfx('roar', { pitch: 0.8 });
  w.shake(0.3);
  for (let k = 0; k < 8; k++) {
    b.z += 30;
    w.dustFx(b.x, b.y, 3);
    yield 0.06;
  }
  b.contact = false;
  b.inv = true;
  for (let t = 0; t < 1.5; t += 0.05) {
    b.x = lerp(b.x, w.player.x, 0.12);
    b.y = lerp(b.y, w.player.y, 0.12);
    yield 0.05;
  }
  // the shadow follows you, so the circle starts centred on the player: walking out of
  // R+12 at 118px/s must fit inside the warning (old 86px / 0.75s needed 0.83s: dash-only)
  const R = 76;
  w.tele({ kind: 'circle', x: b.x, y: b.y, r: R, dur: 1.0 });
  yield 1.0;
  for (let k = 0; k < 5; k++) {
    b.z = Math.max(0, b.z - 50);
    yield 0.025;
  }
  b.z = 0;
  b.pose = 'land';
  b.inv = false;
  b.contact = true;
  w.hurtCircle(b.x, b.y, R, b.phase === 2 ? 3 : 2);
  ring(w, b.x, b.y - 10, 20, 125, [1, 0.55, 0.2], 'fire', Math.random());
  w.impact(b.x, b.y, 1.4, [1, 0.55, 0.2]);
  if (b.phase === 2) {
    yield 0.35;
    ring(w, b.x, b.y - 10, 20, 95, [1, 0.45, 0.15], 'fire', Math.random());
  }
  yield 1.0;
  b.pose = 'idle';
}

function* calderaMeteor(w: World, b: Boss): Gen {
  stop(b);
  b.pose = 'breath';
  w.sfx('roar', { pitch: 0.6 });
  yield 0.5;
  for (let i = 0; i < 10; i++) {
    const s = w.clampToRoom(w.player.x + (i ? (Math.random() - 0.5) * 220 : 0), w.player.y + (i ? (Math.random() - 0.5) * 150 : 0), 10);
    w.tele({
      kind: 'circle', x: s.x, y: s.y, r: 32, dur: 1.0, color: [1, 0.45, 0.12],
      done: () => {
        w.hurtCircle(s.x, s.y, 32, 1);
        w.impact(s.x, s.y, 0.5, [1, 0.5, 0.15]);
        ring(w, s.x, s.y - 4, 6, 90, [1, 0.55, 0.2], 'fire', Math.random());
      },
    });
    w.meteorFx(s.x, s.y, 1.0);
    yield 0.17;
  }
  yield 1.2;
  b.pose = 'idle';
}

// ---------------- Baldak ----------------
function* baldakCombo(w: World, b: Boss): Gen {
  const n = b.phase === 2 ? 4 : 3;
  for (let i = 0; i < n; i++) {
    stop(b);
    b.pose = 'windup';
    const a = angTo(w, b);
    const dur = b.phase === 2 ? 0.3 : 0.38;
    w.tele({ kind: 'line', x: b.x, y: b.y - 10, ang: a, len: 190, w: 30, dur, color: [0.8, 0.35, 1] });
    yield dur;
    w.sfx('swing', { pitch: 0.55 });
    yield* afterDash(w, b, a, 540, 0.3, [0.7, 0.35, 1]);
    w.slashFx(b.x, b.y - 18, a, 70, [0.8, 0.4, 1]);
    w.hurtCone(b.x, b.y, a, 70, 2.2, 2);
    yield 0.16;
  }
  b.pose = 'idle';
  yield 0.6;
}

function* baldakCast(w: World, b: Boss): Gen {
  stop(b);
  b.pose = 'cast';
  w.sfx('skill', { pitch: 0.45, vol: 0.6 });
  yield 0.45;
  ring(w, b.x, b.y - 30, 16, 88, [0.75, 0.35, 1], 'dark', Math.random());
  yield 0.4;
  ring(w, b.x, b.y - 30, 16, 88, [0.75, 0.35, 1], 'dark', Math.random() + TAU / 32);
  yield 0.3;
  const homing = b.phase === 2 ? 6 : 4;
  for (let i = 0; i < homing; i++) {
    w.shoot(b.x, b.y - 30, angTo(w, b) + (i - (homing - 1) / 2) * 0.5, 100, { kind: 'dark', color: [0.95, 0.4, 1], dmg: 1, r: 6, turn: 2.0, life: 4.5 });
  }
  yield 1.0;
  b.pose = 'idle';
}

function* baldakCross(w: World, b: Boss): Gen {
  stop(b);
  b.pose = 'cast';
  const reps = b.phase === 2 ? 3 : 2;
  for (let r = 0; r < reps; r++) {
    const px = w.player.x;
    const py = w.player.y;
    const base = r % 2 ? Math.PI / 4 : 0;
    for (let k = 0; k < 2; k++) {
      const a = base + (k * Math.PI) / 2;
      w.tele({
        kind: 'line', x: px - Math.cos(a) * 320, y: py - Math.sin(a) * 320, ang: a, len: 640, w: 24, dur: 0.9, color: [0.8, 0.35, 1],
        done: () => {
          w.hurtLine(px - Math.cos(a) * 320, py - Math.sin(a) * 320, a, 640, 24, 2);
          w.beamFx(px - Math.cos(a) * 320, py - Math.sin(a) * 320, a, 640, [0.8, 0.4, 1]);
        },
      });
    }
    yield 0.55;
  }
  yield 0.9;
  b.pose = 'idle';
}

function* baldakNova(w: World, b: Boss): Gen {
  stop(b);
  b.pose = 'cast';
  w.sfx('roar', { pitch: 0.5, vol: 0.6 });
  yield 0.5;
  let a = Math.random() * TAU;
  for (let t = 0; t < 3.0; t += 0.1) {
    for (let k = 0; k < 3; k++) w.shoot(b.x, b.y - 30, a + (k * TAU) / 3, 112, { kind: 'dark', color: [0.8, 0.3, 1], dmg: 1, r: 5 });
    a += 0.27;
    if (Math.round(t * 10) % 5 === 0) ring(w, b.x, b.y - 30, 12, 70, [1, 0.5, 0.9], 'orb', a);
    yield 0.1;
  }
  yield 0.8;
  b.pose = 'idle';
}

// ---------------- shared ----------------
/** a pattern can be cut off mid-way (phase change): undo whatever it left half-done */
function settle(b: Boss) {
  stop(b);
  b.alpha = 1;
  b.z = 0;
  b.contact = true;
  b.lockFace = false;
}

function* phaseShift(w: World, b: Boss): Gen {
  settle(b);
  b.inv = true;
  b.pose = b.id === 'baldak' ? 'true' : b.id === 'grok' ? 'rage' : b.id === 'niren' ? 'curse' : b.id === 'caldera' ? 'breath' : 'windup';
  w.bossPhase(b);
  yield 1.4;
  b.inv = false;
  if (b.id === 'raven' && w.liveMobs() < 3) {
    for (let i = 0; i < 2; i++) {
      const s = w.freeSpot(110);
      w.spawnMob('hollow', s.x, s.y, { noLoot: true });
    }
  }
  if (b.id === 'baldak') {
    for (let i = 0; i < 2; i++) {
      const s = w.freeSpot(110);
      w.spawnMob('fiend', s.x, s.y, { noLoot: true });
    }
  }
  yield 0.4;
  b.pose = 'idle';
}

type Pick = [string, (w: World, b: Boss) => Gen, number];

const TABLE: Record<string, { p1: Pick[]; p2: Pick[] }> = {
  grok: {
    p1: [['walk', (w, b) => approach(w, b, 72, 1.2, 40), 2], ['slam', grokSlam, 3], ['spin', grokSpin, 2]],
    p2: [['walk', (w, b) => approach(w, b, 90, 0.8, 40), 1], ['slam', grokSlam, 3], ['spin', grokSpin, 3], ['summon', grokSummon, 1]],
  },
  raven: {
    p1: [['circle', ravenCircle, 2], ['thrust', ravenThrust, 3], ['fog', ravenFog, 2], ['volley', ravenVolley, 2]],
    p2: [['circle', ravenCircle, 1], ['thrust', ravenThrust, 3], ['fog', ravenFog, 3], ['volley', ravenVolley, 2]],
  },
  niren: {
    p1: [['spiral', nirenSpiral, 3], ['curse', nirenCurse, 3], ['blink', nirenBlink, 1], ['clone', nirenClone, 1]],
    p2: [['spiral', nirenSpiral, 3], ['curse', nirenCurse, 3], ['blink', nirenBlink, 1], ['clone', nirenClone, 2]],
  },
  caldera: {
    p1: [['walk', (w, b) => approach(w, b, 45, 1.2, 70), 2], ['breath', calderaBreath, 3], ['fly', calderaFly, 2]],
    p2: [['walk', (w, b) => approach(w, b, 55, 0.8, 70), 1], ['breath', calderaBreath, 3], ['fly', calderaFly, 2], ['meteor', calderaMeteor, 3]],
  },
  baldak: {
    p1: [['walk', (w, b) => approach(w, b, 70, 0.9, 50), 1], ['combo', baldakCombo, 3], ['cast', baldakCast, 2], ['cross', baldakCross, 2]],
    p2: [['combo', baldakCombo, 3], ['cast', baldakCast, 2], ['cross', baldakCross, 2], ['nova', baldakNova, 3]],
  },
};

function pick(w: World, b: Boss): Gen {
  const list = b.phase === 2 ? TABLE[b.id].p2 : TABLE[b.id].p1;
  const opts = list.filter(([n]) => n !== b.last || list.length === 1);
  const choice = w.rng.weighted(opts.map((o) => [o, o[2]] as [Pick, number]));
  b.last = choice[0];
  b.count++;
  return choice[1](w, b);
}

export function updateBoss(w: World, b: Boss, dt: number) {
  b.t += dt;
  b.flash = Math.max(0, b.flash - dt * 7);
  const kd = Math.exp(-10 * dt);
  b.kx *= kd;
  b.ky *= kd;
  if (b.dead) return;
  if (!b.awake) {
    b.alpha = Math.min(1, b.alpha + dt * 2);
    return;
  }
  if (b.burnT > 0) {
    b.burnT -= dt;
    b.burn -= dt;
    if (b.burn <= 0) {
      b.burn = 0.5;
      w.damageBoss(b, w.sword.burn ? w.sword.burn * 0.5 : 2, { burn: true });
      if (b.dead) return;
    }
  }
  if (b.phase === 1 && b.hp <= b.maxHp * 0.5) {
    b.phase = 2;
    b.gen = phaseShift(w, b);
    b.wait = 0;
  }
  b.wait -= dt;
  let guard = 0;
  while (b.wait <= 0 && guard++ < 8) {
    if (!b.gen) b.gen = pick(w, b);
    const r = b.gen.next();
    if (r.done) {
      b.gen = null;
      // the last boss gives less breathing room between patterns
      const gap = b.id === 'baldak' ? (b.phase === 2 ? 0.05 : 0.2) : b.phase === 2 ? 0.15 : 0.35;
      b.wait = Math.max(b.wait, 0) + gap;
    } else b.wait += r.value;
  }
  if (!b.lockFace && b.pose !== 'spin') {
    const dx = w.player.x - b.x;
    if (Math.abs(dx) > 6) b.face = dx > 0 ? 1 : -1;
  }
  w.moveBody(b, (b.vx + b.kx) * dt, (b.vy + b.ky) * dt, b.flying || b.z > 10);
  if (b.contact && b.z < 10 && b.alpha > 0.6 && w.player.alive) {
    // touching a boss stings; the telegraphed attacks are what should hurt
    if (len(w.player.x - b.x, w.player.y - b.y) < b.r + 8) w.hurtPlayer(1, b.x, b.y);
  }
}

export function bossFrame(b: Boss): string {
  const id = b.id;
  const bob = Math.floor(b.t * 2.2) % 2;
  if (b.pose === 'spirit') return 'baldak.spirit';
  if (id === 'baldak' && b.phase === 2) return 'baldak.true';
  switch (b.pose) {
    case 'idle':
      return `${id}.idle${bob}`;
    case 'walk':
      return `${id}.idle${Math.floor(b.t * 4) % 2}`;
    case 'down':
      return id === 'grok' ? 'grok.rage' : id === 'baldak' ? 'baldak.windup' : `${id}.down`;
    case 'true':
      return id === 'baldak' ? 'baldak.true' : `${id}.idle0`;
    default:
      return `${id}.${b.pose}`;
  }
}
