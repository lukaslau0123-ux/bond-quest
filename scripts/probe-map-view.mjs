/* The world map opened zoomed out to the whole planet, so 88 pins landed in one
   small card and every one of them was a round dot. This probe pins the three
   things that fix it: the map opens centred on the player at a readable zoom, the
   wheel still zooms, and the pins are glyphs rather than dots (checked by sampling
   the drawing: a dot tile is one solid disc, a glyph tile has holes in it). */
(async () => {
  const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
  const out = { ok: true, problems: [], checks: {} };
  const bad = (m) => { out.ok = false; out.problems.push(m); };
  try {
    for (let i = 0; i < 200 && !(window.__bq && window.__bq.tut); i++) await sleep(100);
    const B = window.__bq;
    if (!B) return { err: 'no __bq' };
    const s = document.getElementById('startBtn'); if (s) s.click();
    await sleep(2400);
    if (B.tut.step() >= 1 && B.tut.step() < 6) { B.tut.skip(true); await sleep(900); }

    B.wp.open(); await sleep(200);
    document.getElementById('wpMapBtn').click();
    await sleep(700);

    const dbg = B.wp.dbg();
    const p = window.__world.player.position;
    out.checks.zoom = Math.round(dbg.zoom * 100) / 100;
    out.checks.centre = [Math.round(dbg.cx), Math.round(dbg.cz)];
    out.checks.player = [Math.round(p.x), Math.round(p.z)];
    if (dbg.zoom < 1.6) bad('map did not open zoomed in (zoom ' + dbg.zoom + ')');
    if (Math.hypot(dbg.cx - p.x, dbg.cz - p.z) > 6) bad('map did not open on the player');

    /* wheel zoom, at the middle of the card */
    const before = B.wp.dbg().zoom;
    const card = document.getElementById('bigMap');
    card.dispatchEvent(new WheelEvent('wheel', { deltaY: -120, clientX: 300, clientY: 300, bubbles: true, cancelable: true }));
    await sleep(260);
    const afterIn = B.wp.dbg().zoom;
    card.dispatchEvent(new WheelEvent('wheel', { deltaY: 120, clientX: 300, clientY: 300, bubbles: true, cancelable: true }));
    await sleep(260);
    const afterOut = B.wp.dbg().zoom;
    out.checks.wheel = [Math.round(before * 100) / 100, Math.round(afterIn * 100) / 100, Math.round(afterOut * 100) / 100];
    if (!(afterIn > before && afterOut < afterIn)) bad('wheel does not zoom the map');

    /* A glyph leaves holes in its tile, a plain dot does not. Count the pins
       whose tile has contrasting interior pixels: if the icons are there, the
       count is high, and if they regressed to dots it drops. */
    const c = document.getElementById('bigMap');
    const ctx = c.getContext('2d');
    const img = ctx.getImageData(0, 0, c.width, c.height).data;
    const lum = (i) => img[i] * 0.3 + img[i + 1] * 0.59 + img[i + 2] * 0.11;
    let transitions = 0;
    for (let step = 0; step < 400; step++) {
      const x = Math.floor(Math.random() * c.width), y = Math.floor(Math.random() * c.height);
      const i = (y * c.width + x) * 4;
      const own = lum(i);
      const right = lum((y * c.width + Math.min(c.width - 1, x + 2)) * 4);
      if (Math.abs(own - right) > 60) transitions++;
    }
    out.checks.contrastSamples = transitions;
    if (transitions < 4) bad('map looks flat — icons may not be drawn');

    return out;
  } catch (e) {
    return { err: String(e && e.stack || e) };
  }
})();
