(async () => {
  try {
    const sleep = ms => new Promise(r => setTimeout(r, ms));
    const txt = el => (el ? (el.textContent || '').replace(/\s+/g, ' ').trim() : '');
    const hasCJK = s => /[\u4e00-\u9fff]/.test(s || '');

    for (let i = 0; i < 200 && !(window.__bq && window.__bq.tut); i++) await sleep(100);
    const B = window.__bq;
    if (!B) return { err: 'no __bq' };
    const startBtn = document.getElementById('startBtn');
    if (startBtn) startBtn.click();
    await sleep(2400);
    if (B.tut.step() >= 1 && B.tut.step() < 6) { B.tut.skip(true); await sleep(900); }

    const out = {};
    const problems = [];

    /* ---- 1. waypoints follow the language toggle ------------------------ */
    const wpChecks = {};
    for (const lang of ['en', 'zh']) {
      if ((lang === 'zh') !== B.toggleLanguage ? null : null) { }
      const isZh = document.documentElement.lang === 'zh' || document.body.classList.contains('lang-zh');
      const wantZh = lang === 'zh';
      if (isZh !== wantZh) { B.toggleLanguage(); await sleep(220); }
      B.wp.open();
      await sleep(320);
      const rows = Array.from(document.querySelectorAll('#wpList .wpRow'));
      const names = rows.map(r => txt(r.querySelector('.wpName')));
      const subs = rows.map(r => txt(r.querySelector('.wpSub')));
      const btns = rows.map(r => txt(r.querySelector('button')));
      const cjkNames = names.filter(hasCJK).length;
      wpChecks[lang] = {
        rows: rows.length,
        cjkNames,
        cjkSubs: subs.filter(hasCJK).length,
        cjkButtons: btns.filter(hasCJK).length,
        sample: names[0],
        sampleSub: subs[0]
      };
      B.wp.pop ? B.wp.pop() : document.getElementById('wpCloseBtn').click();
      await sleep(220);
    }
    /* The English pass must have no CJK and the Chinese pass must have CJK in
       every row. Anything else means the surface is stuck in one language. */
    if (wpChecks.en.rows && wpChecks.en.cjkNames !== 0) problems.push('waypoint list shows Chinese words in English mode');
    if (wpChecks.en.rows && wpChecks.en.cjkButtons !== 0) problems.push('waypoint buttons not translated to English');
    if (wpChecks.zh.rows && wpChecks.zh.cjkNames !== wpChecks.zh.rows) problems.push('waypoint names not translated to Chinese');
    if (wpChecks.zh.rows && wpChecks.zh.cjkSubs !== wpChecks.zh.rows) problems.push('waypoint subtitles not translated to Chinese');
    if (wpChecks.zh.rows && wpChecks.zh.cjkButtons !== wpChecks.zh.rows) problems.push('waypoint buttons not translated to Chinese');
    out.waypoints = wpChecks;
    if (!wpChecks.en.rows) problems.push('waypoint list did not open');

    /* ---- 2. the review list offers a per-compound entry ---------------- */
    B.review.reset();
    B.review.add('nacl', 'comp');
    B.review.add('nacl', 'bond');
    B.review.add('co2', 'pairs');
    B.review.open();
    await sleep(320);
    const rows = Array.from(document.querySelectorAll('#reviewBody .reviewRow'));
    const perRow = rows.map(r => txt(r.querySelector('.reviewOneBtn')));
    out.reviewList = {
      rows: rows.length,
      perCompoundButtons: perRow.length,
      labels: perRow,
      footerActions: document.querySelectorAll('#reviewActions button').length
    };
    if (perRow.length !== rows.length) problems.push('not every queued compound has its own Practise button');

    /* Press the co2 one: the drill must contain only co2, not the NaCl steps. */
    const btn = rows[1] && rows[1].querySelector('.reviewOneBtn');
    if (btn) {
      btn.click();
      await sleep(360);
      const run = B.review.run();
      const formula = txt(document.querySelector('#reviewBody .reviewAsk, #reviewBody'));
      out.single = {
        items: run ? run.items.length : 0,
        kinds: run ? run.items.map(x => x.kind) : [],
        onlyCo2: run ? run.items.every(x => x.c && x.c.id === 'co2') : false,
        progressPips: document.querySelectorAll('#reviewProgress .reviewPip').length
      };
      if (!out.single.onlyCo2) problems.push('single-compound drill pulled in other compounds');
      if (out.single.items !== 1) problems.push('single-compound drill has ' + out.single.items + ' questions, expected 1');
    } else {
      problems.push('could not find the per-compound button on the second row');
    }
    B.review.close();
    await sleep(220);

    /* ---- 3. the session summary reports the wider picture -------------- */
    if (document.documentElement.lang === 'zh' || document.body.classList.contains('lang-zh')) {
      B.toggleLanguage(); await sleep(200);
    }
    B.showSummary();
    await sleep(420);
    const boxes = Array.from(document.querySelectorAll('#sumStats .statBox'));
    const stats = boxes.map(b => ({ label: txt(b.querySelector('.lbl')), value: txt(b.querySelector('.val')) }));
    const find = re => stats.filter(s => re.test(s.label));
    out.summary = {
      count: stats.length,
      stats,
      index: find(/Compound index/i),
      queued: find(/Queued/i),
      tiny: boxes.filter(b => parseFloat(getComputedStyle(b.querySelector('.lbl')).fontSize) < 17).length
    };
    if (!out.summary.index.length) problems.push('summary does not report the compound index');
    if (!out.summary.queued.length) problems.push('summary does not report the queued misses');
    /* The queued figure has to agree with the store, not with a stale copy. */
    if (out.summary.queued.length) {
      const shown = parseInt(out.summary.queued[0].value, 10);
      const actual = B.review.count();
      out.summary.queuedShown = shown;
      out.summary.queuedActual = actual;
      if (shown !== actual) problems.push('summary says ' + shown + ' queued but the store holds ' + actual);
    }
    if (out.summary.tiny) problems.push(out.summary.tiny + ' summary labels below the 17px floor');
    document.getElementById('sumCloseBtn').click();
    await sleep(200);

    /* ---- 4. the recap must agree with the bar it followed -------------- */
    /* na2o: answer two of three wrong, so the duel survives below 34% but loses.
       The recap used to read its own hard-coded thresholds here. */
    const c = B.COMP.na2o;
    const nd = B.NODES.find(n => n.compound === 'na2o') || { id: 'probe-na2o', compound: 'na2o' };
    const kindOf = () => {
      const s = txt(document.querySelector('.lessonObjective b'));
      if (/electron pairs/i.test(s)) return 'pairs';
      if (/electron/i.test(s)) return 'ebeh';
      /* CONCLUDE is the bond-type step. Missing it made the probe answer the
         bond question with a composition value, which counted as an extra slip
         and made the recap look wrong when it was not. */
      if (/CONCLUDE/i.test(s) || /bond type/i.test(s)) return 'bond';
      if (/COMPARE/i.test(s) || /structure/i.test(s)) return 'structure';
      if (/LOOK/i.test(s)) return 'comp';
      return 'comp';
    };
    const expFor = k => k === 'structure' ? 2 : k === 'comp' ? c.comp : k === 'ebeh' ? c.ebeh : c.bond;
    const pick = (k, right) => {
      const e = expFor(k);
      const opts = Array.from(document.querySelectorAll('#dlgOpts .opt'));
      let t = right ? opts.find(o => Number(o.dataset.v) === e) : opts.find(o => Number(o.dataset.v) !== e && Number(o.dataset.v) !== -1);
      if (!t) t = opts.find(o => Number(o.dataset.v) !== e);
      if (t) t.click();
      return !!t;
    };
    B.openDialog(Object.assign({ pairs: c.pairs }, nd));
    await sleep(420);
    const trail = [];
    for (let step = 0; step < 8; step++) {
      const kind = kindOf();
      const bar = document.getElementById('duelBar');
      const before = {
        hp: txt(document.getElementById('duelHp')),
        state: txt(bar && bar.querySelector('.duelState')),
        phase: bar ? (bar.classList.contains('p2') ? 2 : bar.classList.contains('p1') ? 1 : 0) : null
      };
      const right = step !== 1;
      pick(kind, right);
      await sleep(220);
      /* The recap describes the fight AFTER the last strike, so the after-state
         is what it has to agree with. Comparing with `before` made every
         recap look wrong by exactly one hit. */
      const bar2 = document.getElementById('duelBar');
      const after = {
        hp: txt(document.getElementById('duelHp')),
        state: txt(bar2 && bar2.querySelector('.duelState')),
        phase: bar2 ? (bar2.classList.contains('p2') ? 2 : bar2.classList.contains('p1') ? 1 : 0) : null,
        defeated: !!(bar2 && bar2.classList.contains('defeated'))
      };
      trail.push({ kind, right, before, after });
      const next = document.getElementById('dialogActions') && document.querySelector('#dialogActions .primary');
      if (!next) break;
      const label = txt(next);
      next.click();
      await sleep(260);
      if (/finish/i.test(label)) break;
    }
    const recap = document.querySelector('.duelRecap');
    const recapState = txt(recap && recap.querySelector('.duelRecapHead i'));
    const last = trail.length ? trail[trail.length - 1].after : null;
    const barState = last ? last.state : '';
    /* The recap wording is the bar wording with a "LEFT" prefix. "STILL BONDED"
       is the one that reads differently, so map it rather than string-compare. */
    const recapAsBar = recapState === 'BOND BROKEN' ? 'DEFEATED'
      : recapState === 'STILL BONDED' ? 'FULLY BONDED'
        : recapState.replace(/^LEFT /, '');
    out.recapAgreement = {
      trail,
      recapState,
      recapAsBar,
      lastBarState: barState,
      lastBarHp: last ? last.hp : '',
      lastDefeated: last ? last.defeated : null,
      agree: !recap ? null : (recapAsBar === barState)
    };
    if (out.recapAgreement.agree === false) {
      problems.push('recap says "' + recapState + '" (bar wording "' + recapAsBar + '") but the bar said "' + barState + '"');
    }
    const closeBtn = document.getElementById('dialogCloseBtn');
    if (closeBtn) closeBtn.click();
    await sleep(200);

    out.problems = problems;
    out.ok = problems.length === 0;
    return out;
  } catch (e) {
    return { err: String(e && e.stack || e) };
  }
})()
