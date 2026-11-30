/* Index panel on a phone: the card must fit, the list must scroll inside the
   modal body (not push the footer off screen), and nothing may go under 17 px. */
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
    ['comp', 'ebeh'].forEach((k) => B.index.mark('h2o', k));

    B.index.open();
    await sleep(420);

    const card = document.querySelector('#indexModal .modalCard');
    const body = document.querySelector('#indexModal .modalBody');
    const foot = document.querySelector('#indexModal .modalFoot');
    const r = card.getBoundingClientRect();
    const fb = foot.getBoundingClientRect();
    const tiny = [];
    card.querySelectorAll('*').forEach((el) => {
      if (!el.children.length && el.textContent.trim()) {
        const fs = parseFloat(getComputedStyle(el).fontSize);
        if (fs < 17) tiny.push((el.className || el.tagName) + ':' + fs);
      }
    });
    /* one row must be fully readable without horizontal scrolling */
    const row = document.querySelector('#indexBody .indexRow');
    const rr = row ? row.getBoundingClientRect() : null;
    const cols = row ? Array.from(row.children).map((c) => {
      const b = c.getBoundingClientRect();
      return (c.className || c.tagName) + ':' + Math.round(b.width) + 'x' + Math.round(b.height);
    }) : [];
    return {
      vw: innerWidth, vh: innerHeight,
      card: { t: Math.round(r.top), b: Math.round(r.bottom), h: Math.round(r.height) },
      cardInView: r.top >= -1 && r.bottom <= innerHeight + 1,
      footInView: fb.top >= 0 && fb.bottom <= innerHeight + 1,
      bodyScroll: body ? body.scrollHeight : null,
      bodyClient: body ? body.clientHeight : null,
      bodyScrolls: body ? body.scrollHeight > body.clientHeight + 4 : null,
      overflowX: card.scrollWidth > card.clientWidth + 2,
      rowOverflow: row ? row.scrollWidth > row.clientWidth + 2 : null,
      row: rr ? { l: Math.round(rr.left), r: Math.round(rr.right), h: Math.round(rr.height) } : null,
      cols, tiny
    };
  } catch (e) { return { err: String((e && e.stack) || e) }; }
})()
