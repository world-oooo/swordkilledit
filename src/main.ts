import './style.css';
import { Renderer, type PostFX, type Tex } from './core/gl';
import { Assets } from './core/assets';
import { Input } from './core/input';
import { audio } from './core/audio';
import { clamp, easeInOut, rng } from './core/math';
import { Particles } from './game/fx';
import { World, fmtTime } from './game/world';
import { UI } from './ui/ui';
import { OPENING, ENDING } from './game/story';
import { loadSave, hasSave, freshSave, writeSave } from './game/save';
import { REGIONS } from './game/data';
import type { RoomKind } from './game/dungeon';

const VIEW_H = 440;
const ILLUS = ['keyart', 'story_1', 'story_2', 'story_3', 'story_end'];

interface Scene {
  name: string;
  update(dt: number): void;
  render(t: number): void;
  leave?(): void;
}

const bootEl = document.getElementById('boot')!;
const bootFill = bootEl.querySelector('.fill') as HTMLElement;

function bootError(msg: string) {
  const e = document.createElement('div');
  e.className = 'err';
  e.textContent = msg;
  bootEl.appendChild(e);
}

function uiScale() {
  const dpr = Math.min(window.devicePixelRatio || 1, 3);
  const k = Math.max(1, Math.round((window.innerHeight * dpr) / 540));
  return k / dpr;
}

function baseFx(): PostFX {
  return {
    bloom: 0.8, bloomThreshold: 0.62, vignette: 0.55, aberration: 0.1, saturation: 1.04, contrast: 1.05,
    tint: [1, 1, 1], flash: [1, 1, 1, 0], hurt: 0, waves: [], fade: 0, grain: 0.035,
  };
}

