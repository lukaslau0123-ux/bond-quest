// Readability probe: measures computed font sizes on every visible text node
// and reports elements whose text now overflows its own box.
//
// Run through qa-shot.mjs, e.g.
//   node scripts/qa-shot.mjs "file:///.../index.html" QA/x.png 1440 900 \
//     --pre="$(cat scripts/probe-font.mjs)"
// It is injected as a page expression, so it must stay a single expression:
// the last statement is an async IIFE whose result is returned.
(async () => {
  const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
  const NATIVE = ['SCRIPT', 'STYLE', 'CANVAS', 'svg', 'path', 'TITLE', 'HEAD'];

  // wait for boot to wire the UI
  for (let i = 0; i < 120 && !(window.__bq && window.__bq.tut); i++) await sleep(100);
  await sleep(400);

  function visible(el) {
    const cs = getComputedStyle(el);
    if (cs.display === 'none' || cs.visibility === 'hidden' || Number(cs.opacity) < 0.05) return false;
    const r = el.getBoundingClientRect();
    return r.width > 0 && r.height > 0;
  }

  function ownText(el) {
    let s = '';
    for (const n of el.childNodes) if (n.nodeType === 3) s += n.textContent;
    return s.trim();
  }

  function scan(label) {
    const tiny = [];
    const overflow = [];
    const sizes = [];
    let seen = 0;
    for (const el of document.querySelectorAll('body *')) {
      if (NATIVE.includes(el.tagName) || NATIVE.includes(el.tagName.toLowerCase())) continue;
      const t = ownText(el);
      if (!t) continue;
      if (!visible(el)) continue;
      seen++;
      const px = parseFloat(getComputedStyle(el).fontSize);
      sizes.push(px);
      if (px < 17) tiny.push({ sel: el.tagName.toLowerCase() + '.' + el.className, px, t: t.slice(0, 40) });
      // text wider/taller than its own content box = clipped label
      if (el.scrollWidth > el.clientWidth + 1 && getComputedStyle(el).overflow !== 'visible') {
        overflow.push({ sel: el.className || el.id, by: el.scrollWidth - el.clientWidth, t: t.slice(0, 30) });
      }
    }
    sizes.sort((a, b) => a - b);
    return {
      surface: label, seen, tinyCount: tiny.length, tiny: tiny.slice(0, 8),
      min: sizes[0], median: sizes[Math.floor(sizes.length / 2)], max: sizes[sizes.length - 1],
      overflow: overflow.slice(0, 8), overflowCount: overflow.length,
    };
  }

  const out = [];
  out.push(scan('world'));

  // help overlay
  try {
    window.__bq.openHelp && window.__bq.openHelp();
    await sleep(300);
    out.push(scan('help'));
    window.__bq.closeHelp && window.__bq.closeHelp();
    await sleep(200);
  } catch (e) { out.push({ surface: 'help', error: String(e).slice(0, 120) }); }

  // a dialog, if a node is reachable
  try {
    const n = window.__bq.W && window.__bq.W.nodes && window.__bq.W.nodes[0];
    if (n && window.__bq.openDialog) {
      window.__bq.openDialog(n);
      await sleep(300);
      out.push(scan('dialog'));
      window.__bq.closeDialog && window.__bq.closeDialog();
      await sleep(150);
    }
  } catch (e) { out.push({ surface: 'dialog', error: String(e).slice(0, 120) }); }

  // layout sanity: nothing may hang off the right/bottom edge of the viewport
  const vw = innerWidth, vh = innerHeight;
  const offscreen = [];
  for (const el of document.querySelectorAll('body *')) {
    if (!visible(el)) continue;
    const r = el.getBoundingClientRect();
    if (r.width > vw * 0.95) continue; // full-width overlays are fine
    if (r.right > vw + 2 || r.bottom > vh + 2) {
      offscreen.push({ sel: (el.id ? '#' + el.id : '.' + (el.className || el.tagName)).slice(0, 40), right: Math.round(r.right), bottom: Math.round(r.bottom) });
    }
  }
  return { vw, vh, surfaces: out, offscreenCount: offscreen.length, offscreen: offscreen.slice(0, 6), title: document.title };
})()
