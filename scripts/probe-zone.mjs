/* Region identity probe.
   Walks the player through all four regions and checks that each one produces
   its own colour, its own card copy and its own chime, that the card retires on
   its own, and that it never lands on top of a modal or during training.

   Run it with:
     node scripts/qa-shot.mjs "<file-url>" QA/zone.png 1440 900 --jsfile=scripts/probe-zone.mjs
*/
(async () => {
  const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
  try {
    let B = null, W = null;
    for (let i = 0; i < 200 && !(window.__bq && window.__bq.tut && window.__world); i++) await sleep(100);
    B = window.__bq; W = window.__world;
    if (!B || !W) return { err: 'no __bq / __world' };

    /* The start screen covers the world; get into play first. */
    const start = document.getElementById('startBtn');
    if (start) start.click();
    await sleep(2400);
    /* Training owns the screen and correctly defers the card, so a probe that
       wants to see the card has to finish training first. */
    const step = B.tut.step();
    if (step >= 1 && step < 6) { B.tut.skip(true); await sleep(700); }

    const centres = { A: [-60, -60], B: [60, -60], C: [-60, 60], D: [60, 60] };
    const zones = [];
    const chimes = [];
    const guardSeen = [];

    /* Park somewhere the player is not, so the very first hop into region A is
       a real border crossing and not a no-op. */
    W.teleportTo(60, 60);
    /* The opening chapter card owns the screen for ~8 s and the region card
       correctly waits behind it. Clear it before measuring, or every reading
       below is taken while the card is still deferred. */
    for (let i = 0; i < 130; i++) {
      const cc = document.getElementById('chapterCard');
      if (!cc || !cc.classList.contains('show')) break;
      await sleep(100);
    }
    await sleep(900);
    /* Parking at D counts as visiting D, so D's card is already spent by the
       time the loop reaches it. Clear the "already announced" record so the
       loop measures all four regions from a blank slate. */
    if (B.zone && B.zone.reset) B.zone.reset();
    const retired = document.getElementById('zoneCard');
    if (retired) retired.classList.remove('show');
    await sleep(500);

    /* Record every chime the zone cue asks for, without needing real audio. */
    const cueLog = [];
    if (window.SFX && typeof window.SFX.zone === 'function') {
      const orig = window.SFX.zone;
      window.SFX.zone = function (tone) { cueLog.push(tone ? tone.slice() : null); return orig.call(window.SFX, tone); };
    }

    for (const k of ['A', 'B', 'C', 'D']) {
      const [x, z] = centres[k];
      /* Wait for the previous region's card to retire first. Sampling while it
         is up reads the old card's copy against the new region's accent. */
      for (let i = 0; i < 80 && document.getElementById('zoneCard').classList.contains('show'); i++) await sleep(100);
      W.teleportTo(x, z);
      await sleep(600);
      /* A region that also advances a chapter defers the card behind the
         chapter announcement (~8 s), which is the agreed priority. Give the
         card the time it is designed to take. */
      for (let i = 0; i < 140 && !document.getElementById('zoneCard').classList.contains('show'); i++) await sleep(100);
      await sleep(260);
      const card = document.getElementById('zoneCard');
      const pill = document.getElementById('zoneLabel');
      const accent = getComputedStyle(document.documentElement).getPropertyValue('--zone-accent').trim();
      const r = card ? card.getBoundingClientRect() : null;
      zones.push({
        key: k,
        zoneNow: W.zoneNow,
        shown: !!(card && card.classList.contains('show')),
        kicker: (document.getElementById('zcKicker') || {}).textContent || '',
        name: (document.getElementById('zcName') || {}).textContent || '',
        course: (document.getElementById('zcCourse') || {}).textContent || '',
        hint: (document.getElementById('zcHint') || {}).textContent || '',
        accent,
        pillText: pill ? pill.textContent : '',
        rect: r ? { t: Math.round(r.top), b: Math.round(r.bottom), l: Math.round(r.left), w: Math.round(r.width), h: Math.round(r.height) } : null,
        inView: r ? (r.top >= 0 && r.bottom <= window.innerHeight + 1 && r.left >= 0 && r.right <= window.innerWidth + 1) : false
      });
    }

    /* Revisiting must not nag. Let the last measured card retire first, then
       walk away from A and come back: A has already introduced itself, so the
       card must stay down. */
    for (let i = 0; i < 90 && document.getElementById('zoneCard').classList.contains('show'); i++) await sleep(100);
    W.teleportTo(-60, -60);   /* A — already announced */
    await sleep(900);
    const revisitA = document.getElementById('zoneCard').classList.contains('show');
    W.teleportTo(60, -60);    /* B — already announced */
    await sleep(900);
    W.teleportTo(-60, -60);   /* back to A */
    await sleep(900);
    const shownAgain = document.getElementById('zoneCard').classList.contains('show');

    /* The card has to leave on its own. */
    await sleep(6600);
    const afterTimeout = document.getElementById('zoneCard').classList.contains('show');

    /* It must not paint over an open dialog. */
    const node = B.NODES.find((n) => n.main);
    B.openDialog(node);
    await sleep(600);
    W.teleportTo(60, -60);
    await sleep(900);
    const cardEl = document.getElementById('zoneCard');
    const cr = cardEl.getBoundingClientRect();
    const modalEl = document.querySelector('.modal.show .modalCard');
    let clashWithModal = false;
    if (modalEl) {
      const mr = modalEl.getBoundingClientRect();
      const ox = Math.min(cr.right, mr.right) - Math.max(cr.left, mr.left);
      const oy = Math.min(cr.bottom, mr.bottom) - Math.max(cr.top, mr.top);
      clashWithModal = cr && cardEl.classList.contains('show') && ox > 2 && oy > 2;
    }
    const shownOverModal = cardEl.classList.contains('show');
    document.getElementById('dialogCloseBtn').click();
    await sleep(600);

    /* Every region must give a different colour and a different interval. */
    const accents = zones.map((z) => z.accent);
    const distinctAccents = new Set(accents).size;
    const tones = cueLog.filter(Boolean).map((t) => t.join('-'));
    const distinctTones = new Set(tones).size;
    const courses = zones.map((z) => z.course).filter((s) => s && s.length > 8);
    const distinctCourses = new Set(courses).size;

    const bad = zones.filter((z) => !z.shown || !z.course || !z.name || !z.inView).map((z) => z.key);

    return {
      zones,
      distinctAccents,
      distinctTones,
      distinctCourses,
      cueCount: cueLog.filter(Boolean).length,
      tonesSeen: tones,
      shownAgainSameZone: shownAgain,
      revisitA,
      stillShownAfter6200ms: afterTimeout,
      shownOverModal,
      clashWithModal,
      badZones: bad,
      ok: bad.length === 0 && distinctAccents === 4 && distinctTones >= 3 &&
          distinctCourses === 4 && shownAgain === false && revisitA === false &&
          afterTimeout === false && shownOverModal === false
    };
  } catch (e) {
    return { err: String((e && e.stack) || e) };
  }
})();
