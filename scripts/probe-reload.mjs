// 重新載入之後，玩家做過嘅嘢仲喺唔喺度？
//
// 所有既有探針都開新設定檔，所以「玩 → F5 → 繼續」呢條路從未被走過一次。
// 這支探針分兩段：__phase === 'before' 建立進度，重新載入後 __phase === 'after'
// 讀返同一堆數字。任何一項跌返 0 就係玩家真實會撞到的存檔 bug。
(async () => {
  const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
  const B = window.__bq;
  if (!B) return { err: 'no __bq' };
  const phase = window.__phase;

  /* 讀所有「應該要跨載入存活」的數字。console 與日誌都唔算 —— 只讀遊戲狀態。 */
  function stateNow() {
    const rev = B.review.items() || [];
    const idx = (B.COMP && Object.keys(B.COMP)) ? Object.keys(B.COMP).filter((id) => B.index.mask(id) > 0) : [];
    const combat = B.combat ? B.combat() : null;
    return {
      reviewCount: B.review.count ? B.review.count() : rev.length,
      reviewKinds: rev.map((x) => x.c.id + ':' + x.kind).sort(),
      indexMarks: idx.length,
      indexNaclMask: B.index.mask('nacl'),
      indexMastered: B.index.mastered ? B.index.mastered() : -1,
      waypoints: (B.wp.list() || []).length,
      gold: combat ? combat.gold : null,
      score: combat ? combat.score : null,
      tutSeen: B.tut.seen(),
      tutStep: B.tut.step(),
      lang: document.body.classList.contains('lang-zh') ? 'zh' : 'en'
    };
  }

  if (phase === 'before') {
    /* 用公開 API 建立進度，就同真玩家做嘅事一樣。 */
    try { B.tut.skip(true); } catch (e) { }
    await sleep(400);
    B.index.mark('nacl', 'comp');
    B.index.mark('nacl', 'ebeh');
    B.review.add('o2', 'comp');
    B.review.add('h2', 'pairs');
    if (B.wp && B.wp.open) { /* 唔開面板，只確認 API 存在 */ }
    await sleep(900); // 等 CLOUD.save() 的 900ms debounce 真正寫入
    const s = stateNow();
    return { phase: 'before', state: s, savedKeys: Object.keys(localStorage).sort() };
  }

  const s = stateNow();
  const keyed = Object.keys(localStorage).sort();
  /* 重新載入後停在標題畫面，而 openReview()/openIndex() 都會因 !started 提早
     返回 —— 要先按 Start 才算「玩家真的返到遊戲」。 */
  const sb = document.getElementById('startBtn');
  if (sb) sb.click();
  await sleep(2600);
  return {
    phase: 'after',
    state: s,
    started: s.tutStep !== null,
    savedKeys: keyed,
    /* 玩家真正會睇到的三個面板，重新載入後應該仍然反映存檔 */
    ui: (function () {
      let reviewRows = -1, indexRows = -1;
      try {
        B.review.open();
        reviewRows = document.querySelectorAll('#reviewBody .reviewRow').length;
        B.review.close();
      } catch (e) { }
      try {
        B.index.open();
        indexRows = document.querySelectorAll('#indexBody .indexRow').length;
        const mastered = document.querySelectorAll('#indexBody .indexRow.mastered').length;
        B.index.close();
        return { reviewRows: reviewRows, indexRows: indexRows, masteredRows: mastered };
      } catch (e) { return { reviewRows: reviewRows, indexRows: indexRows, err: String(e) }; }
    })()
  };
})()
