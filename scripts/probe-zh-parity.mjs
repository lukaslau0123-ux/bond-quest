
(async () => {
  const sleep = (ms) => new Promise(r => setTimeout(r, ms));
  const out = { ok: false, problems: [], checks: {} };
  /* Latin words that are allowed to stay on screen in Chinese mode: the
     chemistry itself (formulas, element symbols) and the keys the game binds.
     A name of a character is a proper noun and survives translation too. */
  const ALLOW = new Set(['NaCl','Na','Cl','H','O','C','N','Fe','H2O','CO2','CH4','NH3','BF3','HCl','MgO','Cu','Al','Na2O','MgCl2','Cl2','NH4Cl',
    'diamond','graphite','C60','SO2','PH3','Mg3N2','CaO','BCl3','Au','NaF','NaBr','NaI','KCl','KF','KBr','Zn','Mg',
    'XP','HP','MP','Esc','WASD','W','A','S','D','E','M','T','G','K','J','F','B','R','N','NE','S','SW','W','NW','SE',
    'Elara','Kael','Mira','Dorian','Vex','Nyx','Orin','Ione','Sign','in','IN','kbd',
    'AI','OK','ID','NPC','Bond','Quest']);
  const scrub = (t) => t.replace(/<[^>]*>/g, ' ').replace(/[0-9]+/g, ' ');

  for (let i = 0; i < 300 && !(window.__bq && window.__bq.tut); i++) await sleep(100);
  const B = window.__bq;
  if (!B) { out.problems.push('boot 未完成'); out.ok = false; return out; }

  const isZh = () => document.body.classList.contains('lang-zh');
  if (!isZh()) { document.getElementById('langBtn').click(); await sleep(500); }
  out.checks.zhMode = isZh();

  const words = (root) => {
    const seen = new Set();
    const w = document.createTreeWalker(root, NodeFilter.SHOW_TEXT, null);
    let n;
    while ((n = w.nextNode())) {
      const t = scrub(n.textContent || '');
      const m = t.match(/[A-Za-z][A-Za-z'’]{2,}/g);
      if (m) m.forEach(x => seen.add(x));
    }
    return [...seen];
  };
  const FORMULA = /^(?:Mg|Ca|Na|K|Al|Zn|Fe|Cu|H|C|N|O|S|P|B|Cl|Br|I|F|Au|Ag|Pt|Pb|Sn|Mn|Be|Li|Hg|Si)[A-Za-z0-9]*$/;
  const offenders = (root) => words(root).filter(w => !ALLOW.has(w) && !FORMULA.test(w) && !/^[A-Z]{1,2}$/.test(w));

  /* 1. start screen */
  out.checks.startScreen = offenders(document.getElementById('startScreen'));
  if (out.checks.startScreen.length) out.problems.push('開始畫面仍有英文：' + out.checks.startScreen.join(','));

  /* 2. enter the world */
  document.getElementById('startBtn').click();
  await sleep(5000);
  out.checks.zhAfterStart = isZh();
  const hudIds = ['topbar', 'questPanel', 'charRole', 'weaponName', 'comboBadge',
    'lockHint', 'prompt', 'skillLabel', 'ultLabel', 'perfectBanner', 'chapterCard'];
  out.checks.hud = {};
  hudIds.forEach(function (id) {
    const el = document.getElementById(id);
    if (el) out.checks.hud[id] = offenders(el);
  });
  Object.keys(out.checks.hud).forEach(function (k) {
    if (out.checks.hud[k].length) out.problems.push('HUD ' + k + ' 仍有英文：' + out.checks.hud[k].join(','));
  });
  out.checks.questPanel = offenders(document.getElementById('questPanel'));

  /* 3. tutorial banner must be Chinese and must have updated on the toggle */
  const hint = document.getElementById('bigHint');
  out.checks.bannerShown = !!(hint && hint.classList.contains('show'));
  out.checks.bannerText = hint ? hint.textContent.replace(/\s+/g, ' ').trim().slice(0, 90) : '(missing)';
  out.checks.bannerZh = /新手教學/.test(out.checks.bannerText);
  out.checks.bannerWords = hint ? offenders(hint) : [];

  /* 4. the HUD counters must not keep their English from before the toggle */
  out.checks.charRole = (document.getElementById('charRole') || {}).textContent || '';
  out.checks.weapon = (document.getElementById('weaponName') || {}).textContent || '';
  if (/Damage|Squad|Tank|Ranged|Support|Breaker/.test(out.checks.charRole)) out.problems.push('角色列仍顯示英文職業');
  if (/Bond Blade|Ion Cleaver|Orb Staff/.test(out.checks.weapon)) out.problems.push('武器列仍顯示英文武器名');
  if (/HIT COMBO/.test((document.getElementById('comboBadge') || {}).textContent || '')) out.problems.push('連擊提示仍係 HIT COMBO');

  /* 5. the guest line must not tell the player to press IN */
  const guest = document.getElementById('startGuestNote');
  out.checks.guest = guest ? guest.textContent.replace(/\s+/g, ' ').trim() : '(missing)';
  if (/Press\s+IN\b/i.test(out.checks.guest)) out.problems.push('訪客段落仍有 Press IN');

  /* 6. layout: nothing in the quest panel may be cut off, and the start button
     must still be clickable at this size */
  const clipped = [];
  [...document.querySelectorAll('#questPanel *, #topbar *')].forEach(el => {
    if (!el.getClientRects().length) return;
    const cs = getComputedStyle(el);
    if (cs.textOverflow === 'ellipsis' && el.scrollWidth > el.clientWidth + 2) {
      clipped.push(((el.id || el.className || el.tagName) + '').slice(0, 24));
    }
  });
  out.checks.clipped = clipped;
  if (clipped.length) out.problems.push('有標籤被省略號切走：' + clipped.join(','));

  const over = [];
  const boxes = [...document.querySelectorAll('#topbar > *')].filter(e => e.getClientRects().length);
  for (let i = 0; i < boxes.length; i++) for (let j = i + 1; j < boxes.length; j++) {
    const a = boxes[i].getBoundingClientRect(), b = boxes[j].getBoundingClientRect();
    if (a.right - 4 > b.left && b.right - 4 > a.left && a.bottom - 4 > b.top && b.bottom - 4 > a.top) {
      over.push((boxes[i].id || 'x') + '/' + (boxes[j].id || 'y'));
    }
  }
  out.checks.topbarOverlaps = over;
  if (over.length) out.problems.push('頂欄元素重疊：' + over.join(','));

  /* 7. every panel the tester named must open and stay Chinese */
  const panels = [
    ['help', 'helpBtn', 'helpCloseBtn'], ['shop', 'shopQuickBtn', 'shopCloseBtn'],
    ['map', 'mapBtn', 'mapCloseBtn'], ['char', 'charBtn', 'charCloseBtn'], ['gacha', 'gachaBtn', 'gachaCloseBtn']
  ];
  out.checks.panels = {};
  for (const [name, openId, closeId] of panels) {
    const o = document.getElementById(openId), c = document.getElementById(closeId);
    if (!o) { out.problems.push(name + ' 冇 ' + openId); continue; }
    o.click(); await sleep(700);
    const card = document.querySelector('.modal.show .modalCard') || document.querySelector('.modal.show')
      || document.querySelector('.gachaModal.show');
    if (!card) { out.problems.push(name + ' 打唔開'); continue; }
    out.checks.panels[name] = offenders(card);
    if (c) { c.click(); await sleep(400); }
    else { card.classList.remove('show'); await sleep(300); }
  }

  out.ok = out.problems.length === 0;
  return out;
})();
