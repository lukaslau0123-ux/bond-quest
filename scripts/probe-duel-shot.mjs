(async () => {
  const sleep = ms => new Promise(r => setTimeout(r, ms));
  let B = null;
  for (let i = 0; i < 200 && !(window.__bq && window.__bq.tut); i++) await sleep(100);
  B = window.__bq;
  if (!B) return { err: 'no __bq' };
  try {
    // The start screen sits above every modal, so a screenshot taken without
    // pressing Start shows the title card instead of the dialog. Go through
    // the real entry point, then clear the training banner so the shot is the
    // challenge screen the player actually answers on.
    const start = document.getElementById('startBtn');
    if (start && document.getElementById('startScreen').classList.contains('show')) {
      start.click();
      await sleep(2400);
      B.tut.skip(true);
      await sleep(300);
    }
    const id = location.hash ? location.hash.slice(1) : 'nacl';
    const c = B.COMP[id];
    const nd = B.NODES.find(n => n.compound === id);
    B.openDialog(Object.assign({ pairs: c.pairs }, nd || { id: 'p-' + id, compound: id, en: c.f, zh: c.zh }));
    await sleep(500);
    const opts = Array.from(document.querySelectorAll('#dlgOpts .opt'));
    const t = opts.find(b => Number(b.dataset.v) === c.comp) || opts[0];
    if (t) t.click();
    await sleep(450);
    const bar = document.getElementById('duelBar');
    const r = bar ? bar.getBoundingClientRect() : null;
    const body = document.querySelector('#dialogModal .modalBody');
    const card = document.querySelector('#dialogModal .modalCard');
    return {
      id, step: (document.querySelector('.lessonObjective span') || {}).textContent,
      bar: r ? { t: Math.round(r.top), b: Math.round(r.bottom), h: Math.round(r.height), w: Math.round(r.width) } : null,
      hp: (document.getElementById('duelHp') || {}).textContent,
      state: bar ? (bar.querySelector('.duelState') || {}).textContent : null,
      bodyScrollH: body ? body.scrollHeight : null,
      bodyClientH: body ? body.clientHeight : null,
      cardH: card ? Math.round(card.getBoundingClientRect().height) : null,
      cardTop: card ? Math.round(card.getBoundingClientRect().top) : null,
      cardBottom: card ? Math.round(card.getBoundingClientRect().bottom) : null,
      vh: innerHeight
    };
  } catch (e) { return { err: String((e && e.stack) || e) }; }
})()
