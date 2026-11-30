(async () => {
  const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
  const B = window.__bq;
  const out = { rounds: [], issues: [] };
  const btn = document.getElementById('startBtn');
  if (btn) btn.click();
  for (let i = 0; i < 150 && !(B && B.tut); i++) await sleep(100);
  await sleep(2400);
  try { B.tut.skip(true); } catch (e) { }
  await sleep(500);
  if (!B) return { err: 'no __bq' };

  const node = (B.NODES || []).find((n) => n.main && n.compound);
  const c = B.COMP[node.compound];
  out.node = node.id;
  out.compound = c.f;
  out.kinds = B.dialogKinds(c).slice();
  const expectedFor = { comp: c.comp, ebeh: c.ebeh, bond: c.bond };

  B.openDialog(node);
  await sleep(900);

  for (let round = 0; round < 8; round++) {
    const opts = Array.from(document.querySelectorAll('#dlgOpts .opt'));
    if (!opts.length) { out.issues.push('no options at round ' + round); break; }
    /* The step's own label is the only place the kind is named. */
    const label = (document.querySelector('#dialogBody .qBlock') || {}).textContent || '';
    const kind = /element|元素/i.test(label) ? 'comp'
      : /electron|電子/i.test(label) ? 'ebeh'
        : /bond type|鍵/i.test(label) ? 'bond'
          : (out.kinds[round] || '?');
    const want = expectedFor[kind];
    const target = opts.find((o) => Number(o.dataset.v) === want);
    const rec = {
      round, kind, label: label.replace(/\s+/g, ' ').trim().slice(0, 46),
      want, optionCount: opts.length,
      optionVs: opts.map((o) => `${o.dataset.v}:${(o.querySelector('.optText') || {}).textContent?.trim().slice(0, 34) || ''}`),
      clicked: target ? Number(target.dataset.v) : null,
    };
    if (!target) { out.issues.push('no option with data-v ' + want + ' for kind ' + kind); break; }
    target.click();
    await sleep(650);

    const fb = document.getElementById('dlgFb');
    rec.feedback = fb ? (fb.textContent || '').replace(/\s+/g, ' ').trim().slice(0, 60) : null;
    rec.markedCorrect = !!document.querySelector('#dlgOpts .opt.correct');

    const next = document.querySelector('#dialogActions .primary');
    rec.footText = next ? next.textContent.trim() : null;
    out.rounds.push(rec);
    if (!next) { out.issues.push('no footer primary after answering round ' + round); break; }
    const finished = /finish|完成/i.test(rec.footText || '');
    next.click();
    await sleep(800);
    if (finished) { out.finishedBy = round; break; }
  }

  out.attempts = (B.attempts || []).length;
  out.attemptSample = (B.attempts || []).slice(-1)[0] || null;
  const st = B.state ? B.state() : {};
  out.state = st;
  const snap = B.snapshotProgress();
  out.snap = { tut: snap.tut, done: (snap.done || []).length, correct: snap.correct };
  return out;
})();
