/* Page-side audit used by probe-zh-parity.mjs.  Runs INSIDE the browser.
   Opens each panel named in bq-brief-zh2.md, reads the text that is actually
   visible, and reports any Latin word that has no business being in the
   Chinese build. */
(async () => {
  const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
  const out = { ok: false, problems: [], checks: {} };
  for (let i = 0; i < 300 && !(window.__bq && window.__bq.tut); i++) await sleep(100);
  const B = window.__bq;
  if (!B) { out.problems.push('boot 未完成'); return out; }

  const isZh = () => document.body.classList.contains('lang-zh');
  if (!isZh()) { document.getElementById('langBtn').click(); await sleep(600); }
  out.checks.zhMode = isZh();

  // Enter the world and skip the walk tutorial so panels are reachable.
  const sb = document.getElementById('startBtn');
  if (sb && sb.getClientRects().length) { sb.click(); await sleep(2600); }
  if (B.tut && B.tut.step && B.tut.step() > 0) { B.tut.skip(true); await sleep(1000); }

  const ALLOW = new Set([
    'NaCl','Na','Cl','H','O','C','N','Fe','H2O','CO2','CH4','NH3','BF3','HCl','MgO','Cu','Al','Na2O','MgCl2','Cl2','NH4Cl',
    'diamond','graphite','C60','SO2','PH3','Mg3N2','CaO','BCl3','Au','NaF','NaBr','NaI','KCl','KF','KBr','Zn','Mg',
    'XP','HP','MP','Esc','WASD','Shift','Enter','Tab','Space',
    'W','A','S','D','E','M','T','G','K','J','F','B','R','N','Q','C','H','I','L',
    'NE','SW','NW','SE','IN','Sign','ON','OFF','AI','OK','ID','NPC','XP',
    'Elara','Kael','Mira','Dorian','Vex','Nyx','Orin','Ione',
    'F4E','pH'
  ]);
  const FORMULA = /^(?:Mg|Ca|Na|K|Al|Zn|Fe|Cu|H|C|N|O|S|P|B|Cl|Br|I|F|Au|Ag|Pt|Pb|Sn|Mn|Be|Li|Hg|Si)[A-Za-z0-9]*$/;
  // stat labels / very short UI tokens that are allowed as-is
  const SHORT = /^[A-Z]{1,3}$/;

  const visibleText = (root) => {
    const chunks = [];
    const w = document.createTreeWalker(root, NodeFilter.SHOW_TEXT, null);
    let n;
    while ((n = w.nextNode())) {
      const el = n.parentElement;
      if (!el) continue;
      // skip hidden nodes
      if (!el.getClientRects().length) continue;
      let hidden = false;
      for (let p = el; p && p !== document.body; p = p.parentElement) {
        const cs = getComputedStyle(p);
        if (cs.display === 'none' || cs.visibility === 'hidden' || parseFloat(cs.opacity) === 0) { hidden = true; break; }
      }
      if (hidden) continue;
      const t = (n.nodeValue || '').replace(/[0-9]+/g, ' ');
      const m = t.match(/[A-Za-z][A-Za-z'’]{2,}/g);
      if (m) m.forEach((x) => chunks.push(x));
    }
    return chunks;
  };
  const offenders = (root) => [...new Set(visibleText(root))].filter((word) =>
    !ALLOW.has(word) && !FORMULA.test(word) && !SHORT.test(word));

  const closeAll = () => {
    try { B.tut && B.tut.hide && B.tut.hide(); } catch (e) { }
    document.querySelectorAll('.modal.show, .gachaModal.show, #glossaryDrawer.show').forEach((m) => m.classList.remove('show'));
    // Panels with a close hook need that hook: dropping only the class leaves
    // paused true, which makes openCharModal()/openDaily() refuse to open.
    [() => B.mis.close(), () => B.review.close(), () => B.index.close(), () => B.record.close(),
     () => B.review.close(), () => B.wp.close && B.wp.close(), () => B.more.close()].forEach((fn) => {
      try { fn(); } catch (e) { }
    });
    try {
      for (let i = 0; i < 8; i++) document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
    } catch (e) { }
  };

  // id -> how to open.  Everything the brief names, plus the ones reachable via
  // the QA hooks, so we truly open every panel rather than sampling five.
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
    ['beacon', 'beaconModal', () => document.getElementById('qpBeaconBtn').click()],
    ['dotcross', 'dotcrossModal', () => { const n = B.NODES.find((x) => x.dc); B.openDotCross(n || { id: 'qa', dc: 'dc-nacl', type: 'chest' }); }],
    ['dialog', 'dialogModal', () => { const n = B.NODES.find((x) => x.compound); B.openDialog(n); }],
    ['vocab', 'vocabModal', () => { const n = B.NODES.find((x) => x.term); B.openVocab(n); }],
    ['summary', 'summaryModal', () => B.showSummary()],
    ['lessonWrap', 'lessonWrapModal', () => B.lesson.open()],
    ['glossary', 'glossaryDrawer', () => B.openGlossary()] 
  ];

  out.checks.panels = {};
  for (const [name, id, open] of panels) {
    closeAll();
    await sleep(180);
    try { open(); } catch (e) { out.problems.push(name + ' 打開時出錯: ' + e.message); continue; }
    await sleep(520);
    const el = document.getElementById(id);
    if (!el) { out.problems.push(name + ' 冇 #' + id); continue; }
    if (!el.classList.contains('show')) { out.problems.push(name + ' 打唔開（冇 show）'); continue; }
    const bad = offenders(el);
    out.checks.panels[name] = { words: bad.slice(0, 8), count: bad.length };
    if (bad.length) out.problems.push(name + ' 仍有英文：' + bad.slice(0, 6).join(', '));
  }
  closeAll();

  // Mixed-language phrases that must never appear in Chinese mode.
  const mixed = ['什麼 bond', '· +9 gold', 'STREAK ×', '去 Chem Lab', 'bond 把'];
  out.checks.mixedPhrases = {};
  for (const phrase of mixed) {
    let found = false;
    panels.forEach(([name, id, open]) => { /* text scanned below from the live DOM */ });
    const all = visibleText(document.body).join(' ');
    // Joining visible tokens with spaces handles spacing differences; do NOT
    // fall back to document.body.textContent - inline <script> text is not on
    // screen and produced a false STREAK hit in the first run.
    found = all.indexOf(phrase.replace(/\s+/g, ' ')) >= 0;
    out.checks.mixedPhrases[phrase] = found;
    if (found) out.problems.push('中文模式仍有中英夾雜：' + phrase);
  }

  // Every .kicker must be Chinese in Chinese mode.
  const kickers = [];
  document.querySelectorAll('.kicker').forEach((el) => {
    if (!el.getClientRects().length) return;
    const t = (el.textContent || '').trim();
    if (!t) return;
    const words = t.match(/[A-Za-z]{3,}/g) || [];
    const meaningful = words.filter((w) => !ALLOW.has(w) && !FORMULA.test(w) && !SHORT.test(w));
    if (meaningful.length) kickers.push({ id: el.id || '(no id)', text: t.slice(0, 60), words: meaningful });
  });
  out.checks.englishKickers = kickers;
  if (kickers.length) out.problems.push('仍有英文 kicker：' + kickers.slice(0, 3).map((k) => k.id + '=' + k.text).join(' / '));

  // Section 8: in English mode the four named titles must stay English.
  // Switching language only refreshes panels that are currently open, so the
  // titles have to be read with their own panel open, in English mode.
  closeAll(); await sleep(200);
  if (isZh()) { document.getElementById('langBtn').click(); await sleep(500); }
  out.checks.enMode = !isZh();
  const enPanels = [
    ['helpTitle', 'helpModal', () => document.getElementById('helpBtn').click()],
    ['dailyTitle', 'dailyModal', () => document.getElementById('dailyBtn').click()],
    ['glossaryHead', 'glossaryDrawer', () => B.openGlossary()],
    ['indexTitle', 'indexModal', () => B.index.open()]
  ];
  out.checks.enTitles = {};
  for (const [id, wrapId, open] of enPanels) {
    closeAll(); await sleep(150);
    try { open(); } catch (e) { }
    await sleep(450);
    const el = document.getElementById(id);
    const actual = el ? (el.textContent || '').trim() : '(missing)';
    out.checks.enTitles[id] = actual;
    const want = { helpTitle: 'Game guide', dailyTitle: 'Daily 3-question set', glossaryHead: 'Glossary', indexTitle: 'Compound index' }[id];
    if (actual !== want) out.problems.push('en 模式標題不對: ' + id + ' = ' + actual + ' (期望 ' + want + ')');
  }
  closeAll();
  out.ok = out.problems.length === 0;
  return out;
})();