async function main() {
  const canvas = document.getElementById('game') as HTMLCanvasElement;
  let r: Renderer;
  try {
    r = new Renderer(canvas);
  } catch (e) {
    bootError(`그래픽을 시작하지 못했어요. 최신 Chrome, Edge, Safari, Firefox에서 열어 주세요. (${(e as Error).message})`);
    return;
  }
  r.resize(VIEW_H);
  const input = new Input();
  const save = loadSave();
  audio.volume.master = save.settings.master;
  audio.volume.music = save.settings.music;
  audio.volume.sfx = save.settings.sfx;

  await Promise.all(
    ['12px Galmuri11', '12px Galmuri11Bold', '10px Galmuri9', '15px Galmuri14'].map((f) => document.fonts.load(f).catch(() => undefined)),
  );
  const assets = new Assets(r);
  try {
    await assets.load('./assets', ILLUS, (p) => (bootFill.style.width = `${Math.round(p * 100)}%`));
  } catch (e) {
    bootError(`리소스를 불러오지 못했어요. 새로고침해 주세요. (${(e as Error).message})`);
    return;
  }
  const illus = new Map<string, Tex>();
  for (const n of ILLUS) {
    const im = assets.images.get(n);
    if (im) illus.set(n, r.texFromImage(im));
  }

  const app = document.getElementById('app')!;
  const ui = new UI(app, assets, save);
  ui.setScale(uiScale());
  ui.showHud(false);
  const layer = document.createElement('div');
  layer.className = 'scene';
  app.insertBefore(layer, app.firstChild);

  let world: World | null = null;
  let scene: Scene;

  const unlock = () => audio.unlock();
  window.addEventListener('pointerdown', unlock, { once: false });
  window.addEventListener('keydown', unlock, { once: false });

  // ------------------------------------------------------------ helpers
  /** draws a 400x225 illustration at an integer scale that covers the view */
  function drawIllus(tex: Tex, panX: number, panY: number) {
    const k = Math.max(1, Math.ceil(Math.max(r.vw / 400, r.vh / 225)));
    const W = 400 * k, H = 225 * k;
    const cx = (W - r.vw) * panX;
    const cy = (H - r.vh) * panY;
    r.setCamera(cx, cy);
    r.drawRect(tex, 0, 0, W, H);
    return { k, W, H, cx, cy };
  }

  function embers(p: Particles, cx: number, cy: number, dt: number, rate: number) {
    if (rng.chance(dt * rate)) {
      const warm = rng.chance(0.8);
      p.spawn({
        x: cx + rng.range(-20, r.vw + 20), y: cy + r.vh + 6, z: 0, vx: rng.range(4, 22), vy: rng.range(-4, 2), vz: rng.range(16, 46), g: 0,
        life: rng.range(4, 8), size: rng.chance(0.25) ? 2 : 1, size1: 1, add: true,
        r: warm ? 1 : 0.8, gc: warm ? rng.range(0.45, 0.7) : 0.5, b: warm ? 0.18 : 1, a: rng.range(0.6, 1),
      });
    }
  }

  // ------------------------------------------------------------ title
  function titleScene(skipPress: boolean): Scene {
    layer.innerHTML = '';
    ui.showHud(false);
    const parts = new Particles();
    let t = 0;
    let pressed = skipPress;
    let leaving = 0;
    let fade = 1;
    let logoT = skipPress ? 2 : 0;
    const press = document.createElement('div');
    press.className = 'press';
    press.textContent = '아무 키나 눌러 시작';
    const menu = document.createElement('div');
    menu.className = 'title-menu';
    const foot = document.createElement('div');
    foot.className = 'title-foot';
    foot.innerHTML = '<span>이동 WASD · 대시 SHIFT · 불씨 해방 SPACE · 대화 E · 물약 Q</span><span>웹판 v2.0</span>';
    layer.append(menu, foot);
    if (!pressed) layer.appendChild(press);

    type Item = { label: string; act: () => void };
    const items: Item[] = [];
    if (hasSave() && save.seenOpening) items.push({ label: '이어하기', act: () => leave(() => go(gameScene('boot'))) });
    items.push({
      label: '새로운 여정',
      act: () => {
        const start = () => {
          Object.assign(save, freshSave());
          writeSave(save);
          leave(() => go(storyScene(OPENING, 'title', () => {
            save.seenOpening = true;
            writeSave(save);
            go(gameScene('boot'));
          })));
        };
        if (hasSave() && save.seenOpening) ui.confirm('지금까지 새긴 영혼석과 기록이 모두 사라져요. 처음부터 시작할까요?', '처음부터', '돌아가기', start);
        else start();
      },
    });
    items.push({ label: '설정', act: () => ui.openPause({ inRun: false }) });
    let sel = 0;
    const rows = items.map((it, i) => {
      const el = document.createElement('div');
      el.className = 'mi';
      el.textContent = it.label;
      el.addEventListener('pointerenter', () => setSel(i));
      el.addEventListener('click', () => {
        if (!pressed || leaving || ui.busy) return;
        setSel(i);
        choose();
      });
      menu.appendChild(el);
      return el;
    });
    const setSel = (i: number) => {
      if (i !== sel) audio.play('tick', { vol: 0.3 });
      sel = (i + rows.length) % rows.length;
      rows.forEach((e, k) => e.classList.toggle('sel', k === sel));
    };
    setSel(0);
    const choose = () => {
      audio.play('confirm');
      items[sel].act();
    };
    const showMenu = () => {
      pressed = true;
      press.remove();
      menu.classList.add('on');
      audio.music('title');
    };
    if (pressed) {
      menu.classList.add('on');
      audio.music('title');
    }
    function leave(then: () => void) {
      leaving = 0.001;
      menu.classList.remove('on');
      audio.music(null);
      after = then;
    }
    let after: (() => void) | null = null;

    return {
      name: 'title',
      update(dt) {
        t += dt;
        logoT += dt;
        if (leaving) {
          leaving += dt;
          fade = Math.min(1, leaving / 0.7);
          if (leaving > 0.8 && after) {
            const a = after;
            after = null;
            a();
          }
          return;
        }
        fade = Math.max(0, fade - dt / 1.4);
        if (ui.busy) return;
        if (!pressed) {
          if (input.anyKeyHit && t > 0.4) {
            audio.unlock();
            audio.play('confirm');
            showMenu();
          }
          return;
        }
        if (input.hit('up')) setSel(sel - 1);
        if (input.hit('down')) setSel(sel + 1);
        if (input.hit('confirm') || input.hit('interact')) choose();
      },
      render(time) {
        const tex = illus.get('keyart')!;
        r.beginScene(0, 0, 0);
        const v = drawIllus(tex, 0.5 + Math.sin(time * 0.11) * 0.35, 0.5 + Math.sin(time * 0.07) * 0.4);
        const dt = 1 / 60;
        embers(parts, v.cx, v.cy, dt, 14);
        parts.update(dt);
        r.beginLights(0.78, 0.76, 0.86);
        const fl = 0.9 + Math.sin(time * 9) * 0.05 + Math.sin(time * 23) * 0.04;
        r.lightAt((80 / 400) * v.W, (176 / 225) * v.H, 110, 1, 0.62, 0.32, 0.3 * fl);
        r.lightAt((272 / 400) * v.W, (110 / 225) * v.H, 150, 0.75, 0.45, 1, 0.18);
        r.beginEmissive();
        parts.draw(r, true, r.white);
        const la = clamp((logoT - 0.5) / 0.9, 0, 1);
        const lx = v.cx + r.vw / 2;
        const ly = v.cy + r.vh * 0.43 + Math.round(Math.sin(time * 1.3) * 1);
        if (la > 0) r.glowAt(lx, ly - 36, 150, 0.55 * la, 0.25 * la, 0.08 * la, 0.55);
        r.overlayNormal();
        if (la > 0) {
          const flash = 1 - clamp((logoT - 0.5) / 0.5, 0, 1);
          r.draw(assets.f('logo'), lx, ly, { a: la, flash: flash * 0.9, fr: 1, fg: 0.9, fb: 0.7 });
        }
        const fx = baseFx();
        fx.fade = fade;
        fx.vignette = 0.62;
        r.present(fx, time);
      },
    };
  }

  // ------------------------------------------------------------ story panels
  function storyScene(panels: { image: string; lines: string[] }[], music: string | null, done: () => void, white = false): Scene {
    layer.innerHTML = '';
    ui.showHud(false);
    if (music) audio.music(music);
    const parts = new Particles();
    const shade = document.createElement('div');
    shade.className = 'story-shade';
    layer.appendChild(shade);
    const text = document.createElement('div');
    text.className = 'story-text';
    const skip = document.createElement('div');
    skip.className = 'story-skip';
    skip.innerHTML = '<kbd>E</kbd> 다음  <kbd>ESC</kbd> 건너뛰기';
    layer.append(text, skip);
    let idx = 0;
    let t = 0;
    let shown = 0;
    let lineT = 0;
    let fade = 1;
    let out = 0;
    let finished = false;
    const setPanel = () => {
      text.innerHTML = '';
      for (const l of panels[idx].lines) {
        const d = document.createElement('div');
        d.className = 'ln';
        d.textContent = l;
        text.appendChild(d);
      }
      shown = 0;
      t = 0;
      lineT = 0.9;
    };
    setPanel();
    const reveal = () => {
      const lns = text.querySelectorAll('.ln');
      if (shown < lns.length) {
        lns[shown].classList.add('on');
        shown++;
        audio.play('text', { pitch: 0.8, vol: 0.25 });
        lineT = 2.6;
        return true;
      }
      return false;
    };
    const next = () => {
      if (out) return;
      out = 0.001;
    };
    const finish = () => {
      if (finished) return;
      finished = true;
      done();
    };
    return {
      name: 'story',
      update(dt) {
        t += dt;
        if (out) {
          out += dt;
          fade = Math.min(1, out / 0.6);
          if (out > 0.7) {
            out = 0;
            idx++;
            if (idx >= panels.length) {
              finish();
              return;
            }
            setPanel();
          }
          return;
        }
        fade = Math.max(0, fade - dt / 0.8);
        if (input.hit('back') || input.hit('pause')) {
          idx = panels.length - 1;
          next();
          return;
        }
        lineT -= dt;
        const all = shown >= panels[idx].lines.length;
        if (input.hit('confirm') || input.hit('interact')) {
          if (!reveal()) next();
        } else if (lineT <= 0) {
          if (!reveal() && all) next();
        }
      },
      render(time) {
        const p = panels[Math.min(idx, panels.length - 1)];
        const tex = illus.get(p.image)!;
        r.beginScene(0, 0, 0);
        const k = easeInOut(clamp(t / 12, 0, 1));
        const dir = idx % 2 === 0 ? 1 : -1;
        const v = drawIllus(tex, dir > 0 ? 0.1 + k * 0.8 : 0.9 - k * 0.8, 0.7 - k * 0.4);
        embers(parts, v.cx, v.cy, 1 / 60, 6);
        parts.update(1 / 60);
        r.beginLights(1, 1, 1);
        r.beginEmissive();
        parts.draw(r, true, r.white);
        r.overlayNormal();
        const fx = baseFx();
        fx.vignette = 0.7;
        fx.bloom = 0.35;
        fx.bloomThreshold = 0.9;
        if (white) fx.flash = [1, 0.98, 0.94, fade];
        else fx.fade = fade;
        r.present(fx, time);
      },
    };
  }

  // ------------------------------------------------------------ credits
  function creditsScene(): Scene {
    layer.innerHTML = '';
    const st = save.stats;
    const wrap = document.createElement('div');
    wrap.className = 'credits';
    const logo = document.createElement('img');
    const lk = Math.max(1, Math.round(ui.u * window.devicePixelRatio * 1.2));
    logo.src = assets.iconURL('logo', lk);
    logo.style.width = `${(300 * lk) / window.devicePixelRatio}px`;
    wrap.innerHTML = '';
    wrap.appendChild(logo);
    const rows: [string, string][] = [
      ['흑요성을 밝힌 횟수', String(st.clears)],
      ['최단 기록', fmtTime(st.bestTime)],
      ['쓰러진 횟수', String(save.story.deaths)],
      ['쓰러뜨린 적', String(st.kills)],
    ];
    for (const [k, v] of rows) {
      const d = document.createElement('div');
      d.className = 'row';
      d.innerHTML = `${k}<b>${v}</b>`;
      wrap.appendChild(d);
    }
    const thanks = document.createElement('div');
    thanks.className = 'row';
    thanks.style.marginTop = 'calc(var(--u) * 14)';
    thanks.textContent = '끝까지 함께해 줘서 고마워요.';
    wrap.appendChild(thanks);
    const font = document.createElement('div');
    font.className = 'row';
    font.textContent = '글꼴 갈무리 (SIL OFL 1.1)';
    wrap.appendChild(font);
    const hint = document.createElement('div');
    hint.className = 'row';
    hint.style.marginTop = 'calc(var(--u) * 14)';
    hint.innerHTML = '<kbd>E</kbd> 등불마을로';
    wrap.appendChild(hint);
    layer.appendChild(wrap);
    requestAnimationFrame(() => wrap.classList.add('on'));
    const parts = new Particles();
    let t = 0;
    let out = 0;
    return {
      name: 'credits',
      update(dt) {
        t += dt;
        if (out) {
          out += dt;
          if (out > 0.9) go(gameScene('clear'));
          return;
        }
        if (t > 2 && (input.hit('confirm') || input.hit('interact') || input.hit('back'))) {
          out = 0.001;
          wrap.classList.remove('on');
        }
      },
      render(time) {
        r.setCamera(0, 0);
        r.beginScene(0.02, 0.015, 0.02);
        embers(parts, 0, 0, 1 / 60, 18);
        parts.update(1 / 60);
        r.beginLights(1, 1, 1);
        r.beginEmissive();
        parts.draw(r, true, r.white);
        r.overlayNormal();
        const fx = baseFx();
        fx.fade = out ? Math.min(1, out / 0.8) : Math.max(0, 1 - t / 1.2);
        r.present(fx, time);
      },
    };
  }

  // ------------------------------------------------------------ game
  function gameScene(reason: 'boot' | 'clear'): Scene {
    layer.innerHTML = '';
    if (!world) {
      world = new World(r, assets, input, ui, save);
      world.onEnding = () => {
        ui.closeAll();
        ui.showHud(false);
        go(storyScene([{ image: 'story_end', lines: ENDING }], null, () => go(creditsScene()), true));
      };
      world.onTitle = () => {
        ui.closeAll();
        go(titleScene(true));
      };
    }
    const w = world;
    w.goHub(reason);
    return {
      name: 'game',
      update(dt) {
        w.update(dt);
        const p = w.player;
        const s = w.stats;
        ui.hud({
          mode: w.mode, hp: Math.max(0, p.hp), maxHp: s.maxHp, shield: p.shield, maxShield: s.maxShield, energy: p.energy, maxEnergy: s.maxEnergy,
          embers: w.run.embers, gems: save.gems, potions: w.run.potions, stage: w.run.stage, swordName: w.sword.name, swordFrame: w.sword.frame,
          skillT: p.skillT, dashCd: Math.max(0, p.dashCd) / (0.62 * s.dashCd), combo: w.run.combo, comboMul: w.comboMul(),
          region: w.mode === 'run' ? w.region.name : '등불마을',
        });
        const b = w.boss;
        ui.boss(b && b.awake && !b.dead ? { name: b.def.name, title: b.def.title, frac: Math.max(0, b.hp / b.maxHp), phase2: b.phase === 2 } : null);
      },
      render() {
        w.render();
      },
      leave() {
        ui.showHud(false);
        ui.boss(null);
        ui.prompt(null);
      },
    };
  }

  function go(s: Scene) {
    scene?.leave?.();
    scene = s;
  }

  // ------------------------------------------------------------ loop
  window.addEventListener('resize', () => {
    r.resize(VIEW_H);
    ui.setScale(uiScale());
  });

  const frameMs: number[] = [];
  const workMs: number[] = [];
  let last = performance.now();
  const loop = (now: number) => {
    const dt = Math.min(0.05, Math.max(0, (now - last) / 1000));
    frameMs.push(now - last);
    if (frameMs.length > 240) frameMs.shift();
    last = now;
    const t0 = performance.now();
    input.poll();
    ui.tick(dt, input);
    scene.update(dt);
    scene.render(now / 1000);
    input.clear();
    workMs.push(performance.now() - t0);
    if (workMs.length > 240) workMs.shift();
    requestAnimationFrame(loop);
  };

  scene = titleScene(false);
  bootEl.classList.add('done');
  setTimeout(() => bootEl.remove(), 600);
  requestAnimationFrame(loop);

  if (import.meta.env.DEV) {
    const stat = (a: number[]) => {
      const s = [...a].sort((x, y) => x - y);
      return { avg: +(a.reduce((x, y) => x + y, 0) / Math.max(1, a.length)).toFixed(2), p95: +(s[Math.floor(s.length * 0.95)] ?? 0).toFixed(2), max: +(s[s.length - 1] ?? 0).toFixed(2) };
    };
    (window as unknown as Record<string, unknown>).__sk = {
      get world() {
        return world;
      },
      get scene() {
        return scene.name;
      },
      start() {
        save.seenOpening = true;
        writeSave(save);
        go(gameScene('boot'));
      },
      title() {
        go(titleScene(true));
      },
      opening() {
        go(storyScene(OPENING, 'title', () => go(gameScene('boot'))));
      },
      ending() {
        world?.onEnding();
      },
      jump(i: number, kind?: RoomKind) {
        if (scene.name !== 'game') go(gameScene('boot'));
        world!.devJump(i, kind);
      },
      god(on = true) {
        if (world) world.god = on;
      },
      kill() {
        world?.devKillAll();
      },
      gems(n: number) {
        save.gems += n;
        writeSave(save);
      },
      perf() {
        return { frame: stat(frameMs), work: stat(workMs), draws: r.drawCalls, view: [r.vw, r.vh, r.scale] };
      },
      regions: REGIONS.map((x) => x.id),
    };
  }
}

main();
