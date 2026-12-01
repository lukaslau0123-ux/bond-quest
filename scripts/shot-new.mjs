(async () => {
  const sleep = ms => new Promise(r => setTimeout(r, ms));
  for (let i = 0; i < 200 && !(window.__bq && window.__bq.tut); i++) await sleep(100);
  const B = window.__bq;
  document.getElementById('startBtn').click();
  await sleep(2400);
  if (B.tut.step() >= 1 && B.tut.step() < 6) { B.tut.skip(true); await sleep(900); }
  /* Toggle until the body actually carries lang-zh — the flag lives inside the
     game closure, so the class is the only honest read. */
  for (let i = 0; i < 4 && !document.body.classList.contains('lang-zh'); i++) {
    B.toggleLanguage();
    await sleep(260);
  }
  const which = (location.hash || '#wp').slice(1);
  if (which === 'wp') { B.wp.open(); }
  if (which === 'sum') {
    B.review.reset();
    B.review.add('nacl', 'comp');
    B.review.add('nacl', 'bond');
    B.finishIntroTrial && B.finishIntroTrial();
    B.showSummary();
  }
  if (which === 'rev') {
    B.review.reset();
    B.review.add('nacl', 'comp');
    B.review.add('nacl', 'bond');
    B.review.add('co2', 'pairs');
    B.review.add('h2o', 'structure');
    B.review.open();
  }
  await sleep(600);
  return { which, lang: document.documentElement.lang };
})()
