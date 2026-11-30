// Per-part height of the training banner at the current viewport, plus the
// headroom left between the banner and whatever sits above / below it.
// Used to budget how much a new chemistry line may add before it collides.
(async () => {
  const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
  for (let i = 0; i < 150 && !(window.__bq && window.__bq.tut); i++) await sleep(100);
  if (!(window.__bq && window.__bq.tut)) return { error: 'game did not boot' };
  await sleep(400);
  const g = (el) => { const b = el.getBoundingClientRect(); return [Math.round(b.top), Math.round(b.bottom), Math.round(b.height)]; };
  const bh = document.getElementById('bigHint');
  const out = { vw: innerWidth, vh: innerHeight, steps: [] };
  const ABOVE = ['#topbar', '#minimap'];
  const BELOW = ['#touchRight', '#stickBase', '#hpMeter', '#skillMeter', '#ultMeter', '#controlsHint'];
  for (let step = 1; step <= 5; step++) {
    window.__bq.tut.show(step);
    await sleep(80);
    const parts = {};
    ['#bigHint .bhStep', '#bigHint .bhKeys', '#bigHint .bhText', '#bigHint .bhSub', '#bigHint .bhBar', '#bigHint .bhSkip']
      .forEach((s) => { const el = bh.querySelector(s.replace('#bigHint ', '')); if (el) parts[s.split(' ')[1]] = g(el); });
    const B = g(bh);
    const near = (sels) => sels.map((s) => { const el = document.querySelector(s); return el ? { s, shown: el.getBoundingClientRect().height > 2, r: g(el) } : null; }).filter((x) => x && x.shown);
    const above = near(ABOVE).filter((x) => x.r[1] <= B[0] + 1);
    const below = near(BELOW).filter((x) => x.r[0] >= B[1] - 1);
    out.steps.push({
      step,
      banner: B,
      parts,
      gapAbove: above.length ? B[0] - Math.max(...above.map((x) => x.r[1])) : null,
      gapBelow: below.length ? Math.min(...below.map((x) => x.r[0])) - B[1] : null,
      above: above.map((x) => x.s + ':' + x.r[1]),
      below: below.map((x) => x.s + ':' + x.r[0]),
    });
  }
  return out;
})()
