/* Does the region card sit on top of any HUD it should be yielding to?
   The card is an introduction - it may take the screen, but it must not leave
   the player looking at half a health bar underneath it. */
(async () => {
  const sleep = ms => new Promise(r => setTimeout(r, ms));
  function waitFor(sel, ms) {
    return new Promise(res => {
      const t0 = Date.now();
      (function tick() {
        const el = document.querySelector(sel);
        if (el) return res(el);
        if (Date.now() - t0 > ms) return res(null);
        setTimeout(tick, 60);
      })();
    });
  }
  try {
    await waitFor('#startBtn', 20000);
    const start = document.getElementById('startBtn');
    if (start) start.click();
    await sleep(2400);
    const B = window.__bq;
    if (!B) return { err: 'no __bq' };
    /* Leave the tutorial first. It keeps the coaching banner on screen and makes
       showZoneCard() defer, so without this the probe measures whatever happens
       to be on screen at that moment - which is why the same build reported both
       zero clashes and a 160 px panel clash on consecutive runs. */
    if (B.tut.step() >= 1 && B.tut.step() < 6) { B.tut.skip(true); await sleep(900); }

    // Park at the gate so zone A is the live region, then ask for the card.
    if (window.__world) window.__world.teleportTo(0, -31);
    await sleep(400);
    B.zone.reset();
    B.zone.card('A', true);

    /* The card defers itself while a chapter card or a modal owns the screen,
       which is correct behaviour - but measuring a hidden card measures
       nothing. Wait for the class, not for a fixed delay. */
    const card = document.getElementById('zoneCard');
    if (!card) return { err: 'no zoneCard' };
    let waitedMs = 0;
    while (!card.classList.contains('show') && waitedMs < 12000) { await sleep(120); waitedMs += 120; }
    if (!card.classList.contains('show')) return { err: 'zone card never appeared', waitedMs };
    /* Everything that yields to the card does so through a CSS transition, so
       the class being present is not the same as the layout having settled. The
       panel takes .34 s to travel - wait past that, then confirm it has actually
       stopped moving rather than trusting a fixed number. */
    await sleep(1300);
    const qp = document.getElementById('questPanel');
    if (qp) {
      let last = Math.round(qp.getBoundingClientRect().left), steady = 0;
      for (let i = 0; i < 20 && steady < 3; i++) {
        await sleep(120);
        const now = Math.round(qp.getBoundingClientRect().left);
        steady = now === last ? steady + 1 : 0;
        last = now;
      }
    }
    const cr = card.getBoundingClientRect();

    /* The thumb controls belong on this list. They are the one HUD piece the
       player physically touches, so a card that overlaps them is worse than a
       card over a readout - and they were missing here while a screenshot
       showed the card sitting straight on top of the stick. */
    const WATCH = ['hpMeter', 'skillMeter', 'ultMeter', 'controlsHint', 'lockHint',
      'minimap', 'questPanel', 'topbar', 'bigHint', 'stickBase', 'touchRight',
      'prompt', 'bossHud'];
    const boxes = {};
    const clashes = [];
    WATCH.forEach(id => {
      const el = document.getElementById(id);
      if (!el) { boxes[id] = null; return; }
      const cs = getComputedStyle(el);
      const r = el.getBoundingClientRect();
      const visible = cs.display !== 'none' && cs.visibility !== 'hidden' && Number(cs.opacity) > 0.05 && r.width > 1 && r.height > 1;
      boxes[id] = { t: Math.round(r.top), b: Math.round(r.bottom), l: Math.round(r.left), r: Math.round(r.right), show: visible };
      if (!visible) return;
      const ox = Math.min(cr.right, r.right) - Math.max(cr.left, r.left);
      const oy = Math.min(cr.bottom, r.bottom) - Math.max(cr.top, r.top);
      if (ox > 2 && oy > 2) clashes.push({ with: id, px: Math.round(Math.min(ox, oy)) });
    });

    // Any text node under the card's footprint is by definition unreadable.
    const tiny = [];
    document.querySelectorAll('#zoneCard *').forEach(el => {
      if (!el.textContent || !el.textContent.trim()) return;
      if (el.querySelector('*')) return;
      const fs = parseFloat(getComputedStyle(el).fontSize);
      if (fs < 17) tiny.push({ sel: el.className || el.tagName, fs: Math.round(fs * 100) / 100 });
    });

    return {
      vw: innerWidth, vh: innerHeight, waitedMs,
      bodyCls: document.body.className,
      cardCls: card.className,
      card: { t: Math.round(cr.top), b: Math.round(cr.bottom), l: Math.round(cr.left), r: Math.round(cr.right), h: Math.round(cr.height) },
      inView: cr.top >= 0 && cr.bottom <= innerHeight + 1 && cr.left >= 0 && cr.right <= innerWidth + 1,
      clashes, boxes, tiny, ok: clashes.length === 0 && tiny.length === 0
    };
  } catch (e) { return { err: String((e && e.stack) || e) }; }
})()
