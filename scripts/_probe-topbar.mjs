/* Where does the top bar actually run out of room? Prints the measured width of
   every child so the fix is arithmetic, not guessing. */
(async () => {
  const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
  try {
    for (let i = 0; i < 200 && !(window.__bq && window.__bq.tut); i++) await sleep(100);
    const s = document.getElementById('startBtn'); if (s) s.click();
    await sleep(1800);
    const bar = document.getElementById('topbar');
    const kids = Array.from(bar.children).map((el) => ({
      id: el.id || el.className, w: Math.round(el.getBoundingClientRect().width),
      text: (el.textContent || '').trim().slice(0, 12),
    }));
    return {
      vw: window.innerWidth,
      barW: Math.round(bar.getBoundingClientRect().width),
      sum: kids.reduce((a, k) => a + k.w, 0),
      kids,
    };
  } catch (e) { return { err: String(e) }; }
})();
