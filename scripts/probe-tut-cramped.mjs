(async () => {
  const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
  for (let i = 0; i < 150 && !(window.__bq && window.__bq.tut); i++) await sleep(100);
  if (!(window.__bq && window.__bq.tut)) return { error: 'no boot' };
  await sleep(400);
  const out = { vw: innerWidth, vh: innerHeight, crampedSteps: [], rows: [] };
  const mm = document.getElementById('minimap');
  for (let step = 1; step <= 5; step++) {
    window.__bq.tut.show(step);
    await sleep(180);
    const bh = document.getElementById('bigHint').getBoundingClientRect();
    const mmr = mm.getBoundingClientRect();
    const cramped = document.body.classList.contains('tut-cramped');
    if (cramped) out.crampedSteps.push(step);
    out.rows.push({ step: step, cramped: cramped,
      mm: getComputedStyle(mm).display,
      gap: Math.round(bh.top - mmr.bottom) });
  }
  document.body.classList.remove('tut-active');
  out.crampedAfterEnd = document.body.classList.contains('tut-cramped');
  return out;
})()
