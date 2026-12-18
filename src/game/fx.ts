import type { Frame, Renderer, Tex } from '../core/gl';
import { rng } from '../core/math';

export interface Particle {
  x: number;
  y: number;
  z: number; // height above ground (drawn upward)
  vx: number;
  vy: number;
  vz: number;
  g: number; // gravity on z
  drag: number;
  life: number;
  max: number;
  size: number;
  size1: number;
  r: number;
  gc: number;
  b: number;
  a: number;
  add: boolean; // additive (emissive) or lit
  frame?: Frame;
  anim?: Frame[];
  rot?: number;
  vr?: number;
  bounce?: boolean;
}

export interface FloatText {
  x: number;
  y: number;
  vy: number;
  life: number;
  max: number;
  frames: Frame[]; // glyph frames composing the text
  widths: number[];
  r: number;
  g: number;
  b: number;
  scale: number;
  pop: number;
}

/** Text rendered to small textures with the pixel font (for in-world numbers and words). */
export class TextSprites {
  private cache = new Map<string, Frame>();
  constructor(private r: Renderer) {}

  glyph(ch: string, big = false): Frame {
    const key = (big ? 'B' : 'S') + ch;
    let f = this.cache.get(key);
    if (f) return f;
    const size = big ? 12 : 12;
    const font = big ? 'Galmuri11Bold' : 'Galmuri11';
    const c = document.createElement('canvas');
    const ctx = c.getContext('2d')!;
    ctx.font = `${size}px ${font}`;
    const w = Math.max(4, Math.ceil(ctx.measureText(ch).width)) + 2;
    const h = size + 4;
    c.width = w;
    c.height = h;
    const x = c.getContext('2d')!;
    x.font = `${size}px ${font}`;
    x.textBaseline = 'top';
    // dark outline then white fill, both binarised for crisp pixels
    x.fillStyle = '#1a0e0a';
    for (const [dx, dy] of [[-1, 0], [1, 0], [0, -1], [0, 1], [-1, -1], [1, 1], [1, -1], [-1, 1]]) x.fillText(ch, 1 + dx, 2 + dy);
    x.fillStyle = '#fff';
    x.fillText(ch, 1, 2);
    const img = x.getImageData(0, 0, w, h);
    for (let i = 0; i < img.data.length; i += 4) img.data[i + 3] = img.data[i + 3] > 110 ? 255 : 0;
    x.putImageData(img, 0, 0);
    const tex: Tex = this.r.texFromCanvas(c, true);
    f = { tex, x: 0, y: 0, w, h, ax: w / 2, ay: h / 2 };
    this.cache.set(key, f);
    return f;
  }

  layout(text: string, big = false) {
    const frames: Frame[] = [];
    const widths: number[] = [];
    for (const ch of text) {
      const g = this.glyph(ch, big);
      frames.push(g);
      widths.push(g.w - 2);
    }
    return { frames, widths };
  }
}

export function makeShadowTex(r: Renderer): Tex {
  const w = 32;
  const h = 12;
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  const x = c.getContext('2d')!;
  const img = x.createImageData(w, h);
  for (let j = 0; j < h; j++)
    for (let i = 0; i < w; i++) {
      const dx = (i + 0.5 - w / 2) / (w / 2);
      const dy = (j + 0.5 - h / 2) / (h / 2);
      const d = dx * dx + dy * dy;
      const k = (j * w + i) * 4;
      // stepped falloff keeps it pixel-art friendly
      const a = d < 0.45 ? 0.55 : d < 0.8 ? 0.38 : d < 1 ? 0.18 : 0;
      img.data[k + 3] = Math.round(a * 255);
    }
  x.putImageData(img, 0, 0);
  return r.texFromCanvas(c, true);
}

export class Particles {
  list: Particle[] = [];
  texts: FloatText[] = [];

  spawn(p: Partial<Particle> & { x: number; y: number }) {
    const life = p.life ?? 0.5;
    this.list.push({
      z: 0, vx: 0, vy: 0, vz: 0, g: 0, drag: 0, size: 2, size1: p.size ?? 2, r: 1, gc: 1, b: 1, a: 1, add: true,
      ...p,
      life, max: life,
    } as Particle);
    if (this.list.length > 2400) this.list.splice(0, this.list.length - 2400);
  }

