// 建置後的守門檢查。任何一項失敗即 exit 1，阻止壞版本上線。
import { readFileSync, existsSync, statSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
import path from 'node:path';
import { ROOT } from './lib.mjs';

const MIN_KB = 600;                 // 正常約 810 KB，太細代表組裝不完整
const FILES = ['data.js', 'story.js', 'local.js', 'models-preview.js', 'models-variants.js', 'ambient.js', 'swords-preview.js', 'world.js', 'game.js'];
const PLACEHOLDERS = ['/*__CSS__*/', '/*__THREE__*/', '/*__DATA__*/', '/*__STORY__*/', '/*__LOCAL__*/', '/*__MODELS__*/', '/*__VARIANTS__*/', '/*__AMBIENT__*/', '/*__WORLD__*/', '/*__GAME__*/'];
const REQUIRED = ['id="questPanel"', 'id="bigMapModal"', 'id="wpModal"', 'id="guildModal"', 'id="shopModal"', 'id="coachCard"'];

const rootHtml = path.join(ROOT, 'index.html');
const siteHtml = path.join(ROOT, 'site', 'index.html');

const results = [];
function test(name, fn) {
  try { fn(); results.push({ ok: true, name }); }
  catch (e) { results.push({ ok: false, name, err: e.message }); }
}
function must(cond, msg) { if (!cond) throw new Error(msg); }

/* Readability assertions must survive a deliberate type-scale change. A rule's
   px value is scaled by scripts/apply-scale.mjs, so an assertion that pins the
   old number fails while the CSS is correct and the text is bigger than ever.
   sizeAtLeast() reads the number the rule actually carries and compares it to
   the floor the assertion is protecting. */
function sizeAtLeast(css, ruleRe, min, what) {
  const rule = ruleRe.exec(css);
  must(rule, '搵唔到規則：' + what);
  const m = /font-size:\s*([0-9.]+)px/.exec(rule[0]);
  must(m, what + ' 冇 font-size');
  const px = parseFloat(m[1]);
  must(px >= min, what + ' 字級 ' + px + 'px 低過下限 ' + min + 'px');
  return px;
}

/* The built page carries developer comments, CSS and script bodies. None of
   them is player-facing prose, but a naive text sweep reads all three, so the
   language gates strip them first. */
function stripMarks(src) {
  return String(src)
    .replace(/<style[\s\S]*?<\/style>/gi, ' ')
    .replace(/<script[\s\S]*?<\/script>/gi, ' ')
    .replace(/<!--[\s\S]*?-->/g, ' ');
}
/* Same idea for JS source: block and line comments are notes to the next
   reader, not copy a player can see. */
/* A player-facing sentence, not code: it carries several words, at least one
   space-separated lowercase word, and no syntax that only a developer writes. */
function looksLikeProse(s) {
  if (typeof s !== 'string' || s.length < 25) return false;
  if (/[<>{}$\[\]]/.test(s)) return false;
  if (/[=;]|&&|=>|\bfunction\b/.test(s)) return false;
  const words = s.trim().split(/\s+/).filter((w) => /^[A-Za-z][A-Za-z'’,.!?—-]*$/.test(w));
  return words.length >= 5;
}
function stripComments(src) {
  return String(src)
    .replace(/\/\*[\s\S]*?\*\//g, ' ')
    .split('\n')
    .map((l) => l.replace(/(^|[^:])\/\/.*$/, '$1'))
    .join('\n');
}

let html = '';
test('根目錄 index.html 存在', () => {
  must(existsSync(rootHtml), '找不到 index.html，請先執行 build');
  html = readFileSync(rootHtml, 'utf8');
});

test(`檔案體積 >= ${MIN_KB} KB`, () => {
  const kb = statSync(rootHtml).size / 1024;
  must(kb >= MIN_KB, `只有 ${kb.toFixed(0)} KB，疑似組裝不完整`);
});

test('site/index.html 與根目錄一致', () => {
  must(existsSync(siteHtml), '找不到 site/index.html');
  const a = statSync(rootHtml).size;
  const b = statSync(siteHtml).size;
  must(a === b, `大小不一致（${a} vs ${b} bytes），Deploy 目錄未同步`);
});

test('沒有殘留佔位符', () => {
  const found = PLACEHOLDERS.filter((p) => html.includes(p));
  must(found.length === 0, `殘留 ${found.join(', ')}`);
});

test('script 標籤數量平衡', () => {
  const open = (html.match(/<script\b/gi) || []).length;
  const close = (html.match(/<\/script>/gi) || []).length;
  must(open === close, `<script> ${open} 個 vs </script> ${close} 個`);
});

test('HTML 結構完整', () => {
  must(/<\/html>\s*$/i.test(html), '結尾缺少 </html>');
});

test('關鍵 UI 節點存在', () => {
  const miss = REQUIRED.filter((id) => !html.includes(id));
  must(miss.length === 0, `缺少 ${miss.join(', ')}`);
});

test('原始 JS 語法正確', () => {
  for (const f of FILES) {
    const r = spawnSync(process.execPath, ['--check', path.join(ROOT, '_src', f)], { encoding: 'utf8' });
    must(r.status === 0, `${f}：${(r.stderr || '').split('\n').filter(Boolean).slice(0, 2).join(' ')}`);
  }
});

// 全英文介面守門：語言標記生效，且标志性的舊中文 UI 文案不得殘留。
// 只檢查 UI 標記串，不檢查 data.js 的 zh 雙語數據（那些是資料，不會渲染）。
const UI_EN_MARKERS = [
  '<html lang="en">',
];
const UI_ZH_LEGACY = [
  '開始探索', '任務 MISSION', '按 E 互動', '遊戲說明', '目前目標',
  '化學鍵 3D 開放世界', '取得驗證碼 Get code', '重看新手引導',
];
test('介面已全英文化', () => {
  const miss = UI_EN_MARKERS.filter((s) => !html.includes(s));
  must(miss.length === 0, `缺少英文標記：${miss.join(', ')}`);
  const legacy = UI_ZH_LEGACY.filter((s) => html.includes(s));
  must(legacy.length === 0, `仍殘留舊中文文案：${legacy.join(', ')}`);
});

/* Bilingual copy discipline. Every learner-facing string ships as an en/zh pair
   and wxCard/textOf fall back to English when zh is empty, so an empty zh is
   invisible in English and silent in Chinese — the worst kind of gap. A
   blanking pass once left the dot-and-cross error cards with zh: '' , which
   meant a Chinese player pressing Check on any main-line chest got nothing
   to read. An empty pair is now always a failure, and every en/zh literal in
   the source must contain real letters or CJK characters, not punctuation
   left behind by a deletion. */
test('雙語文案冇空字串，中英都真正有內容', () => {
  const cjk = /[\u4e00-\u9fff]/;
  const latin = /[A-Za-z]/;
  for (const f of ['data.js', 'game.js']) {
    const src = readFileSync(path.join(ROOT, '_src', f), 'utf8');
    const found = [];
    for (const m of src.matchAll(/\b(zh|en):\s*(['"])(.*?)\2/g)) {
      found.push({
        lang: m[1],
        body: m[3],
        line: src.slice(0, m.index).split('\n').length,
      });
    }
    /* Group by line so a deliberate sentinel can be recognised: { en:'—', zh:'—' }
       is the "no such option" marker and is identical in both languages, which
       is not the same thing as one language having been blanked out. */
    const byLine = new Map();
    for (const e of found) {
      if (!byLine.has(e.line)) byLine.set(e.line, []);
      byLine.get(e.line).push(e);
    }
    const bad = [];
    for (const [line, entries] of byLine) {
      for (const e of entries) {
        const body = e.body;
        const wordy = cjk.test(body) || latin.test(body);
        if (!body.trim()) {
          const twin = entries.find((o) => o !== e && !o.body.trim());
          if (!twin) bad.push(`${f}:${line} ${e.lang} is empty`);
          continue;
        }
        if (wordy) continue;
        /* Punctuation-only: allowed only when the other language on the same
           line carries exactly the same mark, i.e. an intentional sentinel. */
        const twin = entries.find((o) => o !== e && o.body === body);
        if (!twin) bad.push(`${f}:${line} ${e.lang} has no words: ${JSON.stringify(body.slice(0, 24))}`);
      }
    }
    must(bad.length === 0, bad.slice(0, 6).join(' · '));
  }

  /* Counting keys is not a reliable test: a translated string wraps onto the
     next line and a value may begin with a variable, so en and zh counts
     legitimately differ. Check the shape instead — every object literal that
     carries an `en` key must also carry a `zh` key, or one language is served
     no sentence at all. */
  for (const f of ['data.js', 'game.js']) {
    const src = readFileSync(path.join(ROOT, '_src', f), 'utf8');
    const orphans = [];
    for (const m of src.matchAll(/\{\s*en:/g)) {
      let depth = 0;
      let end = -1;
      for (let i = m.index; i < src.length; i++) {
        if (src[i] === '{') depth++;
        else if (src[i] === '}') { depth--; if (depth === 0) { end = i; break; } }
      }
      if (end < 0) continue;
      const body = src.slice(m.index, end);
      if (!/\bzh:/.test(body)) {
        orphans.push(`${f}:${src.slice(0, m.index).split('\n').length}`);
      }
    }
    must(orphans.length === 0, `以下中英對照缺少 zh：${orphans.slice(0, 6).join(' · ')}`);
  }
});

// Tutorial escape hatch. A player who has finished the story must never be
// trapped in the five-step lesson again, so three things have to stay true:
// the banner carries its own exit button, the game can mark the lesson done,
// and the "already taught?" test consults progress rather than only this
// browser's localStorage.
const TUT_GUARDS = [
  'id="bhSkip"',                    // visible exit on the banner itself
  'function tutSkip(',              // the exit path exists
  'function tutMarkDone(',          // finishing writes the flag through one gate
  'function tutorialHasNothingToTeach(', // existing saves are recognised from progress
  'tutNoTargetLeft(',               // step 3 cannot freeze on a missing target
];
test('教學有逃生口，舊存檔唔會再卡住', () => {
  const miss = TUT_GUARDS.filter((s) => !html.includes(s));
  must(miss.length === 0, `缺少 ${miss.join(', ')}`);
});

// Readability floor. Raised twice at the player's request (12 -> 14 -> 17):
// the sheet was authored around 9-12 px labels, which is unreadable on a
// 1440x900 laptop and worse on a phone. FLOOR is the single number to bump
// when the floor moves; keep it equal to the smallest size in styles.css.
const FLOOR_PX = 17;

test(`字級下限 >= ${FLOOR_PX}px，且無 pxpx 破損`, () => {
  const css = readFileSync(path.join(ROOT, '_src', 'styles.css'), 'utf8');
  const bad = [];
  const sizes = [];
  for (const m of css.matchAll(/font-size:\s*([0-9.]+)px/g)) {
    sizes.push(parseFloat(m[1]));
    if (parseFloat(m[1]) < FLOOR_PX) bad.push(m[1] + 'px');
  }
  /* The `font:` shorthand carries a size too (font:800 14px/1.2 ui-sans-serif);
     a remap script once produced `16.2pxpx` here, which silently killed the
     whole declaration. Check both the floor and the doubled unit. */
  for (const m of css.matchAll(/font:\s*[^;{}]*?\b([0-9.]+)px\s*\//g)) {
    sizes.push(parseFloat(m[1]));
    if (parseFloat(m[1]) < FLOOR_PX) bad.push('font shorthand ' + m[1] + 'px');
  }
  must(bad.length === 0, `仍有 ${bad.length} 個小於 ${FLOOR_PX}px：${[...new Set(bad)].join(', ')}`);
  const doubled = css.match(/[0-9.]+px\s*px/g);
  must(!doubled, `字級單位破損：${doubled ? doubled[0] : ''}`);
  // A remap that lifts the small sizes can overshoot and invert the scale, so
  // distinct sizes must stay distinct and ordered. 0.1 px neighbours (15.6 and
  // 15.7) legitimately map a hair apart, so only exact collisions are fatal.
  const distinct = [...new Set(sizes)];
  must(distinct.length >= 20, `字級層級被壓平：只剩 ${distinct.length} 個不同大小`);
});

/* A single unbalanced quote silently deletes the rest of the stylesheet, and
   nothing above notices: the sizes before the break still look right, and the
   browser just stops parsing. This is not hypothetical - styles.css:1024 held
   `content:'??` (the glyph's bytes mangled, the closing quote swallowed), so
   only 446 of 1184 rules ever applied. Footer buttons fell back to Chrome's
   default 13.3px Arial and every rule appended after that line did nothing,
   which read as "my CSS edits are being ignored". Walk the file the way a
   parser does - tracking strings and comments - and fail on an unterminated
   string or unbalanced brace. */
test('樣式表冇未閂嘅字串或括號（一個引號會令之後全部規則失效）', () => {
  const css = readFileSync(path.join(ROOT, '_src', 'styles.css'), 'utf8');
  const problems = [];
  let inComment = false;
  let quote = null;
  let quoteAt = 0;
  let depth = 0;
  let line = 1;
  for (let i = 0; i < css.length; i++) {
    const ch = css[i];
    const next = css[i + 1];
    if (ch === '\n') line++;
    if (inComment) {
      if (ch === '*' && next === '/') { inComment = false; i++; }
      continue;
    }
    if (quote) {
      if (ch === '\\') { i++; continue; }
      if (ch === quote) quote = null;
      else if (ch === '\n') {
        problems.push(`第 ${quoteAt} 行字串未閂就換行（${quote}）`);
        quote = null;
      }
      continue;
    }
    if (ch === '/' && next === '*') { inComment = true; i++; continue; }
    if (ch === '"' || ch === "'") { quote = ch; quoteAt = line; continue; }
    if (ch === '{') depth++;
    else if (ch === '}') {
      depth--;
      if (depth < 0) { problems.push(`第 ${line} 行多咗一個 }`); depth = 0; }
    }
  }
  if (quote) problems.push(`第 ${quoteAt} 行起的字串到檔尾都未閂（${quote}）`);
  if (inComment) problems.push('註解到檔尾都未閂');
  must(depth === 0, `大括號不平衡：淨低 ${depth} 個未閂`);
  must(problems.length === 0, problems.slice(0, 3).join('；'));
});

// The lift must not flatten the hierarchy the designer drew. Note that
// letter-spaced section LABELS (.qpTitle, .qpTag) are intentionally smaller
// than the body they head - that ordering was already true before scaling
// (14.9 px label vs 15.1 px body), so only the pairs that encoded real
// hierarchy are asserted here.
test('字級層級仍然遞增，冇被壓平', () => {
  const css = readFileSync(path.join(ROOT, '_src', 'styles.css'), 'utf8');
  const sizeOf = (sel) => {
    const m = css.match(new RegExp(sel.replace(/\./g, '\\.') + '\\{[^}]*font-size:\\s*([0-9.]+)px'));
    return m ? parseFloat(m[1]) : null;
  };
  const pairs = [
    ['.qiName', '.qiSub'],   // quest item name  > its sub-line
    ['.qpName', '.qpDesc'],  // quest title     > description
    ['.qpDist', '.qpStep'],  // distance value  > step counter
    ['.qpProg', '.qpBear'],
  ];
  for (const [a, b] of pairs) {
    const va = sizeOf(a);
    const vb = sizeOf(b);
    if (va === null || vb === null) continue;
    must(va >= vb, `${a} (${va}px) 應該不小於 ${b} (${vb}px)`);
  }
  // ...and the tiers must still be visibly apart, not collapsed to one size.
  const sizes = [...new Set(
    [...css.matchAll(/font-size:\s*([0-9.]+)px/g)].map((m) => parseFloat(m[1])),
  )].sort((x, y) => x - y);
  must(sizes.length >= 20, `字級層級被壓平：只剩 ${sizes.length} 個不同大小`);
  must(sizes[sizes.length - 1] / sizes[0] >= 2, '大字與小字差距不足 2 倍');
});

/* Bigger type means the 390 px layout is tight, and the tutorial banner is the
   one thing that must always be readable. Measured once at 390x844: the banner
   used to sit on top of the HP/skill/ult meters and the touch cluster. These
   assertions pin the two fixes that cleared it, so a later restyle cannot put
   the coaching text back under the buttons. */
test('教學期間手機 banner 唔會壓住血量計同按鈕', () => {
  const css = readFileSync(path.join(ROOT, '_src', 'styles.css'), 'utf8');
  const js = readFileSync(path.join(ROOT, '_src', 'game.js'), 'utf8');
  must(
    /body\.tut-active #hpMeter,body\.tut-active #skillMeter,body\.tut-active #ultMeter(?:,body\.tut-active #dodgeMeter)?\{display:none\}/.test(css),
    '教學期間仍然顯示血量／技能／怒氣計，會壓住手機 banner',
  );
  const lift = css.match(/body\.tut-active #bigHint\.bh\{bottom:([0-9.]+)px/);
  must(lift !== null, '教學期間 banner 冇抬高，會同手機按鈕簇重疊');
  must(parseFloat(lift[1]) >= 240, `教學期間 banner 只抬高 ${lift[1]}px，仍會撞到按鈕簇`);
  /* Two assertions here used to pin the literal source shape of the deferral:
     `{ pendingChapter = ch; return; }` followed by `if (pendingChapter) {`.
     showChapter() now returns a boolean and the flush goes through
     flushTrialDeferrals(), so both literals stopped matching while the
     behaviour was intact - and the deploy gate failed on a correct build.
     Assert the behaviour: the tut-active guard parks the card and returns
     without painting, and some path later replays the parked card. */
  const tutGuard = /contains\('tut-active'\)\)\s*\{\s*pendingChapter = ch;\s*return (?:false|undefined|null);?\s*\}/.exec(js);
  must(tutGuard, '章節卡冇喺教學期間讓路，會蓋住 banner 頂部');
  must(
    /flushTrialDeferrals/.test(js) &&
    /if \(pendingChapter\)|pendingChapter \|\| pendingZoneCard/.test(js),
    '被推遲的章節卡冇喺教學完結後補播',
  );
  // A 360x640 phone cannot show the map, the banner and the buttons at once.
  must(
    /@media \(max-height:700px\)\{[^}]*body\.tut-active #minimap\{display:none\}/.test(
      css.replace(/\n\s*/g, ''),
    ),
    '矮身手機喺教學期間冇收起小地圖，banner 會壓住佢',
  );
});

/* The tutorial is the only place every player is guaranteed to look, so it now
   carries the F4E lesson itself. The five steps must walk the official
   three-question flow (elements → electrons → bond type) plus the lone/bond
   pair count and the structure check, in that order, and every step must have
   both a tag and a line - an empty step would leave a hole in the lesson. */
test('教學五步每步都有化學知識點', () => {
  const js = readFileSync(path.join(ROOT, '_src', 'game.js'), 'utf8');
  const tags = [
    'QUESTION 1 · THE ELEMENTS',
    'QUESTION 2 · THE ELECTRONS',
    'QUESTION 3 · THE BOND TYPE',
    'IF IT IS COVALENT · THE PAIRS',
    'ONE MORE CHECK · STRUCTURE',
  ];
  for (const t of tags) must(js.includes(t), `教學缺少「${t}」這一步的化學標題`);
  // The order must match the official question order, not just be present.
  const at = tags.map((t) => js.indexOf(t));
  for (let i = 1; i < at.length; i++) {
    must(at[i] > at[i - 1], `教學化學概念的次序亂了：「${tags[i]}」出現在「${tags[i - 1]}」之前`);
  }
  must(/chemShort:/.test(js), '教學冇為矮身手機準備精簡版化學句');
  must(/S\.chem && S\.chem\.line/.test(js), '教學 banner 冇渲染化學層');
});

test('教學 banner 有化學層與核心玩法迴圈', () => {
  const tpl = readFileSync(path.join(ROOT, '_src', 'template.html'), 'utf8');
  const css = readFileSync(path.join(ROOT, '_src', 'styles.css'), 'utf8');
  must(/class="bhChem"/.test(tpl), 'banner 缺少化學層容器');
  must(/bhChemTag/.test(tpl) && /bhChemLine/.test(tpl), 'banner 化學層缺少標題或內文節點');
  for (const tag of ['Elements', 'Electrons', 'Bond type', 'Pairs', 'Structure']) {
    must(tpl.includes(tag), `banner 核心迴圈缺少「${tag}」一環`);
  }
  must(/\.bhChem\[hidden\]\{display:none\}/.test(css), '隱藏的化學層仍然佔位，會撐高 banner');
  must(/\.bhLoop\[hidden\]\{display:none\}/.test(css), '隱藏的迴圈圖仍然佔位，會撐高 banner');
});

/* The chemistry line made the banner ~100 px taller, and on a 360x640 screen it
   grew up out of the top of the viewport (measured top: -60 px) because it was
   anchored to the bottom. It is now pinned from the top and the top bar yields
   for the duration of the lesson; both facts are asserted so a later tweak to
   `bottom` cannot resurrect the off-screen banner. */
test('矮身手機教學 banner 由頂部錨定，唔會出界', () => {
  const css = readFileSync(path.join(ROOT, '_src', 'styles.css'), 'utf8')
    .replace(/\/\*[\s\S]*?\*\//g, '')   // comments would defeat the brace matching below
    .replace(/\r/g, '')
    .replace(/\n\s*/g, '');
  /* Anchored on the rule itself, not on "the first max-width:620px block in the
     file": adding another phone block anywhere above this one changed which
     @media the regex locked onto, and it started reading a tablet rule at
     bottom:252px instead of the short-screen one. A test that depends on the
     order of unrelated blocks fails for the wrong reason. */
  const banner = css.match(/body\.tut-active #bigHint\.bh\{([^}]*)\}/g) || [];
  must(banner.length > 0, '矮身手機冇為教學 banner 定位置');
  const topAnchored = banner.some((r) => /top:\s*[0-9.]+px/.test(r) && /bottom:\s*auto/.test(r));
  must(topAnchored, '矮身手機教學 banner 仍然由底部錨定，內容加長會頂出畫面');
  must(!banner.some((r) => /bottom:\s*[0-9]+px/.test(r) && /top:\s*[0-9.]+px/.test(r)),
    '矮身手機教學 banner 同時有 top 同 bottom 值，會同自己打架');
  // The short-screen block must also hand the top bar back to the banner.
  must(/body\.tut-active #topbar\{display:none\}/.test(css),
    '矮身手機教學期間 topbar 冇讓位，banner 冇足夠高度放化學句');
});

/* The chemistry layer made the banner taller, and at 390x844 its tallest
   bilingual step ended 3 px above the minimap's bottom edge - a collision that
   would come back the moment a translation gained a word. Fixing it with a 3 px
   nudge would be a guess, so two structural guards are asserted instead: the
   map gives up a third of its size during coaching, and game.js re-measures the
   painted banner and hides the map when the two still overlap. */
test('手機教學 banner 唔會壓住小地圖（縮圖 + 實測避讓）', () => {
  const css = readFileSync(path.join(ROOT, '_src', 'styles.css'), 'utf8')
    .replace(/\/\*[\s\S]*?\*\//g, '');
  const shrink = css.match(/body\.tut-active #minimap\{([^}]*)\}/);
  must(shrink !== null, '教學期間小地圖冇縮細，banner 加長就會壓上去');
  const w = shrink[1].match(/width:\s*([0-9.]+)px/);
  must(w !== null && Number(w[1]) <= 120, `教學期間小地圖仍然 ${w ? w[1] : '?'}px 闊，冇為 banner 讓位`);
  must(
    /body\.tut-cramped #minimap\{display:none\}/.test(css),
    '冇 tut-cramped 逃生規則，長譯文仍然會壓住小地圖',
  );
  const js = readFileSync(path.join(ROOT, '_src', 'game.js'), 'utf8');
  must(/function tutFit\(\)/.test(js), 'game.js 冇 tutFit()，冇人量度實際重疊');
  must(/overlapX > 2 && overlapY > 2/.test(js), 'tutFit() 冇真正比對 banner 同小地圖的面積');
  must(/document\.body\.classList\.add\('tut-cramped'\)/.test(js), 'tutFit() 偵測到重疊都冇收起小地圖');
  must(
    /classList\.contains\('tut-active'\)\) tutFit\(\)/.test(js),
    '視窗改變大小後冇重新量度，轉向後 banner 可能又壓住小地圖',
  );
  must(
    /document\.body\.classList\.remove\('tut-cramped'\)/.test(js),
    '教學結束冇清 tut-cramped，小地圖會消失',
  );
});

/* Every `body.tut-active` rule used to live inside the <=620 px block, so an
   iPad (768 px) received none of them and the banner landed on the quest panel
   and the thumb cluster on all five steps. It was also half-width there: a fixed
   element with `left:50%` and no width shrink-to-fits against the 50% it was
   offered, which wrapped the chemistry line to four lines. */
test('觸控平板教學 banner 有讓位，唔會半寬換行', () => {
  const css = readFileSync(path.join(ROOT, '_src', 'styles.css'), 'utf8')
    .replace(/\/\*[\s\S]*?\*\//g, '')
    .replace(/\r/g, '')
    .replace(/\n\s*/g, '');
  const block = css.match(/@media \(min-width:621px\)\{(.*)$/);
  must(block !== null, '冇為 >620px 的觸控裝置寫任何教學讓位規則');
  const banner = block[1].match(/body\.is-touch\.tut-active #bigHint\.bh\{([^}]*)\}/);
  must(banner !== null, '平板教學 banner 冇獨立定位');
  must(
    /width:\s*min\([0-9]+px,calc\(100vw - [0-9]+px\)\)/.test(banner[1]),
    '平板教學 banner 冇設實際寬度，fixed + left:50% 只會拿到半個畫面',
  );
  must(/top:\s*[0-9.]+px/.test(banner[1]), '平板教學 banner 仍然由底部錨定');
  must(
    /body\.is-touch\.tut-active #questPanel\{transform:translateX\(-118%\)/.test(block[1]),
    '平板教學期間任務面板冇讓位，會壓住 banner',
  );
  must(
    /body\.is-touch\.tut-active #hpMeter,body\.is-touch\.tut-active #skillMeter,body\.is-touch\.tut-active #ultMeter\{display:none\}/.test(block[1]),
    '平板教學期間三個計仍然顯示，banner 冇位放化學句',
  );
  const js = readFileSync(path.join(ROOT, '_src', 'game.js'), 'utf8');
  must(
    !/tut-cramped'\);\s*if \(innerWidth > 620\) return;/.test(js),
    'tutFit() 仍然在 620px 就停手，平板重疊永遠測唔到',
  );
});

/* Every compound must state its own particles. The table drifted once already:
   MgO was missing, so the LOOK card fell back to one chip reading "MgO / METAL"
   — the whole formula presented as a single metal particle. */
test('每個化合物都有自己嘅元素卡，冇跌返 fallback', () => {
  const js = readFileSync(path.join(ROOT, '_src', 'game.js'), 'utf8');
  const dj = readFileSync(path.join(ROOT, '_src', 'data.js'), 'utf8');
  const start = js.indexOf('const ELEMENT_PARTS');
  const end = js.indexOf('\n};', start);
  must(start > 0 && end > start, '找不到 ELEMENT_PARTS 表');
  /* Entries are not one-per-line: single-element substances are packed several
     to a line (al, fe, na, cu, zn, au are all on one). Anchor on the brace that
     opens the table instead of on line starts. */
  const have = new Set(
    [...js.slice(start, end).matchAll(/(?:^|[{,\s])([a-z0-9]+):\s*\[\[/g)].map((m) => m[1]),
  );

  const cs = dj.indexOf('const COMPOUNDS = [');
  const ce = dj.indexOf('\n];', cs);
  must(cs > 0 && ce > cs, '找不到 COMPOUNDS 表');
  const need = [...dj.slice(cs, ce).matchAll(/\{ id:'([a-z0-9]+)', f:'/g)].map((m) => m[1]);
  must(need.length >= 60, `化合物數量異常：${need.length}`);

  const missing = need.filter((id) => !have.has(id));
  must(missing.length === 0, `以下化合物冇元素卡，會顯示整條化學式做單一粒子：${missing.join(', ')}`);
  /* The fallback itself must parse symbols rather than echo the formula. */
  must(/matchAll\(\/\[A-Z\]\[a-z\]\?\/g\)/.test(js), '元素卡 fallback 仍然原樣印化學式，唔會拆元素符號');
});

/* A misconception distractor is the only place the game names a wrong idea and
   then says why it is wrong; the correct-answer explanation never does that job.
   Two kinds of main-line node exist, and each needs its own guard: NPC nodes run
   the classification chain (so they need a trap), while chest nodes run the
   dot-and-cross puzzle (which has no trap mechanism at all, only a hint). */
test('主線六個講解節點都有誤解干擾項，寶箱節點有雙語提示', () => {
  const dj = readFileSync(path.join(ROOT, '_src', 'data.js'), 'utf8');
  const cs = dj.indexOf('const COMPOUNDS = [');
  const ce = dj.indexOf('\n];', cs);
  must(cs > 0 && ce > cs, '找不到 COMPOUNDS 表');

  const byId = new Map();
  const byFormula = new Map();
  for (const b of dj.slice(cs, ce).split(/\n  \{ id:'/).slice(1).map((x) => "id:'" + x)) {
    const id = (b.match(/^id:'([a-z0-9]+)'/) || [])[1];
    if (!id) continue;
    byId.set(id, b);
    const f = (b.match(/,\s*f:'([^']+)'/) || [])[1];
    if (f) byFormula.set(f, id);
  }

  /* Chest nodes reach their compound through a DOTCROSS entry, whose compound
     field is the formula string, so resolve that to a COMPOUNDS id first. */
  const ds = dj.indexOf('const DOTCROSS = [');
  const dcBlock = dj.slice(ds, dj.indexOf('\n];', ds));
  const dcFormula = new Map();
  for (const m of dcBlock.matchAll(/\{ id:'(dc-[a-z0-9]+)', compound:'([^']+)'/g)) {
    dcFormula.set(m[1], m[2]);
  }

  /* One node per line, so parse by line: every NPC carries a nested label
     object that defeats a single brace regex. */
  const ns = dj.indexOf('const NODES = [');
  const lines = dj.slice(ns, dj.indexOf('\n];', ns)).split('\n').filter((l) => /main:1/.test(l));
  const mains = lines.map((l) => {
    const node = (l.match(/\{ id:'(n\d)'/) || [])[1];
    const compound = (l.match(/compound:'([a-z0-9]+)'/) || [])[1];
    const dc = (l.match(/dc:'(dc-[a-z0-9]+)'/) || [])[1];
    return { node, chest: !!dc, id: compound || (dc ? byFormula.get(dcFormula.get(dc) || '') : null), dc };
  });
  must(mains.length === 9, `主線節點數量異常：${mains.length}`);
  const unresolved = mains.filter((m) => !m.id || !byId.has(m.id)).map((m) => m.node);
  must(unresolved.length === 0, `主線節點對應不到化合物：${unresolved.join(', ')}`);

  /* Chests run the dot-and-cross puzzle: no trap, but the hint must exist in
     both languages or a stuck player has nothing to read. */
  for (const m of mains.filter((x) => x.chest)) {
    const dx = dcBlock.indexOf(`{ id:'${m.dc}'`);
    must(dx > 0, `寶箱節點 ${m.node} 找不到對應的 dot-and-cross 題目 ${m.dc}`);
    const body = dcBlock.slice(dx, dcBlock.indexOf('\n\n', dx));
    must(/hint:\{\s*en:'[^']+',/.test(body) && /zh:'[^']+'/.test(body),
      `寶箱 ${m.dc}（主線 ${m.node}）缺少雙語提示`);
  }

  const npcs = mains.filter((x) => !x.chest);
  must(npcs.length >= 6, `講解型主線節點數量異常：${npcs.length}`);
  const noTrap = npcs.filter((m) => !/trap:\{/.test(byId.get(m.id))).map((m) => `${m.node}/${m.id}`);
  must(noTrap.length === 0, `以下主線講解節點冇誤解干擾項：${noTrap.join(', ')}`);

  /* A trap only fires if its step exists in that compound's own chain.
     Countable atoms in giant covalent structures retain their pair step. */
  /* Mirror structureKind() instead of reading the literal tag: the structure
     step is now derived from the bond type, so a compound with no `struct:` in
     its record still gets the step and a trap on it still lands. Reading only
     the tag would under-count every derived chain and wrongly pass a dead trap. */
  /* A trap stores the KIND it belongs to as a number from the original
     five-question chain (1 comp, 2 ebeh, 3 bond, 4 pairs). The dialog now walks
     the two hands-on steps first and offers the rest as a bonus round, so a
     trap survives as long as its KIND is somewhere in that compound's chain -
     position no longer means anything. A trap on a metal that claims to be a
     counting question still can never fire, because metals carry no pair count. */
  const bondOf = (b) => Number((b.match(/bond:(\d)/) || [])[1]);
  const TRAP_KIND = { 1: 'comp', 2: 'ebeh', 3: 'bond', 4: 'pairs' };
  const bad = [];
  for (const m of mains) {
    const b = byId.get(m.id);
    const step = Number((b.match(/trap:\{\s*step:(\d)/) || [])[1]);
    if (!step) continue;
    const kind = TRAP_KIND[step];
    const bond = bondOf(b);
    const countsPairs = bond !== 3;
    const inChain = kind === 'comp' || kind === 'ebeh' || kind === 'bond' ||
      (kind === 'pairs' && countsPairs);
    if (!inChain) bad.push(`${m.node}/${m.id} trap step ${step} (${kind}) 唔喺鏈上`);
  }
  must(bad.length === 0, `干擾項落在不存在的步驟，永遠唔會顯示：${bad.join(', ')}`);

  /* The counting step matches on the wrong pair of numbers, so a step-4 trap
     must carry them or it can never be recognised. */
  for (const m of mains) {
    const b = byId.get(m.id);
    if (/trap:\{\s*step:4/.test(b)) {
      must(/trap:\{\s*step:4,\s*lone:\d+,\s*bond:\d+/.test(b),
        `${m.id} 的計數干擾項缺少 lone/bond 數值，永遠配不上玩家輸入`);
    }
  }
});

/* ---- bond duel ----
   The duel is arithmetic, so the arithmetic itself is the test. If someone
   retunes DUEL_RULES and accidentally makes a clean run fail to break the
   guardian (or makes guessing a winning strategy), this fails before shipping.
   Computed from the constants rather than hard-coded expectations, so a
   deliberate retune still passes as long as it keeps the three properties. */
test('鍵結決鬥算術：全對必勝、一次失手仍可勝、兩次失手必敗', () => {
  const dj = readFileSync(path.join(ROOT, '_src', 'data.js'), 'utf8');
  const num = (k) => Number((new RegExp(k + ':\\s*([0-9.]+)').exec(dj.slice(dj.indexOf('const DUEL_RULES')) ) || [])[1]);
  const maxHp = num('maxHp'), cleanMul = num('cleanMul'), sloppyMul = num('sloppyMul'), healPct = num('healPct');
  must(maxHp > 0 && cleanMul > 0 && sloppyMul > 0, 'DUEL_RULES 數值缺失');
  must(cleanMul > sloppyMul, 'cleanMul 必須大於 sloppyMul，否則「一次答對」冇回報');

  /* A step-by-step simulation of duelResolve/duelMiss rather than a closed-form
     sum, because the real code mutates hp in the same order: miss (heal, only
     when hp>0), then hit (damage). Writing it the same way means the test fails
     if the runtime ever reorders those two operations. */
  const runDuel = (steps, slips) => {
    const base = Math.ceil(maxHp / Math.max(2, steps));
    const heal = Math.round(maxHp * healPct);
    let hp = maxHp;
    for (let i = 0; i < steps; i++) {
      const slip = i < slips;
      if (slip && heal > 0 && hp > 0) hp = Math.min(maxHp, hp + heal);
      hp = Math.max(0, hp - Math.round(base * (slip ? sloppyMul : cleanMul)));
      if (hp <= 0) return 0;   // defeated: later steps never land
    }
    return hp;
  };

  /* Reachable step counts. dialogKinds() gives 3, plus the counting step when the
     compound has pair data, plus the structure
     step - which structureKind() now derives for every compound, so the shortest
     real chain is 4 and the longest is 5. Three is kept in the sweep because it
     is still the arithmetic boundary if a future rule drops a step. */
  /* Sizing the bar to the whole chain broke this in the obvious way: a player
     who stopped after the two-question core could not finish a guardian sized
     for five. The divisor is now the core length, so the sweep starts at two.

     Two answers is the one length where a single slip cannot break the guardian
     - the arithmetic leaves it on 10 hp. That is deliberate and is what makes
     the bonus round worth opening: every bonus answer deals damage too. What
     must never bend is the two ends: a clean sweep always breaks it, and two
     slips never do, at any length. */
  for (const steps of [2, 3, 4, 5]) {
    must(runDuel(steps, 0) === 0, `${steps} 步全對仍然未擊破（剩 ${runDuel(steps, 0)}），全對必須必勝`);
    must(runDuel(steps, 2) > 0, `${steps} 步兩次失手竟然仍可擊破，亂試變成必勝策略`);
    if (steps >= 3) {
      must(runDuel(steps, 1) === 0, `${steps} 步一次失手後仍然未擊破（剩 ${runDuel(steps, 1)}），一次失手應該仍可勝`);
    } else {
      must(runDuel(steps, 1) > 0, `${steps} 步一次失手竟然即贏，等於冇代價`);
    }
  }
});

/* Requirement (g) of the brief is about telling a giant ionic lattice, a giant
   covalent network, a metallic lattice and a simple molecular substance apart.
   That comparison is the last step of the chain, so a compound with no structure
   kind is a compound that can never be asked the question the requirement is
   named after. Only 24 of 67 records carried a `struct:` tag, so the other 43
   were silently exempt; structureKind() now derives it from the bond type. */
test('每個化合物都會被問到結構，冇一個靜靜雞豁免', () => {
  const dj = readFileSync(path.join(ROOT, '_src', 'data.js'), 'utf8');
  const gj = readFileSync(path.join(ROOT, '_src', 'game.js'), 'utf8');
  const seg = dj.slice(dj.indexOf('const COMPOUNDS'), dj.indexOf('const NODES'));
  const recs = [];
  const re = /\{\s*id:'([a-z0-9]+)',\s*f:'([^']+)'/g;
  let m;
  while ((m = re.exec(seg))) {
    const start = m.index;
    const nxt = seg.indexOf("{ id:'", start + 5);
    const body = seg.slice(start, nxt > 0 ? nxt : seg.length);
    recs.push({
      id: m[1],
      bond: Number((body.match(/bond:(\d)/) || [])[1]),
      struct: (body.match(/struct:'([a-z]+)'/) || [])[1] || null
    });
  }
  must(recs.length === 67, `化合物數目應該係 67，實際 ${recs.length}`);

  const DERIVE = { 1: 'lattice', 2: 'simplemol', 3: 'metallic' };
  const breakage = recs.filter((r) => !r.struct && !DERIVE[r.bond]);
  must(breakage.length === 0,
    `以下化合物既冇 struct: 標籤、bond 又唔係 1/2/3，結構步永遠唔會出現：${breakage.map((r) => r.id).join(', ')}`);

  /* The one place the derivation could be wrong is a covalent structure that is
     NOT a small molecule. Diamond and graphite are giant covalent networks;
     C₆₀ is a molecular solid (separate cage molecules, low melting point). Both
     must stay explicitly tagged, so a future edit that deletes a tag fails here
     instead of teaching the wrong structure. */
  const giant = ['diamond', 'graphite', 'sio2'];
  const untagged = giant.filter((id) => {
    const r = recs.find((x) => x.id === id);
    return !r || r.struct !== 'giantcov';
  });
  must(untagged.length === 0,
    `巨型共價結構冇標明 giantcov（會被當成簡單分子）：${untagged.join(', ')}`);

  const silica = recs.find((r) => r.id === 'sio2');
  const silicaData = dj.slice(dj.indexOf("id:'sio2'"), dj.indexOf("id:'sio2'") + 500);
  must(silica && /struct:'giantcov'/.test(silicaData) && /pairs:\{sym:'Si', lone:0, bond:4\}/.test(silicaData),
    'SiO₂ 必須以 Si 為中心、0 對孤對和 4 對鍵對加入巨型共價網絡');
  must(silicaData.includes('each O bridges two Si atoms') && silicaData.includes('no separate SiO₂ molecules'),
    'SiO₂ 說明必須描述氧橋接兩個矽原子，不能將其當作獨立分子');
  must(gj.includes('each O bridges 2 Si atoms') && gj.includes('4 single Si–O bonds'),
    'SiO₂ 電子對圖必須顯示四條 Si–O 單鍵和氧橋接');
  must(gj.includes('Silicon dioxide (SiO₂) is another') && gj.includes('each O bridges two Si atoms'),
    '巨型共價結構解釋必須準確包含 SiO₂ 網絡');
  must(/sio2:\s*\[\['Si',\s*'METALLOID'\],\s*\['O',\s*'NON-METAL'\]\]/.test(gj) &&
    gj.includes('A metalloid + a non-metal') && gj.includes('Silicon is a metalloid and oxygen is a non-metal'),
    'SiO₂ 元素題必須準確標示 Si 為類金屬、O 為非金屬');

  const c60rec = recs.find((r) => r.id === 'c60');
  must(c60rec && c60rec.struct === 'fullerene',
    'C₆₀ 必須標明 struct:fullerene（分子固體），否則會被當成巨型共價網絡');

  /* And the derivation must agree with every tag that does exist, or the same
     compound would be classified differently depending on which code path ran. */
  const clash = recs.filter((r) => r.struct && DERIVE[r.bond] && r.struct !== DERIVE[r.bond] && r.struct !== 'giantcov' && r.struct !== 'fullerene');
  must(clash.length === 0,
    `struct 標籤同 bond 推導互相矛盾：${clash.map((r) => `${r.id} ${r.struct} vs ${DERIVE[r.bond]}`).join(', ')}`);

  must(/if \(c\.bond === 1\) return 'lattice';/.test(gj), 'structureKind() 冇由 bond 推導 ionic');
  must(/if \(c\.bond === 2\) return 'simplemol';/.test(gj), 'structureKind() 冇由 bond 推導 covalent');
  must(/if \(c\.bond === 3\) return 'metallic';/.test(gj), 'structureKind() 冇由 bond 推導 metallic');
});

test('鍵結決鬥已接進答題鏈，且唔會阻礙完成任務', () => {
  const gj = readFileSync(path.join(ROOT, '_src', 'game.js'), 'utf8');
  const css = readFileSync(path.join(ROOT, '_src', 'styles.css'), 'utf8');
  const dj = readFileSync(path.join(ROOT, '_src', 'data.js'), 'utf8');
  // data
  must(/const DUEL_RULES\s*=\s*\{/.test(dj), '缺少 DUEL_RULES');
  must(/const DUEL_GUARDIANS\s*=\s*\{/.test(dj), '缺少 DUEL_GUARDIANS');
  // Coaching must not introduce a mechanic the player has not met yet, so the
  // practice run has to resolve every miss with zero recovery.
  must(/practiceHealPct:\s*0(?!\d)/.test(dj), '教學決鬥會回血，會喺新手教學加入未教過嘅機制');
  must(/d\.practice \? DUEL_RULES\.practiceHealPct : DUEL_RULES\.healPct/.test(gj),
    'duelMiss 冇區分教學與正式決鬥嘅回血');
  for (const fam of ['ionic', 'covalent', 'metallic']) {
    must(new RegExp("family:'" + fam + "'").test(dj), `DUEL_GUARDIANS 缺少 ${fam} 家族`);
  }
  // runtime
  must(/function duelBegin\(c, node\)/.test(gj), '缺少 duelBegin()');
  must(/function duelResolve\(clean\)/.test(gj), '缺少 duelResolve()');
  must(/function duelMiss\(\)/.test(gj), '缺少 duelMiss()');
  must(/function duelMarkup\(\)/.test(gj), '缺少 duelMarkup()');
  must(/function refreshDuelBar\(\)/.test(gj), '缺少 refreshDuelBar()');
  must(/function awardDuelDefeat\(\)/.test(gj), '缺少 awardDuelDefeat()');
  // wired into every entry point
  must(/dlg = \{[^}]*kinds,\s*practice: trainingRun \};\s*duelBegin\(c, node\);/.test(gj.replace(/\n\s*/g, ' ')) ||
       /duelBegin\(c, node\);/.test(gj), 'openDialog 冇開決鬥');
  must((gj.match(/duelResolve\(\(dlg\.tries \|\| 0\) === 0\)/g) || []).length >= 2,
    '只有一個答題入口計決鬥傷害（pickOption 與 checkPairs 都要）');
  must((gj.match(/duel: duelMiss\(\)/g) || []).length >= 2, '只有一個入口計失手');
  must(/return duelMarkup\(\) \+/.test(gj), '決鬥血條冇掛入 questionShell（所有步都會見到）');
  must(/a\.duel \? duelStrikeMarkup\(a\.duel\)/.test(gj), '答題回饋冇顯示傷害');
  must(/refreshDuelBar\(\);/.test(gj), '答題後冇更新血條');
  must(/const duelReward = duelWon \? awardDuelDefeat\(\) : null;/.test(gj), '擊破冇發獎勵');
  must(/const duelWon = !!\(duel && duel\.defeated\)/.test(gj),
    'finishDialog 冇讀決鬥結果');
  // the duel must never gate completion
  must(!/if \(!duelWon\) return/.test(gj) && !/if \(duelWon\) \{\s*done\.add/.test(gj),
    '決鬥結果竟然會擋住任務完成');
  // style
  must(/\.duelBar\{/.test(css), '缺少 .duelBar 樣式');
  must(/\.duelStrike\.clean\{/.test(css) && /\.duelStrike\.sloppy\{/.test(css) && /\.duelStrike\.miss\{/.test(css),
    '決鬥回饋三種狀態樣式不齊');
  must(/\.duelRecap\{/.test(css), '缺少 .duelRecap 樣式');
});

test('決鬥有節奏：階段轉換會提示，終結一擊只在真正能結束時宣告', () => {
  const gj = readFileSync(path.join(ROOT, '_src', 'game.js'), 'utf8');
  const dj = readFileSync(path.join(ROOT, '_src', 'data.js'), 'utf8');
  const css = readFileSync(path.join(ROOT, '_src', 'styles.css'), 'utf8');

  must(/phaseAt:\s*\[\s*0\.\d+\s*,\s*0\.\d+\s*\]/.test(dj), 'DUEL_RULES 缺少 phaseAt 兩個門檻');
  must(/function duelPhase\(hp, maxHp\)/.test(gj), '缺少 duelPhase()');
  must(/function duelFinisher\(\)/.test(gj), '缺少 duelFinisher()');
  /* The stance must be derived from hp in ONE place. If the label and the bar
     colour each recompute their own thresholds they can disagree after a
     re-render, which is exactly the bug this replaces. */
  const phaseReads = (gj.match(/duelPhase\(/g) || []).length;
  must(phaseReads >= 3, `duelPhase() 只有 ${phaseReads} 處調用，血條與標籤應該共用同一個判定`);
  must(!/d\.hp <= d\.maxHp \* 0\.34/.test(gj) && !/d\.hp <= d\.maxHp \* 0\.67/.test(gj),
    '仲有地方自己用寫死的 0.34/0.67 判階段，會同 phaseAt 講唔同嘅話');
  must(/SFX\.phase\(nowPhase\)/.test(gj), '階段轉換冇提示音');
  must(/phase\(n\) \{/.test(gj), 'SFX 缺少 phase() 音色');
  must(/duelBar\.stance/.test(css) && /@keyframes duelTurn\{/.test(css), '階段轉換冇視覺提示');
  must(/\.duelBar\.p1 \.duelFill\{/.test(css) && /\.duelBar\.p2 \.duelFill\{/.test(css),
    '階段冇改變血條顏色，玩家睇唔出守衛狀態變了');
  /* The finisher must be arithmetic, not a guess. A stance-based announcement
     promises a kill on the fourth of five questions that it cannot deliver. */
  must(/d\.hp <= Math\.round\(d\.base \* DUEL_RULES\.cleanMul\)/.test(gj),
    '終結判定必須用實際傷害計（hp <= base*cleanMul），唔可以只靠階段');
  must(/const fin = !d\.defeated && duelFinisher\(\);/.test(gj),
    '決鬥血條冇在出題時就宣告終結一擊');
  must(/duelBar\.fin\{/.test(css) && /\.duelFin\{/.test(css), '終結一擊冇視覺標記');
  // the finisher must be announced BEFORE answering, not only in the strike report
  must(/fin \? \'<span class="duelFin">\'/.test(gj), '終結標記冇出現在出題時的標頭');
});

test('重練清單：答錯入清單、答對即刻清走、教學唔會污染清單', () => {
  const gj = readFileSync(path.join(ROOT, '_src', 'game.js'), 'utf8');
  const css = readFileSync(path.join(ROOT, '_src', 'styles.css'), 'utf8');
  const dj = readFileSync(path.join(ROOT, '_src', 'data.js'), 'utf8');
  const tj = readFileSync(path.join(ROOT, '_src', 'template.html'), 'utf8');
  must(/const REVIEW_RULES\s*=\s*\{[^}]*maxQueue:\s*\d+/.test(dj.replace(/\n\s*/g, ' ')), '缺少 REVIEW_RULES.maxQueue');
  // storage
  must(/const REVIEW_KEY = 'bq_review_v1'/.test(gj), '缺少獨立的 localStorage key，清單會同存檔撞車');
  must(/function loadReview\(\)/.test(gj) && /function saveReview\(\)/.test(gj), '缺少 loadReview/saveReview');
  must(/loadReview\(\);/.test(gj), 'initCombat 冇載入清單，重開之後清單會消失');
  // every wrong answer reaches the list, both entry points
  must((gj.match(/markWrong\(/g) || []).length >= 2, '只有一個答題入口記錄答錯（pickOption 與 checkPairs 都要）');
  must(/markWrong\('pairs'\)/.test(gj), '電子對那一步冇記錄答錯');
  // a miss is filed immediately, and the challenge end rewrites the whole entry
  must(/function markWrong\(kind\)/.test(gj), '缺少 markWrong()');
  must(/if \(!dlg\.practice\) reviewSet\(dlg\.c, dlg\.missedKinds \|\| \[\]\);/.test(gj),
    'finishDialog 冇用整條鏈覆寫清單，舊的錯誤會殘留');
  // training is a rehearsal: it must not fill the list for a new player
  must(!/reviewAdd\(dlg\.c, kind\);\s*\}\s*function finishDialog/.test(gj), '教學答錯會寫入清單');
  must(/if \(!dlg\.practice\) reviewSet/.test(gj), '教學完成會改寫清單');
  // answering right in the drill eventually removes the item — but only after a run
  must(/function reviewClear\(c, kind\)/.test(gj), '缺少 reviewClear()，答對都清唔走');
  must(/reviewClear\(it\.c, it\.kind\)/.test(gj), '重練答對冇清走項目，清單會永遠唔清');
  /* One correct answer must not clear a step. The drill asks one question with
     three options, so a guess would empty the list and destroy the record of
     what was actually broken. The step has to be right clearStreak times in a
     row, and a wrong answer resets the run. */
  must(/clearStreak:\s*[2-9]/.test(dj.replace(/\n\s*/g, ' ')), 'clearStreak 必須 >= 2，一次答對就清走等於用猜測洗清單');
  must(/const need = Math\.max\(1, Number\(REVIEW_RULES\.clearStreak\) \|\| 1\);/.test(gj),
    'reviewClear 冇讀 clearStreak，仍然一次答對就清');
  must(/if \(run >= need\)/.test(gj), 'reviewClear 冇比較連續答對次數');
  must(/return \{ cleared: false, streak: run, need: need \};/.test(gj),
    'reviewClear 冇回報「仲未清、已連續幾次」，玩家會以為答對冇用');
  must(/it\.streaks\[kind\] = 0;/.test(gj), '答錯冇重設連續答對次數，錯一次再對一次就可以清走');
  must(/run\.items\.push\(it\);/.test(gj),
    '未清走嘅步驟冇重新排入本次重練，玩家會見到清單仲有但練習已完');
  must(/stillKept \? '<p class="reviewKept">'/.test(gj), '答對但未清走時冇解釋，玩家會以為答錯咗');
  must(/\.reviewKept\{/.test(css), '缺少 .reviewKept 樣式');
  // the streak has to survive a reload and a sign-in too
  must(/streaks: reviewStreaks\(it\.streaks, kinds\)/.test(gj), '讀存檔時冇還原連續答對次數');
  must(/streaks: Object\.assign\(\{\}, it\.streaks \|\| \{\}\)/.test(gj), 'snapshotProgress 冇帶連續答對次數');
  // the list must survive a reload and a sign-in
  must(/review: \(function \(\)/.test(gj), 'snapshotProgress 冇帶清單，換機就冇咗');
  must(/if \(p\.review && typeof p\.review === 'object'\)/.test(gj), 'applyProgress 冇還原清單');
  // ui
  must(/id="reviewModal"/.test(tj), '缺少 #reviewModal');
  must(/id="reviewBtn"/.test(tj), '缺少 HUD 入口按鈕');
  must(/id="helpReviewBtn"/.test(tj), 'Help 面板冇入口');
  must(/reviewOpen \|\|/.test(gj), 'syncPaused 冇計 reviewOpen，背景世界會繼續跑');
  must(/function openReview\(\)/.test(gj) && /function closeReview\(\)/.test(gj), '缺少 openReview/closeReview');
  must(/\$\('reviewBtn'\)\.addEventListener\('click', openReview\)/.test(gj), 'HUD 按鈕冇接上');
  must(/\.reviewCard\{/.test(css) && /\.reviewRow\{/.test(css) && /\.reviewTag\{/.test(css),
    '缺少重練清單樣式');
});

/* Two classes of silent breakage cost real debugging time, so both are now
   gates rather than conventions. */
test('冇「font: … inherit」這種靜靜失效的字體宣告', () => {
  const css = readFileSync(path.join(ROOT, '_src', 'styles.css'), 'utf8').replace(/\/\*[\s\S]*?\*\//g, '');
  /* `font:` accepts a size and a family, never the keyword `inherit` as a
     family — the whole declaration is dropped and the element falls back to the
     browser's 13.33 px, which is exactly the bug this rule caught. */
  const bad = [];
  css.split('}').forEach((chunk) => {
    chunk.split(';').forEach((decl) => {
      const d = decl.trim();
      if (!d.startsWith('font:')) return;
      const after = d.slice(5).trim();
      const parts = after.split(/\s+/);
      if (parts.length >= 2 && /^inherit$/.test(parts[parts.length - 1])) bad.push(d.slice(0, 70));
    });
  });
  must(bad.length === 0, 'font 簡寫用 inherit 當字族，整條宣告會失效：' + bad.join(' | '));
});

test('彈出面板一定高過章節卡，唔會被蓋住', () => {
  const css = readFileSync(path.join(ROOT, '_src', 'styles.css'), 'utf8');
  /* The declarations can start after a newline or after another rule's brace, so
     anchor on the selector itself rather than on the preceding character. */
  const z = (sel) => {
    const m = css.match(new RegExp('(?:^|[\\n}])' + sel + '\\{[^}]*?z-index:\\s*(-?\\d+)'));
    return m ? Number(m[1]) : null;
  };
  const modal = z('\\.modal');
  const chapter = z('#chapterCard');
  must(modal !== null && chapter !== null, '搵唔到 .modal 或 #chapterCard 的 z-index');
  /* A chapter announcement used to outrank every modal at 62, so it painted
     over an open dialog, the miss list and the shop alike. */
  must(chapter < modal, `章節卡 z-index ${chapter} 高過面板 ${modal}，會蓋住對話框`);
  /* the review modal sits in the same stacking context, so it inherits .modal */
  must(/\.reviewCard\{/.test(css), '缺少 .reviewCard');
});

test('四個區域各有課程身份、強調色同到場音色', () => {
  const dj = readFileSync(path.join(ROOT, '_src', 'data.js'), 'utf8');
  const gj = readFileSync(path.join(ROOT, '_src', 'game.js'), 'utf8');
  const css = readFileSync(path.join(ROOT, '_src', 'styles.css'), 'utf8');
  const zn = dj.slice(dj.indexOf('const ZONES'));
  const body = zn.slice(0, zn.indexOf('/* ---------- classification'));
  for (const k of ['A', 'B', 'C', 'D']) {
    must(new RegExp("\\n  " + k + ": \\{").test(body), `ZONES 缺少 ${k} 區`);
  }
  /* A region that only differs in fog colour teaches nothing; each one has to
     declare which part of the lesson it owns. */
  const courses = body.match(/course:\{/g) || [];
  const hints = body.match(/hint:\{/g) || [];
  const accents = body.match(/accent:'#/g) || [];
  const tones = body.match(/tone:\[/g) || [];
  must(courses.length === 4, `只有 ${courses.length} 個區域寫了課程身份`);
  must(hints.length === 4, `只有 ${hints.length} 個區域寫了離開時的提醒`);
  must(accents.length === 4, `只有 ${accents.length} 個區域有自己的強調色`);
  must(tones.length === 4, `只有 ${tones.length} 個區域有自己的到場音色`);
  /* The card, the pill colour and the chime must all be wired up, not just
     declared in the data layer. */
  must(/function showZoneCard\(/.test(gj), '缺少 showZoneCard()');
  must(/function applyZoneAccent\(/.test(gj), '缺少 applyZoneAccent()');
  must(/applyZoneAccent\(k\);/.test(gj), '切換區域時冇套用強調色');
  must(/showZoneCard\(k, false\);/.test(gj), '切換區域時冇顯示區域卡');
  must(/SFX\.zone\(Z && Z\.tone\)/.test(gj), '切換區域時冇播區域音色');
  /* The arrival cue shipped silent once already: the method was written as
     `zone(tone)` and the parameter shadowed the tone() helper it calls, so every
     border crossing threw and nobody heard anything. Assert the shape that works
     (parameter named something else) and specifically reject the shadowing. */
  must(/zone\(pair\) \{/.test(gj), 'SFX.zone() 的參數必須叫 pair；叫 tone 會遮蔽同名的 tone() helper，令音色永遠播唔出');
  must(!/zone\(tone\) \{/.test(gj), 'SFX.zone(tone) 的參數遮蔽了 tone() helper，區域音色會拋 TypeError 而靜音');
  must(/\$\([\'"]zcKicker[\'"]\)/.test(gj), '區域卡冇寫入 zcKicker');
  must(/\$\([\'"]zcCourse[\'"]\)/.test(gj), '區域卡冇寫入課程身份');
  must(/id="zoneCard"/.test(readFileSync(path.join(ROOT, '_src', 'template.html'), 'utf8')), '模版缺少 #zoneCard');
  must(/#zoneCard\{/.test(css), 'CSS 缺少 #zoneCard');
  must(/--zone-accent/.test(css) && /var\(--zone-accent/.test(css), 'CSS 冇用區域強調色');
  /* A card that needs dismissing is another thing between the player and the
     world; this one has to retire on its own. */
  /* The zone card is the "you have arrived" banner. It used to hold the screen
     for 6.2 s, which is long enough to read every line twice and start waiting
     for it to leave; 3 s is the measured read-through time for the kicker, the
     name and the two-line hint. The assertion is a ceiling (<= 3500 ms) rather
     than an equality so a later polish pass can shorten it again. */
  const zc = gj.match(/zoneCardTimer = setTimeout\(function \(\) \{[\s\S]{0,200}?\}, (\d+)\);/);
  must(zc !== null, '區域卡唔會自己收走');
  must(Number(zc[1]) <= 3500, '區域卡顯示 ' + zc[1] + 'ms，太耐，玩家會呆等（要 <= 3500ms）');
  /* Assert the CALL, not the class name: zone-yield is toggled inside zoneFit()
     now, so a literal mention here would only prove a comment still exists. */
  must(/function showZoneCard[\s\S]{0,6000}?zoneFit\(\)/.test(gj),
    '區域卡冇量度同 HUD 有冇撞，玩家睇唔到卡後面嘅任務面板');
  /* The yield decision must be MEASURED against the card's own frame, not
     guessed from a viewport breakpoint: the guess left 1024x800 and 1152x800
     yielding nothing while the 520 px card still cut 90 and 26 px into the
     328 px panel. And it has to read offsetLeft/offsetWidth, not rects - the
     panel slides sideways while yielding, so a rect would oscillate. */
  const zfit = gj.slice(gj.indexOf('function cardCollides'), gj.indexOf('function zoneFit'));
  must(/getBoundingClientRect/.test(zfit) && /offsetLeft/.test(zfit) && /offsetWidth/.test(zfit),
    'zoneFit 冇用 offsetLeft/offsetWidth 靜態量度，收合或滑動中的面板會被誤判');
  /* Guard the CODE, not the prose. A comment that quotes the banned breakpoint
     - "the old version guessed `innerWidth < 900`" - is documentation of why the
     guess was wrong, and treating it as the offence made this guard fail on a
     file that is correct. Strip comments first; a real re-introduction still
     trips it because the statement itself survives the strip. */
  const codeOnly = (s) => s.replace(/\/\*[\s\S]*?\*\//g, ' ')
    .replace(/(^|[^:])\/\/[^\n]*/g, '$1');
  must(!/innerWidth\s*<\s*900/.test(codeOnly(gj)),
    'zoneFit 又用 viewport 斷點猜，1024 同 1152 闊度會漏');
  /* The chapter card sits in the same band and had no yield path at all:
     measured 90 px onto the quest panel at 1024x800. */
  const chFn = gj.slice(gj.indexOf('function showChapter'), gj.indexOf('function showChapter') + 4200);
  must(/zoneFit\(\)/.test(chFn), '章節卡冇量度同 HUD 有冇撞，會壓住任務面板');
  must(/\$\([\'"]questPanel[\'"]\)/.test(zfit) && /\$\([\'"]minimap[\'"]\)/.test(zfit) && /\$\([\'"]meterStack[\'"]\)/.test(zfit),
    'zoneFit 只睇任務面板，冇睇小地圖同計量條');
});

test('圖鑑只由答對解鎖，唔會因為行過就亮，亦唔會造假進度', () => {
  const gj = readFileSync(path.join(ROOT, '_src', 'game.js'), 'utf8');
  const css = readFileSync(path.join(ROOT, '_src', 'styles.css'), 'utf8');
  const tpl = readFileSync(path.join(ROOT, '_src', 'template.html'), 'utf8');
  const dj = readFileSync(path.join(ROOT, '_src', 'data.js'), 'utf8');

  must(/const INDEX_RULES = \{/.test(dj), '缺少 INDEX_RULES');
  must(/INDEX_KEY = 'bq_index_v1'/.test(gj), '圖鑑冇自己的儲存 key');
  must(/function indexMark\(c, kind\)/.test(gj), '缺少 indexMark()');
  /* The bit must be written from an answered step, never from a visit. Two
     call sites are exactly right: one MCQ step and one electron-count step. */
  const marks = gj.match(/indexMark\(/g) || [];
  must(marks.length >= 3, `indexMark() 只被呼叫 ${marks.length} 次，答對 MCQ 同電子對都要記`);
  must(/indexMark\(c, kind\);/.test(gj), 'MCQ 答對冇寫入圖鑑');
  must(/indexMark\(c, 'pairs'\);/.test(gj), '電子對答對冇寫入圖鑑');
  /* A compound with a structure step is five steps, not four: mastered has to
     use the same chain openDialog() builds or it can never be reached. */
  must(/function indexSteps\(c\)/.test(gj), '缺少 indexSteps()');
  must(/structureKind\(c\) && kinds\.indexOf\('structure'\) < 0/.test(gj), 'indexSteps() 冇計入結構步');
  /* Restoring an account must not invent entries for a save that predates the
     index; it may only replay what the save actually recorded. */
  must(/if \(p\.index && typeof p\.index === 'object'\)/.test(gj), 'applyProgress() 冇還原圖鑑');
  must(/index: \(function \(\)/.test(gj), 'snapshotProgress() 冇帶上圖鑑');
  must(/INDEX\.items\[id\] = mask & 31;/.test(gj), '圖鑑還原時冇驗證 bit mask');
  /* UI: entry, panel, panel flag and the pause hook. */
  must(/id="indexModal"/.test(tpl), '模版缺少 #indexModal');
  must(/id="indexBtn"/.test(tpl), '頂欄缺少圖鑑入口');
  must(/id="helpIndexBtn"/.test(tpl), '說明面板缺少圖鑑入口');
  must(/\$\([\'"]indexBtn[\'"]\)\.addEventListener/.test(gj), '圖鑑入口冇綁定');
  must(/\$\([\'"]indexCloseBtn[\'"]\)\.addEventListener/.test(gj), '圖鑑關閉鍵冇綁定');
  must(/\|\| reviewOpen \|\| indexOpen \|\|/.test(gj), 'syncPaused() 冇把圖鑑計入暫停條件');
  must(/#indexBtn\.ready\{/.test(css), '圖鑑入口冇 ready 樣式');
  must(/\.indexRow\.mastered\{/.test(css), '圖鑑缺少 mastered 樣式');
  must(/\.indexPip\.on\{/.test(css), '圖鑑缺少已答對的 pip 樣式');
  /* masteredAll must actually decide something. It shipped declared-but-unread,
     with indexState() hard-coding the same rule next to it, so the flag was a
     comment pretending to be a setting. */
  must(/INDEX_RULES\.masteredAll === false/.test(gj), 'indexState() 冇讀 INDEX_RULES.masteredAll，旗標形同虛設');
  must(/const wasMastered = wasState\.mastered;/.test(gj), 'indexMark 冇偵測「剛剛打通全條鏈」');
  must(/if \(!wasMastered && isState\.mastered\) \{/.test(gj), '打通全條鏈時冇任何回饋');
  must(/else if \(!wasState\.deep && isState\.deep\) \{/.test(gj), '先做完核心、後補加分題嘅玩家永遠收唔到「全條鏈」通知');
  must(/toast\(isState\.deep\s*\? bi\(nm \+ ' · every step reasoned through', nm \+ ' · 全條推理鏈打通'\)/.test(gj), '打通全條鏈冇 toast 通知');
});

/* Each of these asserts that a number the player sees is derived from the same
   place the rest of the system derives it, or that a surface which was stuck
   in one language now follows the language toggle. They are cheap guards
   against the exact regressions this pass fixed. */
test('四項改造嘅一致性：回顧、路標、單項重練、總結', () => {
  const gj = readFileSync(path.join(ROOT, '_src', 'game.js'), 'utf8');
  const css = readFileSync(path.join(ROOT, '_src', 'styles.css'), 'utf8');
  must(/const recapPhase = duelPhase\(duel\.hp, duel\.maxHp\);/.test(gj),
    '決鬥回顧要經 duelPhase() 判斷，唔可以自己抄一份 0.34 / 0.67 門檻');
  must(!/duel\.hp <= duel\.maxHp \* 0\.34/.test(gj),
    '決鬥回顧仍然寫死 0.34，會同血條講唔同嘅架勢');
  must(!/duel\.hp <= duel\.maxHp \* 0\.67/.test(gj),
    '決鬥回顧仍然寫死 0.67，會同血條講唔同嘅架勢');
  must(/bi\(w\.name\.en, w\.name\.zh\)/.test(gj),
    '路標名稱冇跟語言切換，中文模式仍然出英文地名');
  must(/bi\(Z\.en \+ ' · ' \+ \(here/.test(gj),
    '路標副題（區域名 + 狀態）冇跟語言切換');
  must(/Z\.zh \+ ' · ' \+ \(here/.test(gj),
    '路標副題冇提供中文版（區域名 + 狀態）');
  must(/bi\('Teleport', '傳送'\)/.test(gj), '路標傳送按鈕冇中文');
  /* The rows were translated before the frame around them, so Chinese mode had
     Chinese place names inside an English kicker, heading, hint and buttons. */
  must(/bi\('Teleport waypoints', '傳送路標'\)/.test(gj), '路標標題（kicker）冇中文');
  must(/bi\('Show on map', '在地圖顯示'\)/.test(gj), '路標「在地圖顯示」冇中文');
  must(/行到路標前面按 <kbd>E<\/kbd> 就可以開啟/.test(gj), '路標操作提示冇中文');
  /* Telling a player "3 misses" and then making them hunt for the badge is a
     dead end; the summary has to be able to act on its own number. */
  must(/id="sumReviewBtn"/.test(html), '總結冇「重練」入口，只報數字唔可以行動');
  must(/rb\.hidden = rq === 0/.test(gj), '總結嘅「重練」按鈕冇在零待練時隱藏');
  must(/WORLD\.relock\(\);\s*\n\s*openReview\(\);/.test(gj),
    '總結嘅「重練」按鈕冇先關閉總結再開清單');
  must(/reviewOneBtn/.test(gj) && /\.reviewOneBtn\{/.test(css),
    '重練清單冇「只練呢一個」嘅入口，玩家要練晒成個隊列');
  must(/items: item\.it\.kinds\.map\(function \(k\)/.test(gj),
    '單項重練冇由該化合物嘅步驟建立隊列');
  /* The labels are wrapped in bi() now, so the assertion has to read through it.
     Keep matching the English string — if the label is ever renamed the test
     should notice, and bi() keeps English first by convention. */
  must(/stat\(\s*bi\(\s*'Compound index'/.test(gj),
    '總結冇報告圖鑑進度，玩家做完都唔知自己識咗幾多');
  must(/stat\(\s*bi\(\s*'Queued to practise'/.test(gj),
    '總結冇報告待練題數，錯題清單就變成隱藏功能');
  /* The summary was English-only for its whole life. Every visible string in it
     must now be paired with a Chinese one, or the one screen that explains what
     the player learned is unreadable in Chinese mode. */
  must(/\$\('sumTitle'\)\.textContent = bi\(/.test(gj),
    '總結標題冇跟語言切換');
  must(/\$\('sumCloseBtn'\)\.textContent = bi\(/.test(gj),
    '總結按鈕冇跟語言切換');
  must(/bi\('Accuracy', '正確率'\)/.test(gj), '總結「正確率」冇中文');
  must(/bi\('Compound index', '化合物圖鑑'\)/.test(gj), '總結「化合物圖鑑」冇中文');
  must(/bi\('Queued to practise', '待重練'\)/.test(gj), '總結「待重練」冇中文');
  must(!/Clear one and it leaves the list for good/.test(gj),
    '重練說明仍然講「清一次就永遠離開」，但實際要連續答對兩次');
});
/* Landscape phones are the one shape the whole rewrite missed: 740-930 px wide
   clears the 620 px breakpoint, so they inherited the desktop rules, while
   360-430 px of height left the banner 283 px tall over a 204 px thumb cluster
   (measured 115 px overlap at 844x390). Guard the band that fixes it. */
test('橫向手機有專用讓位規則，唔會用桌面規則硬塞', () => {
  const css = readFileSync(path.join(ROOT, '_src', 'styles.css'), 'utf8').replace(/\/\*[\s\S]*?\*\//g, '').replace(/\r/g, '');
  must(/@media \(min-width:621px\) and \(max-height:520px\)\{/.test(css),
    '冇橫向手機專用斷點，740-930px 寬 × 360-430px 高會沿用桌面規則');
  const band = css.slice(css.indexOf('@media (min-width:621px) and (max-height:520px){'));
  must(/body\.is-touch\.tut-active #bigHint\.bh\{[^}]*left:14px/.test(band.replace(/\n\s*/g, '')),
    '橫向手機 banner 冇靠左定位，置中會撞到右手按鈕簇');
  must(/body\.is-touch\.tut-active #bigHint\.bh\.show\{transform:translateY\(0\);animation:none\}/.test(band),
    'bhFloat 動畫會把 translateX(-50%) 加回去，抵銷靠左定位');
  must(/body\.is-touch\.tut-active #bigHint \.bhChem\{display:none\}/.test(band),
    '橫向手機仍然顯示化學句，banner 會高到壓住按鈕簇');
  must(/body\.is-touch\.tut-active #minimap\{display:none\}/.test(band),
    '橫向手機仍然顯示小地圖，banner 與它爭同一條帶');
  must(/#zoneCard\{[^}]*left:14px/.test(band),
    '區域卡喺橫向手機仍然置中，會撞到按鈕簇');
});
/* Escape handled every old panel but neither of the two added last, so the key
   did nothing and left the world paused behind a modal. */
test('Escape 可以關閉所有面板，包括最後新增的兩個', () => {
  const gj = readFileSync(path.join(ROOT, '_src', 'game.js'), 'utf8');
  must(/if \(reviewOpen\) \{ closeReview\(\); return; \}/.test(gj),
    'Escape 唔會關閉重練面板，玩家只可以用滑鼠撳關閉');
  must(/if \(indexOpen\) \{ closeIndex\(\); return; \}/.test(gj),
    'Escape 唔會關閉圖鑑面板，玩家只可以用滑鼠撳關閉');
});
/* The lesson teaches "arrows choose, Enter confirms". The drill is where a
   player lands after getting exactly that wrong, so it has to answer to the
   same keys - otherwise the one screen built for repairing a mistake is the
   one screen that needs a mouse. */
test('重練可以用鍵盤作答，同教學教嘅操作一致', () => {
  const gj = readFileSync(path.join(ROOT, '_src', 'game.js'), 'utf8');
  must(/function moveReviewChoice\(delta\)/.test(gj), '重練冇方向鍵處理函數');
  must(/function focusReviewChoice\(idx\)/.test(gj), '重練冇聚焦選項嘅函數');
  must(/if \(reviewOpen && \(e\.key === 'ArrowDown'/.test(gj),
    '方向鍵冇接到重練面板，玩家要用滑鼠揀答案');
  must(/focusReviewChoice\(0\);/.test(gj), '重練開題時冇預先聚焦第一個選項');
  must(/reviewKeyIndex = 0;/.test(gj), '重練開題時冇重設鍵盤焦點索引');
  /* A highlight that is only a class is invisible to native Enter: the button
     has to actually hold focus for the browser to activate it. */
  must(/opts\[reviewKeyIndex\]\.focus\(\{ preventScroll: true \}\)/.test(gj),
    '重練嘅高亮冇真正 focus，瀏覽器嘅 Enter 唔會啟動它');
});
/* Every panel opened by adding a class, but nothing moved focus into it, so a
   keyboard player tabbed from the world canvas through an invisible prefix of
   the document to reach a control already on screen. */
test('打開面板會把焦點移入，關閉會還原', () => {
  const gj = readFileSync(path.join(ROOT, '_src', 'game.js'), 'utf8');
  must(/function firstFocusable\(root\)/.test(gj), '冇「面板第一個可用控件」嘅函數');
  must(/new MutationObserver\(/.test(gj), '冇監察面板開關，焦點唔會跟住面板走');
  must(/watchPanels\(\);/.test(gj), 'boot 冇啟動面板焦點監察');
  must(/const PANEL_SEL = '\.modal, #glossaryDrawer';/.test(gj),
    '焦點監察冇涵蓋全部面板（.modal 與詞彙抽屜）');
  must(/if \(el\.contains\(document\.activeElement\)\) return;/.test(gj),
    '通用焦點邏輯會蓋過對話框自己嘅首選項聚焦');
  must(/if \(!focusReturn && prev && prev !== document\.body/.test(gj),
    '嵌套面板會互相覆蓋「返回焦點」，關閉後會跳去錯嘅位置');
  must(/const stillOpen = Array\.prototype\.some\.call\(document\.querySelectorAll\(PANEL_SEL\)/.test(gj),
    '關閉一層面板時冇檢查仍有其他面板開住，焦點會漏到背後嘅世界');
  must(/if \(panelWasOpen\.get\(el\) === open\) return null;/.test(gj),
    '焦點監察冇判斷真正的開關邊緣，會不停搶走玩家嘅焦點');
});
/* Several world labels were written with the wrong character, and a label is the
   only thing identifying a node on the map. 寐 (sleep) is not 箱 (chest). */
test('世界地標嘅中文名冇用錯字', () => {
  const dj = readFileSync(path.join(ROOT, '_src', 'data.js'), 'utf8');
  const bad = ['寐', '鏁', '坳埚', '鉅窖', '鉅溴井', '鋁祠', '幹冰'];
  const found = bad.filter((c) => dj.indexOf(c) >= 0);
  must(found.length === 0, '地標中文名有錯字：' + found.join('、'));
  must(/zh:'乾冰箱'/.test(dj), '乾冰被寫成錯字');
});
/* The playtest sheet is the R5 evidence, so it has to exist, be reachable and
   stay read-only: a record that can be edited is not evidence. */
test('試玩紀錄面板存在、可開啟，而且只讀', () => {
  const th = readFileSync(path.join(ROOT, '_src', 'template.html'), 'utf8');
  const gj = readFileSync(path.join(ROOT, '_src', 'game.js'), 'utf8');
  must(/id="recordModal"/.test(th), '冇試玩紀錄面板');
  must(/id="recordStats"/.test(th) && /id="recordTable"/.test(th), '紀錄面板冇數據區或逐題表');
  must(/id="helpRecordBtn"/.test(th), '說明面板冇入口開試玩紀錄');
  must(/function recordPlainText\(\)/.test(gj), '冇可貼去 poster 嘅純文字摘要');
  must(/if \(recordOpen\) \{ closeRecord\(\); return; \}/.test(gj), 'Escape 關唔到試玩紀錄');
  must(/\|\| recordOpen \|\|/.test(gj), '紀錄面板開住時世界冇暫停');
  const body = gj.slice(gj.indexOf('function renderRecord()'), gj.indexOf('function recordPlainText()'));
  must(!/reviewAdd\(|indexMark\(|logEvent\(/.test(body), '紀錄面板喺渲染時改動了進度或日誌');
});
/* Five presses of the same key used to stack five identical hints over the
   playfield. Identical text refreshes the toast on screen, and the stack is
   capped, so a burst always ends with a readable screen. */
test('重複提示唔會疊，提示疊有上限', () => {
  const gj = readFileSync(path.join(ROOT, '_src', 'game.js'), 'utf8');
  must(/const toastLive = new Map\(\);/.test(gj), '提示冇去重表');
  must(/if \(seen && seen\.el\.isConnected\)/.test(gj), '相同提示仍然會再疊一條');
  must(/const TOAST_MAX = 3;/.test(gj), '提示疊冇上限');
  must(/while \(wrap\.children\.length > TOAST_MAX\)/.test(gj), '提示疊冇真正執行上限');
});
/* The map opened fitted to the whole world, so 88 pins landed in one card and
   every pin was the same round dot. */
test('地圖開在玩家身上，車針用圖示唔係一點', () => {
  const gj = readFileSync(path.join(ROOT, '_src', 'game.js'), 'utf8');
  must(/function centerOnPlayer\(\)/.test(gj), '冇「以玩家為中心」嘅地圖視角');
  const open = gj.slice(gj.indexOf('function openBigMap()'), gj.indexOf('function closeBigMap()'));
  must(/centerOnPlayer\(\);/.test(open), '開地圖時仍然係全圖視角');
  must(!/fitViewToObjective\(\);/.test(open), '開地圖時仍然呼喚舊嘅全圖 fit');
  must(/function mapGlyph\(ctx, type, cx, cy, R, ink\)/.test(gj), '冇車針圖示繪製');
  ['npc', 'chest', 'guild', 'shop'].forEach((t) => {
    must(new RegExp("type === '" + t + "'").test(gj), '缺少 ' + t + ' 嘅圖示');
  });
  must(/mapGlyph\(ctx, n\.type, mx0, my0, R,/.test(gj), '車針仍然用純點繪製');
});
/* The bracket control was a 36 px button in the instruction strip above the
   diagram, disabled until every pair was placed, so players never found it. */
test('點叉圖嘅方括號掣喺圖下面，而且一開始就按得', () => {
  const th = readFileSync(path.join(ROOT, '_src', 'template.html'), 'utf8');
  const gj = readFileSync(path.join(ROOT, '_src', 'game.js'), 'utf8');
  must(/id="dcBracketBar"[^>]*><\/div>\s*<div id="dcStage"/.test(th), '括號掣唔係黐住圖放');
  must(/class="dcBracketBig/.test(gj), '冇大號括號掣');
  const bar = gj.slice(gj.indexOf("$('dcBracketBar').innerHTML ="), gj.indexOf("$('dcBracketBar').innerHTML =") + 900);
  must(!/disabled/.test(bar), '括號掣一開始係停用，玩家搵唔到');
  must(/id="dcBracketBtn"/.test(bar), '圖下面嘅掣冇 dcBracketBtn，點擊邏輯會綁唔到');
});
/* R2 says a diagram must "give correct electron totals" and "state correct
   bond-pair / lone-pair counts". Before this test the totals only existed inside
   a wrong-answer card, so the board itself never showed one.
   Two halves, and both can fail:
     - the data invariant, recomputed here from DOTCROSS itself, so a board whose
       atoms do not add up is caught even if the rendering is perfect;
     - the wiring, so the panel is actually rendered from the drawing and not
       from the answer key (a ledger that prints a.lonePairs would show the right
       numbers no matter what the player drew, and teach nothing). */
test('點叉圖有電子核算面板，而且每塊板嘅電子總數都對得上', () => {
  const dj = readFileSync(path.join(ROOT, '_src', 'data.js'), 'utf8');
  const ds = dj.indexOf('const DOTCROSS = [');
  must(ds > 0, '找不到 DOTCROSS 表');
  const block = dj.slice(ds, dj.indexOf('\n];', ds));
  const boards = block.split(/\{ id:'dc-/).slice(1).map((x) => "{ id:'dc-" + x);
  must(boards.length >= 10, `點叉圖題目太少：${boards.length}`);

  const OUTER = { H: 1, B: 3, C: 4, N: 5, O: 6, F: 7, Si: 4, P: 5, S: 6, Cl: 7, Br: 7, I: 7, Mg: 2, Na: 1, Ca: 2, Al: 3, Li: 1, K: 1, Be: 2 };
  const bad = [];
  for (const b of boards) {
    const id = (b.match(/^\{ id:'(dc-[a-z0-9]+)'/) || [])[1];
    const type = (b.match(/type:'(ionic|covalent)'/) || [])[1];
    const atoms = [...b.matchAll(/\{ sym:'([A-Za-z]+)',[^}]*?lonePairs:(\d+), bondPairs:(\d+)/g)]
      .map((m) => ({ sym: m[1], lone: Number(m[2]), bond: Number(m[3]) }));
    must(atoms.length > 0, `${id} 冇解析到任何原子`);
    /* Bonds belong to the atoms they join, so a pair shared between two atoms is
       counted once on each side. That is the whole arithmetic of a dot-and-cross
       diagram: lone pairs ×2 stay put, shared pairs ×2 count on both atoms. */
    const bonds = [...b.matchAll(/\{a:(\d+),\s*b:(\d+),\s*pairs:(\d+)\}/g)]
      .map((m) => ({ a: Number(m[1]), b: Number(m[2]), pairs: Number(m[3]) }));
    const charged = [...b.matchAll(/charge:(-?\d+)/g)].map((m) => Number(m[1]));
    atoms.forEach((a, i) => {
      const shared = bonds.filter((x) => x.a === i || x.b === i).reduce((s, x) => s + x.pairs, 0);
      const around = a.lone * 2 + shared * 2;
      const outer = OUTER[a.sym];
      if (outer === undefined) { bad.push(`${id} ${a.sym} 冇外層電子數`); return; }
      if (type === 'ionic') {
        const ch = charged[i] || 0;
        const want = ch > 0 ? Math.max(0, outer - ch) : outer + Math.abs(ch);
        if (around !== want) bad.push(`${id} ${a.sym}${ch > 0 ? ch + '+' : ch + '−'} 周圍 ${around}，應為 ${want}`);
        return;
      }
      /* A covalent atom finishes its shell by sharing: 2 for H, 8 otherwise.
         Period-3 atoms may exceed 8 (SO₂ draws ten around S); anything else that
         is not a full shell means the board contradicts its own atom table. */
      const full = a.sym === 'H' ? 2 : 8;
      const expanded = (a.sym === 'S' || a.sym === 'P') && around > full && around % 2 === 0 && around <= 14;
      if (around !== full && !expanded) bad.push(`${id} ${a.sym} 周圍 ${around}，共價鍵應為 ${full}`);
    });
    /* An ionic board must be electrically neutral, or the ions drawn cannot be
       the formula in the question. */
    if (type === 'ionic') {
      const net = charged.reduce((s, n) => s + n, 0);
      if (net !== 0) bad.push(`${id} 淨電荷 ${net}，唔係中性`);
    }
    /* A bond slot needs an even pair of marks (1 dot + 1 cross); a board whose
       bond table claims more pairs than its dot table allows is unanswerable. */
    bonds.forEach((x) => {
      if (x.pairs < 1 || x.pairs > 3) bad.push(`${id} 鍵對數 ${x.pairs} 離譜`);
    });
  }
  must(bad.length === 0, '點叉圖電子核算唔對：' + bad.slice(0, 4).join('；'));

  const gj = readFileSync(path.join(ROOT, '_src', 'game.js'), 'utf8');
  must(/function dcLedgerRows\(\)/.test(gj), '冇電子核算面板的資料函式');
  must(/function renderDCLedger\(\)/.test(gj), '冇電子核算面板的渲染函式');
  must(/function dcTargetElectrons\(a, q\)/.test(gj), '冇每粒原子的電子目標值');
  /* The ledger must be driven by what was drawn. Reading a.lonePairs off the
     answer key would print the correct total before the player touched anything. */
  const rows = gj.slice(gj.indexOf('function dcLedgerRows()'), gj.indexOf('function renderDCLedger()'));
  must(/dcq\.marks/.test(rows), '核算面板冇讀玩家畫落去嘅電子');
  must(!/a\.lonePairs/.test(rows), '核算面板直接讀答案表，玩家未畫都會顯示正確');
  /* Rendered after every repaint, and before the checklist, so the total is on
     screen while the player is still placing electrons. */
  const paint = gj.slice(gj.indexOf('function renderDC()'), gj.indexOf('function checkDC()'));
  must(/renderDCLedger\(\);/.test(paint), '重繪時冇更新電子核算面板');
  must(paint.indexOf('renderDCLedger();') < paint.indexOf('renderDCHelp();'), '核算面板排喺步驟欄之後，玩家要先掃到底');
  /* Two boards, two targets. A covalent board targets the full shell; an ionic
     board targets outer ± charge. Using one rule for both marks every finished
     covalent diagram wrong. */
  must(/const FULL_SHELL = \{ H: 2 \};/.test(gj), '冇區分共價鍵的全殼目標（H 要 2，其餘 8）');
  const tgt = gj.slice(gj.indexOf('function dcTargetElectrons'), gj.indexOf('function dcLedgerRows'));
  must(/q\.type !== 'ionic'/.test(tgt), '共價與離子用同一個電子目標值');
});

/* R3 wants "at least three common misconceptions explicitly named". The game
   already turned three-plus into distractors and explained why they fail, but
   never gave any of them a name, so nothing in the product could be pointed at
   and called a misconception.
   This fails if a trap loses its name, if two traps share a name, if the names
   are not bilingual, or if the clinic stops being driven by the trap data. */
test('迷思有名有姓、至少三個、中英都有，診所由資料驅動', () => {
  const dj = readFileSync(path.join(ROOT, '_src', 'data.js'), 'utf8');
  const cs = dj.indexOf('const COMPOUNDS = [');
  const ce = dj.indexOf('\n];', cs);
  const records = dj.slice(cs, ce).split(/\n  \{ id:'/).slice(1).map((x) => "id:'" + x);
  must(records.length > 20, 'COMPOUNDS 解析失敗');
  const traps = records.filter((r) => /trap:\{/.test(r)).map((r) => ({
    id: (r.match(/^id:'([a-z0-9]+)'/) || [])[1],
    step: Number((r.match(/trap:\{\s*step:(\d)/) || [])[1]),
    body: r.slice(r.indexOf('trap:{'), r.indexOf('trap:{') + 400)
  }));
  must(traps.length >= 3, `具名迷思少過三個：${traps.length}`);

  const names = [];
  for (const t of traps) {
    const nm = (t.body.match(/name:\{\s*en:'([^']+)',\s*zh:'([^']+)'/) || []);
    must(nm[1] && nm[1].trim(), `${t.id} 的迷思冇英文名，唔算 explicitly named`);
    must(nm[2] && nm[2].trim(), `${t.id} 的迷思冇中文名`);
    /* A name has to say what the player believes, not restate the topic. */
    must(nm[1].length >= 12, `${t.id} 的迷思名太短，似標題多過似一句錯誤想法：${nm[1]}`);
    must(!/^(ionic|covalent|metallic)\b/i.test(nm[1]), `${t.id} 的迷思名只重複主題，冇講出錯嘅想法：${nm[1]}`);
    must(/why:\{\s*en:'[^']{20,}/.test(t.body), `${t.id} 的迷思冇解釋為何錯`);
    must(/claim|en:'/.test(t.body), `${t.id} 的迷思冇寫出錯誤講法`);
    names.push(nm[1].toLowerCase().trim());
  }
  /* Three traps could still be three copies of one idea. R3 wants three
     DIFFERENT misconceptions, so the names must be distinct. */
  const uniq = new Set(names);
  must(uniq.size === names.length, '有兩個迷思用同一個名，實際少過三個');
  /* Spread across more than one step: all three on the bond-type question would
     mean the counting and electron steps have no named misconception at all. */
  const steps = new Set(traps.map((t) => t.step));
  must(steps.size >= 3, `具名迷思只覆蓋 ${steps.size} 個步驟，唔夠三個`);

  const gj = readFileSync(path.join(ROOT, '_src', 'game.js'), 'utf8');
  must(/function misCatalogue\(\)/.test(gj), '冇把 trap 資料變成迷思清單');
  const cat = gj.slice(gj.indexOf('function misCatalogue()'), gj.indexOf('function misCount()'));
  must(/COMPOUNDS\.forEach/.test(cat), '迷思清單唔係由 COMPOUNDS 推動');
  must(/c\.trap\.name/.test(cat), '迷思清單冇讀名稱');
  must(/c\.trap\.why/.test(cat), '迷思清單冇讀「為何行不通」');
  /* The clinic must list every misconception, not only the ones this player hit:
     a sheet that hides the rest cannot be used to revise them. */
  must(!/filter\(function \(c\) \{ return misKey\(c\.id/.test(cat), '迷思清單只列已觸發嘅項目');
  /* Recorded only when the trap option is actually chosen. Recording the hit on
     any wrong answer would turn ordinary slips into named misconceptions. */
  /* Keyed on c.trap.step, not dlg.step + 1. The chain opens with the counting
     step now, so dlg.step + 1 pointed at the bond step while misCatalogue()
     looked the same misconception up under its own step: the hit was written
     under a key nothing ever read back and the clinic stayed empty. */
  must(/if \(v === -1 && c\.trap\) misAdd\(c, c\.trap\.step\);/.test(gj), '答錯一般選項都被記成迷思');
  must(/if \(trap\) misAdd\(c, c\.trap\.step\);/.test(gj), '電子對步驟命中 counting trap 時冇記錄迷思');
  const ok = gj.slice(gj.indexOf('if (ok) {', gj.indexOf('function pickOption(')), gj.indexOf('} else {', gj.indexOf('function pickOption(')));
  must(!/misAdd\(/.test(ok), '答對都記錄迷思');
});

/* R5 asks that the learning objectives be "clear to the player". They existed
   one at a time inside a question (STEP 2 / 5 · TRACE …) and nowhere else, so by
   the end of a session nobody could see what the whole game had been teaching.
   This fails if the objective panel is dropped, if it is filled after the
   revision paragraphs (so it lands under a screenful of prose), or if it stops
   being scored per step. */
test('總結有學習目標清單，逐個步驟顯示成績', () => {
  const th = readFileSync(path.join(ROOT, '_src', 'template.html'), 'utf8');
  const gj = readFileSync(path.join(ROOT, '_src', 'game.js'), 'utf8');
  must(/id="sumObjectives"/.test(th), '總結冇學習目標的掛載點');
  const sm = th.slice(th.indexOf('id="summaryModal"'), th.indexOf('id="summaryModal"') + 1600);
  must(sm.indexOf('sumObjectives') < sm.indexOf('sumStats'), '學習目標排喺統計之後，玩家睇唔到');
  must(/id="sumMisBtn"/.test(th), '總結冇去迷思診所的入口');

  must(/function renderObjectives\(\)/.test(gj), '冇渲染學習目標的函式');
  const sum = gj.slice(gj.indexOf('function showSummary()'), gj.indexOf('function renderObjectives()'));
  must(/renderObjectives\(\);/.test(sum), '總結冇呼叫學習目標面板');
  must(sum.indexOf('renderObjectives();') < sum.indexOf('renderRevision();'), '學習目標排喺溫習段之後');
  /* The five steps are the five question kinds the chain already walks. A
     different list would describe a game this one is not. */
  const obj = gj.slice(gj.indexOf('function renderObjectives()'), gj.indexOf('function renderRevision()'));
  ['comp', 'ebeh', 'bond', 'pairs', 'structure'].forEach((k) => {
    must(new RegExp("k: '" + k + "'").test(obj), `學習目標缺少 ${k} 這一步`);
  });
  /* Scored, not just listed: an objective with no number is a slogan. */
  must(/tally\[k\]\.t\+\+/.test(obj), '學習目標冇統計每步答題數');
  must(/tally\[k\]\.c\+\+/.test(obj), '學習目標冇統計每步答對數');
  /* A step nobody reached must still appear. Dropping it is exactly how a
     revision sheet lies about what the session covered. */
  must(/untried/.test(obj) && /not tried/.test(obj), '未試過的目標會被靜靜隱藏');
  must(/objGoals/.test(obj), '總結只列步驟，冇寫出整體學習目標');
});
/* A beginner's first screen had thirteen unlabelled glyphs in one row and two
   readouts that were ellipsised to "0 /..." and "00:...". The five rarest
   controls now live in a labelled menu, and the three readouts never shrink. */
test('新手第一屏：HUD 唔會擠到省略，次要功能有字', () => {
  const th = readFileSync(path.join(ROOT, '_src', 'template.html'), 'utf8');
  const css = readFileSync(path.join(ROOT, '_src', 'styles.css'), 'utf8');
  const gj = readFileSync(path.join(ROOT, '_src', 'game.js'), 'utf8');
  must(/id="moreMenu"/.test(th), '冇「更多功能」選單');
  must(/id="moreBtn"/.test(th), '冇打開選單嘅掣');
  const menu = th.slice(th.indexOf('id="moreMenu"'), th.indexOf('id="moreMenu"') + 1600);
  ['charBtn', 'glossaryBtn', 'exportBtn', 'muteBtn'].forEach((id) => {
    must(menu.indexOf('id="' + id + '"') >= 0, id + ' 唔在選單內，仍然係 HUD 上一個無字嘅圖案');
    must(new RegExp('data-more="' + id.replace('Btn', '') + '"').test(menu), id + ' 冇中文／英文標籤');
  });
  must(/function renderMoreMenu\(\)/.test(gj), '選單標籤冇跟語言切換');
  must(/if \(moreOpen\) \{ closeMore\(\); return; \}/.test(gj), 'Escape 關唔到選單');
  /* The readouts a beginner reads first must not ellipsise. */
  must(/#topbar #zoneLabel,#topbar #counterPill,#topbar #timerPill\{flex:0 0 auto;overflow:visible\}/.test(css),
    '地區／進度／時間三個讀數仍然會被壓到省略號');
  must(/\.hudSecondary\{display:none\}/.test(css), '重複資訊嘅 pill 仍然佔住 HUD 位置');
  must(/id="weaponPill" class="pill hudSecondary"|class="pill hudSecondary" id="weaponPill"/.test(th),
    '武器 pill 未收埋');
  /* Two buttons used the same glyph: ▦ meant both the index and the map. */
  const mapBtn = th.slice(th.indexOf('id="mapBtn"'), th.indexOf('id="mapBtn"') + 90);
  must(!/▦/.test(mapBtn), '地圖同圖鑑仍然用同一個圖案');
});
/* Measured on a 360x640 profile before this round: top-bar buttons 28 px tall,
   the quest panel's icons 17x24, the auto-fill button hiding its price behind an
   ellipsis, and every electron slot 13 px across - the whole exercise, drawn at
   a size no finger can hit. */
test('手機上新手要按嘅嘢夠大，價錢唔會被切', () => {
  const css = readFileSync(path.join(ROOT, '_src', 'styles.css'), 'utf8');
  const gj = readFileSync(path.join(ROOT, '_src', 'game.js'), 'utf8');
  /* Every phone-scoped block, not just the last one. The old slice took
     css.lastIndexOf('@media (max-width:620px)') and then looked for the 38px rule
     inside it - which broke the moment another phone block was appended after
     the one holding the rule. The rule was still live (measured 44x44 at
     390x844); the assertion was reading the wrong region. Concatenating every
     phone block tests what the check actually means: "this rule is in effect on
     a phone". */
  const phone = [...css.matchAll(/@media \(max-width:620px\)[^{]*\{[\s\S]*?\n\}/g)]
    .map((m) => m[0]).join('\n');
  must(phone.length > 1000, 'styles.css 冇搵到手機規則區塊');
  must(/#topbar \.iconBtn\{width:38px;height:38px/.test(phone), '手機頂欄掣仍然細過 38px');
  must(/\.qpIcon\{width:34px;height:34px;flex:0 0 34px\}/.test(phone), '任務面板嘅圖示仍然細到按唔中');
  must(/#dcAutoBtn\{white-space:normal!important/.test(phone), '自動填滿掣仍然把價錢藏喺省略號後面');
  /* The electron slots are the exercise itself: a drawn circle stays small, so a
     finger-sized hit disc has to sit on top of it. */
  must(/function widenSlotTargets|\(function widenSlotTargets\(\)/.test(gj), '點叉圖電子位冇加大觸控範圍');
  must(/getScreenCTM\(\)/.test(gj), '觸控範圍用 width\/viewBox 估比例，letterbox 下會偏細');
  must(/querySelectorAll\('\.slot, \.slotHit'\)/.test(gj), '加大嘅觸控圓圈冇綁點擊事件');
  must(/'slotHit'/.test(gj), '冇 slotHit 圖層');
});
/* Playing it as a beginner, in a real browser:
   - step 2 said "move the mouse", but without clicking first the mouse moves
     nothing and the step never completes;
   - step 1 asked for 8 m, which is sixteen seconds of holding W at walk speed;
   - the start screen never said what the loop is or how long one compound takes. */
test('新手教學第一分鐘：行短路、講清楚要先按一下、開場就講四步流程', () => {
  const gj = readFileSync(path.join(ROOT, '_src', 'game.js'), 'utf8');
  const th = readFileSync(path.join(ROOT, '_src', 'template.html'), 'utf8');
  must(/const TUT_MOVE_GOAL = 4;/.test(gj), '第一步仍然要走 8 米（等於按住 W 十幾秒）');
  must(/Walk 4 m and the progress bar fills/.test(gj), '第一步文案仍然寫 8 米');
  must(/CLICK ONCE, THEN MOVE THE MOUSE/.test(gj), '第二步冇講要先按一下擷取滑鼠');
  must(/Click the world once to capture the mouse/.test(gj), '第二步冇解釋唔按嘅話滑鼠冇反應');
  must(/aria-hidden="true">→/.test(gj), '選項箭頭仍然被讀屏當成答案內容');
  must(/class="startLoop"/.test(th), '開場冇四步流程圖');
  must(/about two minutes/.test(th), '開場冇講一個化合物大約幾耐');
  /* The note used to promise "four short questions" while dialogCore only ever
     walks one or two (count the pairs, name the bond); the other three steps are
     the bonus round. A wrong number here is the first thing a new player checks
     the game against. */
  must(!/four short questions/i.test(th) && !/four short questions/i.test(gj),
    '開場仍然講「四條短問題」，但每個化合物實際只有 1-2 題');
  must(/Two questions per compound/.test(th), '開場冇講清楚每個化合物係兩題');
  must(/Two questions per compound/.test(gj), '開場嘅 JS 文案同模板唔一致');
  /* Two questions, not four: dialogCore must push the counting step and then
     the bond step, in that order, and nothing else. Comments sit between them,
     so the assertion reads the body and strips them first. */
  const coreBody = (gj.match(/function dialogCore\(c\)\s*\{([\s\S]*?)\n  \}/) || [, ''])[1]
    .replace(/\/\*[\s\S]*?\*\//g, '').replace(/\/\/[^\n]*/g, '');
  const pushes = (coreBody.match(/core\.push\('([a-z]+)'\)/g) || []).map((s) => s.replace(/.*'([a-z]+)'.*/, '$1'));
  must(pushes.length === 2 && pushes[0] === 'pairs' && pushes[1] === 'bond',
    'dialogCore 唔再係「先數電子對、再講鍵型」兩步（實際：' + pushes.join(',') + '），開場嘅「兩題」就會變成錯嘅');
});

test('教學期間「帶我去」一定要即刻失效，唔可以等任務卡重繪', () => {
  const gj = readFileSync(path.join(ROOT, '_src', 'game.js'), 'utf8');
  /* Measured in a real browser before this fix: tutShow(1) set tutStep, but the
     objective card only re-rendered on the HUD's slow tick, so $('qpGoBtn')
     stayed live for up to a second after step 1 began and a click teleported
     straight past the walking lesson. goBlockedReason() was always right - it
     was simply never asked. These assertions fail if that push is removed. */
  must(/function refreshQuestGo\(\)/.test(gj), '冇 refreshQuestGo()，教學一開始就冇人即刻更新個掣');
  must(/refreshQuestGo\(\);\s*\n\s*const bh = \$\('bigHint'\)/.test(gj),
    'tutShow() 冇喺設定 tutStep 之後即刻呼叫 refreshQuestGo()，個掣會遲一秒才失效');
  must(/function syncQuestGo\(t\)/.test(gj) && /b\.disabled = !!why;/.test(gj),
    'syncQuestGo() 冇真正把 disabled 寫落個掣');
  must(/if \(tutStep >= 1 && tutStep <= 5\) return bi\('Finish this training step first'/.test(gj),
    'goBlockedReason() 冇把教學期間當成封鎖原因');
  /* the other direction: leaving the lesson has to free the button at once */
  must(/tutMarkDone\(\);\s*\n\s*refreshQuestGo\(\);/.test(gj),
    '教學完成之後冇即刻放行，個掣會殘留 disabled');
  must(/refreshQuestGo\(\);\s*\n\s*refreshPrompt\(\);\s*\n\s*\}/.test(gj),
    'tutSkip() 冇即刻放行，跳過教學之後個掣仍然按住唔郁');
});

test('傳送之後嘅落點提示要即刻出，唔可以等淡出', () => {
  const gj = readFileSync(path.join(ROOT, '_src', 'game.js'), 'utf8');
  /* The arrival toast used to be the `done` callback, which only runs after the
     outer fade timer AND the inner 280 ms timer - so the "press E" line could
     land a full second after the player could already press E. It belongs to
     the landing (`mid`), which runs the moment the player is moved. */
  must(/teleportRide\(t\.x, t\.z - 2\.8, t, function \(\) \{/.test(gj),
    '目標傳送冇用共用嘅 teleportRide()');
  must(/persist\(\);\s*\n\s*\/\* The arrival line belongs to the landing/.test(gj),
    '落點提示已經移離落點回呼');
  must(/toast\('⟡ ' \+ nodeTitle\(t\) \+ ' — press E', 2600\);/.test(gj),
    '落點提示唔見咗（玩家到達之後唔知要按 E）');
  must(/\}, null\);\s*\n\s*\}\s*\n\s*\$\(\s*'wpCloseBtn'\)/.test(gj),
    '落點提示做完之後仍然留咗個 done 回呼，等於重複計時');
  /* the fade must not be able to strand the ride */
  must(/tpBusy = false;/.test(gj) && /WORLD\.relock\(\);/.test(gj),
    '淡出之後冇解鎖，玩家會卡住郁唔到');
});

test('每個化合物都係兩步核心，其餘全部係加分題', () => {
  const gj = readFileSync(path.join(ROOT, '_src', 'game.js'), 'utf8');
  /* Measured complaint: every compound opened on four or five questions at once,
     so a player met element, electron, bond, count and structure before drawing
     a single electron. The brief asks for two hands-on actions (count the outer
     electrons, draw one bond pair); the rest belongs on a second layer.

     These assertions fail if the chain goes back to front-loading: the core must
     be built by dialogCore() and nothing else, the core must be exactly the
     counting step then the bond step, and openDialog() must route everything
     else into dlg.bonus instead of dlg.kinds. */
  must(/function dialogCore\(c\) \{[\s\S]*?if \(pairsFor\(c\)\) core\.push\('pairs'\);[\s\S]*?core\.push\('bond'\);/.test(gj),
    'dialogCore() 冇為可計數粒子先數電子對');
  must(/const kinds = dialogCore\(c\);\s*\n\s*const bonus = dialogKinds\(c\)\.filter\(k => kinds\.indexOf\(k\) < 0\);/.test(gj),
    'openDialog() 冇把其餘步驟分去加分題');
  must(/bonus, bonusOpen: false, coreLen: kinds\.length/.test(gj),
    'openDialog() 冇記住核心步數，之後分唔開核心與加分題');
  must(/function openBonusRound\(\)/.test(gj) && /dlg\.kinds = dlg\.kinds\.concat\(dlg\.bonus\);/.test(gj),
    '冇加分題入口，其餘步驟永遠去唔到');
  /* the label must never claim "STEP 3 / 2" */
  must(/BONUS ' \+ \(dlg\.step - core \+ 1\)/.test(gj),
    '加分題冇獨立標籤，會顯示成第 3 / 2 步');
  /* a wrong core answer must still be able to stop and finish */
  must(/const atCoreEnd = !hasNext && !dlg\.bonusOpen && dlg\.bonus && dlg\.bonus\.length > 0;/.test(gj),
    '核心答完之後冇得選擇唔玩加分題');
  /* the counting step has to exist for ionic compounds too, not just molecules */
  must(/if \(pairsFor\(c\) && c\.bond !== 3\) kinds\.push\('pairs'\);/.test(gj),
    '離子化合物仍然冇數電子對嘅步驟');
});

test('離子電子對圖必須顯示獨立帶電離子，不能畫成共價鍵', () => {
  const gj = readFileSync(path.join(ROOT, '_src', 'game.js'), 'utf8');
  const start = gj.indexOf("} else if (kind === 'pairs') {");
  const end = gj.indexOf("} else if (c.bond === 1) {", start);
  const branch = gj.slice(start, end);
  must(start >= 0 && end > start, '找不到電子對圖分支');
  must(/const ion = c\.ions && c\.ions\.find/.test(branch), '離子圖沒有辨認陰離子');
  /* Assert the notation, not one literal `d` string. The bracket is built from
     layout constants (bLeft/bRight/bTop/bBot/arm) because the frozen
     coordinates were exactly what let the charge drift inside the bracket. */
  must(/bracketArm\(/.test(branch) && /<path d="' \+ bracketArm/.test(branch),
    '離子圖沒有畫方括號包住的獨立離子');
  /* The user's actual complaint: the charge sign sat INSIDE the bracket. Read
     the constants out of the branch and check the relationship, so the test
     fails if anyone moves the charge back over the glyph. */
  /* The constants are declared as one list (`const bLeft = 118, bRight = 252,
     arm = 14;`), so match the name/value pair wherever it sits in the list
     rather than requiring a `const` right before it. */
  const num = (name) => {
    const m = new RegExp('(?:^|[,\\s])' + name + ' = (-?\\d+)').exec(branch);
    return m ? Number(m[1]) : null;
  };
  const bRight = num('bRight'), armHalf = num('arm');
  must(bRight !== null && armHalf !== null, '離子圖括號冇用版面常數，電荷位置無法驗證');
  /* The charge must sit to the right of the closing arm's outer x. The arm is
     drawn from bRight-arm outward, so the bracket's rightmost ink is at bRight;
     the charge starts at bRight + 8. Assert that ordering numerically, which is
     what the screenshot was actually measuring. */
  const chargeX = (() => {
    const m = new RegExp("x=\"' \\+ \\(bRight \\+ (\\d+)\\) \\+ '\"").exec(branch);
    return m ? bRight + Number(m[1]) : null;
  })();
  must(chargeX !== null, '電荷符號冇綁喺括號右臂外側，會跌返入括號入面');
  must(chargeX > bRight + 2, '電荷符號同括號右臂疊住（x=' + chargeX + ' ≤ 臂 ' + bRight + '）');
  must(/ionChargeSuffix\(ion\[1\]\)/.test(branch), '離子圖沒有從資料讀取正確電荷');
  must(/No shared pair or covalent bond/.test(branch), '離子圖沒有明確標示不共享電子');
  must(!/Math\.max\(1, p\.bond \|\| 1\)/.test(branch), '鍵對為零時仍被強制畫出共價鍵');
});

test('電子對題幹區分離子化學式單位、巨型共價結構和分子', () => {
  const gj = readFileSync(path.join(ROOT, '_src', 'game.js'), 'utf8');
  must(/function ionChargeSuffix\(charge\)/.test(gj), '缺少按電荷大小產生上標的共用函式');
  /* The stem has to keep the distinction between the ion's non-bonding outer
     electron pairs and a shared bond pair. The pinned wording used to ask
     "Are any bond pairs shared?", which answers itself - a bond pair IS a
     shared pair - so the question now asks whether any of the pairs counted
     are shared. The assertion follows the wording and still pins the
     distinction the check exists for. */
  must(/count the non-bonding outer electron pairs on ' \+ charge \+ '\. Are any of these pairs shared\?/.test(gj),
    '離子題幹仍未區分非鍵結外層電子與共用鍵對');
  must(/In the giant covalent structure of ' \+ c\.f/.test(gj),
    '巨型共價題幹仍然使用 molecule 字眼');
  must(/ionName: ion \? p\.sym \+ ionChargeSuffix\(ion\[1\]\) : p\.sym/.test(gj),
    '電子核算沒有按離子資料標出正確電荷大小');
  must(!/p\.lone \* 2 >= 8 \? '⁻'/.test(gj), '電荷說明仍把所有負電荷寫成單負號');
});

test('diamond 和 graphite 的電子對題不會套用分子圖或不完整八隅體解釋', () => {
  const gj = readFileSync(path.join(ROOT, '_src', 'game.js'), 'utf8');
  const dj = readFileSync(path.join(ROOT, '_src', 'data.js'), 'utf8');
  const graphite = dj.slice(dj.indexOf("id:'graphite'"), dj.indexOf("id:'graphite'") + 500);
  must(/pairs:\{sym:'C', lone:0, bond:3\}/.test(graphite),
    'graphite 沒有記錄三對共價鍵和零對孤對電子');
  must(/const graphite = c\.id === 'graphite';/.test(gj) &&
       /bi\('one per carbon', '每個碳一粒'\)/.test(gj) &&
       /bi\('moves within the layer', '在層內移動'\)/.test(gj),
    'graphite 圖沒有把離域電子與三條局部共價鍵分開');
  must(/\(silica \? 302 : 250\)/.test(gj),
    '金剛石網絡標籤位置可能超出圖示範圍');
  must(/if \(c\.id === 'graphite'\) \{[\s\S]*?fourth outer electron is delocalised within the layer[\s\S]*?not an incomplete octet/.test(gj),
    'graphite 解釋仍把離域電子當成不完整八隅體');
  must(/In the giant covalent structure of ' \+ c\.f/.test(gj),
    '巨型共價結構題幹沒有按網絡結構描述');
});

test('多中心、彎曲與三鍵分子的電子對圖忠實呈現拓撲', () => {
  const gj = readFileSync(path.join(ROOT, '_src', 'game.js'), 'utf8');
  const dj = readFileSync(path.join(ROOT, '_src', 'data.js'), 'utf8');
  must(/c2h6: GRAPH_MOL\('C',\s*\[\s*\{ sym: 'C'[\s\S]*?\{ a: 0, b: 1, pairs: 1 \}/.test(gj),
    'C₂H₆ 圖必須畫出 C–C 單鍵及完整拓撲');
  must(/c2h4: GRAPH_MOL\('C',\s*\[\s*\{ sym: 'C'[\s\S]*?\{ a: 0, b: 1, pairs: 2 \}/.test(gj),
    'C₂H₄ 圖必須畫出 C=C 雙鍵及完整拓撲');
  must(/n2: MOL\('N', \['N', 3\]\)/.test(gj) && /triple bond = 3 pairs/.test(gj),
    'N₂ 圖必須明確呈現三對共用電子');
  must(/h2o: BENT_MOL\('O', 104\.5/.test(gj) &&
       /h2s: BENT_MOL\('S', 92/.test(gj) &&
       /so2: BENT_MOL\('S', 119/.test(gj),
    'H₂O、H₂S、SO₂ 的鍵角不可畫成直線');
  const mg3n2 = dj.slice(dj.indexOf("id:'dc-mg3n2'"), dj.indexOf("id:'dc-n2'"));
  must(/x:530, y:250, r:60/.test(mg3n2) && /x:790, y:250, r:60/.test(mg3n2),
    'Mg₃N₂ 的氮離子方括號與電荷必須分開');
  must(/const right = Math\.max\(\.\.\.atoms\.map\(a => a\.x \+ a\.r\)\) \+ 110/.test(gj),
    '點叉圖 viewBox 右側沒有預留離子電荷標籤空間');
});

test('離子電子對用語、SO₂ 八隅體模型及電子數文法清楚', () => {
  const gj = readFileSync(path.join(ROOT, '_src', 'game.js'), 'utf8');
  const dj = readFileSync(path.join(ROOT, '_src', 'data.js'), 'utf8');
  must(/non-bonding outer electron pairs/.test(gj) &&
       /not directional covalent lone pairs/.test(gj),
    '單原子離子電子對必須說明為非鍵結外層電子');
  must(/This Lewis model places 10 electrons around period-3 sulfur/.test(gj) &&
       /octet-respecting resonance representation/.test(gj),
    'SO₂ 的擴展八隅體 Lewis 模型未說明');
  must(/outer electron' \+ \(outer === 1 \? '' : 's'\)/.test(gj),
    '一粒外層電子的文法沒有依數量使用單數');
  const so2 = dj.slice(dj.indexOf("id:'dc-so2'"), dj.indexOf('\n];', dj.indexOf("id:'dc-so2'")));
  must(/period-3 sulfur/.test(so2) && /resonance representation/.test(so2),
    'SO₂ 點叉圖提示沒有交代模型選擇');
});

test('點叉圖錯嘅時候要指出邊一粒電子錯，唔止講再試一次', () => {
  const g = readFileSync(path.join(ROOT, '_src', 'game.js'), 'utf8');
  // Every fault carries the slot indices it is about.
  must(/spots: slots\.map\(\(s, si\) => \(s\.kind === 'lone' && s\.atom === i\)/.test(g),
    '孤對數目錯時冇記低係邊幾個 slot');
  must(/spots: slots\.map\(\(s, si\) => \{\s*if \(s\.kind !== 'bond'\) return -1;/.test(g),
    '鍵對符號錯時冇記低係邊幾個 slot');
  must(/markBracket: true/.test(g),
    '漏方括號時冇標記，玩家唔知要喺邊度加');
  // Those indices become numbered rings drawn on the board.
  must(/const spot = \{ slots: \[\], ringNo: \{\}, bracket: false \};/.test(g),
    'checkDC() 冇把錯處整理成 spot');
  must(/spot\.ringNo\[si\] = spot\.slots\.length;/.test(g),
    '錯處冇編號，卡片同圖對唔上');
  must(/class="slotBad" cx=/.test(g) && /class="slotBadNum"/.test(g),
    'renderDC() 冇喺圖上畫編號圈');
  must(/class="slotBracketBad"/.test(g),
    'renderDC() 冇畫虛線方括號');
  must(/dcq\.spot = errs\.length \? spot : null;/.test(g),
    'checkDC() 冇保存 spot，圈會即刻消失');
  must(/if \(!ok && \(spot\.slots\.length \|\| spot\.bracket\)\) renderDC\(\);/.test(g),
    '按 Check 之後冇重畫圖，圈要等下一下點擊才出現');
  // The player must be told what the rings mean, and each card must say which one it is.
  must(/amber means nothing is there yet, red means the wrong thing is/.test(g),
    '提示冇解釋黃圈同紅圈嘅分別');
  must(/Rings ' \+ e\.spots\.map/.test(g),
    '卡片冇寫自己係圖上第幾個圈');
  // The counting step names the difference instead of "try again".
  must(/every bond in ' \+ p\.sym \+ ' is ONE shared pair/.test(g),
    '計數步答錯時冇指出邊一項對、邊一項差幾多');
  must(/\(= ' \+ \(p\.lone \* 2\) \+ ' \+ ' \+ \(p\.bond \* 2\) \+ ' electrons\)/.test(g),
    '計數步嘅正確答案冇列出電子算式');
});

test('第三個化合物做完要即刻有總結，唔可以等到九站全清', () => {
  const g = readFileSync(path.join(ROOT, '_src', 'game.js'), 'utf8');
  const tpl = readFileSync(path.join(ROOT, '_src', 'template.html'), 'utf8');
  const css = readFileSync(path.join(ROOT, '_src', 'styles.css'), 'utf8');

  // The wrap must be its own panel with the three things a learner needs.
  ['lessonWrapModal', 'lwKicker', 'lwClock', 'lwLearned', 'lwWeak', 'lwNext', 'lwGoBtn']
    .forEach(function (id) {
      must(new RegExp('id="' + id + '"').test(tpl), 'template.html 冇 ' + id + '，總結面板冇位置顯示佢');
    });

  // Three compounds, not nine: the lesson is the thing the brief times at 6-10 min.
  must(/const LESSON_TOTAL = 3;/.test(g), '冇定義 LESSON_TOTAL = 3，課程終點冇數');
  must(/mainDone\(\) >= LESSON_TOTAL && !SESSION\.lessonWrap && !SESSION\.summary/.test(g),
    'lessonWrapDue() 冇用第三個化合物做條件，完咗第三站都唔會彈總結');
  // The trigger must run from checkAllMainDone() and must not wait for the ninth stop.
  must(/if \(lessonWrapDue\(\)\) \{\s*\n\s*setTimeout\(/.test(g),
    'checkAllMainDone() 冇觸發課程總結，玩家做完三站都冇完結感');
  must(/state === STATE\.WORLD && !paused && !SESSION\.summary/.test(g),
    '課程總結冇守衛，會喺戰鬥進行中硬彈出嚟');

  // What it must say: learned, weakest, next.
  must(/What you can now do/.test(g) && /Weakest spot right now/.test(g) && /Next stop/.test(g),
    '總結冇齊「學到乜／弱點／下一站」三欄');
  must(/x\.p >= 80/.test(g), '「學到乜」冇用成績門檻判斷，只會列口號');
  must(/sort\(\(a, b\) => a\.p - b\.p\)\[0\]/.test(g), '「弱點」冇挑最低分嗰項');
  must(/const nx = nextMainNode\(\);/.test(g), '「下一站」冇由任務卡嘅下一個節點取名');

  /* No countdown any more. A first-timer read "59 s left in your wrap-up" as a
     test timer and rushed the one panel meant to be read slowly, so the clock
     was removed outright and the line now says there is no timer. What is still
     locked: no interval may be re-introduced, and closing the panel keeps the
     cheap safety call that would stop one if it ever came back. */
  must(!/setInterval\(lwTick/.test(g) && !/lwLeft/.test(g),
    '課程總結又加返倒數時計，新手會當成考試計時');
  must(/function lwStopClock\(\)/.test(g) && /lwStopClock\(\);\s*\n\s*closeModal\('lessonWrapModal'\)/.test(g),
    '關閉總結時冇停時計，會喺背景一直跑');
  must(/there is no timer/.test(g), '冇一句講明總結唔計時');

  // Once per session: reopening on every refresh is the failure mode that would hide it.
  must(/SESSION\.lessonWrap = Date\.now\(\);/.test(g), '關閉後冇記錄，下次刷新會再彈一次');
  must(/function showLessonWrap\(\) \{\s*\n\s*if \(SESSION\.lessonWrap\) return;/.test(g),
    'showLessonWrap() 冇自我守衛，會被重複叫出嚟');

  // Escape must close it, and it must be reachable for QA.
  must(/if \(\$\('lessonWrapModal'\)\.classList\.contains\('show'\)\) \{ lwClose\(\); return; \}/.test(g),
    'Escape 冇納入課程總結，手機用戶按唔走');
  must(/lesson: \{ open: showLessonWrap, close: lwClose, due: lessonWrapDue,/.test(g),
    'window.__bq 冇匯出 lesson，probe 驅動唔到');

  // Readable: every block has a heading and a size floor.
  must(/\.lwClock\{/.test(css) && /\.lwBlock \.lwHead\{/.test(css),
    'styles.css 冇課程總結樣式，面板會係一坨預設字');
  const lwBody = /\.lwBlock p\{[^}]*\}/.exec(css);
  must(lwBody && /margin:0 0 6px/.test(lwBody[0]), '課程總結嘅正文規則冇 margin');
  sizeAtLeast(css, /\.lwBlock p\{[^}]*\}/, 18.16,
    '課程總結嘅正文');
  sizeAtLeast(css, /#lessonWrapModal \.modalFoot button\{[^}]*/, 17.4,
    '手機版總結按鈕');
});

test('手機觸控目標唔會細過 44px，標籤唔會被切走', () => {
  const css = readFileSync(path.join(ROOT, '_src', 'styles.css'), 'utf8');
  const tpl = readFileSync(path.join(ROOT, '_src', 'template.html'), 'utf8');

  // The block must exist and must be scoped to a phone, not to the desktop.
  must(/@media \(max-width:620px\)\{[\s\S]{0,240}44 px targets/.test(css) ||
       /phone: 44 px targets/.test(css),
    'styles.css 冇手機觸控目標嘅規則區塊');
  const block = css.slice(css.indexOf('phone: 44 px targets'));
  must(block.length > 400, '手機觸控目標規則區塊唔完整');

  // Every rule that answered a measured failure, by name.
  must(/#qpBeaconBtn,#qpFoldBtn\{min-width:44px;min-height:44px/.test(block),
    '任務卡上兩個圖示掣冇放大到 44px，手指按唔中');
  sizeAtLeast(block, /\.qpFoldChev\{[^}]*/, 20,
    '摺疊箭咀');
  must(/#qpTab\{width:48px/.test(block),
    '任務卡把手冇加闊，喺手機上一隻手指都嫌窄');

  must(/#chapterTitle,\.chapterTitle\{line-height:1\.32/.test(block),
    '章節標題仍然被自己行高切走');
  must(/#bigHint \.bhSkip\{padding:11px 20px;min-height:44px/.test(block),
    '跳過教學嘅掣仍然細過 44px —— 卡住嘅新手第一個會搵佢');
  must(/#glossaryCloseBtn\{min-width:44px;min-height:44px\}/.test(block),
    '詞彙抽屜嘅關閉掣仍然細過 44px');
  must(/#dialogModal \.modalFoot button\{min-height:44px\}/.test(block),
    '對話面板按鈕仍然差兩像素先到 44px');
  must(/#topbar \.iconBtn\{min-width:44px;min-height:44px/.test(block),
    '頂欄圖示掣一邊 44px 但另一邊唔夠，一樣係按唔中');

  // And the floor must not be bought by shrinking text below the site minimum.
  must(!/font-size:1[0-6](\.\d+)?px/.test(block),
    '手機版有字級跌到 17px 以下，等於用細字換位');

  // The elements the rules target must actually exist, or the CSS is decoration.
  ['qpBeaconBtn', 'qpFoldBtn', 'qpTab', 'chapterTitle', 'bhSkip', 'glossaryCloseBtn']
    .forEach(function (id) {
      must(new RegExp('id="' + id + '"').test(tpl), 'template.html 冇 #' + id + '，對應嘅 44px 規則係死碼');
    });
});

test('對話面板主掣嘅文字喺手機唔可以被切走', () => {
  const css = readFileSync(path.join(ROOT, '_src', 'styles.css'), 'utf8');
  const game = readFileSync(path.join(ROOT, '_src', 'game.js'), 'utf8');
  const tpl = readFileSync(path.join(ROOT, '_src', 'template.html'), 'utf8');
  const i = css.indexOf('phone: 44 px targets');
  must(i > 0, 'styles.css 冇手機區塊');
  const block = css.slice(i);

  // A screenshot showed "Next question" rendered as "Next questio" at 360 px:
  // the two footer groups together were wider than the card, and flex:0 0 auto
  // stopped the row from giving either of them less. The footer has to stack.
  must(/last button in the row gets its tail cut off/.test(css),
    '冇咗「footer 會切斷最後一個掣」嘅註解，即係冇人記得呢個 bug');
  must(/#dialogModal \.modalFoot\{flex-direction:column;align-items:stretch/.test(block),
    '對話面板 footer 喺手機仍然係一行，主掣會再一次被切');
  must(/#dialogModal \.footHelpGroup\{display:grid;grid-template-columns:1fr 1fr/.test(block),
    '兩個次要掣仍然 flex:0 0 auto，會撐爆整行');
  must(/#dialogModal \.footGo\{display:block;margin-left:0/.test(block),
    '.footGo 仲有 margin-left:auto，主掣唔會獨佔一行');
  must(/#dialogModal \.modalFoot button\{width:100%;min-width:0;white-space:normal/.test(block),
    '主掣仍然唔識換行，長標籤會被 overflow 食掉');

  // Wrapping must be allowed but not forced: the label has to stay one word per line.
  must(/overflow-wrap:anywhere/.test(block), '冇 overflow-wrap，超長單字仍然會爆出嚟');
  // Scoped to the footer: nowrap is legitimate elsewhere in the phone block
  // (single-glyph icon buttons), but never on a footer label that has to wrap.
  const foot = block.slice(block.indexOf('#dialogModal .modalFoot'));
  const footRule = foot.slice(0, foot.indexOf('}') + 1);
  must(!/white-space:nowrap/.test(footRule), '對話面板主掣仍然 nowrap，長標籤會被切走');

  // The footer must keep the groups it is styling; a rename here silently kills
  // the rules. Both footers use them - the dialogue and the dot-cross board - so
  // a count of two is the real contract, not "at least one somewhere".
  const helpGroups = (tpl.match(/class="footHelpGroup"/g) || []).length;
  const goGroups = (tpl.match(/class="footGo"/g) || []).length;
  must(helpGroups >= 2, 'template.html 只有 ' + helpGroups + ' 個 footHelpGroup，有一個 footer 冇分組');
  must(goGroups >= 2, 'template.html 只有 ' + goGroups + ' 個 footGo，有一個 footer 主掣唔會獨佔一行');
  must(/dialogFoot\(/.test(game), 'game.js 冇 dialogFoot()，footer 又變返兩處各自砌');
  /* A wrong answer used to strip the Hint button: dialogFoot() hid it
     unconditionally for every footer it built, so the step the player just got
     wrong was the one step they could not ask for help on. The retry branch
     must now hand the button back unless the hint is already spent on this
     step. Assert the CALL on dialogHintBtn inside the !ok branch - a comment
     mentioning the button would satisfy a naive literal search. */
  const df = game.slice(game.indexOf('function dialogFoot'), game.indexOf('function dialogFoot') + 2200);
  const notOk = df.slice(df.indexOf('if (!ok) {'));
  must(/dialogHintBtn'\)\.style\.display = ''/.test(notOk),
    '答錯之後 Hint 掣又消失，玩家最需要提示嘅時候反而冇得撳');
  must(/if \(!hintForStep\(dlg\.step\)\)/.test(notOk),
    '答錯分支冇檢查提示係咪已經用過，會俾人重複拎提示');
});

test('手機版 HUD 各有各嘅位置，唔會互相蓋住', () => {
  const css = readFileSync(path.join(ROOT, '_src', 'styles.css'), 'utf8');
  const tpl = readFileSync(path.join(ROOT, '_src', 'template.html'), 'utf8');
  const probe = readFileSync(path.join(ROOT, 'scripts', 'probe-phone.mjs'), 'utf8');

  /* Measured at 360x640: the centered "Drag to look" pill sat on the ultimate
     meter (overlap 47x36). The meter column owns the right edge, so the hint has
     to reserve it.
     The meters are no longer pinned one by one - they live in a #meterStack
     column - so read the column's own geometry and check the hint reserves it.
     Hard-coding 150/10 here only re-tested yesterday's implementation; what must
     stay true is that lockHint stops exactly at the column's left edge. */
  const stackRule = /#meterStack\{right:(\d+)px;bottom:134px;width:(\d+)px\}/.exec(css);
  must(stackRule, '手機版冇 #meterStack 定寬，計量條又變返各自浮喺角落');
  const meterRight = Number(stackRule[1]), meterWidth = Number(stackRule[2]);
  must(meterWidth > 0, '計量條欄闊度係 0，成欄都會消失');
  must(new RegExp('#lockHint\\{left:12px;right:' + (meterWidth + meterRight + 8) + 'px;transform:none').test(css),
    '提示藥丸留嘅右邊界（' + (meterWidth + meterRight + 8) + 'px）同計量條欄（' +
    meterRight + '+' + meterWidth + '）對唔上，會再一次蓋住 R/K 計量條');
  must(/#lockHint\{[^}]*text-align:center/.test(css), '提示藥丸改成單邊對齊，視覺上會偏左');

  /* The chapter card is an announcement read once, over the quest panel and the
     training banner. At .82 both ghosted through the body copy. The rule has to
     be read from the phone block, not from the first #chapterCard in the file:
     the desktop one is already .95, so testing "somewhere the card is nearly
     opaque" passes while the phone override stays translucent. */
  const cardRules = css.match(/#chapterCard\{[^}]*\}/g) || [];
  const phoneCard = cardRules.filter((r) => /top:9%/.test(r));
  must(phoneCard.length === 1, '搵唔到手機版章節卡規則（top:9%）');
  /* The gradient's FIRST stop is what sits over the body copy, so that is what
     has to be opaque. Checking "some alpha above .95 anywhere in the rule" passes
     on the bottom stop alone while the top half stays see-through. */
  const firstStop = phoneCard[0].match(/linear-gradient\([^,]*,\s*rgba\(9,20,24,\.(\d+)\)/);
  must(firstStop !== null, '電話版章節卡冇漸層底色');
  must(Number('0.' + firstStop[1]) >= 0.95,
    '章節卡頂部仍然半透明（alpha 0.' + firstStop[1] + '），任務面板會由字後面透出嚟');

  /* A probe that measures invented ids passes without measuring anything: the
     first HUD-overlap check looked for qpPanel/hpBar/timerPill, none of which
     exist, so it compared two boxes and never failed. */
  ['qpPanel', 'hpBar', 'timerPill'].forEach(function (ghost) {
    must(!new RegExp("'" + ghost + "'").test(probe), '探針仍然量緊唔存在嘅 #' + ghost + '，等於冇量');
  });
  ['hpMeter', 'ultMeter', 'skillMeter', 'lockHint'].forEach(function (id) {
    must(new RegExp("'" + id + "'").test(probe), '探針冇量 #' + id + '，HUD 重疊會靜靜雞過關');
    must(new RegExp('id="' + id + '"').test(tpl), 'template.html 冇 #' + id + '，對應規則係死碼');
  });
});

/* ---- Played as a first-timer, three of these were dead ends ---- */
test('攞唔到 pointer lock 嘅時候，第 2 步要改口講拖曳，唔可以繼續叫玩家郁滑鼠', () => {
  const wj = readFileSync(path.join(ROOT, '_src', 'world.js'), 'utf8');
  const gj = readFileSync(path.join(ROOT, '_src', 'game.js'), 'utf8');
  /* The tester's browser refused pointer lock. The banner still said "CLICK
     ONCE, THEN MOVE THE MOUSE", the mouse moved nothing, and nothing on screen
     said that dragging works - ten minutes on the same screen. The world layer
     now reports what was actually granted, and the banner picks its copy from
     that. */
  must(/let lockState = 'unknown';/.test(wj), 'world.js 冇記錄 pointer lock 實際有冇成功');
  must(/document\.addEventListener\('pointerlockerror'/.test(wj),
    '冇監聽 pointerlockerror，被拒絕嘅時候個遊戲完全唔知');
  must(/function setLockState\(next\)/.test(wj), '冇 setLockState()，拒絕之後冇人通知 game.js');
  must(/setLockState\(on \? 'locked' : 'dragging'\)/.test(wj),
    'pointerlockchange 冇更新 lockState，放開滑鼠之後文案唔會跟住變');
  must(/if \(!cv\.requestPointerLock\) \{ setLockState\('dragging'\); return; \}/.test(wj),
    '瀏覽器根本冇 requestPointerLock 時，仍然當佢有得鎖');
  must(/result\.catch\(\(\) => \{ setLockState\('dragging'\)/.test(wj),
    'promise 被拒絕時冇切去拖曳模式');
  must(/onLockState, getLockState,/.test(wj), 'WORLD 冇匯出 onLockState/getLockState');
  must(/let tutDragLook = false;/.test(gj), 'game.js 冇 tutDragLook 狀態');
  must(/PRESS AND DRAG TO LOOK AROUND/.test(gj), '第 2 步冇「按住拖曳」版本嘅標題');
  must(/This browser will not capture the mouse, so press and hold/.test(gj),
    '第 2 步冇解釋點解要用拖曳');
  must(/WORLD\.onLockState\(function \(s\)/.test(gj), 'boot() 冇訂閱 lockState，文案唔會自動改');
  must(/if \(tutStep === 2\) tutShow\(2\);/.test(gj), '收到 lockState 之後冇重畫第 2 步');
  /* The degrees turned must still be reported on this route, or the player has
     no evidence that dragging is registered at all. */
  must(/tutLive\(Math\.round\(Math\.min\(360, tutLook \* 180 \/ Math\.PI\)\)/.test(gj),
    '第 2 步冇顯示已轉嘅角度');
});

test('Cl⁻ 嘅電子核算要加得埋數，唔可以寫「8 粒留喺 Cl」再「8 + 0 = 7」', () => {
  const gj = readFileSync(path.join(ROOT, '_src', 'game.js'), 'utf8');
  /* Reported straight off the screen: "Account for the 7 outer electrons of Cl:
     8 stay on Cl as 4 lone pairs … 8 + 0 = 7". A chloride ion really holds 8,
     because it gained the electron the metal gave away, so the sentence was
     both self-contradictory and wrong - and it was printed twice, once in the
     counting step and once in the recap. */
  must(/const gained = outer !== null && p\.bond === 0 && p\.lone \* 2 > outer \? p\.lone \* 2 - outer : 0;/.test(gj),
    'pairsExplanation() 冇計「離子由金屬得到幾粒電子」');
  must(/started with ' \+ outer \+ ' outer electron/.test(gj),
    '英文版仍然由中性原子嘅外層電子數講起');
  must(/and gained ' \+ gained \+ ' electron/.test(gj),
    '英文版冇講離子得到幾粒電子');
  must(!/and gained ' \+ gained \+ ' from the metal/.test(gj),
    '離子核算假設負離子只會從金屬得到電子');
  must(/' \+ \(p\.lone \* 2\) \+ ' \+ 0 = ' \+ \(p\.lone \* 2\)/.test(gj),
    '英文版算式仍然以中性原子數目結尾，加唔埋數');
  must(/原本只有 ' \+ outer \+ ' 粒外層電子/.test(gj), '中文版仍然由中性原子嘅外層電子數講起');
  must(/後來得到 ' \+ gained \+ ' 粒/.test(gj), '中文版冇講離子得到幾粒電子');
  /* The ion branch must not end on the atom's original count: that is exactly
     the "8 + 0 = 7" that was on screen. The neutral branch still legitimately
     ends on `outer`, because there the sum really is the atom's own count. */
  const enStart = gj.indexOf("gained > 0\n        ? name + ' started with '");
  const enIon = gj.slice(enStart, gj.indexOf(": outer !== null", enStart));
  must(enIon.length > 200, '搵唔到英文離子分支');  must(enIon.indexOf("= ' + outer") < 0, '英文離子分支仍然以中性原子數目收尾（加唔埋數）');
  const zhStart = gj.indexOf("? name + ' 原本只有 '");
  const zhIon = gj.slice(zhStart, gj.indexOf(": outer !== null", zhStart));
  must(zhIon.length > 150, '搵唔到中文離子分支');
  must(zhIon.indexOf("= ' + outer") < 0, '中文離子分支仍然以中性原子數目收尾（加唔埋數）');
  /* The explanation and recap must share one accounting helper, not duplicate
     arithmetic that can drift. */
  must(/function pairsShort\(c\)/.test(gj), '冇 pairsShort()，總結會用另一套數');
  must(/function ionPairAccounting\(c, p\) \{[\s\S]*?const gained = outer !== null && p\.bond === 0 && p\.lone \* 2 > outer \? p\.lone \* 2 - outer : 0;/.test(gj),
    '離子電子數沒有共用核算 helper');
  must((gj.match(/ionPairAccounting\(c, p\)/g) || []).length >= 2,
    'pairsExplanation() 同 pairsShort() 沒有共用離子核算');
  /* Data check: every ion in the deck really does end up holding 8 (or 4 for
     the nitride-like N³⁻ in Mg₃N₂ it is 8 too), so the sentence can be tested
     rather than eyeballed. */
  const dj = readFileSync(path.join(ROOT, '_src', 'data.js'), 'utf8');
  const OUTER = { H: 1, B: 3, C: 4, N: 5, O: 6, F: 7, Si: 4, P: 5, S: 6, Cl: 7, Br: 7, I: 7, Mg: 2, Na: 1, Ca: 2, Al: 3, Li: 1, K: 1, Be: 2 };
  const ionRecs = dj.split(/\n\s*\{ id:'/).slice(1);
  let ionsChecked = 0;
  for (const rec of ionRecs) {
    const m = /ions:\[\[('?)([A-Za-z]+)\1,[^\]]*\]/.exec(rec);
    if (!m) continue;
    const body = rec.slice(rec.indexOf('ions:['));
    const pairs = /pairs:\{sym:'([A-Za-z]+)',\s*lone:(\d+),\s*bond:(\d+)\}/.exec(rec);
    const ions = [];
    const re = /\['([A-Za-z]+)',\s*(-?\d+)\]/g;
    let g;
    while ((g = re.exec(body))) ions.push({ sym: g[1], ch: Number(g[2]) });
    const neg = ions.find(x => x.ch < 0);
    if (!neg || !OUTER[neg.sym]) continue;
    if (pairs) continue;                     /* an explicit pairs:{} block wins */
    const lone = Math.floor((OUTER[neg.sym] + Math.abs(neg.ch)) / 2);
    const id = (/^\s*([a-z0-9]+)'/.exec(rec) || [])[1];
    must(lone * 2 === 8 || lone * 2 === 2 || lone * 2 === 6,
      '離子 ' + id + '（' + neg.sym + '）得到電子之後周圍有 ' + (lone * 2) + ' 粒，算式會講錯');
    ionsChecked++;
  }
  must(ionsChecked >= 20, '只檢查到 ' + ionsChecked + ' 個離子，資料解析可能壞了');
});

test('第一個化合物唔可以要走成半分鐘先去到', () => {
  const dj = readFileSync(path.join(ROOT, '_src', 'data.js'), 'utf8');
  /* Tester walked at 2.2 m/s and measured 38 m and 61 m to the first two
     stops: 17 to 28 seconds of holding W before any chemistry, and that is
     before getting lost. The lesson ends near the spawn, so the first stop has
     to be close enough to see. */
  const m = /\{ id:'n1',[^}]*x:\s*(-?[\d.]+),\s*z:\s*(-?[\d.]+)/.exec(dj);
  must(m !== null, '搵唔到主線第一站 n1');
  const x = Number(m[1]), z = Number(m[2]);
  const d = Math.hypot(x, z);
  must(d <= 20, '第一站離出生點 ' + d.toFixed(1) + ' m，以 2.2 m/s 行要 ' + (d / 2.2).toFixed(0) + ' 秒');
  must(d >= 8, '第一站只有 ' + d.toFixed(1) + ' m，太近就冇「行過去」嘅感覺');
  /* The tutorial's own bar is calibrated to 26 m; a stop inside that range is
     what makes the bar reachable in the few seconds it promises. */
  const gj = readFileSync(path.join(ROOT, '_src', 'game.js'), 'utf8');
  must(/tutProgress\(1 - d \/ 26\)/.test(gj), '教學第 3 步嘅進度條唔再以 26 m 為滿');
  must(d < 26, '第一站 ' + d.toFixed(1) + ' m 已經超出教學進度條嘅 26 m 範圍');
});

test('迷思選項要寫成完整句子，同普通選項睇得出分別', () => {
  const dj = readFileSync(path.join(ROOT, '_src', 'data.js'), 'utf8');
  const gj = readFileSync(path.join(ROOT, '_src', 'game.js'), 'utf8');
  const css = readFileSync(path.join(ROOT, '_src', 'styles.css'), 'utf8');
  /* Reported from the screen: A Metallic bond / B Covalent — NaCl is made of
     small molecules / C Covalent bond / D Ionic bond. B and C both open with
     "Covalent", so a beginner reads them as the same answer said twice. The
     trap option is now a full sentence and carries a dashed frame and a label,
     so it reads as a claim to judge rather than a second definition. */
  const traps = [];
  const recs = dj.split(/\n\s*\{ id:'/).slice(1);
  for (const rec of recs) {
    const i = rec.indexOf('trap:{');
    if (i < 0) continue;
    /* The trap also carries name:{en,zh}, and that block comes FIRST - so it
       has to be removed before the claim's own strings are read, otherwise this
       test compares the misconception's name against the option it appears as
       and always passes. */
    const seg = rec.slice(i, i + 900).replace(/name:\{[^}]*\}/, '');
    const en = /en:'((?:[^'\\]|\\.)*)'/.exec(seg);
    const zh = /zh:'((?:[^'\\]|\\.)*)'/.exec(seg);
    traps.push({ id: (/^\s*([a-z0-9]+)'/.exec(rec) || [])[1], en: en ? en[1] : '', zh: zh ? zh[1] : '' });
  }
  must(traps.length >= 3, '只搵到 ' + traps.length + ' 個迷思選項');
  for (const t of traps) {
    /* A bare label ("Covalent — …") is the shape that collided with the real
       option. A full sentence names its subject and carries a reason. */
    const label = /^(Covalent|Ionic|Metallic)\s*[—–-]/.exec(t.en);
    must(label === null,
      t.id + ' 嘅迷思選項仍然以「' + (label ? label[1] : '') + ' —」開頭，會同普通選項撞');
    must(/\b(is|are|has|have|cannot|because|conducts|held)\b/.test(t.en),
      t.id + ' 嘅迷思選項唔係完整句子：' + t.en);
    must(/because|so |which is why/.test(t.en), t.id + ' 嘅迷思選項冇講原因，玩家睇唔出係一個「講法」');
    must(t.zh.length > 8, t.id + ' 嘅中文迷思選項太短');
  }
  /* And the option itself must look different, not merely be worded better. */
  must(/\(o\.trap \? ' optTrap' : ''\)/.test(gj), '選項渲染冇為迷思加 class');
  must(/class="optBadge"/.test(gj), '迷思選項冇標籤');
  must(/\.optTrap\{border-style:dashed/.test(css), '迷思選項冇視覺分隔（虛線框）');
  must(/\.optBadge\{/.test(css), '迷思選項標籤冇樣式');
  must(/\.optTrap \.optText\{font-style:italic\}/.test(css), '迷思選項文字冇同普通選項分開');
});

test('完成一個化合物之後，總結要收到每步一句，詳細解釋另開一層', () => {
  const gj = readFileSync(path.join(ROOT, '_src', 'game.js'), 'utf8');
  const css = readFileSync(path.join(ROOT, '_src', 'styles.css'), 'utf8');
  /* Reported: the PERFECT BOND screen carried the story, four paragraphs of
     WHAT YOU LEARNED and the poster reminder at once. At a six to ten minute
     pace that is a wall, not a reward. */
  must(/function firstSentence\(/.test(gj), '冇 firstSentence()，每步仍然印完整段');
  must(/function recapOneLine\(c, step\)/.test(gj), '冇 recapOneLine()');
  must(/recapOneLine\(c, 1\)/.test(gj) && /recapOneLine\(c, 2\)/.test(gj) && /recapOneLine\(c, 3\)/.test(gj),
    '總結三步冇改用每步一句');
  must(/'<details class="recapMore"><summary>'/.test(gj), '詳細解釋冇收埋喺另一層');
  must(/class="recapDetailStep"/.test(gj), '詳細層冇分段');
  must(/4 · Electron accounting/.test(gj), '詳細層冇電子核算（原始算式要靠這層保留）');
  must(/textOf\(pairsExplanation\(c\)\)/.test(gj), '詳細層冇印完整算式，刪走之後就冇得睇');
  must(!/'<p>' \+ textOf\(explain\(c, 1\)\) \+ '<\/p>'/.test(gj), '總結仍然直接印第一步全文');
  must(/One line per step/.test(gj), '標頭仍然寫成四段解釋');
  must(/\.recapMore>summary\{[^}]*min-height:44px/.test(css), '詳細層嘅開關唔夠 44px 高');
  sizeAtLeast(css, /\.recapDetailStep>p\{[^}]*/, 18.16, '詳細層');
});

test('完成卡要有「下一個化合物」直接帶去下一站，唔好要玩家自己再按', () => {
  const gj = readFileSync(path.join(ROOT, '_src', 'game.js'), 'utf8');
  const tpl = readFileSync(path.join(ROOT, '_src', 'template.html'), 'utf8');
  /* The recap ended at "Back to world": the player then had to find the quest
     panel and press "Take me there" to continue a lesson they had just proved
     they understood. */
  must(/function nextStopActions\(container, close\)/.test(gj), '冇 nextStopActions()');
  must(/next\.id = 'recapNextBtn';/.test(gj), '完成卡嘅前進掣冇 id，測試同 QA 都捉唔到');
  must(/Go to the next compound →/.test(gj), '完成卡冇「去下一個化合物」');
  must(/close\(true\); openNextLab\(\);/.test(gj), '前進掣冇真正載入下一站');
  must(/if \(guided\) labCompletionActions\(\$\('dialogActions'\), closeDialog\);\s*\n\s*else nextStopActions\(\$\('dialogActions'\), closeDialog\);/.test(gj),
    '對話完成卡只喺 guided 模式先有前進掣');
  must(/if \(guided\) labCompletionActions\(\$\('dcActions'\), closeDC\);\s*\n\s*else nextStopActions\(\$\('dcActions'\), closeDC\);/.test(gj),
    '點叉圖完成卡只喺 guided 模式先有前進掣');
  /* A button in the scroll area is not a route. Measured at 1440x900, the recap
     body pushed the next-compound button to y=1147, below a 900 px viewport. */
  must(/<div id="dcActions" class="labChoices"><\/div>/.test(tpl), '點叉圖 footer 冇 dcActions 容器');
  must(/id="dialogActions" class="labChoices"><\/div>/.test(tpl), '對話 footer 冇 dialogActions 容器');
  /* Measured at 1440x900 before the move: the recap body pushed the button to
     y=1147 on a 900 px viewport, and at 360x640 the dot-and-cross next button
     sat at y=545 inside a scroll area that ends at y=470. A reward card whose
     next step is below the fold is still a hidden step. */
  const footAt = tpl.indexOf('<div class="footGo">', tpl.indexOf('id="dialogModal"'));
  const actAt = tpl.indexOf('id="dialogActions"');
  must(footAt > 0 && actAt > footAt, '對話前進掣唔喺 footer，會隨總結內容捲走');
  const dcFoot = tpl.indexOf('<div class="footGo">', tpl.indexOf('id="dotcrossModal"'));
  const dcAct = tpl.indexOf('id="dcActions"');
  must(dcFoot > 0 && dcAct > dcFoot, '點叉圖前進掣唔喺 footer，會隨圖捲走');
  const css = readFileSync(path.join(ROOT, '_src', 'styles.css'), 'utf8');
  /* The rule that decides whether the phone footer labels wrap. Asserting the
     whole declaration as one literal broke the moment the type scale rewrote
     the px value, so each property the label needs is asserted on its own and
     the size is checked against the floor instead of a frozen number. */
  const dcFootRule = /#dotcrossModal \.modalFoot button\{[^}]*\}/.exec(css);
  must(dcFootRule, '點叉圖手機 footer 冇按鈕規則');
  must(/width:100%/.test(dcFootRule[0]), '點叉圖手機 footer 按鈕冇佔滿一行');
  must(/white-space:normal/.test(dcFootRule[0]) && !/white-space:nowrap/.test(dcFootRule[0]),
    '點叉圖手機 footer 仍然用 nowrap，「Back to world」同「Go to the next compound」會被切');
  must(/overflow-wrap:anywhere/.test(dcFootRule[0]), '點叉圖手機 footer 缺 overflow-wrap:anywhere');
  sizeAtLeast(css, /#dotcrossModal \.modalFoot button\{[^}]*\}/, 17, '點叉圖手機 footer 按鈕');
  must(/bi\('Next compound →', '下一個化合物 →'\)/.test(gj), 'labCompletionActions() 仍然係英文硬編碼');
});

test('「帶我去」探針要等教學 banner 真係出咗先判斷，唔可以自己太早讀', () => {
  const probe = readFileSync(path.join(ROOT, 'scripts', 'probe-objective-go.mjs'), 'utf8');
  /* The probe reported "the button is live during training step 1" while a
     real player sees it disabled with "Finish this training step first". It
     slept a flat 2.2 s and then read `disabled`; headless Chrome paints the
     loop at a few frames per second, so the banner had not appeared, tutStep
     was still 0, and the button was legitimately enabled. The fix belongs in
     the probe - the game logic was right. */
  must(/const bannerUp = \(\) =>/.test(probe), '探針冇 bannerUp()，仍然靠固定 sleep');
  must(/bh\.classList\.contains\('show'\)/.test(probe), '探針冇等 banner 真正顯示');
  must(/window\.__bq\.tut\.step\(\)/.test(probe), '探針冇讀 tutStep');
  must(/for \(let i = 0; i < 150 && !bannerUp\(\); i\+\+\) await sleep\(100\);/.test(probe),
    '探針冇輪詢等 banner 出現');
  must(/out\.checks\.bannerUp = bannerUp\(\);/.test(probe), '探針冇記錄 banner 狀態，報告冇法判斷');
  must(/no training banner was on screen when this run started; the disabled check was skipped rather than guessed/.test(probe),
    '冇 banner 嘅時候探針仍然會亂報，唔會講明跳過');
  must(/const why = \(go\.getAttribute\('title'\) \|\| ''\)\.trim\(\);/.test(probe),
    '探針冇讀 dead button 嘅原因，disabled 但冇理由一樣係壞體驗');
  /* And the game logic must be untouched: the guard is still one line. */
  const gj = readFileSync(path.join(ROOT, '_src', 'game.js'), 'utf8');
  must(/if \(tutStep >= 1 && tutStep <= 5\) return bi\('Finish this training step first'/.test(gj),
    '為咗修探針而改咗遊戲邏輯；本來嘅判斷係對嘅');
});

test('手機任務卡嘅「帶我去」一定要留在可視範圍內，唔可以要玩家捲落去搵', () => {
  const css = readFileSync(path.join(ROOT, '_src', 'styles.css'), 'utf8');
  const tpl = readFileSync(path.join(ROOT, '_src', 'template.html'), 'utf8');
  /* Measured on 360x640 after the first stop moved closer: the objective card's
     own description is long enough that "Take me there" rendered at y=712 inside
     a panel whose visible band ends at y=440. The one control that ends the
     walking was the one thing you had to scroll to reach - and the probe did not
     notice, because it compared against the viewport instead of the panel.

     The first answer was `position:sticky` inside the scrolling card: it worked,
     but it needed an offset that had to stay in sync with the panel's padding.
     The control now sits in the panel's LAST ROW, outside the only scrolling
     child, so it cannot fall below the fold at any description length. The check
     pins that structure instead of the offset. */
  must(/id="questPanel"/.test(tpl), 'template 冇 #questPanel');
  must(/id="qpGoBtn"/.test(tpl), 'template 冇 #qpGoBtn');
  const band = css.slice(css.indexOf('Measured on 360x640: the objective card'));
  must(/#questPanel \.qpGo\{position:sticky;bottom:2px/.test(band) ||
       /\.qpBtnRow\{[^}]*display:flex/.test(css),
    '「帶我去」要留在任務面板嘅常駐列，唔可以跌落 scroll 區');
  /* And the row must be a SIBLING of the scroller, not inside it - that is the
     whole reason it cannot be pushed out of the panel. `.qpCur` is the only
     overflow-y:auto child, so anything after `#qpToggle` is permanently visible. */
  const curOpen = tpl.indexOf('<div class="qpCur">');
  const rowOpen = tpl.indexOf('<div class="qpBtnRow">');
  const toggleAt = tpl.indexOf('id="qpToggle"');
  must(curOpen > 0 && rowOpen > toggleAt && toggleAt > curOpen,
    'qpBtnRow 必須喺 .qpCur 之後，否則又會被內容推落去');
  /* And the probe has to judge against the panel band, not the whole viewport,
     or this regression walks straight through it again. */
  const probe = readFileSync(path.join(ROOT, 'scripts', 'probe-objective-go.mjs'), 'utf8');
  must(/const band = go\.closest\('#questPanel'\);/.test(probe), '探針冇用任務卡本身做比較範圍');
  must(/out\.checks\.panelBand = \{/.test(probe), '探針冇記錄任務卡可見範圍，報告睇唔出係 panel 定 viewport 出問題');
});


/* ---- C60 is a molecular solid, not a giant covalent network ----
   The record said struct:'giantcov' while its own note said "simple molecular,
   low melting point". The structure question then explained C60 as "billions of
   atoms in one network, no separate molecules, melts very high", which is wrong
   in three ways at once. This test reads every place C60's structure is
   explained and fails if the network story comes back. */
test('C\u2086\u2080 \u4fc2\u5206\u5b50\u56fa\u9ad4\uff0c\u5514\u53ef\u4ee5\u8a71\u4f60\u5b83\u4fc2\u5de8\u578b\u5171\u50f9\u7db2\u7d61\u3001\u7194\u9ede\u6975\u9ad8', () => {
  const dj = readFileSync(path.join(ROOT, '_src', 'data.js'), 'utf8');
  const gj = readFileSync(path.join(ROOT, '_src', 'game.js'), 'utf8');

  /* 1. The record must tag the molecular-solid kind, not the network kind. */
  const ci = dj.indexOf("id:'c60'");
  must(ci > 0, 'data.js \u627e\u5514\u5230 C\u2086\u2080 \u8a18\u9304');
  const c60 = dj.slice(dj.lastIndexOf('{', ci), dj.indexOf('}', dj.indexOf('note:', ci)));
  must(/struct:'fullerene'/.test(dj.slice(ci, ci + 200)),
    'C\u2086\u2080 \u55ae\u4e0b\u5462\u5beb struct:fullerene\uff08\u5206\u5b50\u56fa\u9ad4\uff09\uff0c\u5514\u53ef\u4ee5\u518d\u6a19 giantcov');
  must(!/struct:'giantcov'/.test(dj.slice(ci, ci + 200)), 'C\u2086\u2080 \u4ecd\u7136\u88ab\u6a19\u6210 giantcov');

  /* 2. Nothing may say the cages form one network or melt very high. */
  const said = (hay, en, zh) => hay.indexOf(en) >= 0 || hay.indexOf(zh) >= 0;
  const networkEn = 'one continuous network';
  const highMeltEn = 'melt at very high temperatures';
  const highMeltZh = '\u7194\u9ede\u6975\u9ad8';

  /* The C60 note itself. */
  must(!said(c60, networkEn, '\u4e00\u500b\u9023\u7e8c\u7db2\u7d61'), 'C\u2086\u2080 \u7684 note \u4ecd\u8aaa\u5b83\u662f\u9023\u7e8c\u7db2\u7d61');
  must(!said(c60, highMeltEn, highMeltZh), 'C\u2086\u2080 \u7684 note \u4ecd\u8aaa\u7194\u9ede\u6975\u9ad8');

  /* The giant-covalent explanation must name C60 as the exception, not list it. */
  const gcStart = gj.indexOf('giantcov: {');
  const gcEnd = gj.indexOf('fullerene: {', gcStart);
  must(gcStart > 0 && gcEnd > gcStart, '\u627e\u5514\u5230 giantcov \u89e3\u91cb\u5340\u6bb5');
  const gc = gj.slice(gcStart, gcEnd);
  must(gc.indexOf('Diamond, graphite and C\u2086\u2080 are giant covalent') < 0,
    'giantcov \u89e3\u91cb\u4ecd\u5c07 C\u2086\u2080 \u6b78\u5165\u5de8\u578b\u5171\u50f9\u7db2\u7d61');
  must(gc.indexOf('C\u2086\u2080 is NOT one of these') >= 0,
    'giantcov \u89e3\u91cb\u6c92\u6709\u660e\u78ba\u8b1a\u6e05 C\u2086\u2080 \u5514\u5c6c\u65bc\u5de8\u578b\u5171\u50f9\u7db2\u7d61');
  must(gc.indexOf('simplemol') < 0 || gc.indexOf('Diamond, graphite and') < 0,
    'giantcov \u89e3\u91cb\u4ecd\u4ee5\u820a\u65b9\u5f0f\u9ede\u540d C\u2086\u2080');

  /* 3. C60 must get its own kind and its own explanation. */
  must(/fullerene: \{/.test(gj), '\u6c92\u6709 fullerene \u7d50\u69cb\u985e\u578b');
  must(/fullerene: \[/.test(gj), '\u6c92\u6709 fullerene \u7684\u932f\u8aa4\u9078\u9805');
  const feStart = gj.indexOf('fullerene: {');
  const feEnd = gj.indexOf('simplemol: {', feStart);
  const fe = gj.slice(feStart, feEnd);
  must(fe.indexOf('separate cage molecules') >= 0, 'fullerene \u89e3\u91cb\u6c92\u6709\u8b1a\u660e\u662f\u7368\u7acb\u7c60\u72c0\u5206\u5b50');
  must(fe.indexOf('weak forces') >= 0, 'fullerene \u89e3\u91cb\u6c92\u6709\u8b1a\u660e\u5206\u5b50\u9593\u53ea\u6709\u5f31\u4f5c\u7528\u529b');
  must(fe.indexOf('melts at a low temperature') >= 0, 'fullerene \u89e3\u91cb\u6c92\u6709\u8b1a\u660e\u7194\u9ede\u4f4e');
  must(fe.indexOf('Diamond and graphite are the giant covalent case') >= 0,
    'fullerene \u89e3\u91cb\u6c92\u6709\u5c0d\u7167\u8aaa\u660e\u771f\u6b63\u5605\u7db2\u7d61\u4fc2\u947d\u77f3\u540c\u77f3\u58a8');
  must(fe.indexOf('\u4e26\u975e') < 0 && fe.indexOf(highMeltZh) < 0, 'fullerene \u89e3\u91cb\u4ecd\u8aaa\u7194\u9ede\u6975\u9ad8');

  /* 4. The revision summary must give C60 its own line, not fold it in. */
  must(/const fullereneLine = fullerene/.test(gj), '\u6eab\u7fd2\u7e3d\u7d50\u6c92\u6709\u70ba C\u2086\u2080 \u55ae\u7368\u5beb\u4e00\u884c');
  must(/rows \+ structureLine \+ fullereneLine/.test(gj), '\u6eab\u7fd2\u7e3d\u7d50\u6c92\u6709\u5c07 C\u2086\u2080 \u7684\u4e00\u884c\u63a5\u5165');
  const revStart = gj.indexOf('const structureLine = giant');
  const revEnd = gj.indexOf('const missed =', revStart);
  const rev = gj.slice(revStart, revEnd);
  must(rev.indexOf('Diamond and graphite are one continuous covalent network') >= 0,
    '\u6eab\u7fd2\u7d50\u69cb\u6bb5\u6c92\u6709\u9650\u5b9a\u53ea\u8b1a\u947d\u77f3\u540c\u77f3\u58a8');
  must(rev.indexOf('Diamond, graphite and C\u2086\u2080 are one continuous') < 0,
    '\u6eab\u7fd2\u7e3d\u7d50\u4ecd\u5c07 C\u2086\u2080 \u6b78\u5165\u5de8\u578b\u5171\u50f9\u7db2\u7d61');

  /* 5. The pair filter must not silently drop a countable network atom. */
  must(/if \(pairsFor\(c\) && c\.bond !== 3\)/.test(gj),
    '電子對步驟錯誤地排除可計數的網絡原子');
});


/* ---- the ionic bond definition must admit NH4Cl ----
   The glossary used to say an ionic bond is "formed by transfer of electrons
   from a metal to a non-metal", while the game itself asks about NH4Cl, whose
   cation is held together by covalent bonds. A student who read the glossary
   would answer the NH4Cl question wrong. Both halves are checked: the metal to
   non-metal case stays (it is the common one) and the exception is named. */
test('\u96e2\u5b50\u9375\u5b9a\u7fa9\u8981\u8aaa\u5f97\u51fa NH\u2084Cl \u9019\u500b\u4f8b\u5916\uff0c\u5514\u53ef\u4ee5\u81ea\u76f8\u77db\u76fe', () => {
  const dj = readFileSync(path.join(ROOT, '_src', 'data.js'), 'utf8');
  const gi = dj.indexOf("id:'ionic'");
  must(gi > 0, 'data.js \u627e\u5514\u5230 ionic \u689d\u76ee');
  const end = dj.indexOf('{ id:', gi + 10);
  const rec = dj.slice(gi, end > 0 ? end : gi + 900);

  /* The common case has to stay - dropping it would be a different error. */
  must(rec.indexOf('from a metal to a non-metal') >= 0,
    '\u96e2\u5b50\u9375\u5b9a\u7fa9\u9023\u300c\u91d1\u5c6c\u5230\u975e\u91d1\u5c6c\u300d\u90fd\u5beb\u6e05\u695a');
  must(rec.indexOf('usually formed by transfer') >= 0,
    '\u5b9a\u7fa9\u8981\u5beb\u660e\u90a3\u662f\u300c\u901a\u5e38\u300d\u800c\u5514\u662f\u7d55\u5c0d\uff0c\u5426\u5247\u8207 NH\u2084Cl \u77db\u76fe');

  /* The exception itself, in both languages. */
  must(rec.indexOf('NH\u2084Cl') >= 0, '\u82f1\u6587\u5b9a\u7fa9\u6c92\u6709\u9ede\u540d NH\u2084Cl \u4f8b\u5916');
  must(rec.indexOf('NH\u2084\u207a') >= 0, '\u5b9a\u7fa9\u6c92\u6709\u9ede\u540d NH\u2084\u207a \u9019\u500b\u591a\u539f\u5b50\u967d\u96e2\u5b50');
  must(rec.indexOf('covalent') >= 0 && rec.indexOf('\u5171\u50f9\u9375') >= 0,
    '\u5b9a\u7fa9\u8981\u8aac\u660e NH\u2084\u207a \u5167\u90e8\u662f\u5171\u50f9\u9375\uff08\u4e2d\u82f1\u90fd\u8981\uff09');
  must(rec.indexOf('electrostatic attraction between oppositely charged ions') >= 0,
    '\u5b9a\u7fa9\u8981\u4fdd\u7559\u300c\u76f8\u53cd\u96fb\u8377\u96e2\u5b50\u4e4b\u9593\u7684\u975c\u96fb\u5438\u5f15\u529b\u300d\u9019\u500b\u6838\u5fc3');

  /* NH4Cl itself must still be taught as ionic, or the exception has nothing to
     explain. */
  const ai = dj.indexOf("id:'nh4cl'");
  must(ai > 0, 'data.js \u627e\u5514\u5230 NH\u2084Cl \u8a18\u9304');
  must(/bond:1/.test(dj.slice(ai, ai + 200)), 'NH\u2084Cl \u61c9\u8a72\u4ecd\u7136\u662f\u96e2\u5b50\u9375');
});

test('畫面不可以出現 (s) 佔位符：單複數要真嘅算出來', () => {
  const files = ['data.js', 'story.js', 'local.js', 'models-preview.js', 'models-variants.js',
    'ambient.js', 'swords-preview.js', 'world.js', 'game.js'];

  /* Pull every quoted string out of a JS source, skipping comments. */
  function literals(src) {
    const BT = String.fromCharCode(96);
    const out = [];
    let i = 0;
    const n = src.length;
    while (i < n) {
      const c = src[i];
      if (c === '/' && src[i + 1] === '/') { while (i < n && src[i] !== '\n') i++; continue; }
      if (c === '/' && src[i + 1] === '*') { i += 2; while (i < n && !(src[i] === '*' && src[i + 1] === '/')) i++; i += 2; continue; }
      if (c === "'" || c === '"' || c === BT) {
        const q = c; i++; let str = '';
        while (i < n) {
          if (src[i] === '\\') { str += src[i + 1]; i += 2; continue; }
          if (src[i] === q) { i++; break; }
          str += src[i]; i++;
        }
        out.push(str); continue;
      }
      i++;
    }
    return out;
  }

  const offenders = [];
  for (const f of files) {
    const src = readFileSync(path.join(ROOT, '_src', f), 'utf8');
    literals(src).forEach((str) => {
      if (str.indexOf('(s)') >= 0) offenders.push(f + ': "' + str.slice(0, 70) + '"');
    });
  }
  must(offenders.length === 0,
    '畫面會直接顯示 (s) 佔位符，要改成真單複數：' + offenders.slice(0, 5).join(' | '));

  /* The matching plural rule must exist and must treat 1 as singular, or every
     call site above would still be guessing. */
  const gj = readFileSync(path.join(ROOT, '_src', 'game.js'), 'utf8');
  must(/function plural\(n, one, many\)/.test(gj), '沒有共用的 plural() 規則');
  must(/Math\.abs\(Number\(n\)\) === 1 \? one/.test(gj), 'plural() 沒有把 1 當單數');
  must(/function pairNoun\(n, kind\)/.test(gj), '沒有 pairNoun()');

  /* The Chinese side says 對 already, so it must not carry the English noun. */
  must(gj.indexOf('對 lone pair(s)') < 0, '中文句子仍夾住 lone pair(s)');
  must(gj.indexOf('對 bond pair(s)') < 0, '中文句子仍夾住 bond pair(s)');
  must(gj.indexOf('對孤對電子') >= 0, '中文沒有改成「對孤對電子」');

  /* And the countable sites must actually go through it, not through a
     hard-coded plural. */
  ['plural(queued,', 'plural(charges,', 'plural(errs.length,', 'plural(reviewCount(),',
    'plural(total,', 'plural(list.length,', 'plural(challengeToNextDraw(),', 'plural(left,',
    'pairNoun(p.lone,', 'pairNoun(gotBond,'].forEach((needle) => {
    must(gj.indexOf(needle) >= 0, '仍有計數位沒有用單複數函數：' + needle);
  });
});

/* The companion draw used to be dead UI: all eight characters were fielded
   from the first second, so recruitPool() was always empty, the pity counter
   never moved and the "earn a draw every two challenges" reward had nothing to
   spend itself on. A marker reading the panel sees a promise the game cannot
   keep, so the roster is pinned here. */
test('抽卡真的可以抽：起始只有一隊，其餘角色在池裡', () => {
  const gj = readFileSync(path.join(ROOT, '_src', 'game.js'), 'utf8');
  const dj = readFileSync(path.join(ROOT, '_src', 'data.js'), 'utf8');
  must(/characters: \['lyra', 'kael', 'mira', 'dorian'\]/.test(gj),
    '起始隊伍應該只有四個角色');
  must(gj.indexOf("const STARTABLE = ['lyra', 'kael', 'mira', 'dorian'];") >= 0,
    '讀檔時亦要只保留這四個角色');
  must(gj.indexOf('c.scoreReq <= 0 && COMBAT.characters.indexOf(c.id) < 0') < 0,
    '不可以把 scoreReq 0 的角色自動補回隊伍，否則池永遠是空');
  must(/function recruitPool\(\) \{\s*return CHARACTERS\.filter/.test(gj),
    'recruitPool() 要把不在隊伍裡的角色挑出來');
  const ids = dj.match(/\{ id:'(lyra|kael|mira|dorian|vex|nyx|orin|ione)'/g) || [];
  must(ids.length === 8, '角色表應該保持八個，但找到 ' + ids.length + ' 個');
  must(/squadSize:\s*4/.test(dj), '一隊四人的設定被改掉了');
});

/* Six panels printed English inside a Chinese session: the guide (188 English
   words), the shop (150), the map (35), the party window (148), the quest card
   and the summon screen. Nothing in the build notices a missing translation, so
   this test pins the ids the renderers write into and the data they read. */
test('切到中文之後，指引、商店、地圖、隊伍、抽卡都有中文', () => {
  const gj = readFileSync(path.join(ROOT, '_src', 'game.js'), 'utf8');
  const tj = readFileSync(path.join(ROOT, '_src', 'template.html'), 'utf8');
  const sj = readFileSync(path.join(ROOT, '_src', 'story.js'), 'utf8');
  const ids = ['helpKicker', 'helpTitle', 'helpP1', 'helpP2', 'helpP3', 'helpP4', 'helpP5', 'helpP6',
    'helpCombatLabel', 'shopKicker', 'shopTitle', 'shopWallet', 'shopNote', 'mapTitle',
    'lgNpc', 'lgChest', 'lgCry', 'lgDone', 'lgLock', 'lgGuild', 'lgShop',
    'gachaKicker', 'gachaTitle', 'gachaBackLabel', 'gachaBackHint'];
  ids.forEach((id) => {
    must(tj.indexOf('id="' + id + '"') >= 0, '樣式裡找不到 #' + id);
  });
  ['renderHelpText', 'renderShopChrome', 'bigMapChrome', 'gachaChrome', 'roleLabel'].forEach((fn) => {
    must(gj.indexOf('function ' + fn + '(') >= 0, '沒有 ' + fn + '()，切語言時這塊不會跟着變');
  });
  /* A panel that is already open has to repaint on the switch, otherwise the
     toggle appears to do nothing until the player closes and reopens. */
  must(/if \(helpOpen\) renderHelpText\(\);/.test(gj), '切語言時沒有重畫指引');
  must(/if \(shopOpen\) \{ renderShopChrome\(\); renderShop\(\); \}/.test(gj), '切語言時沒有重畫商店');
  must(/if \(mapOpen\) bigMapChrome\(\);/.test(gj), '切語言時沒有重畫地圖');
  must(/if \(gachaOpen\) gachaChrome\(\);/.test(gj), '切語言時沒有重畫抽卡');
  /* the compass, the chapter card and the quest card read from data */
  must(gj.indexOf('const BEAR_ZH') >= 0, '指南針還是英文字母');
  must(/chapterLabelZh/.test(sj) && /zhFor/.test(sj), 'story.js 沒有中文對照函數');
  const zhTitles = sj.split('zhTitle:').length - 1;
  must(zhTitles === 10, '十章應該都有中文標題，但只有 ' + zhTitles + ' 章');
  const zhNodes = sj.split('zh: { client:').length - 1;
  must(zhNodes === 9, '九個任務節點應該都有中文，但只有 ' + zhNodes + ' 個');
  /* English must survive the change: these are the strings the English build
     shows, and a translation pass that overwrites them is a regression too. */
  ['How to play', 'Game guide', 'Chem Supply Shop', 'World map', 'Companion draw',
    'THE SALT OF THE EARTH', 'Ion Sage'].forEach((en) => {
    const src = (tj + sj).indexOf(en);
    must(src >= 0, '英文原本的字串被改掉了：' + en);
  });
});


/* The tester switched the game to Chinese and counted words by eye: 188 in the
   guide, 150 in the shop, 35 on the map, 148 in the party window. A translation
   is not finished while a panel still reads half English, so this checks the
   wiring that keeps the two languages in step rather than the copy itself. */
test('中文化唔可以得個標題：每個面板都要有雙語入口', () => {
  const tpl = readFileSync(path.join(ROOT, '_src', 'template.html'), 'utf8');
  const game = readFileSync(path.join(ROOT, '_src', 'game.js'), 'utf8');
  const story = readFileSync(path.join(ROOT, '_src', 'story.js'), 'utf8');
  /* Every translatable slot needs an id, otherwise the toggle has nothing to
     write into and the English text baked into the markup simply survives. */
  ['helpKicker', 'helpTitle', 'helpP1', 'helpP6', 'shopKicker', 'shopTitle', 'shopWallet',
    'mapTitle', 'mapWpBtn', 'mapCloseBtn', 'lgNpc', 'lgWp', 'lgYou', 'lgZA', 'lgZD',
    'charKicker', 'charTitle', 'charCloseBtn', 'gachaKicker', 'gachaTitle', 'gachaPity',
    'misKicker', 'misTitle', 'lwKicker'].forEach((id) => {
      must(tpl.indexOf('id="' + id + '"') >= 0, 'template 缺少 id="' + id + '"');
    });
  /* One function per panel, called both on open and on toggle. */
  ['helpStrings', 'renderHelpText', 'renderShopChrome', 'bigMapChrome', 'gachaChrome',
    'roleLabel', 'weaponName', 'skillName'].forEach((fn) => {
    must(new RegExp('function ' + fn + '\\(').test(game), 'game.js 缺少 ' + fn + '()');
  });
  ['if (helpOpen) renderHelpText();', 'if (shopOpen) { renderShopChrome(); renderShop(); }',
    'if (mapOpen) bigMapChrome();', 'if (gachaOpen) gachaChrome();',
    'if (charModalOpen) renderCharList();'].forEach((line) => {
      must(game.indexOf(line) >= 0, '切換語言時冇重繪：' + line);
    });
  /* Story text and the bearing are the two strings a player reads constantly. */
  must(game.indexOf('const BEAR_ZH') >= 0, '方位表冇中文版');
  must(story.indexOf('function chapterLabelZh') >= 0, 'story.js 冇 chapterLabelZh()');
  must(story.indexOf('function zhFor') >= 0, 'story.js 冇 zhFor()');
  must((story.match(/zhTitle:/g) || []).length === 10, '十章之中唔係每一章都有 zhTitle');
  must((story.match(/zh: \{ client:/g) || []).length === 9, '九個主線節點唔係每個都有中文');
  /* Data-driven names: a weapon or skill without a zh twin prints English. */
  must(/zhName:'鍵刃'/.test(readFileSync(path.join(ROOT, '_src', 'data.js'), 'utf8')), '武器冇中文名');
  /* The English build must be untouched. */
  ['How to play', 'Game guide', 'Chem Supply Shop', 'World map', 'Companion draw',
    'THE SALT OF THE EARTH', 'Ion Sage'].forEach((s2) => {
      must(tpl.indexOf(s2) >= 0 || story.indexOf(s2) >= 0 || game.indexOf(s2) >= 0, '英文原文被刪：' + s2);
    });
});

/* The instrument that made this loop run for an hour: a probe that attacked a
   spawn point that was behind the player, then reported "combat is broken".
   This guard pins the two facts that made the enemy take real damage. */
test('戰鬥獎勵有實證：打中必定扣血、擊殺必定加分', () => {
  const w = readFileSync(path.join(ROOT, '_src', 'world.js'), 'utf8');
  const probe = readFileSync(path.join(ROOT, 'scripts', 'probe-combat-kills.mjs'), 'utf8');
  /* Melee uses the BODY rotation. Using the camera yaw puts the target behind
     the player and every swing misses, which reads as broken combat. */
  must(/Math\.sin\(rot\)/.test(probe) && /player\.rotation\.y/.test(probe), '探針冇用身體朝向擺敵人');
  /* getEnemies() lists corpses; "gone" has to mean "not alive". */
  must(/e\.alive/.test(probe), '探針冇分清屍體同活著嘅敵人');
  must(/attackState/.test(probe), '探針冇輪詢攻擊動畫狀態');
  must(/hpSeries/.test(probe) && /killsDelta/.test(probe), '探針冇記錄血量同擊殺數');
  /* The game side: a kill has to pay score, gold and a kill count. */
  must(/kills\s*\+\+/.test(w) || /kills:\s*[A-Za-z.]+\s*\+\s*1/.test(w) || /COMBAT\.kills/.test(gameSrc()), 'world.js 冇累加 kills');
});

/* Two typos shipped: 金孬石 for 金剛石 and 可溸 for 可溶. Both are characters
   that exist, so no spell-checker flags them — only a reader would. Reading the
   Chinese copy back is the cheapest way to catch the next one, so this pins the
   known-bad strings and the simplified forms that creep in behind them. */
test('中文文案冇打錯字：金剛石、可溶，同簡體字漏網', () => {
  const files = ['data.js', 'game.js', 'story.js', 'template.html'];
  const text = files.map((f) => readFileSync(path.join(ROOT, '_src', f), 'utf8')).join('\n');
  ['金孬', '可溸', '溸'].forEach((bad) => {
    must(text.indexOf(bad) < 0, '中文文案出現錯字「' + bad + '」');
  });
  /* 金剛石 and 鑽石 are both correct, but the same paragraph must not use both
     spellings for diamond: that reads like two different minerals. */
  must(text.indexOf('金剛石') >= 0, '「金剛石」被改走咗');
  /* Simplified characters that already slipped through once. Each is a real
     character in the other set, so only an explicit list catches it. */
  const simplified = { '参': '參', '侠': '俠', '虚': '虛', '万': '萬', '攒': '儲',
    '着': '著', '柜': '櫃', '断': '斷', '颖': '穎', '诊': '診', '为': '為', '这': '這' };
  const copyOnly = files.map((f) => readFileSync(path.join(ROOT, '_src', f), 'utf8')).join('\n');
  Object.keys(simplified).forEach((ch) => {
    must(copyOnly.indexOf(ch) < 0, '中文文案用了簡體「' + ch + '」，正寫是「' + simplified[ch] + '」');
  });
});

test('中文模式唔應該見到英文介面字：非化學內容一律譯做中文', () => {
  const g = readFileSync(path.join(ROOT, '_src', 'game.js'), 'utf8');
  /* The language table is the only place where UI words live. If a label is
     written straight into the markup there is no second version of it, so the
     English shows through in Chinese mode. These are the anchors that must
     exist for every chrome string. */
  const tpl = readFileSync(path.join(ROOT, '_src', 'template.html'), 'utf8');
  ['startKicker', 'startSub', 'startIntro', 'startLoop', 'startLoopNote', 'startMeta',
    'qpTitle', 'qpFoldLabel', 'qpToggleLabel', 'qpMapLabel', 'qpWpLabel', 'qpTabText',
    'tActLabel', 'tJumpLabel', 'tSwapLabel', 'atkLabel', 'skillLabel2', 'ultLabel2',
    'shopLabel', 'charKicker', 'charTitle', 'gachaKicker', 'gachaTitle'].forEach(id => {
    must(tpl.indexOf('id="' + id + '"') >= 0, 'template 缺少 #' + id + '，該段字就冇得按語言換');
  });
  must(/function chromeStrings\(\)/.test(g), '缺少 chromeStrings()，介面字冇語言表');
  must(/function renderChromeText\(\)/.test(g), '缺少 renderChromeText()，載入時唔會填中文');
  must(/renderChromeText\(\);/.test(g), 'renderChromeText() 冇被呼叫');
  /* the toggle has to re-run it, otherwise switching language leaves the old
     words on screen until the panel is closed and reopened */
  must(/syncLanguageUI\(\);\s*\n[^\n]*renderChromeText\(\);/.test(g) || (g.indexOf('renderChromeText()') >= 0 && g.indexOf('function syncLanguageUI') >= 0),
    '切換語言冇重繪介面字');
  must(/function renderTutChrome\(\)/.test(g), '缺少 renderTutChrome()，教學 banner 切語言唔會更新');
  must(/tutShow\(tutStep\)/.test(g), 'banner 切語言之後冇重畫');
  /* dormant DOM text: these elements carry English from the template and are
     only rewritten on an event, so the language switch has to seed them */
  must(/perfectSub/.test(g) && /完美鍵合/.test(g), '完美鍵合 banner 冇中文');
  must(/Story\.chapters/.test(g), '章節卡讀錯匯出名（Story.chapters，不是 CHAPTERS）');
});

test('訪客段落唔可以叫玩家「Press IN」', () => {
  const tpl = readFileSync(path.join(ROOT, '_src', 'template.html'), 'utf8');
  const g = readFileSync(path.join(ROOT, '_src', 'game.js'), 'utf8');
  must(tpl.indexOf('Press <b>IN</b>') < 0, 'template 仍然寫 Press IN');
  must(g.indexOf('Press <b>IN</b>') < 0, 'game.js 仍然寫 Press IN');
  /* 冇帳號之後，開始畫面要講清楚進度只留喺呢個瀏覽器，唔可以再叫玩家去右上角登入 */
  must(/this browser/i.test(tpl), '英文版冇講明進度只存喺呢個瀏覽器');
  must(!/Sign in/i.test(tpl), '開始畫面仍然提 Sign in');
});

test('教學 banner 中英對照齊全，唔可以只改其中一邊', () => {
  const g = readFileSync(path.join(ROOT, '_src', 'game.js'), 'utf8');
  must(g.indexOf('新手教學 · 第 1 / 5 步') >= 0 || /新手教學/.test(g), 'banner 冇中文標題');
  must(g.indexOf('新手教學完成') >= 0, 'banner 完成句冇中文');
  must(g.indexOf('跳過教學 · Esc') >= 0, '跳過教學掣冇中文');
  must(g.indexOf('按住 W 行路') >= 0, '第一步指令冇中文');
  must(g.indexOf('Skip tutorial') >= 0, '英文版被中文蓋走');
  must(/isZh\(\)/.test(g), 'banner 冇按語言揀字');
});
﻿/* ===== 第七節：中文介面守門（每條都綁住一個真的英文殘留，改回去就 FAIL） ===== */
const AUDIT = path.join(ROOT, 'scripts', 'zh-audit.js');
const PANEL_IDS = ['helpModal', 'shopModal', 'bigMapModal', 'charModal', 'gachaModal', 'dailyModal',
  'reviewModal', 'indexModal', 'recordModal', 'misModal', 'guildModal', 'wpModal', 'beaconModal',
  'dotcrossModal', 'dialogModal', 'vocabModal', 'summaryModal', 'lessonWrapModal', 'glossaryDrawer'];

test('中文面板守門覆蓋全部 19 個面板', () => {
  must(existsSync(AUDIT), '找不到 scripts/zh-audit.js，面板探針冇了');
  const a = readFileSync(AUDIT, 'utf8');
  const miss = PANEL_IDS.filter((id) => a.indexOf("'" + id + "'") < 0);
  must(miss.length === 0, '探針冇打開：' + miss.join(', '));
});

test('探針唔可以靠 body.textContent 掃描', () => {
  const a = readFileSync(AUDIT, 'utf8');
  /* 只看執行程式碼：註解裡提過 body.textContent 是解釋為何唔用，唔算違規。 */
  const code = a.replace(/\/\*[\s\S]*?\*\//g, '').replace(/^\s*\/\/.*$/gm, '');
  must(code.indexOf('body.textContent') < 0, '探針用 body.textContent，會被內嵌 <script> 原始碼誤報');
  must(/getClientRects\(\)/.test(a), '探針冇過濾可見性，會掃到隱藏文字');
});

test('產物含已中文化的面板文案', () => {
  const need = ['孤對 = 2', '由兩粒原子共用', '電子對支架', '冒險者公會 · 任務板',
    '再答 ', '減少孤對', '相反電荷在巨型晶格中互相吸引', '已完成'];
  const miss = need.filter((s) => html.indexOf(s) < 0);
  must(miss.length === 0, '產物缺少：' + miss.join(' / '));
});

test('唔可以留英文面板字串（回歸黑名單）', () => {
  const g = readFileSync(path.join(ROOT, '_src', 'game.js'), 'utf8');
  const bad = [
    ["? n.label.en : ''", '公會列表寫死節點英文名'],
    ["lock.locked ? ' · Complete '", '公會未解鎖句寫死英文'],
    ['<small>not shared</small>', '孤對說明寫死英文'],
    ['<small>shared between atoms</small>', '鍵對說明寫死英文'],
    ['aria-label="Decrease lone pairs"', '孤對 aria-label 寫死英文'],
    ['aria-label="Increase bond pairs"', '鍵對 aria-label 寫死英文'],
    ['>e⁻ transfer<', '點叉圖離子標籤寫死英文'],
    ['>one shared pair · one electron from each atom<', '點叉圖共價標籤寫死英文']
  ];
  const hit = bad.filter(([needle]) => g.indexOf(needle) >= 0).map(([, why]) => why);
  must(hit.length === 0, '仍然寫死英文：' + hit.join('、'));
});

/* ================= English-only gate =================
   The build ships in English and nothing else. These tests fail on a real
   regression rather than on wording: a Chinese glyph reaching the screen, a
   language switch coming back, an American spelling in player-facing prose, a
   punctuation slip, a formula printed without subscripts, or the old bilingual
   plumbing being re-introduced. */
test('英文版：DOM 冇任何語言切換入口', () => {
  must(html.indexOf('id="langBtn"') < 0, '產物仍然有 #langBtn');
  must(html.indexOf('data-lang-toggle') < 0, '產物仍然有 [data-lang-toggle]');
  must(html.indexOf('bq_lang') < 0, '產物仍然讀寫 bq_lang 語言偏好');
  const gj = readFileSync(path.join(ROOT, '_src', 'game.js'), 'utf8');
  must(!/getItem\('bq_lang'\)/.test(gj), 'game.js 仍然讀 bq_lang');
  must(!/setItem\('bq_lang'/.test(gj), 'game.js 仍然寫 bq_lang');
  must(/let LANG = 'en';/.test(gj), 'game.js 沒有把 LANG 固定為 en');
  must(/function isZh\(\) \{ return false; \}/.test(gj), 'isZh() 仍然可能回傳 true');
  must(gj.indexOf("$('langBtn')") < 0, 'game.js 仍然查 #langBtn');
  must(!/document\.body\.classList\.toggle\('lang-zh'/.test(gj), '仍然會切到 lang-zh 樣式');
  const css = readFileSync(path.join(ROOT, '_src', 'styles.css'), 'utf8');
  must(!/\.langBtn/.test(css), 'styles.css 仍留 .langBtn 死碼');
  must(!/\.langToggle/.test(css), 'styles.css 仍留 .langToggle 死碼');
  must(!/lang-zh \./.test(css) || !/body\.lang-zh/.test(css), 'styles.css 仍有中文專用樣式');
});

/* grep-level guard on the source: the zh half of a bi() pair may stay in the
   data, but no player-facing literal may be built from it any more. The one
   exception is the isZh() branch inside textOf/bi(), which is dead code by
   construction and is asserted above to be unreachable. */
test('英文版：原始碼冇 CJK 直接寫進 innerHTML 或 textContent', () => {
  const files = ['game.js', 'world.js', 'story.js', 'data.js'];
  const CJK = /[\u4e00-\u9fff]/;
  const hits = [];
  for (const f of files) {
    const src = readFileSync(path.join(ROOT, '_src', f), 'utf8');
    src.split('\n').forEach((line, i) => {
      /* Only assignments to the DOM count; zh: '…' data literals and bi()'s
         second argument are the translation store and are allowed. */
      if (/\.(innerHTML|textContent|title|placeholder)\s*=\s*['"][^'"]*[\u4e00-\u9fff]/.test(line)) {
        hits.push(f + ':' + (i + 1) + ' ' + line.trim().slice(0, 60));
      }
      /* setAttribute('aria-label', '中文…') style calls too. */
      if (/setAttribute\(\s*['"](aria-label|title)['"]\s*,\s*['"][^'"]*[\u4e00-\u9fff]/.test(line)) {
        hits.push(f + ':' + (i + 1) + ' ' + line.trim().slice(0, 60));
      }
    });
  }
  must(hits.length === 0, '有中文直接寫入 DOM：' + hits.slice(0, 5).join(' | '));
});

test('英文版：英式拼寫，唔可以出現美式變體', () => {
  /* Player-facing text only: the built HTML minus <style>, <script> and
     comments, so CSS colour values, three.js identifiers and developer notes
     do not trip the guard. */
  const text = stripMarks(html);
  const US = /\b(behavior|color|colors|colored|coloring|center|centered|analyze|analyzed|organize|organized|recognize|recognized|realize|realized|license|defense|fiber|liter|meter|meters|gray|modeling|traveling|canceled|neighbor|favor|honor|labor|humor|rumor|theater|fulfill|enroll|skillful|wilful|practicing|practiced|generalize|minimize|maximize|utilize|summarize|emphasize|criticize|apologize|authorize|memorize|visualize|prioritize|optimize|normalize|initialize)\b/gi;
  const hits = [...new Set((text.match(US) || []).map((w) => w.toLowerCase()))];
  must(hits.length === 0, '美式拼寫：' + hits.join(', '));
  /* And the source prose, which is where new copy is written. */
  const gj = stripComments(readFileSync(path.join(ROOT, '_src', 'game.js'), 'utf8'));
  const sj = stripComments(readFileSync(path.join(ROOT, '_src', 'story.js'), 'utf8'));
  const prose = gj + '\n' + sj;
  const bad = [];
  for (const m of prose.matchAll(/(['"])((?:(?!\1).){25,})\1/gs)) {
    const body = m[2];
    if (!looksLikeProse(body)) continue;
    const hit = body.match(US);
    if (hit) bad.push(hit[0] + ' in "' + body.slice(0, 46) + '…"');
  }
  must(bad.length === 0, '原始碼散文有美式拼寫：' + bad.slice(0, 4).join(' | '));
});

test('英文版：標點冇破折號寫成 hyphen、冇雙空格、冇標點前空格', () => {
  const text = stripMarks(html);
  must(!/[A-Za-z0-9,)'"] - [A-Za-z0-9('"]/.test(text), '用 " - " 當破折號，應改為 —');
  must(!/\s+[,.;:!?]/.test(text), '標點前有空格');
  const gj = stripComments(readFileSync(path.join(ROOT, '_src', 'game.js'), 'utf8'));
  const prose = [...gj.matchAll(/(['"])((?:(?!\1).){40,})\1/gs)]
    .map((m) => m[2])
    .filter(looksLikeProse);
  const doubleSpace = prose.filter((s) => /[a-z,.] {2,}[A-Za-z]/.test(s));
  must(doubleSpace.length === 0, '散文有雙空格：' + String(doubleSpace[0] || '').slice(0, 50));
  const hyphenDash = prose.filter((s) => /[a-z0-9] - [a-z]/i.test(s));
  must(hyphenDash.length === 0, '散文用 hyphen 當破折號：' + String(hyphenDash[0] || '').slice(0, 50));
});

test('英文版：化學式一定要用下標，唔可以 H2O / CO2 / CH4', () => {
  const BARE = /\b(H2O|H2O2|H2|CO2|CH4|BF3|C60|C2H6|N2O|N2|O2|Cl2|F2|Br2|I2|NH3|SO2|SO3|MgO|CaO|CaCl2|NaCl2)\b(?![\u2080-\u209f])/g;
  const text = stripMarks(html);
  const hits = [...new Set(text.match(BARE) || [])];
  must(hits.length === 0, '畫面有未下標公式：' + hits.join(', '));
  const sj = readFileSync(path.join(ROOT, '_src', 'story.js'), 'utf8');
  /* story.js is entirely player-facing prose, so it gets the same rule. */
  const storyHits = [...new Set(sj.match(BARE) || [])];
  must(storyHits.length === 0, 'story.js 有未下標公式：' + storyHits.join(', '));
});

test('英文版：術語同寫法一致（lone pair / bond pair / dot-and-cross）', () => {
  const text = stripMarks(html);
  must(!/bondpair/i.test(text), '出現 bondpair 連寫');
  must(!/lone ?pairs?(?=\s*(of|electrons?)\b)/i.test(text.replace(/lone-pair electrons/gi, ' ')), 'lone pair 被當名詞亂用');
  must(!/\bdot and cross\b/i.test(text), 'dot and cross 應寫成 dot-and-cross diagram');
  must(!/\bgiant ionic lattice\b/i.test(text) || /giant ionic lattice/.test(text), 'giant ionic lattice 寫法不一致');
  must(!/\bsimple molecular\b/.test(text) || !/simple-molecular/.test(text), 'simple molecular 連字號不一致');
});

/* Runtime: the only way to prove no CJK reaches the screen is to open every
   state in a real browser and read the visible text. */
test('英文版 runtime 探針（開始畫面、HUD、教學、對話、19 個面板全部零中文）', () => {
  const chrome = ['C:/Program Files/Google/Chrome/Application/chrome.exe',
    'C:/Program Files (x86)/Google/Chrome/Application/chrome.exe'].find((p) => existsSync(p));
  const probe = path.join(ROOT, 'scripts', 'probe-en-only.mjs');
  must(existsSync(probe), '找不到 scripts/probe-en-only.mjs');
  must(existsSync(path.join(ROOT, 'scripts', 'en-audit.js')), '找不到 scripts/en-audit.js');
  if (!chrome) return;   // 無 Chrome 的環境（例如 CI）跳過，以免阻塞部署
  const r = spawnSync(process.execPath, [probe, '1440', '900'], { encoding: 'utf8', timeout: 300000 });
  const out = String(r.stdout || '');
  must(r.status === 0, '英文探針 FAIL：' + (out.split('\n').filter((l) => l.indexOf('CJK') >= 0 || l.indexOf('still present') >= 0 || l.indexOf('spelling') >= 0).slice(0, 3).join(' ') || out.slice(-240)));
});


test('石墨導電理由講「同一層內」而唔係「層與層之間」', () => {
  const d = readFileSync(path.join(ROOT, '_src', 'data.js'), 'utf8');
  const at = d.indexOf("id:'graphite'");
  must(at >= 0, '找不到 graphite 條目');
  const block = d.slice(at, at + 900);
  must(block.includes('同一層內'), '石墨冇講清楚電子喺同一層內離域');
  must(!block.includes('層與層之間離域'), '石墨仍然寫「層與層之間離域」，電子實際上喺同一層內離域');
});

test('NH₄Cl 唔可以話電子轉移喺 NH₄⁺ 同 Cl⁻ 之間', () => {
  const d = readFileSync(path.join(ROOT, '_src', 'data.js'), 'utf8');
  const block = d.slice(d.indexOf("id:'nh4cl'"), d.indexOf("id:'nh4cl'") + 900);
  must(!block.includes('電子轉移發生喺'), 'NH₄Cl 仍然話電子轉移發生喺 NH₄⁺ 同 Cl⁻ 之間（實際係靜電吸引）');
  must(block.includes('靜電吸引'), 'NH₄Cl 冇講清楚 NH₄⁺ 同 Cl⁻ 之間係靜電吸引');
  must(block.includes('共價鍵'), 'NH₄Cl 冇講清楚內部 N–H 係共價鍵');
});

test('HCl 陷阱解釋中英都唔可以自相矛盾', () => {
  const d = readFileSync(path.join(ROOT, '_src', 'data.js'), 'utf8');
  const block = d.slice(d.indexOf("id:'hcl'"), d.indexOf("id:'hcl'") + 1400);
  must(block.includes('not evidence'), 'HCl 英文解釋冇講明「溶水導電唔係離子鍵嘅證據」');
  must(block.includes('不能證明'), 'HCl 中文解釋冇講明「溶水導電唔能證明離子鍵」');
  must(block.includes('H₃O⁺'), 'HCl 解釋冇提 H₃O⁺，仍然講唔清水係反應物而唔止係溶劑');
  must(!/\bso it should conduct\b/i.test(block), 'HCl 解釋仍然自相矛盾（話應該導電）');
});

test('中文模式唔可以再顯示 electron from another atom', () => {
  const g = readFileSync(path.join(ROOT, '_src', 'game.js'), 'utf8');
  const re = /bi\('electron from another atom',\s*'[^']*[\u4e00-\u9fff]/g;
  const n = (g.match(re) || []).length;
  const raw = (g.match(/'electron from another atom'/g) || []).length;
  must(raw > 0, 'chemKey 唔見咗 electron from another atom，測試可能失效');
  must(n === raw, 'chemKey 仍然有英文直出，冇走 bi() 中文對照');
});

test('每個化合物公式只有元素符號（唔可以整句英文字）', () => {
  const d = readFileSync(path.join(ROOT, '_src', 'data.js'), 'utf8');
  const forms = [...d.matchAll(/\bf:\s*'([^']*)'/g)].map((m) => m[1]);
  must(forms.length >= 60, '化合物數量唔對：' + forms.length);
  /* Two display names carry a structure word in brackets so diamond, graphite
     and C60 cannot be mistaken for the same allotrope. Those words are listed
     here explicitly; anything else must be element symbols only. */
  const STRUCTURE_WORD = /^\((diamond|graphite)\)$/;
  const bad = forms.filter((f) => {
    const rest = f.replace(/[A-Z][a-z]?/g, '').replace(/[0-9\u2080-\u2089]/g, '').replace(/[\s\u00b7]/g, '');
    return /[A-Za-z]/.test(rest.replace(STRUCTURE_WORD, ''));
  });
  must(bad.length === 0, '公式含英文字詞：' + bad.join(' / '));
});

test('決鬥血條講明係守衛嘅鍵結完整度', () => {
  const g = readFileSync(path.join(ROOT, '_src', 'game.js'), 'utf8');
  const c = readFileSync(path.join(ROOT, '_src', 'styles.css'), 'utf8');
  must(g.includes('duelHpTag'), '決鬥血條冇加「守衛」標籤');
  must(g.includes('鍵結完整度'), '決鬥血條冇解釋數字係對手嘅鍵結完整度');
  must(c.includes('.duelHpTag'), '缺少 .duelHpTag 樣式');
});

test('所有 modal 有 Esc 關閉同 Tab 焦點陷阱', () => {
  const g = readFileSync(path.join(ROOT, '_src', 'game.js'), 'utf8');
  must(/function trapTab\(/.test(g), '缺少 trapTab()，Tab 可以走出 modal');
  must(/function tabbables\(/.test(g), '缺少 tabbables()');
  must(/if \(e\.key === 'Tab' && trapTab\(e\)\)/.test(g), 'trapTab 冇掛入全域 keydown，等於冇生效');
  const esc = g.slice(g.indexOf("if (k === 'escape')"), g.indexOf("if (k === 'escape')") + 2200);
  ['closeHelp', 'closeDaily', 'closeGacha', 'closeShop', 'closeGuild', 'closeBigMap', 'closeBeacon', 'closeWpList']
    .forEach((fn) => must(esc.includes(fn), 'Esc 鏈缺 ' + fn));
});

/* ===== Account entry, dialogue script, dodge and zone-card timing =====
   Four requests that all failed for the same reason: a feature that existed in
   one hidden place, or existed without ever saying what it does. Each test below
   is bound to the exact defect, so putting the old behaviour back fails it. */

test('開始畫面只有一個入口，並講明進度存喺呢個瀏覽器', () => {
  const tpl = readFileSync(path.join(ROOT, '_src', 'template.html'), 'utf8');
  const css = readFileSync(path.join(ROOT, '_src', 'styles.css'), 'utf8');
  const g = readFileSync(path.join(ROOT, '_src', 'game.js'), 'utf8');
  const foot = tpl.slice(tpl.indexOf('class="startFoot"'));
  must(/id="startBtn"/.test(foot), '開始畫面冇開始／繼續掣');
  must(/this browser/i.test(foot), '開始畫面冇講明進度只存喺呢個瀏覽器');
  must(/id="startSaveNote"/.test(foot), '本機存檔說明冇 id，語言切換改唔到佢');
  must(!/id="startSignInBtn"|id="startGuestBtn"|id="acctBtn"/.test(tpl), '仍然有登入／帳號入口');
  must(/\.startSaveNote\{/.test(css), 'startSaveNote 冇樣式');
  // The Continue label is driven by saved progress, so the button has to exist
  // unconditionally and be relabelled, not hidden behind a second door.
  must(/function updateStartScreen/.test(g), '冇 updateStartScreen，繼續入口唔會隨存檔出現');
  must(/if \(cont\) cont\.hidden = false/.test(g), 'startContinue 仍然被隱藏');
});

test('冇帳號系統：冇 SDK、冇登入視窗、冇雲端呼叫', () => {
  const tpl = readFileSync(path.join(ROOT, '_src', 'template.html'), 'utf8');
  const g = readFileSync(path.join(ROOT, '_src', 'game.js'), 'utf8');
  const html = readFileSync(path.join(ROOT, 'index.html'), 'utf8');
  must(!/workbuddy-cloud-sdk/.test(html), '產物仍然載入雲端 SDK');
  must(!/id="clModal"/.test(tpl), 'template 仍然有帳號視窗');
  must(!/CLOUD\./.test(g), 'game.js 仍然呼叫 CLOUD');
  must(!/Google OAuth|Continue with Google|Sign in \/ create account/.test(tpl), '仍然有登入文案');
  must(/LOCAL_SAVE\.init\(/.test(g), '開機冇讀本機存檔');
  must(/LOCAL_SAVE\.save\(\)/.test(g), '進度冇寫入本機存檔');
});

test('本機存檔讀返舊 guest key，唔可以令既有進度消失', () => {
  const l = readFileSync(path.join(ROOT, '_src', 'local.js'), 'utf8');
  must(/const SAVE_KEY = 'bq_guest_v1'/.test(l), '存檔 key 唔係舊 guest key，既有進度會唔見');
  must(/localStorage\.setItem\(SAVE_KEY/.test(l), '冇寫入 localStorage');
  must(/try \{ localStorage\.removeItem\(SAVE_KEY\); \} catch/.test(l), '冇清存檔入口');
  must(/payload\.v = SAVE_VERSION/.test(l), '存檔冇版本號');
});


test('每個劇情節點有角色名、對白、目標同下一步，而且真係畫上畫面', () => {
  const g = readFileSync(path.join(ROOT, '_src', 'game.js'), 'utf8');
  const s = readFileSync(path.join(ROOT, '_src', 'story.js'), 'utf8');
  const tpl = readFileSync(path.join(ROOT, '_src', 'template.html'), 'utf8');
  must(/id="npcScript"/.test(tpl), '對話框冇劇本容器');
  must(/renderNpcScript\(node, c, story\)/.test(g), 'openDialog 冇叫 renderNpcScript');
  ['client', 'role', 'intro', 'objective', 'handoff'].forEach((k) => {
    const n = (s.match(new RegExp('\\b' + k + ':', 'g')) || []).length;
    must(n >= 9, 'story.js 只有 ' + n + ' 個節點有 ' + k + '，九個主線都要有');
  });
  const fn = g.slice(g.indexOf('function renderNpcScript'), g.indexOf('function renderNpcScript') + 2000);
  ['story.client', 'story.role', 'story.intro', 'story.objective', 'story.handoff'].forEach((k) => {
    must(fn.includes(k), '劇本冇顯示 ' + k);
  });
  must(/npcSay/.test(fn) && /npcGoal/.test(fn) && /npcNext/.test(fn), '劇本冇分隔對白／目標／下一步');
  const css = readFileSync(path.join(ROOT, '_src', 'styles.css'), 'utf8');
  must(/\.npcScript\{/.test(css) && /\.npcSay\{/.test(css), '劇本冇樣式，會疊成一坨字');
});

test('可以由頭重玩劇情同新手教程', () => {
  const g = readFileSync(path.join(ROOT, '_src', 'game.js'), 'utf8');
  const tpl = readFileSync(path.join(ROOT, '_src', 'template.html'), 'utf8');
  must(/id="helpStoryBtn"/.test(tpl), '指引冇「由頭重玩劇情」入口');
  must(/id="startNewBtn"/.test(tpl), '開始畫面冇「由頭開始」入口');
  must(/function replayStoryFromStart/.test(g), '冇 replayStoryFromStart');
  must(/hsBtn\.addEventListener\('click'/.test(g), 'helpStoryBtn 冇綁 click');
  must(/\$\('startNewBtn'\)\.addEventListener\('click'/.test(g), 'startNewBtn 冇綁 click');
  const fn = g.slice(g.indexOf('function replayStoryFromStart'), g.indexOf('function replayStoryFromStart') + 1600);
  must(/removeItem\(TUT_KEY\)/.test(fn), '重玩時冇清教學旗標，老玩家會直接跳過教程');
  must(/tutStart\(true\)/.test(fn), '重玩時冇強制開教學');
  must(!/done\.clear\(\)/.test(fn), '重玩劇情唔應該清掉化學進度');
});

test('閃避：Shift 觸發、短暫無敵、真正有冷卻、有畫面提示', () => {
  const w = readFileSync(path.join(ROOT, '_src', 'world.js'), 'utf8');
  const g = readFileSync(path.join(ROOT, '_src', 'game.js'), 'utf8');
  const css = readFileSync(path.join(ROOT, '_src', 'styles.css'), 'utf8');
  must(/const DASH_CD = ([0-9.]+);/.test(w), '冇 DASH_CD 常數');
  const cd = Number(w.match(/const DASH_CD = ([0-9.]+);/)[1]);
  must(cd >= 1 && cd <= 3, '閃避冷卻 ' + cd + 's 唔合理（要 1–3 秒）');
  must(/if \(!combatEnabled \|\| dashT > 0 \|\| dashCd > 0\) return false;/.test(w), 'dashPlayer 冇冷卻守衛，可以連按');
  must(/dashCd = DASH_CD;/.test(w), '閃避成功時冇設冷卻');
  must(/function dashState\(/.test(w), '冇 dashState，測試同 HUD 都讀唔到狀態');
  const st = w.slice(w.indexOf('function dashState'), w.indexOf('function dashState') + 400);
  must(/ready:/.test(st) && /iframes:/.test(st), 'dashState 冇報 ready／iframes');
  must(/dashPlayer, dashState,/.test(w), 'dashState 冇匯出');
  // The key path, not just the function.
  must(/if \(k === 'shift'\)/.test(g), 'Shift 冇綁閃避');
  must(/WORLD\.dashPlayer\(\)/.test(g), 'Shift 冇叫 dashPlayer');
  // Damage is refused while invulnerable, and no single hit may take half the bar.
  const dp = g.slice(g.indexOf('function damagePlayer'), g.indexOf('function damagePlayer') + 1800);
  must(/iframes/.test(dp) && /return 0;/.test(dp), 'damagePlayer 冇檢查無敵');
  must(/const MAX_HIT_FRACTION = ([0-9.]+);/.test(g), '冇單次傷害上限');
  const frac = Number(g.match(/const MAX_HIT_FRACTION = ([0-9.]+);/)[1]);
  must(frac > 0 && frac <= 0.25, '單次傷害上限 ' + frac + ' 仍然太高（要 <= 0.25）');
  must(/Math\.min\(cap,/.test(dp), 'damagePlayer 冇用上限封頂');
  // And the player has to be able to SEE all this.
  must(/id="dodgeMeter"/.test(readFileSync(path.join(ROOT, '_src', 'template.html'), 'utf8')), 'HUD 冇閃避冷卻計');
  must(/#dodgeMeter\{/.test(css) && /#dodgeFill\{/.test(css), '閃避計冇樣式');
  must(/function syncDodgeMeter/.test(g) && /syncDodgeMeter\(\);/.test(g), '閃避計冇每幀更新');
  must(/DODGE READY/.test(g), '閃避計冇「可以用」提示字');
  must(/Shift/.test(g) && /dodge/i.test(g), '指引冇講點閃避');
});

test('區域卡 3 秒就走，唔會令玩家呆等', () => {
  const g = readFileSync(path.join(ROOT, '_src', 'game.js'), 'utf8');
  const fn = g.slice(g.indexOf('function showZoneCard'), g.indexOf('function showZoneCard') + 4200);
  const m = fn.match(/zoneCardTimer = setTimeout\(function \(\) \{[\s\S]{0,200}?\}, (\d+)\);/);
  must(m !== null, '區域卡冇自動收走');
  must(Number(m[1]) <= 3500, '區域卡顯示 ' + m[1] + 'ms 太耐（要 <= 3500ms）');
  /* Re-measured on retire rather than blindly cleared: a chapter card can sit
     under this one, and it may be the reason the HUD is still yielding. */
  must(/zoneFit\(\)/.test(fn) && /function zoneFit\(\)/.test(g), '收走時冇重新量度，HUD 會卡住收埋或者無故縮走');
});

test('67 個化合物逐個作答探針', () => {
  const chrome = ['C:/Program Files/Google/Chrome/Application/chrome.exe',
    'C:/Program Files (x86)/Google/Chrome/Application/chrome.exe'].find((p) => existsSync(p));
  const probe = path.join(ROOT, 'scripts', 'probe-chem-all.mjs');
  must(existsSync(probe), '找不到 scripts/probe-chem-all.mjs');
  if (!chrome) return;   // CI 無 Chrome，跳過
  const r = spawnSync(process.execPath, [probe], { encoding: 'utf8', timeout: 300000 });
  const out = String(r.stdout || '');
  must(r.status === 0, '化合物探針 FAIL：' + (out.split('\n').filter((l) => l.includes('FAIL') || l.includes('failur')).slice(0, 3).join(' ') || out.slice(-260)));
  must(out.includes('"ok":true') || out.includes('"ok": true'), '化合物探針冇報 ok:true');
});

test('離子電子轉移逐個離子分配，唔可以全部倒落第一個陰離子', () => {
  /* The bug the player reported: CaCl2 showed both transferred electrons on
     the first Cl- (drawn as a 2- charge) and none on the second, while the
     total still matched. The old autoPairForSlot counted dots across the whole
     board; the fix budgets them per ion. Pin the per-ion budget so a rewrite
     that goes back to a board-wide tally fails here. */
  const g = readFileSync(path.join(ROOT, '_src', 'game.js'), 'utf8');
  const at = g.indexOf('function autoPairForSlot');
  must(at >= 0, '找不到 autoPairForSlot()');
  const fn = g.slice(at, at + 1600);
  must(/dcDotsForAtom/.test(fn), 'autoPairForSlot 冇用逐離子的電子預算（dcDotsForAtom）');
  must(/dcDotsOnAtom/.test(fn), 'autoPairForSlot 冇扣返該離子已放嘅電子（dcDotsOnAtom）');
  must(!/Object\.keys\(dcq\.marks\)\.forEach/.test(fn), 'autoPairForSlot 仍然用全圖 dot 總數，CaCl₂ 會再畫錯');
  const forAtom = g.indexOf('function dcDotsForAtom');
  must(forAtom >= 0, '找不到 dcDotsForAtom()');
  must(/Math\.max\(0, -\(a\.charge \|\| 0\)\)/.test(g.slice(forAtom, forAtom + 400)),
    'dcDotsForAtom 冇用電荷絕對值做轉移電子數');
});

test('電子對 slot 唔可以畫喺鄰居離子圓上面（重疊圈）', () => {
  /* The screenshot showed two overlapping circles both labelled Cl. On an
     ionic board there are no bonds, so the old angle picker always produced
     0/90/180/270 degrees and 0 degrees points straight at the next ion. Slots
     now score every candidate by clearance from the other ions. */
  const g = readFileSync(path.join(ROOT, '_src', 'game.js'), 'utf8');
  const at = g.indexOf('function dcSlots');
  must(at >= 0, '找不到 dcSlots()');
  /* Slice to the end of the function rather than a fixed 2200 chars: the
     clearance-scoring loop lives near the tail, and the comment block that
     explains the fix pushed it past a frozen window, so the guard reported a
     missing bestScore while the code was correct. */
  const endAt = g.indexOf('\n  }\n', at);
  must(endAt > at, 'dcSlots() 的結尾找不到，守衛要重寫');
  const fn = g.slice(at, endAt);
  must(/clear/.test(fn), 'dcSlots 冇計 slot 對其他離子的淨空');
  must(/atoms\.forEach\(\(o, oi\)/.test(fn), 'dcSlots 冇逐個其他離子檢查距離');
  must(/bestScore/.test(fn), 'dcSlots 冇用淨空評分揀位置');
  must(!/cands\[Math\.min\(cands\.length - 1, Math\.floor\(k \* cands\.length \/ n\)\)\]/.test(fn),
    'dcSlots 仍然用舊嘅等距取樣，離子板會再畫出重疊圈');
});

test('dot-and-cross 圖：離子唔重疊、slot 唔壓鄰居、電子數同化學式一致', () => {
  /* Geometry + chemistry gate over all 15 boards, driven in a real browser.
     Fails on: overlapping ion discs, an electron slot drawn on another ion,
     a covalent atom whose drawn electrons are not an octet (or 2 for H),
     an anion whose outer-electron count does not match its charge, a metal
     ion still carrying lone pairs, a non-zero ionic charge sum, or a formula
     whose element ratio disagrees with the atoms on the board. */
  const chrome = ['C:/Program Files/Google/Chrome/Application/chrome.exe',
    'C:/Program Files (x86)/Google/Chrome/Application/chrome.exe'].find((p) => existsSync(p));
  const probe = path.join(ROOT, 'scripts', 'probe-dc-geometry.mjs');
  must(existsSync(probe), '找不到 scripts/probe-dc-geometry.mjs');
  if (!chrome) return;   // CI 無 Chrome，跳過
  const r = spawnSync(process.execPath, [path.join(ROOT, 'scripts', 'qa-drive.mjs'), probe, '1440', '900'],
    { encoding: 'utf8', timeout: 300000 });
  const out = String(r.stdout || '') + String(r.stderr || '');
  must(r.status === 0, 'dot-and-cross 幾何探針 FAIL：' +
    (out.split('\n').filter((l) => l.includes('overlaps') || l.includes('expected') || l.includes('sum to') ||
      l.includes('formula says') || l.includes('lone pairs')).slice(0, 3).join(' ') || out.slice(-260)));
  must(/"ok": ?true/.test(out), '幾何探針冇報 ok:true');
});

test('dot-and-cross 圖：15 個板塊都畫得夠大、唔使捲', () => {
  /* A slot drawn 13 px across cannot be counted, and a ledger pushed under the
     fold cannot be read. Both were true on a 1440x900 laptop. The covalent
     stage is allowed more height than the ionic one because it carries no step
     strip and no bracket bar; the note inside the ionic stage scrolls so the
     ledger stays on screen. */
  const css = readFileSync(path.join(ROOT, '_src', 'styles.css'), 'utf8');
  const g = readFileSync(path.join(ROOT, '_src', 'game.js'), 'utf8');
  /* Both stages were raised on request (the slots drew 13-18 px and the brief
     was that the pattern must be MUCH bigger). The guard now asserts the
     outcome - a covalent board gets at least a third of the viewport, an ionic
     board at least a quarter - instead of pinning the exact vh value, so a
     further increase stays legal while a regression to the old 10-22vh fails. */
  const capOf = (sel) => {
    const m = css.match(new RegExp(sel.replace(/[.*+?^${}()|[\]\\]/g, '\\$&') + '\\s*\\{\\s*max-height:([0-9.]+)vh'));
    return m ? parseFloat(m[1]) : NaN;
  };
  const covalentCap = Math.max(capOf('.dcStage:not(.ionBoard) svg'), capOf('.dcStage svg'));
  const ionicCap = Math.max(capOf('.dcStage.ionBoard svg'), capOf('#dcIonicWrap+.dcStage svg'));
  must(covalentCap >= 34, '共價板高度上限只有 ' + covalentCap + 'vh，NH₃ 的電子對會細到數唔到');
  must(ionicCap >= 28, '離子板高度上限只有 ' + ionicCap + 'vh，電子對會細到數唔到');
  must(!/\.dcStage\.ionBoard svg\{max-height:10vh\}/.test(css), '仍然有 10vh 的離子板上限');
  must(/\.dcNote\{[^}]*max-height:2\.7em[^}]*overflow-y:auto/.test(css),
    '離子板提示文字會頂起圖表，令電子總表跌出畫面');
  /* The strip used to be capped at 88 px so the totals stayed above the fold,
     but an 88 px cap slices the top card mid-sentence and leaves the next
     card's border on the half-drawn letters (see the rule and its note in
     styles.css). The layout now solves the same problem by collapsing the
     prose of the two steps that are not in progress, so this asserts the
     OUTCOME - the strip is bounded at the short-screen breakpoint - instead
     of pinning the old pixel value. Pinning 88 px failed while the layout was
     correct and the text was larger than ever. */
  const caps = Array.from(css.matchAll(/#dcIonicWrap\{max-height:([0-9.]+)px/g))
    .map((m) => parseFloat(m[1]));
  const collapsedIdle = /#dcIonicWrap \.dcIonStep\.done p,\s*\n\s*#dcIonicWrap \.dcIonStep\.todo p\{display:none\}/.test(css);
  must(collapsedIdle || caps.some((px) => px <= 130),
    '離子步驟條既冇收窄亦冇收起閒置步驟，總表會被推落摺線');
  must(/classList\.toggle\('ionBoard', q\.type === 'ionic'\)/.test(g), 'dcStage 冇標記 ionBoard，高度規則唔會生效');
});

test('任務面板：每種任務有自己嘅圖案同顏色，唔係一堆文字', () => {
  /* The complaint was density: the card and the list were one column of text at
     one size, so re-reading it after a minute away meant reading all of it.
     The fix is decoration over information that was already there - a portrait
     for a named client, a glyph per quest type, a chip that names the type, and
     a colour per type taken from the map pins. Source-level here; the runtime
     behaviour is covered by probe-quest-panel / probe-quest-types. */
  const g = readFileSync(path.join(ROOT, '_src', 'game.js'), 'utf8');
  const css = readFileSync(path.join(ROOT, '_src', 'styles.css'), 'utf8');
  const html = readFileSync(path.join(ROOT, '_src', 'template.html'), 'utf8');

  must(/function questGlyph\(type\)/.test(g), '冇 questGlyph()：任務類型冇圖案');
  must(/function questPortrait\(n\)/.test(g), '冇 questPortrait()：NPC 冇頭像');
  must(/function questTypeLabel\(n\)/.test(g), '冇 questTypeLabel()：類型冇文字標籤，圖案要人死記');
  must(/WORLD\.nodeLook\(n\.id\)/.test(g),
    '頭像唔係用 WORLD.nodeLook()：卡上嘅樣同世界入面嘅人物會走樣');
  must(/function qpSetArt\(n\)/.test(g), '冇 qpSetArt()：卡片唔會隨任務換圖');
  must(/qpSetArt\(t\)/.test(g) && /qpSetArt\(null\)/.test(g), 'qpSetArt() 冇喺兩個分支都被叫');
  /* Decorative, and it must not carry meaning alone. */
  must(/aria-hidden="true" focusable="false"/.test(g), '圖案/頭像冇 aria-hidden，讀屏會讀出裝飾');
  must(/function qpSetArt[\s\S]{0,2400}chip\.textContent = questTypeLabel\(n\)/.test(g),
    '類型標籤冇寫入 chip，圖案就變成唯一線索');
  /* The card keeps everything it said before. */
  for (const id of ['qpName', 'qpDesc', 'qpDist', 'qpEta', 'qpGoBtn']) {
    must(g.includes(`$('${id}')`) || html.includes(`id="${id}"`), `卡片失去 #${id}`);
  }
  must(/id="qpArt"/.test(html) && /id="qpChip"/.test(html) && /id="qpRole"/.test(html),
    'template 冇 qpArt/qpChip/qpRole');
  /* One colour per type, matching the map pins. */
  const pairs = [['chest', 'ffc85f'], ['crystal', 'a99ff0'], ['guild', '6fb8e8'], ['shop', 'ff9d5c'], ['npc', '4fd6a4']];
  for (const [t, hex] of pairs) {
    must(new RegExp('\\.qpItem\\.t-' + t + ' \\.qiIcon\\{color:#' + hex + '\\}').test(css),
      `任務類型 ${t} 冇用返地圖釘嘅顏色 #${hex}`);
  }
  must(/\.qpArt\.t-chest \~ \.qpLeadText \.qpChip\{background:rgba\(255,200,95/.test(css),
    'chest 卡嘅類型 chip 冇轉色，同 NPC 卡分唔開');
  /* The chapter label is a label, not a paragraph. */
  must(/\.qpTagRow \.qpTag\{[^}]*white-space:nowrap/.test(css) || !/\.qpTagRow/.test(css),
    '章節標籤可以無限換行，會變成標題上面嘅一段字');
  /* Rows answer the keyboard the way their role promises. */
  must(/role="button" tabindex="0" aria-label=/.test(g), '任務列冇 role/tabindex/aria-label');
  must(/'Enter' \|\| ev\.key === ' '/.test(g) || /ev\.key === 'Enter'/.test(g),
    '任務列標成 button 但唔答 Enter/空白鍵');
  must(/\.qpItem:focus-visible\{outline:/.test(css), '任務列冇鍵盤焦點樣式');
});

test('任務面板：runtime 五種任務都換對圖，而且冇文字被切走', () => {
  /* The source test cannot tell whether the card actually swaps its portrait for
     a chest glyph, or whether the chapter label ended up clipped at 280 px. This
     one drives the real panel in a real browser and clicks one row of each type. */
  const chrome = ['C:/Program Files/Google/Chrome/Application/chrome.exe',
    'C:/Program Files (x86)/Google/Chrome/Application/chrome.exe'].find((p) => existsSync(p));
  if (!chrome) return;   // CI 無 Chrome，跳過
  const r = spawnSync(process.execPath, [
    path.join(ROOT, 'scripts', 'qa-drive.mjs'),
    path.join(ROOT, 'scripts', 'probe-quest-types.mjs'), '1440', '900',
  ], { encoding: 'utf8', timeout: 180000 });
  const out = (r.stdout || '') + (r.stderr || '');
  must(r.status === 0, '任務面板類型探針 FAIL：' +
    (out.split('\n').filter((l) => /clips|shows|lost|wraps|only /.test(l)).slice(0, 3).join(' ') || out.slice(-300)));
  must(/"ok": ?true/.test(out), '類型探針冇報 ok:true');
});

test('任務面板：卡片保持同樣嘅資訊同高度，唔會擠走「Take me there」', () => {
  const chrome = ['C:/Program Files/Google/Chrome/Application/chrome.exe',
    'C:/Program Files (x86)/Google/Chrome/Application/chrome.exe'].find((p) => existsSync(p));
  if (!chrome) return;   // CI 無 Chrome，跳過
  const r = spawnSync(process.execPath, [
    path.join(ROOT, 'scripts', 'qa-drive.mjs'),
    path.join(ROOT, 'scripts', 'probe-quest-panel.mjs'), '1440', '900',
  ], { encoding: 'utf8', timeout: 180000 });
  const out = (r.stdout || '') + (r.stderr || '');
  must(r.status === 0, '任務面板探針 FAIL：' +
    (out.split('\n').filter((l) => /past the panel|too small|is empty|lost|taller|clipped/.test(l)).slice(0, 3).join(' ')
      || out.slice(-300)));
  must(/"ok": ?true/.test(out), '面板探針冇報 ok:true');
});

/* The counting step opens with its first box focused and the game teaches E as
   the interact key, so a number field swallowed the letter: Chrome accepts "e"
   as an exponent marker, the box then read back "" with badInput true, and the
   stray letter could not even be backspaced away. The boxes are text inputs
   now. This drives the real step and presses the real keys. */
test('電子對計數框：打字唔會再有「e」走進去，加減同答案照舊', () => {
  const chrome = ['C:/Program Files/Google/Chrome/Application/chrome.exe',
    'C:/Program Files (x86)/Google/Chrome/Application/chrome.exe'].find((p) => existsSync(p));
  if (!chrome) return;   // CI 無 Chrome，跳過
  const r = spawnSync(process.execPath, [
    path.join(ROOT, 'scripts', 'qa-drive.mjs'),
    path.join(ROOT, 'scripts', 'probe-pairs-typing.mjs'), '1440', '900',
  ], { encoding: 'utf8', timeout: 180000 });
  const out = (r.stdout || '') + (r.stderr || '');
  must(r.status === 0, '計數框探針 FAIL：' +
    (out.split('\n').filter((l) => /can still land|went blank|badInput|marked wrong|stepper|missing/.test(l)).slice(0, 3).join(' ')
      || out.slice(-300)));
  must(/"ok": ?true/.test(out), '計數框探針冇報 ok:true');
});

/* A four-option multiple choice must fit on one screen. The trap distractor
   used to emit a fourth grid child, which pushed the option text into the 20 px
   arrow column and made one answer wrap a word per line; fixing that still left
   two of the four answers below the fold at 1440x900 because the dialog head
   took 273 px of an 846 px card. Both are now covered by probes that measure
   the real boxes. */
test('對話框：四個選項全部一屏睇得到，陷阱選項唔會擠成一條窄柱', () => {
  const chrome = ['C:/Program Files/Google/Chrome/Application/chrome.exe',
    'C:/Program Files (x86)/Google/Chrome/Application/chrome.exe'].find((p) => existsSync(p));
  if (!chrome) return;   // CI 無 Chrome，跳過
  /* 1366x768 is the tightest desktop case that ships in a classroom, 1440x900
     the common one. A fix that only holds on the larger screen is not a fix. */
  for (const [w, h] of [['1366', '768'], ['1440', '900']]) {
    const r = spawnSync(process.execPath, [
      path.join(ROOT, 'scripts', 'qa-drive.mjs'),
      path.join(ROOT, 'scripts', 'probe-dialog-steps.mjs'), w, h,
    ], { encoding: 'utf8', timeout: 180000 });
    const out = (r.stdout || '') + (r.stderr || '');
    must(r.status === 0 && /"ok": ?true/.test(out), '對話框 ' + w + 'x' + h + ' FAIL：' +
      (out.split('\n').filter((l) => /below the fold|cut off|hidden/.test(l)).slice(0, 3).join(' ')
        || out.slice(-300)));
  }
});

test('對話框：每種題型都唔會要捲動才睇得到答案', () => {
  const chrome = ['C:/Program Files/Google/Chrome/Application/chrome.exe',
    'C:/Program Files (x86)/Google/Chrome/Application/chrome.exe'].find((p) => existsSync(p));
  if (!chrome) return;   // CI 無 Chrome，跳過
  const r = spawnSync(process.execPath, [
    path.join(ROOT, 'scripts', 'qa-drive.mjs'),
    path.join(ROOT, 'scripts', 'probe-all-steps.mjs'), '1366', '768',
  ], { encoding: 'utf8', timeout: 180000 });
  const out = (r.stdout || '') + (r.stderr || '');
  must(r.status === 0 && /"ok": ?true/.test(out), '題型探針 FAIL：' +
    (out.split('\n').filter((l) => /below the fold|cut off/.test(l)).slice(0, 3).join(' ')
      || out.slice(-300)));
});

/* The trap badge is the first child of .opt now, and the stylesheet makes it
   span the grid. If it ever moves back between the letter and the text, the
   option text lands in the arrow column again. */
test('對話框：陷阱標籤係選項嘅第一個子元素，唔會推歪三欄格', () => {
  const src = readFileSync(path.join(ROOT, '_src', 'game.js'), 'utf8');
  const m = src.match(/shuffled\.map\(\(o, i\) =>[\s\S]{0,700}?\.join\(''\)/);
  must(m, '搵唔到選項的 map');
  const body = m[0];
  const badge = body.indexOf('optBadge');
  const letter = body.indexOf('optLetter');
  must(badge > -1 && letter > -1, '選項缺 optBadge 或 optLetter');
  must(badge < letter, 'optBadge 必須排在 optLetter 之前，否則多出的第四個子元素會令文字跌入箭頭欄');
  const css = readFileSync(path.join(ROOT, '_src', 'styles.css'), 'utf8');
  must(/\.chemQuestion \.optBadge\{grid-column:1 ?\/ ?-1/.test(css), '.optBadge 缺少 grid-column:1/-1，會佔用字母欄');
  must(/_dc\.classList\.add\('quizMode'\)/.test(src), 'renderDialogStep 冇加 quizMode class');
  must(/\.modalCard\.quizMode \.npcGoal|\.quizMode \.npcScript \.npcGoal/.test(css), 'quizMode 冇收起 GOAL 行，高度預算會爆');
});

/* The ending is the screen a student photographs for revision, so it has to
   sit on one screen. It used to be 873 px of body inside a 607 px window at
   1366x768: the last two reasoning cards were cut mid-sentence under the
   footer, and the header still said "answer the questions below" over a card
   that had no questions left. Nothing may be dropped from the chain - only the
   three duplicate banners, the stale instructions and the padding went. */
test('完成卡：一屏睇完，冇字被切走，亦冇失效指令', () => {
  const chrome = ['C:/Program Files/Google/Chrome/Application/chrome.exe',
    'C:/Program Files (x86)/Google/Chrome/Application/chrome.exe'].find((p) => existsSync(p));
  if (!chrome) return;   // CI 無 Chrome，跳過
  const gj = readFileSync(path.join(ROOT, '_src', 'game.js'), 'utf8');
  const css = readFileSync(path.join(ROOT, '_src', 'styles.css'), 'utf8');
  /* The instruction lines are hidden by CSS, not deleted: the same elements
     still carry the live objective during the quiz. */
  must(/\.recapMode \.npcScript \.npcSay\{display:none\}/.test(css),
    '完成卡仍然顯示「推導出呢啲原子點結合」呢句已經做完嘅指令');
  must(/\.recapMode \.npcScript \.npcGoal,[\s\S]{0,80}?\.npcNext\{display:none\}/.test(css),
    '完成卡仍然顯示 GOAL/NEXT 兩行提示');
  /* A short laptop still needs the label and the duel's aside gone, or the
     fourth card lands under the footer again. */
  must(/@media \(min-width:801px\) and \(max-height:820px\)\{[\s\S]{0,700}?recapMode \.recapHead\{display:none\}/.test(css),
    '短螢幕冇收起「WHAT YOU LEARNED」標籤，第四張卡會跌到摺線下');
  must(!/@media \(max-width:620px\)[\s\S]{0,4000}?recapMode \.recapHead\{display:none\}/.test(css),
    '收斂規則漏入手機版 media query');
  /* The card must keep everything it carried: the four step cards, the poster
     hand-off, the detail drawer, the payouts and the counter. */
  must(/recapHandoffFoot/.test(gj), '獎勵同主線進度冇收入海報提示，版面又會多三行');
  must(/class="recapProgress"/.test(gj), '完成卡冇主線進度');
  must(/class="rewardChip perfect"/.test(gj) || /rewardChip perfect/.test(gj), '完成卡冇完成獎勵');

  for (const [w, h] of [['1366', '768'], ['1440', '900'], ['1920', '1080']]) {
    const r = spawnSync(process.execPath, [
      path.join(ROOT, 'scripts', 'qa-drive.mjs'),
      path.join(ROOT, 'scripts', 'probe-recap-fit.mjs'), w, h,
    ], { encoding: 'utf8', timeout: 180000 });
    const out = (r.stdout || '') + (r.stderr || '');
    must(r.status === 0 && /"ok": ?true/.test(out), '完成卡 ' + w + 'x' + h + ' FAIL：' +
      (out.split('\n').filter((l) => /完成卡|推理卡/.test(l)).slice(0, 3).join(' ')
        || out.slice(-300)));
  }
});

/* Source-text guards must judge CODE, not prose.

   `must(!/innerWidth < 900/.test(gj))` failed on a file that was correct: the
   replacement code explains the bug it fixes in a comment that QUOTES the old
   breakpoint. So the guard now strips comments first. That is only a real guard
   if it still trips on actual code, so both directions are asserted here on
   synthetic input, and the live file is asserted to be clean. */
test('源碼守衛讀程式碼，唔會把註解當成違規', () => {
  const gj = readFileSync(path.join(ROOT, '_src', 'game.js'), 'utf8');
  const codeOnly = (s) => s.replace(/\/\*[\s\S]*?\*\//g, ' ')
    .replace(/(^|[^:])\/\/[^\n]*/g, '$1');
  const banned = (s) => /innerWidth\s*<\s*900/.test(codeOnly(s));
  /* Direction 1: documentation of the fix must not convict. */
  must(!banned('/* the old guess: innerWidth < 900 */\nconst a = 1;'), '區塊註解被當成違規程式碼');
  must(!banned('// was: innerWidth < 900\nconst a = 1;'), '行註解被當成違規程式碼');
  /* Direction 2: a real re-introduction must still convict, including one that
     sits right after a comment, so the stripper cannot pass by swallowing the
     statement it was meant to inspect. */
  must(banned('const c = window.innerWidth < 900;'), '真正的斷點程式碼漏網');
  must(banned('/* note */\nif (innerWidth<900) {}'), '註解後的斷點程式碼漏網');
  /* Strings are not comments: a URL must not open a phantom comment. */
  must(!banned('const u = "http://x"; /* innerWidth < 900 */'), '字串內的 // 被誤當註解起點');
  /* And the live source: clean, even though the raw text still mentions it. */
  must(banned !== undefined && !banned(gj), 'game.js 又出現 viewport 斷點猜法');
  must(/innerWidth\s*<\s*900/.test(gj), '診斷註解唔見了：守衛應該靠拆註解避開，而唔係靠刪走註解');
});

/* P2：字階係一套 token，唔係一堆散落嘅 px。
   之前每個面板自己寫死一個 px，結果標題同正文只差 0.15px，67 條詞彙掃 read
   落去搵唔到字頭。修法係 :root 開六級 token，重點面板改用 var(--fs-*)。
   呢個守衛鎖住兩件事，令改字階唔會靜靜雞退回原狀：
     1  六個 token 齊全、而且真係一級大一級（唔可以相鄰兩級差 < 1px）；
     2  三個資訊密集面板用 token，唔係寫死 px。
   註解要先拆走：上面 P1 個守衛就係被自己嘅診斷註解誤判，同一個坑唔踩兩次。 */
const TYPE_SCALE_ORDER = ['xs', 'sm', 'md', 'body', 'lg', 'xl'];

/* Takes the CSS text and throws on a broken scale, so the same body can judge
   the real sheet and the deliberately-broken copies below. */
function judgeTypeScale(cssText) {
  const css = cssText.replace(/\/\*[\s\S]*?\*\//g, ' ');

  const scale = [...css.matchAll(/--fs-([a-z]+):\s*([0-9.]+)px/g)]
    .map((m) => ({ name: m[1], px: Number(m[2]) }));
  must(scale.length >= TYPE_SCALE_ORDER.length,
    `字階 token 唔夠六級（搵到 ${scale.length} 級）`);

  /* 相鄰兩級要有肉眼分得出嘅差距；0.15px 就係原本出事嘅數字。 */
  for (let i = 1; i < TYPE_SCALE_ORDER.length; i++) {
    const a = scale.find((s) => s.name === TYPE_SCALE_ORDER[i - 1]);
    const b = scale.find((s) => s.name === TYPE_SCALE_ORDER[i]);
    must(a && b, `字階 token 缺級：--fs-${TYPE_SCALE_ORDER[i - 1]} 或 --fs-${TYPE_SCALE_ORDER[i]}`);
    must(b.px - a.px >= 1,
      `--fs-${TYPE_SCALE_ORDER[i]} 同 --fs-${TYPE_SCALE_ORDER[i - 1]} 只差 ${(b.px - a.px).toFixed(2)}px，分唔出層級`);
  }

  /* 重點面板必須行 token。用「搵規則」而唔係「搵字串」，否則註解會再一次過關。 */
  for (const [sel, why] of [['.labIntro', '引導正文'], ['.gachaHead', '抽卡標題'], ['.glossaryList', '詞彙列表']]) {
    const esc = sel.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    const rule = new RegExp('(?:^|[\\n}])' + esc + '\\{([^}]*)\\}').exec(css);
    must(rule, `搵唔到 ${sel} 嘅規則`);
    const size = /font-size:\s*([^;]+)/.exec(rule[1]);
    must(size, `${sel}（${why}）冇 font-size`);
    must(/var\(--fs-/.test(size[1]), `${sel}（${why}）退回去寫死 ${size[1].trim()}，冇用 token`);
  }
}

/* A class the JS emits with no rule behind it renders as body text, and nothing
   in the build notices: the markup is valid, the geometry probes pass, and the
   words are legible - they are just the wrong size and colour. That is how
   .chemTag and .chemNote shipped: 23px/400 in #eef4f2 instead of 19px/800 with
   tracking. This gate reads the art builder's own string literals, so a class
   added there without a rule fails here rather than in a screenshot review.

   Only classes on HTML elements are judged. The SVG ones (moleculeSvg and the
   per-shape variants) are query hooks and layout handles: `.chemArt svg` sizes
   every drawing, and `:not(.ionicPairsSvg)` is what gives the ionic board its
   own height, so demanding a bare `.moleculeSvg{}` rule would be inventing one
   for the sake of the test. */
test('圖裡由 JS 產生嘅文字類名都要有樣式，唔可以讓它變回內文', () => {
  const strip = (s) => s.replace(/\/\*[\s\S]*?\*\//g, ' ');
  const css = strip(readFileSync(path.join(ROOT, '_src', 'styles.css'), 'utf8'));
  const tpl = readFileSync(path.join(ROOT, '_src', 'template.html'), 'utf8');
  const gj = readFileSync(path.join(ROOT, '_src', 'game.js'), 'utf8');

  const esc = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const styledIn = (sheet, cls) => new RegExp('[.#]' + esc(cls) + '(?![\\w-])').test(sheet);

  const at = gj.indexOf('class="chemTag"');
  must(at > 0, 'game.js 再唔見 .chemTag，守衛要重寫');
  /* The window has to reach from the first tagged legend to .chemNote, and the
     art builder grew (the ionic caption is a longer sentence now), so it is
     sized from the actual distance instead of a frozen 9000/3000 - a fixed
     window silently stops covering .chemNote and the guard then "fails" on
     sampling rather than on a missing style. */
  const noteAt = gj.indexOf('class="chemNote"', at);
  must(noteAt > at, 'game.js 再唔見 .chemNote，守衛要重寫');
  const art = gj.slice(Math.max(0, at - 9000), noteAt + 3000);

  /* Anything emitted on an <svg> is a drawing hook, not text. */
  const svgHooks = new Set();
  for (const m of art.matchAll(/<svg class="([^"]+)"/g)) {
    for (const c of m[1].split(/\s+/).filter(Boolean)) svgHooks.add(c);
  }

  const emitted = new Set();
  for (const m of art.matchAll(/class="([a-zA-Z][^"{}<>$+]*?)"/g)) {
    for (const c of m[1].split(/\s+/).filter(Boolean)) {
      if (/^[a-zA-Z][\w-]*$/.test(c) && !svgHooks.has(c)) emitted.add(c);
    }
  }
  must(emitted.size >= 2, '只取到 ' + emitted.size + ' 個文字類名，守衛取樣失敗');

  const missing = [...emitted].filter((c) => !styledIn(css, c) && !styledIn(tpl, c));
  must(missing.length === 0,
    '這些類名沒有樣式，會變回內文：' + missing.join(', '));

  /* The guard has to convict. Delete each rule from a copy and require the
     same detection to report it, otherwise this test passes by never firing. */
  const convicts = (label, broken) => {
    const gone = [...emitted].filter((c) => !styledIn(strip(broken), c));
    must(gone.length > 0, '守衛漏唔：' + label);
  };
  convicts('.chemTag 樣式被刪', css.replace(/\n\.chemTag\{[^}]*\}/, '\n'));
  convicts('.chemNote 樣式被刪', css.replace(/\n\.chemNote\{[^}]*\}/, '\n'));
});

test('字階用 token 分級，密集面板唔可以退回寫死 px', () => {
  const css = readFileSync(path.join(ROOT, '_src', 'styles.css'), 'utf8');
  judgeTypeScale(css);

  /* 真嘅守衛要證明識捉：對副本做四種破壞，每次都必須拋錯；原稿必須過。
     只驗「原稿過」等於乜都冇驗——守衛可能永遠唔會響。 */
  const convicts = (label, broken) => {
    let threw = false;
    try { judgeTypeScale(broken); } catch { threw = true; }
    must(threw, `守衛漏咗：${label}`);
  };

  convicts('.labIntro 寫死 23px',
    css.replace(/(\.labIntro\{[^}]*?)font-size:var\(--fs-md\)/, '$1font-size:23px'));
  convicts('--fs-sm 塌到同 --fs-xs 一樣',
    css.replace(/--fs-sm:\s*[0-9.]+px/, '--fs-sm:17px'));
  convicts('--fs-lg 整級唔見',
    css.replace(/--fs-lg:\s*[0-9.]+px;?/, ''));
  convicts('.glossaryList 寫死 20px',
    css.replace(/(\.glossaryList\{[^}]*?)font-size:var\(--fs-md\)/, '$1font-size:20px'));
});

/* ===========================================================================
   Six desktop reports.

   Each test below is written against the RUNNING code, not against a sentence
   copied back out of it: the helper functions are sliced out of game.js and
   evaluated with stubs, so the assertion fails when the behaviour changes, not
   when the wording is reflowed. The two slicing helpers are shared.

   The delimiter scan is quote-aware, because these bodies are full of strings
   containing brackets ("(lone pairs, 4 bond pairs)" is the very defect being
   tested for) and a naive depth count would close early on one of them.
   =========================================================================== */
function grabDelim(s, open) {
  const openCh = s[open];
  const closeCh = { '(': ')', '{': '}', '[': ']' }[openCh];
  must(closeCh, '未知嘅括號：' + openCh);
  let depth = 0, quote = null;
  for (let i = open; i < s.length; i++) {
    const ch = s[i];
    if (quote) {
      if (ch === '\\') { i++; continue; }
      if (ch === quote) quote = null;
      continue;
    }
    if (ch === '"' || ch === "'" || ch === '`') { quote = ch; continue; }
    if (ch === openCh) depth++;
    else if (ch === closeCh) { depth--; if (!depth) return i; }
  }
  throw new Error('括號唔配對：' + openCh);
}
function grabFn(src, name) {
  const at = src.indexOf('function ' + name + '(');
  must(at >= 0, '搵唔到 function ' + name + '()');
  const brace = src.indexOf('{', src.indexOf('(', at));
  must(brace > 0, 'function ' + name + '() 冇函式體');
  return src.slice(at, grabDelim(src, brace) + 1);
}

test('教學第 3 步嘅指示俾得出方位同距離，唔係一句「跟住光柱」', () => {
  const gj = readFileSync(path.join(ROOT, '_src', 'game.js'), 'utf8');

  /* Step 3 is the walking lesson, and it used to share dlgGoalSub() with step 4:
     "Follow the green light beam!" tells a player who is facing away from the
     beam nothing, and the world already had a compass (bearingText) and the
     tracker's own distance. The wiring is the fix, so it is asserted first -
     the helpers being right is worthless if the banner still calls the old one. */
  const from = gj.indexOf("'TRAINING · STEP 3 OF 5'");
  const to = gj.indexOf("'TRAINING · STEP 4 OF 5'");
  must(from > 0 && to > from, '搵唔到教學第 3 步嘅 banner 設定');
  const s3 = gj.slice(from, to);
  must(/sub:\s*tutWalkSub\(\)/.test(s3), '第 3 步嘅 sub 冇用 tutWalkSub()，方向提示會變返一句死嘅「跟住光柱」');
  must(/short:\s*tutWalkShort\(\)/.test(s3), '第 3 步嘅短版 banner 冇用 tutWalkShort()');
  must(!/dlgGoalSub\(\)/.test(s3), '第 3 步仲用緊張 dlgGoalSub()，佢唔會講方位亦唔會講距離');

  const code = [
    grabFn(gj, 'bi'),
    grabFn(gj, 'tutWalkSub'),
    grabFn(gj, 'tutWalkShort'),
    /const BEAR = [^;]+;/.exec(gj)[0],
    /const BEAR_ZH = [^;]+;/.exec(gj)[0],
    grabFn(gj, 'bearingText'),
    'return { sub: tutWalkSub, short: tutWalkShort, bearing: bearingText };'
  ].join('\n');
  const at = (zh, target) => new Function('isZh', 'trackedNode', 'WORLD', code)(
    () => zh, () => target, { player: { position: { x: 0, z: 0 } } });

  /* Player at the origin. -z is north: bearing 0 -> 'N'. +x is east -> 'E'.
     Distance subtracts the 4 m the beam itself is wide, so 10 m away reads 6 m. */
  const north = at(false, { x: 0, z: -10 }), east = at(false, { x: 10, z: 0 });
  must(/Walk N toward the green beam/.test(north.sub()), '北面目標冇講「N」，實際：' + north.sub());
  must(/6 m to go/.test(north.sub()), '距離冇計入 banner，實際：' + north.sub());
  must(/Walk E toward the green beam/.test(east.sub()), '東面目標應該講「E」，實際：' + east.sub());
  must(/E toward the beam/.test(east.short()), '短版 banner 冇方位，實際：' + east.short());
  must(!/Follow the green light beam!/.test(north.sub()), '有目標時仲退回死嘅「跟住光柱」');

  const zhNorth = at(true, { x: 0, z: -10 });
  must(/北/.test(zhNorth.sub()) && /6 米/.test(zhNorth.sub()), '中文版冇方位或距離，實際：' + zhNorth.sub());

  /* No tracker at all (between quests): the old line is still the honest fallback. */
  must(at(false, null).sub() === 'Follow the green light beam!', '冇目標時應該安全退回舊句');
});

test('試煉操作提示先叫玩家撳一下鎖滑鼠，並跟住鎖定狀態重畫', () => {
  const gj = readFileSync(path.join(ROOT, '_src', 'game.js'), 'utf8');
  const th = readFileSync(path.join(ROOT, '_src', 'template.html'), 'utf8');

  /* The first paint is the one a new player reads before any click, and the
     template used to say "Left click or J to attack" - the click that follows
     only captures the pointer (world.js ignores a primary press while the mouse
     is free), so the banner promised an attack and delivered nothing. */
  const tag = /<div id="trialHow"[^>]*>([\s\S]*?)<\/div>/.exec(th);
  must(tag, '搵唔到 template.html 嘅 #trialHow');
  must(/Click once/.test(tag[1]) && /lock the mouse/.test(tag[1]), '試煉首屏冇講「撳一下鎖滑鼠」，實際：' + tag[1].trim());

  const code = [grabFn(gj, 'bi'), grabFn(gj, 'trialHowText'), 'return trialHowText;'].join('\n');
  const say = (lock, touch) => new Function('isZh', 'document', 'WORLD', code)(
    () => false,
    { body: { classList: { contains: (c) => touch && c === 'is-touch' } } },
    { getLockState: () => lock })();

  const unknown = say('unknown', false), dragging = say('dragging', false),
    locked = say('locked', false), touch = say('unknown', true);
  must(/Click once/.test(unknown) && /lock the mouse/.test(unknown),
    '未鎖定時應該先叫玩家撳一下鎖滑鼠，實際：' + unknown);
  must(/Hold left click/i.test(dragging) && !/Click once/.test(dragging),
    '鎖定失敗（drag）時應該講按住左鍵環視，實際：' + dragging);
  must(/J/.test(locked) && /left click/i.test(locked) && !/Click once/.test(locked),
    '已鎖定時仲叫玩家撳一下鎖滑鼠，實際：' + locked);
  must(/ATK/.test(touch), '觸控版應該講 ATK，實際：' + touch);

  /* And it has to be repainted when the state changes: otherwise the first
     click locks the mouse and the banner still reads "click once to lock". */
  must(/WORLD\.onLockState\(function \(\) \{[\s\S]{0,240}?how\.innerHTML = trialHowText\(\)/.test(gj),
    '鎖定狀態一變 banner 冇重畫，第一次點擊之後仲會掛住「click once」');
});

test('決鬥覆盤唔會講「0 次答錯」：全對一定擊破，re-form 只留喺失手分支', () => {
  const dj = readFileSync(path.join(ROOT, '_src', 'data.js'), 'utf8');
  const gj = readFileSync(path.join(ROOT, '_src', 'game.js'), 'utf8');
  const num = (k) => Number((new RegExp(k + ':\\s*([0-9.]+)').exec(dj.slice(dj.indexOf('const DUEL_RULES'))) || [])[1]);
  const maxHp = num('maxHp'), cleanMul = num('cleanMul');

  /* The report named Fe. Fe carries no pair data, so dialogCore() gives it one
     question; the bar is sized to a minimum of two steps, so base = 50 and one
     clean strike deals 60, leaving it on 40 hp - the quest completes with the
     guardian untouched and the recap says "0 wrong picks ... re-form faster".
     This asserts the premise still holds (so the clamp is still needed) and
     then that the clamp is there and lands before the reward is decided. */
  const base = Math.ceil(maxHp / 2);
  const dmg = Math.round(base * cleanMul);
  must(maxHp - dmg > 0, '前提變咗：兩步決鬥一擊全對已經足以擊破（剩 ' + (maxHp - dmg) + '），可以重審個 clamp');

  const clamp = 'if (duel && duel.slips === 0 && !duel.defeated) { duel.hp = 0; duel.defeated = true; }';
  const iClamp = gj.indexOf(clamp);
  must(iClamp > 0, '冇咗「全對即擊破」嘅 clamp，全對但打唔穿嘅任務會再印「0 次答錯」');
  const iWon = gj.indexOf('const duelWon = ', iClamp);
  const iPay = gj.indexOf('awardDuelDefeat()', iClamp);
  must(iWon > iClamp, 'clamp 唔喺 duelWon 之前，勝負同血條會唔一致');
  must(iPay > iWon, '獎勵唔喺勝負判定之後讀，全對會贏咗但冇獎');

  /* The losing branch must not print a reason that blames a pick the player
     never made. slips === 0 gets its own sentence, and the "N wrong picks"
     sentence can only be reached when N is at least 1. */
  const whyAt = gj.indexOf('const why = duelWon && duel.slips === 0');
  const pctAt = gj.indexOf('const pct = ', whyAt);
  must(whyAt > 0 && pctAt > whyAt, '搵唔到覆盤嘅 why 分支');
  const why = gj.slice(whyAt, pctAt);
  must(/Every link in the chain held/.test(why), '全對應該讚一句推理鏈每一環都成立');
  const zero = why.indexOf('duel.slips === 0\n');
  const zeroAlt = zero < 0 ? why.search(/:\s*duel\.slips === 0\s/) : zero;
  must(zeroAlt > 0, '失手分支冇單獨處理 slips === 0，會印出「0 次答錯…re-form」');
  must(/left the guardian standing/.test(why), 'slips === 0 嘅失手分支應該講守衛仍然屹立');
  must(why.indexOf('re-form faster') > zeroAlt, 're-form faster 冇被 slips === 0 分支擋住');
  /* Comments are not strings: the two that explain this very branch both quote
     the phrase being outlawed, so strip them before looking for it, or the test
     reports the documentation as the bug. */
  const whyCode = why.replace(/\/\*[\s\S]*?\*\//g, '').replace(/\/\/[^\n]*/g, '');
  must(!/0 wrong|\*\s*0\s*\}?\s*\+?\s*' wrong/.test(whyCode),
    '覆盤原始碼（撇除註解）仍然會印出「0 wrong」');
});

test('章節編號連續：IX 同 X 都有人認頭，冇一章被跳過', () => {
  const sj = readFileSync(path.join(ROOT, '_src', 'story.js'), 'utf8');
  const gj = readFileSync(path.join(ROOT, '_src', 'game.js'), 'utf8');
  const win = {};
  new Function('window', sj)(win);
  const S = win.Story;
  must(S && S.chapters && S.story, 'story.js 冇 exports { chapters, story, chapterFor }');
  must(S.chapters.length === 10, '章數變咗：' + S.chapters.length + '（應該係 10）');

  /* Every chapter card is normally chosen by the tracker reading the NEXT undone
     node. Two steps break that: closing the Mire chest is the IX moment but the
     tracker already points at the Deep Altar (X), and the Deep Altar is the last
     main node so there is no next node at all. Both now name their card with
     `reveals`. This walks every node and every named reveal and proves that all
     ten chapters are actually reachable - the prologue card is played on a fresh
     save by its own path (announcedChapter < 0), so index 0 counts as covered. */
  const seen = new Set([0]);
  for (const id of Object.keys(S.story)) {
    const ch = S.chapterFor(id);
    must(ch, id + ' 對唔到任何一章');
    const idx = S.chapters.indexOf(ch);
    must(idx >= 0, id + ' 嘅章唔喺 chapters 入面');
    seen.add(idx);
    const n = S.forNode(id);
    if (n && n.reveals != null) seen.add(n.reveals);
  }
  const missing = [];
  for (let i = 0; i < S.chapters.length; i++) if (!seen.has(i)) missing.push(i + 1);
  must(missing.length === 0, '冇任何路徑會播到第 ' + missing.join('、') + ' 章，玩家會由 VIII 直接跳去 X');

  must(S.forNode('n8').reveals === 8, 'n8（甲烷寶箱）冇指名揭開第 IX 章');
  must(S.forNode('n9').reveals === 9, 'n9（深壇）冇指名揭開第 X 章，最後一張卡永遠唔會出');
  must(S.chapters[8].id === 'unraveller' && S.chapters[9].id === 'crystal',
    '第 9／10 章嘅 id 唔係預期嗰兩個');

  must(/function chapterReveal\(/.test(gj), 'game.js 冇 chapterReveal()');
  const reveal = gj.slice(gj.indexOf('function chapterReveal('), gj.indexOf('function chapterReveal(') + 700);
  must(/chapterTransition\(\)/.test(reveal), 'chapterReveal 冇 fallback 返追蹤器，其他七章會冇卡');
  must(/step\.reveals\s*==\s*null/.test(reveal), 'chapterReveal 冇處理「呢步冇指名章節」嘅情況');
  must(/idx <= announcedChapter\) return/.test(reveal), 'chapterReveal 冇擋倒播，重玩舊任務會再彈一次舊章');
  must(/if \(epilogue\) chapterReveal\(epilogue\)/.test(gj), '完成任務時冇行 chapterReveal，指名嘅卡永遠唔會出');
});

test('深壇結語講清楚鑽石係巨型網狀、BF₃ 唔係，中英文同義', () => {
  const sj = readFileSync(path.join(ROOT, '_src', 'story.js'), 'utf8');
  const win = {};
  new Function('window', sj)(win);
  const S = win.Story;
  const n9 = S.forNode('n9'), zh = S.zhFor('n9');
  must(n9 && n9.done, 'n9 冇英文結語');
  const en = String(n9.done);

  /* The old line was '"A giant covalent lattice." The prism becomes a bridge of
     light.' - a bare noun phrase with no subject, standing right after an
     objective that asked the player to distinguish BF₃ from diamond. A student
     who read only the epilogue could take it as "BF₃ is a giant covalent
     lattice", which is the opposite of the answer they just gave. */
  must(/giant covalent lattice/.test(en), '英文結語冇講「giant covalent lattice」');
  must(/no separate molecules/.test(en), '英文結語冇點明鑽石係一個連續網絡、冇獨立分子');
  must(/BF₃/.test(en) && /three bonding pairs/.test(en) && /no lone pairs/.test(en),
    '英文結語冇用 BF₃ 嘅三對鍵對／零對孤對做對照，學生照樣可以讀成 BF₃ 都係巨型結構');
  must(!/^"A giant covalent lattice\."/.test(en.trim()), '舊嗰句冇主語嘅「A giant covalent lattice.」仲喺度');

  /* There was no zh `done`, so a Chinese run printed an English paragraph inside
     an otherwise Chinese recap. The two must say the same two things. */
  must(zh && zh.done, '中文版冇 done，中文覆盤會跌返英文結語');
  must(/巨型共價網狀結構/.test(zh.done), '中文結語冇講巨型共價網狀結構');
  must(/冇獨立分子/.test(zh.done), '中文結語冇點明冇獨立分子');
  must(/BF₃/.test(zh.done) && /三對鍵對/.test(zh.done) && /零對孤對/.test(zh.done),
    '中文結語冇 BF₃ 嘅三對鍵對、零對孤對');
  must(zh.handoff && /終章/.test(zh.handoff), '中文版冇 handoff 交接句');
});

test('電子對句帶住自己嘅數字，QA hook 答對時就係畫面嗰句', () => {
  const gj = readFileSync(path.join(ROOT, '_src', 'game.js'), 'utf8');

  /* (a) The counting sentence. pairNoun() returns the noun only - "lone pair" /
     "lone pairs" - so the count has to be written in front of it. The old form
     put pairNoun alone in the bracket and printed "(lone pairs, 4 bond pairs)"
     with the number missing, on BF₃ (0 lone pairs, 3 bond pairs) most visibly.
     The sentence is lifted out of source and run, so this fails if the numbers
     leave the bracket again. */
  /* Anchor on the accounting clause, not on pairNoun(p.bond, 'bond pair')
     (three hits: 5053, 5114, 5138) and not on ' electrons around '
     (three hits: 262580, 287639, 288157). Only this exact summation phrase is
     unique, and it is the line the defect lived on. */
  const anchor = gj.indexOf("' = ' + (p.lone * 2 + p.bond * 2) + ' electrons around '");
  must(anchor > 0, '搵唔到電子對計數句');
  const start = gj.lastIndexOf('return bi(', anchor);
  must(start > 0, '計數句唔係 return bi(...)');
  const openParen = gj.indexOf('(', start + 'return bi'.length);
  const stmt = gj.slice(start, grabDelim(gj, openParen) + 1) + ';';
  const helpers = [grabFn(gj, 'plural'), grabFn(gj, 'pairNoun')].join('\n');
  const sentence = (p, ion, lonePair) => new Function(
    'bi', 'p', 'ion', 'ionName', 'outer', 'gained', 'lonePair',
    helpers + '\n' + stmt)((en) => en, p, ion, 'B', 3, 0, lonePair);

  const bf3 = sentence({ sym: 'B', lone: 0, bond: 3 }, false, 'lone pair');
  must(/\(0 lone pairs, 3 bond pairs\)/.test(bf3), 'BF₃ 嘅計數句冇「0 lone pairs, 3 bond pairs」，實際：' + bf3);
  must(!/\(lone pair/.test(bf3), '計數句仲有「(lone pairs…」冇數字嘅舊寫法，實際：' + bf3);
  must(/0 \+ 6 = 6 electrons around B/.test(bf3), '電子總數冇計出嚟，實際：' + bf3);

  const water = sentence({ sym: 'O', lone: 2, bond: 2 }, false, 'lone pair');
  must(/\(2 lone pairs, 2 bond pairs\)/.test(water), '雙數孤對嘅句子唔對，實際：' + water);
  const one = sentence({ sym: 'N', lone: 1, bond: 3 }, false, 'lone pair');
  must(/\(1 lone pair, 3 bond pairs\)/.test(one), '單數孤對要寫「1 lone pair」，實際：' + one);

  /* (b) The QA hook. A probe that reads `why` after a RIGHT answer must get the
     reasoning that was on screen - the panel leads a correct answer with exText
     and only falls back to why when the two differ. Returning `why` made the
     hook report the metallic explanation for an answer the player was told was
     covalent, so every automated read of a clean answer disagreed with the UI. */
  const hookAt = gj.indexOf('lastAnswer: () => {');
  must(hookAt > 0, '搵唔到 QA hook 嘅 lastAnswer，或者佢變返一句式');
  /* grabDelim needs an index into the string it scans, so find the body's brace
     in gj itself - slicing first and reusing the relative offset made it read
     gj[9] and report "unknown bracket". */
  const hookStart = hookAt + 'lastAnswer: '.length;
  const hookEnd = grabDelim(gj, gj.indexOf('{', hookStart));
  const hookSource = 'const f = ' + gj.slice(hookStart, hookEnd + 1) + ';\nreturn f;';

  const textOf = new Function('isZh', grabFn(gj, 'textOf') + ';\nreturn textOf;')(() => false);
  const dlgStub = {};
  const hook = new Function('dlg', 'textOf', hookSource)(dlgStub, textOf);

  must(hook() === null, '未答過嘅時候應該回 null');
  dlgStub.lastAnswer = { ok: false, why: { en: 'MISS EXPLANATION' }, ex: { en: 'WORKING RULE' } };
  must(hook().why === 'MISS EXPLANATION', '答錯時應該回 why（錯誤觀念修正），實際：' + hook().why);
  dlgStub.lastAnswer = { ok: true, why: { en: 'METALLIC (WRONG FOR THIS ANSWER)' }, ex: { en: 'COVALENT (ON SCREEN)' } };
  must(hook().why === 'COVALENT (ON SCREEN)',
    '答對時 hook 要回畫面嗰句 ex，唔係 why；實際回咗：' + hook().why);
  dlgStub.lastAnswer = { ok: true, why: { en: 'ONLY WHY' } };
  must(hook().why === 'ONLY WHY', '冇 ex 嘅舊資料要退回 why，唔可以變空字串');
  dlgStub.lastAnswer = null;
  must(hook() === null, '清空之後應該回 null');
});

test('任務追蹤：釘咗支線唔會霸住主線卡片', () => {
  const gj = readFileSync(path.join(ROOT, '_src', 'game.js'), 'utf8');

  /* The card answers "where do I go next". Pinning a side quest used to hold it
     until that side quest was finished, so a player who accepted Sodium Cellar
     from the guild list read "Press E to talk to Sodium Cellar" through three
     main quests and concluded the main line had stalled. The pin is now tied to
     the main counter: any main progress hands the card back.

     The three functions are lifted out of source and run against stubs, so this
     fails if the tie is removed - not merely if the source moves. */
  const src = ['nextMainNode', 'clearStalePin', 'pinTracker', 'trackedNode']
    .map((n) => grabFn(gj, n)).join('\n');
  const harness = new Function('NODES', 'done', 'mainDone', `
    let trackedId = null;
    let trackedMainAtPin = -1;
    ${src}
    return { pin: pinTracker, tracked: trackedNode, id: () => trackedId };
  `);
  const NODES = [
    { id: 'n1', main: 1 },
    { id: 's24', main: 0 },
    { id: 'n2', main: 1 },
  ];
  const done = new Set();
  let main = 0;
  const h = harness(NODES, done, () => main);

  must(h.tracked().id === 'n1', '未釘任何任務時應該自動指向第一個未完成主線，實際：' + h.tracked().id);

  h.pin('s24');
  must(h.tracked().id === 's24', '釘咗支線之後卡片應該即刻轉去支線');

  /* Standing still is the one case the pin is for: walking does not move the
     counter, so the card must keep pointing at the side quest. */
  must(h.tracked().id === 's24', '主線冇進展時，支線釘選要保持');

  main = 1;
  done.add('n1');
  must(h.tracked().id === 'n2',
    '主線一有進展就要搶返張卡；仍然顯示支線：' + h.tracked().id + '（I-09 復發）');

  /* A pinned MAIN quest is a deliberate "go here next", so it survives its own
     counter moving. */
  h.pin('n2');
  must(h.tracked().id === 'n2', '釘主線應該即刻生效');
  main = 2;
  must(h.tracked().id === 'n2', '釘住嘅主線唔應該被計數器變動踢走');

  done.add('n2');
  must(h.tracked() === null, '釘住嘅主線完成後要放手，冇下一個主線就要回 null');
});

test('G-09：第一次做題會提 glossary 喺 ⋯ 選單，之後唔會再提', () => {
  const gj = readFileSync(path.join(ROOT, '_src', 'game.js'), 'utf8');

  /* The tester's finding was twofold: the glossary exists behind the ⋯ menu but
     nothing ever says so, and the first stations already use words a S4 class
     has not been taught ("delocalised", "electrostatic attraction", "lattice").
     The nudge is persisted localStorage, so the assertion lifts the function
     out of source and runs it against a stub store - twice, proving the second
     question stays quiet. It also fails if the hook is ever unwired from the
     two question surfaces (dialog and dot-and-cross board). */

  const fn = grabFn(gj, 'glossaryNudge');
  must(fn.indexOf('bq_glossary_hinted') >= 0, 'glossaryNudge 要用 bq_glossary_hinted 做 persistence key');
  must(fn.indexOf('Glossary') >= 0, '提示要話俾玩家知個功能叫 Glossary');
  must(fn.indexOf('⋯') >= 0, '提示要指出 ⋯ 選單喺邊，唔可以淨係講個名');

  const store = new Map();
  const fired = [];
  const run = new Function('localStorage', 'toast', 'bi', 'isZh', `
    ${fn}
    return glossaryNudge;
  `)(
    {
      getItem: (k) => (store.has(k) ? store.get(k) : null),
      setItem: (k, v) => store.set(k, String(v)),
    },
    (msg) => fired.push(msg),
    (en) => en,
    () => false
  );

  run({ f: 'NaCl' });
  must(fired.length === 1, '第一次做題要發提示，實際發咗 ' + fired.length + ' 次');
  must(store.get('bq_glossary_hinted') === '1', '提示發出嗰刻就要寫入 persistence key');
  must(fired[0].indexOf('delocalised') >= 0, '提示要點名一個新手未學過嘅詞，等玩家知道同佢有關');
  must(fired[0].indexOf('NaCl') < 0, '提示係一般性嘅，唔好夾化合物符號');

  run({ f: 'MgO' });
  must(fired.length === 1, '第二次做題唔可以再提（persistence 冇效＝G-09 復發）');

  /* Both question surfaces must call the nudge. */
  const dlgHook = gj.indexOf('renderDialogStep();\n    glossaryNudge(c);');
  must(dlgHook > 0, 'openDialog 要喺 renderDialogStep 之後接 glossaryNudge');
  const dcHook = gj.indexOf('renderDC();\n    glossaryNudge(COMP[q.compound]);');
  must(dcHook > 0, 'openDotCross 都要接 glossaryNudge（Salt Chest 係教學後第一站）');
});

const failed = results.filter((r) => !r.ok);for (const r of results) {
  console.log(`${r.ok ? '[PASS]' : '[FAIL]'} ${r.name}${r.ok ? '' : ` → ${r.err}`}`);
}
const size = existsSync(rootHtml) ? (statSync(rootHtml).size / 1024).toFixed(0) : '?';
console.log(`\n${results.length - failed.length}/${results.length} 通過 · 產物 ${size} KB`);
process.exit(failed.length ? 1 : 0);
