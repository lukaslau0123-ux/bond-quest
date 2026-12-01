(async () => {
  try {
    const sleep = ms => new Promise(r => setTimeout(r, ms));
    const txt = el => (el ? (el.textContent || '').replace(/\s+/g, ' ').trim() : '');
    const cjk = s => /[\u4e00-\u9fff]/.test(s || '');
    for (let i = 0; i < 200 && !(window.__bq && window.__bq.tut); i++) await sleep(100);
    const B = window.__bq;
    document.getElementById('startBtn').click();
    await sleep(2400);
    if (B.tut.step() >= 1 && B.tut.step() < 6) { B.tut.skip(true); await sleep(900); }
    for (let i = 0; i < 4 && !document.body.classList.contains('lang-zh'); i++) {
      B.toggleLanguage(); await sleep(260);
    }

    const problems = [];
    const out = {};

    /* ---- A. the waypoint shell follows the language toggle ------------- */
    B.wp.open();
    await sleep(380);
    const card = document.getElementById('wpModal');
    const shell = {
      kicker: txt(card.querySelector('.kicker')),
      heading: txt(card.querySelector('h2.helpTitle')),
      hint: txt(card.querySelector('.wpHint')),
      mapBtn: txt(document.getElementById('wpMapBtn')),
      closeBtn: txt(document.getElementById('wpCloseBtn')),
      rowNames: Array.from(document.querySelectorAll('#wpList .wpName')).map(txt)
    };
    out.waypointShell = shell;
    /* Chinese mode: every one of these must contain CJK. The rows were already
       translated; the frame around them was not. */
    ['kicker', 'heading', 'hint', 'mapBtn', 'closeBtn'].forEach(k => {
      if (!cjk(shell[k])) problems.push('waypoint ' + k + ' still English in Chinese mode: "' + shell[k] + '"');
    });
    if (!shell.rowNames.every(cjk)) problems.push('some waypoint names are not Chinese');

    /* Same panel in English: none of them may contain CJK. */
    B.toggleLanguage();
    await sleep(240);
    B.wp.open();
    await sleep(360);
    const en = {
      kicker: txt(card.querySelector('.kicker')),
      heading: txt(card.querySelector('h2.helpTitle')),
      mapBtn: txt(document.getElementById('wpMapBtn')),
      closeBtn: txt(document.getElementById('wpCloseBtn'))
    };
    out.waypointShellEn = en;
    Object.keys(en).forEach(k => {
      if (cjk(en[k])) problems.push('waypoint ' + k + ' still Chinese in English mode: "' + en[k] + '"');
    });
    B.toggleLanguage();
    await sleep(220);
    document.getElementById('wpCloseBtn').click();
    await sleep(220);

    /* ---- B. the summary can act on the number it reports --------------- */
    B.review.reset();
    B.showSummary();
    await sleep(420);
    const cleanBtn = document.getElementById('sumReviewBtn');
    out.cleanRun = {
      hidden: cleanBtn.hidden,
      queued: B.review.count()
    };
    /* A clean run must not offer a button that does nothing. */
    if (!cleanBtn.hidden) problems.push('summary offers Practise with nothing queued');
    document.getElementById('sumCloseBtn').click();
    await sleep(260);

    B.review.add('nacl', 'comp');
    B.review.add('co2', 'pairs');
    B.showSummary();
    await sleep(420);
    const btn = document.getElementById('sumReviewBtn');
    const r = btn.getBoundingClientRect();
    out.withMisses = {
      hidden: btn.hidden,
      label: txt(btn),
      labelHasCJK: cjk(txt(btn)),
      inView: r.top >= 0 && r.bottom <= window.innerHeight + 2,
      rect: { w: Math.round(r.width), h: Math.round(r.height) },
      queued: B.review.count()
    };
    if (btn.hidden) problems.push('summary hides Practise even though steps are queued');
    if (!cjk(txt(btn))) problems.push('Practise button is English-only in Chinese mode');
    if (!out.withMisses.inView) problems.push('Practise button is off screen');

    /* Pressing it must land in the list, with the world unpaused behind it. */
    btn.click();
    await sleep(520);
    const modal = document.getElementById('reviewModal');
    const summaryGone = !document.getElementById('summaryModal').classList.contains('show');
    out.afterPress = {
      reviewOpen: modal.classList.contains('show'),
      summaryClosed: summaryGone,
      rows: document.querySelectorAll('#reviewBody .reviewRow').length,
      paused: B.getState().paused
    };
    if (!out.afterPress.reviewOpen) problems.push('Practise button did not open the review list');
    if (!summaryGone) problems.push('summary modal stayed open behind the review list');
    /* The list must actually stop the world; otherwise the player is answering
       questions while enemies keep hitting them. */
    if (out.afterPress.paused !== true) problems.push('review list opened without pausing the world');

    document.getElementById('reviewCloseBtn').click();
    await sleep(300);
    out.afterClose = { paused: B.getState().paused };
    if (out.afterClose.paused !== false) problems.push('world stayed paused after closing the list');

    out.problems = problems;
    out.ok = problems.length === 0;
    return out;
  } catch (e) {
    return { err: String(e && e.stack || e) };
  }
})()
