(async () => {
  const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
  for (let i = 0; i < 150 && !(window.__bq && window.__bq.tut); i++) await sleep(100);
  await sleep(400);
  const b = document.getElementById('startBtn'); if (b) b.click();
  await sleep(2200);
  const m = (id) => { const e = document.getElementById(id); if (!e) return null;
    const r = e.getBoundingClientRect(); const cs = getComputedStyle(e);
    return { l: Math.round(r.left), r: Math.round(r.right), w: Math.round(r.width),
      sw: e.scrollWidth, cw: e.clientWidth, fs: cs.fontSize, clipped: e.scrollWidth > e.clientWidth + 2 }; };
  return { vw: innerWidth, hint: m('controlsHint'), hp: m('hpMeter'), skill: m('skillMeter') };
})()
