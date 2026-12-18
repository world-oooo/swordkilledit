// WebGL2 renderer: pixel-exact sprite batching into a low-res scene target,
// an additive light buffer, an HDR lit buffer, bloom, and a final pass that
// upscales by an integer factor with sub-pixel camera offset and screen FX.

export interface Tex {
  tex: WebGLTexture;
  w: number;
  h: number;
}

export interface Frame {
  tex: Tex;
  x: number;
  y: number;
  w: number;
  h: number;
  /** anchor (pivot) in frame pixels, usually bottom centre */
  ax: number;
  ay: number;
}

export interface DrawOpts {
  sx?: number; // scale x (negative = flip)
  sy?: number;
  rot?: number;
  r?: number;
  g?: number;
  b?: number;
  a?: number;
  flash?: number; // 0..1 mix to flash colour
  fr?: number;
  fg?: number;
  fb?: number;
}

export interface PostFX {
  bloom: number;
  bloomThreshold: number;
  vignette: number;
  aberration: number;
  saturation: number;
  contrast: number;
  tint: [number, number, number];
  flash: [number, number, number, number];
  hurt: number; // red edge pulse
  waves: { x: number; y: number; r: number; s: number }[]; // screen-space px of the view, radius, strength
  fade: number; // 0..1 to black
  grain: number;
}

const VS = `#version 300 es
layout(location=0) in vec2 aPos;
layout(location=1) in vec2 aUV;
layout(location=2) in vec4 aCol;
layout(location=3) in vec4 aFx;
uniform vec2 uView;
out vec2 vUV; out vec4 vCol; out vec4 vFx;
void main(){
  vUV = aUV; vCol = aCol; vFx = aFx;
  vec2 p = aPos / uView * 2.0 - 1.0;
  gl_Position = vec4(p.x, -p.y, 0.0, 1.0);
}`;

const FS_SPRITE = `#version 300 es
precision mediump float;
uniform sampler2D uTex;
in vec2 vUV; in vec4 vCol; in vec4 vFx;
out vec4 o;
void main(){
  vec4 t = texture(uTex, vUV);
  vec3 rgb = mix(t.rgb, vFx.rgb * t.a, vFx.a);
  o = vec4(rgb, t.a) * vCol;
}`;

const VS_FULL = `#version 300 es
layout(location=0) in vec2 aPos;
out vec2 vUV;
void main(){ vUV = aPos * 0.5 + 0.5; gl_Position = vec4(aPos, 0.0, 1.0); }`;

const FS_COMPOSITE = `#version 300 es
precision mediump float;
uniform sampler2D uScene; uniform sampler2D uLight;
in vec2 vUV; out vec4 o;
void main(){
  vec4 s = texture(uScene, vUV);
  vec3 l = texture(uLight, vUV).rgb;
  o = vec4(s.rgb * l * 2.0, 1.0);
}`;

const FS_BRIGHT = `#version 300 es
precision mediump float;
uniform sampler2D uTex; uniform float uThr; uniform vec2 uTexel;
in vec2 vUV; out vec4 o;
void main(){
  vec3 c = vec3(0.0);
  c += texture(uTex, vUV + uTexel * vec2(-0.5,-0.5)).rgb;
  c += texture(uTex, vUV + uTexel * vec2( 0.5,-0.5)).rgb;
  c += texture(uTex, vUV + uTexel * vec2(-0.5, 0.5)).rgb;
  c += texture(uTex, vUV + uTexel * vec2( 0.5, 0.5)).rgb;
  c *= 0.25;
  float l = max(c.r, max(c.g, c.b));
  float k = smoothstep(uThr, uThr + 0.35, l);
  o = vec4(c * k, 1.0);
}`;

const FS_BLUR = `#version 300 es
precision mediump float;
uniform sampler2D uTex; uniform vec2 uDir;
in vec2 vUV; out vec4 o;
void main(){
  vec3 c = texture(uTex, vUV).rgb * 0.227027;
  c += texture(uTex, vUV + uDir * 1.3846154).rgb * 0.3162162;
  c += texture(uTex, vUV - uDir * 1.3846154).rgb * 0.3162162;
  c += texture(uTex, vUV + uDir * 3.2307692).rgb * 0.0702703;
  c += texture(uTex, vUV - uDir * 3.2307692).rgb * 0.0702703;
  o = vec4(c, 1.0);
}`;

