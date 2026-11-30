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

  /* Seed a realistic mix: one stubborn compound, one fresh, one pairs step. */
  B.review.reset();
  B.review.add('nacl', 'comp');
  B.review.add('nacl', 'bond');
  B.review.add('nacl', 'bond');
  B.review.add('nacl', 'bond');
  B.review.add('co2', 'pairs');
  B.review.add('h2o', 'structure');
  await sleep(200);

  B.review.open();
  await sleep(400);

  const card = document.querySelector('#reviewModal .modalCard');
  const body = document.querySelector('#reviewModal .modalBody');
  const rows = Array.from(document.querySelectorAll('#reviewBody .reviewRow')).map(r => ({
    text: r.textContent.replace(/\s+/g, ' ').trim(),
    h: Math.round(r.getBoundingClientRect().height)
  }));
  const out = {
    shown: document.getElementById('reviewModal').classList.contains('show'),
    rows: rows,
    countTag: (document.querySelector('.reviewCountTag') || {}).textContent,
    startText: (document.getElementById('reviewStartBtn') || {}).textContent,
    card: card ? { w: Math.round(card.getBoundingClientRect().width), h: Math.round(card.getBoundingClientRect().height) } : null,
    bodyScroll: body ? { sh: body.scrollHeight, ch: body.clientHeight } : null,
    overflowX: document.documentElement.scrollWidth > document.documentElement.clientWidth,
    tiny: []
  };

  /* Font floor check on this surface, same rule as the rest of the game. */
  const walker = document.createTreeWalker(document.getElementById('reviewModal'), NodeFilter.SHOW_TEXT);
  const sizes = [];
  while (walker.nextNode()) {
    const n = walker.currentNode;
    if (!n.nodeValue || !n.nodeValue.trim()) continue;
    const el = n.parentElement;
    if (!el || !el.getBoundingClientRect().height) continue;
    const fs = parseFloat(getComputedStyle(el).fontSize);
    if (fs && fs < 17) { sizes.push({ t: n.nodeValue.trim().slice(0, 24), fs: fs }); }
  }
  out.tiny = sizes.slice(0, 8);
  out.minFont = (function () {
    const w2 = document.createTreeWalker(document.getElementById('reviewModal'), NodeFilter.SHOW_TEXT);
    let m = 99;
    while (w2.nextNode()) {
      const n = w2.currentNode;
      if (!n.nodeValue || !n.nodeValue.trim()) continue;
      const el = n.parentElement;
      if (!el) continue;
      const fs = parseFloat(getComputedStyle(el).fontSize);
      if (fs && fs < m) m = fs;
    }
    return m;
  })();
  return out;
  } catch (e) {
    return { err: String(e && e.stack || e) };
  }
})()
