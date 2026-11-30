// The tutorial copy is bilingual. This checks that the chemistry layer actually
// switches language with the rest of the game instead of falling back to English,
// which would make the lesson unreadable for the Chinese-language students the
// F4E brief is written for.
(async () => {
  const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
  for (let i = 0; i < 150 && !(window.__bq && window.__bq.tut); i++) await sleep(100);
  if (!(window.__bq && window.__bq.tut)) return { error: 'game did not boot' };
  await sleep(400);

  const bh = document.getElementById('bigHint');
  const read = () => ({
    tag: (bh.querySelector('.bhChemTag') || {}).textContent || '',
    line: (bh.querySelector('.bhChemLine') || {}).textContent || '',
    action: bh.querySelector('.bhText').textContent,
  });

  window.__bq.tut.show(1);
  await sleep(160);
  const en = read();

  window.__bq.toggleLanguage();
  await sleep(200);
  window.__bq.tut.show(1);
  await sleep(160);
  const zh = read();

  // CJK presence is the cheap objective test for "did it really translate".
  const cjk = (s) => /[\u4e00-\u9fff]/.test(s || '');

  return {
    en: { tag: en.tag.trim(), hasCJK: cjk(en.tag) },
    zh: { tag: zh.tag.trim(), line: zh.line.trim().slice(0, 40), hasCJK: cjk(zh.tag) && cjk(zh.line) },
    switched: zh.tag !== en.tag && cjk(zh.tag),
  };
})()
