(async () => {
  const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
  const B = window.__bq;
  const out = {};
  const btn = document.getElementById('startBtn');
  if (btn) btn.click();
  for (let i = 0; i < 150 && !(B && B.tut); i++) await sleep(100);
  await sleep(2400);
  try { B.tut.skip(true); } catch (e) { }
  await sleep(500);

  const node = (B.NODES || []).find((n) => n.main && n.compound);
  B.openDialog(node);
  await sleep(1000);

  const modal = document.querySelector('.modal.show');
  out.modalId = modal ? modal.id || modal.className : null;
  const desc = (el, d) => {
    if (!el || d > 5) return null;
    const r = el.getBoundingClientRect();
    return {
      tag: el.tagName.toLowerCase(),
      id: el.id || null,
      cls: el.className && typeof el.className === 'string' ? el.className : null,
      text: (el.children.length ? '' : (el.textContent || '').trim().slice(0, 70)),
      box: [Math.round(r.width), Math.round(r.height)],
      kids: Array.from(el.children).map((c) => desc(c, d + 1)).filter(Boolean),
    };
  };
  out.tree = modal ? desc(modal, 0) : null;

  /* What actually exists to click, and is it clickable? */
  out.clickables = Array.from(document.querySelectorAll('.modal.show .opt, .modal.show button, .modal.show [role="button"]'))
    .map((el) => {
      const cs = getComputedStyle(el);
      const r = el.getBoundingClientRect();
      return {
        cls: typeof el.className === 'string' ? el.className : null,
        tag: el.tagName.toLowerCase(),
        text: (el.textContent || '').replace(/\s+/g, ' ').trim().slice(0, 46),
        w: Math.round(r.width), h: Math.round(r.height),
        pe: cs.pointerEvents, disp: cs.display,
        disabled: el.disabled === true,
      };
    });

  /* State field names, so the next probe reads the right ones. */
  const st = B.getState ? B.getState() : (B.state ? B.state() : null);
  out.stateKeys = st ? Object.keys(st).sort() : null;
  out.stateSample = st || null;
  return out;
})();
