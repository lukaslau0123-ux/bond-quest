/* The seven things a first-timer hit, checked from the player's side only.

   1. This browser refuses pointer lock. The banner must stop telling the player
      to move the mouse and name the drag route that actually works, with the
      degrees turned still reported.
   2. The chloride accounting must add up: an ion that gained an electron holds
      8, so the sentence cannot read "8 + 0 = 7".
   3. The first compound must be close enough to walk to in seconds.
   4. The misconception option must read as a full sentence and look different
      from the real answer next to it.
   5. The "what you learned" card must be one line per step, with the full
      reasoning one tap away.
   6. That card must carry the player on to the next compound by itself. */
(async () => {
  const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
  const out = { ok: true, problems: [], checks: {} };
  const bad = (m) => { out.ok = false; out.problems.push(m); };
  const $ = (id) => document.getElementById(id);
  const txt = (el) => (el ? (el.textContent || '').replace(/\s+/g, ' ').trim() : '');
  try {
    for (let i = 0; i < 200 && !(window.__bq && window.__bq.tut); i++) await sleep(100);
    const B = window.__bq;
    if (!B) return { err: 'no __bq' };
    const start = $('startBtn');
    if (!start) return { err: 'no start button' };
    start.click();
    for (let i = 0; i < 120 && B.tut.step() < 1; i++) await sleep(100);
    await sleep(400);

    /* ---- 3. how far the first compound is ---- */
    const n1 = B.NODES.find((n) => n.id === 'n1');
    const d1 = Math.hypot(n1.x, n1.z);
    out.checks.firstStopMetres = Math.round(d1 * 10) / 10;
    out.checks.firstStopSeconds = Math.round((d1 / 2.2) * 10) / 10;
    if (d1 > 20) bad('the first compound is ' + d1.toFixed(0) + ' m from spawn = ' + (d1 / 2.2).toFixed(0) + ' s of walking');

    /* ---- 1. the look instructions follow the browser ---- */
    B.tut.show(2);
    await sleep(500);
    out.checks.lookTextBefore = txt($('bigHint').querySelector('.bhText'));
    /* Play the part of a browser that refuses the capture. This is the same
       event Chrome fires when the permission is dismissed. */
    document.dispatchEvent(new Event('pointerlockerror'));
    await sleep(600);
    const lookText = txt($('bigHint').querySelector('.bhText'));
    const lookSub = txt($('bigHint').querySelector('.bhSub'));
    out.checks.lookState = window.__world.getLockState();
    out.checks.lookTextAfter = lookText;
    out.checks.lookSubAfter = lookSub;
    if (out.checks.lookState !== 'dragging') bad('a refused pointer lock did not switch the world to drag mode (state ' + out.checks.lookState + ')');
    if (!/DRAG/i.test(lookText)) bad('the banner still does not name dragging after the lock was refused: "' + lookText + '"');
    if (/MOVE THE MOUSE/i.test(lookText)) bad('the banner still tells the player to move the mouse after the lock was refused');
    if (!/drag/i.test(lookSub)) bad('the explanation under the banner never mentions dragging');
    /* The degrees turned must still be reported on this route. */
    B.tut.advance(2);
    await sleep(200);
    const live = $('bhLive');
    out.checks.liveReadout = live ? true : false;
    if (!live) bad('the turning step gives no live degrees readout, so dragging looks like it does nothing');

    /* ---- drive a real NaCl challenge on to the recap ---- */
    B.tut.skip(true);
    await sleep(800);
    B.openDialog(n1);
    await sleep(900);
    const lone = $('pairLone'), bond = $('pairBond');
    out.checks.step1IsPairs = !!lone;
    if (!lone) bad('the first step is not the electron-pair count');
    lone.value = '4';
    bond.value = '0';
    lone.dispatchEvent(new Event('input', { bubbles: true }));
    bond.dispatchEvent(new Event('input', { bubbles: true }));
    $('pairGo').click();
    await sleep(800);
    const fb1 = txt($('dlgFb'));
    out.checks.pairFeedback = fb1.slice(0, 400);
    /* ---- 2. the counting sentence has to add up ---- */
    if (/8 \+ 0 = 7/.test(fb1)) bad('the chloride accounting still says 8 + 0 = 7 on screen');
    if (!/8 \+ 0 = 8/.test(fb1)) bad('the chloride accounting no longer shows an 8-electron total: "' + fb1.slice(0, 200) + '"');
    if (!/gained/i.test(fb1)) bad('the counting explanation never says where the eighth electron came from');

    /* on to the bond question */
    const go2 = $('dialogGoBtn');
    if (go2) { go2.click(); await sleep(700); }
    /* ---- 4. the misconception option ---- */
    const opts = Array.from(document.querySelectorAll('#dlgOpts .opt'));
    out.checks.optionLabels = opts.map((o) => txt(o));
    const trapEl = opts.find((o) => o.classList.contains('optTrap'));
    if (!trapEl) bad('the misconception option is not marked, so it reads as another real answer');
    else {
      const claim = txt(trapEl);
      out.checks.trapOption = claim;
      out.checks.trapBadge = txt(trapEl.querySelector('.optBadge'));
      if (!trapEl.querySelector('.optBadge')) bad('the misconception option carries no label');
      if (/^Covalent\s*[—–-]/.test(claim)) bad('the misconception option still opens with a bare "Covalent —"');
      if (!/\b(because|so)\b/i.test(claim)) bad('the misconception option gives no reason, so it reads like a definition');
      const others = opts.filter((o) => o !== trapEl).map((o) => txt(o));
      if (others.some((o) => /^Covalent\b/i.test(o) && /^Covalent\b/i.test(claim))) {
        bad('the misconception option still starts with the same word as a real answer');
      }
    }

    /* answer the bond question correctly to reach the recap */
    const ionic = opts.find((o) => o.getAttribute('data-v') === String(n1 && 1)) ||
      opts.find((o) => /^Ionic bond$/i.test(txt(o)));
    if (ionic) { ionic.click(); await sleep(800); }
    const finish = $('dialogGoBtn');
    if (finish) { finish.click(); await sleep(1100); }

    /* ---- 5. the recap is compact and the detail is one tap away ---- */
    const body = $('dialogBody');
    const recapSteps = Array.from(body.querySelectorAll('.reasonRecap .recapStep p')).map((p) => txt(p));
    out.checks.recapLines = recapSteps.map((s) => s.length);
    if (!recapSteps.length) bad('the recap shows no per-step lines at all');
    recapSteps.forEach((s, i) => {
      if (s.length > 150) bad('recap step ' + (i + 1) + ' is ' + s.length + ' characters, not one line');
    });
    const more = body.querySelector('details.recapMore');
    out.checks.hasDetailFold = !!more;
    if (!more) bad('there is no "more detail" fold, so either the detail was lost or the wall is back');
    else {
      const sum = txt(more.querySelector('summary'));
      out.checks.detailSummary = sum;
      if (!/detail/i.test(sum)) bad('the fold does not say it holds the detail: "' + sum + '"');
    }
    /* the formula write-up must still exist somewhere for the poster */
    if (!/formula → element types/i.test(txt(body))) bad('the poster line disappeared with the trim');
    if (!/Electron accounting/i.test(txt(body))) bad('the full electron accounting disappeared with the trim');

    /* ---- 6. the card carries the player onward ---- */
    const nextBtn = $('recapNextBtn');
    out.checks.hasNextBtn = !!nextBtn;
    out.checks.nextLabel = txt(nextBtn);
    if (!nextBtn) bad('the recap has no "next compound" button, so the player has to go hunting again');
    else if (!/next compound|revision summary/i.test(txt(nextBtn))) bad('the forward button does not say where it goes: "' + txt(nextBtn) + '"');
    const r = nextBtn ? nextBtn.getBoundingClientRect() : null;
    if (r) {
      out.checks.nextSize = { w: Math.round(r.width), h: Math.round(r.height) };
      if (innerWidth <= 620 && r.height < 44) bad('the forward button is ' + Math.round(r.height) + 'px tall on a phone');
    }
  } catch (e) {
    out.ok = false;
    out.problems.push('threw: ' + (e && e.message));
  }
  return out;
})();
