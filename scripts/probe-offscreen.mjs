// Identify the anonymous elements that the layout probe reports as off-screen,
// so a real regression is not mistaken for an intentional off-canvas panel.
(async () => {
  const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
  for (let i = 0; i < 150 && !(window.__bq && window.__bq.tut); i++) await sleep(100);
  await sleep(500);
  const out = [];
  document.querySelectorAll('body *').forEach((el) => {
    const r = el.getBoundingClientRect();
    if (r.width < 2 || r.height < 2) return;
    const cs = getComputedStyle(el);
    if (cs.visibility === 'hidden' || cs.display === 'none') return;
    if (r.right <= innerWidth + 1 && r.bottom <= innerHeight + 1 && r.left >= -1 && r.top >= -1) return;
    out.push({
      tag: el.tagName,
      id: el.id || '',
      cls: (el.className || '').toString().slice(0, 40),
      text: (el.textContent || '').trim().slice(0, 24),
      r: [Math.round(r.left), Math.round(r.top), Math.round(r.right), Math.round(r.bottom)],
      pos: cs.position,
      z: cs.zIndex,
      parentId: el.parentElement ? (el.parentElement.id || el.parentElement.className || '').toString().slice(0, 24) : '',
    });
  });
  return { vw: innerWidth, vh: innerHeight, count: out.length, items: out.slice(0, 14) };
})()
