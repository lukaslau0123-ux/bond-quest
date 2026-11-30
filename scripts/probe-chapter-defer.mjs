// Chapter-card deferral probe.
//
// During training the banner owns the screen. This probe checks that the
// chapter card yields to it (not shown, remembered instead) and that it is
// played once coaching ends, so no lore is silently dropped.
(async () => {
  const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
  for (let i = 0; i < 150 && !(window.__bq && window.__bq.tut); i++) await sleep(100);
  await sleep(400);
  const cc = document.getElementById('chapterCard');
  const vis = () => {
    if (!cc) return null;
    const cs = getComputedStyle(cc);
    return cs.visibility !== 'hidden' && Number(cs.opacity) > 0.05
      ? { shown: true, t: Math.round(cc.getBoundingClientRect().top) }
      : { shown: false };
  };
  const btn = document.getElementById('startBtn');
  if (btn) btn.click();
  await sleep(2200);
  const duringTraining = { step: window.__bq.tut.step(), card: vis(), tutActive: document.body.classList.contains('tut-active') };
  window.__bq.tut.skip(true);
  await sleep(120);
  const rightAfterSkip = { tutActive: document.body.classList.contains('tut-active'), card: vis() };
  let afterDelay = null;
  for (let i = 0; i < 40; i++) {
    await sleep(100);
    const v = vis();
    if (v && v.shown) { afterDelay = v; break; }
  }
  return { duringTraining, rightAfterSkip, afterDelay, deferred: !!(afterDelay && afterDelay.shown) };
})()
