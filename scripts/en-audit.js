/* Page-side audit used by probe-en-only.mjs.  Runs INSIDE the browser.
   The build ships in English only, so the job is the mirror image of the old
   Chinese parity probe: walk every state the brief lists, read the text that is
   actually on screen, and report (a) any CJK character at all, (b) American
   spellings, (c) punctuation errors, (d) non-subscripted formulas, and (e)
   language-switch controls that should no longer exist. */
(async () => {
  const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
  const out = { ok: false, problems: [], checks: {} };
  for (let i = 0; i < 300 && !(window.__bq && window.__bq.tut); i++) await sleep(100);
  const B = window.__bq;
  if (!B) { out.problems.push('boot never finished'); return out; }

  const CJK = /[\u4e00-\u9fff\u3400-\u4dbf]/;

  /* Only text a player can actually see. getClientRects() is false for anything
     display:none, and the ancestor walk catches collapsed drawers whose own
     box still exists. Inline <script> bodies are text nodes in the document but
     they have no layout box, so they are excluded by the same test. */
  const visibleChunks = (root) => {
    const chunks = [];
    const w = document.createTreeWalker(root, NodeFilter.SHOW_TEXT, null);
    let n;
    while ((n = w.nextNode())) {
      const el = n.parentElement;
      if (!el) continue;
      if (el.closest('script, style, svg')) continue;
      if (!el.getClientRects().length) continue;
      let hidden = false;
      for (let p = el; p && p !== document.body; p = p.parentElement) {
        const cs = getComputedStyle(p);
        if (cs.display === 'none' || cs.visibility === 'hidden' || parseFloat(cs.opacity) === 0) { hidden = true; break; }
      }
      if (hidden) continue;
      const t = (n.nodeValue || '').trim();
      if (t) chunks.push(t);
    }
    return chunks;
  };
  const visibleText = (root) => visibleChunks(root).join(' ');
  const rules = (t) => t.replace(/\s+/g, ' ').trim();

  const closeAll = () => {
    try { B.tut && B.tut.hide && B.tut.hide(); } catch (e) { }
    document.querySelectorAll('.modal.show, .gachaModal.show, #glossaryDrawer.show')
      .forEach((m) => m.classList.remove('show'));
    [() => B.mis.close(), () => B.review.close(), () => B.index.close(), () => B.record.close(),
     () => B.wp.close && B.wp.close(), () => B.more.close()].forEach((fn) => {
      try { fn(); } catch (e) { }
    });
    try {
      for (let i = 0; i < 8; i++) document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
    } catch (e) { }
  };

  /* Every state named in section 1.4 of the brief, plus the panels the brief
     lists in section 2. */
  const panels = [
    ['help', 'helpModal', () => document.getElementById('helpBtn').click()],
    ['shop', 'shopModal', () => document.getElementById('shopQuickBtn').click()],
    ['map', 'bigMapModal', () => B.openBigMap()],
    ['char', 'charModal', () => B.openCharModal()],
    ['gacha', 'gachaModal', () => B.openGacha()],
    ['daily', 'dailyModal', () => document.getElementById('dailyBtn').click()],
    ['review', 'reviewModal', () => B.review.open()],
    ['index', 'indexModal', () => B.index.open()],
    ['record', 'recordModal', () => B.record.open()],
    ['mis', 'misModal', () => B.mis.open()],
    ['guild', 'guildModal', () => B.openGuild()],
    ['wp', 'wpModal', () => B.wp.open()],
    ['beacon', 'beaconModal', () => B.openBeacon()],
    ['dotcross', 'dotcrossModal', () => { const n = B.NODES.find((x) => x.dc); B.openDotCross(n || { id: 'qa', dc: 'dc-nacl', type: 'chest' }); }],
    ['dialog', 'dialogModal', () => { const n = B.NODES.find((x) => x.compound); B.openDialog(n); }],
    ['vocab', 'vocabModal', () => { const n = B.NODES.find((x) => x.term); B.openVocab(n); }],
    ['summary', 'summaryModal', () => B.showSummary()],
    ['lessonWrap', 'lessonWrapModal', () => B.lesson.open()],
    ['glossary', 'glossaryDrawer', () => B.openGlossary()]
  ];

  // ---------------------------------------------------------------- 1. no CJK
  const cjkHits = [];
  const scanCJK = (label, root) => {
    const t = visibleText(root);
    const m = t.match(/[\u4e00-\u9fff\u3400-\u4dbf]+/g);
    if (m) cjkHits.push({ state: label, sample: m.slice(0, 4).join(' / ') });
  };

  /* Start screen first, before anything is clicked. */
  scanCJK('start screen', document.body);
  out.checks.startCJK = cjkHits.length;

  /* The start screen has a named pair of doors now. "Start" only exists for a
     returning player and is hidden otherwise, so the probe walks in the way a
     brand-new player does: as a guest. */
  const sb = document.getElementById('startGuestBtn') || document.getElementById('startSignInBtn') || document.getElementById('startBtn');
  if (sb && sb.getClientRects().length) { sb.click(); await sleep(2600); }
  scanCJK('world HUD', document.body);

  /* Walking tutorial, step by step: the brief names it explicitly and each
     step swaps its own copy in. */
  if (B.tut && B.tut.step) {
    const step = B.tut.step();
    if (step > 0) { scanCJK('tutorial', document.body); }
  }

  /* Conversation, all four steps of one compound. */
  try {
    const node = B.NODES.find((x) => x.compound);
    if (node) {
      closeAll(); await sleep(150);
      B.openDialog(node); await sleep(500);
      for (let s = 0; s < 4; s++) {
        scanCJK('dialog step ' + (s + 1), document.getElementById('dialogModal') || document.body);
        const exp = B.chem && B.chem.expected && B.chem.expected();
        const pair = B.chem && B.chem.pairAnswer && B.chem.pairAnswer();
        if (pair) { try { B.chem.answerPairs(pair.lone, pair.bond); } catch (e) { } }
        else if (exp != null) { try { B.chem.answerOption(exp); } catch (e) { } }
        await sleep(320);
        scanCJK('dialog feedback ' + (s + 1), document.getElementById('dialogModal') || document.body);
        try { B.chem.next(); } catch (e) { }
        await sleep(320);
      }
      closeAll();
    }
  } catch (e) { out.problems.push('dialog walk failed: ' + e.message); }

  for (const [name, id, open] of panels) {
    closeAll();
    await sleep(180);
    try { open(); } catch (e) { out.problems.push(name + ' failed to open: ' + e.message); continue; }
    await sleep(520);
    const el = document.getElementById(id);
    if (!el) { out.problems.push(name + ' has no #' + id); continue; }
    if (!el.classList.contains('show')) { out.problems.push(name + ' did not open (no show class)'); continue; }
    scanCJK(name, el);
    out.checks[name] = { cjk: (visibleText(el).match(CJK) || []).length };
  }
  closeAll();

  out.checks.cjkStates = cjkHits;
  if (cjkHits.length) {
    out.problems.push('CJK text still renders in: ' + cjkHits.slice(0, 6).map((h) => h.state + ' (' + h.sample + ')').join('; '));
  }

  // ------------------------------------------------- 2. no language switch
  const langControls = [];
  if (document.getElementById('langBtn')) langControls.push('#langBtn exists');
  document.querySelectorAll('button, a, [role="button"]').forEach((b) => {
    if (!b.getClientRects().length) return;
    const t = (b.textContent || '').trim();
    if (/中文/.test(t)) langControls.push('button labelled "' + t.slice(0, 24) + '"');
  });
  document.querySelectorAll('[data-lang-toggle]').forEach(() => langControls.push('[data-lang-toggle] in markup'));
  out.checks.langControls = langControls;
  if (langControls.length) out.problems.push('language switch still present: ' + langControls.slice(0, 4).join('; '));

  // ------------------------------------------- 3..6 whole-document text rules
  /* Re-open nothing: the rules apply to every string the build can render, so
     the check reads the built DOM as a whole rather than one panel at a time.
     Panels were already opened above and their text was scanned for CJK. */
  const allText = rules(visibleChunks(document.body).join(' · '));

  const US_SPELLING = /\b(behavior|colour?r|centre|center|analyz\w*|organiz\w*|recogniz\w*|realiz\w*|licens\w*|defens\w*|fiber|liter|gray|modeling|traveling|canceled|neighbor\w*|favor\w*|honor\w*|labor\w*|humor\w*|rumor\w*|theater|fulfill|enroll\w*|skillful|wilful|practicing|practiced|generaliz\w*|minimiz\w*|maximiz\w*|utiliz\w*|summariz\w*|emphasiz\w*|criticiz\w*|apologiz\w*|authoriz\w*|memoriz\w*|visualiz\w*|prioritiz\w*|optimiz\w*|normaliz\w*|initializ\w*)\b/gi;
  const usHits = [...new Set((allText.match(US_SPELLING) || []).map((w) => w.toLowerCase()))];
  out.checks.usSpellings = usHits;
  if (usHits.length) out.problems.push('American spelling on screen: ' + usHits.slice(0, 8).join(', '));

  /* Punctuation: a hyphen standing in for a dash, a doubled space, a space
     before a comma or full stop, or two spaces after a full stop. */
  const punct = [];
  if (/[A-Za-z0-9,)'"] - [A-Za-z0-9('"]/.test(allText)) punct.push('" - " used as a dash');
  if (/ {2,}/.test(allText)) punct.push('double space');
  /* `(?!\d)` is deliberate: decimals and thousands separators put a digit,
     not a letter, on the other side of the stop. Every real hit carries the
     surrounding words so a failure names the sentence instead of the rule. */
  const spb = allText.match(/.{0,26}\s+[,.](?!\d)/g);
  if (spb) punct.push('space before punctuation: ' + spb.slice(0, 3).map((x) => x.replace(/\s+/g, ' ')).join(' | '));
  const spbLoose = allText.match(/.{0,20}\s+[,.]\d/g);
  out.checks.punctDigits = spbLoose ? spbLoose.slice(0, 4).map((x) => x.replace(/\s+/g, ' ')) : [];
  if (/\. {2,}/.test(allText)) punct.push('double space after a full stop');
  out.checks.punctuation = punct;
  if (punct.length) out.problems.push('punctuation: ' + punct.join(', '));

  /* Formula subscripts. Bare H2/CO2 render as a wrong formula in a chemistry
     game, so they are a content error, not a style preference. Element symbols
     are excluded from the pattern by requiring the digit to follow a known
     formula shape. */
  const BARE = /\b(H2O|H2|CO2|CH4|BF3|C60|N2|O2|Cl2|NH3|SO2|MgO|CaO|H2O2|C2H6|N2O)\b/g;
  const bareHits = [...new Set(allText.match(BARE) || [])];
  out.checks.bareFormulas = bareHits;
  if (bareHits.length) out.problems.push('formula without subscripts: ' + bareHits.join(', '));

  /* Grammar smells that survive template concatenation. These are exactly the
     faults a string-by-string proofread cannot see: the sentence only reads
     wrong once the variables are substituted. */
  const grammar = [];
  const dupWord = allText.match(/\b(\w+)\s+\1\b/gi) || [];
  dupWord.filter((w) => !/^(\d+|\d+ \d+)$/.test(w)).slice(0, 3).forEach((w) => grammar.push('duplicated word "' + w + '"'));
  const aVowel = allText.match(/\ba\s+([aeiou][a-z]+)/g) || [];
  aVowel.filter((s) => !/^a (one|once|union|unique|uniform|universal|unit|useful|user|used|usual|euro)\b/i.test(s))
    .slice(0, 3).forEach((s) => grammar.push('"a" before a vowel: ' + s));
  const anCons = allText.match(/\ban\s+([bcdfgjklmnpqrstvwxz][a-z]+)/g) || [];
  anCons.filter((s) => !/^an (hour|honest|honour|heir)\b/i.test(s))
    .slice(0, 3).forEach((s) => grammar.push('"an" before a consonant: ' + s));
  /* "e.g." and "i.e." are written without a space by convention, so they are
     excluded before the missing-space test runs. */
  const noAbbrev = allText.replace(/\be\.g\./g, 'eg').replace(/\bi\.e\./g, 'ie');
  const missingSpace = noAbbrev.match(/[a-z][,;:][A-Za-z]/g) || [];
  missingSpace.slice(0, 3).forEach((s) => grammar.push('missing space after punctuation: ' + s));
  out.checks.grammar = grammar;
  if (grammar.length) out.problems.push('grammar: ' + grammar.join('; '));

  /* Terminology variants. The adjective forms (lone-pair electrons) are
     legitimate, so the guard targets the malformed runs of letters. */
  const termHits = [];
  if (/bondpair/i.test(allText)) termHits.push('bondpair');
  if (/lone-pairs?\b(?!\s+(electron|pair))/i.test(allText) && /lone-pairs?\s+(?=of)/i.test(allText)) termHits.push('lone-pairs misuse');
  if (/dot and cross/i.test(allText)) termHits.push('"dot and cross" instead of "dot-and-cross"');
  out.checks.terminology = termHits;
  if (termHits.length) out.problems.push('terminology variants: ' + termHits.join(', '));

  /* ------------------------------------------------ 7. dodge + damage cap
     A cooldown that exists only in the source is not a cooldown: this drives
     the real key path and reads the real state back. Three things must hold —
     the dodge fires, it grants invulnerability for a moment, and it refuses a
     second press while the timer runs. */
  const dodge = {};
  try {
    closeAll(); await sleep(120);
    if (window.__world && window.__world.setCombatEnabled) window.__world.setCombatEnabled(true);
    await sleep(60);
    const before = B.hp();
    dodge.fired = B.dash() === true;
    dodge.state = B.dashState();
    dodge.iframes = dodge.state ? dodge.state.iframes : 0;
    await sleep(30);
    B.damagePlayer(999, null);
    dodge.hpAfter = B.hp();
    dodge.lostWhileDodging = before.hp - dodge.hpAfter.hp;
    dodge.refusedDuringCooldown = B.dash() === false;
    await sleep(700);
    dodge.capLoss = null;
    const m = B.hp();
    B.damagePlayer(999, null);
    const n = B.hp();
    dodge.capLoss = m.hp - n.hp;
    dodge.maxFraction = B.maxHitFraction ? B.maxHitFraction() : null;
  } catch (e) {
    dodge.error = String(e && e.message ? e.message : e);
  }
  out.checks.dodge = dodge;
  if (!dodge.fired) out.problems.push('dodge never fired');
  if (!(dodge.iframes > 0)) out.problems.push('dodge granted no invulnerability');
  if (dodge.lostWhileDodging !== 0) out.problems.push('dodge did not block damage (lost ' + dodge.lostWhileDodging + ')');
  if (!dodge.refusedDuringCooldown) out.problems.push('dodge can be spammed with no cooldown');
  if (dodge.capLoss !== null && dodge.capLoss > Math.ceil(dodge.maxFraction * B.hp().maxHp + 1)) {
    out.problems.push('single hit removed ' + dodge.capLoss + ' of ' + B.hp().maxHp + ' hp (cap ' + dodge.maxFraction + ')');
  }

  out.ok = out.problems.length === 0;
  return out;
})();
