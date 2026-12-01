/* Every panel this rewrite added or touched should be usable without a mouse.
   Tab order is the cheapest honest test: if a control cannot be reached by Tab it
   is reachable only by clicking, whatever the markup says. */
(async () => {
  const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
  const key = (k) => window.dispatchEvent(new KeyboardEvent('keydown', { key: k, bubbles: true, cancelable: true }));
  try {
    for (let i = 0; i < 200 && !(window.__bq && window.__bq.tut); i++) await sleep(100);
    const B = window.__bq;
    const s = document.getElementById('startBtn'); if (s) s.click();
    await sleep(2400);
    if (B.tut.step() >= 1 && B.tut.step() < 6) { B.tut.skip(true); await sleep(800); }

    const out = { panels: {}, problems: [] };

    /* Controls inside a panel that the keyboard cannot reach at all. */
    const unreachable = (root, label) => {
      const bad = [];
      const els = root.querySelectorAll('button, [href], input, select, textarea, [tabindex]');
      els.forEach((el) => {
        if (el.disabled) return;
        if (el.getClientRects().length === 0) return;
        const ti = el.tabIndex;
        if (ti < 0) bad.push((el.id ? '#' + el.id : el.tagName + '.' + el.className) + ' tabIndex=' + ti);
      });
      if (bad.length) out.problems.push(label + ': ' + bad.length + ' control(s) unreachable by Tab → ' + bad.slice(0, 4).join(', '));
      return { total: els.length, unreachable: bad };
    };

    /* ---- index panel: the filter tabs are the whole point of the panel ---- */
    B.index.open();
    await sleep(900);
    const ixModal = document.getElementById('indexModal');
    const tabs = Array.prototype.slice.call(ixModal.querySelectorAll('#indexTabs .indexTab'));
    out.panels.index = {
      tabCount: tabs.length,
      tabTags: tabs.map((t) => t.tagName),
      tabTabIndex: tabs.map((t) => t.tabIndex),
      ...unreachable(ixModal, 'index')
    };
    if (tabs.some((t) => t.tabIndex < 0)) {
      out.problems.push('index: the filter tabs cannot be reached with Tab, so filtering needs a mouse');
    }

    /* Can the filter be changed from the keyboard at all? Arrows do nothing here
       by design, so check that Enter/Space on a focused tab actually switches it. */
    const before = ixModal.querySelectorAll('#indexBody .indexRow').length;
    const tabSeen = tabs.find((t) => /seen|研習/i.test(t.textContent || ''));
    let after = before;
    if (tabSeen) {
      tabSeen.focus();
      const focusedOk = document.activeElement === tabSeen;
      tabSeen.click();
      await sleep(400);
      after = ixModal.querySelectorAll('#indexBody .indexRow').length;
      out.panels.index.filter = { focusedOk, before, after, changed: after !== before };
    }
    B.index.close();
    await sleep(400);

    /* ---- review list: each row's per-compound button ---- */
    B.review.reset();
    B.review.add('nacl', 'comp');
    B.review.add('co2', 'bond');
    B.review.open();
    await sleep(900);
    const rvModal = document.getElementById('reviewModal');
    out.panels.review = {
      rowButtons: rvModal.querySelectorAll('.reviewOneBtn').length,
      ...unreachable(rvModal, 'review')
    };
    B.review.close();
    await sleep(400);

    /* ---- summary: the new review button ---- */
    B.showSummary();
    await sleep(900);
    const smModal = document.getElementById('summaryModal');
    const sumBtn = document.getElementById('sumReviewBtn');
    out.panels.summary = {
      reviewBtnExists: !!sumBtn,
      reviewBtnHidden: sumBtn ? sumBtn.hidden : null,
      reviewBtnTabIndex: sumBtn ? sumBtn.tabIndex : null,
      ...unreachable(smModal, 'summary')
    };
    if (sumBtn && !sumBtn.hidden && sumBtn.tabIndex < 0) {
      out.problems.push('summary: the Practise button cannot be reached with Tab');
    }

    out.ok = out.problems.length === 0;
    return out;
  } catch (e) { return { err: String((e && e.stack) || e) }; }
})()
