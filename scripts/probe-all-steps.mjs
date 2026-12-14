/* Walks every step kind (comp, ebeh, bond, pairs, structure) on several
   compounds and reports whether the dialog needs scrolling. The fix for the
   four-option question must not leave another kind still overflowing. */
(async () => {
  const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
  const $ = (id) => document.getElementById(id);
  const out = { ok: true, problems: [], steps: [] };
  const measure = (label) => {
    const mb = document.querySelector('#dialogModal .modalBody');
    const mbBox = mb.getBoundingClientRect();
    const opts = Array.from(document.querySelectorAll('#dlgOpts .opt'));
    const cut = opts.filter((o) => {
      const r = o.getBoundingClientRect();
      return Math.max(0, Math.min(r.bottom, mbBox.bottom) - Math.max(r.top, mbBox.top)) < r.height - 1;
    }).length;
    const row = {
      label,
      hidden: mb.scrollHeight - mb.clientHeight,
      opts: opts.length,
      cut,
      inputs: document.querySelectorAll('#dialogBody input').length,
      objective: (document.querySelector('#dialogBody .lessonObjective b') || {}).textContent || '',
    };
    out.steps.push(row);
    if (row.hidden > 2) { out.problems.push(label + ': ' + row.hidden + 'px below the fold'); out.ok = false; }
    if (row.cut) { out.problems.push(label + ': ' + row.cut + ' answer(s) cut off'); out.ok = false; }
  };
  try {
    const B = window.__bq;
    $('startBtn').click();
    await sleep(2600);
    B.tut.skip(true);
    await sleep(900);
    /* Every run of this driver starts from an empty profile, so the face can
       land after the first question is painted and re-wrap its option text.
       The probe then reported an answer "cut off" that was really a font
       arriving late. Waiting for the face makes the measurement the same on
       every run. */
    if (document.fonts && document.fonts.ready) { try { await document.fonts.ready; } catch (e) { } }
    await sleep(200);
    /* three compounds that between them carry every step kind:
       NaCl ionic, H2O covalent with pairs, diamond giant covalent */
    const ids = ['n1', 'n2', 'n4'];
    for (const id of ids) {
      const node = B.NODES.find((n) => n.id === id);
      if (!node || !node.compound) continue;
      B.openDialog(node);
      await sleep(800);
      const kinds = B.dialogKinds(B.COMP[node.compound]);
      for (let i = 0; i < kinds.length; i++) {
        const kind = kinds[i];
        if (document.querySelector('#dialogBody input')) {
          const p = B.chem.pairAnswer();
          $('pairLone').value = String(p.lone); $('pairBond').value = String(p.bond);
          $('pairLone').dispatchEvent(new Event('input', { bubbles: true }));
          $('pairBond').dispatchEvent(new Event('input', { bubbles: true }));
          $('pairGo').click();
          await sleep(700);
          const nx = Array.from(document.querySelectorAll('#dialogActions button')).find((b) => !b.disabled);
          if (nx) nx.click();
          await sleep(800);
        } else {
          measure(id + '/' + kind);
          const opt = Array.from(document.querySelectorAll('#dlgOpts .opt')).find((o) => o.dataset.v === String(B.chem.expected()[kind]));
          if (opt) opt.click();
          await sleep(700);
          const nx = Array.from(document.querySelectorAll('#dialogActions button')).find((b) => !b.disabled);
          if (nx) nx.click();
          await sleep(800);
        }
      }
      if ($('dialogCloseBtn') && $('dialogModal').classList.contains('show')) {
        $('dialogCloseBtn').click();
        await sleep(600);
      }
    }
  } catch (e) {
    out.err = String((e && e.stack) || e);
    out.ok = false;
  }
  return out;
})();
