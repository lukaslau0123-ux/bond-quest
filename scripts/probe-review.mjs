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

  /* C — the drill itself. One right answer is NOT enough any more: the step has
     to be right clearStreak times in a row, because a three-option question can
     be guessed and a list that empties on guesses loses the record of what was
     broken. So the probe checks both halves: still listed after the first right
     answer, and re-asked in the same drill so the player sees it come back. */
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
  /* Read the expected answer off the question that is actually on screen. Using
     items()[0] was wrong: once a step is re-queued the drill moves to a different
     compound, so the first entry no longer describes the visible question and the
     probe "answered right" by clicking a wrong option. */
  const currentItem = () => {
    const kindEl = document.querySelector('.reviewKind');
    const label = kindEl ? kindEl.textContent : '';
    const it = B.review.items().find(x => label.indexOf(x.c.f) === 0 && label.indexOf('·') > 0);
    return it || null;
  };
  const pickRight = () => {
    const it = currentItem();
    if (!it) return false;
    const opts = document.querySelectorAll('#reviewOpts .opt');
    const exp = ({ comp: it.c.comp, ebeh: it.c.ebeh, bond: it.c.bond, structure: 2 })[it.kind];
    const btn = Array.from(opts).find(b => Number(b.dataset.v) === exp);
    if (btn) btn.click();
    return !!btn;
  };
  const drillOpts = document.querySelectorAll('#reviewOpts .opt');
  out.drill = { opts: drillOpts.length, kind: (document.querySelector('.reviewKind') || {}).textContent };
  const beforeClear = B.review.count();
  const runLenBefore = B.review.run() ? B.review.run().items.length : -1;
  pickRight();
  await sleep(320);
  out.drillAfterFirstRight = {
    feedback: !!document.querySelector('#reviewBody .answerFeedback'),
    feedbackOk: !!document.querySelector('#reviewBody .answerFeedback.isCorrect'),
    clearedText: (document.querySelector('#reviewBody .answerKey span') || {}).textContent,
    keptNote: !!(document.querySelector('#reviewBody .reviewKept')),
    nextBtn: !!(document.getElementById('reviewNextBtn')),
    countBefore: beforeClear,
    countAfter: B.review.count(),
    runLenBefore: runLenBefore,
    runLenAfter: B.review.run() ? B.review.run().items.length : -1
  };
  /* advance once — with a two-item queue the re-queued step moves behind the
     other compound, so this second question is a DIFFERENT compound. That is the
     correct behaviour (a drill must not ask the same step twice in a row); the
     re-queue itself is what the previous reading proves. */
  const nb = document.getElementById('reviewNextBtn');
  if (nb) { nb.click(); await sleep(260); }
  out.drillSecondQuestion = {
    kind: (document.querySelector('.reviewKind') || {}).textContent
  };
  pickRight();
  await sleep(320);
  out.drillAfterOtherRight = { countAfter: B.review.count() };
  B.review.close();
  await sleep(180);

  /* C2 — the streak itself, on a queue of exactly one so the same step comes
     back: right once must keep it, right twice in a row must clear it. */
  B.review.reset();
  B.review.add('o2', 'comp');
  B.review.open();
  await sleep(200);
  const s1 = document.getElementById('reviewStartBtn');
  if (s1) { s1.click(); await sleep(260); }
  pickRight();
  await sleep(320);
  const streakAfterOne = {
    label: (document.querySelector('#reviewBody .answerKey span') || {}).textContent,
    count: B.review.count()
  };
  const nb2 = document.getElementById('reviewNextBtn');
  if (nb2) { nb2.click(); await sleep(260); }
  const sameQuestionBack = (document.querySelector('.reviewKind') || {}).textContent || '';
  pickRight();
  await sleep(320);
  out.streak = {
    afterOne: streakAfterOne,
    secondQuestion: sameQuestionBack,
    labelAfterTwo: (document.querySelector('#reviewBody .answerKey span') || {}).textContent,
    countAfterTwo: B.review.count()
  };
  B.review.close();
  await sleep(180);
  /* A wrong answer in the drill must reset the run, not merely pause it. */
  out.wrongResets = (function () {
    B.review.reset();
    const id = 'nacl';
    B.review.add(id, 'comp');
    const r1 = B.review.clear(id, 'comp');
    const r2 = B.review.add(id, 'comp');
    const r3 = B.review.clear(id, 'comp');
    return {
      afterFirstRight: r1 && r1.cleared === false && r1.streak === 1,
      afterWrong: B.review.count() === 1,
      afterRightFollowingWrong: r3 && r3.cleared === false && r3.streak === 1,
      need: r1 && r1.need
    };
  })();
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
  /* A verdict, so "it ran" cannot be mistaken for "it is correct". */
  const problems = [];
  const need = (cond, msg) => { if (!cond) problems.push(msg); };
  need(out.emptyAtStart.count === 0, '一開始清單唔係空');
  need(out.afterOneMiss.count === 1 && out.afterOneMiss.kinds[0] === 'comp', '答錯一步冇入清單');
  need(out.ordering[0].f === 'NaCl' && out.ordering[0].misses === 2, '錯得最多嘅冇排最前');
  need(out.drillAfterFirstRight.countAfter === out.drillAfterFirstRight.countBefore, '一次答對就清走（會被猜測洗清單）');
  need(/1 of 2|1 \/ 2/.test(out.drillAfterFirstRight.clearedText || ''), '第一次答對冇顯示 1/2 進度');
  need(out.drillAfterFirstRight.keptNote === true, '答對但未清走時冇解釋');
  need(out.drillAfterFirstRight.runLenAfter === out.drillAfterFirstRight.runLenBefore + 1, '未清走嘅步驟冇重新排入本次重練');
  need(out.streak.afterOne.count === 1, '單項隊列答對一次就清走');
  need(/1 of 2|1 \/ 2/.test(out.streak.afterOne.label || ''), '單項隊列答對一次冇顯示 1/2');
  need(/O₂|o2/.test(out.streak.secondQuestion || ''), '未清走嘅步驟冇再問一次');
  need(out.streak.countAfterTwo === 0, '連續第二次答對仍然冇清走');
  need(/CLEARED|已清走/.test(out.streak.labelAfterTwo || ''), '清走時冇講「已清走」');
  need(out.wrongResets.afterFirstRight === true && out.wrongResets.afterRightFollowingWrong === true, '答錯冇重設連續次數');
  need(out.training.count === 0, '教學污染清單');
  need(out.snapshotHasReview === true && out.afterRestore.count === 1, '清單過唔到存檔往返');
  need(out.afterLegacySave.count === 0, '舊存檔竟然變出清單');
  need(out.badge === '1' && out.btnReadyNow === true, 'HUD 徽章冇反映清單');
  need(out.openedFromHud === true, 'HUD 入口開唔到');
  out.problems = problems;
  out.ok = problems.length === 0;
  return out;
  } catch (e) {
    return { err: String(e && e.stack || e) };
  }
})()