  burst(x: number, y: number, n: number, col: [number, number, number], o: { speed?: number; life?: number; size?: number; z?: number; up?: number; add?: boolean; g?: number; spread?: number; dir?: number } = {}) {
    const sp = o.speed ?? 120;
    for (let i = 0; i < n; i++) {
      const a = o.dir !== undefined ? o.dir + rng.range(-(o.spread ?? 0.8), o.spread ?? 0.8) : rng.range(0, Math.PI * 2);
      const s = sp * rng.range(0.35, 1);
      this.spawn({
        x, y, z: o.z ?? 8,
        vx: Math.cos(a) * s, vy: Math.sin(a) * s * 0.7, vz: rng.range(20, 90) + (o.up ?? 0), g: o.g ?? 260, drag: 2.5,
        life: (o.life ?? 0.45) * rng.range(0.6, 1.2), size: o.size ?? 2, size1: 1,
        r: col[0], gc: col[1], b: col[2], add: o.add ?? true, bounce: true,
      });
    }
  }

  text(x: number, y: number, t: { frames: Frame[]; widths: number[] }, col: [number, number, number], scale = 1, life = 0.75) {
    this.texts.push({ x, y, vy: -46, life, max: life, frames: t.frames, widths: t.widths, r: col[0], g: col[1], b: col[2], scale, pop: 0.12 });
    if (this.texts.length > 80) this.texts.shift();
  }

  update(dt: number) {
    const L = this.list;
    let j = 0;
    for (let i = 0; i < L.length; i++) {
      const p = L[i];
      p.life -= dt;
      if (p.life <= 0) continue;
      const d = Math.exp(-p.drag * dt);
      p.vx *= d;
      p.vy *= d;
      p.x += p.vx * dt;
      p.y += p.vy * dt;
      p.vz -= p.g * dt;
      p.z += p.vz * dt;
      if (p.z < 0) {
        if (p.bounce && p.vz < -30) {
          p.z = 0;
          p.vz *= -0.35;
          p.vx *= 0.6;
          p.vy *= 0.6;
        } else if (p.g > 0) {
          p.z = 0;
          p.vz = 0;
        }
      }
      if (p.vr) p.rot = (p.rot ?? 0) + p.vr * dt;
      L[j++] = p;
    }
    L.length = j;
    const T = this.texts;
    j = 0;
    for (let i = 0; i < T.length; i++) {
      const t = T[i];
      t.life -= dt;
      if (t.life <= 0) continue;
      t.y += t.vy * dt;
      t.vy *= Math.exp(-4 * dt);
      t.pop = Math.max(0, t.pop - dt);
      T[j++] = t;
    }
    T.length = j;
  }

  draw(r: Renderer, additive: boolean, white: Tex) {
    for (const p of this.list) {
      if (p.add !== additive) continue;
      const k = p.life / p.max;
      const s = p.size1 + (p.size - p.size1) * k;
      const a = p.a * Math.min(1, k * 2.5);
      if (p.anim) {
        const idx = Math.min(p.anim.length - 1, Math.floor((1 - k) * p.anim.length));
        r.draw(p.anim[idx], p.x, p.y - p.z, { r: p.r, g: p.gc, b: p.b, a: p.a, rot: p.rot ?? 0, sx: s, sy: s });
      } else if (p.frame) {
        r.draw(p.frame, p.x, p.y - p.z, { r: p.r, g: p.gc, b: p.b, a, rot: p.rot ?? 0, sx: s, sy: s });
      } else {
        const sz = Math.max(1, Math.round(s));
        r.drawRect(white, p.x - sz / 2, p.y - p.z - sz / 2, sz, sz, { r: p.r, g: p.gc, b: p.b, a });
      }
    }
  }

  drawTexts(r: Renderer) {
    for (const t of this.texts) {
      const k = t.life / t.max;
      const a = Math.min(1, k * 3);
      const sc = t.scale * (1 + t.pop * 4);
      let total = 0;
      for (const w of t.widths) total += w * sc;
      let x = t.x - total / 2;
      for (let i = 0; i < t.frames.length; i++) {
        const f = t.frames[i];
        r.draw(f, x + (t.widths[i] * sc) / 2, t.y, { r: t.r, g: t.g, b: t.b, a, sx: sc, sy: sc });
        x += t.widths[i] * sc;
      }
    }
  }
}
