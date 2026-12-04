/* Pick the first row of a given quest type and leave the screen there, so the
   driver can photograph that card. */
(async () => {
  const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
  const want = (location.hash || '').replace(/^#/, '') || 'chest';
  const $ = (id) => document.getElementById(id);
  try {
    for (let i = 0; i < 200 && !(window.__bq && window.__bq.tut); i++) await sleep(100);
    const B = window.__bq;
    if (!B) return { err: 'no __bq' };
    $('startBtn').click();
    await sleep(2600);
    if (B.tut && B.tut.skip) B.tut.skip(true);
    await sleep(900);
    $('qpToggle').click();
    await sleep(400);
    const row = Array.from(document.querySelectorAll('#qpList .qpItem'))
      .find((r) => new RegExp('(^|\\s)t-' + want + '(\\s|$)').test(r.className));
    if (!row) return { err: 'no row of type ' + want };
    row.click();
    await sleep(900);
    return { ok: true, problems: [], checks: { picked: want, name: $('qpName').textContent } };
  } catch (e) { return { ok: false, problems: [String(e)], err: String(e && e.stack || e) }; }
})();
