// DOM layer over the canvas: HUD, dialogue, menus, banners. Everything is sized
// in UI pixels (--u) so the Galmuri pixel font lands on whole device pixels.

import type { Assets } from '../core/assets';
import type { Input } from '../core/input';
import { audio } from '../core/audio';
import { SLOTS, SLOT_NAME, TIER_COLOR, TIER_NAME, UPGRADES, EQUIP_LORE, equipBonus, type SwordDef } from '../game/data';
import { SPEAKER_NAME, type Line, type Speaker } from '../game/story';
import { writeSave, type SaveData } from '../game/save';
import type { Floor } from '../game/dungeon';
import type { World } from '../game/world';
import { fmtTime } from '../game/world';

export interface HudData {
  mode: 'hub' | 'run';
  hp: number;
  maxHp: number;
  shield: number;
  maxShield: number;
  energy: number;
  maxEnergy: number;
  embers: number;
  gems: number;
  potions: number;
  stage: number;
  swordName: string;
  swordFrame: string;
  skillT: number;
  dashCd: number;
  combo: number;
  comboMul: number;
  region: string;
}

export interface ResultData {
  title: string;
  region: string;
  time: number;
  kills: number;
  gems: number;
  embers: number;
  sword: string;
  combo: number;
  tip: string;
}

const h = <K extends keyof HTMLElementTagNameMap>(tag: K, cls = '', html = ''): HTMLElementTagNameMap[K] => {
  const el = document.createElement(tag);
  if (cls) el.className = cls;
  if (html) el.innerHTML = html;
  return el;
};

const esc = (s: string) => s.replace(/[&<>]/g, (c) => (c === '&' ? '&amp;' : c === '<' ? '&lt;' : '&gt;'));

type Modal = { el: HTMLElement; key: (a: 'up' | 'down' | 'left' | 'right' | 'confirm' | 'back') => void; close?: () => void };

export class UI {
  root: HTMLElement;
  private hudEl: HTMLElement;
  private bars: Record<'hp' | 'sh' | 'en', { fill: HTMLElement; lag: HTMLElement; txt: HTMLElement; last: string }>;
  private cur = { embers: '', gems: '', potions: '' };
  private emberEl: HTMLElement;
  private gemEl: HTMLElement;
  private potionEl: HTMLElement;
  private potionBox: HTMLElement;
  private swordEl: HTMLElement;
  private swordName: HTMLElement;
  private swordIcon: HTMLImageElement;
  private pips: HTMLElement[] = [];
  private skillEl: HTMLElement;
  private skillFill: HTMLElement;
  private skillLbl: HTMLElement;
  private dashEl: HTMLElement;
  private dashFill: HTMLElement;
  private comboEl: HTMLElement;
  private comboN: HTMLElement;
  private comboM: HTMLElement;
  private bossEl: HTMLElement;
  private bossFill: HTMLElement;
  private bossLag: HTMLElement;
  private bossName: HTMLElement;
  private bossTitle: HTMLElement;
  private bossLagV = 1;
  private bannerEl: HTMLElement;
  private toastsEl: HTMLElement;
  private promptEl: HTMLElement;
  private promptTxt: HTMLElement;
  private mapEl: HTMLCanvasElement;
  private mapWrap: HTMLElement;
  private regionEl: HTMLElement;
  private barkEl: HTMLElement;
  private dlg: HTMLElement;
  private dlgPortrait: HTMLImageElement;
  private dlgName: HTMLElement;
  private dlgText: HTMLElement;
  private dlgMore: HTMLElement;
  private lines: Line[] = [];
  private lineIdx = 0;
  private typed = 0;
  private typeAcc = 0;
  private onDlgDone: (() => void) | null = null;
  private modals: Modal[] = [];
  private barkT = 0;
  private lagV = { hp: 1, sh: 1, en: 1 };
  private skillReady = false;
  u = 2;

