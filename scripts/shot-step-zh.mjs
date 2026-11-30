// Same as shot-step.mjs but switches to Chinese first, so the screenshots show
// the language most of the class will actually read.
(async () => {
  const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
  for (let i = 0; i < 150 && !(window.__bq && window.__bq.tut); i++) await sleep(100);
  await sleep(400);
  const btn = document.getElementById('startBtn');
  if (btn) btn.click();
  await sleep(2200);
  window.__bq.toggleLanguage();
  await sleep(400);
  const step = window.__SHOT_STEP || 1;
  window.__bq.tut.show(step);
  await sleep(600);
  return { step, tag: document.querySelector('#bigHint .bhChemTag').textContent };
})()
