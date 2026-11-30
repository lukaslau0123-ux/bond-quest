// Before/after view of how much chemistry each tutorial step carries.
//
// The first phase of the F4E work found that steps 1 and 2 taught zero
// chemistry: the banner only ever talked about WASD and the mouse. This probe
// reports, per step, the chemistry vocabulary present in the CONTROLS copy
// alone versus the whole banner (controls + chemistry layer), so the
// improvement is a number rather than an impression.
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
  const words = (txt) => {
    const low = (txt || '').toLowerCase();
    return CHEM_WORDS.filter((w) => low.includes(w.toLowerCase()));
  };

  const bh = document.getElementById('bigHint');
  const out = { vw: innerWidth, vh: innerHeight, steps: [] };

  for (let step = 1; step <= 5; step++) {
    window.__bq.tut.show(step);
    await sleep(140);
    const kicker = bh.querySelector('.bhStep').textContent.trim();
    const action = bh.querySelector('.bhText').textContent.trim();
    const sub = bh.querySelector('.bhSub').textContent.trim();
    const chemEl = bh.querySelector('.bhChem');
    const chemShown = !!(chemEl && !chemEl.hidden);
    const chemTag = chemShown ? chemEl.querySelector('.bhChemTag').textContent.trim() : '';
    const chemLine = chemShown ? chemEl.querySelector('.bhChemLine').textContent.trim() : '';
    const loopEl = bh.querySelector('.bhLoop');
    const loopShown = !!(loopEl && !loopEl.hidden);
    const lit = loopShown
      ? Array.from(loopEl.querySelectorAll('.bhLoopChip')).findIndex((c) => c.classList.contains('on'))
      : -1;
    const controlWords = words([kicker, action, sub].join(' '));
    const allWords = words([kicker, action, sub, chemTag, chemLine].join(' '));
    const r = bh.getBoundingClientRect();
    out.steps.push({
      step,
      tag: chemTag.replace(/\s+/g, ' '),
      line: chemLine.replace(/\s+/g, ' '),
      controlsOnly: controlWords.length,
      wholeBanner: allWords.length,
      newWords: allWords.filter((w) => controlWords.indexOf(w) < 0),
      loop: loopShown ? lit : null,
      h: Math.round(r.height),
      t: Math.round(r.top),
      b: Math.round(r.bottom),
    });
  }
  out.emptyStepsBefore = out.steps.filter((s) => s.controlsOnly === 0).length;
  out.emptyStepsNow = out.steps.filter((s) => s.wholeBanner === 0).length;
  return out;
})()
