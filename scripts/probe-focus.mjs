/* Focus management. A panel that is reachable by Tab but never receives focus on
   open leaves a keyboard player pressing Tab from whatever the page happened to
   focus last - usually the world canvas, so the whole tab order of the panel has
   to be walked through blind. And when the panel closes, focus should return to
   where it came from, not to <body>. */
(async () => {
  const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
  try {
    for (let i = 0; i < 200 && !(window.__bq && window.__bq.tut); i++) await sleep(100);
    const B = window.__bq;
    const s = document.getElementById('startBtn'); if (s) s.click();
    await sleep(2400);
    if (B.tut.step() >= 1 && B.tut.step() < 6) { B.tut.skip(true); await sleep(800); }

    const out = { panels: {}, problems: [] };
    const where = () => {
      const a = document.activeElement;
      if (!a || a === document.body) return 'BODY';
      return (a.id ? '#' + a.id : a.tagName) + (a.className && typeof a.className === 'string' ? '.' + a.className.split(' ')[0] : '');
    };
    const inside = (root) => {
      const a = document.activeElement;
      return !!(a && root.contains(a) && a !== root);
    };

    const cases = [
      ['index', () => B.index.open(), () => B.index.close(), 'indexModal'],
      ['review', () => B.review.open(), () => B.review.close(), 'reviewModal'],
      ['summary', () => B.showSummary(), () => { B.closeSummary ? B.closeSummary() : document.getElementById('sumCloseBtn').click(); }, 'summaryModal'],
      ['help', () => document.getElementById('helpBtn').click(), () => document.getElementById('helpCloseBtn').click(), 'helpModal'],
      ['glossary', () => document.getElementById('glossaryBtn').click(), () => document.getElementById('glossaryCloseBtn').click(), 'glossaryDrawer']
    ];

    for (const [name, open, close, id] of cases) {
      /* Park focus on something outside first, so "did focus move in" is a real
         question and not an accident of what was already focused. */
      if (document.activeElement && document.activeElement.blur) document.activeElement.blur();
      const before = where();
      open();
      await sleep(700);
      const el = document.getElementById(id);
      const shown = !!el && (el.classList.contains('show') || getComputedStyle(el).visibility !== 'hidden');
      const focusInside = inside(el);
      out.panels[name] = { shown, before, focusInside, active: where() };
      if (!shown) out.problems.push(name + ': panel did not open');
      else if (!focusInside) out.problems.push(name + ': focus stayed outside the panel on open (' + where() + ')');
      close();
      await sleep(500);
    }

    out.ok = out.problems.length === 0;
    return out;
  } catch (e) { return { err: String((e && e.stack) || e) }; }
})()