  constructor(parent: HTMLElement, private a: Assets, private save: SaveData) {
    this.root = h('div', 'ui');
    parent.appendChild(this.root);

    // HUD
    this.hudEl = h('div', 'hud');
    const stat = h('div', 'panel stat');
    const mkBar = (cls: string, icon: string) => {
      const row = h('div', `bar ${cls}`);
      const ic = h('img', 'ico') as HTMLImageElement;
      ic.src = this.a.iconURL(icon, 1);
      const track = h('div', 'track');
      const lag = h('div', 'lag');
      const fill = h('div', 'fill');
      track.append(lag, fill);
      const txt = h('div', 'num');
      row.append(ic, track, txt);
      stat.appendChild(row);
      return { fill, lag, txt, last: '' };
    };
    this.bars = { hp: mkBar('hp', 'pk.heart'), sh: mkBar('sh', 'eq.helmet1'), en: mkBar('en', 'pk.mana') };
    const cur = h('div', 'cur');
    const mkCur = (icon: string) => {
      const c = h('div', 'c');
      const ic = h('img', 'ico') as HTMLImageElement;
      ic.src = this.a.iconURL(icon, 1);
      const n = h('span');
      c.append(ic, n);
      cur.appendChild(c);
      return { c, n };
    };
    this.emberEl = mkCur('pk.ember').n;
    this.gemEl = mkCur('pk.gem').n;
    const pot = mkCur('pk.potion');
    this.potionEl = pot.n;
    this.potionBox = pot.c;
    pot.c.appendChild(h('kbd', '', 'Q'));
    stat.appendChild(cur);
    this.hudEl.appendChild(stat);

    this.regionEl = h('div', 'region');
    this.mapWrap = h('div', 'panel map');
    this.mapEl = h('canvas') as HTMLCanvasElement;
    this.mapWrap.append(this.regionEl, this.mapEl);
    this.hudEl.appendChild(this.mapWrap);

    this.swordEl = h('div', 'panel sword');
    this.swordIcon = h('img', 'sw') as HTMLImageElement;
    const sinfo = h('div', 'si');
    this.swordName = h('div', 'nm');
    const pips = h('div', 'pips');
    for (let i = 0; i < 6; i++) {
      const p = h('i');
      this.pips.push(p);
      pips.appendChild(p);
    }
    sinfo.append(this.swordName, pips);
    this.swordEl.append(this.swordIcon, sinfo);
    this.hudEl.appendChild(this.swordEl);

    const act = h('div', 'actions');
    this.dashEl = h('div', 'act dash');
    this.dashFill = h('div', 'cd');
    this.dashEl.append(this.dashFill, h('b', '', '대시'), h('kbd', '', 'SHIFT'));
    this.skillEl = h('div', 'act skill');
    this.skillFill = h('div', 'fillv');
    this.skillLbl = h('b', '', '불씨 해방');
    this.skillEl.append(this.skillFill, this.skillLbl, h('kbd', '', 'SPACE'));
    act.append(this.dashEl, this.skillEl);
    this.hudEl.appendChild(act);

    this.comboEl = h('div', 'combo');
    this.comboN = h('div', 'n');
    this.comboM = h('div', 'm');
    this.comboEl.append(this.comboN, h('div', 'l', '연속 타격'), this.comboM);
    this.hudEl.appendChild(this.comboEl);

    this.bossEl = h('div', 'boss');
    this.bossName = h('div', 'bn');
    this.bossTitle = h('div', 'bt');
    const btrack = h('div', 'btrack');
    this.bossLag = h('div', 'lag');
    this.bossFill = h('div', 'fill');
    btrack.append(this.bossLag, this.bossFill, h('div', 'mark'));
    this.bossEl.append(this.bossTitle, this.bossName, btrack);
    this.hudEl.appendChild(this.bossEl);

    this.barkEl = h('div', 'bark');
    this.hudEl.appendChild(this.barkEl);
    this.root.appendChild(this.hudEl);

    this.bannerEl = h('div', 'banner');
    this.root.appendChild(this.bannerEl);
    this.toastsEl = h('div', 'toasts');
    this.root.appendChild(this.toastsEl);
    this.promptEl = h('div', 'prompt');
    this.promptTxt = h('span');
    this.promptEl.append(h('kbd', '', 'E'), this.promptTxt);
    this.root.appendChild(this.promptEl);

    // dialogue
    this.dlg = h('div', 'dlg');
    this.dlgPortrait = h('img', 'pt') as HTMLImageElement;
    const box = h('div', 'box');
    this.dlgName = h('div', 'who');
    this.dlgText = h('div', 'txt');
    this.dlgMore = h('div', 'more');
    box.append(this.dlgName, this.dlgText, this.dlgMore);
    this.dlg.append(this.dlgPortrait, box);
    this.dlg.addEventListener('pointerdown', () => this.advance());
    this.root.appendChild(this.dlg);
  }

