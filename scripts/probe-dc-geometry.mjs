/* Ion diagram geometry audit. The bug report was a screenshot of two
   overlapping circles both labelled "Cl", so this measures what the player
   actually sees: the ion discs, and every electron slot drawn around them.

   Fails when:
     - two ion discs overlap (ions must read as separate particles),
     - an electron slot is drawn on top of another ion's disc (the slot belongs
       to its own ion; drawn over a neighbour it looks like a second, smaller
       ion, which is exactly what the screenshot showed),
     - an ion's outer-electron count does not match its group,
     - the ionic charge sum is not zero, or a formula's ion ratio is wrong.

   Run with: node scripts/qa-drive.mjs scripts/probe-dc-geometry.mjs 1440 900 */
(async () => {
  const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
  const boards = [];
  const problems = [];
  try {
    for (let i = 0; i < 200 && !(window.__bq && window.__bq.tut); i++) await sleep(100);
    const B = window.__bq;
    if (!B) return { err: 'no __bq' };
    const start = document.getElementById('startBtn');
    if (start && document.getElementById('startScreen').classList.contains('show')) {
      start.click();
      await sleep(2400);
      if (B.tut && B.tut.step() < 6) { B.tut.skip(true); await sleep(600); }
    }

    const OUTER = { H: 1, B: 3, C: 4, N: 5, O: 6, F: 7, Si: 4, P: 5, S: 6, Cl: 7, Br: 7, I: 7, Mg: 2, Na: 1, Ca: 2, Al: 3, Li: 1, K: 1, Be: 2 };
    const ids = B.DOTCROSS ? B.DOTCROSS.map((d) => d.id) : B.NODES.filter((n) => n.dc).map((n) => n.dc);

    for (const dcId of ids) {
      const node = B.NODES.find((n) => n.dc === dcId);
      if (!node) { problems.push(dcId + ': no node'); continue; }
      B.openDotCross(node);
      await sleep(450);

      const svg = document.querySelector('#dcStage svg');
      if (!svg) { problems.push(dcId + ': no svg'); continue; }
      const q = B.DC[dcId];

      const discs = [...svg.querySelectorAll('circle')]
        .filter((c) => !c.classList.contains('slot') && !c.classList.contains('slotHit') && !c.classList.contains('slotBad'))
        .filter((c) => Number(c.getAttribute('r')) >= 55)
        .map((c) => ({ cx: Number(c.getAttribute('cx')), cy: Number(c.getAttribute('cy')), r: Number(c.getAttribute('r')) }));
      const slots = [...svg.querySelectorAll('.slot')].map((c) => ({
        si: Number(c.dataset.si), cx: Number(c.getAttribute('cx')), cy: Number(c.getAttribute('cy')), r: Number(c.getAttribute('r')),
        label: c.getAttribute('aria-label'),
      }));

      /* 1. ions must not overlap each other */
      for (let i = 0; i < discs.length; i++) {
        for (let j = i + 1; j < discs.length; j++) {
          const gap = Math.hypot(discs[i].cx - discs[j].cx, discs[i].cy - discs[j].cy) - (discs[i].r + discs[j].r);
          if (gap < 0) problems.push(`${dcId}: ion discs ${i}/${j} overlap by ${(-gap).toFixed(1)}u`);
        }
      }

      /* 2. an electron slot must not sit on an ion's disc.
         Three cases, because the three are chemically different:
           - a lone-pair slot hugs its OWN atom by design (its ring radius is
             the atom radius plus the slot radius), so it always overlaps that
             one disc by a hair;
           - a bond slot belongs to the shared region between exactly two
             atoms; overlapping those two is the point, but landing on a THIRD
             atom is a genuine drawing fault;
           - anything else that covers a disc reads as a second, unlabelled
             ion - the defect in the report.
         Bond slots are recognised by proximity to a bond segment rather than
         by the runtime slot list, which the question data does not expose. */
      const distToSeg = (px, py, ax, ay, bx, by) => {
        const dx = bx - ax, dy = by - ay;
        const len2 = dx * dx + dy * dy;
        let t = len2 ? ((px - ax) * dx + (py - ay) * dy) / len2 : 0;
        t = Math.max(0, Math.min(1, t));
        return Math.hypot(px - (ax + dx * t), py - (ay + dy * t));
      };
      slots.forEach((s) => {
        let bond = null, bondD = Infinity;
        q.bonds.forEach((b) => {
          const dd = distToSeg(s.cx, s.cy, q.atoms[b.a].x, q.atoms[b.a].y, q.atoms[b.b].x, q.atoms[b.b].y);
          if (dd < bondD) { bondD = dd; bond = b; }
        });
        const isBond = bond && bondD < 34;
        let own = -1, ownD = Infinity;
        discs.forEach((d, di) => {
          const dd = Math.hypot(s.cx - d.cx, s.cy - d.cy);
          if (dd < ownD) { ownD = dd; own = di; }
        });
        discs.forEach((d, di) => {
          if (di === own) return;
          if (isBond && (di === bond.a || di === bond.b)) return;
          const gap = Math.hypot(s.cx - d.cx, s.cy - d.cy) - (d.r + s.r);
          if (gap < 0) problems.push(`${dcId}: slot ${s.si} overlaps ion disc ${di} by ${(-gap).toFixed(1)}u`);
        });
      });

      /* 3. electron bookkeeping. Two different rules, because the two diagram
         types say different things:
           covalent - the pairs drawn around an atom are the atom's SHARE of
             the octet, so lonePairs*2 + bondPairs*2 must reach 8 (2 for H;
             10 is allowed for the expanded octet of period-3 centres S/P).
             Comparing that to the group number would be wrong: carbon in
             ethene legitimately shows 4 pairs.
           ionic - an anion's outer shell is its group electrons plus what it
             gained, and a cation keeps none of its outer shell. */
      q.atoms.forEach((a, i) => {
        const drawn = (a.lonePairs || 0) * 2 + (a.bondPairs || 0) * 2;
        const gained = Math.max(0, -(a.charge || 0));
        if (q.type === 'covalent') {
          const want = a.sym === 'H' ? 2 : ((a.sym === 'S' || a.sym === 'P') ? [8, 10] : [8]);
          const allowed = Array.isArray(want) ? want : [want];
          if (allowed.indexOf(drawn) < 0) problems.push(`${dcId}: ${a.sym} shows ${drawn} electrons (${a.lonePairs} lone + ${a.bondPairs} bond pairs), expected ${allowed.join(' or ')}`);
          /* a shared pair must be counted once per atom, and the bond data must
             agree with the per-atom bondPairs tally */
          let bondPairsAtAtom = 0;
          q.bonds.forEach((b) => { if (b.a === i || b.b === i) bondPairsAtAtom += (b.pairs || 1); });
          if (bondPairsAtAtom !== (a.bondPairs || 0)) problems.push(`${dcId}: ${a.sym}#${i} declares ${a.bondPairs} bond pairs but the bonds give it ${bondPairsAtAtom}`);
        } else if (a.charge < 0) {
          const need = OUTER[a.sym];
          if (need !== undefined && drawn !== need + gained) problems.push(`${dcId}: ${a.sym}${a.charge} draws ${drawn}, should be ${need}+${gained}=${need + gained}`);
          if (a.lonePairs * 2 !== drawn) problems.push(`${dcId}: ${a.sym}${a.charge} has bond pairs but anions here should be all lone pairs`);
        }
        if (a.charge > 0 && a.lonePairs > 0) problems.push(`${dcId}: metal ion ${a.sym}${a.charge} still carries lone pairs`);
      });

      const chargeSum = q.type === 'ionic' ? q.atoms.reduce((s, a) => s + (a.charge || 0), 0) : 0;
      if (q.type === 'ionic' && chargeSum !== 0) problems.push(`${dcId}: ion charges sum to ${chargeSum}, not 0`);

      /* 5. the formula must agree with the ion counts */
      if (q.type === 'ionic') {
        const counts = {};
        q.atoms.forEach((a) => { counts[a.sym] = (counts[a.sym] || 0) + 1; });
        const formula = q.compound.replace(/[₀-₉]/g, (ch) => String('₀₁₂₃₄₅₆₇₈₉'.indexOf(ch)));
        const parsed = {};
        for (const m of formula.matchAll(/([A-Z][a-z]?)(\d*)/g)) {
          if (!m[1]) continue;
          parsed[m[1]] = (parsed[m[1]] || 0) + Number(m[2] || 1);
        }
        Object.keys(parsed).forEach((sym) => {
          if (parsed[sym] !== counts[sym]) problems.push(`${dcId}: formula says ${sym}×${parsed[sym]} but the diagram has ${counts[sym]}`);
        });
      }

      boards.push({
        dcId, compound: q.compound, type: q.type,
        ions: discs.length, slots: slots.length,
        minIonGap: +Math.min(...discs.flatMap((a, i) => discs.slice(i + 1).map((b) => Math.hypot(a.cx - b.cx, a.cy - b.cy) - (a.r + b.r)))).toFixed(1),
        chargeSum,
        labels: q.atoms.map((a) => a.sym + (a.charge ? (Math.abs(a.charge) === 1 ? '' : Math.abs(a.charge)) + (a.charge > 0 ? '+' : '-') : '')),
      });

      const close = [...document.querySelectorAll('#dotcrossModal button')].find((b) => /Leave|Close/.test(b.textContent || ''));
      if (close) close.click();
      await sleep(300);
    }
  } catch (e) { return { err: String((e && e.stack) || e), boards, problems }; }
  return { boards, problems, ok: problems.length === 0 };
})();
