// All sound is synthesised at runtime with WebAudio: no sample files.
// SFX are small node graphs built per play; music is a generative sequencer
// (pad + bass + arpeggio + drums) through a shared convolution reverb.

export type Sfx =
  | 'swing' | 'hit' | 'crit' | 'kill' | 'hurt' | 'shield' | 'dash' | 'ember' | 'item' | 'lock' | 'open'
  | 'spawn' | 'shoot' | 'boom' | 'roar' | 'evolve' | 'tick' | 'confirm' | 'back' | 'heal' | 'skill'
  | 'block' | 'step' | 'wave' | 'death' | 'chest' | 'buy' | 'deny' | 'text';

export interface Song {
  bpm: number;
  root: number; // midi
  scale: number[];
  prog: number[]; // scale degrees per bar
  energy: number; // 0 calm .. 1 boss
  arp: number[]; // arp pattern (scale steps)
  pad: number; // pad level
  drums: 0 | 1 | 2;
  bright: number; // filter brightness 0..1
}

export const SONGS: Record<string, Song> = {
  title: { bpm: 68, root: 50, scale: [0, 2, 3, 5, 7, 8, 10], prog: [0, 5, 3, 4], energy: 0.15, arp: [0, 4, 7, 9, 7, 4], pad: 0.9, drums: 0, bright: 0.35 },
  hub: { bpm: 84, root: 55, scale: [0, 2, 4, 5, 7, 9, 10], prog: [0, 3, 4, 0, 5, 3, 1, 4], energy: 0.25, arp: [0, 2, 4, 7, 4, 2], pad: 0.6, drums: 0, bright: 0.45 },
  forest: { bpm: 104, root: 52, scale: [0, 2, 3, 5, 7, 9, 10], prog: [0, 6, 5, 4], energy: 0.55, arp: [0, 4, 7, 4, 9, 7], pad: 0.5, drums: 1, bright: 0.55 },
  ruins: { bpm: 96, root: 50, scale: [0, 2, 3, 5, 7, 8, 10], prog: [0, 5, 6, 4], energy: 0.55, arp: [0, 3, 7, 10, 7, 3], pad: 0.6, drums: 1, bright: 0.45 },
  swamp: { bpm: 88, root: 49, scale: [0, 1, 3, 5, 7, 8, 10], prog: [0, 1, 5, 4], energy: 0.5, arp: [0, 7, 3, 8, 5, 3], pad: 0.8, drums: 1, bright: 0.35 },
  volcano: { bpm: 118, root: 47, scale: [0, 1, 4, 5, 7, 8, 10], prog: [0, 1, 0, 6], energy: 0.7, arp: [0, 4, 7, 11, 7, 4], pad: 0.5, drums: 2, bright: 0.6 },
  castle: { bpm: 110, root: 45, scale: [0, 2, 3, 5, 7, 8, 11], prog: [0, 5, 3, 4], energy: 0.75, arp: [0, 3, 7, 11, 14, 11], pad: 0.7, drums: 2, bright: 0.5 },
  boss: { bpm: 138, root: 45, scale: [0, 1, 3, 5, 7, 8, 10], prog: [0, 5, 1, 4], energy: 1, arp: [0, 7, 3, 7, 10, 7, 3, 7], pad: 0.5, drums: 2, bright: 0.75 },
  final: { bpm: 144, root: 44, scale: [0, 2, 3, 5, 7, 8, 11], prog: [0, 5, 3, 4, 0, 5, 6, 4], energy: 1, arp: [0, 3, 7, 12, 7, 3, 11, 7], pad: 0.7, drums: 2, bright: 0.8 },
  ending: { bpm: 72, root: 55, scale: [0, 2, 4, 5, 7, 9, 11], prog: [0, 4, 5, 3, 0, 4, 3, 4], energy: 0.2, arp: [0, 4, 7, 11, 7, 4], pad: 1, drums: 0, bright: 0.6 },
};

const mtof = (m: number) => 440 * Math.pow(2, (m - 69) / 12);

export class AudioEngine {
  ctx: AudioContext | null = null;
  master!: GainNode;
  sfxBus!: GainNode;
  musicBus!: GainNode;
  reverb!: ConvolverNode;
  private noise!: AudioBuffer;
  private last = new Map<string, number>();
  volume = { master: 0.8, music: 0.55, sfx: 0.8 };
  private song: Song | null = null;
  private songName = '';
  private nextBeat = 0;
  private beat = 0;
  private timer = 0;
  private musicGain!: GainNode;
  private duck = 1;