  get busy() {
    return this.lines.length > 0 || this.modals.length > 0;
  }

  /** one UI pixel in CSS px; picked so it covers whole device pixels */
  setScale(u: number) {
    this.u = u;
    document.documentElement.style.setProperty('--u', `${u}px`);
    this.mapEl.width = Math.round(96 * u * devicePixelRatio);
    this.mapEl.height = Math.round(72 * u * devicePixelRatio);
  }

  showHud(on: boolean) {
    this.hudEl.style.display = on ? '' : 'none';
  }

  // ------------------------------------------------------------ per frame
  tick(dt: number, input: Input) {
    // dialogue
    if (this.lines.length) {
      this.typeAcc += dt * 34;
      const line = this.lines[this.lineIdx];
      const total = [...line.text].length;
      if (this.typed < total) {
        const before = Math.floor(this.typed);
        this.typed = Math.min(total, this.typed + dt * 34);
        const now = Math.floor(this.typed);
        if (now !== before && now % 2 === 0) audio.play('text', { pitch: line.who === 'hamel' || line.who === 'grok' || line.who === 'baldak' ? 0.75 : line.who === 'narration' ? 0.9 : 1.15, vol: 0.35 });
        this.dlgText.textContent = [...line.text].slice(0, now).join('');
      }
      this.dlgMore.style.visibility = this.typed >= total ? 'visible' : 'hidden';
      if (input.hit('confirm') || input.hit('interact') || input.hit('skill') || input.hit('back')) this.advance();
      input.clear();
    } else if (this.modals.length) {
      const m = this.modals[this.modals.length - 1];
      let back = false;
      for (const a of ['up', 'down', 'left', 'right', 'confirm', 'back'] as const) {
        if (!input.hit(a)) continue;
        if (a === 'back') back = true;
        else m.key(a);
      }
      if (input.hit('pause') || input.hit('inventory')) back = true;
      if (back && this.modals[this.modals.length - 1] === m) m.key('back');
      input.clear();
    }
    if (this.barkT > 0) {
      this.barkT -= dt;
      if (this.barkT <= 0) this.barkEl.classList.remove('on');
    }
  }

  hud(d: HudData) {
    const set = (k: 'hp' | 'sh' | 'en', v: number, max: number, txt: string) => {
      const b = this.bars[k];
      const f = max > 0 ? Math.max(0, Math.min(1, v / max)) : 0;
      b.fill.style.width = `${f * 100}%`;
      const lag = this.lagV[k];
      this.lagV[k] = lag > f ? Math.max(f, lag - 0.012) : f;
      b.lag.style.width = `${this.lagV[k] * 100}%`;
      if (b.last !== txt) {
        b.last = txt;
        b.txt.textContent = txt;
      }
    };
    set('hp', d.hp, d.maxHp, `${d.hp}/${d.maxHp}`);
    set('sh', d.shield, d.maxShield, `${d.shield}/${d.maxShield}`);
    set('en', d.energy, d.maxEnergy, `${Math.floor(d.energy)}`);
    const run = d.mode === 'run';
    this.hudEl.classList.toggle('hub', !run);
    const st = (el: HTMLElement, key: 'embers' | 'gems' | 'potions', v: number) => {
      const s = String(v);
      if (this.cur[key] !== s) {
        this.cur[key] = s;
        el.textContent = s;
        el.parentElement!.classList.remove('pop');
        void el.parentElement!.offsetWidth;
        el.parentElement!.classList.add('pop');
      }
    };
    st(this.emberEl, 'embers', d.embers);
    st(this.gemEl, 'gems', d.gems);
    st(this.potionEl, 'potions', d.potions);
    this.potionBox.classList.toggle('empty', d.potions === 0);
    if (this.swordName.textContent !== d.swordName) {
      this.swordName.textContent = d.swordName;
      this.swordIcon.src = this.a.iconURL(d.swordFrame, 2);
      this.swordEl.classList.remove('pop');
      void this.swordEl.offsetWidth;
      this.swordEl.classList.add('pop');
    }
    this.pips.forEach((p, i) => p.classList.toggle('on', i <= d.stage));
    const ready = d.energy >= 100;
    const active = d.skillT > 0;
    this.skillFill.style.height = `${active ? (d.skillT / 6.5) * 100 : Math.min(1, d.energy / 100) * 100}%`;
    this.skillEl.classList.toggle('ready', ready && !active);
    this.skillEl.classList.toggle('active', active);
    if (ready && !this.skillReady && run) audio.play('tick', { pitch: 1.5, vol: 0.4 });
    this.skillReady = ready;
    this.dashFill.style.height = `${Math.max(0, Math.min(1, d.dashCd)) * 100}%`;
    if (d.combo >= 5) {
      this.comboEl.classList.add('on');
      const n = String(d.combo);
      if (this.comboN.textContent !== n) {
        this.comboN.textContent = n;
        this.comboEl.classList.remove('hit');
        void this.comboEl.offsetWidth;
        this.comboEl.classList.add('hit');
      }
      this.comboM.textContent = `피해 +${Math.round((d.comboMul - 1) * 100)}%`;
    } else this.comboEl.classList.remove('on');
    if (this.regionEl.textContent !== d.region) this.regionEl.textContent = d.region;
  }

