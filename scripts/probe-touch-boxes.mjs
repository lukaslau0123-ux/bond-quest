(async () => {
  const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
  for (let i = 0; i < 150 && !(window.__bq && window.__bq.tut); i++) await sleep(100);
  if (!(window.__bq && window.__bq.tut)) return { error: 'no boot' };
  await sleep(400);
  const btn = document.getElementById('startBtn'); if (btn) btn.click();
  await sleep(2400);
  const box = (id) => { const e = document.getElementById(id); if (!e) return null;
    const cs = getComputedStyle(e); if (cs.display === 'none' || Number(cs.opacity) < 0.05) return null;
    const r = e.getBoundingClientRect(); if (r.width < 2 || r.height < 2) return null;
    return { t: Math.round(r.top), b: Math.round(r.bottom), l: Math.round(r.left), r: Math.round(r.right) }; };
  window.__bq.tut.show(3);
  await sleep(400);
  return { vw: innerWidth, vh: innerHeight,
    touch: document.body.classList.contains('is-touch'),
    bh: box('bigHint'), questPanel: box('questPanel'), touchRight: box('touchRight'),
    stickBase: box('stickBase'), minimap: box('minimap'), topbar: box('topbar'),
    hp: box('hpMeter'), skill: box('skillMeter'), ult: box('ultMeter'), prompt: box('prompt') };
})()
