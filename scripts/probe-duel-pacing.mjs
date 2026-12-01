(async () => {
  try {
  /* Does the fight actually have a shape, or is it one flat number draining?
     The question this probe answers is not "does it work" but "can the player
     tell they are winning before the last answer". So it records, at every
     question, the bar state BEFORE answering (stance class, label, finisher
     flag) and asserts the three beats exist: intact -> pressed -> staggering,
     the finisher announced only when the arithmetic really ends it, and the
     finisher never announced when it cannot deliver. */
  const sleep = ms => new Promise(r => setTimeout(r, ms));
  let B = null;
  for (let i = 0; i < 200 && !(window.__bq && window.__bq.tut); i++) await sleep(100);
  B = window.__bq;
  if (!B) return { err: 'no __bq' };

  const waitFor = async (sel, ms) => {
    for (let i = 0; i < (ms || 3000) / 50; i++) {
      if (document.querySelector(sel)) return true;
      await sleep(50);
    }
    return false;
  };
  const kindOf = () => {
    const o = document.querySelector('.lessonObjective b');
    const t = o ? o.textContent : '';
    if (/electron pairs/i.test(t)) return 'pairs';
    if (/electron/i.test(t)) return 'ebeh';
    if (/elements/i.test(t)) return 'comp';
    if (/attraction|bond type/i.test(t)) return 'bond';
    if (/structure|compare/i.test(t)) return 'structure';
    return '?';
  };
  const barState = () => {
    const bar = document.getElementById('duelBar');
    if (!bar) return null;
    const st = bar.querySelector('.duelState');
    const hp = document.getElementById('duelHp');
    return {
      phaseClass: ['p0', 'p1', 'p2'].find(c => bar.classList.contains(c)) || '',
      state: st ? st.textContent : '',
      hp: hp ? hp.textContent : '',
      fin: bar.classList.contains('fin'),
      finBadge: !!bar.querySelector('.duelFin'),
      defeated: bar.classList.contains('defeated'),
      stance: bar.classList.contains('stance')
    };
  };
  const expectedFor = (c, k) => {
    if (k === 'comp') return c.comp;
    if (k === 'ebeh') return c.ebeh;
    if (k === 'bond') return c.bond;
    if (k === 'structure') return 2;
    return null;
  };
  const answerMcq = async (c, k) => {
    const exp = expectedFor(c, k);
    const opts = Array.from(document.querySelectorAll('#dlgOpts .opt'));
    const btn = opts.find(b => Number(b.dataset.v) === exp);
    if (!btn) return false;
    btn.click();
    await sleep(420);
    return true;
  };
  const answerPairs = async (c) => {
    const p = c.pairs;
    const lo = document.getElementById('pairLone'), bo = document.getElementById('pairBond');
    if (!lo || !bo) return false;
    lo.value = String(p.lone); bo.value = String(p.bond);
    lo.dispatchEvent(new Event('input', { bubbles: true }));
    bo.dispatchEvent(new Event('input', { bubbles: true }));
    await sleep(80);
    const go = document.getElementById('pairGo');
    if (!go) return false;
    go.click();
    await sleep(420);
    return true;
  };
  const advance = async () => {
    const b = document.querySelector('#dialogActions .primary');
    if (!b) return false;
    b.click();
    await sleep(460);
    return true;
  };
  const close = () => { const b = document.getElementById('dialogCloseBtn'); if (b) b.click(); };

  const run = async (id) => {
    const c = B.COMP[id];
    const nd = (B.NODES || []).find(n => n.compound === id);
    B.openDialog(Object.assign({ pairs: c.pairs }, nd || { id: 'p-' + id, compound: id, en: c.f, zh: c.zh }));
    await sleep(360);
    const steps = [];
    for (let guard = 0; guard < 8; guard++) {
      const k = kindOf();
      if (!k || k === '?') break;
      /* read the bar as the player sees it, BEFORE answering */
      steps.push(Object.assign({ kind: k }, barState()));
      const ok = k === 'pairs' ? await answerPairs(c) : await answerMcq(c, k);
      if (!ok) break;
      await sleep(200);
      if (!(await advance())) break;
    }
    const recapEl = document.querySelector('.duelRecap');
    const recap = recapEl ? recapEl.className : '';
    close();
    await sleep(320);
    return { id, steps: steps, recap: recap };
  };

  const out = {};
  /* nacl is a 4-step chain (comp/ebeh/bond + structure) and co2 is 5 steps, so
     between them both reachable lengths get exercised. */
  for (const id of ['nacl', 'co2', 'na2o']) out[id] = await run(id);

  /* ---- assertions ---- */
  const report = { runs: out, checks: {}, problems: [] };
  const bad = (m) => report.problems.push(m);

  Object.keys(out).forEach(id => {
    const r = out[id];
    if (!r.steps.length) { bad(id + ': 冇行到任何一步'); return; }
    const seen = r.steps.map(s => s.phaseClass);
    /* the first question must read as intact, or the fight starts half-lost */
    if (seen[0] !== 'p0') bad(id + ': 第一題唔係 p0，開場就唔似「完整」');
    /* every step must carry exactly one stance class */
    if (seen.some(c => !c)) bad(id + ': 有步驟冇階段 class');
    /* a long chain must visibly move through pressed and staggering */
    if (r.steps.length >= 4 && seen.indexOf('p1') < 0) bad(id + ': 4 步以上都冇出現過「受壓」階段，過程冇中段');
    /* the finisher must be announced on the last question, before answering */
    const last = r.steps[r.steps.length - 1];
    if (r.steps.length >= 3 && !last.fin) bad(id + ': 最後一題冇宣告可以一擊終結');
    if (r.steps.length >= 3 && !last.finBadge) bad(id + ': 最後一題冇 FINISH IT 標記');
    /* and it must NOT be announced earlier as a promise it cannot keep */
    const earlyFin = r.steps.slice(0, -1).filter(s => s.fin);
    if (earlyFin.length) bad(id + ': 有 ' + earlyFin.length + ' 題提早宣告終結，但一擊打唔死');
    /* the label must follow the class, never contradict it */
    const mismatch = r.steps.filter(s => (s.phaseClass === 'p2' && !/搖搖欲墜|STAGGER/.test(s.state)) ||
      (s.phaseClass === 'p1' && !/受壓|PRESSED/.test(s.state)) ||
      (s.phaseClass === 'p0' && !/鍵結完整|FULLY/.test(s.state)));
    if (mismatch.length) bad(id + ': 標籤同階段顏色唔一致 ' + JSON.stringify(mismatch.map(s => s.phaseClass + '/' + s.state)));
  });

  report.checks.finisherOnlyWhenFatal = report.problems.filter(p => /提早宣告|最後一題冇/.test(p)).length === 0;
  report.checks.stanceProgression = report.problems.filter(p => /中段|唔係 p0/.test(p)).length === 0;
  report.checks.labelMatchesClass = report.problems.filter(p => /唔一致/.test(p)).length === 0;
  report.ok = report.problems.length === 0;
  return report;
  } catch (e) { return { err: String((e && e.stack) || e) }; }
})()