  boss(info: { name: string; title: string; frac: number; phase2: boolean } | null) {
    if (!info) {
      this.bossEl.classList.remove('on');
      return;
    }
    this.bossEl.classList.add('on');
    this.bossEl.classList.toggle('p2', info.phase2);
    if (this.bossName.textContent !== info.name) {
      this.bossName.textContent = info.name;
      this.bossTitle.textContent = info.title;
      this.bossLagV = 1;
    }
    this.bossFill.style.width = `${info.frac * 100}%`;
    this.bossLagV = this.bossLagV > info.frac ? Math.max(info.frac, this.bossLagV - 0.004) : info.frac;
    this.bossLag.style.width = `${this.bossLagV * 100}%`;
  }

  // ------------------------------------------------------------ transient text
  banner(title: string, sub = '') {
    this.bannerEl.innerHTML = `<div class="t">${esc(title)}</div>${sub ? `<div class="s">${esc(sub)}</div>` : ''}`;
    this.bannerEl.classList.remove('on');
    void this.bannerEl.offsetWidth;
    this.bannerEl.classList.add('on');
  }

  toast(icon: string | null, text: string, color = '#efe3c8') {
    const t = h('div', 'toast');
    if (icon) {
      const im = h('img') as HTMLImageElement;
      im.src = this.a.iconURL(icon, 1);
      t.appendChild(im);
    }
    const s = h('span');
    s.textContent = text;
    s.style.color = color;
    t.appendChild(s);
    this.toastsEl.appendChild(t);
    while (this.toastsEl.children.length > 4) this.toastsEl.firstChild!.remove();
    setTimeout(() => t.classList.add('out'), 2600);
    setTimeout(() => t.remove(), 3100);
  }

  bark(who: Speaker, text: string) {
    this.barkEl.innerHTML = '';
    if (who !== 'narration') {
      const im = h('img') as HTMLImageElement;
      im.src = this.a.iconURL(`pt.${who}`, 1);
      this.barkEl.appendChild(im);
    }
    const s = h('div', 'bx');
    s.innerHTML = `<b>${esc(SPEAKER_NAME[who])}</b><span>${esc(text)}</span>`;
    this.barkEl.appendChild(s);
    this.barkEl.classList.add('on');
    this.barkT = 3.4;
  }

  prompt(text: string | null, x = 0, y = 0) {
    if (!text) {
      this.promptEl.classList.remove('on');
      return;
    }
    if (this.promptTxt.textContent !== text) this.promptTxt.textContent = text;
    this.promptEl.style.transform = `translate(${Math.round(x)}px, ${Math.round(y)}px) translate(-50%, -100%)`;
    this.promptEl.classList.add('on');
  }

