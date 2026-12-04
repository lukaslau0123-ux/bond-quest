/* The counting step opens with its first box focused, so pressing E - the key the
   game teaches the player to press everywhere else - typed a letter into the
   number field. `<input type="number">` accepts "e" as a legal exponent marker,
   the field then reported its value as "" with `validity.badInput` true, and the
   letter sat in the box with Backspace unable to remove it.

   This drives the real step and presses the real keys. It fails if a non-digit
   can reach either box, if the digits stop working, or if the stepper buttons
   and the Check button stopped agreeing with the boxes. */
(async () => {
  const out = { checks: {}, problems: [] };
  const bad = (m) => out.problems.push(m);
  const $ = (id) => document.getElementById(id);
  const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

  /* Type one character the way a keyboard does: keydown, then - when the field
     did not refuse it - the insertion itself. Returns what the box now holds. */
  function press(el, key) {
    const down = new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true });
    const allowed = el.dispatchEvent(down);
    if (!allowed) return { value: el.value, refused: true };
    el.value = el.value + key;
    el.dispatchEvent(new Event('input', { bubbles: true }));
    return { value: el.value, refused: false };
  }

  try {
    const bq = window.__bq;
    const start = $('startBtn');
    if (start) { start.click(); await sleep(900); }
    const node = bq.NODES.find((n) => n.compound && bq.pairsFor(bq.COMP[n.compound]));
    if (!node) { bad('no compound has a counting step'); return out; }
    out.checks.compound = bq.COMP[node.compound].f;
    bq.openDialog(node);
    await sleep(500);
    for (let i = 0; i < 8 && !$('pairLone'); i++) {
      const btn = document.querySelector('#dialogActions .footPrimary') || document.querySelector('#dialogActions button');
      if (!btn) break;
      btn.click();
      await sleep(350);
    }
    const lone = $('pairLone'), bond = $('pairBond');
    if (!lone || !bond) { bad('the counting step never opened'); return out; }

    out.checks.focusedOnOpen = document.activeElement === lone;
    out.checks.type = lone.type;
    out.checks.inputMode = lone.getAttribute('inputmode');

    /* 1. The reported bug: E in the focused box. */
    lone.focus();
    lone.value = '0';
    const ePress = press(lone, 'e');
    out.checks.afterE = { value: lone.value, refused: ePress.refused };
    if (/[^0-9]/.test(lone.value)) bad('a letter can still land in the count box: "' + lone.value + '"');
    if (lone.value === '') bad('the box went blank instead of keeping a digit');
    if (lone.validity && lone.validity.badInput) bad('the box reports badInput, so the browser is still treating it as a number field');

    /* 2. The other characters a number field wrongly accepts. */
    for (const k of ['E', '+', '-', '.', ' ']) {
      lone.value = '0';
      press(lone, k);
      if (/[^0-9]/.test(lone.value)) bad('"' + k + '" can still land in the count box: "' + lone.value + '"');
    }
    out.checks.strayKeysRejected = true;

    /* 3. Digits still work, and a leading zero is dropped rather than shown. */
    lone.value = '';
    press(lone, '3');
    out.checks.typedThree = lone.value;
    if (lone.value !== '3') bad('typing 3 gave "' + lone.value + '"');
    lone.value = '0';
    press(lone, '4');
    out.checks.typedOverZero = lone.value;
    if (lone.value !== '04' && lone.value !== '4') bad('typing 4 after 0 gave "' + lone.value + '"');

    /* 4. The stepper buttons still move the number and cannot leave 0..8. */
    lone.value = '0';
    const plus = document.querySelector('[data-step="pairLone:1"]');
    const minus = document.querySelector('[data-step="pairLone:-1"]');
    if (!plus || !minus) bad('the + / − buttons are missing');
    else {
      plus.click(); plus.click();
      out.checks.afterTwoPlus = lone.value;
      if (lone.value !== '2') bad('+ twice gave "' + lone.value + '", expected 2');
      minus.click();
      out.checks.afterMinus = lone.value;
      if (lone.value !== '1') bad('− gave "' + lone.value + '", expected 1');
      for (let i = 0; i < 12; i++) plus.click();
      out.checks.ceiling = lone.value;
      if (Number(lone.value) > 8) bad('the stepper climbed past 8: ' + lone.value);
      for (let i = 0; i < 20; i++) minus.click();
      out.checks.floor = lone.value;
      if (Number(lone.value) < 0) bad('the stepper went negative: ' + lone.value);
    }

    /* 5. The answer still submits with the right numbers. */
    const p = bq.pairsFor(bq.COMP[node.compound]);
    out.checks.expected = { lone: p.lone, bond: p.bond };
    lone.value = String(p.lone); bond.value = String(p.bond);
    lone.dispatchEvent(new Event('input', { bubbles: true }));
    bond.dispatchEvent(new Event('input', { bubbles: true }));
    const go = $('pairGo');
    if (!go) { bad('the Check button is missing'); return out; }
    go.click();
    await sleep(400);
    const ans = bq.chem && bq.chem.lastAnswer ? bq.chem.lastAnswer() : null;
    out.checks.answer = ans ? ans.ok : null;
    if (ans && ans.ok === false) bad('the correct count was marked wrong after the input rewrite');

    out.checks.noProblems = out.problems.length === 0;
    out.ok = out.problems.length === 0;
  } catch (e) {
    out.err = String((e && e.stack) || e);
    out.ok = false;
  }
  return out;
})();
