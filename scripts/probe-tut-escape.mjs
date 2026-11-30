// Regression probe for the tutorial escape hatches, run against the built file.
// Fresh profile = empty localStorage, so this is exactly what a first-time
// player sees. Checks (a) the Skip button is a real, clickable target and
// (b) Escape ends training for a keyboard-only player.
(async () => {
  const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
  for (let i = 0; i < 150 && !(window.__bq && window.__bq.tut); i++) await sleep(100);
  await sleep(400);
  document.getElementById('startBtn').click();
  await sleep(2200);
  const step0 = window.__bq.tut.step();

  const skipBtn = document.getElementById('bhSkip');
  const box = skipBtn ? skipBtn.getBoundingClientRect() : null;
  const pe = skipBtn ? getComputedStyle(skipBtn).pointerEvents : null;

  // Escape first: the keyboard path must work without touching the button.
  window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', code: 'Escape', bubbles: true }));
  await sleep(300);
  const afterEsc = {
    step: window.__bq.tut.step(),
    seen: window.__bq.tut.seen(),
    flag: localStorage.getItem('bq_tut_v3'),
    bannerClass: document.getElementById('bigHint').className,
    tutActive: document.body.classList.contains('tut-active'),
  };

  // A fresh Start must not replay it (this was the original deadlock trap).
  document.getElementById('startBtn').click();
  await sleep(2200);
  const afterRestart = {
    step: window.__bq.tut.step(),
    tutActive: document.body.classList.contains('tut-active'),
  };

  return {
    step0,
    skipButton: box ? { w: Math.round(box.width), h: Math.round(box.height), pointerEvents: pe } : null,
    afterEsc,
    afterRestart,
  };
})()