  minimap(floor: Floor | null, cur: number) {
    this.mapWrap.classList.toggle('off', !floor);
    if (!floor) return;
    const c = this.mapEl;
    const x = c.getContext('2d')!;
    x.clearRect(0, 0, c.width, c.height);
    const k = c.width / 96;
    const here = floor.rooms[cur];
    const cw = 14 * k, ch = 10 * k, gap = 5 * k;
    const ox = c.width / 2 - cw / 2;
    const oy = c.height / 2 - ch / 2;
    const pos = (gx: number, gy: number) => [ox + (gx - here.gx) * (cw + gap), oy + (gy - here.gy) * (ch + gap)];
    x.lineWidth = Math.max(1, Math.round(k));
    for (const r of floor.rooms) {
      if (!r.seen) continue;
      const [px, py] = pos(r.gx, r.gy);
      for (const d of ['e', 's'] as const) {
        const n = r.doors[d];
        if (n === undefined || !floor.rooms[n].seen) continue;
        x.fillStyle = r.visited || floor.rooms[n].visited ? '#8a7a5c' : '#4a4238';
        if (d === 'e') x.fillRect(px + cw, py + ch / 2 - k, gap, 2 * k);
        else x.fillRect(px + cw / 2 - k, py + ch, 2 * k, gap);
      }
    }
    for (const r of floor.rooms) {
      if (!r.seen) continue;
      const [px, py] = pos(r.gx, r.gy);
      x.fillStyle = r.id === cur ? '#f0c060' : r.visited ? (r.cleared ? '#6b5d48' : '#8a4a3a') : '#2e2822';
      x.fillRect(px, py, cw, ch);
      x.strokeStyle = r.id === cur ? '#fff3d0' : '#1a120c';
      x.strokeRect(px + 0.5, py + 0.5, cw - 1, ch - 1);
      const dot = r.kind === 'boss' ? '#e0483c' : r.kind === 'shop' ? '#46d6c0' : r.kind === 'treasure' ? '#ffd24a' : r.kind === 'elite' ? '#ff9a3a' : '';
      if (dot) {
        x.fillStyle = dot;
        x.fillRect(px + cw / 2 - 2 * k, py + ch / 2 - 2 * k, 4 * k, 4 * k);
      }
    }
  }

  // ------------------------------------------------------------ dialogue
  say(lines: Line[], done?: () => void) {
    if (!lines.length) {
      done?.();
      return;
    }
    this.lines = lines;
    this.lineIdx = 0;
    this.onDlgDone = done ?? null;
    this.showLine();
    this.dlg.classList.add('on');
    this.root.classList.add('talking');
    audio.setDuck(0.55);
  }

  private showLine() {
    const l = this.lines[this.lineIdx];
    this.typed = 0;
    this.dlgText.textContent = '';
    const narr = l.who === 'narration';
    this.dlg.classList.toggle('narr', narr);
    this.dlgName.textContent = SPEAKER_NAME[l.who];
    if (!narr) {
      this.dlgPortrait.src = this.a.iconURL(`pt.${l.who}`, 2);
      this.dlgPortrait.classList.toggle('spirit', l.who === 'eiren' || l.who === 'baldak_spirit');
    }
    this.dlg.classList.toggle('foe', ['grok', 'raven', 'niren', 'caldera', 'baldak'].includes(l.who));
  }

  private advance() {
    if (!this.lines.length) return;
    const l = this.lines[this.lineIdx];
    const total = [...l.text].length;
    if (this.typed < total) {
      this.typed = total;
      this.dlgText.textContent = l.text;
      return;
    }
    audio.play('confirm', { vol: 0.35, pitch: 1.2 });
    this.lineIdx++;
    if (this.lineIdx >= this.lines.length) {
      this.lines = [];
      this.dlg.classList.remove('on');
      this.root.classList.remove('talking');
      audio.setDuck(1);
      const cb = this.onDlgDone;
      this.onDlgDone = null;
      cb?.();
      return;
    }
    this.showLine();
  }

  // ------------------------------------------------------------ modals
  private push(m: Modal) {
    this.modals.push(m);
    this.root.appendChild(m.el);
    requestAnimationFrame(() => m.el.classList.add('on'));
  }

  private pop() {
    const m = this.modals.pop();
    if (!m) return;
    m.el.classList.remove('on');
    m.el.classList.add('off');
    setTimeout(() => m.el.remove(), 180);
    m.close?.();
  }

  private listNav(items: HTMLElement[], start = 0) {
    let i = start;
    const sel = (n: number) => {
      i = (n + items.length) % items.length;
      items.forEach((el, k) => el.classList.toggle('sel', k === i));
      items[i].scrollIntoView({ block: 'nearest' });
    };
    items.forEach((el, k) => el.addEventListener('pointerenter', () => sel(k)));
    sel(start);
    return {
      get i() {
        return i;
      },
      move: (d: number) => {
        sel(i + d);
        audio.play('tick', { vol: 0.3 });
      },
      sel,
    };
  }

