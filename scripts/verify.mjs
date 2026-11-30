// 建置後的守門檢查。任何一項失敗即 exit 1，阻止壞版本上線。
import { readFileSync, existsSync, statSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
import path from 'node:path';
import { ROOT } from './lib.mjs';

const MIN_KB = 600;                 // 正常約 810 KB，太細代表組裝不完整
const FILES = ['data.js', 'story.js', 'cloud.js', 'models-preview.js', 'models-variants.js', 'ambient.js', 'swords-preview.js', 'world.js', 'game.js'];
const PLACEHOLDERS = ['/*__CSS__*/', '/*__THREE__*/', '/*__DATA__*/', '/*__STORY__*/', '/*__CLOUD__*/', '/*__MODELS__*/', '/*__VARIANTS__*/', '/*__AMBIENT__*/', '/*__WORLD__*/', '/*__GAME__*/'];
const REQUIRED = ['id="questPanel"', 'id="bigMapModal"', 'id="wpModal"', 'id="guildModal"', 'id="shopModal"', 'id="coachCard"', 'id="clModal"', 'id="authBtn"'];

const rootHtml = path.join(ROOT, 'index.html');
const siteHtml = path.join(ROOT, 'site', 'index.html');

const results = [];
function test(name, fn) {
  try { fn(); results.push({ ok: true, name }); }
  catch (e) { results.push({ ok: false, name, err: e.message }); }
}
function must(cond, msg) { if (!cond) throw new Error(msg); }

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
    /body\.tut-active #hpMeter,body\.tut-active #skillMeter,body\.tut-active #ultMeter\{display:none\}/.test(css),
    '教學期間仍然顯示血量／技能／怒氣計，會壓住手機 banner',
  );
  const lift = css.match(/body\.tut-active #bigHint\.bh\{bottom:([0-9.]+)px/);
  must(lift !== null, '教學期間 banner 冇抬高，會同手機按鈕簇重疊');
  must(parseFloat(lift[1]) >= 240, `教學期間 banner 只抬高 ${lift[1]}px，仍會撞到按鈕簇`);
  must(
    /if \(document\.body\.classList\.contains\('tut-active'\)\) \{\s*pendingChapter = ch;\s*return;/.test(js),
    '章節卡冇喺教學期間讓路，會蓋住 banner 頂部',
  );
  must(/if \(pendingChapter\) \{/.test(js), '被推遲的章節卡冇喺教學完結後補播');
  // A 360x640 phone cannot show the map, the banner and the buttons at once.
  must(
    /@media \(max-height:700px\)\{[^}]*body\.tut-active #minimap\{display:none\}/.test(
      css.replace(/\n\s*/g, ''),
    ),
    '矮身手機喺教學期間冇收起小地圖，banner 會壓住佢',
  );
});

const failed = results.filter((r) => !r.ok);
for (const r of results) {
  console.log(`${r.ok ? '[PASS]' : '[FAIL]'} ${r.name}${r.ok ? '' : ` → ${r.err}`}`);
}
const size = existsSync(rootHtml) ? (statSync(rootHtml).size / 1024).toFixed(0) : '?';
console.log(`\n${results.length - failed.length}/${results.length} 通過 · 產物 ${size} KB`);
process.exit(failed.length ? 1 : 0);