const FS_FINAL = `#version 300 es
precision highp float;
uniform sampler2D uLit; uniform sampler2D uBloomA; uniform sampler2D uBloomB;
uniform vec2 uRT;        // rt size in texels
uniform vec2 uView;      // visible view size in texels
uniform vec2 uOff;       // texel offset of the view inside the rt (1 + subpixel)
uniform float uBloom, uVig, uAb, uSat, uCon, uHurt, uFade, uGrain, uTime;
uniform vec3 uTint; uniform vec4 uFlash;
uniform vec4 uWave[4];
in vec2 vUV; out vec4 o;
float hash(vec2 p){ return fract(sin(dot(p, vec2(12.9898,78.233))) * 43758.5453); }
void main(){
  vec2 vp = vec2(vUV.x, 1.0 - vUV.y) * uView;   // view texel coords, y down
  vec2 disp = vec2(0.0);
  for (int i = 0; i < 4; i++) {
    vec4 w = uWave[i];
    if (w.w == 0.0) continue;
    vec2 d = vp - w.xy;
    float dist = length(d);
    float band = 1.0 - smoothstep(0.0, 10.0, abs(dist - w.z));
    disp += normalize(d + 1e-4) * band * w.w;
  }
  vec2 tp = vp + uOff + disp;
  vec2 uv = vec2(tp.x / uRT.x, 1.0 - tp.y / uRT.y);
  vec2 cdir = (vUV - 0.5);
  float ab = uAb * dot(cdir, cdir) * 4.0;
  vec2 abOff = cdir * ab / uRT;
  vec3 c;
  c.r = texture(uLit, uv + abOff).r;
  c.g = texture(uLit, uv).g;
  c.b = texture(uLit, uv - abOff).b;
  vec3 bl = texture(uBloomA, uv).rgb + texture(uBloomB, uv).rgb * 1.3;
  c += bl * uBloom;
  // tone + grade
  c = c / (1.0 + c * 0.15);
  float lum = dot(c, vec3(0.299, 0.587, 0.114));
  c = mix(vec3(lum), c, uSat);
  c = (c - 0.5) * uCon + 0.5;
  c *= uTint;
  float v = length(cdir * vec2(uView.x / uView.y, 1.0));
  c *= 1.0 - smoothstep(0.45, 1.15, v) * uVig;
  c = mix(c, vec3(0.55, 0.02, 0.04), smoothstep(0.35, 1.1, v) * uHurt);
  c = mix(c, uFlash.rgb, uFlash.a);
  c += (hash(floor(vp) + uTime) - 0.5) * uGrain;
  c *= 1.0 - uFade;
  o = vec4(clamp(c, 0.0, 1.0), 1.0);
}`;

interface RT {
  fb: WebGLFramebuffer;
  tex: WebGLTexture;
  w: number;
  h: number;
}

const MAX_QUADS = 8192;
const VERT_BYTES = 24;

export class Renderer {
  canvas: HTMLCanvasElement;
  gl: WebGL2RenderingContext;
  /** device pixels per art pixel */
  scale = 2;
  vw = 480; // visible art px
  vh = 270;
  rtW = 482;
  rtH = 272;
  hdr = false;
  private progSprite!: WebGLProgram;
  private progComposite!: WebGLProgram;
  private progBright!: WebGLProgram;
  private progBlur!: WebGLProgram;
  private progFinal!: WebGLProgram;
  private vao!: WebGLVertexArrayObject;
  private vbo!: WebGLBuffer;
  private ibo!: WebGLBuffer;
  private fullVao!: WebGLVertexArrayObject;
  private data = new ArrayBuffer(MAX_QUADS * 4 * VERT_BYTES);
  private f32 = new Float32Array(this.data);
  private u32 = new Uint32Array(this.data);
  private quads = 0;
  private curTex: WebGLTexture | null = null;
  private additive = false;
  private viewW = 1;
  private viewH = 1;
  scene!: RT;
  light!: RT;
  lit!: RT;
  private bloom: RT[] = [];
  white!: Tex;
  glow!: Tex;
  /** camera offset applied to sprite coords (integer) */
  ox = 0;
  oy = 0;
  sub = { x: 0, y: 0 };
  drawCalls = 0;

