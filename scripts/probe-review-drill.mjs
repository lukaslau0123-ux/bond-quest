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
     that is the denser of the two states on a phone. */
  const first = document.querySelector('#reviewOpts .opt');
  if (first) { first.click(); await sleep(300); }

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