  openForge(onClose?: () => void) {
    const el = h('div', 'modal forge');
    const card = h('div', 'card');
    card.innerHTML = `<div class="hd"><div><div class="ttl">하멜의 대장간</div><div class="sub">영혼석을 몸에 새긴다. 장비는 잃어도 새긴 것은 남는다.</div></div><div class="gems"><img src="${this.a.iconURL('pk.gem', 2)}"><span></span></div></div>`;
    const list = h('div', 'list');
    const rows: HTMLElement[] = [];
    const render = () => {
      (card.querySelector('.gems span') as HTMLElement).textContent = String(this.save.gems);
      UPGRADES.forEach((u, k) => {
        const lvl = this.save.upgrades[u.id] ?? 0;
        const max = u.costs.length;
        const cost = lvl < max ? u.costs[lvl] : 0;
        const row = rows[k];
        const pips = u.costs.map((_, j) => `<i class="${j < lvl ? 'on' : ''}"></i>`).join('');
        row.innerHTML = `<div class="nm">${esc(u.name)}</div><div class="ds">${esc(u.desc)}</div><div class="pp">${pips}</div><div class="cost ${lvl >= max ? 'done' : this.save.gems >= cost ? '' : 'no'}">${lvl >= max ? '완성' : `<img src="${this.a.iconURL('pk.gem', 1)}">${cost}`}</div>`;
      });
    };
    UPGRADES.forEach(() => {
      const row = h('div', 'row');
      rows.push(row);
      list.appendChild(row);
    });
    render();
    card.appendChild(list);
    card.appendChild(h('div', 'foot', '<kbd>E</kbd> 새기기 <kbd>ESC</kbd> 닫기'));
    el.appendChild(card);
    const nav = this.listNav(rows);
    const buy = () => {
      const u = UPGRADES[nav.i];
      const lvl = this.save.upgrades[u.id] ?? 0;
      if (lvl >= u.costs.length || this.save.gems < u.costs[lvl]) {
        audio.play('deny');
        rows[nav.i].classList.remove('shake');
        void rows[nav.i].offsetWidth;
        rows[nav.i].classList.add('shake');
        return;
      }
      this.save.gems -= u.costs[lvl];
      this.save.upgrades[u.id] = lvl + 1;
      writeSave(this.save);
      audio.play('buy');
      audio.play('block', { pitch: 0.7, vol: 0.5 });
      render();
      rows[nav.i].classList.remove('flash');
      void rows[nav.i].offsetWidth;
      rows[nav.i].classList.add('flash');
    };
    rows.forEach((r) => r.addEventListener('click', buy));
    el.addEventListener('pointerdown', (e) => {
      if (e.target === el) this.pop();
    });
    this.push({
      el,
      key: (a) => {
        if (a === 'up') nav.move(-1);
        else if (a === 'down') nav.move(1);
        else if (a === 'confirm') buy();
        else if (a === 'back') this.pop();
      },
      close: onClose,
    });
  }

