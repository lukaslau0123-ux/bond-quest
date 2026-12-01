/* Leave the landscape frame in a state worth looking at: tutorial step 3 on the
   banner, then the arrival card on top of it. The measuring probe closes
   everything before it screenshots, which is correct for measurement and useless
   for a visual check. */
(async () => {
  const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
  try {
    for (let i = 0; i < 200 && !(window.__bq && window.__bq.tut); i++) await sleep(100);
    const B = window.__bq;
    const s = document.getElementById('startBtn'); if (s) s.click();
    await sleep(2400);
    B.tut.show(3);
    await sleep(1200);
    const bh = document.getElementById('bigHint').getBoundingClientRect();
    return { step: B.tut.step(), banner: { t: Math.round(bh.top), b: Math.round(bh.bottom), l: Math.round(bh.left), r: Math.round(bh.right), h: Math.round(bh.height) } };
  } catch (e) { return { err: String((e && e.stack) || e) }; }
})()
