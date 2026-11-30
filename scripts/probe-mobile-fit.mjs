// Mobile tutorial-banner fit probe.
//
// Growing the type pushed the 390 px layout past its budget: the chapter card,
// the training banner and the touch cluster all want the bottom half of the
// screen. This probe walks every tutorial step and reports, per step, the
// banner's box plus every other fixed HUD element it collides with, so the CSS
// offsets can be chosen from measurements instead of guesses.
(async () => {
  const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
  for (let i = 0; i < 150 && !(window.__bq && window.__bq.tut); i++) await sleep(100);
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

  const WATCH = ['chapterCard', 'touchRight', 'stickBase', 'minimap', 'topbar',
    'hpMeter', 'skillMeter', 'ultMeter', 'prompt', 'lockHint', 'questPanel',
    'controlsHint', 'zoneLabel'];
  const out = [];

  for (let step = 1; step <= 5; step++) {
    window.__bq.tut.show(step);
    await sleep(340);
    let bh = box('bigHint');
    /* Re-showing step 1 restarts its fade-in transition, so the first sample
       can still read the pre-transition opacity and look "hidden". Give it a
       second beat rather than reporting a missing banner. */
    if (!bh) { await sleep(420); bh = box('bigHint'); }
    const clashes = [];
    for (const id of WATCH) {
      const other = box(id);
      const n = hit(bh, other);
      if (n) clashes.push({ with: id, overlapPx: n });
    }
    out.push({
      step,
      banner: bh,
      bannerH: bh ? bh.b - bh.t : null,
      clashes,
    });
  }

  return { vw: innerWidth, vh: innerHeight, steps: out, bodyClass: document.body.className };
})()
