// Mob behaviours. Every mob reads the player through the World and acts via
// its helpers (shoot, lob, tele, hurt*). Telegraph first, then commit: the
// player always gets a readable warning before damage.

import { TAU, len } from '../core/math';
import type { Enemy } from './types';
import type { World } from './world';

const toPlayer = (w: World, e: Enemy) => {
  const dx = w.player.x - e.x;
  const dy = w.player.y - 4 - e.y;
  const d = Math.max(0.001, len(dx, dy));
  return { dx: dx / d, dy: dy / d, d, a: Math.atan2(dy, dx) };
};

function steer(e: Enemy, tx: number, ty: number, speed: number, k: number, dt: number) {
  const f = 1 - Math.exp(-k * dt);
  e.vx += (tx * speed - e.vx) * f;
  e.vy += (ty * speed - e.vy) * f;
}

export function updateEnemy(w: World, e: Enemy, dt: number) {
  e.t += dt;
  e.frameT += dt;
  e.cd -= dt;
  e.flash = Math.max(0, e.flash - dt * 7);
  const kd = Math.exp(-9 * dt);
  e.kx *= kd;
  e.ky *= kd;
  if (e.state === 'spawn') {
    e.alpha = Math.min(1, e.t / 0.35);
    if (e.t > 0.5) {
      e.state = 'move';
      e.t = 0;
      e.cd = w.rng.range(0.4, 1.4);
    }
    return;
  }
  if (e.burnT > 0) {
    e.burnT -= dt;
    e.burn -= dt;
    if (e.burn <= 0) {
      e.burn = 0.5;
      w.damageEnemy(e, w.sword.burn ? w.sword.burn * 0.5 : 2, { burn: true });
      if (e.state === 'dead') return;
    }
  }
  const p = toPlayer(w, e);
  const sp = e.def.speed * (e.elite ? 1.1 : 1) * (1 + w.regionIndex * 0.04);
  const el = e.elite;
  const hostile = w.player.alive;

  switch (e.def.behavior) {
    case 'chase': {
      // a little orbit offset per mob so packs fan out instead of stacking
      const off = Math.sin(e.ax * 7 + e.t * 1.3) * 0.5;
      const c = Math.cos(off), s = Math.sin(off);
      if (hostile) steer(e, p.dx * c - p.dy * s, p.dx * s + p.dy * c, sp, 6, dt);
      else steer(e, 0, 0, 0, 4, dt);
      break;
    }
    case 'charge': {
      if (e.state === 'move') {
        if (p.d > 120 || e.cd > 0) steer(e, p.dx, p.dy, sp, 5, dt);
        else steer(e, -p.dy, p.dx, sp * 0.4, 4, dt);
        if (p.d < 150 && e.cd <= 0 && hostile) {
          e.state = 'windup';
          e.t = 0;
          e.ax = p.dx;
          e.ay = p.dy;
          w.tele({ kind: 'line', x: e.x, y: e.y, ang: p.a, len: 170, w: 20, dur: 0.55 });
        }
      } else if (e.state === 'windup') {
        steer(e, 0, 0, 0, 12, dt);
        if (e.t > 0.55) {
          e.state = 'attack';
          e.t = 0;
          e.vx = e.ax * 330;
          e.vy = e.ay * 330;
          w.sfx('dash', { pitch: 0.8, vol: 0.5 });
        }
      } else if (e.state === 'attack') {
        if (e.t > 0.42) {
          e.state = 'recover';
          e.t = 0;
        }
      } else {
        steer(e, 0, 0, 0, 6, dt);
        if (e.t > 0.55) {
          e.state = 'move';
          e.t = 0;
          e.cd = w.rng.range(1.1, 1.8);
        }
      }
      break;
    }
    case 'tank':
    case 'brute': {
      const brute = e.def.behavior === 'brute';
      const reach = brute ? 66 : 38;
      if (e.state === 'move') {
        if (hostile) steer(e, p.dx, p.dy, sp, 4, dt);
        if (p.d < reach + 8 && e.cd <= 0 && hostile) {
          e.state = 'windup';
          e.t = 0;
          e.ax = p.a;
          w.tele({ kind: 'cone', x: e.x, y: e.y, ang: p.a, len: reach + 10, w: brute ? 2.2 : 1.7, dur: brute ? 0.7 : 0.5 });
        }
      } else if (e.state === 'windup') {
        steer(e, 0, 0, 0, 14, dt);
        if (e.t > (brute ? 0.7 : 0.5)) {
          e.state = 'attack';
          e.t = 0;
          w.hurtCone(e.x, e.y, e.ax, reach + 10, brute ? 2.2 : 1.7, e.def.dmg);
          w.slashFx(e.x, e.y - 12, e.ax, reach, brute ? [0.75, 0.4, 1] : [0.8, 0.75, 0.9]);
          if (brute) {
            e.vx = Math.cos(e.ax) * 150;
            e.vy = Math.sin(e.ax) * 150;
            w.shake(0.18);
          }
          w.sfx('swing', { pitch: 0.6, vol: 0.6 });
        }
      } else if (e.state === 'attack') {
        steer(e, 0, 0, 0, 8, dt);
        if (e.t > 0.25) {
          e.state = 'recover';
          e.t = 0;
        }
      } else {
        steer(e, 0, 0, 0, 8, dt);
        if (e.t > (brute ? 0.6 : 0.45)) {
          e.state = 'move';
          e.t = 0;
          e.cd = brute ? 1.5 : 1.2;
        }
      }
      break;
    }
    case 'shoot': {
      if (e.state === 'move') {
        let tx = 0, ty = 0;
        if (p.d < 120) { tx = -p.dx; ty = -p.dy; }
        else if (p.d > 220) { tx = p.dx; ty = p.dy; }
        else { const s = Math.sin(e.ax * 13) > 0 ? 1 : -1; tx = -p.dy * s; ty = p.dx * s; }
        steer(e, tx, ty, sp, 4, dt);
        if (e.cd <= 0 && hostile && p.d < 300) {
          e.state = 'windup';
          e.t = 0;
          w.tele({ kind: 'line', x: e.x, y: e.y - 10, ang: p.a, len: 240, w: 4, dur: 0.55, color: [1, 0.6, 0.3] });
          e.ax = p.a;
        }
      } else if (e.state === 'windup') {
        steer(e, 0, 0, 0, 12, dt);
        if (e.t > 0.55) {
          const n = el ? 3 : 1;
          for (let i = 0; i < n; i++) w.shoot(e.x, e.y - 10, e.ax + (i - (n - 1) / 2) * 0.22, 235, { kind: 'arrow', color: [1, 0.85, 0.6], dmg: 1, r: 4 });
          w.sfx('shoot', { pitch: 1.2 });
          e.state = 'recover';
          e.t = 0;
        }
      } else if (e.t > 0.4) {
        e.state = 'move';
        e.t = 0;
        e.cd = w.rng.range(1.8, 2.6);
      }
      break;
    }
    case 'hop': {
      if (e.state === 'move') {
        steer(e, 0, 0, 0, 10, dt);
        if (e.cd <= 0 && hostile) {
          e.state = 'attack';
          e.t = 0;
          const dd = Math.min(p.d, 90);
          e.ax = (p.dx * dd) / 0.55;
          e.ay = (p.dy * dd) / 0.55;
        }
      } else if (e.state === 'attack') {
        const k = e.t / 0.55;
        e.z = Math.sin(Math.min(1, k) * Math.PI) * 20;
        e.vx = e.ax;
        e.vy = e.ay;
        if (k >= 1) {
          e.z = 0;
          e.vx = e.vy = 0;
          e.state = 'move';
          e.t = 0;
          e.cd = w.rng.range(0.55, 0.95);
          w.hurtCircle(e.x, e.y, 20 * e.scale, e.def.dmg);
          w.parts.burst(e.x, e.y, 8, e.def.blood, { speed: 60, life: 0.35, add: false, z: 2 });
          w.sfx('step', { pitch: 0.6, vol: 0.4 });
          if (w.regionIndex >= 2 && !e.small) {
            const n = el ? 10 : 6;
            for (let i = 0; i < n; i++) w.shoot(e.x, e.y - 4, (i / n) * TAU + e.t, 85, { kind: 'orb', color: [0.75, 1, 0.3], dmg: 1, r: 4 });
          }
        }
      }
      break;
    }
    case 'phase': {
      const wob = Math.sin(e.t * 2.4 + e.ax * 5);
      if (hostile) steer(e, p.dx + -p.dy * wob * 0.8, p.dy + p.dx * wob * 0.8, sp * (p.d < 80 ? 0.4 : 1), 3, dt);
      const cyc = (e.frameT + e.ax * 3) % 3.4;
      e.alpha = cyc < 2.2 ? 1 : 0.3;
      if (e.state === 'move' && e.cd <= 0 && hostile && e.alpha === 1) {
        e.state = 'windup';
        e.t = 0;
      } else if (e.state === 'windup' && e.t > 0.5) {
        const n = el ? 5 : 3;
        for (let i = 0; i < n; i++) w.shoot(e.x, e.y - 14, p.a + (i - (n - 1) / 2) * 0.32, 115, { kind: 'orb', color: [0.45, 0.95, 1], dmg: 1, r: 5 });
        w.sfx('shoot', { pitch: 0.7 });
        e.state = 'move';
        e.t = 0;
        e.cd = w.rng.range(2.4, 3.2);
      }
      break;
    }
    case 'lob': {
      e.z = 10 + Math.sin(e.frameT * 4) * 3;
      if (e.state === 'move') {
        let tx = 0, ty = 0;
        if (p.d < 110) { tx = -p.dx; ty = -p.dy; } else if (p.d > 200) { tx = p.dx; ty = p.dy; } else { tx = -p.dy; ty = p.dx; }
        steer(e, tx, ty, sp, 3, dt);
        if (e.cd <= 0 && hostile) {
          e.state = 'windup';
          e.t = 0;
        }
      } else if (e.state === 'windup') {
        steer(e, 0, 0, 0, 8, dt);
        if (e.t > 0.5) {
          const n = el ? 3 : 1;
          for (let i = 0; i < n; i++) {
            const tx = w.player.x + (i ? w.rng.range(-50, 50) : w.player.vx * 0.3);
            const ty = w.player.y + (i ? w.rng.range(-40, 40) : w.player.vy * 0.3);
            w.lob(e.x, e.y - 14, tx, ty, 0.85, { kind: 'lob', color: [1, 0.5, 0.15], dmg: 1, r: 5 }, 26);
          }
          w.sfx('shoot', { pitch: 0.55 });
          e.state = 'move';
          e.t = 0;
          e.cd = w.rng.range(2.0, 2.8);
        }
      }
      break;
    }
    case 'shell': {
      if (e.state === 'move') {
        if (hostile) steer(e, p.dx, p.dy, sp, 3, dt);
        if (e.cd <= 0 && hostile && p.d < 160) {
          e.state = 'windup';
          e.t = 0;
          e.shell = 1;
          w.sfx('block', { pitch: 0.7 });
          w.tele({ kind: 'circle', x: e.x, y: e.y, r: 40, dur: 1.3 });
        }
      } else if (e.state === 'windup') {
        steer(e, 0, 0, 0, 10, dt);
        if (e.t > 1.3) {
          e.shell = 0;
          e.state = 'recover';
          e.t = 0;
          w.hurtCircle(e.x, e.y, 40, e.def.dmg);
          const n = el ? 16 : 10;
          for (let i = 0; i < n; i++) w.shoot(e.x, e.y - 8, (i / n) * TAU, 110, { kind: 'shard', color: [1, 0.6, 0.3], dmg: 1, r: 4 });
          w.shockwave(e.x, e.y - 8, 0.5);
          w.shake(0.25);
          w.sfx('boom', { pitch: 0.8, vol: 0.6 });
        }
      } else if (e.t > 0.6) {
        e.state = 'move';
        e.t = 0;
        e.cd = w.rng.range(2.8, 3.6);
      }
      break;
    }
    case 'blink': {
      if (e.state === 'move') {
        const s = Math.sin(e.frameT * 3 + e.ax * 9);
        if (hostile) steer(e, -p.dy * s + p.dx * 0.3, p.dx * s + p.dy * 0.3, sp * 0.8, 3, dt);
        if (e.cd <= 0 && hostile) {
          e.state = 'recover';
          e.t = 0;
          e.alpha = 1;
        }
      } else if (e.state === 'recover') {
        e.alpha = Math.max(0, 1 - e.t / 0.25);
        steer(e, 0, 0, 0, 12, dt);
        if (e.t > 0.25) {
          const a = w.rng.range(0, TAU);
          const r = w.rng.range(90, 140);
          const spot = w.clampToRoom(w.player.x + Math.cos(a) * r, w.player.y + Math.sin(a) * r, e.r);
          e.x = spot.x;
          e.y = spot.y;
          w.fxSummon(e.x, e.y, [0.7, 0.3, 1]);
          e.state = 'windup';
          e.t = 0;
          w.tele({ kind: 'ring', x: e.x, y: e.y - 10, r: 26, dur: 0.5, color: [0.8, 0.3, 1] });
        }
      } else if (e.state === 'windup') {
        e.alpha = Math.min(1, e.t / 0.2);
        if (e.t > 0.5) {
          const n = el ? 12 : 8;
          for (let i = 0; i < n; i++) w.shoot(e.x, e.y - 10, (i / n) * TAU + e.t, 105, { kind: 'dark', color: [0.75, 0.35, 1], dmg: 1, r: 5 });
          w.sfx('shoot', { pitch: 0.5 });
          e.state = 'move';
          e.t = 0;
          e.cd = w.rng.range(2.2, 3.0);
        }
      }
      break;
    }
  }

  // separation
  for (const o of w.enemies) {
    if (o === e || o.state === 'dead') continue;
    const dx = e.x - o.x;
    const dy = e.y - o.y;
    const d2 = dx * dx + dy * dy;
    const m = e.r + o.r;
    if (d2 < m * m && d2 > 0.01) {
      const d = Math.sqrt(d2);
      const push = (m - d) * 0.5;
      e.x += (dx / d) * push;
      e.y += (dy / d) * push;
    }
  }
  if (Math.abs(e.vx) > 4) e.face = e.vx > 0 ? 1 : -1;
  if (e.state === 'windup') e.face = Math.cos(p.a) >= 0 ? 1 : -1;
  w.moveBody(e, (e.vx + e.kx) * dt, (e.vy + e.ky) * dt, !!e.def.flying);

  // contact damage (airborne hoppers and faded wraiths don't touch)
  if (hostile && e.z < 6 && e.alpha > 0.6 && p.d < e.r + 7) w.hurtPlayer(1, e.x, e.y);
}

export function enemyFrame(w: World, e: Enemy): string {
  const id = e.def.id;
  if (e.state === 'windup' || (e.state === 'attack' && e.def.behavior !== 'hop')) {
    if (id !== 'slime') return `${id}.atk`;
  }
  if (e.def.behavior === 'shell' && e.shell) return `${id}.atk`;
  const moving = Math.abs(e.vx) + Math.abs(e.vy) > 6 || e.def.flying;
  const fps = e.def.flying ? 8 : 9;
  const n = moving ? Math.floor(e.frameT * fps) % 4 : 0;
  void w;
  return `${id}.walk${n}`;
}
