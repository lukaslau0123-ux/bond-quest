/* Probe: the core chain is two hands-on steps, and everything else is bonus.
   Run:
     node scripts/qa-shot.mjs "file:///.../index.html" QA/core-1440.png 1440 900 --jsfile=scripts/probe-core-two.mjs
     node scripts/qa-shot.mjs "file:///.../index.html" QA/core-360.png 360 640 --jsfile=scripts/probe-core-two.mjs
*/
(async () => {
  const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
  const problems = [];
  const checks = {};
  const fail = (m) => problems.push(m);

  for (let i = 0; i < 240 && !(window.__bq && window.__bq.tut); i++) await sleep(100);
  const B = window.__bq;
  if (!B) { return { ok: false, problems: ['no __bq'], checks: {} }; }

  const start = document.getElementById('startBtn');
  if (start) start.click();
  await sleep(2400);
  try { B.tut.skip(true); } catch (e) { }
  await sleep(900);

  const nodeOf = (id) => (B.NODES || []).filter((n) => n.compound === id)[0];

  // ---- which compounds get a counting step at all -------------------------
  const noPairs = [];
  const withPairs = [];
  Object.keys(B.COMP).forEach((k) => {
    const c = B.COMP[k];
    const kinds = B.dialogChain(c);
    if (kinds.indexOf('pairs') >= 0) withPairs.push(k); else noPairs.push(k);
  });
  checks.withPairs = withPairs.length;
  checks.withoutPairs = noPairs.length;
  checks.withoutPairsSample = noPairs.slice(0, 6);
  // The counting step is derived, so every covalent molecule and every ionic
  // compound with a named anion must have one. Metals have no anion to point at.
  noPairs.forEach((k) => {
    const c = B.COMP[k];
    if (c.bond === 3) return;            // metals count no pairs of their own
    if (c.struct === 'giantcov') return; // no single atom to count around
    fail(k + ' 係 ' + (c.bond === 1 ? 'ionic' : 'covalent') + '，但冇咗數電子對嘅步驟');
  });
  const silica = B.COMP.sio2;
  checks.sio2CountsSilicon = !!silica && silica.pairs && silica.pairs.sym === 'Si' &&
    silica.pairs.lone === 0 && silica.pairs.bond === 4 &&
    B.dialogChain(silica).indexOf('pairs') >= 0;
  if (!checks.sio2CountsSilicon) fail('SiO₂ 冇以矽原子進行 0 孤對、4 鍵對嘅計數');

  // ---- walk NaCl and read the two core steps ------------------------------
  const nacl = nodeOf('nacl');
  const coreOrder = [];
  if (nacl) {
    B.openDialog(nacl);
    await sleep(500);
    const dotNum = () => {
      const d = document.getElementById('stepDots');
      return d ? d.querySelectorAll('.d').length : 0;
    };
    checks.naclDotCount = dotNum();

    // step 1 must be the pair count, and it must be answerable with two numbers
    const hasPairs = !!document.getElementById('pairLone');
    checks.step1IsPairs = hasPairs;
    coreOrder.push(hasPairs ? 'pairs' : 'other');
    if (!hasPairs) fail('第一步唔係數電子對');

    // the objective strip must say step n / 2, not step n / 5
    const obj = document.querySelector('.lessonObjective span');
    checks.stepLabel = obj ? obj.textContent.trim() : '';
    if (!/\/\s*2/.test(checks.stepLabel || '')) fail('核心步驟冇標成 n / 2：' + checks.stepLabel);
    checks.objectiveClass = document.querySelector('.lessonObjective') ?
      document.querySelector('.lessonObjective').className : '';

    const p = B.pairsFor(B.COMP.nacl) || {};
    document.getElementById('pairLone').value = String(p.lone);
    document.getElementById('pairBond').value = String(p.bond);
    const go = document.getElementById('pairGo');
    if (go) go.click(); else fail('冇 pairGo 掣');
    await sleep(400);

    // advance to step 2 through the footer
    const next = document.getElementById('dialogGoBtn');
    if (next) next.click(); else fail('答完之後冇主掣');
    await sleep(500);

    const step2 = document.getElementById('dlgOpts');
    checks.step2IsChoice = !!step2;
    coreOrder.push(step2 ? 'choice' : 'other');
    const obj2 = document.querySelector('.lessonObjective span');
    checks.step2Label = obj2 ? obj2.textContent.trim() : '';
    if (!/\/\s*2/.test(checks.step2Label || '')) fail('第二步冇標成 n / 2：' + checks.step2Label);

    // answer step 2 correctly to reach the end of the core
    const c = B.COMP.nacl;
    const bondOpt = Array.from(step2 ? step2.querySelectorAll('.opt') : [])
      .filter((b) => b.dataset.v && Number(b.dataset.v) === c.bond)[0];
    if (bondOpt) bondOpt.click(); else fail('搵唔到正確鍵型選項');
    await sleep(400);

    // the finish screen must offer the bonus round instead of silently ending
    const bonusBtn = document.getElementById('bonusGoBtn');
    checks.bonusOffered = !!bonusBtn;
    checks.bonusLabel = bonusBtn ? bonusBtn.textContent.trim() : '';
    if (!bonusBtn) fail('核心答完之後冇加分題入口');
    const mainBtn = document.getElementById('dialogGoBtn');
    checks.mainBtnStillFinishes = mainBtn ? mainBtn.textContent.trim() : '';
    if (mainBtn && !/Finish/i.test(checks.mainBtnStillFinishes)) fail('核心答完主掣唔係完成：' + checks.mainBtnStillFinishes);

    if (bonusBtn) {
      bonusBtn.click();
      await sleep(500);
      const obj3 = document.querySelector('.lessonObjective span');
      checks.bonusLabelAfter = obj3 ? obj3.textContent.trim() : '';
      if (!/BONUS/i.test(checks.bonusLabelAfter || '')) fail('加分題冇標成 BONUS：' + checks.bonusLabelAfter);
      checks.bonusIsBonus = /BONUS/i.test(checks.bonusLabelAfter || '');
    }
    B.closeDialog && B.closeDialog();
    try { document.getElementById('dialogCloseBtn').click(); } catch (e) { }
    await sleep(400);
  }
  checks.coreOrder = coreOrder;

  // ---- the duel must not be a one-hit fight on a two-question core --------
  // base damage is derived inside duelBegin(); read it back through a duel start
  checks.note = 'duel base is floored in code, asserted in verify.mjs';

  return { ok: problems.length === 0, problems: problems, checks: checks };
})();