  /** must be called from a user gesture */
  unlock() {
    if (this.ctx) {
      if (this.ctx.state === 'suspended') this.ctx.resume();
      return;
    }
    const ctx = new AudioContext();
    this.ctx = ctx;
    this.master = ctx.createGain();
    const comp = ctx.createDynamicsCompressor();
    comp.threshold.value = -14;
    comp.ratio.value = 4;
    comp.attack.value = 0.004;
    comp.release.value = 0.2;
    this.master.connect(comp).connect(ctx.destination);
    this.sfxBus = ctx.createGain();
    this.musicBus = ctx.createGain();
    this.musicGain = ctx.createGain();
    this.musicBus.connect(this.musicGain).connect(this.master);
    this.sfxBus.connect(this.master);
    this.reverb = ctx.createConvolver();
    this.reverb.buffer = this.impulse(2.6, 2.2);
    const rvGain = ctx.createGain();
    rvGain.gain.value = 0.35;
    this.reverb.connect(rvGain).connect(this.master);
    const n = ctx.createBuffer(1, ctx.sampleRate * 2, ctx.sampleRate);
    const d = n.getChannelData(0);
    for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
    this.noise = n;
    this.applyVolume();
    this.timer = window.setInterval(() => this.schedule(), 50);
  }

  applyVolume() {
    if (!this.ctx) return;
    this.master.gain.value = this.volume.master;
    this.sfxBus.gain.value = this.volume.sfx;
    this.musicBus.gain.value = this.volume.music;
  }

  private impulse(sec: number, decay: number) {
    const ctx = this.ctx!;
    const len = Math.floor(ctx.sampleRate * sec);
    const b = ctx.createBuffer(2, len, ctx.sampleRate);
    for (let c = 0; c < 2; c++) {
      const d = b.getChannelData(c);
      for (let i = 0; i < len; i++) d[i] = (Math.random() * 2 - 1) * Math.pow(1 - i / len, decay);
    }
    return b;
  }

  // ---------- building blocks ----------
  private env(g: GainNode, t: number, a: number, peak: number, dec: number) {
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(peak, t + a);
    g.gain.exponentialRampToValueAtTime(0.0001, t + a + dec);
  }

  private osc(type: OscillatorType, f0: number, f1: number, t: number, dur: number, peak: number, out: AudioNode, a = 0.004) {
    const ctx = this.ctx!;
    const o = ctx.createOscillator();
    o.type = type;
    o.frequency.setValueAtTime(f0, t);
    if (f1 !== f0) o.frequency.exponentialRampToValueAtTime(Math.max(1, f1), t + dur);
    const g = ctx.createGain();
    this.env(g, t, a, peak, dur);
    o.connect(g).connect(out);
    o.start(t);
    o.stop(t + a + dur + 0.05);
    return o;
  }

  private nz(t: number, dur: number, peak: number, type: BiquadFilterType, f0: number, f1: number, q: number, out: AudioNode, a = 0.003) {
    const ctx = this.ctx!;
    const s = ctx.createBufferSource();
    s.buffer = this.noise;
    s.playbackRate.value = 1;
    const f = ctx.createBiquadFilter();
    f.type = type;
    f.Q.value = q;
    f.frequency.setValueAtTime(f0, t);
    f.frequency.exponentialRampToValueAtTime(Math.max(20, f1), t + dur);
    const g = ctx.createGain();
    this.env(g, t, a, peak, dur);
    s.connect(f).connect(g).connect(out);
    s.start(t, Math.random() * 1.5);
    s.stop(t + a + dur + 0.05);
  }

