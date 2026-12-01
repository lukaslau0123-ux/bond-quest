/* Item 3 probe: the lesson has to end where it promised it would.
   The quest card counted "Lesson X of 3" from the first minute, but reaching
   3 of 3 did nothing at all - the only summary waits for all nine main stops.
   This probe drives the wrap-up panel directly (finishing three compounds by
   hand is not something a probe can do reliably), then checks that it says the
   three things the rubric asks for - what was learned, the weakest spot, and
   the named next stop - and that it appears once, not on every reload. */
const out = { ok: false, problems: [], checks: {} };
const sleep = ms => new Promise(r => setTimeout(r, ms));

(async () => {
  for (let i = 0; i < 400 && !(window.__bq && window.__bq.tut); i++) await sleep(100);
  const B = window.__bq;
  if (!B) { out.problems.push('game never booted'); return out; }

  const startBtn = document.getElementById('startBtn');
  if (startBtn) startBtn.click();
  await sleep(2600);
  if (B.tut && B.tut.skip) B.tut.skip(true);
  await sleep(700);

  if (!B.lesson) { out.problems.push('window.__bq.lesson is missing'); return out; }

  const P = out.checks;
  P.total = B.lesson.total;
  if (P.total !== 3) out.problems.push('lesson total is ' + P.total + ', expected 3');

  /* A fresh session has done nothing, so the wrap must not be due yet. */
  P.dueAtStart = B.lesson.due();
  if (P.dueAtStart) out.problems.push('the wrap is due before any compound is finished');

  B.lesson.open();
  await sleep(500);

  const modal = document.getElementById('lessonWrapModal');
  P.opened = !!(modal && modal.classList.contains('show'));
  if (!P.opened) { out.problems.push('the wrap-up panel did not open'); return out; }

  const txt = id => (document.getElementById(id) || {}).textContent || '';
  P.kicker = txt('lwKicker').trim();
  P.title = txt('lwTitle').trim();
  P.clock = txt('lwClock').trim();
  P.learned = txt('lwLearned').trim().slice(0, 160);
  P.weak = txt('lwWeak').trim().slice(0, 160);
  P.next = txt('lwNext').trim().slice(0, 200);

  if (!/3\s*(of|\/)\s*3/.test(P.kicker)) out.problems.push('kicker does not say 3 of 3: ' + P.kicker);
  if (!/60/.test(P.clock)) out.problems.push('clock does not start at 60 s: ' + P.clock);

  /* What you learned must be a claim, not the word "learned". */
  if (!document.querySelector('#lwLearned .lwOk')) out.problems.push('#lwLearned has no .lwOk line');
  if (!document.querySelector('#lwLearned .lwHead')) out.problems.push('#lwLearned has no heading');

  /* The weakest spot must name something, one way or the other. */
  const weakEl = document.getElementById('lwWeak');
  if (!weakEl || !weakEl.textContent.trim()) out.problems.push('#lwWeak is empty');
  if (!weakEl.querySelector('.lwWeak') && !weakEl.querySelector('.lwOk')) {
    out.problems.push('#lwWeak neither names a weak spot nor says the list is empty');
  }

  /* Where to go next must name a stop. */
  const nextEl = document.getElementById('lwNext');
  if (!nextEl || !nextEl.textContent.trim()) out.problems.push('#lwNext is empty');
  P.nextHasMarker = /Take me there|帶我去|Everything is done|全部完成/.test(nextEl.textContent);
  if (!P.nextHasMarker) out.problems.push('#lwNext does not tell the player how to get there');

  /* The 60 s clock has to actually count down, otherwise it is decoration. */
  const before = txt('lwClock');
  await sleep(2300);
  const after = txt('lwClock');
  P.clockTicked = before !== after;
  if (!P.clockTicked) out.problems.push('the 60 s clock did not count down (' + before + ')');

  /* Layout: nothing clipped, nothing tiny, nothing wider than the panel. */
  const card = modal.querySelector('.modalCard');
  P.card = card ? { w: Math.round(card.getBoundingClientRect().width), h: Math.round(card.getBoundingClientRect().height) } : null;
  P.vw = window.innerWidth; P.vh = window.innerHeight;
  if (card) {
    const r = card.getBoundingClientRect();
    if (r.width > window.innerWidth + 1) out.problems.push('the wrap card is wider than the screen');
    if (r.top < -1 || r.bottom > window.innerHeight + 1) out.problems.push('the wrap card runs off the screen');
  }
  const small = [];
  card.querySelectorAll('*').forEach(el => {
    const cs = getComputedStyle(el);
    if (!el.textContent.trim()) return;
    const fs = parseFloat(cs.fontSize);
    if (fs && fs < 17) small.push((el.id || el.className || el.tagName) + ':' + fs);
  });
  P.smallFonts = small.slice(0, 6);
  if (small.length) out.problems.push('text below 17px: ' + small.slice(0, 6).join(', '));

  const body = modal.querySelector('.modalBody');
  P.bodyH = body ? Math.round(body.getBoundingClientRect().height) : 0;
  if (body && body.scrollWidth > body.clientWidth + 2) out.problems.push('the wrap body scrolls sideways');

  /* Escape closes it, and it stays closed: the wrap is a once-per-session
     event, not a modal that reopens on every state refresh. */
  document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
  await sleep(400);
  P.closedByEscape = !modal.classList.contains('show');
  if (!P.closedByEscape) out.problems.push('Escape did not close the wrap');

  B.lesson.open();
  await sleep(350);
  P.reopenedAfterClose = modal.classList.contains('show');
  if (P.reopenedAfterClose) out.problems.push('the wrap reopened after being closed - it would fire on every refresh');
  P.dueAfterClose = B.lesson.due();
  if (P.dueAfterClose) out.problems.push('due() still true after the wrap was closed');

  out.ok = out.problems.length === 0;
  return out;
})();
