// Inventory of what the five training steps actually put on screen.
//
// For every step this records
//   - the banner copy (kicker / action / sub line / keys),
//   - which chemistry vocabulary appears anywhere in that copy,
//   - which HUD elements are visible and readable while the step is up,
//   - the banner geometry (so a later content addition has a measured budget).
//
// "Chemistry present" is a text match against the vocabulary the F4E brief
// names, plus the game's own zone names, so an empty result means the step
// genuinely carries no chemistry rather than "I forgot to look".
// NOTE: must be async — Runtime.evaluate awaits the returned promise (awaitPromise).
(async () => {
  const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
  for (let i = 0; i < 150 && !(window.__bq && window.__bq.tut); i++) await sleep(100);
  if (!(window.__bq && window.__bq.tut)) return { error: 'game did not boot' };
  await sleep(400);
  const CHEM_WORDS = [
    'ion', 'ionic', 'covalent', 'metallic', 'metal', 'non-metal', 'electron',
    'transfer', 'sharing', 'shared', 'delocalised', 'lattice', 'molecule',
    'dot', 'cross', 'lone pair', 'bond pair', 'valence', 'outer shell',
    'electrostatic', 'attraction', 'formula', 'NaCl', 'Na', 'Cl', 'compound',
    'crystal', 'giant', 'charge', 'octet', 'structure',
  ];
  const hud = (sel) => {
    const el = document.querySelector(sel);
    if (!el) return { sel, present: false };
    const cs = getComputedStyle(el);
    const r = el.getBoundingClientRect();
    const shown = r.width > 2 && r.height > 2 && cs.visibility !== 'hidden' && cs.display !== 'none' && Number(cs.opacity) > 0.05;
    return {
      sel, present: true, shown,
      text: (el.innerText || '').trim().replace(/\s+/g, ' ').slice(0, 60),
    };
  };
  const HUD = ['#topbar', '#zoneLabel', '#questPanel', '.qpTab', '#minimap', '#hpMeter',
    '#skillMeter', '#ultMeter', '#prompt', '#lockHint', '#controlsHint', '#chapterCard'];

  function chemWords(txt) {
    const low = txt.toLowerCase();
    return CHEM_WORDS.filter((w) => low.includes(w.toLowerCase()));
  }

  const out = { vw: innerWidth, vh: innerHeight, touch: !!(window.__world && window.__world.isTouchMode()), steps: [] };
  const bh = document.getElementById('bigHint');

  for (let step = 1; step <= 5; step++) {
    window.__bq.tut.show(step);
    await sleep(120);
    const kicker = bh.querySelector('.bhStep').textContent.trim();
    const action = bh.querySelector('.bhText').textContent.trim();
    const sub = bh.querySelector('.bhSub').textContent.trim();
    const keys = Array.from(bh.querySelectorAll('.bhKeys kbd')).map((k) => k.textContent.trim());
    // The chemistry layer and the core-loop strip, if this build has them.
    const chemEl = bh.querySelector('.bhChem');
    const chemShown = !!(chemEl && !chemEl.hidden);
    const chemTag = chemShown ? (chemEl.querySelector('.bhChemTag') || {}).textContent || '' : '';
    const chemLine = chemShown ? (chemEl.querySelector('.bhChemLine') || {}).textContent || '' : '';
    const loopEl = bh.querySelector('.bhLoop');
    const loopShown = !!(loopEl && !loopEl.hidden);
    const loopAt = loopShown
      ? Array.from(loopEl.querySelectorAll('.bhLoopChip')).findIndex((c) => c.classList.contains('on'))
      : -1;
    const r = bh.getBoundingClientRect();
    // Chemistry carried by the CONTROLS copy (what the old build had) versus the
    // chemistry carried by the whole banner (what the player actually reads).
    const controlsCopy = [kicker, action, sub].join(' | ');
    const everything = [controlsCopy, chemTag.trim(), chemLine.trim()].join(' | ');
    out.steps.push({
      step,
      kicker, keys, action, sub,
      chem: { shown: chemShown, tag: chemTag.trim().replace(/\s+/g, ' '), line: chemLine.trim().replace(/\s+/g, ' ') },
      loop: { shown: loopShown, lit: loopAt },
      chemWordsControlsOnly: chemWords(controlsCopy),
      chemWords: chemWords(everything),
      banner: { t: Math.round(r.top), b: Math.round(r.bottom), h: Math.round(r.height), w: Math.round(r.width) },
      hud: HUD.map(hud).filter((h) => h.present && h.shown),
    });
    await sleep(60);
  }

  // What the answer screen will ask, for the compound the lesson walks to.
  const NODES = window.__bq.NODES;
  const first = NODES.filter((n) => n.main)[0];
  const c = window.__bq.COMP[first.compound];
  const kinds = window.__bq.dialogKinds(c);
  out.firstStop = {
    node: first.id, label: first.label.en, compound: c.f,
    kinds,
    // chemistry each kind asks the player to produce
    asks: { comp: 'element types', ebeh: 'outer-electron behaviour', bond: 'bond type', pairs: 'lone/bond pair counts', structure: 'structure class' },
    afterThis: NODES.filter((n) => n.main)[1] ? { id: NODES.filter((n) => n.main)[1].id, type: NODES.filter((n) => n.main)[1].type, label: NODES.filter((n) => n.main)[1].label.en } : null,
  };
  return out;
})()
