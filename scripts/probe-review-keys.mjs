/* End-to-end keyboard path through the drill.
   Synthetic KeyboardEvents cannot reproduce a browser default action, so
   "Enter submits the focused option" is checked structurally (the option really
   holds DOM focus, so a native Enter fires its click) and then the click is
   performed to prove that clicking it does record an answer. Advancing past the
   feedback IS handled by the game's own keydown listener, so that step is driven
   with a real synthetic Enter and must work on its own. */
(async () => {
  const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
  const key = (k) => window.dispatchEvent(new KeyboardEvent('keydown', { key: k, bubbles: true, cancelable: true }));
  try {
    for (let i = 0; i < 200 && !(window.__bq && window.__bq.tut); i++) await sleep(100);
    const B = window.__bq;
    const s = document.getElementById('startBtn'); if (s) s.click();
    await sleep(2400);
    if (B.tut.step() >= 1 && B.tut.step() < 6) { B.tut.skip(true); await sleep(800); }

    const out = { steps: [], problems: [] };
    B.review.reset();
    B.review.add('nacl', 'comp');
    B.review.add('h2', 'bond');
    B.review.open();
    await sleep(700);

    key('Enter');
    await sleep(700);
    const run = B.review.run();
    out.steps.push({ act: 'enter-starts', running: !!(run && run.items) });
    if (!run || !run.items) { out.problems.push('Enter did not start the drill'); out.ok = false; return out; }

    const focusOf = () => {
      const list = Array.prototype.slice.call(document.querySelectorAll('#reviewOpts .opt'));
      const i = list.findIndex((b) => b.classList.contains('kbdFocus'));
      const ae = document.activeElement;
      const aeIsOption = !!(ae && ae.classList && ae.classList.contains('opt') && ae.closest('#reviewOpts'));
      return { index: i, activeIsOption: aeIsOption, activeTag: ae ? ae.tagName : null };
    };
    const f0 = focusOf();
    key('ArrowDown');
    await sleep(160);
    const f1 = focusOf();
    key('ArrowUp');
    await sleep(160);
    const f2 = focusOf();
    out.steps.push({ act: 'arrows', start: f0.index, afterDown: f1.index, afterUp: f2.index, domFocusOnOption: f0.activeIsOption && f1.activeIsOption });
    if (f0.index < 0) out.problems.push('no option is highlighted when the question opens');
    if (f1.index === f0.index) out.problems.push('ArrowDown does not move the highlight');
    if (f2.index !== f0.index) out.problems.push('ArrowUp does not return to the first option');
    /* Native Enter only activates a button that actually holds DOM focus. */
    if (!f0.activeIsOption) out.problems.push('the highlighted option does not hold DOM focus, so native Enter would not activate it');

    /* Perform what native Enter would do: click the focused option. */
    const focused = document.activeElement;
    if (focused && focused.classList.contains('opt')) focused.click();
    await sleep(500);
    const fb = document.querySelector('#reviewBody .answerFeedback');
    const runAfter = B.review.run();
    out.steps.push({ act: 'submit', feedback: !!fb, recorded: !!(runAfter && runAfter.last) });
    if (!fb) out.problems.push('clicking the focused option does not show feedback');
    if (!runAfter || !runAfter.last) out.problems.push('the answer was not recorded');

    /* Advancing IS handled by the game's keydown listener. */
    const idxBefore = runAfter.index;
    key('Enter');
    await sleep(600);
    const runNext = B.review.run();
    out.steps.push({ act: 'enter-advances', before: idxBefore, after: runNext ? runNext.index : null, cleared: !!(runNext && !runNext.last) });
    if (!runNext) out.problems.push('the run was lost after advancing');
    else if (runNext.index === idxBefore && runNext.last) out.problems.push('Enter does not advance past the feedback');

    const optsNow = document.querySelectorAll('#reviewOpts .opt').length;
    const focusNow = focusOf();
    out.steps.push({ act: 'second-question', options: optsNow, highlighted: focusNow.index, domFocus: focusNow.activeIsOption });
    if (optsNow && focusNow.index < 0) out.problems.push('the next question opens with nothing highlighted');

    /* Escape closes the panel and unpauses the world. */
    key('Escape');
    await sleep(500);
    const st = B.getState();
    out.steps.push({ act: 'escape', open: document.getElementById('reviewModal').classList.contains('show'), paused: st.paused });
    if (document.getElementById('reviewModal').classList.contains('show')) out.problems.push('Escape does not close the drill');
    if (st.paused) out.problems.push('Escape leaves the world paused');

    out.ok = out.problems.length === 0;
    return out;
  } catch (e) { return { err: String((e && e.stack) || e) }; }
})()