  play(name: Sfx, opt: { pitch?: number; vol?: number; tier?: number } = {}) {
    const ctx = this.ctx;
    if (!ctx) return;
    const now = ctx.currentTime;
    // rate limit identical sounds
    const lastT = this.last.get(name) ?? -1;
    const minGap = name === 'ember' ? 0.035 : name === 'hit' || name === 'step' ? 0.025 : 0.012;
    if (now - lastT < minGap) return;
    this.last.set(name, now);
    const p = (opt.pitch ?? 1) * (0.96 + Math.random() * 0.08);
    const v = opt.vol ?? 1;
    const out = ctx.createGain();
    out.gain.value = v;
    out.connect(this.sfxBus);
    const wet = ctx.createGain();
    wet.gain.value = 0.25;
    out.connect(wet).connect(this.reverb);
    const t = now + 0.005;
    const tier = opt.tier ?? 0;
    switch (name) {
      case 'swing':
        this.nz(t, 0.13, 0.32, 'bandpass', 700 * p, 2600 * p, 1.4, out);
        if (tier >= 2) this.osc('triangle', 2200 * p, 3100 * p, t + 0.02, 0.12, 0.03 + tier * 0.01, out);
        break;
      case 'hit':
        this.osc('sine', 150 * p, 48, t, 0.1, 0.55, out);
        this.nz(t, 0.05, 0.35, 'highpass', 2400 * p, 1200, 0.7, out);
        this.nz(t, 0.09, 0.25, 'lowpass', 1400, 300, 1, out);
        break;
      case 'crit':
        this.osc('sine', 170 * p, 40, t, 0.14, 0.6, out);
        this.nz(t, 0.06, 0.4, 'highpass', 3000, 1500, 0.7, out);
        this.osc('square', 1760 * p, 1700 * p, t, 0.28, 0.05, out);
        this.osc('triangle', 2637 * p, 2600 * p, t, 0.35, 0.07, out);
        break;
      case 'kill':
        this.nz(t, 0.18, 0.45, 'lowpass', 1600 * p, 200, 2, out);
        this.osc('sine', 220 * p, 55, t, 0.16, 0.4, out);
        this.osc('triangle', 880 * p, 1320 * p, t + 0.02, 0.1, 0.06, out);
        break;
      case 'death':
        this.nz(t, 0.35, 0.5, 'lowpass', 900 * p, 100, 3, out);
        this.osc('sawtooth', 120 * p, 40, t, 0.35, 0.18, out);
        break;
      case 'hurt':
        this.osc('sawtooth', 240 * p, 70, t, 0.22, 0.28, out);
        this.nz(t, 0.16, 0.35, 'bandpass', 1800, 400, 1.2, out);
        break;
      case 'shield':
        for (let i = 0; i < 5; i++) this.osc('triangle', (2400 + i * 520) * p, (1800 + i * 300) * p, t + i * 0.015, 0.18, 0.06, out);
        this.nz(t, 0.25, 0.3, 'highpass', 5000, 2500, 0.8, out);
        break;
      case 'block':
        this.osc('square', 900 * p, 700 * p, t, 0.08, 0.08, out);
        this.osc('triangle', 1800 * p, 1500 * p, t, 0.12, 0.08, out);
        break;
      case 'dash':
        this.nz(t, 0.2, 0.3, 'bandpass', 350 * p, 1400 * p, 1.1, out, 0.03);
        break;
      case 'ember':
        this.osc('sine', 1568 * p, 1568 * p, t, 0.18, 0.09, out);
        this.osc('sine', 2349 * p, 2349 * p, t + 0.01, 0.14, 0.05, out);
        break;
      case 'item':
        [0, 4, 7, 12].forEach((s, i) => this.osc('triangle', mtof(72 + s) * p, mtof(72 + s) * p, t + i * 0.06, 0.3, 0.12, out));
        break;
      case 'chest':
        this.nz(t, 0.25, 0.3, 'lowpass', 600, 200, 1, out);
        [0, 7, 12, 16, 19].forEach((s, i) => this.osc('triangle', mtof(67 + s), mtof(67 + s), t + 0.12 + i * 0.05, 0.5, 0.1, out));
        break;
      case 'buy':
        [12, 19].forEach((s, i) => this.osc('square', mtof(72 + s), mtof(72 + s), t + i * 0.07, 0.15, 0.05, out));
        this.osc('sine', 1975, 1975, t, 0.3, 0.08, out);
        break;
      case 'deny':
        this.osc('square', 180, 150, t, 0.12, 0.08, out);
        this.osc('square', 140, 120, t + 0.1, 0.15, 0.08, out);
        break;
      case 'lock':
        this.osc('square', 95, 60, t, 0.25, 0.22, out);
        this.nz(t, 0.12, 0.45, 'bandpass', 2500, 900, 2, out);
        this.osc('sine', 60, 35, t, 0.6, 0.5, out);
        break;
      case 'open':
        [0, 7, 12].forEach((s, i) => this.osc('triangle', mtof(64 + s), mtof(64 + s), t + i * 0.08, 0.4, 0.09, out));
        this.nz(t, 0.4, 0.15, 'highpass', 3000, 6000, 0.6, out, 0.1);
        break;
      case 'spawn':
        this.nz(t, 0.5, 0.18, 'bandpass', 200, 1600, 3, out, 0.35);
        this.osc('sine', 90, 140, t, 0.6, 0.12, out, 0.3);
        break;
      case 'shoot':
        this.osc('square', 620 * p, 260 * p, t, 0.1, 0.07, out);
        this.nz(t, 0.06, 0.12, 'bandpass', 2000, 800, 1, out);
        break;
      case 'boom':
        this.nz(t, 0.7, 0.7, 'lowpass', 2400 * p, 60, 0.9, out);
        this.osc('sine', 90 * p, 30, t, 0.7, 0.8, out);
        break;
      case 'wave':
        this.osc('sine', 70 * p, 30, t, 0.5, 0.8, out);
        this.nz(t, 0.45, 0.4, 'lowpass', 800, 80, 1, out);
        break;
      case 'roar': {
        const g = ctx.createGain();
        g.connect(out);
        for (let i = 0; i < 4; i++) this.osc('sawtooth', (62 + i * 7) * p, (40 + i * 5) * p, t, 1.3, 0.12, g, 0.08);
        this.nz(t, 1.2, 0.35, 'bandpass', 500, 200, 1.5, out, 0.1);
        break;
      }
      case 'evolve':
        [0, 4, 7, 11, 14, 19, 24].forEach((s, i) => this.osc('triangle', mtof(60 + s), mtof(60 + s), t + i * 0.09, 1.4, 0.08, out, 0.02));
        this.nz(t, 1.8, 0.2, 'highpass', 4000, 9000, 0.5, out, 0.6);
        this.osc('sine', 65, 65, t, 2, 0.3, out, 0.4);
        break;
      case 'skill':
        this.osc('sawtooth', 110, 440, t, 0.35, 0.12, out, 0.02);
        this.nz(t, 0.5, 0.4, 'bandpass', 300, 3000, 1.2, out, 0.05);
        this.osc('sine', 80, 40, t, 0.4, 0.6, out);
        break;
      case 'heal':
        [0, 4, 7, 12].forEach((s, i) => this.osc('sine', mtof(76 + s), mtof(76 + s), t + i * 0.04, 0.6, 0.07, out, 0.02));
        break;
      case 'tick':
        this.osc('square', 1400, 1400, t, 0.025, 0.04, out, 0.001);
        break;
      case 'text':
        this.osc('square', 520 * p, 520 * p, t, 0.02, 0.018, out, 0.001);
        break;
      case 'confirm':
        this.osc('square', 880, 880, t, 0.05, 0.05, out, 0.001);
        this.osc('square', 1320, 1320, t + 0.05, 0.08, 0.05, out, 0.001);
        break;
      case 'back':
        this.osc('square', 660, 440, t, 0.08, 0.05, out, 0.001);
        break;
      case 'step':
        this.nz(t, 0.05, 0.06 * v, 'lowpass', 500 * p, 200, 1, out, 0.002);
        break;
    }
  }

