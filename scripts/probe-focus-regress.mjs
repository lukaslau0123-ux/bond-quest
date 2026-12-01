/* The observer must not fight the panels that already manage their own focus:
   the dialog focuses its first option, the dot-cross board its own grid, and the
   start screen is not a .modal at all. If the generic pass overrides those, the
   keyboard answer flow regresses - so check each one still lands where it should. */
(async () => {
  const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
  try {
    const out = { problems: [] };
    const where = () => {
      const a = document.activeElement;
      if (!a || a === document.body) return 'BODY';
      return (a.id ? '#' + a.id : a.tagName) + (a.className && typeof a.className === 'string' ? '.' + a.className.split(' ').slice(0, 2).join('.') : '');
    };
    for (let i = 0; i < 200 && !(window.__bq && window.__bq.tut); i++) await sleep(100);
    const B = window.__bq;

    /* Start screen: the button the player must press. */
    out.startScreen = { active: where(), heroVisible: !!document.getElementById('startBtn') };
    const s = document.getElementById('startBtn'); if (s) s.click();
    await sleep(2400);
    if (B.tut.step() >= 1 && B.tut.step() < 6) { B.tut.skip(true); await sleep(800); }

    /* Dialog: the first option must hold focus, not the Close button. */
    const c = B.COMP.nacl;
    const node = B.NODES.find((n) => n.compound === 'nacl') || { id: 'p-nacl', compound: 'nacl' };
    B.openDialog(Object.assign({}, node));
    await sleep(700);
    const firstOpt = document.querySelector('#dlgOpts .opt');
    out.dialog = {
      active: where(),
      activeIsOption: !!(document.activeElement && document.activeElement.classList && document.activeElement.classList.contains('opt')),
      firstOptHasKbdFocus: !!(firstOpt && firstOpt.classList.contains('kbdFocus'))
    };
    if (!out.dialog.activeIsOption) out.problems.push('dialog: focus is not on an answer option');

    /* Arrow keys still move the dialog highlight with the observer installed. */
    window.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowDown', bubbles: true, cancelable: true }));
    await sleep(200);
    const second = document.querySelectorAll('#dlgOpts .opt')[1];
    out.dialog.arrowMoved = !!(second && second.classList.contains('kbdFocus'));
    if (!out.dialog.arrowMoved) out.problems.push('dialog: ArrowDown no longer moves the highlight');
    document.getElementById('dialogCloseBtn').click();
    await sleep(600);

    /* Dot-cross board: its own grid owns focus. */
    const dcNode = B.NODES.find((n) => n.type === 'chest' && n.compound) || null;
    if (dcNode && B.openDotCross) {
      B.openDotCross(dcNode);
      await sleep(800);
      const dc = document.getElementById('dotcrossModal');
      out.dotcross = { shown: dc.classList.contains('show'), activeInside: dc.contains(document.activeElement), active: where() };
      if (out.dotcross.shown && !out.dotcross.activeInside) out.problems.push('dot-cross: focus is not inside the board');
      const cb = document.getElementById('dcCloseBtn') || document.getElementById('dotcrossCloseBtn');
      if (cb) cb.click();
      await sleep(500);
    }

    /* Closing a panel returns focus to the control that opened it. */
    const helpBtn = document.getElementById('helpBtn');
    if (helpBtn) {
      if (document.activeElement && document.activeElement.blur) document.activeElement.blur();
      helpBtn.focus();
      helpBtn.click();
      await sleep(700);
      const inHelp = document.getElementById('helpModal').contains(document.activeElement);
      document.getElementById('helpCloseBtn').click();
      await sleep(600);
      out.restore = { inHelpOnOpen: inHelp, backTo: where(), returned: document.activeElement === helpBtn };
      if (!inHelp) out.problems.push('help: focus did not enter the panel');
      if (document.activeElement !== helpBtn) out.problems.push('help: focus did not return to the button that opened it');
    }

    out.ok = out.problems.length === 0;
    return out;
  } catch (e) { return { err: String((e && e.stack) || e) }; }
})()
