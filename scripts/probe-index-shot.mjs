/* Leave the compound index open so a screenshot can judge it.

   Seeds a believable spread: one mastered ionic compound, one mastered covalent
   compound, one half-done chain, and nothing else — the same mix a player would
   have after a couple of regions. */
(async () => {
  const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
  try {
    let B = null;
    for (let i = 0; i < 200 && !(window.__bq && window.__bq.tut); i++) await sleep(100);
    B = window.__bq;
    if (!B) return { err: 'no __bq' };
    const btn = document.getElementById('startBtn');
    if (btn) btn.click();
    await sleep(2400);
    if (B.tut && B.tut.step() >= 1 && B.tut.step() < 6) { B.tut.skip(true); await sleep(900); }

    B.index.reset();
    ['comp', 'ebeh', 'bond', 'structure'].forEach((k) => B.index.mark('nacl', k));
    ['comp', 'ebeh', 'bond', 'pairs'].forEach((k) => B.index.mark('h2', k));
    ['comp', 'ebeh', 'bond', 'pairs'].forEach((k) => B.index.mark('co2', k));
    ['comp', 'ebeh'].forEach((k) => B.index.mark('h2o', k));
    ['comp'].forEach((k) => B.index.mark('fe', k));
    ['comp', 'ebeh', 'bond', 'structure'].forEach((k) => B.index.mark('cu', k));

    B.index.open();
    await sleep(400);
    const card = document.querySelector('#indexModal .modalCard');
    const r = card.getBoundingClientRect();
    const tiny = [];
    card.querySelectorAll('*').forEach((el) => {
      if (!el.children.length && el.textContent.trim()) {
        const fs = parseFloat(getComputedStyle(el).fontSize);
        if (fs < 17) tiny.push((el.className || el.tagName) + ':' + fs);
      }
    });
    return {
      vw: innerWidth, vh: innerHeight,
      rect: { t: Math.round(r.top), b: Math.round(r.bottom), h: Math.round(r.height) },
      inView: r.top >= 0 && r.bottom <= innerHeight + 1,
      overflowX: card.scrollWidth > card.clientWidth + 2,
      scrollable: card.scrollHeight > card.clientHeight + 2,
      tiny, seen: B.index.seen(), mastered: B.index.mastered()
    };
  } catch (e) { return { err: String((e && e.stack) || e) }; }
})()
