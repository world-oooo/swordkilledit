// Vector-ish primitives on top of the sprite batcher (all in world coords).
// Used for telegraphs, slash crescents and beams; drawn with the white texture.

import { packColor, type Renderer } from '../core/gl';
import { TAU } from '../core/math';
import type { RGB } from './types';

const col = (c: RGB, a: number) => packColor(c[0] * a, c[1] * a, c[2] * a, a);

function tri(r: Renderer, ax: number, ay: number, bx: number, by: number, cx: number, cy: number, c: number) {
  const ox = r.ox, oy = r.oy;
  r.quadPts(r.white.tex, [[ax - ox, ay - oy], [bx - ox, by - oy], [cx - ox, cy - oy], [cx - ox, cy - oy]], 0, 0, 1, 1, c, 0);
}

function quad(r: Renderer, p: number[][], c: number) {
  const ox = r.ox, oy = r.oy;
  r.quadPts(r.white.tex, p.map(([x, y]) => [x - ox, y - oy]), 0, 0, 1, 1, c, 0);
}

export function disc(r: Renderer, x: number, y: number, rad: number, c: RGB, a: number, seg = 28) {
  const k = col(c, a);
  for (let i = 0; i < seg; i++) {
    const a0 = (i / seg) * TAU;
    const a1 = ((i + 1) / seg) * TAU;
    tri(r, x, y, x + Math.cos(a0) * rad, y + Math.sin(a0) * rad, x + Math.cos(a1) * rad, y + Math.sin(a1) * rad, k);
  }
}

export function ring(r: Renderer, x: number, y: number, rad: number, thick: number, c: RGB, a: number, seg = 36) {
  const k = col(c, a);
  const r0 = Math.max(0, rad - thick / 2);
  const r1 = rad + thick / 2;
  for (let i = 0; i < seg; i++) {
    const a0 = (i / seg) * TAU;
    const a1 = ((i + 1) / seg) * TAU;
    const c0 = Math.cos(a0), s0 = Math.sin(a0), c1 = Math.cos(a1), s1 = Math.sin(a1);
    quad(r, [[x + c0 * r0, y + s0 * r0], [x + c0 * r1, y + s0 * r1], [x + c1 * r1, y + s1 * r1], [x + c1 * r0, y + s1 * r0]], k);
  }
}

/** filled sector between radii r0..r1 from angle a0 to a1 */
export function sector(r: Renderer, x: number, y: number, r0: number, r1: number, a0: number, a1: number, c: RGB, a: number, seg = 14) {
  const k = col(c, a);
  for (let i = 0; i < seg; i++) {
    const t0 = a0 + ((a1 - a0) * i) / seg;
    const t1 = a0 + ((a1 - a0) * (i + 1)) / seg;
    const c0 = Math.cos(t0), s0 = Math.sin(t0), c1 = Math.cos(t1), s1 = Math.sin(t1);
    quad(r, [[x + c0 * r0, y + s0 * r0], [x + c0 * r1, y + s0 * r1], [x + c1 * r1, y + s1 * r1], [x + c1 * r0, y + s1 * r0]], k);
  }
}

/** sword crescent: thick in the middle, tapering at both ends, brighter at the leading edge */
export function crescent(r: Renderer, x: number, y: number, rad: number, width: number, a0: number, a1: number, c: RGB, a: number, seg = 14) {
  for (let i = 0; i < seg; i++) {
    const u0 = i / seg;
    const u1 = (i + 1) / seg;
    const t0 = a0 + (a1 - a0) * u0;
    const t1 = a0 + (a1 - a0) * u1;
    const w0 = Math.sin(u0 * Math.PI) * width;
    const w1 = Math.sin(u1 * Math.PI) * width;
    const k = col(c, a * (0.35 + 0.65 * u1));
    const c0 = Math.cos(t0), s0 = Math.sin(t0), c1 = Math.cos(t1), s1 = Math.sin(t1);
    quad(r, [[x + c0 * (rad - w0), y + s0 * (rad - w0)], [x + c0 * rad, y + s0 * rad], [x + c1 * rad, y + s1 * rad], [x + c1 * (rad - w1), y + s1 * (rad - w1)]], k);
  }
}

/** rectangle from (x,y) along angle, `w` wide */
export function beam(r: Renderer, x: number, y: number, ang: number, length: number, w: number, c: RGB, a: number, from = 0) {
  const dx = Math.cos(ang), dy = Math.sin(ang);
  const nx = -dy * (w / 2), ny = dx * (w / 2);
  const sx = x + dx * from, sy = y + dy * from;
  const ex = x + dx * length, ey = y + dy * length;
  quad(r, [[sx + nx, sy + ny], [ex + nx, ey + ny], [ex - nx, ey - ny], [sx - nx, sy - ny]], col(c, a));
}
