/* The recap is the one screen a student photographs for revision, so it has to
   fit on one screen: at 1366x768 the body used to be 873px inside a 607px
   window, which pushed the last two reasoning cards under the footer and cut
   them mid-sentence. This probe finishes one compound for real and reports how
   much of the ending is hidden, plus whether each card is fully visible. */
(async () => {
  const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
  const $ = (id) => document.getElementById(id);
  const out = { ok: true, problems: [], vp: [innerWidth, innerHeight] };
  /* #h2o / #fe / #diamond let the same probe check a covalent, a metallic and a
     giant-structure compound: each carries a different number of reasoning
     cards, so the tallest ending is not necessarily the one with four. */
  const CID = (location.hash || '').replace('#', '') || 'nacl';
  out.compound = CID;
  try {
    const B = window.__bq;
    $('startBtn').click();
    await sleep(400);
    B.tut.skip(true);
    await sleep(600);
    const opened = B.chem.open(CID);
    /* One card per answered step, so the expectation comes from the chain the
       compound actually carries: a metal has no counting step, a covalent
       compound does, and the giant structures add a structure card. */
    out.expectedCards = opened && opened.kinds ? opened.kinds.length : null;
    await sleep(200);
    await sleep(200);
    for (let i = 0; i < 8; i++) {
      if (document.querySelector('.challengeComplete')) break;
      if ($('pairLone')) {
        const p = B.chem.pairAnswer();
        $('pairLone').value = String(p.lone);
        $('pairBond').value = String(p.bond);
        $('pairLone').dispatchEvent(new Event('input', { bubbles: true }));
        $('pairBond').dispatchEvent(new Event('input', { bubbles: true }));
        $('pairGo').click();
      } else if (document.querySelector('#dlgOpts .opt')) {
        B.chem.answerOption(B.chem.expected());
      } else break;
      await sleep(180);
      const go = $('dialogGoBtn');
      if (go && !go.disabled) go.click();
      await sleep(420);
    }
    await sleep(600);

    const card = document.querySelector('#dialogModal .modalCard');
    const body = card && card.querySelector('.modalBody');
    if (!card || !body) throw new Error('recap 未開，搵唔到 .modalCard/.modalBody');

    const bodyBox = body.getBoundingClientRect();
    const steps = Array.from(document.querySelectorAll('#dialogBody .recapStep'));
    const cut = steps.filter((el) => {
      const r = el.getBoundingClientRect();
      return r.bottom > bodyBox.bottom + 1 && body.scrollHeight > body.clientHeight + 1;
    }).length;

    out.cardH = Math.round(card.getBoundingClientRect().height);
    out.cardMaxH = getComputedStyle(card).maxHeight;
    out.bodyClient = body.clientHeight;
    out.bodyScroll = body.scrollHeight;
    out.hidden = body.scrollHeight - body.clientHeight;
    out.steps = steps.length;
    out.stepsBelowFold = cut;
    /* getComputedStyle resolves 97vh to px, so compare the card against the
       viewport instead of looking for the unit in the string. */
    out.hasHeightRule = out.cardH <= Math.round(innerHeight * 0.98) + 1;

    /* Nothing that says "answer this" may survive onto the card that reports
       the answer: those two lines and the spoken prompt were the stale ones. */
    const goal = document.querySelector('#npcScript .npcGoal');
    const next = document.querySelector('#npcScript .npcNext');
    const say = document.querySelector('#npcScript .npcSay');
    const vis = (el) => (el && getComputedStyle(el).display !== 'none' ? Math.round(el.getBoundingClientRect().height) : 0);
    out.goalVisible = vis(goal);
    out.nextVisible = vis(next);
    out.sayVisible = vis(say);
    if (out.goalVisible > 0) out.problems.push('GOAL 行仍然喺完成卡上（' + out.goalVisible + 'px），佢寫住「Answer the questions below」但已經冇題目');
    if (out.nextVisible > 0) out.problems.push('NEXT 行仍然喺完成卡上（' + out.nextVisible + 'px）');
    if (out.sayVisible > 0) out.problems.push('NPC 指令句仍然喺完成卡上（' + out.sayVisible + 'px），佢仲叫玩家推導');

    /* The card must still carry everything it carried before: the four
       reasoning cards, the poster hand-off, the payouts and the counter. */
    out.reasonCards = document.querySelectorAll('#dialogBody .recapStep').length;
    out.hasHandoff = !!document.querySelector('#dialogBody .recapHandoff');
    out.hasDetail = !!document.querySelector('#dialogBody .recapMore .recapDetailStep');
    out.payouts = document.querySelectorAll('#dialogBody .rewardChip').length;
    /* A hidden element still has textContent, so the counter has to be measured
       rather than read: the short-screen rule once hid it while this probe
       reported it present. */
    const progEl = document.querySelector('#dialogBody .recapProgress');
    out.progressBox = progEl ? Math.round(progEl.getBoundingClientRect().height) : 0;
    out.hasProgress = out.progressBox > 0 && /Main progress: \d+ \/ \d+/.test(progEl.textContent || '');
    out.payoutBoxes = Array.from(document.querySelectorAll('#dialogBody .rewardChip'))
      .map((el) => Math.round(el.getBoundingClientRect().height));
    if (out.reasonCards < 3) out.problems.push('完成卡只剩 ' + out.reasonCards + ' 步推理');
    if (out.expectedCards && out.reasonCards < out.expectedCards) {
      out.problems.push('完成卡有 ' + out.reasonCards + ' 步，但 ' + CID + ' 嘅推理鏈有 ' + out.expectedCards + ' 步');
    }
    if (!out.hasHandoff) out.problems.push('完成卡冇海報抄寫提示');
    if (!out.hasDetail) out.problems.push('完成卡冇詳細解釋層');
    if (!out.hasProgress) out.problems.push('完成卡冇主線進度（量得 ' + out.progressBox + 'px，textContent 只證明字串存在）');
    if (out.payouts < 1) out.problems.push('完成卡冇獎勵');
    if (out.payoutBoxes.some((h) => h <= 0)) out.problems.push('有獎勵數字顯示唔到（高度 ' + out.payoutBoxes.join('/') + '）');

    if (out.hidden > 2) out.problems.push('完成卡仍有 ' + out.hidden + 'px 喺摺線下（viewport ' + out.vp.join('x') + '）');
    if (cut > 0) out.problems.push(steps.length + ' 張推理卡有 ' + cut + ' 張喺摺線下');
    if (!out.hasHeightRule) out.problems.push('完成卡冇 96/97vh 高度上限，高視口會頂出畫面');
  } catch (e) {
    out.err = String((e && e.stack) || e);
  }
  if (out.err || out.problems.length) out.ok = false;
  return out;
})();