  openInventory(w: World) {
    const el = h('div', 'modal inv');
    const card = h('div', 'card');
    const s = w.stats;
    const sw = w.sword;
    const statRows: [string, string][] = [
      ['최대 체력', String(s.maxHp)],
      ['최대 수호', String(s.maxShield)],
      ['피해', `${Math.round(sw.dmg * s.dmg * 10) / 10}`],
      ['공격 속도', `${Math.round(sw.rate * s.atkSpeed * 10) / 10}회/초`],
      ['이동 속도', `${Math.round(s.speed * 100)}%`],
      ['치명타', `${Math.round(s.crit * 100)}% · ${Math.round(s.critDmg * 100)}%`],
      ['회피', `${Math.round(s.dodge * 100)}%`],
      ['대시 재사용', `${Math.round(0.62 * s.dashCd * 100) / 100}초`],
    ];
    const slots = SLOTS.map((slot) => {
      const e = w.run.equips[slot];
      if (!e) return `<div class="slot empty"><div class="ic"></div><div><div class="nm">${SLOT_NAME[slot]}</div><div class="ds">비어 있음</div></div></div>`;
      return `<div class="slot"><div class="ic" style="border-color:${TIER_COLOR[e.tier]}"><img src="${this.a.iconURL(`eq.${slot}${e.tier}`, 2)}"></div><div><div class="nm" style="color:${TIER_COLOR[e.tier]}">${esc(w.equipName(e))} <small>${TIER_NAME[e.tier]}</small></div><div class="ds">${esc(equipBonus(e).label)}</div><div class="lore">${esc(EQUIP_LORE[slot][e.tier])}</div></div></div>`;
    }).join('');
    card.innerHTML = `
      <div class="hd"><div class="ttl">소지품</div><div class="sub">${w.mode === 'run' ? esc(w.region.name) : '등불마을'}</div></div>
      <div class="cols">
        <div class="left">
          <div class="swc"><img src="${this.a.iconURL(sw.frame, 3)}"><div class="nm">${esc(sw.name)}</div><div class="lore">${esc(sw.lore)}</div></div>
          <div class="stats">${statRows.map(([k, v]) => `<div><span>${k}</span><b>${v}</b></div>`).join('')}</div>
        </div>
        <div class="slots">${slots}</div>
      </div>
      <div class="foot"><kbd>TAB</kbd> 닫기</div>`;
    el.appendChild(card);
    el.addEventListener('pointerdown', (e) => {
      if (e.target === el) this.pop();
    });
    audio.play('tick');
    this.push({ el, key: (a) => (a === 'back' || a === 'confirm' ? this.pop() : undefined) });
  }

  openPause(hd: { inRun: boolean; quit?: () => void; title?: () => void }) {
    const el = h('div', 'modal pause');
    const card = h('div', 'card');
    card.innerHTML = `<div class="hd"><div class="ttl">${hd.title || hd.inRun ? '잠시 멈춤' : '설정'}</div></div>`;
    const list = h('div', 'menu');
    const st = this.save.settings;
    type Item = { label: () => string; act?: () => void; adj?: (d: number) => void };
    const pct = (v: number) => `${Math.round(v * 100)}%`;
    const vol = (k: 'master' | 'music' | 'sfx') => (d: number) => {
      st[k] = Math.max(0, Math.min(1, Math.round((st[k] + d * 0.1) * 10) / 10));
      audio.volume[k] = st[k];
      audio.applyVolume();
      writeSave(this.save);
      audio.play('tick');
    };
    const items: Item[] = [
      { label: () => '계속하기', act: () => this.pop() },
      { label: () => `전체 음량  ‹ ${pct(st.master)} ›`, adj: vol('master') },
      { label: () => `음악  ‹ ${pct(st.music)} ›`, adj: vol('music') },
      { label: () => `효과음  ‹ ${pct(st.sfx)} ›`, adj: vol('sfx') },
      { label: () => `화면 흔들림  ‹ ${pct(st.shake)} ›`, adj: (d) => { st.shake = Math.max(0, Math.min(1, Math.round((st.shake + d * 0.25) * 4) / 4)); writeSave(this.save); audio.play('tick'); } },
      { label: () => `번쩍임 효과  ‹ ${st.flashes ? '켬' : '끔'} ›`, adj: () => { st.flashes = !st.flashes; writeSave(this.save); audio.play('tick'); }, act: () => { st.flashes = !st.flashes; writeSave(this.save); audio.play('tick'); } },
    ];
    if (hd.inRun && hd.quit) items.push({ label: () => '포기하고 마을로', act: () => { this.pop(); hd.quit!(); } });
    if (hd.title) items.push({ label: () => '타이틀로', act: () => { this.pop(); hd.title!(); } });
    if (!hd.title && !hd.inRun) items[0] = { label: () => '닫기', act: () => this.pop() };
    const rows = items.map((it) => {
      const r = h('div', 'mi');
      r.textContent = it.label();
      list.appendChild(r);
      return r;
    });
    const refresh = () => items.forEach((it, k) => (rows[k].textContent = it.label()));
    card.appendChild(list);
    card.appendChild(h('div', 'foot', '<kbd>↑↓</kbd> 고르기 <kbd>←→</kbd> 조절 <kbd>E</kbd> 확인'));
    el.appendChild(card);
    const nav = this.listNav(rows);
    rows.forEach((r, k) => r.addEventListener('click', () => { const it = items[k]; if (it.act) it.act(); else it.adj?.(1); refresh(); }));
    audio.setDuck(0.4);
    this.push({
      el,
      key: (a) => {
        const it = items[nav.i];
        if (a === 'up') nav.move(-1);
        else if (a === 'down') nav.move(1);
        else if (a === 'left') it.adj?.(-1);
        else if (a === 'right') it.adj?.(1);
        else if (a === 'confirm') { if (it.act) it.act(); else it.adj?.(1); }
        else if (a === 'back') this.pop();
        refresh();
      },
      close: () => audio.setDuck(1),
    });
  }

