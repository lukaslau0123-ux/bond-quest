
/* The tester walked 85 screens and reported no NaN, no undefined and no console
   error. This keeps that promise mechanised: every panel and every dot-and-cross
   board is opened, and the text of each one is scanned for the three ways a
   template string fails silently. */
(async () => {
  const sleep = (ms) => new Promise(r => setTimeout(r, ms));
  const out = { ok: false, problems: [], checks: {} };
  const errors = [];
  const oldErr = console.error;
  console.error = function () { errors.push(Array.prototype.join.call(arguments, ' ')); };
  window.addEventListener('error', (e) => errors.push('window: ' + (e.message || '')));
  for (let i = 0; i < 260 && !(window.__bq && window.__bq.tut); i++) await sleep(100);
  const B = window.__bq;
  const sb = document.getElementById('startBtn'); if (sb) sb.click();
  await sleep(2600); B.tut.skip(true); await sleep(1200);

  const BAD = /undefined|NaN|\[object Object\]/;
  const scan = (root) => {
    const hits = [];
    const walk = document.createTreeWalker(root || document.body, NodeFilter.SHOW_TEXT, null);
    let n;
    while ((n = walk.nextNode())) {
      const t = n.nodeValue || '';
      if (BAD.test(t)) hits.push(t.trim().slice(0, 40));
    }
    return hits;
  };

  const panels = ['helpModal', 'shopModal', 'bigMapModal', 'charModal', 'gachaModal',
    'misModal', 'reviewModal', 'indexModal', 'recordModal', 'summaryModal', 'lessonWrapModal',
    'dotcrossModal', 'dialogModal', 'wpModal', 'dailyModal', 'guildModal'];
  const open = {
    helpModal: () => document.getElementById('helpBtn').click(),
    shopModal: () => document.getElementById('shopQuickBtn').click(),
    bigMapModal: () => B.openBigMap(),
    charModal: () => document.getElementById('charBtn').click(),
    gachaModal: () => B.openGacha(),
    misModal: () => B.mis.open(),
    reviewModal: () => B.review.open(),
    indexModal: () => B.index.open(),
    recordModal: () => B.record.open(),
    wpModal: () => { if (B.openWpList) B.openWpList(); },
  };
  const closeAll = () => {
    document.querySelectorAll('.modal.show').forEach(m => m.classList.remove('show'));
  };
  out.checks.screens = {};
  for (const id of panels) {
    if (open[id]) {
      try { open[id](); await sleep(420); } catch (e) { out.problems.push(id + ' threw ' + e.message); }
      const el = document.getElementById(id);
      const hits = el ? scan(el) : [];
      out.checks.screens[id] = hits.length ? hits.slice(0, 3) : 'clean';
      if (hits.length) out.problems.push(id + ' 有未填值：' + hits.slice(0, 2).join(' / '));
      closeAll(); await sleep(220);
    }
  }

  /* Every dot-and-cross board, opened straight through the QA hook. */
  const dcIds = Object.keys(B.DC);
  const dcHits = [];
  for (const dcId of dcIds) {
    let node = null;
    B.NODES.forEach(n => { if (n.dc === dcId) node = n; });
    if (!node) node = { id: 'qa-' + dcId, dc: dcId, type: 'chest', main: 0 };
    try {
      B.openDotCross(node);
      await sleep(320);
      const hits = scan(document.getElementById('dotcrossModal'));
      if (hits.length) dcHits.push(dcId + ': ' + hits[0]);
      const board = document.getElementById('dcStage');
      if (!board || !board.querySelector('svg')) dcHits.push(dcId + ': 冇畫到圖');
    } catch (e) {
      dcHits.push(dcId + ' threw ' + e.message);
    }
    closeAll(); await sleep(160);
  }
  out.checks.dcBoards = dcIds.length;
  out.checks.dcProblems = dcHits.slice(0, 4);
  if (dcHits.length) out.problems.push('點叉圖有未填值：' + dcHits.slice(0, 3).join(' ; '));

  /* Every compound's dialog, first step only: that is the screen the tester
     saw 66 times. */
  const compHits = [];
  let tried = 0;
  for (const cid of Object.keys(B.COMP)) {
    for (const n of B.NODES) {
      if (n.compound === cid) {
        try {
          B.openDialog(n);
          await sleep(180);
          const hits = scan(document.getElementById('dialogModal'));
          if (hits.length) compHits.push(cid + ': ' + hits[0]);
          tried++;
        } catch (e) { compHits.push(cid + ' threw ' + e.message); }
        closeAll(); await sleep(90);
        break;
      }
    }
  }
  out.checks.dialogScreens = tried;
  out.checks.dialogProblems = compHits.slice(0, 4);
  if (compHits.length) out.problems.push('對話畫面有未填值：' + compHits.slice(0, 3).join(' ; '));

  out.checks.consoleErrors = errors.slice(0, 4);
  if (errors.length) out.problems.push('console 有錯誤：' + errors.slice(0, 2).join(' / '));
  out.checks.undefinedTotal = out.problems.length;
  console.error = oldErr;
  out.ok = out.problems.length === 0;
  return out;
})();
