// Keyboard + mouse + gamepad. One-shot actions are queued from events so
// sub-frame taps are never lost; held state is polled.

export type Action = 'dash' | 'skill' | 'interact' | 'inventory' | 'pause' | 'confirm' | 'back' | 'up' | 'down' | 'left' | 'right' | 'map' | 'potion';

const KEYMAP: Record<string, Action[]> = {
  ShiftLeft: ['dash'],
  ShiftRight: ['dash'],
  KeyJ: ['dash'],
  Space: ['skill', 'confirm'],
  KeyK: ['skill'],
  KeyE: ['interact', 'confirm'],
  KeyF: ['interact', 'confirm'],
  Enter: ['confirm', 'interact'],
  Tab: ['inventory'],
  KeyI: ['inventory'],
  Escape: ['pause', 'back'],
  KeyM: ['map'],
  KeyQ: ['potion'],
  ArrowUp: ['up'],
  ArrowDown: ['down'],
  ArrowLeft: ['left'],
  ArrowRight: ['right'],
  KeyW: ['up'],
  KeyS: ['down'],
  KeyA: ['left'],
  KeyD: ['right'],
};

const PAD: Record<number, Action[]> = {
  0: ['dash', 'confirm'],
  1: ['back'],
  2: ['skill'],
  3: ['interact'],
  9: ['pause'],
  8: ['inventory'],
  4: ['potion'],
  5: ['dash'],
  12: ['up'],
  13: ['down'],
  14: ['left'],
  15: ['right'],
};

export class Input {
  held = new Set<string>();
  private queue: Action[] = [];
  mouseX = 0;
  mouseY = 0;
  mouseDown = false;
  usingPad = false;
  private padPrev: boolean[] = [];
  padX = 0;
  padY = 0;
  anyKeyHit = false;

  constructor() {
    window.addEventListener('keydown', (e) => {
      if (e.code === 'Tab') e.preventDefault();
      if (e.code === 'Space' && e.target === document.body) e.preventDefault();
      this.usingPad = false;
      this.anyKeyHit = true;
      if (!e.repeat) for (const a of KEYMAP[e.code] ?? []) this.queue.push(a);
      this.held.add(e.code);
    });
    window.addEventListener('keyup', (e) => this.held.delete(e.code));
    window.addEventListener('blur', () => this.held.clear());
    window.addEventListener('mousemove', (e) => {
      this.mouseX = e.clientX;
      this.mouseY = e.clientY;
    });
    window.addEventListener('mousedown', (e) => {
      this.anyKeyHit = true;
      if (e.button === 2) this.queue.push('dash');
      if (e.button === 0) this.mouseDown = true;
    });
    window.addEventListener('mouseup', (e) => {
      if (e.button === 0) this.mouseDown = false;
    });
    window.addEventListener('contextmenu', (e) => e.preventDefault());
  }

  /** consume a queued one-shot action */
  hit(a: Action): boolean {
    const i = this.queue.indexOf(a);
    if (i < 0) return false;
    this.queue.splice(i, 1);
    return true;
  }

  peek(a: Action) {
    return this.queue.includes(a);
  }

  clear() {
    this.queue.length = 0;
    this.anyKeyHit = false;
  }

  /** call once per frame before reading */
  poll() {
    const pads = navigator.getGamepads ? navigator.getGamepads() : [];
    this.padX = this.padY = 0;
    for (const p of pads) {
      if (!p) continue;
      const ax = p.axes[0] ?? 0;
      const ay = p.axes[1] ?? 0;
      if (Math.hypot(ax, ay) > 0.22) {
        this.padX = ax;
        this.padY = ay;
        this.usingPad = true;
      }
      p.buttons.forEach((b, i) => {
        const was = this.padPrev[i] ?? false;
        if (b.pressed && !was) {
          this.usingPad = true;
          this.anyKeyHit = true;
          for (const a of PAD[i] ?? []) this.queue.push(a);
        }
        this.padPrev[i] = b.pressed;
      });
      break;
    }
  }

  /** movement vector, length <= 1 */
  move(): [number, number] {
    let x = 0;
    let y = 0;
    if (this.held.has('KeyA') || this.held.has('ArrowLeft')) x -= 1;
    if (this.held.has('KeyD') || this.held.has('ArrowRight')) x += 1;
    if (this.held.has('KeyW') || this.held.has('ArrowUp')) y -= 1;
    if (this.held.has('KeyS') || this.held.has('ArrowDown')) y += 1;
    if (x || y) {
      const l = Math.hypot(x, y);
      return [x / l, y / l];
    }
    if (this.padX || this.padY) {
      const l = Math.max(1, Math.hypot(this.padX, this.padY));
      return [this.padX / l, this.padY / l];
    }
    return [0, 0];
  }
}
