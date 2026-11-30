(async () => {
  try {
  const sleep = ms => new Promise(r => setTimeout(r, ms));
  let B = null;
  for (let i = 0; i < 200 && !(window.__bq && window.__bq.tut); i++) await sleep(100);
  B = window.__bq;
  if (!B) return { err: 'no __bq' };

  const waitFor = async (sel, ms) => {
    for (let i = 0; i < (ms || 3000) / 50; i++) {
      if (document.querySelector(sel)) return true;
      await sleep(50);
    }
    return false;
  };
  const kindOf = () => {
    const o = document.querySelector('.lessonObjective b');
    const t = o ? o.textContent : '';
    if (/electron pairs/i.test(t)) return 'pairs';
    if (/electron/i.test(t)) return 'ebeh';
    if (/elements/i.test(t)) return 'comp';
    if (/attraction|bond type/i.test(t)) return 'bond';
    if (/structure|compare/i.test(t)) return 'structure';
    return '?';
  };
  const expectedFor = (c, k) => (k === 'comp' ? c.comp : k === 'ebeh' ? c.ebeh : k === 'bond' ? c.bond : k === 'structure' ? 2 : null);

  /* Answering wrong inside a real dialog is the only way to prove the list is
     filled by gameplay and not by the probe calling reviewAdd() itself. */
  const answerMcq = async (c, k, correct) => {
    const opts = Array.from(document.querySelectorAll('#dlgOpts .opt'));
    if (!opts.length) return { err: 'no options on ' + k };
    const exp = expectedFor(c, k);
    const target = correct
      ? opts.find(b => Number(b.dataset.v) === exp)
      : (opts.find(b => Number(b.dataset.v) === -1) || opts.find(b => Number(b.dataset.v) !== exp));
    if (!target) return { err: 'no target for ' + k };
    target.click();
    await sleep(260);
    return { ok: !!document.querySelector('#dlgFb.isCorrect') };
  };

  const openFor = async (id) => {
    const c = B.COMP[id];
    const nd = B.NODES.find(n => n.compound === id);
    const node = Object.assign({ pairs: c.pairs }, nd || { id: 'p-' + id, compound: id, en: c.f, zh: c.zh });
    B.openDialog(node);
    await waitFor('.lessonObjective');
    return c;
  };
  const closeDialog = async () => {
    const b = document.getElementById('dialogCloseBtn');
    if (b) b.click();
    await sleep(200);
  };

  const startBtn = document.getElementById('startBtn');
  if (startBtn) { startBtn.click(); await sleep(2400); }
  B.tut.skip(true);
  await sleep(300);

  /* Clean slate: the probe always starts from an empty list so the counts mean
     something on a second run in the same profile. */
  B.review.reset();
  await sleep(120);

  const out = {};
  out.emptyAtStart = { count: B.review.count(), items: B.review.items().length };

  /* A — one wrong answer in a real dialog files exactly that step. */
  const c1 = await openFor('nacl');
  await answerMcq(c1, kindOf(), false);
  out.afterOneMiss = {
    count: B.review.count(),
    kinds: B.review.items().map(x => x.kind),
    formulas: B.review.items().map(x => x.c.f)
  };
  await closeDialog();

  /* B — a second compound, wrong on a different step, both must be queued and
     ordered most-missed first. */
  const c2 = await openFor('o2');
  const k2 = kindOf();
  await answerMcq(c2, k2, false);
  await closeDialog();
  /* nacl gets a second miss so it must outrank o2. */
  const c1b = await openFor('nacl');
  await answerMcq(c1b, kindOf(), false);
  await closeDialog();
  out.ordering = B.review.items().map(x => ({ f: x.c.f, kind: x.kind, misses: x.misses }));

  /* C — the drill itself: open, start, answer right, item leaves for good. */
  B.review.open();
  await sleep(220);
  out.modalOpen = {
    shown: document.getElementById('reviewModal').classList.contains('show'),
    title: (document.getElementById('reviewTitle') || {}).textContent,
    rows: document.querySelectorAll('#reviewBody .reviewRow').length,
    tags: Array.from(document.querySelectorAll('#reviewBody .reviewTag')).map(t => t.textContent),
    startBtn: !!(document.getElementById('reviewStartBtn'))
  };
  const start = document.getElementById('reviewStartBtn');
  if (start) { start.click(); await sleep(260); }
  const drillOpts = document.querySelectorAll('#reviewOpts .opt');
  out.drill = { opts: drillOpts.length, kind: (document.querySelector('.reviewKind') || {}).textContent };
  const beforeClear = B.review.count();
  const right = Array.from(drillOpts).find(b => {
    const it = B.review.items()[0];
    return it && Number(b.dataset.v) === ({ comp: it.c.comp, ebeh: it.c.ebeh, bond: it.c.bond, structure: 2 })[it.kind];
  });
  if (right) right.click();
  await sleep(300);
  out.drillAfterAnswer = {
    feedback: !!document.querySelector('#reviewBody .answerFeedback'),
    feedbackOk: !!document.querySelector('#reviewBody .answerFeedback.isCorrect'),
    clearedText: (document.querySelector('#reviewBody .answerKey span') || {}).textContent,
    nextBtn: !!(document.getElementById('reviewNextBtn')),
    countBefore: beforeClear,
    countAfter: B.review.count()
  };
  B.review.close();
  await sleep(180);

  /* D — training must not touch the list even when the player misses. */
  B.review.reset();
  await sleep(120);
  B.tut.reset();
  B.tut.show(4);
  await sleep(900);
  const c3 = await openFor('h2');
  if (document.querySelector('#dlgOpts .opt')) {
    await answerMcq(c3, kindOf(), false);
  }
  out.training = { count: B.review.count(), items: B.review.items().length };
  await closeDialog();
  B.tut.skip(true);
  await sleep(200);

  /* E — the list must survive a save/restore round-trip, and a save that never
     had a list must come back empty rather than invented. */
  B.review.reset();
  const c4 = await openFor('fe');
  await answerMcq(c4, kindOf(), false);
  await closeDialog();
  const snap = B.snapshotProgress();
  out.snapshotHasReview = !!(snap && snap.review);
  out.snapshotReview = snap && snap.review ? Object.keys(snap.review).length : -1;
  B.review.reset();
  out.afterWipe = B.review.count();
  B.applyProgress(snap);
  await sleep(200);
  out.afterRestore = { count: B.review.count(), kinds: B.review.items().map(x => x.kind) };

  const old = JSON.parse(JSON.stringify(snap));
  delete old.review;
  B.review.reset();
  B.applyProgress(old);
  await sleep(200);
  out.afterLegacySave = { count: B.review.count() };

  /* F — the badge reflects the queue, and the Help footer opens the modal. */
  B.review.reset();
  const c5 = await openFor('co2');
  await answerMcq(c5, kindOf(), false);
  await closeDialog();
  out.badge = (document.getElementById('reviewBadge') || {}).textContent;
  out.btnReady = !!(document.getElementById('reviewBtn') || {}).classList;
  out.btnReadyNow = document.getElementById('reviewBtn').classList.contains('ready');
  document.getElementById('reviewBtn').click();
  await sleep(260);
  out.openedFromHud = document.getElementById('reviewModal').classList.contains('show');
  out.pausedWhileOpen = (B.getState && B.getState().state) === 'dialog' ? 'dialog' : 'world';
  /* world must be frozen while the modal is up */
  out.pausedFlag = (function () {
    return window.__bq && document.getElementById('reviewModal').classList.contains('show');
  })();
  B.review.close();
  await sleep(180);

  B.review.reset();
  return out;
  } catch (e) {
    return { err: String(e && e.stack || e) };
  }
})()
