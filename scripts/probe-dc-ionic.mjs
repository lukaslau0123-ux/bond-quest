/* Ionic board audit: fill every board the way a player would, then report what
   was drawn per ion — how many dots (transferred from the metal) and crosses
   (the ion's own electrons) each ion actually carries.

   The chemistry rule: an ion that gained n electrons must show exactly n dots
   among its own outer electrons. Piling all the transferred dots onto the first
   anion and leaving the second one bare is wrong even though the total is
   right, and the checker used to accept it. */
(async () => {
  const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
  const rows = [];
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
    const ids = ['dc-nacl', 'dc-mgo', 'dc-na2o', 'dc-cacl2', 'dc-mg3n2'];
    for (const dcId of ids) {
      const node = B.NODES.find((n) => n.dc === dcId);
      B.openDotCross(node);
      await sleep(500);
      /* renderDC() rebuilds the whole SVG after each click, so re-query by
         index; a stale node would only ever fill slot 0. */
      const slotCount = document.querySelectorAll('#dcStage .slot').length;
      for (let si = 0; si < slotCount; si++) {
        const s = document.querySelector('#dcStage .slot[data-si="' + si + '"]');
        if (!s) continue;
        s.dispatchEvent(new MouseEvent('click', { bubbles: true }));
        await sleep(70);
      }
      await sleep(250);

      const svg = document.querySelector('#dcStage svg');
      /* Atom discs are the ion circles: the ones carrying an element label.
         slotHit discs are transparent click targets and the r=2 centre dots are
         decoration, so match on the drawn radius band the atoms actually use. */
      const atoms = [...svg.querySelectorAll('circle')]
        .filter((c) => !c.classList.contains('slot') && !c.classList.contains('slotHit') && !c.classList.contains('slotBad'))
        .filter((c) => Number(c.getAttribute('r')) >= 55)
        .map((c) => ({ cx: Number(c.getAttribute('cx')), cy: Number(c.getAttribute('cy')), r: Number(c.getAttribute('r')) }));

      const marks = [...svg.querySelectorAll('text')].filter((t) => /^[•×]$/.test((t.textContent || '').trim()));
      const per = atoms.map(() => ({ dots: 0, crosses: 0 }));
      for (const t of marks) {
        const x = Number(t.getAttribute('x')), y = Number(t.getAttribute('y'));
        let best = -1, bd = 1e9;
        atoms.forEach((a, i) => { const d = Math.hypot(a.cx - x, a.cy - y); if (d < bd) { bd = d; best = i; } });
        if (best < 0) continue;
        if ((t.textContent || '').trim() === '•') per[best].dots++;
        else per[best].crosses++;
      }

      const q = B.DC[dcId];
      const row = {
        dcId, compound: q.compound,
        atoms: q.atoms.map((a, i) => ({
          sym: a.sym, charge: a.charge, lonePairs: a.lonePairs,
          dots: per[i] ? per[i].dots : null, crosses: per[i] ? per[i].crosses : null,
        })),
        marksFound: marks.length,
        slots: slotCount,
      };
      rows.push(row);

      const expectedMarks = q.atoms.reduce((s, a) => s + (a.lonePairs || 0) * 2, 0);
      if (marks.length !== expectedMarks) {
        problems.push(`${dcId}: drew ${marks.length} electrons, expected ${expectedMarks}`);
      }
      for (const a of row.atoms) {
        if (!a.lonePairs) continue;
        if (a.dots + a.crosses !== a.lonePairs * 2) {
          problems.push(`${dcId}: ${a.sym} has ${a.dots + a.crosses} outer electrons drawn, expected ${a.lonePairs * 2}`);
        }
        const gained = Math.max(0, -(a.charge || 0));
        if (a.dots !== gained) {
          problems.push(`${dcId}: ${a.sym}${a.charge} carries ${a.dots} transferred electron(s), expected ${gained}`);
        }
      }

      const close = [...document.querySelectorAll('#dotcrossModal button')].find((b) => /Leave|Close/.test(b.textContent || ''));
      if (close) close.click();
      await sleep(300);
    }
  } catch (e) { return { err: String((e && e.stack) || e), rows, problems }; }
  return { rows, problems, ok: problems.length === 0 };
})();
