/* "Take me there" (objective teleport), played as a beginner.

   The lesson is meant to fit in six to ten minutes, but nine stations meant
   nine walks - my own first run spent most of its time walking, getting lost
   and pressing E at the wrong thing. This probe checks the fix from the
   player's side, not the source:

   1. while a training step is running, the control is off (steps 1-3 teach
      walking and turning, so teleporting through them would skip the lesson);
   2. after the lesson, pressing it lands the player within interact range of
      the tracked objective, already facing it, with the E prompt up;
   3. pressing G does the same from the keyboard;
   4. the panel states the time budget in minutes, so 6-10 minutes is visible
      rather than implied;
   5. the control is a real thumb target on a 360-wide phone. */
(async () => {
  const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
  const out = { ok: true, problems: [], checks: {} };
  const bad = (m) => { out.ok = false; out.problems.push(m); };
  const $ = (id) => document.getElementById(id);
  const distNow = () => {
    const t = ($('qpDist').textContent || '').trim();
    const m = /(\d+)/.exec(t);
    return m ? Number(m[1]) : null;
  };
  try {
    for (let i = 0; i < 200 && !(window.__bq && window.__bq.tut); i++) await sleep(100);
    const B = window.__bq;
    if (!B) return { err: 'no __bq' };

    const start = $('startBtn');
    if (!start) return { err: 'no start button' };
    start.click();
    /* This probe used to sleep a flat 2.2 s and then read `disabled`. On a slow
       machine - and headless Chrome runs the whole loop at a few frames per
       second - the training banner had not painted yet at that moment, so
       tutStep was still 0, goBlockedReason() correctly returned '' and the
       button was legitimately enabled. The probe then reported a real-looking
       bug ("the button is live during training step 1") that was only its own
       impatience. A first-time player sees the banner disabled, as intended.
       Wait for the banner to actually be on screen and for tutStep to be a
       training step before judging the button. */
    const bannerUp = () => {
      const bh = $('bigHint');
      if (!bh || !bh.classList.contains('show')) return false;
      const st = window.__bq.tut.step();
      return st >= 1 && st < 6;
    };
    for (let i = 0; i < 150 && !bannerUp(); i++) await sleep(100);
    await sleep(350);
    out.checks.bannerUp = bannerUp();

    const go = $('qpGoBtn');
    if (!go) { bad('no "Take me there" button in the objective card'); return out; }

    /* ---- 1. off while the lesson is teaching the body ---- */
    const step = B.tut.step();
    out.checks.tutorialStep = step;
    if (step >= 1 && step < 6) {
      if (!go.disabled) bad('the button is live during training step ' + step + ', so the walking lesson can be skipped');
      /* The card must also say WHY it is off; a dead button with no reason
         reads as a bug to a player too, not just to this probe. */
      const why = (go.getAttribute('title') || '').trim();
      out.checks.blockedReason = why;
      if (!why) bad('the button is off during training but the card gives no reason');
    } else {
      out.checks.tutorialStepNote = 'no training banner was on screen when this run started; the disabled check was skipped rather than guessed';
    }

    if (B.tut.step() >= 1 && B.tut.step() < 6) { B.tut.skip(true); await sleep(900); }
    await sleep(600);
    out.checks.enabledAfterLesson = !go.disabled;
    if (go.disabled) bad('the button is still disabled after the lesson: ' + go.title);

    /* ---- 4. the budget, in minutes ---- */
    const eta = ($('qpEta').textContent || '').trim();
    out.checks.eta = eta;
    if (!/\d/.test(eta) || !/min/i.test(eta)) bad('the card does not state a time budget in minutes: "' + eta + '"');

    /* ---- 5. hit area ---- */
    const r = go.getBoundingClientRect();
    out.checks.button = { w: Math.round(r.width), h: Math.round(r.height), top: Math.round(r.top), bottom: Math.round(r.bottom), vw: innerWidth, vh: innerHeight };
    if (r.height < 38) bad('the button is ' + Math.round(r.height) + 'px tall, under a thumb target');
    if (r.width < 120) bad('the button is only ' + Math.round(r.width) + 'px wide');
    if (r.right > innerWidth + 1 || r.left < -1) bad('the button is outside the viewport horizontally');
    /* On a phone the card scrolls inside its own band; the button is sticky so
       it must sit inside that band, not below the fold of the whole page. */
    const band = go.closest('#questPanel');
    if (band) {
      const br = band.getBoundingClientRect();
      out.checks.panelBand = { top: Math.round(br.top), bottom: Math.round(br.bottom) };
      if (r.bottom > Math.min(br.bottom, innerHeight) + 1) {
        bad('the button sits at y=' + Math.round(r.bottom) + ', below the panel\'s visible band (' + Math.round(br.bottom) + ')');
      }
    } else if (r.bottom > innerHeight) {
      bad('the button is below the fold on first sight');
    }

    /* ---- 2. it actually carries the player to the objective ---- */
    const before = distNow();
    out.checks.distanceBefore = before;
    if (before === null || before < 15) bad('the objective starts ' + before + ' m away, so this probe cannot tell a teleport from a nudge');

    go.click();
    await sleep(1500);
    const after = distNow();
    out.checks.distanceAfter = after;
    if (after === null) bad('no distance reading after the teleport');
    else if (after > 6) bad('still ' + after + ' m from the objective after "Take me there"');

    const prompt = ($('prompt') ? $('prompt').textContent : '').replace(/\s+/g, ' ').trim();
    const promptShown = $('prompt') ? getComputedStyle($('prompt')).display !== 'none' : false;
    out.checks.prompt = { text: prompt, shown: promptShown };
    if (!promptShown) bad('arrived, but the "press E" prompt is not showing, so the next action is invisible');

    const toastText = ($('toastWrap') ? $('toastWrap').textContent : '').replace(/\s+/g, ' ').trim();
    out.checks.toast = toastText.slice(0, 120);
    if (!/press E/i.test(toastText)) bad('no arrival message naming the next key: "' + toastText.slice(0, 90) + '"');

    /* the ride must not leave fast travel jammed: a second press has to work */
    if (go.disabled) bad('the button is disabled after one use (tpBusy not cleared)');

    /* ---- 3. keyboard path ---- */
    window.dispatchEvent(new KeyboardEvent('keydown', { key: 'g', bubbles: true }));
    await sleep(1400);
    const afterKey = distNow();
    out.checks.distanceAfterKey = afterKey;
    if (afterKey === null || afterKey > 6) bad('G did not carry the player to the objective (' + afterKey + ' m)');

    /* ---- the player is looking at the objective, not away from it ---- */
    const arrow = $('qpArrow');
    if (arrow) {
      const deg = Math.abs(Number((/rotate\(([-\d.]+)deg\)/.exec(arrow.style.transform) || [0, 999])[1]));
      out.checks.arrowDeg = Math.round(deg);
      if (deg > 60) bad('the arrow points ' + Math.round(deg) + '° off after arrival, so the player faces away from the objective');
    }
  } catch (e) {
    return { err: String(e && e.stack || e), ...out };
  }
  return out;
})();
