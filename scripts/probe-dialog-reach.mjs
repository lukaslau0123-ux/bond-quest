(async () => {
  const sleep = ms => new Promise(r => setTimeout(r, ms));
  let B = null;
  for (let i = 0; i < 200 && !(window.__bq && window.__bq.tut); i++) await sleep(100);
  B = window.__bq;
  if (!B) return { err: 'no __bq' };
  try {
    const start = document.getElementById('startBtn');
    if (start && document.getElementById('startScreen').classList.contains('show')) {
      start.click(); await sleep(2400); B.tut.skip(true); await sleep(300);
    }
    const c = B.COMP.nacl, nd = B.NODES.find(n => n.compound === 'nacl');
    B.openDialog(Object.assign({ pairs: c.pairs }, nd));
    await sleep(500);
    const line = document.getElementById('npcLine');
    const before = line.scrollTop;
    line.scrollTop = line.scrollHeight;          // prove the rest of the quote is reachable
    await sleep(120);
    const after = line.scrollTop;
    const reachable = after > before && Math.abs(after + line.clientHeight - line.scrollHeight) <= 2;
    line.scrollTop = 0;
    const body = document.querySelector('#dialogModal .modalBody');
    const scrollable = line.scrollHeight > line.clientHeight + 1;
    return {
      bodyClientH: body.clientHeight,
      quoteScrollable: scrollable,
      quoteReachable: reachable,
      scrollTopAfter: Math.round(after),
      quoteScrollH: line.scrollHeight,
      quoteClientH: line.clientHeight,
      stepOnOneLine: document.querySelector('.lessonObjective span').getClientRects().length === 1,
      // Un-clamped quotes are fully visible by definition, so only a clamped one
      // has to prove it scrolls to the end.
      ok: body.clientHeight > 200 && (!scrollable || reachable)
    };
  } catch (e) { return { err: String((e && e.stack) || e) }; }
})()
