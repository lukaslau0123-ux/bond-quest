// The short-screen layout hides the top bar while coaching. This proves the bar
// comes back afterwards, in both languages, and that the Chinese chemistry line
// (the one most of the class will read) also fits without colliding.
(async () => {
  const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
  for (let i = 0; i < 150 && !(window.__bq && window.__bq.tut); i++) await sleep(100);
  if (!(window.__bq && window.__bq.tut)) return { error: 'game did not boot' };
  await sleep(400);
  const btn = document.getElementById('startBtn');
  if (btn) btn.click();
  await sleep(2400);

  const box = (id) => {
    const e = document.getElementById(id);
    if (!e) return null;
    const cs = getComputedStyle(e);
    if (cs.display === 'none' || cs.visibility === 'hidden' || Number(cs.opacity) < 0.05) return null;
    const r = e.getBoundingClientRect();
    if (r.width < 2 || r.height < 2) return null;
    return { t: Math.round(r.top), b: Math.round(r.bottom), l: Math.round(r.left), r: Math.round(r.right) };
  };
  const hit = (a, b) => {
    if (!a || !b) return 0;
    const ox = Math.min(a.r, b.r) - Math.max(a.l, b.l);
    const oy = Math.min(a.b, b.b) - Math.max(a.t, b.t);
    return ox > 2 && oy > 2 ? Math.round(Math.min(ox, oy)) : 0;
  };
  const WATCH = ['touchRight', 'stickBase', 'minimap', 'topbar', 'hpMeter', 'skillMeter',
    'ultMeter', 'prompt', 'lockHint', 'questPanel', 'controlsHint', 'chapterCard'];

  const sweep = async (label) => {
    const rows = [];
    for (let step = 1; step <= 5; step++) {
      window.__bq.tut.show(step);
      await sleep(340);
      let bh = box('bigHint');
      if (!bh) { await sleep(420); bh = box('bigHint'); }
      const clashes = [];
      for (const id of WATCH) {
        const n = hit(bh, box(id));
        if (n) clashes.push({ with: id, px: n });
      }
      // Any element that grew past its own box, or that spilled off screen.
      const off = bh ? (bh.t < 0 || bh.b > innerHeight || bh.l < 0 || bh.r > innerWidth) : null;
      rows.push({ step, banner: bh, h: bh ? bh.b - bh.t : null, clashes, offScreen: off });
    }
    return { label, rows };
  };

  const enSweep = await sweep('en');
  window.__bq.toggleLanguage();
  await sleep(250);
  const zhSweep = await sweep('zh');

  const topbarDuring = getComputedStyle(document.getElementById('topbar')).display;
  /* tutHide() alone is not enough to end the lesson: tickTutorial() runs every
     frame and paints the banner again while tutStep is still 1-5. Skip marks the
     lesson done, which is the state we actually want to measure the hand-back in. */
  window.__bq.tut.skip(true);
  await sleep(600);
  const topbarAfter = getComputedStyle(document.getElementById('topbar')).display;
  const tutClassAfter = document.body.classList.contains('tut-active');
  const bannerAfter = getComputedStyle(document.getElementById('bigHint')).display;

  const bad = (s) => s.rows.filter((r) => r.clashes.length || r.offScreen);
  return {
    vw: innerWidth, vh: innerHeight,
    topbarDuring, topbarAfter, tutClassAfter, bannerAfter,
    enBad: bad(enSweep).length,
    zhBad: bad(zhSweep).length,
    enRows: enSweep.rows.map((r) => ({ step: r.step, h: r.h, clashes: r.clashes, off: r.offScreen })),
    zhRows: zhSweep.rows.map((r) => ({ step: r.step, h: r.h, clashes: r.clashes, off: r.offScreen })),
  };
})()
