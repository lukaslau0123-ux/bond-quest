/* First-minute audit: what a brand-new player can see and press, and whether the
   next action is obvious without being told. Reads only - no state is changed
   beyond pressing Start. */
(async () => {
  const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
  const out = { ok: true, problems: [], checks: {} };
  const bad = (m) => { out.ok = false; out.problems.push(m); };
  try {
    for (let i = 0; i < 200 && !(window.__bq && window.__bq.tut); i++) await sleep(100);
    const B = window.__bq;
    if (!B) return { err: 'no __bq' };

    /* ---- title screen: is the way in obvious and named? ---- */
    const start = document.getElementById('startBtn');
    out.checks.titleButtons = Array.from(document.querySelectorAll('.titleCard button, #titleScreen button'))
      .map((b) => b.textContent.trim()).filter(Boolean).slice(0, 8);
    if (!start) bad('no start button');

    start.click();
    await sleep(2600);
    if (B.tut.step() >= 1 && B.tut.step() < 6) { /* keep the tutorial on purpose */ }
    await sleep(400);

    /* ---- what the beginner is told to do right now ---- */
    const bh = document.getElementById('bigHint');
    out.checks.tutorial = {
      step: B.tut.step(),
      banner: bh ? bh.textContent.replace(/\s+/g, ' ').trim().slice(0, 160) : null,
      visible: bh ? getComputedStyle(bh).display !== 'none' && bh.getBoundingClientRect().height > 0 : false,
    };

    /* ---- how many things are competing for attention in the top bar ---- */
    /* Only what the top bar actually shows: the hidden drawer close button is
       not a HUD control, and counting it made the first version of this probe
       report a defect that did not exist. */
    const icons = Array.from(document.querySelectorAll('#topbar .iconBtn'))
      .filter((b) => b.getClientRects().length && !b.closest('#moreMenu'));
    out.checks.topBar = icons.map((b) => (b.id || b.textContent.trim()).slice(0, 18));
    out.checks.topBarCount = icons.length;

    /* ---- can a beginner find the chemistry challenge without knowing the word
           "Chem Lab"? A first-run player only needs one obvious door. ---- */
    const lab = document.getElementById('labBtn');
    out.checks.labLabel = lab ? lab.textContent.trim() : null;

    /* ---- a beginner should be able to see every readout without guessing ---- */
    ['zoneLabel', 'counterPill', 'timerPill'].forEach((id) => {
      const el = document.getElementById(id);
      if (!el.getClientRects().length) return bad('readout missing: ' + id);
      if (el.scrollWidth > el.clientWidth + 1) bad('readout is ellipsised: ' + id + ' = "' + el.textContent.trim() + '"');
    });

    /* ---- the overflow menu keeps its words, and closes with Escape ---- */
    const mb = document.getElementById('moreBtn');
    if (!mb) bad('no overflow menu button');
    else {
      mb.click();
      await sleep(200);
      const menu = document.getElementById('moreMenu');
      out.checks.menu = {
        open: !menu.hidden,
        items: Array.from(menu.querySelectorAll('.moreItem')).map((b) => b.textContent.replace(/\s+/g, ' ').trim()),
      };
      if (menu.hidden) bad('menu did not open');
      if (out.checks.menu.items.length < 4) bad('menu is missing items');
      if (!out.checks.menu.items.every((t) => /[A-Za-z]{3,}/.test(t))) bad('menu items are glyphs without words');
      window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true }));
      await sleep(200);
      if (!menu.hidden) bad('Escape did not close the menu');
      B.more.close();
    }

    /* ---- is anything covered up at the default window size? ---- */
    const vw = window.innerWidth, vh = window.innerHeight;
    const off = icons.filter((b) => {
      const r = b.getBoundingClientRect();
      return r.right > vw + 1 || r.left < -1;
    }).map((b) => b.id || b.textContent.trim());
    if (off.length) bad('top bar controls off screen: ' + off.join(', '));
    out.checks.viewport = vw + 'x' + vh;
    return out;
  } catch (e) {
    return { err: String(e && e.stack || e) };
  }
})();
