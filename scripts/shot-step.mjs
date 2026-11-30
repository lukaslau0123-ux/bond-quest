// Park the tutorial on a given step and leave it there, so a screenshot shows
// that step's banner instead of the start screen.
//
// The step comes from the URL hash (#s3) because qa-shot.mjs ignores --pre when
// --jsfile is supplied - the file wins, and a hard-coded step would make every
// screenshot show step 1.
(async () => {
  const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
  const m = /#s([1-5])/.exec(location.hash || '');
  const step = m ? Number(m[1]) : 1;
  const zh = /#.*zh/.test(location.hash || '');
  for (let i = 0; i < 150 && !(window.__bq && window.__bq.tut); i++) await sleep(100);
  if (!(window.__bq && window.__bq.tut)) return { error: 'game did not boot' };
  await sleep(400);
  const btn = document.getElementById('startBtn');
  if (btn) btn.click();
  await sleep(2200);
  if (zh) { window.__bq.toggleLanguage(); await sleep(400); }
  window.__bq.tut.show(step);
  await sleep(600);
  const tag = document.querySelector('#bigHint .bhChemTag');
  return { step, zh, tag: tag ? tag.textContent : null, bodyClass: document.body.className };
})()
