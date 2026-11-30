(async () => {
  const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
  try {
    for (let i = 0; i < 200 && !(window.__bq && window.__bq.tut); i++) await sleep(100);
    const B = window.__bq;
    if (!B) return { err: 'no __bq' };
    const $ = (s) => document.querySelector(s);

    /* The kind must come from the on-screen objective, not from dialogKinds():
       that helper omits the structure step, which openDialog appends itself,
       so indexing it by step number silently mislabels everything after step 3. */
    const KIND = { LOOK: 'comp', TRACE: 'ebeh', CONCLUDE: 'bond', COUNT: 'pairs', COMPARE: 'structure' };
    const readStep = () => {
      const el = $('.lessonObjective');
      if (!el) return { step: 0, kind: null };
      const txt = el.textContent || '';
      const m = txt.match(/STEP\s*(\d+)/i);
      /* Match the objective verb anywhere in the line. A leading \b fails here
         because the counter runs straight into the verb ("… 4LOOK · …") and a
         digit and a letter share no word boundary. */
      let kind = null;
      for (const k of Object.keys(KIND)) if (new RegExp(k + '(?![A-Z])').test(txt)) { kind = KIND[k]; break; }
      return { step: m ? Number(m[1]) : 0, kind };
    };

    const out = [];
    /* Only NPC nodes run the classification chain. n2/n6/n8 are chests that
       open the dot-and-cross puzzle, which has no distractor mechanism at all,
       so COMP[node.compound] is undefined for them and they must be skipped. */
    const WANT = ['n3', 'n4', 'n5'];

    for (const id of WANT) {
      const node = B.NODES.find((n) => n.id === id);
      if (!node) { out.push({ id, err: 'no node' }); continue; }
      if (node.dc) { out.push({ id, err: 'chest node, no classification chain', dc: node.dc }); continue; }
      const c = B.COMP[node.compound];
      if (!c) { out.push({ id, err: 'no compound ' + node.compound }); continue; }
      const row = { id, compound: node.compound, f: c.f, trapStep: c.trap && c.trap.step, seen: null,
        kind: null, trapOption: null, feedback: null, wrongMarked: null, reachedStep: 0 };

      B.openDialog(Object.assign({ pairs: c.pairs }, node));
      await sleep(700);

      for (let guard = 0; guard < 10; guard++) {
        const at = readStep();
        row.reachedStep = at.step;
        row.kind = at.kind;
        if (!at.step) break;

        if (at.step === c.trap.step) {
          if (at.kind === 'pairs') {
            if (!c.trap.lone || c.trap.bond === undefined) { row.seen = false; row.err = 'trap has no lone/bond'; break; }
            $('#pairLone').value = String(c.trap.lone);
            $('#pairBond').value = String(c.trap.bond);
            $('#pairLone').dispatchEvent(new Event('input', { bubbles: true }));
            $('#pairGo').click();
            await sleep(300);
            row.seen = true;
            row.feedback = ($('#dlgFb') || {}).textContent || '';
            row.wrongMarked = /Try again|再試/.test((($('body') || {}).textContent || '')) ? true : null;
            /* Confirm the game actually scored it wrong, not just printed text. */
            const nxt = $('#dialogActions .primary');
            row.wrongMarked = !!(nxt && /Back to world|返回世界/.test(nxt.textContent || '')) ? false : true;
          } else {
            const btn = [...document.querySelectorAll('#dlgOpts .opt')].find((b) => b.dataset.v === '-1');
            row.seen = !!btn;
            row.trapOption = btn ? btn.textContent.trim() : null;
            if (btn) { btn.click(); await sleep(300); row.feedback = ($('#dlgFb') || {}).textContent || ''; }
          }
          break;
        }

        /* Not the trap step: answer correctly, then advance. */
        if (at.kind === 'pairs') {
          $('#pairLone').value = String(c.pairs.lone);
          $('#pairBond').value = String(c.pairs.bond);
          $('#pairLone').dispatchEvent(new Event('input', { bubbles: true }));
          $('#pairGo').click();
          await sleep(260);
        } else if (at.kind === 'structure') {
          const opts = [...document.querySelectorAll('#dlgOpts .opt')];
          let done = false;
          for (const o of opts) {
            o.click();
            await sleep(200);
            if (/✓/.test(($('#dlgFb') || {}).textContent || '')) { done = true; break; }
            const retry = [...document.querySelectorAll('#dialogActions button')].find((b) => !b.classList.contains('primary'));
            if (retry) { retry.click(); await sleep(200); }
          }
          if (!done) break;
        } else {
          const want = { comp: c.comp, ebeh: c.ebeh, bond: c.bond }[at.kind];
          const btn = [...document.querySelectorAll('#dlgOpts .opt')].find((b) => Number(b.dataset.v) === want);
          if (!btn) break;
          btn.click();
          await sleep(240);
        }
        const next = $('#dialogActions .primary');
        if (!next) break;
        next.click();
        await sleep(340);
      }
      out.push(row);
      const close = $('#dialogCloseBtn');
      if (close) close.click();
      await sleep(400);
    }
    return { rows: out };
  } catch (e) { return { err: String((e && e.message) || e), stack: String((e && e.stack) || '').split('\n').slice(0, 4) }; }
})();
