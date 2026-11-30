(async () => {
  const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
  for (let i = 0; i < 200 && !(window.__bq && window.__bq.COMP); i++) await sleep(100);
  const B = window.__bq;
  if (!B) return { err: 'no __bq' };

  const STRUCT = { lattice: 1, metallic: 1, simplemol: 1, giantcov: 1 };
  const chain = (c) => {
    const k = B.dialogKinds(c).slice();
    if (c.struct && STRUCT[c.struct] && k.indexOf('structure') < 0) k.push('structure');
    return k;
  };

  /* The nine main-line nodes are the ones every player must clear, so a missing
     misconception distractor there costs the most. */
  const mains = (B.NODES || []).filter((n) => n.main);
  const rows = mains.map((n) => {
    const c = B.COMP[n.compound];
    return {
      node: n.id,
      name: n.en || n.name,
      f: c ? c.f : '?',
      chain: c ? chain(c).join('>') : '?',
      trap: c && c.trap ? c.trap.step : 0,
    };
  });

  const totalTrap = Object.keys(B.COMP).filter((id) => B.COMP[id].trap).length;
  /* Which (kind, step) pairs are guarded by a distractor across the whole set. */
  const guard = {};
  for (const id of Object.keys(B.COMP)) {
    const c = B.COMP[id];
    if (!c.trap) continue;
    const k = chain(c)[c.trap.step - 1];
    guard[k] = (guard[k] || 0) + 1;
  }
  return { mainCount: mains.length, mains: rows, compoundsWithTrap: totalTrap, guardByStep: guard };
})();
