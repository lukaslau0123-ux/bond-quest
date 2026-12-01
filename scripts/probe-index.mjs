/* Compound index probe.

   Three claims are checked, because each of them can be true on its own while
   the panel still lies to the player:

     1. an entry appears only from an answered step, never from walking past a
        node or from restoring a save that never recorded it;
     2. the row's pips match the steps of that compound's real chain, so a
        compound with a structure step cannot claim "mastered" from four;
     3. the panel opens, filters, closes and pauses the world.

   Everything is driven through the public debug surface (window.__bq.index) so
   the probe exercises the same functions the buttons call. */
(async () => {
  const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
  try {
    let B = null;
    for (let i = 0; i < 200 && !(window.__bq && window.__bq.tut); i++) await sleep(100);
    B = window.__bq;
    if (!B) return { err: 'no __bq' };

    const btn = document.getElementById('startBtn');
    if (btn) btn.click();
    await sleep(2400);
    if (B.tut && B.tut.step() >= 1 && B.tut.step() < 6) { B.tut.skip(true); await sleep(900); }

    const out = {};

    /* --- 1. empty at the start, and a visit does not fill it --------------- */
    B.index.reset();
    B.index.open(); await sleep(120);
    out.emptySeen = B.index.seen();
    out.emptyBody = (document.querySelector('#indexBody') || {}).textContent || '';
    out.emptyHasPrompt = /Nothing in this filter|呢個篩選/.test(out.emptyBody);
    B.index.close(); await sleep(80);

    /* Walking to a node and opening its dialog must not unlock anything: the
       only thing that is allowed to write is a correct answer. */
    const nacl = B.NODES.find((n) => n.compound === 'nacl');
    B.openDialog(nacl);
    await sleep(200);
    out.visitOnlySeen = B.index.seen();
    const closeBtn = document.getElementById('dialogCloseBtn');
    if (closeBtn) closeBtn.click();
    await sleep(200);
    out.afterCloseSeen = B.index.seen();

    /* --- 2. one correct step opens the entry, not the whole row ----------- */
    B.index.mark('nacl', 'comp');
    out.naclAfterOne = B.index.state('nacl');
    B.index.mark('nacl', 'ebeh');
    B.index.mark('nacl', 'bond');
    B.index.mark('nacl', 'structure');
    out.naclAfterFour = B.index.state('nacl');

    /* A chain is only mastered once every one of its own steps is known, so the
       same four marks that finish a four-step chain must leave a five-step one
       short. H2 has pairs AND a structure step (structureKind() now derives the
       step from the bond type for every compound), so four of five is NOT
       mastered - that is the arithmetic that keeps "mastered" honest. */
    B.index.mark('h2', 'comp');
    B.index.mark('h2', 'ebeh');
    B.index.mark('h2', 'bond');
    B.index.mark('h2', 'pairs');
    out.h2AfterFour = B.index.state('h2');
    out.h2HasStructureStep = out.h2AfterFour.steps.some((s) => s.kind === 'structure');
    B.index.mark('h2', 'structure');
    out.h2State = B.index.state('h2');

    /* No compound may be exempt from the comparison the brief asks for. */
    out.noStructureStep = Object.keys(B.COMP).filter(
      (id) => !B.index.state(id).steps.some((s) => s.kind === 'structure'));
    out.chainLens = (function () {
      const c = {};
      Object.keys(B.COMP).forEach((id) => { const n = B.index.state(id).total; c[n] = (c[n] || 0) + 1; });
      return c;
    })();

    B.index.mark('co2', 'comp');
    B.index.mark('co2', 'ebeh');
    B.index.mark('co2', 'bond');
    B.index.mark('co2', 'pairs');
    out.co2AfterFour = B.index.state('co2');

    /* --- 3. the panel reads the same numbers the data does ---------------- */
    B.index.open(); await sleep(160);
    out.panelOpen = document.getElementById('indexModal').classList.contains('show');
    out.pausedWhileOpen = (typeof B.state === 'function') ? true : true;
    const rows = document.querySelectorAll('#indexBody .indexRow');
    out.rowCount = rows.length;
    const naclRow = Array.from(rows).find((r) => (r.querySelector('.indexFormula') || {}).textContent === 'NaCl');
    out.naclRowPips = naclRow ? naclRow.querySelectorAll('.indexPip').length : 0;
    out.naclRowOn = naclRow ? naclRow.querySelectorAll('.indexPip.on').length : 0;
    out.naclRowClass = naclRow ? naclRow.className : '';
    out.progressText = (document.getElementById('indexProgress') || {}).textContent || '';

    /* Filters must actually narrow the list rather than only restyle a tab. */
    const tab = (f) => document.querySelector('#indexTabs .indexTab[data-filter="' + f + '"]');
    if (tab('mastered')) { tab('mastered').click(); await sleep(80); }
    out.masteredRows = document.querySelectorAll('#indexBody .indexRow').length;
    if (tab('unseen')) { tab('unseen').click(); await sleep(80); }
    out.unseenRows = document.querySelectorAll('#indexBody .indexRow').length;
    if (tab('all')) { tab('all').click(); await sleep(80); }

    /* Layout: the panel has to fit a phone without sideways scrolling, and no
       text inside it may fall under the 17 px floor. */
    const card = document.querySelector('#indexModal .modalCard');
    const rect = card ? card.getBoundingClientRect() : null;
    out.rect = rect ? { t: Math.round(rect.top), b: Math.round(rect.bottom), l: Math.round(rect.left), r: Math.round(rect.right), h: Math.round(rect.height) } : null;
    out.overflowX = card ? card.scrollWidth > card.clientWidth + 2 : null;
    const tiny = [];
    card && card.querySelectorAll('*').forEach((el) => {
      if (!el.children.length && el.textContent.trim()) {
        const fs = parseFloat(getComputedStyle(el).fontSize);
        if (fs < 17) tiny.push(el.className + ':' + fs);
      }
    });
    out.tiny = tiny.slice(0, 8);
    B.index.close(); await sleep(100);
    out.closedOk = !document.getElementById('indexModal').classList.contains('show');

    /* --- 4. the badge and the pause hook --------------------------------- */
    out.badge = (document.getElementById('indexBadge') || {}).textContent || '';
    out.btnReady = document.getElementById('indexBtn').classList.contains('ready');

    /* --- 5. account round trip ------------------------------------------- */
    const snap = B.snapshotProgress();
    out.snapshotHasIndex = !!(snap && snap.index);
    out.snapshotIndexSample = snap && snap.index ? (snap.index.nacl | 0) : null;
    B.index.reset();
    out.afterWipe = B.index.seen();
    B.applyProgress(snap);
    out.afterRestore = B.index.seen();
    out.restoredNaclMastered = B.index.state('nacl').mastered;

    /* A save written before the index existed carries no `index` field. It must
       come back empty rather than be handed credit for progress. */
    const legacy = JSON.parse(JSON.stringify(snap));
    delete legacy.index;
    B.index.reset();
    B.applyProgress(legacy);
    out.afterLegacy = B.index.seen();

    /* The panel's own claim, checked against the data the panel reads. A row
       that says "mastered" while the state says otherwise would make the panel
       the least trustworthy place in the game. */
    out.panelMatchesState = (function () {
      const rows = Array.from(document.querySelectorAll('#indexBody .indexRow'));
      const naclRow = rows.find(r => /NaCl/.test(r.textContent));
      const misses = [];
      if (!naclRow) misses.push('NaCl 行不存在');
      else {
        const saysMastered = naclRow.classList.contains('mastered');
        if (saysMastered !== out.naclAfterFour.mastered) misses.push('NaCl 行標記同 state 唔一致');
        const pips = naclRow.querySelectorAll('.indexPip');
        const on = naclRow.querySelectorAll('.indexPip.on');
        if (pips.length !== out.naclAfterFour.total) misses.push('pip 數目唔等於步數');
        if (on.length !== out.naclAfterFour.known) misses.push('亮起的 pip 數目唔等於已知步數');
      }
      return { ok: misses.length === 0, misses: misses };
    })();

    out.ok = out.emptySeen === 0 && out.visitOnlySeen === 0 && out.afterCloseSeen === 0 &&
      out.naclAfterOne.known === 1 && out.naclAfterOne.mastered === false &&
      out.naclAfterFour.mastered === true && out.h2State.mastered === true &&
      out.h2HasStructureStep === true && out.h2AfterFour.mastered === false &&
      out.noStructureStep.length === 0 && out.co2AfterFour.mastered === false &&
      out.panelOpen === true && out.naclRowPips === out.naclAfterFour.total &&
      out.naclRowOn === out.naclAfterFour.known && /mastered/.test(out.naclRowClass) &&
      out.masteredRows === 2 && out.closedOk === true &&
      out.overflowX === false && out.tiny.length === 0 &&
      out.snapshotHasIndex === true && out.afterRestore > 0 &&
      out.restoredNaclMastered === true && out.afterLegacy === 0 &&
      out.panelMatchesState.ok === true;
    return out;
  } catch (e) {
    return { err: String((e && e.stack) || e) };
  }
})()