  // ---------- music ----------
  music(name: string | null) {
    if (name === this.songName) return;
    this.songName = name ?? '';
    if (!this.ctx) {
      this.song = name ? SONGS[name] : null;
      return;
    }
    const t = this.ctx.currentTime;
    this.musicGain.gain.cancelScheduledValues(t);
    this.musicGain.gain.setValueAtTime(this.musicGain.gain.value, t);
    this.musicGain.gain.linearRampToValueAtTime(0.0001, t + 0.8);
    window.setTimeout(() => {
      this.song = name ? SONGS[name] : null;
      this.beat = 0;
      if (!this.ctx) return;
      this.nextBeat = this.ctx.currentTime + 0.1;
      const t2 = this.ctx.currentTime;
      this.musicGain.gain.cancelScheduledValues(t2);
      this.musicGain.gain.setValueAtTime(0.0001, t2);
      this.musicGain.gain.linearRampToValueAtTime(this.duck, t2 + 1.2);
    }, 850);
  }

  /** lower music for dialogue etc. */
  setDuck(v: number) {
    this.duck = v;
    if (!this.ctx) return;
    const t = this.ctx.currentTime;
    this.musicGain.gain.cancelScheduledValues(t);
    this.musicGain.gain.setValueAtTime(this.musicGain.gain.value, t);
    this.musicGain.gain.linearRampToValueAtTime(v, t + 0.4);
  }

  private schedule() {
    const ctx = this.ctx;
    const s = this.song;
    if (!ctx || !s || ctx.state !== 'running') return;
    const spb = 60 / s.bpm / 2; // eighth notes
    if (this.nextBeat < ctx.currentTime - 0.5) this.nextBeat = ctx.currentTime + 0.05;
    while (this.nextBeat < ctx.currentTime + 0.25) {
      this.step(s, this.beat, this.nextBeat, spb);
      this.beat++;
      this.nextBeat += spb;
    }
  }

  private note(deg: number, s: Song, oct = 0) {
    const n = s.scale.length;
    const o = Math.floor(deg / n);
    const i = ((deg % n) + n) % n;
    return s.root + s.scale[i] + 12 * (o + oct);
  }

