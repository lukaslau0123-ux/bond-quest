(async () => {
  const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
  const $ = (id) => document.getElementById(id);
  for (let i = 0; i < 200 && !(window.__bq && window.__bq.tut); i++) await sleep(100);
  const b = $('startBtn'); if (b) b.click();
  await sleep(2600);
  try { window.__bq.tut.skip(true); } catch (e) { }
  await sleep(300);
  window.__bq.openDialog(window.__bq.NODES.find((n) => n.compound === 'nacl') || window.__bq.NODES[0]);
  await sleep(900);

  const txt = (sel) => { const e = document.querySelector(sel); return e ? e.textContent.trim().replace(/\s+/g, ' ') : null; };
  const bar = document.querySelector('#dialogModal .duelBarFill, #dialogModal [class*="duel"] [class*="fill"]');
  const duel = document.querySelector('#dialogModal [class*="duel"]');

  const v = document.querySelector('#dialogModal .chemVisual');
  const q = document.querySelector('#dialogModal .chemQuestion');
  const qr = q.getBoundingClientRect();

  const kidBoxes = (el) => Array.from(el.children).map((k) => { const r = k.getBoundingClientRect(); return { cls: (k.className || '').toString().slice(0, 40), top: Math.round(r.top), h: Math.round(r.height) }; });

  const qkids = kidBoxes(q);
  const contentBottom = qkids.length ? Math.max.apply(null, qkids.map((k) => k.top + k.h)) : null;

  return {
    duelBarFound: !!bar,
    duelBarWidthPct: bar ? Math.round(100 * bar.getBoundingClientRect().width / bar.parentElement.getBoundingClientRect().width) : null,
    duelText: duel ? duel.textContent.trim().replace(/\s+/g, ' ').slice(0, 200) : null,
    left: { box: Math.round(v.getBoundingClientRect().width) + 'x' + Math.round(v.getBoundingClientRect().height), kids: kidBoxes(v) },
    right: { box: Math.round(qr.width) + 'x' + Math.round(qr.height), kids: qkids, blankBottom: contentBottom ? Math.round(qr.bottom - contentBottom) : null }
  };
})();