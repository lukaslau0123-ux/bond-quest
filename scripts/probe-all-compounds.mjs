(async () => {
  const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
  /* Re-read the handle each tick: the injected script can land before boot()
     has finished, and capturing window.__bq once then returns null forever. */
  let B = null;
  const btn = document.getElementById('startBtn');
  for (let i = 0; i < 200 && !(window.__bq && window.__bq.tut); i++) await sleep(100);
  B = window.__bq;
  if (!B) return { err: 'no __bq' };
  if (btn) btn.click();
  await sleep(2600);
  try { B.tut.skip(true); } catch (e) { }
  await sleep(500);
  if (B.state && B.state() !== 'WORLD') { try { B.tut.skip(true); } catch (e) { } await sleep(300); }

  /* Read the step count and kind off the painted card. dialogKinds() does not
     include the optional `structure` step that openDialog() appends, so the DOM
     is the only honest source for how long a chain really is. */
  const readCard = () => {
    const obj = document.querySelector('.lessonObjective');
    const txt = obj ? obj.textContent.replace(/\s+/g, ' ').trim() : '';
    const m = txt.match(/(\d+)\s*\/\s*(\d+)/);
    const b = obj ? (obj.querySelector('b') || {}).textContent || '' : '';
    /* Order matters: "COUNT · Account for electron pairs" also matches
       /electron/, so the pairs test has to come first or a stepper step is
       mistaken for an MCQ with no options. */
    const kind = /structure/i.test(b) ? 'structure'
      : /electron pairs/i.test(b) ? 'pairs'
        : /element/i.test(b) ? 'comp'
          : /electron/i.test(b) ? 'ebeh'
            : /attraction|bond type/i.test(b) ? 'bond'
              : 'unknown';
    return { step: m ? Number(m[1]) : 0, total: m ? Number(m[2]) : 0, kind, objective: b.trim() };
  };

  const ids = Object.keys(B.COMP);
  const bad = [], ok = [];
  for (const id of ids) {
    const c = B.COMP[id];
    const node = (B.NODES || []).find((n) => n.compound === id) || { id: 'probe-' + id, compound: id, pairs: c.pairs };
    let err = null, walked = 0, kinds = [];
    try {
      B.openDialog(node);
      await sleep(160);
      const first = readCard();
      const total = first.total || 3;

      for (let k = 0; k < total + 2 && !err; k++) {
        const card = readCard();
        if (!card.total) { err = 'card lost its step counter at k=' + k; break; }
        if (card.step > card.total) break;              // recap has no counter
        kinds.push(card.kind);
        const opts = Array.from(document.querySelectorAll('#dlgOpts .opt'));
        const want = { comp: c.comp, ebeh: c.ebeh, bond: c.bond }[card.kind];

        if (card.kind === 'pairs') {
          const go = document.getElementById('pairGo');
          if (!go) { err = 'pairs: no Check button'; break; }
          go.click(); await sleep(140);
        } else if (card.kind === 'structure') {
          if (opts.length < 2) { err = 'structure: ' + opts.length + ' option(s)'; break; }
          opts[0].click(); await sleep(140);
        } else {
          if (opts.length < 2) { err = card.kind + ': ' + opts.length + ' option(s)'; break; }
          const t = opts.find((o) => Number(o.dataset.v) === want);
          if (!t) { err = card.kind + ': no option with expected ' + want; break; }
          t.click(); await sleep(140);
        }

        const next = document.querySelector('#dialogActions .primary');
        if (!next) { err = card.kind + ': no footer action after answering'; break; }
        walked++;
        const label = next.textContent.trim();
        next.click();
        await sleep(170);
        /* After the last question the button said Finish; the card must be the
           recap, and it must not still carry a step counter. */
        if (/finish|完成/i.test(label)) {
          const after = readCard();
          const body = document.getElementById('dialogBody');
          const t = body ? body.textContent : '';
          if (after.total) err = 'still on question ' + after.step + '/' + after.total + ' after Finish';
          else if (!/CHALLENGE COMPLETE|PERFECT BOND|挑戰完成|完美/.test(t)) err = 'Finish did not render the recap';
          break;
        }
      }
    } catch (e) {
      err = 'threw: ' + (e && e.message);
    }
    try { const cl = document.getElementById('dialogCloseBtn'); if (cl) cl.click(); } catch (e) { }
    await sleep(90);
    if (err) bad.push({ id, f: c.f, walked, kinds, why: err });
    else ok.push(id);
  }
  return { total: ids.length, okCount: ok.length, badCount: bad.length, bad };
})();
