import { chromium } from 'playwright-core';
import fs from 'fs';
const [,, mode, ...rest] = process.argv;
const URL = process.env.URL || 'http://127.0.0.1:5740/';
const b = await chromium.launch({ executablePath: process.env.CHROME || undefined, args: ['--use-angle=swiftshader','--enable-unsafe-swiftshader','--ignore-gpu-blocklist'] });
const pg = await b.newPage({ viewport: { width: 960, height: 540 } });
const errs=[]; pg.on('pageerror', e=>errs.push('ERR '+e.message+'\n'+e.stack)); pg.on('console', m=>{ if(m.type()==='error') errs.push('CONSOLE '+m.text()); });
await pg.goto(URL);
await pg.waitForFunction(()=>window.__sk, null, {timeout:30000});
await pg.addScriptTag({ content: fs.readFileSync(new URL('./bot.js', import.meta.url),'utf8') });
await pg.evaluate(()=>{ localStorage.clear(); window.__sk.start(); });
await pg.waitForTimeout(500);
const out = [];
if (mode === 'enc') {
  const [prof, kinds, regions, n, loadoutJson] = rest;
  const loadout = loadoutJson ? JSON.parse(loadoutJson) : null;
  await pg.evaluate((p)=>window.BOT.setup(p), prof);
  for (const r of regions.split(',').map(Number)) for (const k of kinds.split(',')) for (let i=0;i<+n;i++) {
    const res = await pg.evaluate(([r,k,l])=>window.BOT.encounter(r,k,150,l), [r,k,loadout]);
    out.push(res);
  }
} else if (mode === 'full') {
  const [prof, n] = rest;
  await pg.evaluate((p)=>window.BOT.setup(p), prof);
  for (let i=0;i<+n;i++) { out.push(await pg.evaluate(()=>window.BOT.fullRun(1500))); }
}
fs.writeFileSync(process.env.OUT || '/tmp/out.json', JSON.stringify({out, errs}, null, 1));
console.log('errors:', errs.length, errs.slice(0,5).join('\n'));
await b.close();
