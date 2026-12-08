/* The bond question hides two of its four answers below the fold because the
   head (avatar, chapter, story paragraph, GOAL, NEXT) takes 273px of an 846px
   card and never scrolls. Reports the budget for every step of one compound so
   the fix can be judged per step, not just on the step that happened to fail. */
(async () => {
  const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
  const $ = (id) => document.getElementById(id);
  const out = { ok: true, problems: [], steps: [] };
  const h = (el) => (el ? Math.round(el.getBoundingClientRect().height) : null);
  /* .mo-rise enters with translateY(14px) over .55s, and a transform counts
     toward scrollable overflow - so measuring mid-animation reported the body
     as 10-14px over the fold on a layout that actually fits. Wait for every
     running animation to finish before believing a height. */
  const settle = async (capMs = 2500) => {
    const t0 = Date.now();
    while (Date.now() - t0 < capMs) {
      const running = document.getAnimations().filter((a) => a.playState === 'running');
      if (!running.length) return true;
      await sleep(80);
    }
    return false;
  };
  const snap = (label) => {
    const mb = document.querySelector('#dialogModal .modalBody');
    const head = document.querySelector('#dialogModal .modalHead');
    const opts = Array.from(document.querySelectorAll('#dlgOpts .opt'));
    const mbBox = mb.getBoundingClientRect();
    const cut = opts.filter((o) => {
      const r = o.getBoundingClientRect();
      return Math.max(0, Math.min(r.bottom, mbBox.bottom) - Math.max(r.top, mbBox.top)) < r.height - 1;
    }).length;
    out.steps.push({
      label,
      head: h(head),
      say: h(document.querySelector('#npcScript .npcSay')),
      goal: h(document.querySelector('#npcScript .npcGoal')),
      next: h(document.querySelector('#npcScript .npcNext')),
      script: h($('npcScript')),
      stepDots: h($('stepDots')),
      body: h(mb),
      bodyScroll: mb.scrollHeight,
      hidden: mb.scrollHeight - mb.clientHeight,
      optCount: opts.length,
      optCut: cut,
      inputs: document.querySelectorAll('#dialogBody input').length,
    });
  };
  try {
    const B = window.__bq;
    $('startBtn').click();
    await sleep(2600);
    B.tut.skip(true);
    await sleep(900);
    B.openDialog(B.NODES.find((n) => n.id === 'n1'));
    await sleep(900);
    await settle();
    snap('step1-pairs');
    const p = B.chem.pairAnswer();
    $('pairLone').value = String(p.lone); $('pairBond').value = String(p.bond);
    $('pairLone').dispatchEvent(new Event('input', { bubbles: true }));
    $('pairBond').dispatchEvent(new Event('input', { bubbles: true }));
    $('pairGo').click();
    await sleep(900);
    await settle();
    const next = Array.from(document.querySelectorAll('#dialogActions button')).find((b) => !b.disabled);
    if (next) next.click();
    await sleep(1000);
    await settle();
    snap('step2-bond');
    const bad = out.steps.filter((s) => s.optCut > 0 || s.hidden > 2);
    bad.forEach((s) => out.problems.push(s.label + ': ' + s.hidden + 'px hidden, ' + s.optCut + ' options cut'));
    if (bad.length) out.ok = false;
  } catch (e) {
    out.err = String((e && e.stack) || e);
    out.ok = false;
  }
  return out;
})();
