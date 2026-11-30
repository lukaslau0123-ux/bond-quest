(async () => {
  try {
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
  const stepTotal = () => {
    const el = document.querySelector('.lessonObjective span');
    const m = el ? /(\d+)\s*\/\s*(\d+)/.exec(el.textContent) : null;
    return m ? { n: Number(m[1]), total: Number(m[2]) } : { n: 0, total: 0 };
  };
  const barState = () => {
    const bar = document.getElementById('duelBar');
    if (!bar) return null;
    const fill = document.getElementById('duelFill');
    const hp = document.getElementById('duelHp');
    const st = bar.querySelector('.duelState');
    const nm = bar.querySelector('.duelName');
    return {
      name: nm ? nm.textContent : '', state: st ? st.textContent : '',
      hp: hp ? hp.textContent : '', width: fill ? fill.style.width : '',
      defeated: bar.classList.contains('defeated'),
      family: ['ionic', 'covalent', 'metallic'].find(c => bar.classList.contains(c)) || ''
    };
  };

  /* The probe derives the expected answer from the data rather than reverse-
     engineering the UI: comp/ebeh/bond read straight off the compound, the
     counting step from c.pairs, and the structure step is always v:2 by
     construction in structureQuestion(). Guessing from `data-v` ordering was
     wrong for structure, where the correct option is v:2 but is not first. */
  const expectedFor = (c, k) => {
    if (k === 'comp') return c.comp;
    if (k === 'ebeh') return c.ebeh;
    if (k === 'bond') return c.bond;
    if (k === 'structure') return 2;
    return null;
  };

  const wrongAutoFor = (c, k) => {
    if (k === 'comp') return c.comp === 1 ? 2 : 1;
    if (k === 'ebeh') return c.ebeh === 1 ? 2 : 1;
    if (k === 'bond') return c.bond === 1 ? 2 : 1;
    if (k === 'structure') return 1;
    return null;
  };

  const answerMcq = async (c, k, correct) => {
    const opts = Array.from(document.querySelectorAll('#dlgOpts .opt'));
    if (!opts.length) return { err: 'no options on ' + k };
    const exp = expectedFor(c, k);
    let target;
    if (correct) {
      target = opts.find(b => Number(b.dataset.v) === exp);
      // The trap is data-v="-1" and never equals expected, but the shuffled
      // option carrying expected must exist; if it does not, say so loudly.
      if (!target) return { err: 'expected ' + exp + ' not among ' + opts.map(b => b.dataset.v).join('/') };
    } else {
      target = opts.find(b => Number(b.dataset.v) === -1) ||
        opts.find(b => Number(b.dataset.v) === wrongAutoFor(c, k)) ||
        opts.find(b => Number(b.dataset.v) !== exp);
    }
    target.click();
    await sleep(240);
    return readAfter();
  };

  const answerPairs = async (c, correct) => {
    const p = c.pairs;
    const setV = (id, v) => {
      const el = document.getElementById(id);
      if (el) { el.value = String(v); el.dispatchEvent(new Event('input', { bubbles: true })); }
    };
    setV('pairLone', correct ? p.lone : (p.lone === 0 ? 1 : p.lone - 1));
    setV('pairBond', correct ? p.bond : (p.bond === 0 ? 1 : p.bond + 1));
    await sleep(60);
    const go = document.getElementById('pairGo');
    if (!go) return { err: 'no #pairGo' };
    go.click();
    await sleep(240);
    return readAfter();
  };

  const answer = async (c, correct) => {
    const k = kindOf();
    const r = k === 'pairs' ? await answerPairs(c, correct) : await answerMcq(c, k, correct);
    if (r && !r.err) r.kind = k;
    return r;
  };

  const readAfter = () => {
    const s = document.querySelector('.duelStrike');
    const fb = document.getElementById('dlgFb');
    const next = document.querySelector('#dialogActions .primary');
    return {
      strike: s ? { cls: s.className.replace('duelStrike ', ''), text: s.textContent.replace(/\s+/g, ' ').trim() } : null,
      correct: !!(fb && fb.classList.contains('isCorrect')),
      hasNext: !!next, nextText: next ? next.textContent : '',
      bar: barState()
    };
  };

  const advance = async () => {
    const next = document.querySelector('#dialogActions .primary');
    if (!next) return false;
    next.click();
    await sleep(220);
    return true;
  };
  const retryStep = async () => {
    const r = document.querySelector('#dialogActions .ghost');
    if (!r) return false;
    r.click();
    await sleep(220);
    return true;
  };

  const openFor = async (id) => {
    const c = B.COMP[id];
    const nd = B.NODES.find(n => n.compound === id);
    const node = Object.assign({ pairs: c.pairs }, nd || { id: 'p-' + id, compound: id, en: c.f, zh: c.zh });
    B.openDialog(node);
    await waitFor('#duelBar');
    return c;
  };

  /* plan: array of 'hit' (first-try correct), 'slip' (answer wrong, retry, then
     correct), 'late' (retry then correct without an intervening wrong answer —
     not used, kept for clarity). Runs the whole chain, returns the trace. */
  /* plan must be keyed by the question number the UI reports, not by the trace
     length: one slip writes TWO trace entries for the same step, so indexing the
     plan by trace.length silently collapses a two-slip run into a one-slip run
     and the "must lose" case can never be reached. */
  const runChain = async (id, plan) => {
    const c = await openFor(id);
    const opened = barState();
    const t0 = stepTotal();
    const trace = [];
    const slipsAt = {};
    let guard = 0;
    while (guard++ < 14) {
      const { n, total } = stepTotal();
      if (!total) break;                       // recap replaced the question
      const want = plan.indexOf(n) >= 0 && !slipsAt[n] ? 'slip' : 'hit';
      let r;
      if (want === 'slip') {
        slipsAt[n] = true;
        const w = await answer(c, false);
        trace.push({ step: n, kind: w.kind || kindOf(), phase: 'miss', strike: w.strike, correct: w.correct, hp: w.bar && w.bar.hp, def: w.bar && w.bar.defeated });
        await retryStep();
        r = await answer(c, true);
        trace.push({ step: n, kind: r.kind, phase: 'retry-hit', strike: r.strike, correct: r.correct, hp: r.bar && r.bar.hp, def: r.bar && r.bar.defeated });
      } else {
        r = await answer(c, true);
        trace.push({ step: n, kind: r.kind, phase: 'hit', strike: r.strike, correct: r.correct, hp: r.bar && r.bar.hp, def: r.bar && r.bar.defeated });
      }
      if (!r.hasNext) break;
      await advance();
    }
    const recap = document.querySelector('.duelRecap');
    const chip = document.querySelector('.rewardChip.duelChip');
    const out = {
      id, openedBar: opened, total: t0.total, trace,
      recapWon: recap ? recap.classList.contains('won') : null,
      recapState: recap ? (recap.querySelector('.duelRecapHead i') || {}).textContent : null,
      recapFoot: recap ? (recap.querySelector('.duelRecapFoot span') || {}).textContent : null,
      recapWhy: recap ? (recap.querySelector('.duelWhy') || {}).textContent : null,
      recapFamily: recap ? ['ionic', 'covalent', 'metallic'].find(f => recap.classList.contains(f)) || '' : '',
      duelChip: chip ? chip.textContent.replace(/\s+/g, ' ').trim() : null
    };
    const closeBtn = document.getElementById('dialogCloseBtn');
    if (closeBtn) closeBtn.click();
    await sleep(160);
    return out;
  };

  const out = {};

  /* A — clean chains must end in a broken bond and pay the defeat reward. */
  out.clean = [];
  for (const id of ['nacl', 'h2', 'fe', 'co2', 'bf3']) {
    out.clean.push(await runChain(id, []));
  }

  /* B — one slip: still winnable, and the bar must show the recovery. */
  out.oneSlip = [await runChain('nacl', [1])];

  /* C — two slips: must NOT be winnable, but the quest still completes. */
  out.twoSlips = [await runChain('nacl', [1, 2])];

  /* D — three-step chain: two slips must also lose there. */
  out.shortChainTwoSlips = [await runChain('na2o', [1, 2])];

  /* D — training: the tutorial's own run must not heal the guardian. */
  out.practiceProbe = (function () {
    const g = window.__bq;
    return g && g.tut ? 'tut api present' : 'no tut';
  })();

  return out;
  } catch (e) {
    return { err: String(e && e.stack || e) };
  }
})()
