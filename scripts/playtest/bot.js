// in-page bot + fast-forward simulator. window.BOT
(() => {
  const TAU = Math.PI * 2;
  const ad = (a, b) => { let d = (b - a) % TAU; if (d > Math.PI) d -= TAU; if (d < -Math.PI) d += TAU; return d; };
  const S = { tick: 0, prof: null, seen: new WeakMap(), log: [], stuck: 0, lastPos: null, side: 1 };
  const PROF = {
    novice: { react: 0.45, teleP: 0.55, bulletP: 0.15, dashUse: 0.1, keep: 0, potionAt: 2, skill: true },
    average: { react: 0.28, teleP: 0.8, bulletP: 0.5, dashUse: 0.5, keep: 4, potionAt: 2, skill: true },
    skilled: { react: 0.15, teleP: 0.95, bulletP: 0.85, dashUse: 0.8, keep: 0, potionAt: 2, skill: true },
  };
  function inZone(t, px, py) {
    if (t.kind === 'circle' || t.kind === 'ring') { const d = Math.hypot(px - t.x, py - t.y); return d < t.r + 12 ? [ (px - t.x) / (d || 1), (py - t.y) / (d || 1) ] : null; }
    if (t.kind === 'line') {
      const dx = px - t.x, dy = py - 8 - t.y; const c = Math.cos(t.ang), s = Math.sin(t.ang);
      const along = dx * c + dy * s, across = -dx * s + dy * c;
      if (along > -10 && along < t.len + 10 && Math.abs(across) < t.w / 2 + 14) { const sg = across >= 0 ? 1 : -1; return [-s * sg, c * sg]; }
      return null;
    }
    if (t.kind === 'cone') {
      const d = Math.hypot(px - t.x, py - 8 - t.y); if (d > t.len + 14) return null;
      const a = Math.atan2(py - 8 - t.y, px - t.x);
      if (d < 20 || Math.abs(ad(t.ang, a)) < t.w / 2 + 0.25) return [Math.cos(a), Math.sin(a)];
    }
    return null;
  }
  function push(w, a) { w.input.queue.push(a); }
  function hold(w, x, y) {
    const h = w.input.held;
    if (x < -0.38) h.add('KeyA'); if (x > 0.38) h.add('KeyD'); if (y < -0.38) h.add('KeyW'); if (y > 0.38) h.add('KeyS');
  }
  function navTarget(w) {
    // returns a point to walk to when no enemies: chest, portal, or a door toward goal
    const p = w.player;
    for (const k of w.pickups) if (!k.dead && (k.kind === 'chest' || k.kind === 'goldchest') && !k.opened) return { x: k.x, y: k.y + 10, interact: true };
    for (const k of w.pickups) if (!k.dead && (k.kind === 'equip' || k.kind === 'heart' || k.kind === 'potion' || k.kind === 'mana')) return { x: k.x, y: k.y };
    for (const k of w.pickups) if (!k.dead && k.kind === 'portal') return { x: k.x, y: k.y + 8, interact: true };
    const fl = w.floor; if (!fl || w.locked) return null;
    // BFS to nearest unvisited room, else boss
    const start = w.room.id; const prev = new Map([[start, null]]); const q = [start]; let goal = null;
    while (q.length) { const id = q.shift(); const r = fl.rooms[id]; if (id !== start && !r.visited && r.kind !== 'boss') { goal = id; break; } for (const d of Object.keys(r.doors)) { const n = r.doors[d]; if (!prev.has(n)) { prev.set(n, [id, d]); q.push(n); } } }
    if (goal === null) goal = fl.boss;
    if (goal === start) return null;
    let cur = goal, dir = null; while (prev.get(cur) && prev.get(cur)[0] !== start) cur = prev.get(cur)[0]; dir = prev.get(cur)?.[1];
    if (!dir) return null;
    const W = w.W, H = w.H;
    const pt = { n: [W / 2, -40], s: [W / 2, H + 40], e: [W + 40, H / 2 + 6], w: [-40, H / 2 + 6] }[dir];
    // first line up with the gap
    if ((dir === 'n' || dir === 's') && Math.abs(p.x - W / 2) > 20) return { x: W / 2, y: dir === 'n' ? 40 : H - 30 };
    if ((dir === 'e' || dir === 'w') && Math.abs(p.y - (H / 2 + 6)) > 16) return { x: dir === 'w' ? 30 : W - 30, y: H / 2 + 6 };
    return { x: pt[0], y: pt[1] };
  }
  function think(w) {
    const P = S.prof; const inp = w.input; inp.held.clear(); S.tick++;
    if (w.ui.busy) { if (S.tick % 8 === 0) push(w, 'confirm'); return; }
    const p = w.player; if (!p.alive || w.cine) return;
    if (p.hp <= P.potionAt && w.run.potions > 0 && p.hp < w.stats.maxHp) push(w, 'potion');
    let mx = 0, my = 0, danger = false;
    // telegraphs
    for (const t of w.teles) {
      let dec = S.seen.get(t); if (dec === undefined) { dec = Math.random() < P.teleP; S.seen.set(t, dec); }
      if (!dec || t.t < P.react) continue;
      const v = inZone(t, p.x, p.y); if (v) { mx += v[0] * 2; my += v[1] * 2; danger = true;
        if (t.dur - t.t < 0.22 && p.dashCd <= 0 && Math.random() < P.dashUse) { push(w, 'dash'); } }
    }
    // bullets
    for (const b of w.bullets) {
      if (b.friendly || b.lob) continue;
      let dec = S.seen.get(b); if (dec === undefined) { dec = Math.random() < P.bulletP; S.seen.set(b, dec); }
      if (!dec) continue;
      const dx = p.x - b.x, dy = p.y - 14 - b.y; const d = Math.hypot(dx, dy); if (d > 90) continue;
      const sp = Math.hypot(b.vx, b.vy) || 1; const toward = (dx * b.vx + dy * b.vy) / (d * sp); if (toward < 0.7) continue;
      const nx = -b.vy / sp, ny = b.vx / sp; const sg = (dx * nx + dy * ny) >= 0 ? 1 : -1;
      mx += nx * sg * 1.2; my += ny * sg * 1.2; danger = true;
      if (d / sp < 0.2 && p.dashCd <= 0 && Math.random() < P.dashUse * 0.5) push(w, 'dash');
    }
    { const bb = w.boss; if (bb && bb.awake && !bb.dead && (bb.pose === 'spin') && S.prof.teleP > 0.7) { const dx = p.x - bb.x, dy = p.y - bb.y, d = Math.hypot(dx, dy) || 1; if (d < 110) { mx += dx / d * 1.5; my += dy / d * 1.5; danger = true; } } }
    // target
    let tx = null, ty = null, tr = 0, bossBusy = false;
    const b = w.boss;
    if (b && b.awake && !b.dead) { tx = b.x; ty = b.y; tr = b.r; bossBusy = !['idle', 'walk'].includes(b.pose); }
    let best = 1e9;
    for (const e of w.enemies) { if (e.state === 'dead') continue; const d = Math.hypot(e.x - p.x, e.y - p.y); if (d < best && (tx === null || d < 50)) { best = d; tx = e.x; ty = e.y; tr = e.r; } }
    if (tx !== null) {
      const dx = tx - p.x, dy = ty - p.y; const d = Math.hypot(dx, dy) || 1;
      const want = w.sword.range + tr - 14 - (b && tx === b.x ? P.keep : 0);
      let k = d > want ? 1 : -0.6;
      if (bossBusy && P.keep > 4 && b && tx === b.x) k = d > want + 40 ? 0.4 : -0.8;
      if (!danger) { mx += (dx / d) * k; my += (dy / d) * k; if (Math.abs(d - want) < 10) { mx += (-dy / d) * 0.5 * S.side; my += (dx / d) * 0.5 * S.side; } }
      else { mx += (dx / d) * k * 0.2; my += (dy / d) * k * 0.2; }
      if (P.skill && p.energy >= 100 && d < 80) push(w, 'skill');
    } else if (!danger) {
      const n = navTarget(w);
      if (n) { const dx = n.x - p.x, dy = n.y - p.y, d = Math.hypot(dx, dy) || 1; mx = dx / d; my = dy / d; if (n.interact && d < 26 && S.tick % 10 === 0) push(w, 'interact'); }
    }
    // stuck handling
    if (S.tick % 30 === 0) { const lp = S.lastPos; if (lp && Math.hypot(p.x - lp[0], p.y - lp[1]) < 6 && (mx || my)) { S.stuck = 40; S.side *= -1; } S.lastPos = [p.x, p.y]; }
    if (S.stuck > 0) { S.stuck--; const l = Math.hypot(mx, my) || 1; const ox = mx / l, oy = my / l; mx = ox * 0.3 - oy * S.side; my = oy * 0.3 + ox * S.side; }
    hold(w, mx, my);
  }
  function step(dt) {
    const sk = window.__sk; const w = sk.world;
    think(w); w.ui.tick(dt, w.input); w.update(dt); w.input.clear();
  }
  window.BOT = {
    S, PROF,
    setup(prof) {
      S.prof = PROF[prof]; S.log = [];
      const w = window.__sk.world;
      if (!w.__wrapped) {
        w.__wrapped = true;
        const orig = w.hurtPlayer.bind(w);
        w.hurtPlayer = (dmg, sx, sy) => {
          const p = w.player; const before = p.hp + p.shield;
          orig(dmg, sx, sy);
          const lost = before - (p.hp + p.shield);
          if (lost > 0) {
            const bb = w.boss;
            let src = 'mob';
            if (bb && bb.awake) src = 'boss:' + bb.last + (Math.hypot(sx - bb.x, sy - bb.y) < 2 ? ':contact' : '');
            window.BOT.S.log.push({ t: w.time, lost, src, hp: p.hp });
          }
        };
      }
    },
    // run a single encounter. kind: 'combat' | 'boss' | 'elite'
    async encounter(region, kind, maxT, loadout) {
      const sk = window.__sk; const w = sk.world;
      w.ui.closeAll(); w.mode = 'hub';
      sk.jump(region, kind);
      if (loadout) { Object.assign(w.run.equips, loadout.equips || {}); w.save.upgrades = Object.assign({}, loadout.upgrades || {}); w.computeStats(); w.player.hp = w.stats.maxHp; w.player.shield = w.stats.maxShield; w.run.potions = loadout.potions ?? w.run.potions; }
      S.log = [];
      const t0 = w.time; let bossT0 = null; const hp0 = w.stats.maxHp;
      for (let i = 0; i < maxT * 60; i++) {
        if (i % 240 === 0) await new Promise((r) => setTimeout(r, 0));
        step(1 / 60);
        if (kind === 'boss' && w.boss && w.boss.awake && bossT0 === null) bossT0 = w.time;
        if (!w.player.alive) return { kind, region, win: false, t: +(w.time - (bossT0 ?? t0)).toFixed(1), bossHp: w.boss ? +(w.boss.hp / w.boss.maxHp).toFixed(2) : null, log: S.log, potionsLeft: w.run.potions };
        if (kind !== 'boss' && w.room.cleared) return { kind, region, win: true, t: +(w.time - t0).toFixed(1), hpLeft: w.player.hp, maxHp: hp0, log: S.log, potionsLeft: w.run.potions };
        if (kind === 'boss' && w.boss && w.boss.dead) return { kind, region, win: true, t: +(w.time - bossT0).toFixed(1), hpLeft: w.player.hp, maxHp: hp0, log: S.log, potionsLeft: w.run.potions };
      }
      return { kind, region, win: false, timeout: true, t: maxT, log: S.log, hp: w.player.hp, bossHp: w.boss ? +(w.boss.hp / w.boss.maxHp).toFixed(2) : null };
    },
    // full run from hub. returns progress summary
    async fullRun(maxT) {
      const sk = window.__sk; const w = sk.world;
      S.log = []; const events = [];
      // walk to gate
      let i = 0; let lastRoom = null; let lastRegion = -1; let roomT = 0;
      for (; i < maxT * 60; i++) {
        if (i % 240 === 0) await new Promise((r) => setTimeout(r, 0));
        if (w.mode === 'hub') {
          const inp = w.input; inp.held.clear();
          if (w.ui.busy) { if (i % 8 === 0) inp.queue.push('confirm'); }
          else { const dx = w.W / 2 - w.player.x, dy = 20 - w.player.y; hold(w, dx, dy); if (Math.hypot(dx, dy) < 50 && i % 10 === 0) inp.queue.push('interact'); }
          w.ui.tick(1 / 60, inp); w.update(1 / 60); inp.clear();
          if (events.length && events[events.length - 1].ev === 'death') break;
          continue;
        }
        step(1 / 60);
        roomT += 1 / 60;
        if (w.regionIndex !== lastRegion) { lastRegion = w.regionIndex; events.push({ ev: 'region', r: lastRegion, t: +w.run.time.toFixed(1), hp: w.player.hp, stage: w.run.stage, eq: Object.values(w.run.equips).map(e => e.slot[0] + e.tier + (e.plus ? '+' + e.plus : '')).join(' ') }); }
        if (w.room !== lastRoom) { lastRoom = w.room; roomT = 0; }
        if (w.boss || w.cine || w.ui.busy) roomT = Math.min(roomT, 30);
        if (roomT > 60 && !w.cine && !w.ui.busy) { events.push({ ev: 'stuck', pk: w.pickups.filter(k=>!k.dead).map(k=>k.kind+'@'+Math.round(k.x)+','+Math.round(k.y)+(k.opened?'o':'')).join(' '), nav: JSON.stringify(navTarget(w)), props: w.props.filter(q=>q.p.r>0).map(q=>q.p.kind[0]+'@'+Math.round(q.p.x)+','+Math.round(q.p.y)+'r'+q.p.r).join(' '), r: w.regionIndex, room: w.room.kind, locked: w.locked, mobs: w.liveMobs(), x: Math.round(w.player.x), y: Math.round(w.player.y), W: w.W, H: w.H, boss: !!w.boss }); break; }
        if (!w.player.alive) { events.push({ ev: 'death', r: w.regionIndex, room: w.room.kind, t: +w.run.time.toFixed(1), last: S.log.slice(-3) }); break; }
        if (sk.scene !== 'game') { events.push({ ev: 'scene', s: sk.scene, t: +w.run.time.toFixed(1) }); break; }
      }
      return { events, dmg: S.log.length, gems: w.save.gems, time: +w.run.time.toFixed(1) };
    },
  };
})();
