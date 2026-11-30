// Layout-safety probe: a font lift is only safe if nothing clips, overlaps or
// pushes out of the viewport. Checks four failure modes on the live page.
//
//   node scripts/qa-shot.mjs "file:///.../index.html" QA/x.png 1440 900 \
//     --jsfile=scripts/probe-layout.mjs
(async () => {
  const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
  for (let i = 0; i < 120 && !(window.__bq && window.__bq.tut); i++) await sleep(100);
  await sleep(400);

  const SKIP = new Set(['SCRIPT', 'STYLE', 'CANVAS', 'svg', 'path', 'HEAD', 'TITLE']);
  const vis = (el) => {
    const cs = getComputedStyle(el);
    if (cs.display === 'none' || cs.visibility === 'hidden' || Number(cs.opacity) < 0.05) return false;
    const r = el.getBoundingClientRect();
    return r.width > 1 && r.height > 1;
  };

  // 1. text clipped by its own box
  const clipped = [];
  // 2. text overlapping a sibling (real collisions only, not nested layout)
  const overlapping = [];
  // 3. content pushed outside the viewport horizontally
  const outOfView = [];
  // 4. ellipsis / line-clamp still doing work, i.e. label did not fit
  const truncated = [];

  const all = [...document.querySelectorAll('body *')].filter(
    (el) => !SKIP.has(el.tagName) && !SKIP.has(el.tagName.toLowerCase()) && vis(el),
  );

  for (const el of all) {
    const cs = getComputedStyle(el);
    const r = el.getBoundingClientRect();
    let own = '';
    for (const n of el.childNodes) if (n.nodeType === 3) own += n.textContent;
    own = own.trim();
    if (!own) continue;

    if (cs.overflow !== 'visible' && el.scrollWidth > el.clientWidth + 2) {
      clipped.push({
        sel: (el.id ? '#' + el.id : '.' + String(el.className).split(' ')[0]).slice(0, 34),
        need: el.scrollWidth, have: el.clientWidth, t: own.slice(0, 34),
      });
    }
    if (/ellipsis|hidden/.test(cs.textOverflow) && el.scrollWidth > el.clientWidth + 2) {
      truncated.push({ sel: String(el.className).split(' ')[0].slice(0, 30), t: own.slice(0, 34) });
    }
    if (r.right > innerWidth + 2 && r.width < innerWidth * 0.9 && cs.position !== 'fixed') {
      outOfView.push({
        sel: (el.id ? '#' + el.id : '.' + String(el.className).split(' ')[0]).slice(0, 34),
        right: Math.round(r.right), t: own.slice(0, 24),
      });
    }

    // collision: a sibling that is NOT an ancestor/descendant and shares area
    const parent = el.parentElement;
    if (!parent) continue;
    for (const sib of parent.children) {
      if (sib === el || sib.contains(el) || el.contains(sib) || !vis(sib)) continue;
      let sibOwn = '';
      for (const n of sib.childNodes) if (n.nodeType === 3) sibOwn += n.textContent;
      if (!sibOwn.trim()) continue;
      const sr = sib.getBoundingClientRect();
      const ox = Math.min(r.right, sr.right) - Math.max(r.left, sr.left);
      const oy = Math.min(r.bottom, sr.bottom) - Math.max(r.top, sr.top);
      if (ox > 3 && oy > 3) {
        // inline flows legitimately share line boxes; only flag block-ish pairs
        if (cs.display === 'inline' && getComputedStyle(sib).display === 'inline') continue;
        overlapping.push({
          a: String(el.className || el.id).slice(0, 24),
          b: String(sib.className || sib.id).slice(0, 24),
          ox: Math.round(ox), oy: Math.round(oy),
        });
      }
    }
  }

  // documents that scroll when the design wants none
  const scroll = {
    docW: document.documentElement.scrollWidth, vw: innerWidth,
    docH: document.documentElement.scrollHeight, vh: innerHeight,
  };

  return {
    vw: innerWidth, vh: innerHeight,
    clippedCount: clipped.length, clipped: clipped.slice(0, 10),
    truncatedCount: truncated.length, truncated: truncated.slice(0, 10),
    overlappingCount: overlapping.length, overlapping: overlapping.slice(0, 10),
    outOfViewCount: outOfView.length, outOfView: outOfView.slice(0, 10),
    scroll,
  };
})()
