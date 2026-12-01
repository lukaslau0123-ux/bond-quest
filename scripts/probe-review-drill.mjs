(async () => {
  try {
  const sleep = ms => new Promise(r => setTimeout(r, ms));
  let B = null;
  for (let i = 0; i < 200 && !(window.__bq && window.__bq.tut); i++) await sleep(100);
  B = window.__bq;
  if (!B) return { err: 'no __bq' };

  const startBtn = document.getElementById('startBtn');
  if (startBtn) { startBtn.click(); await sleep(2400); }
  B.tut.skip(true);
  await sleep(300);

  B.review.reset();
  B.review.add('nacl', 'bond');
  B.review.add('co2', 'pairs');
  await sleep(160);
  B.review.open();
  await sleep(300);
  document.getElementById('reviewStartBtn').click();
  await sleep(320);

  const body = document.querySelector('#reviewModal .modalBody');
  const ask = document.querySelector('.reviewAsk');
  const opts = Array.from(document.querySelectorAll('#reviewOpts .opt')).map(b => b.textContent.replace(/\s+/g, ' ').trim());

  /* Answer it wrong on purpose so the feedback card is what gets measured:
     that is the denser of the two states on a phone. `#right` answers correctly
     instead, which adds the "kept, 1 of 2" note — the tallest of the three
     states, and the one a phone is most likely to hide the Next button behind. */
  const wantRight = location.hash === '#right';
  if (wantRight) {
    const label = (document.querySelector('.reviewKind') || {}).textContent || '';
    const it = B.review.items().find(x => label.indexOf(x.c.f) === 0);
    const exp = it ? ({ comp: it.c.comp, ebeh: it.c.ebeh, bond: it.c.bond, structure: 2, pairs: null })[it.kind] : null;
    const btn = Array.from(document.querySelectorAll('#reviewOpts .opt')).find(b => Number(b.dataset.v) === exp);
    if (btn) { btn.click(); await sleep(320); }
  } else {
    const first = document.querySelector('#reviewOpts .opt');
    if (first) { first.click(); await sleep(300); }
  }

  /* The button that finishes the question has to be reachable, not merely
     present: a card that scrolls but cannot be scrolled to the action is the
     same failure as a hidden button. */
  /* The action may live inside the scrolling body or in the fixed footer,
     depending on how the panel is built. Measure it against the viewport in
     both cases: "on screen at rest" is the property that matters, not which
     element happens to contain the button. */
  const nextBtn = document.getElementById('reviewNextBtn');
  let nextReach = null;
  if (nextBtn && body) {
    const scrolled = body.scrollTop;
    const nb0 = nextBtn.getBoundingClientRect();
    const visibleAtRest = nb0.height > 0 && nb0.top >= 0 &&
      nb0.bottom <= window.innerHeight + 2 && nb0.width > 0;
    body.scrollTop = body.scrollHeight;
    await sleep(60);
    const nb = nextBtn.getBoundingClientRect();
    nextReach = {
      visibleAtRest: visibleAtRest,
      reachableAfterScroll: nb.height > 0 && nb.top >= 0 && nb.bottom <= window.innerHeight + 2,
      scrolledTo: body.scrollTop,
      scrollable: body.scrollHeight > body.clientHeight + 2,
      restored: scrolled,
      frame: 'viewport'
    };
    body.scrollTop = scrolled;
  }

  const sizes = [];
  const w = document.createTreeWalker(document.getElementById('reviewModal'), NodeFilter.SHOW_TEXT);
  let min = 99;
  while (w.nextNode()) {
    const n = w.currentNode;
    if (!n.nodeValue || !n.nodeValue.trim()) continue;
    const el = n.parentElement;
    if (!el || !el.getBoundingClientRect().height) continue;
    const fs = parseFloat(getComputedStyle(el).fontSize);
    if (fs) { min = Math.min(min, fs); if (fs < 17) sizes.push({ t: n.nodeValue.trim().slice(0, 20), fs: fs }); }
  }

  const card = document.querySelector('#reviewModal .modalCard');
  return {
    ask: ask ? ask.textContent.replace(/\s+/g, ' ').trim() : null,
    opts: opts,
    feedback: !!document.querySelector('#reviewBody .answerFeedback'),
    next: !!(document.getElementById('reviewNextBtn')),
    nextReach: nextReach,
    pips: document.querySelectorAll('.reviewPip').length,
    progressText: (document.querySelector('#reviewProgress .reviewCountTag') || {}).textContent,
    card: card ? { w: Math.round(card.getBoundingClientRect().width), h: Math.round(card.getBoundingClientRect().height) } : null,
    body: body ? { sh: body.scrollHeight, ch: body.clientHeight } : null,
    minFont: min,
    tiny: sizes.slice(0, 6),
    overflowX: document.documentElement.scrollWidth > document.documentElement.clientWidth
  };
  } catch (e) {
    return { err: String(e && e.stack || e) };
  }
})()
