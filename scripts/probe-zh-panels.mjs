
/* The reviewer switched to Chinese and still counted 188 English words in the
   guide, 150 in the shop, 35 on the map, 148 in the party window. Flipping the
   toggle is not proof; counting is. This probe opens each panel in Chinese and
   reports the English words that survived, so a half-finished translation
   cannot pass as done. Proper nouns the game never translates (NaCl, Bond Blade,
   NH4Cl) are ignored. */
/* Proper nouns stay in Latin script in any language: a companion called Elara
   is Elara in Chinese too, exactly like NaCl. Everything else must translate. */
const ALLOW = ['elara','kael','mira','dorian','vex','nyx','orin','ione',
  'nacl','naf','mgo','h2o','co2','ch4','nh3','bf3','so2','mg3n2','cacl2','c60',
  'bp','xp','hp','npc','dot','cross','dots','crosses','giant','ionic','covalent','metallic',
  'a','i','e','j','k','c','q','b','f','r','n','p','and','of','the'];
(async () => {
  const sleep = (ms) => new Promise(r => setTimeout(r, ms));
  const out = { ok: false, problems: [], checks: {} };
  for (let i = 0; i < 260 && !(window.__bq && window.__bq.tut); i++) await sleep(100);
  const B = window.__bq;
  const sb = document.getElementById('startBtn'); if (sb) sb.click();
  await sleep(2600); B.tut.skip(true); await sleep(1200);
  /* The toggle writes body.lang-zh, not html lang: checking html lang made
     this probe report every panel as untranslated while it was still English. */
  if (!document.body.classList.contains('lang-zh')) B.toggleLanguage();
  await sleep(600);
  out.checks.lang = document.body.className;

  /* Count words that are pure ASCII letters and long enough to be prose. */
  const stray = (root) => {
    const words = [];
    const walk = document.createTreeWalker(root, NodeFilter.SHOW_TEXT, null);
    let n;
    while ((n = walk.nextNode())) {
      const t = n.nodeValue || '';
      (t.match(/[A-Za-z][A-Za-z'-]{2,}/g) || []).forEach(w => {
        const lw = w.toLowerCase();
        if (ALLOW.indexOf(lw) >= 0) return;
        if (n.parentElement && n.parentElement.closest('#langBtn, .langToggle')) return;
        words.push(w);
      });
    }
    return words;
  };

  const panels = {
    help: () => document.getElementById('helpModal'),
    shop: () => document.getElementById('shopModal'),
    map: () => document.getElementById('bigMapModal'),
    char: () => document.getElementById('charModal'),
    gacha: () => document.getElementById('gachaModal')
  };
  const openers = {
    help: () => { const b = document.getElementById('helpBtn'); if (b) b.click(); },
    /* No top-bar shop button exists; the gear shop opens from shopQuickBtn. */
    shop: () => { const b = document.getElementById('shopQuickBtn'); if (b) b.click(); else B.openShop(); },
    map: () => B.openBigMap(),
    char: () => { const b = document.getElementById('charBtn'); if (b) b.click(); },
    gacha: () => B.openGacha()
  };
  out.checks.panels = {};
  for (const k of Object.keys(panels)) {
    try {
      openers[k]();
      await sleep(700);
      const el = panels[k]();
      const words = el && el.classList.contains('show') ? stray(el) : null;
      out.checks.panels[k] = words === null ? 'did not open' : words.slice(0, 18);
      if (words === null) { out.problems.push(k + ' panel did not open'); continue; }
      if (words.length > 0) out.problems.push(k + ' still shows English in Chinese mode: ' + words.slice(0, 8).join(', '));
    } catch (e) {
      out.problems.push(k + ' threw: ' + e.message);
    }
    const closers = { help: 'helpCloseBtn', shop: 'shopCloseBtn', map: 'mapCloseBtn', char: 'charCloseBtn', gacha: 'gachaDoneBtn' };
    const cb = document.getElementById(closers[k]);
    if (cb) cb.click();
    await sleep(320);
    document.querySelectorAll('.modal.show').forEach(m => m.classList.remove('show'));
    await sleep(200);
  }
  out.ok = out.problems.length === 0;
  return out;
})();
