import type { Frame, Renderer, Tex } from './gl';

interface AtlasJson {
  pages: [number, number][];
  frames: Record<string, [number, number, number, number, number, number, number]>;
}

export class Assets {
  frames = new Map<string, Frame>();
  images = new Map<string, HTMLImageElement>();
  pages: Tex[] = [];
  missing!: Frame;

  constructor(private r: Renderer) {}

  async load(base: string, illus: string[], onProgress: (p: number) => void) {
    const json: AtlasJson = await (await fetch(`${base}/atlas.json`)).json();
    const total = json.pages.length + illus.length;
    let done = 0;
    const tick = () => onProgress(++done / total);
    const pageImgs = await Promise.all(
      json.pages.map((_, i) =>
        loadImage(`${base}/atlas${i}.png`).then((im) => {
          tick();
          return im;
        }),
      ),
    );
    this.pages = pageImgs.map((im) => this.r.texFromImage(im));
    this.pageImgs = pageImgs;
    for (const [name, [p, x, y, w, h, ax, ay]] of Object.entries(json.frames)) {
      this.frames.set(name, { tex: this.pages[p], x, y, w, h, ax, ay });
    }
    await Promise.all(
      illus.map((n) =>
        loadImage(`${base}/${n}.png`)
          .then((im) => this.images.set(n, im))
          .catch(() => undefined)
          .finally(tick),
      ),
    );
    this.missing = this.r.frame(this.r.white, 0, 0, 4, 4, 2, 4);
  }

  f(name: string): Frame {
    return this.frames.get(name) ?? this.missing;
  }

  has(name: string) {
    return this.frames.has(name);
  }

  /** frames named prefix0..prefixN that exist */
  anim(prefix: string): Frame[] {
    const out: Frame[] = [];
    for (let i = 0; i < 16; i++) {
      const fr = this.frames.get(prefix + i);
      if (!fr) break;
      out.push(fr);
    }
    return out.length ? out : [this.missing];
  }

  /** a copy of a frame as a standalone canvas (for DOM icons) */
  iconURL(name: string, scale = 3): string {
    const fr = this.frames.get(name);
    const key = `${name}@${scale}`;
    const cached = iconCache.get(key);
    if (cached) return cached;
    if (!fr) return '';
    const page = this.pageImage(fr.tex);
    if (!page) return '';
    const c = document.createElement('canvas');
    c.width = fr.w * scale;
    c.height = fr.h * scale;
    const x = c.getContext('2d')!;
    x.imageSmoothingEnabled = false;
    x.drawImage(page, fr.x, fr.y, fr.w, fr.h, 0, 0, fr.w * scale, fr.h * scale);
    const url = c.toDataURL();
    iconCache.set(key, url);
    return url;
  }

  private pageImgs: HTMLImageElement[] = [];
  setPageImages(imgs: HTMLImageElement[]) {
    this.pageImgs = imgs;
  }
  private pageImage(t: Tex) {
    const i = this.pages.indexOf(t);
    return this.pageImgs[i];
  }
}

const iconCache = new Map<string, string>();

export function loadImage(src: string): Promise<HTMLImageElement> {
  return new Promise((res, rej) => {
    const im = new Image();
    im.onload = () => res(im);
    im.onerror = () => rej(new Error('image ' + src));
    im.src = src;
  });
}
