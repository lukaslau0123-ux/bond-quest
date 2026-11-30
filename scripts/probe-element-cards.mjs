(async () => {
  const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
  const btn = document.getElementById('startBtn');
  for (let i = 0; i < 200 && !(window.__bq && window.__bq.tut); i++) await sleep(100);
  const B = window.__bq;
  if (!B) return { err: 'no __bq' };
  if (btn) btn.click();
  await sleep(2600);
  try { B.tut.skip(true); } catch (e) { }
  await sleep(400);

  /* The LOOK card must name the particles that are actually in the formula.
     A fallback that prints the whole formula with one class tag teaches the
     wrong picture, so compare the painted cards against the symbols parsed
     out of the formula itself. */
  const bad = [], ok = [];
  for (const id of Object.keys(B.COMP)) {
    const c = B.COMP[id];
    const node = (B.NODES || []).find((n) => n.compound === id) || { id: 'probe-' + id, compound: id };
    try { B.openDialog(node); } catch (e) { bad.push({ id, f: c.f, why: 'open threw: ' + e.message }); continue; }
    await sleep(120);
    const cards = Array.from(document.querySelectorAll('.elementCards > div'));
    const got = cards.map((d) => ({
      sym: (d.querySelector('b') || {}).textContent || '',
      cls: (d.querySelector('span') || {}).textContent || '',
    }));
    try { const cl = document.getElementById('dialogCloseBtn'); if (cl) cl.click(); } catch (e) { }
    await sleep(70);

    const want = [];
    for (const m of c.f.matchAll(/[A-Z][a-z]?/g)) if (!want.includes(m[0])) want.push(m[0]);
    const gotSyms = got.map((g) => g.sym);
    /* A few substances are named rather than formulated (diamond, graphite), so
       there is nothing to parse; the single chip is the correct rendering and
       only the class tag can be checked. */
    if (!want.length) {
      if (got.length !== 1 || !/METAL|NON-METAL/.test(got[0].cls)) bad.push({ id, f: c.f, why: 'named substance needs one classified chip', got });
      else ok.push(id);
    } else if (!(want.length === gotSyms.length && want.every((w) => gotSyms.includes(w)))) {
      bad.push({ id, f: c.f, want, got: gotSyms, cls: got.map((g) => g.cls) });
    } else if (got.some((g) => !/METAL|NON-METAL/.test(g.cls))) {
      bad.push({ id, f: c.f, why: 'class tag missing', got });
    } else {
      ok.push(id);
    }
  }
  return { total: Object.keys(B.COMP).length, okCount: ok.length, badCount: bad.length, bad };
})();