  private step(s: Song, b: number, t: number, spb: number) {
    const ctx = this.ctx!;
    const out = this.musicBus;
    const bar = Math.floor(b / 8);
    const inBar = b % 8;
    const chord = s.prog[bar % s.prog.length];
    // pad: on bar start, 3 voices, long
    if (inBar === 0 && s.pad > 0) {
      const dur = spb * 8;
      const f = ctx.createBiquadFilter();
      f.type = 'lowpass';
      f.frequency.value = 500 + s.bright * 1400;
      f.Q.value = 0.6;
      const g = ctx.createGain();
      g.gain.setValueAtTime(0.0001, t);
      g.gain.linearRampToValueAtTime(0.05 * s.pad, t + dur * 0.35);
      g.gain.linearRampToValueAtTime(0.0001, t + dur * 1.05);
      f.connect(g);
      g.connect(out);
      g.connect(this.reverb);
      for (const d of [0, 2, 4]) {
        const m = this.note(chord + d, s, 0);
        for (const det of [-6, 6]) {
          const o = ctx.createOscillator();
          o.type = 'sawtooth';
          o.frequency.value = mtof(m);
          o.detune.value = det;
          o.connect(f);
          o.start(t);
          o.stop(t + dur * 1.1);
        }
      }
    }
    // bass
    if (s.energy > 0.3 && (inBar === 0 || inBar === 3 || inBar === 6 || (s.energy > 0.8 && inBar % 2 === 0))) {
      const m = this.note(chord, s, -2);
      const f = ctx.createBiquadFilter();
      f.type = 'lowpass';
      f.frequency.value = 300 + s.bright * 500;
      const g = ctx.createGain();
      this.env(g, t, 0.01, 0.16 * s.energy, spb * 1.6);
      const o = ctx.createOscillator();
      o.type = 'sawtooth';
      o.frequency.value = mtof(m);
      o.connect(f).connect(g).connect(out);
      o.start(t);
      o.stop(t + spb * 2);
    }
    // arpeggio
    const arpEvery = s.energy > 0.5 ? 1 : 2;
    if (b % arpEvery === 0) {
      const k = Math.floor(b / arpEvery) % s.arp.length;
      const m = this.note(chord, s, 1) + s.arp[k];
      const g = ctx.createGain();
      const vol = (0.045 + s.energy * 0.02) * (inBar === 0 ? 1.2 : 1);
      this.env(g, t, 0.005, vol, spb * (s.energy > 0.5 ? 1.4 : 3));
      const f = ctx.createBiquadFilter();
      f.type = 'lowpass';
      f.frequency.value = 1200 + s.bright * 3000;
      const o = ctx.createOscillator();
      o.type = s.energy > 0.6 ? 'square' : 'triangle';
      o.frequency.value = mtof(m);
      o.connect(f).connect(g);
      g.connect(out);
      const send = ctx.createGain();
      send.gain.value = 0.6;
      g.connect(send).connect(this.reverb);
      o.start(t);
      o.stop(t + spb * 3.2);
    }
    // drums
    if (s.drums > 0) {
      const kick = inBar === 0 || inBar === 4 || (s.drums === 2 && (inBar === 3 || inBar === 6));
      if (kick) {
        const g = ctx.createGain();
        this.env(g, t, 0.002, 0.5 * (0.6 + s.energy * 0.4), 0.18);
        const o = ctx.createOscillator();
        o.frequency.setValueAtTime(130, t);
        o.frequency.exponentialRampToValueAtTime(42, t + 0.15);
        o.connect(g).connect(out);
        o.start(t);
        o.stop(t + 0.25);
      }
      if (inBar === 2 || inBar === 6) this.drumNoise(t, 0.16, 0.12 + s.energy * 0.06, 'bandpass', 1800, out);
      if (s.drums === 2 || inBar % 2 === 1) this.drumNoise(t, 0.035, 0.03 + s.energy * 0.025, 'highpass', 7000, out);
    }
  }

  private drumNoise(t: number, dur: number, peak: number, type: BiquadFilterType, freq: number, out: AudioNode) {
    const ctx = this.ctx!;
    const src = ctx.createBufferSource();
    src.buffer = this.noise;
    const f = ctx.createBiquadFilter();
    f.type = type;
    f.frequency.value = freq;
    const g = ctx.createGain();
    this.env(g, t, 0.002, peak, dur);
    src.connect(f).connect(g).connect(out);
    src.start(t, Math.random());
    src.stop(t + dur + 0.05);
  }

  destroy() {
    window.clearInterval(this.timer);
  }
}

export const audio = new AudioEngine();
