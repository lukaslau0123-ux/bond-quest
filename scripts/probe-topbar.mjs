(async () => {
  const sleep = (ms) => new Promise(r => setTimeout(r, ms));
  for (let i=0;i<200 && !(window.__bq && window.__bq.chem);i++) await sleep(100);
  const B = window.__bq; const $ = (id)=>document.getElementById(id);
  $('startBtn').click(); await sleep(2600);
  try { B.tut.skip(true); } catch(e){}
  await sleep(800);
  B.openDialog(B.NODES.find(n=>n.id==='n1')); await sleep(1200);
  const top = [];
  document.querySelectorAll('#topbar button, #topbar [role=button], #topbar a, .hudBtn').forEach(e=>{
    const r=e.getBoundingClientRect(); if(r.width<2) return;
    const cs=getComputedStyle(e);
    top.push({id:e.id||null, cls:e.className, lbl:(e.getAttribute('aria-label')||e.title||''), t:(e.innerText||'').trim().slice(0,30), vis:cs.display!=='none', w:Math.round(r.width)});
  });
  const langSel = Array.from(document.querySelectorAll('[data-lang], #langToggle, .langBtn, #btnLang')).map(e=>({id:e.id,vis:getComputedStyle(e).display!=='none',t:(e.innerText||'').trim()}));
  return { top, langSel, lang: document.documentElement.lang,
    hasToggleLanguage: typeof B.toggleLanguage };
})();