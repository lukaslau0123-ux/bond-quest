// Shared page-side helper: boot the game, click Start, wait for the world.
// Used as `--pre` for qa-shot.mjs so screenshots show the real HUD instead of
// the title screen, and so the tutorial banner (the thing being reviewed) is
// actually on screen.
//
//   --jsfile=scripts/pre-start.mjs          -> world HUD, tutorial step 1
//   --jsfile=scripts/pre-start.mjs --eval    (probe side effects below)
(async () => {
  const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
  for (let i = 0; i < 150 && !(window.__bq && window.__bq.tut); i++) await sleep(100);
  await sleep(500);

  const btn = document.getElementById('startBtn');
  if (btn) btn.click();
  // tutStart schedules its first paint on a timer; give it room.
  await sleep(2200);
  return {
    clicked: !!btn,
    step: window.__bq && window.__bq.tut ? window.__bq.tut.step() : null,
    banner: (() => {
      const b = document.getElementById('bigHint');
      if (!b) return null;
      const r = b.getBoundingClientRect();
      return {
        shown: getComputedStyle(b).display !== 'none' && Number(getComputedStyle(b).opacity) > 0.1,
        top: Math.round(r.top), bottom: Math.round(r.bottom), h: Math.round(r.height),
      };
    })(),
    bodyClass: document.body.className,
  };
})()
