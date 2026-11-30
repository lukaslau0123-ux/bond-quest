/* Region card shot: leave the card on screen so the screenshot captures it.
   Used for the desktop / phone visual check of the region identity card. */
(async () => {
  const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
  try {
    let B = null;
    for (let i = 0; i < 200 && !(window.__bq && window.__bq.tut && window.__world); i++) await sleep(100);
    B = window.__bq;
    const start = document.getElementById('startBtn');
    if (start) start.click();
    await sleep(2400);
    if (B.tut.step() >= 1 && B.tut.step() < 6) { B.tut.skip(true); await sleep(700); }
    const W = window.__world;
    W.teleportTo(60, 60);           /* park away from A */
    for (let i = 0; i < 130; i++) {
      const cc = document.getElementById('chapterCard');
      if (!cc || !cc.classList.contains('show')) break;
      await sleep(100);
    }
    if (B.zone && B.zone.reset) B.zone.reset();
    document.getElementById('zoneCard').classList.remove('show');
    await sleep(400);
    W.teleportTo(-60, -60);          /* into A: real border crossing */
    for (let i = 0; i < 60 && !document.getElementById('zoneCard').classList.contains('show'); i++) await sleep(100);
    await sleep(500);
    const el = document.getElementById('zoneCard');
    const r = el.getBoundingClientRect();
    const cs = getComputedStyle(el);
    /* any text under 17px inside the card would break the legibility floor */
    const tiny = [];
    el.querySelectorAll('*').forEach((n) => {
      if (!n.textContent || !n.textContent.trim()) return;
      const fs = parseFloat(getComputedStyle(n).fontSize);
      if (fs < 17) tiny.push({ sel: n.className || n.id || n.tagName, fs });
    });
    return {
      shown: el.classList.contains('show'),
      accent: getComputedStyle(document.documentElement).getPropertyValue('--zone-accent').trim(),
      rect: { t: Math.round(r.top), b: Math.round(r.bottom), l: Math.round(r.left), r: Math.round(r.right), h: Math.round(r.height) },
      inView: r.top >= 0 && r.bottom <= innerHeight + 1 && r.left >= 0 && r.right <= innerWidth + 1,
      minFont: (function () { let m = 999; el.querySelectorAll('*').forEach((n) => { if (n.textContent && n.textContent.trim()) { const v = parseFloat(getComputedStyle(n).fontSize); if (v < m) m = v; } }); return m; })(),
      tiny,
      lineH: cs.getPropertyValue('line-height'),
      vw: innerWidth, vh: innerHeight
    };
  } catch (e) {
    return { err: String((e && e.stack) || e) };
  }
})();
