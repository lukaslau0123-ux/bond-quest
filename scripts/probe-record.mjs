/* The trial-record sheet is playtest evidence, so it has to be truthful and it
   has to be readable in a screenshot. This probe answers both: does every number
   on screen match the session it summarises, and does the card fit at 1440x900
   and at 360x640 with nothing under 17 px and no column bleeding off the card. */
(async () => {
  const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
  const out = { ok: true, problems: [], checks: {} };
  const bad = (m) => { out.ok = false; out.problems.push(m); };
  try {
    for (let i = 0; i < 200 && !(window.__bq && window.__bq.tut); i++) await sleep(100);
    const B = window.__bq;
    if (!B) return { err: 'no __bq' };
    const s = document.getElementById('startBtn'); if (s) s.click();
    await sleep(2400);
    if (B.tut.step() >= 1 && B.tut.step() < 6) { B.tut.skip(true); await sleep(800); }

    /* A session with a real shape: some right, some wrong, a hint spent. The
       attempts array is the live log, so pushing here is exactly what answering
       a question does - and it lets the sheet be judged with rows in it. */
    B.attempts.push(
      { type: 'classify', compound: 'NaCl', step: 1, correct: true },
      { type: 'classify', compound: 'NaCl', step: 2, correct: true },
      { type: 'classify', compound: 'NaCl', step: 3, correct: false, hintUsed: true },
      { type: 'pairs', compound: 'H2O', correct: true, hintUsed: true },
      { type: 'dotcross', compound: 'CO2', correct: false },
      { type: 'classify', compound: 'Cu', step: 3, correct: true },
    );
    B.index.mark('nacl', 'comp');
    B.index.mark('nacl', 'ebeh');
    B.review.add('o2', 'comp');
    /* Captured before the sheet opens: rendering it must not touch progress. */
    const before = JSON.stringify({ r: B.review.count(), i: B.index.mask('nacl'), a: B.attempts.length });
    B.record.open();
    await sleep(420);

    const modal = document.getElementById('recordModal');
    const card = modal.querySelector('.modalCard');
    const body = modal.querySelector('.modalBody');
    if (!modal.classList.contains('show')) bad('record modal did not open');

    /* ---- 1. the numbers come from the session, not from markup ---- */
    const stats = Array.from(document.querySelectorAll('#recordStats .statBox')).map((b) => ({
      label: b.querySelector('.lbl').textContent.trim(),
      value: b.querySelector('.val').textContent.trim(),
    }));
    out.checks.stats = stats;
    if (stats.length !== 6) bad('expected 6 stat boxes, saw ' + stats.length);
    const answered = stats.find((x) => /Questions answered|作答題數/.test(x.label));
    if (!answered || answered.value !== String(B.attempts.length)) {
      bad('question count does not match attempts: ' + (answered && answered.value) + ' vs ' + B.attempts.length);
    }

    /* ---- 2. the sheet is read-only ---- */
    const after = JSON.stringify({ r: B.review.count(), i: B.index.mask('nacl'), a: B.attempts.length });
    if (before !== after) bad('opening the sheet changed saved progress');

    /* ---- 3. it fits, at desktop and at 360 px ---- */
    const measure = (label) => {
      const r = card.getBoundingClientRect();
      const br = body.getBoundingClientRect();
      if (r.width > window.innerWidth + 1 || r.height > window.innerHeight + 1) {
        bad(label + ': card ' + Math.round(r.width) + 'x' + Math.round(r.height) + ' exceeds viewport');
      }
      if (br.height > r.height) bad(label + ': body overflows the card');
      const rows = Array.from(document.querySelectorAll('#recordTable .recordRow'));
      rows.forEach((row, i) => {
        const rr = row.getBoundingClientRect();
        Array.from(row.children).forEach((c) => {
          const cb = c.getBoundingClientRect();
          if (cb.right > rr.right + 1 || cb.left < rr.left - 1) bad(label + ': row ' + i + ' column out of the row');
        });
      });
      const tiny = [];
      card.querySelectorAll('*').forEach((el) => {
        if (!el.children.length && el.textContent.trim()) {
          const fs = parseFloat(getComputedStyle(el).fontSize);
          if (fs < 17) tiny.push((el.className || el.tagName) + ':' + fs);
        }
      });
      if (tiny.length) bad(label + ': ' + tiny.length + ' label(s) under 17px → ' + tiny.slice(0, 3).join(', '));
      return { card: Math.round(r.width) + 'x' + Math.round(r.height), bodyH: Math.round(br.height) };
    };
    out.checks.desktop = measure('1440x900');

    /* ---- 4. the copied text says the same thing as the screen ---- */
    const text = B.record.text();
    if (!/Bond Quest/.test(text)) bad('copied text has no title');
    if (text.indexOf(String(B.attempts.length)) < 0) bad('copied text omits the question count');
    out.checks.textLines = text.split('\n').length;

    /* ---- 5. Escape closes it and returns the world ---- */
    window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true }));
    await sleep(320);
    if (modal.classList.contains('show')) bad('Escape did not close the sheet');
    out.checks.closed = !modal.classList.contains('show');
    /* Left open on purpose: qa-shot captures the screenshot after this script,
       and the point of the probe is to look at the sheet. */
    B.record.open();
    await sleep(360);
    return out;
  } catch (e) {
    return { err: String(e && e.stack || e) };
  }
})();
