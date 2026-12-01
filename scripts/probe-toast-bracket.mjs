/* Two complaints from the playtest, in one probe.

   1. "The same hint stacks until the screen is full." A toast repeated inside
      its own lifetime must refresh, not add a second line, and the stack must
      stay capped.
   2. "I never noticed the bracket button." It has to exist for an ionic board,
      sit under the diagram, be reachable while pairs are still incomplete, and
      actually turn the brackets on. */
(async () => {
  const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
  const out = { ok: true, problems: [], checks: {} };
  const bad = (m) => { out.ok = false; out.problems.push(m); };
  try {
    for (let i = 0; i < 200 && !(window.__bq && window.__bq.tut); i++) await sleep(100);
    const B = window.__bq;
    if (!B) return { err: 'no __bq' };
    const s = document.getElementById('startBtn'); if (s) s.click();
    await sleep(2400);
    if (B.tut.step() >= 1 && B.tut.step() < 6) { B.tut.skip(true); await sleep(900); }

    /* ---- 1. one line, however many times it is asked for ---- */
    const wrap = document.getElementById('toastWrap');
    const line = 'Unlock more characters at the shop or companion draw';
    for (let i = 0; i < 5; i++) B.toast(line);
    await sleep(120);
    const same = Array.from(wrap.querySelectorAll('.toast')).filter((t) => t.textContent.trim() === line);
    out.checks.afterFivePresses = same.length;
    if (same.length > 1) bad('the same hint still stacks: ' + same.length + ' copies');

    /* different lines are still allowed, but only a few */
    for (let i = 0; i < 8; i++) B.toast('step ' + i);
    await sleep(120);
    out.checks.stackCap = wrap.children.length;
    if (wrap.children.length > 3) bad('toast stack is not capped: ' + wrap.children.length);

    /* ---- 2. the bracket control ---- */
    const ionic = B.COMP.nacl ? 'nacl' : Object.keys(B.COMP)[0];
    let node = null;
    for (const n of B.NODES) if (n.type === 'chest' && B.DC[n.dc]) {
      const q = B.DC[n.dc];
      if (q.type === 'ionic') { node = n; break; }
    }
    if (!node) return Object.assign(out, { skipped: 'no ionic dot-cross node' });
    B.openDotCross(node);
    await sleep(600);

    const bar = document.getElementById('dcBracketBar');
    const btn = document.getElementById('dcBracketBtn');
    if (!btn) { bad('no bracket button on an ionic board'); return out; }
    if (!bar || !bar.querySelector('#dcBracketBtn')) bad('bracket button is not in the bar under the diagram');

    /* position: glued to the diagram and inside the first screen, not buried in
       the instruction strip above it */
    const stage = document.getElementById('dcStage').getBoundingClientRect();
    const bb = btn.getBoundingClientRect();
    out.checks.bracket = { top: Math.round(bb.top), bottom: Math.round(bb.bottom), stageTop: Math.round(stage.top), w: Math.round(bb.width), h: Math.round(bb.height), vh: window.innerHeight };
    if (Math.abs(bb.bottom - stage.top) > 14) bad('bracket button is not glued to the diagram');
    if (bb.bottom > window.innerHeight) bad('bracket button is below the fold');
    if (bb.height < 40) bad('bracket button is still a small control (' + Math.round(bb.height) + 'px)');
    if (btn.disabled) bad('bracket button is disabled before the pairs are filled, so it cannot be discovered');

    btn.click();
    await sleep(320);
    /* renderDC rebuilds the bar, so the element that carries the new state is a
       fresh node: re-query instead of reading the detached one. */
    const on = document.getElementById('dcBracketBtn').classList.contains('on');
    out.checks.bracketOn = on;
    if (!on) bad('pressing the bracket button did not turn the brackets on');
    return out;
  } catch (e) {
    return { err: String(e && e.stack || e) };
  }
})();
