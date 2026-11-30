(async () => {
  const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
  for (let i = 0; i < 200 && !(window.__bq && window.__bq.COMP); i++) await sleep(100);
  const B = window.__bq;
  if (!B) return { err: 'no __bq' };

  /* Cross-check the tables against each other rather than against my opinion:
     the pair-summary on a compound and the bond-by-bond molecule spec are
     written separately, so a disagreement is a real defect. */
  const MOL = {
    h2: ['H', 1], o2: ['O', 2], n2: ['N', 3],
    cl2: ['Cl', 1], br2: ['Br', 1], i2: ['I', 1],
    h2o: ['O', 2], co2: ['C', 4], ch4: ['C', 4],
    hcl: ['Cl', 1], hf: ['F', 1], hbr: ['Br', 1], hi: ['I', 1],
    nh3: ['N', 3], ph3: ['P', 3],
    bf3: ['B', 3], bcl3: ['B', 3], bh3: ['B', 3],
    h2s: ['S', 2], h2o2: ['O', 2], c2h6: ['C', 4], c2h4: ['C', 4],
    /* SO2 expands the octet on S: one lone pair plus two double bonds. */
    so2: ['S', 4],
  };

  const problems = [];
  const ids = Object.keys(B.COMP);
  for (const id of ids) {
    const c = B.COMP[id];
    for (const k of ['comp', 'ebeh', 'bond']) {
      if (![1, 2, 3].includes(c[k])) problems.push({ id, f: c.f, why: k + ' out of range: ' + c[k] });
    }
    /* comp and bond must agree: metal+non-metal → ionic, non-metal only →
       covalent, metal only → metallic (an ammonium salt is the one stated
       exception and is excluded by its ion list). */
    const expectedBond = c.comp === 1 ? 1 : c.comp === 3 ? 3 : 2;
    const salt = Array.isArray(c.ions) && c.ions.some((io) => io[0] === 'NH4');
    if (!salt && c.bond !== expectedBond) {
      problems.push({ id, f: c.f, why: `comp ${c.comp} should give bond ${expectedBond}, got ${c.bond}` });
    }
    if (c.ebeh && c.bond && ((c.bond === 1 && c.ebeh !== 1) || (c.bond === 2 && c.ebeh !== 2) || (c.bond === 3 && c.ebeh !== 3))) {
      problems.push({ id, f: c.f, why: `ebeh ${c.ebeh} disagrees with bond ${c.bond}` });
    }
    /* Giant covalent structures carry a pairs summary for the reading, but
       dialogKinds() skips the counting step for them (there is no single
       molecule to count on), so they need no diagram spec. */
    const GIANT = ['diamond', 'graphite', 'c60'];
    if (c.pairs && !GIANT.includes(id)) {
      const spec = MOL[id];
      if (!spec) { problems.push({ id, f: c.f, why: 'has pairs but no molecule spec' }); continue; }
      const [centre, bondPairs] = spec;
      if (c.pairs.sym !== centre) problems.push({ id, f: c.f, why: `pairs.sym ${c.pairs.sym} vs molecule centre ${centre}` });
      if (c.pairs.bond !== bondPairs) problems.push({ id, f: c.f, why: `pairs.bond ${c.pairs.bond} vs bond pairs in spec ${bondPairs}` });
      /* The octet is the default, not the law. Boron and beryllium compounds are
         deliberately electron-deficient (their notes say so), H2O2 is checked one
         oxygen at a time, and SO2 expands the octet on S. Flagging those would
         be wrong, so the expectation is per molecule. */
      const SUB_OCTET = { bf3: 6, bcl3: 6, bh3: 6 };
      const around = c.pairs.lone * 2 + c.pairs.bond * 2;
      const octet = centre === 'H' ? 2 : (SUB_OCTET[id] || 8);
      const expanded = id === 'so2' ? 10 : octet;
      if (!SUB_OCTET[id] && around !== expanded) {
        problems.push({ id, f: c.f, why: `${around} electrons around ${centre}, expected ${expanded}` });
      }
    }
    if (c.trap && !(c.trap.step >= 1 && c.trap.step <= 5)) problems.push({ id, f: c.f, why: 'trap.step ' + c.trap.step });
    if (c.trap && (!c.trap.en || !c.trap.zh || !c.trap.why || !c.trap.why.en || !c.trap.why.zh)) {
      problems.push({ id, f: c.f, why: 'trap text incomplete' });
    }
  }
  return { total: ids.length, problems: problems.length, list: problems };
})();
