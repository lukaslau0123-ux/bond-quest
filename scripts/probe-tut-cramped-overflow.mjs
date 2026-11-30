(async () => {
  const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
  for (let i = 0; i < 150 && !(window.__bq && window.__bq.tut); i++) await sleep(100);
  if (!(window.__bq && window.__bq.tut)) return { error: 'no boot' };
  await sleep(400);
  window.__bq.tut.show(3);
  await sleep(200);
  const mm = document.getElementById('minimap');
  const bh = document.getElementById('bigHint');
  const before = { cramped: document.body.classList.contains('tut-cramped'),
                   mm: getComputedStyle(mm).display };
  // Force the exact failure the guard exists for: a translation so long the
  // banner grows into the map. The sub-line is the tallest block, so pad it.
  const sub = bh.querySelector('.bhSub');
  const keep = sub.innerHTML;
  sub.innerHTML = keep + ' ' + '\u6D4B\u8A66\u9577\u8B6F\u6587'.repeat(24) + '<b class="bhLive" id="bhLive"></b>';
  if (window.__bq && document.body.classList.contains('tut-active')) {
    // tutFit is private, so re-run the same measurement the game runs on resize.
    window.dispatchEvent(new Event('resize'));
  }
  await sleep(300);
  const after = { cramped: document.body.classList.contains('tut-cramped'),
                  mm: getComputedStyle(mm).display };
  sub.innerHTML = keep;
  window.dispatchEvent(new Event('resize'));
  await sleep(300);
  const restored = { cramped: document.body.classList.contains('tut-cramped'),
                     mm: getComputedStyle(mm).display };
  return { before: before, after: after, restored: restored };
})()
