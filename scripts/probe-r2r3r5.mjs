// Drives the three new rubric panels and measures them at whatever viewport the
// page was opened with, so the same file proves both 1440x900 and 360x640.
//   node scripts/qa-shot.mjs <url> <out.png> <w> <h> --jsfile=scripts/probe-r2r3r5.mjs
(async () => {
  try {
    const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
    const problems = [];
    const checks = {};

    for (let i = 0; i < 200 && !(window.__bq && window.__bq.tut); i++) await sleep(100);
    // Bind only after the runtime is up: taking the reference first would capture
    // undefined and every later call would throw instead of reporting a problem.
    const B = window.__bq;
    const startBtn = document.getElementById('startBtn');
    if (startBtn) startBtn.click();
    await sleep(2400);
    if (B.tut) B.tut.skip(true);
    await sleep(900);

    const box = (el) => el.getBoundingClientRect();
    const tooSmall = (sel) => [...document.querySelectorAll(sel)].filter((el) => {
      const fs = parseFloat(getComputedStyle(el).fontSize);
      return el.textContent.trim() && fs && fs < 17;
    }).map((el) => el.id || el.className || el.tagName);

    // ---- R2: the dot-and-cross ledger -------------------------------------
    // One ionic board (brackets and charges) and one covalent board that needs an
    // expanded octet, because they target different electron totals.
    checks.r2 = [];
    for (const id of ['dc-nacl', 'dc-so2']) {
      const node = (B.NODES || []).find((n) => n.dc === id);
      if (!node) { problems.push('找不到節點 ' + id); continue; }
      B.openDotCross(node);
      await sleep(700);
      const led = document.getElementById('dcLedger');
      if (!led) { problems.push(id + ' 冇 #dcLedger'); continue; }
      const emptyRows = led.querySelectorAll('.dcLedRow').length;
      const rows = B.ledger ? B.ledger.rows() : [];
      const bb = box(led);
      const stage = box(document.getElementById('dcStage'));
      // Fill the board the way a player does: two clicks per slot. The auto-fill
      // button costs crystals and is disabled on a fresh session, so driving it
      // would test the shop rather than the ledger.
      for (const slot of document.querySelectorAll('#dcStage .slot')) {
        slot.dispatchEvent(new MouseEvent('click', { bubbles: true }));
        await sleep(30);
        slot.dispatchEvent(new MouseEvent('click', { bubbles: true }));
        await sleep(30);
      }
      await sleep(400);
      const filledRows = B.ledger.rows();
      const okAfter = led.querySelectorAll('.dcLedOk').length;
      const rec = {
        id, emptyRows, okAfter,
        ledgerBelowStage: Math.round(bb.top - stage.top),
        ledgerH: Math.round(bb.height),
        inside: bb.right <= window.innerWidth + 1 && bb.left >= -1,
        rows: rows.map((r) => r.sym + ':' + r.shown + '/' + r.target + ':' + r.status),
        filledRows: filledRows.map((r) => r.sym + ':' + r.shown + '/' + r.target + ':' + r.status),
      };
      checks.r2.push(rec);
      if (emptyRows !== rows.length) problems.push(id + ' 面板行數同原子數唔符');
      // An empty board must not already read as correct: that would be the answer
      // key printed on the question. Sodium and magnesium ions legitimately hold
      // nothing after transferring, so only atoms with a non-zero target apply.
      if (rows.some((r) => r.status === 'ok' && r.target > 0)) problems.push(id + ' 未畫就話正確');
      if (!filledRows.some((r) => r.status === 'ok')) problems.push(id + ' 填滿之後都算唔到正確總數');
      if (!bb.height) problems.push(id + ' 核算面板冇高度，即係冇渲染');
      if (!rec.inside) problems.push(id + ' 核算面板超出畫面寬度');
      if (rec.ledgerBelowStage < 0) problems.push(id + ' 核算面板排喺圖上面，遮住原子');
      const noteEmpty = led.querySelector('.dcLedNote');
      // The note about an expanded octet only belongs on a board that needs one,
      // and only once the electrons are actually there to count.
      const noteFull = led.querySelector('.dcLedNote');
      if (id === 'dc-nacl' && (noteEmpty || noteFull)) problems.push('氯化鈉板出現擴展八隅體說明');
      if (id === 'dc-so2' && filledRows.some((r) => r.status === 'wide') && !noteFull) {
        problems.push('二氧化硫板計出十粒但冇擴展八隅體說明');
      }
      document.getElementById('dcCloseBtn').click();
      await sleep(400);
    }

    // ---- R3: the misconception clinic -------------------------------------
    const list = B.mis.list();
    checks.r3Total = list.length;
    checks.r3Named = list.filter((m) => m.name && (m.name.en || m.name.zh)).length;
    checks.r3Steps = [...new Set(list.map((m) => m.step))].sort();
    if (checks.r3Total < 3) problems.push('迷思少過三個');
    if (checks.r3Named !== checks.r3Total) problems.push('有迷思冇名');

    B.mis.open();
    await sleep(600);
    const modal = document.getElementById('misModal');
    const card = modal.querySelector('.modalCard');
    const cbox = box(card);
    checks.r3 = {
      cards: modal.querySelectorAll('.misCard2').length,
      caughtBefore: modal.querySelectorAll('.misCard2.caught').length,
      stats: document.getElementById('misStats').textContent.replace(/\s+/g, ' ').trim(),
      cardW: Math.round(cbox.width),
      overflowX: card.scrollWidth > card.clientWidth + 1,
      top: Math.round(cbox.top),
      inside: cbox.right <= window.innerWidth + 1 && cbox.left >= -1 && cbox.top >= -1,
      smallFonts: tooSmall('#misModal.show *').slice(0, 6),
    };
    if (checks.r3.cards !== checks.r3Total) problems.push('診所卡片 ' + checks.r3.cards + ' 張，但迷思有 ' + checks.r3Total + ' 個');
    if (!checks.r3.stats) problems.push('診所冇統計');
    if (checks.r3.overflowX) problems.push('診所卡片橫向溢出');
    if (!checks.r3.inside) problems.push('診所卡片超出畫面');
    if (checks.r3.smallFonts.length) problems.push('診所有字細過 17px：' + checks.r3.smallFonts.join(', '));
    if (!/Why it fails/.test(modal.textContent)) problems.push('診所冇解「為何行不通」');
    document.getElementById('misCloseBtn').click();
    await sleep(400);

    // A hit must be recorded only when the trap option is picked. Drive the real
    // path end to end: answer the first two steps, click the trap on the third,
    // and confirm both the repair card and the clinic pick it up.
    const c0 = B.COMP.nacl;
    const naclNode = (B.NODES || []).find((n) => n.compound === 'nacl');
    if (c0 && c0.trap && naclNode) {
      const before = B.mis.count();
      B.openDialog(naclNode);
      await sleep(700);
      /* The trap lives on one step of the chain, and the chain no longer
         starts with the element question: step 1 is the hands-on counting step,
         which has inputs rather than #dlgOpts. Walk forward one step at a time
         and stop as soon as the trap option is actually on screen, instead of
         assuming a fixed number of clicks. */
      const trapNeedle = c0.trap.en.slice(0, 22);
      const trapOn = () => [...document.querySelectorAll('#dlgOpts .opt')]
        .find((b) => b.textContent.includes(trapNeedle));
      const advance = () => {
        const next = [...document.querySelectorAll('#dialogFoot button, #dlgFoot button, .modalFoot button')]
          .find((b) => /Next question|Finish|Continue/i.test(b.textContent));
        if (next) next.click();
      };
      for (let guard = 0; guard < 8 && !trapOn(); guard++) {
        const lone = document.getElementById('pairLone');
        if (lone) {
          const pp = B.pairsFor ? B.pairsFor(c0) : null;
          if (pp) {
            lone.value = String(pp.lone);
            lone.dispatchEvent(new Event('input', { bubbles: true }));
            const bond = document.getElementById('pairBond');
            if (bond) {
              bond.value = String(pp.bond);
              bond.dispatchEvent(new Event('input', { bubbles: true }));
            }
            const go = document.getElementById('pairGo');
            if (go) go.click();
            await sleep(460);
          }
          advance();
          await sleep(460);
          continue;
        }
        const first = document.querySelector('#dlgOpts .opt');
        if (!first) break;
        first.click();
        await sleep(360);
        advance();
        await sleep(460);
      }
      const trapBtn = [...document.querySelectorAll('#dlgOpts .opt')]
        .find((b) => b.textContent.includes(c0.trap.en.slice(0, 22)));
      checks.r3TrapPicked = !!trapBtn;
      if (!trapBtn) {
        problems.push('第 ' + c0.trap.step + ' 步搵唔到迷思選項（distractor 冇出）');
      } else {
        trapBtn.click();
        await sleep(600);
        const repair = document.querySelector('.misconceptionRepair');
        checks.r3RepairShown = !!repair;
        checks.r3HitAfter = B.mis.count();
        checks.r3RepairNames = repair ? repair.textContent.includes(c0.trap.en.slice(0, 22)) : false;
        if (checks.r3HitAfter <= before) problems.push('揀中迷思選項後診所冇記錄');
        if (!repair) problems.push('揀中迷思選項後冇顯示錯誤觀念修正卡');
        if (repair && !checks.r3RepairNames) problems.push('修正卡冇寫出玩家揀咗邊個錯誤講法');
      }
      const closeDlg = document.getElementById('dlgCloseBtn');
      if (closeDlg) closeDlg.click();
      await sleep(400);
      B.mis.open();
      await sleep(500);
      checks.r3CaughtAfter = document.querySelectorAll('#misModal .misCard2.caught').length;
      if (!checks.r3CaughtAfter) problems.push('診所冇標記已命中嘅迷思');
      document.getElementById('misCloseBtn').click();
      await sleep(400);
    }

    // ---- R5: learning objectives ------------------------------------------
    B.showSummary();
    await sleep(900);
    const sum = document.getElementById('sumObjectives');
    checks.r5 = {
      exists: !!sum,
      rows: sum ? sum.querySelectorAll('.objRow').length : 0,
      untried: sum ? sum.querySelectorAll('.objRow.untried').length : 0,
      goals: sum ? sum.querySelectorAll('.objGoals li').length : 0,
      text: sum ? sum.textContent.replace(/\s+/g, ' ').trim().slice(0, 200) : '',
      smallFonts: tooSmall('#summaryModal.show *').slice(0, 6),
    };
    if (!sum) {
      problems.push('總結冇 #sumObjectives');
    } else {
      const sb = box(sum);
      const statBox = box(document.getElementById('sumStats'));
      checks.r5.aboveStats = sb.top < statBox.top;
      checks.r5.inside = sb.right <= window.innerWidth + 1 && sb.left >= -1;
      if (checks.r5.rows !== 5) problems.push('學習目標行數 ' + checks.r5.rows + '，應為 5');
      if (!checks.r5.aboveStats) problems.push('學習目標排喺統計之後');
      if (!checks.r5.inside) problems.push('學習目標超出畫面寬度');
      if (checks.r5.goals < 3) problems.push('課程目標少過三條');
      if (!checks.r5.untried) problems.push('未試過的步驟冇標示');
    }
    if (checks.r5.smallFonts.length) problems.push('總結有字細過 17px：' + checks.r5.smallFonts.join(', '));
    // The revision block must now name the misconception this session hit.
    const rev = document.getElementById('sumReview');
    checks.r5.revHasMis = rev ? /misconception/i.test(rev.textContent) : false;
    if (checks.r5.revHasMis === false) problems.push('溫習段冇點名今次撞到嘅迷思');

    checks.viewport = window.innerWidth + 'x' + window.innerHeight;
    checks.ok = problems.length === 0;
    checks.problems = problems;
    return checks;
  } catch (e) {
    return { ok: false, threw: String((e && e.stack) || e) };
  }
})()
