(async () => {
  const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
  const B = window.__bq;
  for (let i = 0; i < 150 && !B; i++) await sleep(100);
  await sleep(900);
  const bar = document.querySelector('#topbar');
  if (!bar) return { err: 'no topbar' };
  const pills = Array.from(bar.children).map((el) => {
    const cs = getComputedStyle(el);
    const shown = cs.display !== 'none' && el.getBoundingClientRect().width > 0;
    return {
      id: el.id || el.className,
      shown,
      w: Math.round(el.getBoundingClientRect().width),
      sw: el.scrollWidth,
      cw: el.clientWidth,
      over: el.scrollWidth - el.clientWidth,
      ellipsis: cs.textOverflow === 'ellipsis',
    };
  });
  const shown = pills.filter((p) => p.shown);
  const r = bar.getBoundingClientRect();
  return {
    vw: innerWidth,
    vh: innerHeight,
    bar: { w: Math.round(r.width), sw: bar.scrollWidth, cw: bar.clientWidth },
    shownCount: shown.length,
    sumW: shown.reduce((a, p) => a + p.w, 0),
    truncated: shown.filter((p) => p.over > 1),
    pills,
  };
})();
