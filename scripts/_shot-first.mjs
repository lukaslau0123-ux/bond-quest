/* Plain first-minute screenshot: no menu opened, no panels, just what a beginner
   sees one second after pressing Start. */
(async () => {
  const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
  try {
    for (let i = 0; i < 200 && !(window.__bq && window.__bq.tut); i++) await sleep(100);
    const s = document.getElementById('startBtn'); if (s) s.click();
    await sleep(2200);
    return {
      vw: window.innerWidth,
      step: window.__bq.tut.step(),
      topbarH: Math.round(document.getElementById('topbar').getBoundingClientRect().height),
    };
  } catch (e) { return { err: String(e) }; }
})();