  results(r: ResultData) {
    const el = h('div', 'modal results');
    const card = h('div', 'card');
    card.innerHTML = `
      <div class="big">${esc(r.title)}</div>
      <div class="where">${esc(r.region)}</div>
      <div class="grid">
        <div><span>버틴 시간</span><b>${fmtTime(r.time)}</b></div>
        <div><span>쓰러뜨린 적</span><b>${r.kills}</b></div>
        <div><span>최고 연속 타격</span><b>${r.combo}</b></div>
        <div><span>검</span><b>${esc(r.sword)}</b></div>
        <div class="keep"><span>지킨 영혼석</span><b><img src="${this.a.iconURL('pk.gem', 1)}">${r.gems}</b></div>
        <div class="lost"><span>흩어진 잿불 조각</span><b><img src="${this.a.iconURL('pk.ember', 1)}">${r.embers}</b></div>
      </div>
      <div class="tip">${esc(r.tip)}</div>
      <div class="foot"><kbd>E</kbd> 화톳불로</div>`;
    el.appendChild(card);
    const go = () => this.pop();
    el.addEventListener('click', go);
    let armed = false;
    setTimeout(() => (armed = true), 450);
    this.push({ el, key: (a) => (armed && (a === 'confirm' || a === 'back') ? go() : undefined) });
  }

  evolve(sw: SwordDef, a: Assets) {
    const el = h('div', 'modal evolve');
    const card = h('div', 'card');
    card.innerHTML = `
      <div class="kick">검이 깨어났다</div>
      <div class="art"><img src="${a.iconURL(sw.frame, 4)}"></div>
      <div class="nm">${esc(sw.name)}</div>
      <div class="lore">${esc(sw.lore)}</div>
      <div class="sts"><span>피해 ${sw.dmg}</span><span>공격 ${sw.rate}회/초</span><span>사거리 ${sw.range}</span>${sw.wave ? '<span>검기</span>' : ''}${sw.burn ? '<span>화상</span>' : ''}${sw.heal ? '<span>생명 흡수</span>' : ''}</div>
      <div class="foot"><kbd>E</kbd> 계속</div>`;
    el.appendChild(card);
    let armed = false;
    setTimeout(() => (armed = true), 900);
    const go = () => armed && this.pop();
    el.addEventListener('click', go);
    this.push({ el, key: (k) => (k === 'confirm' || k === 'back' ? go() : undefined) });
  }

  confirm(q: string, yes: string, no: string, onYes: () => void) {
    const el = h('div', 'modal confirm');
    const card = h('div', 'card');
    const qq = h('div', 'q');
    qq.textContent = q;
    const list = h('div', 'menu');
    const rows = [no, yes].map((t) => {
      const r = h('div', 'mi');
      r.textContent = t;
      list.appendChild(r);
      return r;
    });
    card.append(qq, list);
    el.appendChild(card);
    const nav = this.listNav(rows, 0);
    const pick = () => {
      const ok = nav.i === 1;
      this.pop();
      audio.play(ok ? 'confirm' : 'back');
      if (ok) onYes();
    };
    rows.forEach((r) => r.addEventListener('click', pick));
    this.push({
      el,
      key: (a) => {
        if (a === 'left' || a === 'up') nav.move(-1);
        else if (a === 'right' || a === 'down') nav.move(1);
        else if (a === 'confirm') pick();
        else if (a === 'back') this.pop();
      },
    });
  }

  closeAll() {
    while (this.modals.length) this.pop();
    if (this.lines.length) {
      this.lines = [];
      this.dlg.classList.remove('on');
      this.root.classList.remove('talking');
      this.onDlgDone = null;
    }
    this.prompt(null);
  }
}