  constructor(canvas: HTMLCanvasElement) {
    this.canvas = canvas;
    const gl = canvas.getContext('webgl2', { antialias: false, alpha: false, premultipliedAlpha: true, powerPreference: 'high-performance' });
    if (!gl) throw new Error('WebGL2를 지원하지 않는 브라우저예요.');
    this.gl = gl;
    this.hdr = !!gl.getExtension('EXT_color_buffer_float');
    gl.getExtension('OES_texture_float_linear');
    this.progSprite = this.program(VS, FS_SPRITE);
    this.progComposite = this.program(VS_FULL, FS_COMPOSITE);
    this.progBright = this.program(VS_FULL, FS_BRIGHT);
    this.progBlur = this.program(VS_FULL, FS_BLUR);
    this.progFinal = this.program(VS_FULL, FS_FINAL);
    this.initBuffers();
    this.white = this.texFromCanvas(solid(4, 4, '#fff'), true);
    this.glow = this.texFromCanvas(radial(128), false);
    gl.disable(gl.DEPTH_TEST);
    gl.enable(gl.BLEND);
    gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, true);
    this.resize();
  }

  private program(vs: string, fs: string): WebGLProgram {
    const gl = this.gl;
    const mk = (type: number, src: string) => {
      const s = gl.createShader(type)!;
      gl.shaderSource(s, src);
      gl.compileShader(s);
      if (!gl.getShaderParameter(s, gl.COMPILE_STATUS)) throw new Error(gl.getShaderInfoLog(s) || 'shader');
      return s;
    };
    const p = gl.createProgram()!;
    gl.attachShader(p, mk(gl.VERTEX_SHADER, vs));
    gl.attachShader(p, mk(gl.FRAGMENT_SHADER, fs));
    gl.linkProgram(p);
    if (!gl.getProgramParameter(p, gl.LINK_STATUS)) throw new Error(gl.getProgramInfoLog(p) || 'link');
    return p;
  }

  private initBuffers() {
    const gl = this.gl;
    this.vao = gl.createVertexArray()!;
    gl.bindVertexArray(this.vao);
    this.vbo = gl.createBuffer()!;
    gl.bindBuffer(gl.ARRAY_BUFFER, this.vbo);
    gl.bufferData(gl.ARRAY_BUFFER, this.data.byteLength, gl.DYNAMIC_DRAW);
    gl.enableVertexAttribArray(0);
    gl.vertexAttribPointer(0, 2, gl.FLOAT, false, VERT_BYTES, 0);
    gl.enableVertexAttribArray(1);
    gl.vertexAttribPointer(1, 2, gl.FLOAT, false, VERT_BYTES, 8);
    gl.enableVertexAttribArray(2);
    gl.vertexAttribPointer(2, 4, gl.UNSIGNED_BYTE, true, VERT_BYTES, 16);
    gl.enableVertexAttribArray(3);
    gl.vertexAttribPointer(3, 4, gl.UNSIGNED_BYTE, true, VERT_BYTES, 20);
    const idx = new Uint16Array(MAX_QUADS * 6);
    for (let i = 0, v = 0; i < idx.length; i += 6, v += 4) {
      idx[i] = v;
      idx[i + 1] = v + 1;
      idx[i + 2] = v + 2;
      idx[i + 3] = v;
      idx[i + 4] = v + 2;
      idx[i + 5] = v + 3;
    }
    // MAX_QUADS*4 must stay below 65536 for Uint16 indices
    this.ibo = gl.createBuffer()!;
    gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, this.ibo);
    gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, idx, gl.STATIC_DRAW);
    gl.bindVertexArray(null);

    this.fullVao = gl.createVertexArray()!;
    gl.bindVertexArray(this.fullVao);
    const fb = gl.createBuffer()!;
    gl.bindBuffer(gl.ARRAY_BUFFER, fb);
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 1, -1, -1, 1, 1, 1]), gl.STATIC_DRAW);
    gl.enableVertexAttribArray(0);
    gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 8, 0);
    gl.bindVertexArray(null);
  }

  /** Pick an integer pixel scale so the view is roughly `targetH` art px tall. */
  resize(targetH = 440) {
    const dpr = Math.min(window.devicePixelRatio || 1, 3);
    const cw = Math.floor(window.innerWidth * dpr);
    const ch = Math.floor(window.innerHeight * dpr);
    this.canvas.width = cw;
    this.canvas.height = ch;
    this.canvas.style.width = window.innerWidth + 'px';
    this.canvas.style.height = window.innerHeight + 'px';
    this.scale = Math.max(1, Math.round(ch / targetH));
    this.vw = Math.ceil(cw / this.scale);
    this.vh = Math.ceil(ch / this.scale);
    this.rtW = this.vw + 2;
    this.rtH = this.vh + 2;
    for (const rt of [this.scene, this.light, this.lit, ...this.bloom]) if (rt) this.freeRT(rt);
    this.scene = this.makeRT(this.rtW, this.rtH, false, false);
    this.light = this.makeRT(this.rtW, this.rtH, false, true);
    this.lit = this.makeRT(this.rtW, this.rtH, this.hdr, false);
    this.bloom = [
      this.makeRT(Math.ceil(this.rtW / 2), Math.ceil(this.rtH / 2), this.hdr, true),
      this.makeRT(Math.ceil(this.rtW / 2), Math.ceil(this.rtH / 2), this.hdr, true),
      this.makeRT(Math.ceil(this.rtW / 4), Math.ceil(this.rtH / 4), this.hdr, true),
      this.makeRT(Math.ceil(this.rtW / 4), Math.ceil(this.rtH / 4), this.hdr, true),
    ];
  }

  /** CSS px per art px, for DOM UI that should match the pixel grid. */
  get cssPx() {
    return this.scale / Math.min(window.devicePixelRatio || 1, 3);
  }

  private makeRT(w: number, h: number, hdr: boolean, linear: boolean): RT {
    const gl = this.gl;
    const tex = gl.createTexture()!;
    gl.bindTexture(gl.TEXTURE_2D, tex);
    if (hdr) gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA16F, w, h, 0, gl.RGBA, gl.HALF_FLOAT, null);
    else gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA8, w, h, 0, gl.RGBA, gl.UNSIGNED_BYTE, null);
    const f = linear ? gl.LINEAR : gl.NEAREST;
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, f);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, f);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    const fb = gl.createFramebuffer()!;
    gl.bindFramebuffer(gl.FRAMEBUFFER, fb);
    gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, tex, 0);
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    return { fb, tex, w, h };
  }

  private freeRT(rt: RT) {
    this.gl.deleteFramebuffer(rt.fb);
    this.gl.deleteTexture(rt.tex);
  }

  texFromImage(img: TexImageSource & { width: number; height: number }, linear = false): Tex {
    const gl = this.gl;
    const tex = gl.createTexture()!;
    gl.bindTexture(gl.TEXTURE_2D, tex);
    gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, true);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, img);
    const f = linear ? gl.LINEAR : gl.NEAREST;
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, f);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, f);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    return { tex, w: img.width, h: img.height };
  }

  texFromCanvas(c: HTMLCanvasElement, nearest: boolean): Tex {
    return this.texFromImage(c, !nearest);
  }

  frame(tex: Tex, x = 0, y = 0, w = tex.w, h = tex.h, ax = w / 2, ay = h): Frame {
    return { tex, x, y, w, h, ax, ay };
  }

  // ---------- batching ----------
  private bindTarget(rt: RT | null) {
    const gl = this.gl;
    gl.bindFramebuffer(gl.FRAMEBUFFER, rt ? rt.fb : null);
    if (rt) {
      gl.viewport(0, 0, rt.w, rt.h);
      this.viewW = rt.w;
      this.viewH = rt.h;
    } else {
      gl.viewport(0, 0, this.canvas.width, this.canvas.height);
      this.viewW = this.canvas.width;
      this.viewH = this.canvas.height;
    }
  }

  private startBatch() {
    const gl = this.gl;
    gl.useProgram(this.progSprite);
    gl.uniform2f(gl.getUniformLocation(this.progSprite, 'uView'), this.viewW, this.viewH);
    gl.uniform1i(gl.getUniformLocation(this.progSprite, 'uTex'), 0);
    gl.bindVertexArray(this.vao);
    this.setBlend(false, true);
  }

  setBlend(add: boolean, force = false) {
    if (add === this.additive && !force) return;
    this.flush();
    this.additive = add;
    const gl = this.gl;
    if (add) gl.blendFunc(gl.ONE, gl.ONE);
    else gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
  }

  flush() {
    if (!this.quads || !this.curTex) {
      this.quads = 0;
      return;
    }
    const gl = this.gl;
    gl.bindVertexArray(this.vao);
    gl.bindBuffer(gl.ARRAY_BUFFER, this.vbo);
    gl.bufferSubData(gl.ARRAY_BUFFER, 0, this.f32, 0, this.quads * 4 * (VERT_BYTES / 4));
    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, this.curTex);
    gl.drawElements(gl.TRIANGLES, this.quads * 6, gl.UNSIGNED_SHORT, 0);
    this.drawCalls++;
    this.quads = 0;
  }

  /** Draw a frame with its anchor at world (x, y). Camera offset applied. */
  draw(fr: Frame, x: number, y: number, o: DrawOpts = {}) {
    const sx = o.sx ?? 1;
    const sy = o.sy ?? 1;
    const rot = o.rot ?? 0;
    const px = Math.round(x - this.ox);
    const py = Math.round(y - this.oy);
    const l = -fr.ax * Math.abs(sx);
    const t = -fr.ay * sy;
    const w = fr.w * Math.abs(sx);
    const h = fr.h * sy;
    let u0 = fr.x / fr.tex.w;
    let u1 = (fr.x + fr.w) / fr.tex.w;
    const v0 = fr.y / fr.tex.h;
    const v1 = (fr.y + fr.h) / fr.tex.h;
    if (sx < 0) {
      const tu = u0;
      u0 = u1;
      u1 = tu;
    }
    // flip around anchor: when flipped, anchor mirrors
    const lx = sx < 0 ? -(fr.w - fr.ax) * Math.abs(sx) : l;
    const a = o.a ?? 1;
    const col = packColor((o.r ?? 1) * a, (o.g ?? 1) * a, (o.b ?? 1) * a, a);
    const fx = packColor(o.fr ?? 1, o.fg ?? 1, o.fb ?? 1, o.flash ?? 0);
    if (rot === 0) {
      this.quad(fr.tex.tex, px + lx, py + t, px + lx + w, py + t + h, u0, v0, u1, v1, col, fx);
    } else {
      const c = Math.cos(rot);
      const s = Math.sin(rot);
      const pts = [
        [lx, t],
        [lx + w, t],
        [lx + w, t + h],
        [lx, t + h],
      ].map(([qx, qy]) => [x - this.ox + qx * c - qy * s, y - this.oy + qx * s + qy * c]);
      this.quadPts(fr.tex.tex, pts, u0, v0, u1, v1, col, fx);
    }
  }

  /** Draw a sub-rect stretched to an arbitrary rect (no anchor). */
  drawRect(tex: Tex, x: number, y: number, w: number, h: number, o: DrawOpts & { u0?: number; v0?: number; u1?: number; v1?: number; snap?: boolean } = {}) {
    const a = o.a ?? 1;
    const col = packColor((o.r ?? 1) * a, (o.g ?? 1) * a, (o.b ?? 1) * a, a);
    const fx = packColor(o.fr ?? 1, o.fg ?? 1, o.fb ?? 1, o.flash ?? 0);
    let px = x - this.ox;
    let py = y - this.oy;
    if (o.snap !== false) {
      px = Math.round(px);
      py = Math.round(py);
    }
    this.quad(tex.tex, px, py, px + w, py + h, o.u0 ?? 0, o.v0 ?? 0, o.u1 ?? 1, o.v1 ?? 1, col, fx);
  }

  /** Soft glow blob centred at x,y. */
  glowAt(x: number, y: number, radius: number, r: number, g: number, b: number, a = 1) {
    this.drawRect(this.glow, x - radius, y - radius, radius * 2, radius * 2, { r, g, b, a, snap: false });
  }

  /** Arbitrary textured quad given 4 points (clockwise from top-left). */
  quadPts(tex: WebGLTexture, pts: number[][], u0: number, v0: number, u1: number, v1: number, col: number, fx: number) {
    if (this.curTex !== tex || this.quads >= MAX_QUADS) {
      this.flush();
      this.curTex = tex;
    }
    const f = this.f32;
    const u = this.u32;
    let i = this.quads * 4 * 6;
    const uv = [
      [u0, v0],
      [u1, v0],
      [u1, v1],
      [u0, v1],
    ];
    for (let k = 0; k < 4; k++) {
      f[i] = pts[k][0];
      f[i + 1] = pts[k][1];
      f[i + 2] = uv[k][0];
      f[i + 3] = uv[k][1];
      u[i + 4] = col;
      u[i + 5] = fx;
      i += 6;
    }
    this.quads++;
  }

  private quad(tex: WebGLTexture, x0: number, y0: number, x1: number, y1: number, u0: number, v0: number, u1: number, v1: number, col: number, fx: number) {
    if (this.curTex !== tex || this.quads >= MAX_QUADS) {
      this.flush();
      this.curTex = tex;
    }
    const f = this.f32;
    const u = this.u32;
    let i = this.quads * 24;
    f[i] = x0; f[i + 1] = y0; f[i + 2] = u0; f[i + 3] = v0; u[i + 4] = col; u[i + 5] = fx; i += 6;
    f[i] = x1; f[i + 1] = y0; f[i + 2] = u1; f[i + 3] = v0; u[i + 4] = col; u[i + 5] = fx; i += 6;
    f[i] = x1; f[i + 1] = y1; f[i + 2] = u1; f[i + 3] = v1; u[i + 4] = col; u[i + 5] = fx; i += 6;
    f[i] = x0; f[i + 1] = y1; f[i + 2] = u0; f[i + 3] = v1; u[i + 4] = col; u[i + 5] = fx;
    this.quads++;
  }

  // ---------- passes ----------
  /** Camera top-left in world px (float). */
  setCamera(cx: number, cy: number) {
    const ix = Math.floor(cx);
    const iy = Math.floor(cy);
    this.sub.x = cx - ix;
    this.sub.y = cy - iy;
    // rt has 1 px margin: rt texel 1 = view texel 0
    this.ox = ix - 1;
    this.oy = iy - 1;
  }

  beginScene(r: number, g: number, b: number) {
    this.drawCalls = 0;
    const gl = this.gl;
    this.bindTarget(this.scene);
    gl.clearColor(r, g, b, 1);
    gl.clear(gl.COLOR_BUFFER_BIT);
    this.startBatch();
  }

  beginLights(r: number, g: number, b: number) {
    this.flush();
    const gl = this.gl;
    this.bindTarget(this.light);
    gl.clearColor(r * 0.5, g * 0.5, b * 0.5, 1);
    gl.clear(gl.COLOR_BUFFER_BIT);
    this.startBatch();
    this.setBlend(true, true);
  }

  /** light intensity 1 = full white light (buffer stores half). */
  lightAt(x: number, y: number, radius: number, r: number, g: number, b: number, intensity = 1) {
    const k = 0.5 * intensity;
    this.drawRect(this.glow, x - radius, y - radius, radius * 2, radius * 2, { r: r * k, g: g * k, b: b * k, a: 1, snap: false });
  }

  /** scene * light -> lit, then leave lit bound for emissive (additive) drawing. */
  beginEmissive() {
    this.flush();
    const gl = this.gl;
    this.bindTarget(this.lit);
    gl.disable(gl.BLEND);
    gl.useProgram(this.progComposite);
    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, this.scene.tex);
    gl.activeTexture(gl.TEXTURE1);
    gl.bindTexture(gl.TEXTURE_2D, this.light.tex);
    gl.uniform1i(gl.getUniformLocation(this.progComposite, 'uScene'), 0);
    gl.uniform1i(gl.getUniformLocation(this.progComposite, 'uLight'), 1);
    gl.bindVertexArray(this.fullVao);
    gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
    gl.enable(gl.BLEND);
    gl.activeTexture(gl.TEXTURE0);
    this.curTex = null;
    this.startBatch();
    this.setBlend(true, true);
  }

  /** Switch back to normal blending while still drawing into lit (unlit overlays). */
  overlayNormal() {
    this.setBlend(false);
  }

  present(fx: PostFX, time: number) {
    this.flush();
    const gl = this.gl;
    gl.disable(gl.BLEND);
    gl.bindVertexArray(this.fullVao);
    // bright pass -> bloom[0]
    this.bindTarget(this.bloom[0]);
    gl.useProgram(this.progBright);
    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, this.lit.tex);
    gl.uniform1i(gl.getUniformLocation(this.progBright, 'uTex'), 0);
    gl.uniform1f(gl.getUniformLocation(this.progBright, 'uThr'), fx.bloomThreshold);
    gl.uniform2f(gl.getUniformLocation(this.progBright, 'uTexel'), 1 / this.lit.w, 1 / this.lit.h);
    gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
    // blur half res
    this.blur(this.bloom[0], this.bloom[1]);
    // downsample to quarter via blur pass reading half
    this.bindTarget(this.bloom[2]);
    gl.useProgram(this.progBlur);
    gl.bindTexture(gl.TEXTURE_2D, this.bloom[0].tex);
    gl.uniform2f(gl.getUniformLocation(this.progBlur, 'uDir'), 0, 0);
    gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
    this.blur(this.bloom[2], this.bloom[3]);
    this.blur(this.bloom[2], this.bloom[3]);

    // final
    this.bindTarget(null);
    const p = this.progFinal;
    gl.useProgram(p);
    const U = (n: string) => gl.getUniformLocation(p, n);
    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, this.lit.tex);
    gl.activeTexture(gl.TEXTURE1);
    gl.bindTexture(gl.TEXTURE_2D, this.bloom[0].tex);
    gl.activeTexture(gl.TEXTURE2);
    gl.bindTexture(gl.TEXTURE_2D, this.bloom[2].tex);
    gl.uniform1i(U('uLit'), 0);
    gl.uniform1i(U('uBloomA'), 1);
    gl.uniform1i(U('uBloomB'), 2);
    gl.uniform2f(U('uRT'), this.rtW, this.rtH);
    gl.uniform2f(U('uView'), this.canvas.width / this.scale, this.canvas.height / this.scale);
    gl.uniform2f(U('uOff'), 1 + this.sub.x, 1 + this.sub.y);
    gl.uniform1f(U('uBloom'), fx.bloom);
    gl.uniform1f(U('uVig'), fx.vignette);
    gl.uniform1f(U('uAb'), fx.aberration);
    gl.uniform1f(U('uSat'), fx.saturation);
    gl.uniform1f(U('uCon'), fx.contrast);
    gl.uniform1f(U('uHurt'), fx.hurt);
    gl.uniform1f(U('uFade'), fx.fade);
    gl.uniform1f(U('uGrain'), fx.grain);
    gl.uniform1f(U('uTime'), time % 100);
    gl.uniform3f(U('uTint'), fx.tint[0], fx.tint[1], fx.tint[2]);
    gl.uniform4f(U('uFlash'), fx.flash[0], fx.flash[1], fx.flash[2], fx.flash[3]);
    const waves = new Float32Array(16);
    fx.waves.slice(0, 4).forEach((w, i) => waves.set([w.x, w.y, w.r, w.s], i * 4));
    gl.uniform4fv(U('uWave'), waves);
    gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
    gl.activeTexture(gl.TEXTURE0);
    gl.enable(gl.BLEND);
    this.curTex = null;
  }

  private blur(a: RT, b: RT) {
    const gl = this.gl;
    gl.useProgram(this.progBlur);
    const dir = gl.getUniformLocation(this.progBlur, 'uDir');
    gl.uniform1i(gl.getUniformLocation(this.progBlur, 'uTex'), 0);
    this.bindTarget(b);
    gl.bindTexture(gl.TEXTURE_2D, a.tex);
    gl.uniform2f(dir, 1 / a.w, 0);
    gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
    this.bindTarget(a);
    gl.bindTexture(gl.TEXTURE_2D, b.tex);
    gl.uniform2f(dir, 0, 1 / b.h);
    gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
  }
}

export function packColor(r: number, g: number, b: number, a: number): number {
  const c = (v: number) => Math.max(0, Math.min(255, Math.round(v * 255)));
  return (c(a) << 24) | (c(b) << 16) | (c(g) << 8) | c(r);
}

function solid(w: number, h: number, color: string) {
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  const x = c.getContext('2d')!;
  x.fillStyle = color;
  x.fillRect(0, 0, w, h);
  return c;
}

function radial(size: number) {
  const c = document.createElement('canvas');
  c.width = c.height = size;
  const x = c.getContext('2d')!;
  const img = x.createImageData(size, size);
  for (let j = 0; j < size; j++)
    for (let i = 0; i < size; i++) {
      const dx = (i + 0.5) / size * 2 - 1;
      const dy = (j + 0.5) / size * 2 - 1;
      const d = Math.min(1, Math.sqrt(dx * dx + dy * dy));
      // smooth falloff with a soft core
      const v = Math.pow(1 - d, 2.2) * (1 - d * d * 0.2);
      const k = (j * size + i) * 4;
      img.data[k] = img.data[k + 1] = img.data[k + 2] = 255;
      img.data[k + 3] = Math.round(Math.max(0, v) * 255);
    }
  x.putImageData(img, 0, 0);
  return c;
}
