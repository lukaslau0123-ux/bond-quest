/* Opens the counting step and stops there, so a screenshot can be taken of the
   two boxes after a stray "e" has been pressed at them. */
(async () => {
  const $ = (id) => document.getElementById(id);
  const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
  const bq = window.__bq;
  const start = $('startBtn');
  if (start) { start.click(); await sleep(900); }
  const node = bq.NODES.find((n) => n.compound && bq.pairsFor(bq.COMP[n.compound]));
  bq.openDialog(node);
  await sleep(500);
  for (let i = 0; i < 8 && !$('pairLone'); i++) {
    const btn = document.querySelector('#dialogActions .footPrimary') || document.querySelector('#dialogActions button');
    if (!btn) break;
    btn.click();
    await sleep(350);
  }
  const lone = $('pairLone');
  if (!lone) return { ok: false, why: 'step never opened' };
  lone.focus();
  lone.value = '0';
  for (const k of ['e', 'E', 'e']) {
    const down = new KeyboardEvent('keydown', { key: k, bubbles: true, cancelable: true });
    if (lone.dispatchEvent(down)) { lone.value += k; lone.dispatchEvent(new Event('input', { bubbles: true })); }
  }
  await sleep(150);
  return {
    ok: lone.value === '0' && !(lone.validity && lone.validity.badInput),
    shown: lone.value,
    type: lone.type,
    badInput: !!(lone.validity && lone.validity.badInput),
  };
})();
