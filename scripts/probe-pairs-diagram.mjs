(async () => {
  const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
  for (let i = 0; i < 200 && !(window.__bq && window.__bq.tut); i++) await sleep(100);
  const B = window.__bq;
  if (!B) return { err: 'no __bq' };
  const btn = document.getElementById('startBtn');
  if (btn) btn.click();
  await sleep(2600);
  try { B.tut.skip(true); } catch (e) { }
  await sleep(400);

  const id = (location.hash || '').replace('#', '') || 'so2';
  const c = B.COMP[id];
  /* openDialog reads fields off a real node record (its story text lives under
     node.en/node.zh), so a bare {id, compound} throws before reaching the
     question. Borrow the world node when there is one and always carry the
     pairs summary. */
  const node = (B.NODES || []).find((n) => n.compound === id) || { id: 'probe-' + id, compound: id, pairs: c.pairs };
  try {
    B.openDialog(Object.assign({ pairs: c.pairs }, node));
  } catch (e) {
    return { id, f: c.f, err: 'openDialog threw: ' + e.message };
  }
  await sleep(200);
  /* Walk to the pairs step by answering each earlier one correctly. */
  for (let k = 0; k < 6; k++) {
    const obj = document.querySelector('.lessonObjective');
    const txt = obj ? obj.textContent : '';
    if (/pairs/i.test(txt)) break;
    const opts = Array.from(document.querySelectorAll('#dlgOpts .opt'));
    if (!opts.length) break;
    const want = { comp: c.comp, ebeh: c.ebeh, bond: c.bond }[k];
    const t = opts.find((o) => Number(o.dataset.v) === want) || opts[0];
    t.click();
    await sleep(140);
    const nx = document.querySelector('#dialogActions .primary');
    if (nx) nx.click();
    await sleep(180);
  }
  const svg = document.querySelector('.moleculeSvg');
  const lines = svg ? svg.querySelectorAll('line').length : -1;
  const circles = svg ? Array.from(svg.querySelectorAll('circle')).map((q) => q.getAttribute('cx') + ',' + q.getAttribute('cy')) : [];
  const labels = svg ? Array.from(svg.querySelectorAll('text')).map((q) => q.textContent) : [];
  const total = document.querySelector('.pairTotal') ? document.querySelector('.pairTotal').textContent.trim() : '';
  return { id, f: c.f, hasSvg: !!svg, lines, labels, total };
})();
