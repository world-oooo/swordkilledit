const fs=require('fs');
for (const f of process.argv.slice(2)) {
  const d=JSON.parse(fs.readFileSync(f)); console.log('==',f, 'errs',d.errs.length);
  const g={};
  for (const r of d.out){const k=r.region+':'+r.kind;(g[k]??=[]).push(r);}
  for (const [k,rs] of Object.entries(g)){
    const wins=rs.filter(r=>r.win).length, to=rs.filter(r=>r.timeout).length;
    const t=rs.filter(r=>r.win).map(r=>r.t); const tl=rs.filter(r=>!r.win&&!r.timeout).map(r=>r.t);
    const dmg=rs.map(r=>r.log.reduce((a,l)=>a+l.lost,0));
    const src={}; for(const r of rs)for(const l of r.log){const s=l.src.replace(':contact','');src[s]=(src[s]||0)+l.lost;}
    const bhp=rs.filter(r=>!r.win).map(r=>r.bossHp);
    console.log(k.padEnd(10),`win ${wins}/${rs.length}${to?' TO'+to:''}`,'winT',t.join(','),'| deathT',tl.join(','),'bossHpLeft',bhp.join(','),'| dmg',dmg.join(','),'|',Object.entries(src).sort((a,b)=>b[1]-a[1]).slice(0,5).map(([a,b])=>a+'='+b).join(' '));
  }
}
