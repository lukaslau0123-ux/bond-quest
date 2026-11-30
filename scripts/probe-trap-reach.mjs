(async () => {
  const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
  for (let i = 0; i < 200 && !(window.__bq && window.__bq.COMP); i++) await sleep(100);
  const B = window.__bq;
  if (!B) return { err: 'no __bq' };

  /* A misconception distractor only earns its place if its step exists in that
     compound's chain. dialogKinds() omits the pairs step for giant covalent
     structures and openDialog() adds the structure step on top, so a trap
     written for step 4 or 5 can become unreachable and silently never show. */
  const GIANT = ['diamond', 'graphite', 'c60'];
  const STRUCT = { lattice: 1, metallic: 1, simplemol: 1, giantcov: 1 };
  const dead = [], live = [];
  for (const id of Object.keys(B.COMP)) {
    const c = B.COMP[id];
    const kinds = B.dialogKinds(c).slice();
    /* mirror openDialog's extra step */
    if (c.struct && STRUCT[c.struct] && kinds.indexOf('structure') < 0) kinds.push('structure');
    if (!c.trap) continue;
    const at = c.trap.step;
    if (at < 1 || at > kinds.length) dead.push({ id, f: c.f, trapStep: at, chain: kinds.length, kinds });
    else live.push({ id, at, kind: kinds[at - 1] });
  }

  /* Also report which step each trap lands on, to see whether they all pile onto
     the bond question and leave LOOK/TRACE unguarded. */
  const byKind = {};
  for (const l of live) byKind[l.kind] = (byKind[l.kind] || 0) + 1;

  return {
    compounds: Object.keys(B.COMP).length,
    withTrap: dead.length + live.length,
    deadCount: dead.length,
    dead,
    trapsByKind: byKind,
    chainLens: [...new Set(Object.keys(B.COMP).map((id) => {
      const c = B.COMP[id];
      const k = B.dialogKinds(c).slice();
      if (c.struct && STRUCT[c.struct] && k.indexOf('structure') < 0) k.push('structure');
      return k.length;
    }))].sort(),
  };
})();
