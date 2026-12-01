(async () => {
  try {
    const sleep = ms => new Promise(r => setTimeout(r, ms));
    const txt = el => (el ? (el.textContent || '').replace(/\s+/g, ' ').trim() : '');
    for (let i = 0; i < 200 && !(window.__bq && window.__bq.tut); i++) await sleep(100);
    const B = window.__bq;
    const startBtn = document.getElementById('startBtn');
    if (startBtn) startBtn.click();
    await sleep(2400);
    if (B.tut.step() >= 1 && B.tut.step() < 6) { B.tut.skip(true); await sleep(900); }

    /* Seed a list that mixes two compounds so the per-row buttons are obvious. */
    B.review.reset();
    B.review.add('nacl', 'comp');
    B.review.add('nacl', 'bond');
    B.review.add('co2', 'pairs');
    B.review.add('h2o', 'structure');
    B.review.open();
    await sleep(400);

    const rows = Array.from(document.querySelectorAll('#reviewBody .reviewRow'));
    const btns = Array.from(document.querySelectorAll('#reviewBody .reviewOneBtn'));
    const foot = document.querySelector('#reviewActions button');
    const r = el => { const b = el.getBoundingClientRect(); return { t: Math.round(b.top), b: Math.round(b.bottom), l: Math.round(b.left), r: Math.round(b.right), w: Math.round(b.width), h: Math.round(b.height) }; };
    const tiny = [];
    document.querySelectorAll('#reviewModal *').forEach(el => {
      if (!el.children.length && txt(el)) {
        const fs = parseFloat(getComputedStyle(el).fontSize);
        if (fs < 17) tiny.push(txt(el).slice(0, 20) + ' @' + fs);
      }
    });
    return {
      rows: rows.length,
      rowRects: rows.map(r),
      perRowButtons: btns.length,
      perRowRects: btns.map(r),
      perRowLabels: btns.map(txt),
      /* Each button has to sit inside its own row, not overlap the text. */
      buttonsInsideRows: btns.every((b, i) => {
        const bb = b.getBoundingClientRect(), rb = rows[i].getBoundingClientRect();
        return bb.left >= rb.left - 1 && bb.right <= rb.right + 1 && bb.top >= rb.top - 1 && bb.bottom <= rb.bottom + 1;
      }),
      rowTextNotClipped: rows.every(row => {
        const name = row.querySelector('.reviewFormula');
        const b = row.querySelector('.reviewOneBtn');
        if (!name || !b) return false;
        return name.getBoundingClientRect().right <= b.getBoundingClientRect().left + 1;
      }),
      footerButton: foot ? { label: txt(foot), rect: r(foot), inView: (() => { const b = foot.getBoundingClientRect(); return b.top >= 0 && b.bottom <= window.innerHeight + 2; })() } : null,
      tiny,
      ok: btns.length === rows.length && tiny.length === 0
    };
  } catch (e) { return { err: String(e && e.stack || e) }; }
})()
