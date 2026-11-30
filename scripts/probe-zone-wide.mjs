/* The yielding is a concession, so it must stop when the card does - and on a
   screen wide enough to show card and HUD together it must not happen at all.
   Reads are taken after the 340 ms panel transition and again after the card's
   own six-second retirement, because a read taken mid-transition describes the
   animation rather than the layout. */
(async () => {
  const sleep = ms => new Promise(r => setTimeout(r, ms));
  const $ = id => document.getElementById(id);
  const state = tag => {
    const qp = $('questPanel');
    const cs = getComputedStyle(qp);
    return {
      t: Date.now(), tag,
      card: $('zoneCard').classList.contains('show'),
      yieldCls: document.body.classList.contains('zone-yield'),
      panelLeft: Math.round(qp.getBoundingClientRect().left),
      panelOpacity: Number(cs.opacity).toFixed(2),
      panelBack: qp.getBoundingClientRect().left > 0 && Number(cs.opacity) > 0.5
    };
  };
  function waitFor(sel, ms) {
    return new Promise(res => {
      const t0 = Date.now();
      (function tick() {
        if (document.querySelector(sel)) return res(true);
        if (Date.now() - t0 > ms) return res(false);
        setTimeout(tick, 60);
      })();
    });
  }
  try {
    await waitFor('#startBtn', 20000);
    $('startBtn').click();
    await sleep(2400);
    const B = window.__bq;
    if (!B) return { err: 'no __bq' };
    if (B.tut.step() >= 1 && B.tut.step() < 6) B.tut.skip(true);
    await sleep(600);

    B.zone.reset();
    B.zone.card('A', true);
    await sleep(3000);                       // past the 380 ms slide and the 340 ms panel ease
    const during = state('during');

    /* Wait out the card's own six-second retirement rather than pulling the
       class off by hand: the timer is part of the behaviour under test. */
    let waited = 0;
    while ($('zoneCard').classList.contains('show') && waited < 12000) { await sleep(150); waited += 150; }
    await sleep(1200);                       // let the panel finish sliding back
    const after = state('after');

    const wide = innerWidth >= 900 && innerHeight >= 760;
    return {
      vw: innerWidth, vh: innerHeight, wide,
      during, after, retiredAfterMs: waited,
      /* A wide screen keeps its panel throughout; every screen has it back once
         the card retires, and the class is always gone with the card. */
      ok: (wide ? !during.yieldCls && during.panelBack : true) &&
          !after.yieldCls && !after.card && after.panelBack
    };
  } catch (e) { return { err: String((e && e.stack) || e) }; }
})()
