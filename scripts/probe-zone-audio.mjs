(async () => {
  try {
    /* The arrival cue shipped silent for a whole release: SFX.zone(tone) took a
       parameter named `tone`, shadowing the tone() helper it calls, so every
       border crossing threw TypeError before making a sound. Nothing caught it
       because the error was inside an optional audio path and nothing asserted
       that the cue ran. This probe makes that specific failure loud: it watches
       for any error raised while crossing regions, and it also proves the cue
       actually reaches the audio call rather than merely not throwing. */
    const sleep = ms => new Promise(r => setTimeout(r, ms));
    let B = null;
    for (let i = 0; i < 200 && !(window.__bq && window.__bq.tut); i++) await sleep(100);
    B = window.__bq;
    if (!B) return { err: 'no __bq' };
    const W = window.__world;
    if (!W) return { err: 'no __world' };

    /* Capture everything that could swallow this: uncaught errors, unhandled
       rejections, and console.error (the game's own safety nets log there). */
    const errors = [];
    const logs = [];
    window.addEventListener('error', e => errors.push('error: ' + (e.message || '')));
    window.addEventListener('unhandledrejection', e => errors.push('reject: ' + String((e.reason && e.reason.message) || e.reason)));
    const origErr = console.error;
    console.error = function () { logs.push(Array.prototype.join.call(arguments, ' ')); return origErr.apply(console, arguments); };

    /* Count the cue firing by wrapping AudioContext's oscillator start, which is
       what tone() ultimately drives. Counting DOM or class changes would only
       show the card, not the sound. */
    let oscStarts = 0;
    const AC = window.AudioContext || window.webkitAudioContext;
    if (AC && AC.prototype && AC.prototype.createOscillator) {
      const origOsc = AC.prototype.createOscillator;
      AC.prototype.createOscillator = function () {
        const o = origOsc.apply(this, arguments);
        const origStart = o.start;
        o.start = function () { oscStarts++; return origStart.apply(this, arguments); };
        return o;
      };
    }

    if (B.tut.step() >= 1 && B.tut.step() < 6) { B.tut.skip(true); await sleep(600); }

    /* Interior points, not axis points. The regions are quadrants around x=0
       and z=0 (A -x/-z, B +x/-z, C -x/+z, D +x/+z), so a coordinate with a zero
       in it sits on a boundary and zoneKeyAt resolves it unpredictably — the
       first version teleported to [0,31] and landed in C, which made the probe
       report a silent cue that was really a wrong destination. Start in D so
       the first crossing into A is a real change, too: a cue only fires when the
       region actually changes. */
    const spots = { A: [-40, -40], B: [40, -40], C: [-40, 40], D: [40, 40] };
    W.teleportTo(spots.D[0], spots.D[1]);
    await sleep(700);
    const startZone = B.zone.now();
    const cuePerZone = {};
    for (const k of ['A', 'B', 'C', 'D']) {
      const before = oscStarts;
      const errBefore = errors.length;
      W.teleportTo(spots[k][0], spots[k][1]);
      await sleep(700);
      cuePerZone[k] = {
        zone: B.zone.now(),
        oscillatorStarts: oscStarts - before,
        newErrors: errors.length - errBefore
      };
    }

    await sleep(400);
    console.error = origErr;

    await sleep(400);
    console.error = origErr;

    const problems = [];
    const need = (c, m) => { if (!c) problems.push(m); };
    const zones = Object.keys(cuePerZone);
    zones.forEach(k => {
      need(cuePerZone[k].newErrors === 0, k + ' 區過場拋錯（音色靜音）');
      need(cuePerZone[k].oscillatorStarts > 0, k + ' 區過場冇任何音調被觸發');
    });
    need(errors.length === 0, '過場期間有 ' + errors.length + ' 個未捕捉錯誤：' + errors.slice(0, 2).join(' | '));
    need(logs.length === 0, '過場期間有 console.error：' + logs.slice(0, 2).join(' | '));

    return {
      startZone: startZone,
      cuePerZone: cuePerZone,
      errors: errors.slice(0, 5),
      consoleErrors: logs.slice(0, 5),
      problems: problems,
      ok: problems.length === 0
    };
  } catch (e) { return { err: String((e && e.stack) || e) }; }
})()
