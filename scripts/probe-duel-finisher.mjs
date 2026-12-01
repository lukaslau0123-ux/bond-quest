(async () => {
  try {
    /* The finisher badge only earns its place if a player can SEE it before
       answering. A bar that reads the same on the last question as on the first
       has no rhythm, and a "one clean answer ends it" promise that appears only
       in the post-answer report arrives after the decision. This parks the fight
       on its last question and reads the bar as it is at that moment. */
    const sleep = ms => new Promise(r => setTimeout(r, ms));
    let B = null;
    for (let i = 0; i < 200 && !(window.__bq && window.__bq.tut); i++) await sleep(100);
    B = window.__bq;
    if (!B) return { err: 'no __bq' };
    /* Dismiss the title screen first. Without this the dialog still renders and
       still measures, so the probe would pass while every screenshot showed the
       start screen - measurements fine, visual check worthless. */
    for (let i = 0; i < 60 && !document.getElementById('startBtn'); i++) await sleep(100);
    const sb = document.getElementById('startBtn');
    if (sb) { sb.click(); await sleep(2400); }
    if (B.tut.step() >= 1 && B.tut.step() < 6) { B.tut.skip(true); await sleep(700); }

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
    const expectedFor = (c, k) => ({ comp: c.comp, ebeh: c.ebeh, bond: c.bond, structure: 2 })[k];
    const answer = async (c, k) => {
      if (k === 'pairs') {
        const lo = document.getElementById('pairLone'), bo = document.getElementById('pairBond');
        if (!lo || !bo) return false;
        lo.value = String(c.pairs.lone); bo.value = String(c.pairs.bond);
        lo.dispatchEvent(new Event('input', { bubbles: true }));
        bo.dispatchEvent(new Event('input', { bubbles: true }));
        await sleep(80);
        const go = document.getElementById('pairGo');
        if (!go) return false;
        go.click();
      } else {
        const exp = expectedFor(c, k);
        const btn = Array.from(document.querySelectorAll('#dlgOpts .opt')).find(b => Number(b.dataset.v) === exp);
        if (!btn) return false;
        btn.click();
      }
      await sleep(420);
      return true;
    };
    const advance = async () => {
      const b = document.querySelector('#dialogActions .primary');
      if (!b) return false;
      b.click(); await sleep(440); return true;
    };

    const c = B.COMP.nacl;
    const nd = (B.NODES || []).find(n => n.compound === 'nacl');
    B.openDialog(Object.assign({ pairs: c.pairs }, nd || { id: 'p', compound: 'nacl', en: c.f, zh: c.zh }));
    await sleep(380);

    /* Walk to the LAST question without answering it. */
    const seen = [];
    for (let i = 0; i < 6; i++) {
      const k = kindOf();
      if (!k || k === '?') break;
      const total = (function () {
        const el = document.querySelector('.lessonObjective span');
        const m = el ? /(\d+)\s*\/\s*(\d+)/.exec(el.textContent) : null;
        return m ? { n: Number(m[1]), total: Number(m[2]) } : { n: 0, total: 0 };
      })();
      const bar = document.getElementById('duelBar');
      const shot = {
        step: total.n + '/' + total.total,
        fin: bar ? bar.classList.contains('fin') : null,
        badge: bar ? !!bar.querySelector('.duelFin') : null,
        state: bar ? (bar.querySelector('.duelState') || {}).textContent : '',
        phase: bar ? ['p0', 'p1', 'p2'].find(x => bar.classList.contains(x)) : ''
      };
      seen.push(shot);
      if (total.n >= total.total) {
        /* this is the last one — measure and stop */
        const r = bar.getBoundingClientRect();
        const badgeEl = bar.querySelector('.duelFin');
        const br = badgeEl ? badgeEl.getBoundingClientRect() : null;
        const cs = badgeEl ? getComputedStyle(badgeEl) : null;
        var lastShot = {
          bar: { t: Math.round(r.top), b: Math.round(r.bottom), h: Math.round(r.height) },
          badge: br ? { w: Math.round(br.width), h: Math.round(br.height), text: badgeEl.textContent } : null,
          badgeFont: cs ? cs.fontSize : null,
          badgeInView: br ? (br.top >= 0 && br.bottom <= innerHeight && br.left >= 0 && br.right <= innerWidth) : false
        };
        break;
      }
      if (!(await answer(c, k))) break;
      if (!(await advance())) break;
    }
    const closeBtn = document.getElementById('dialogCloseBtn');
    /* `#keep` leaves the fight on screen so a screenshot captures the last
       question rather than the world behind it. */
    if (closeBtn && location.hash !== '#keep') closeBtn.click();
    await sleep(300);

    const problems = [];
    const need = (cond, msg) => { if (!cond) problems.push(msg); };
    const last = seen[seen.length - 1] || {};
    need(last.fin === true, '最後一題冇 fin class');
    need(last.badge === true, '最後一題冇 FINISH IT 徽章');
    need(seen.slice(0, -1).every(s => s.fin === false && s.badge === false), '前面題目提早宣告終結');
    need(seen.some(s => s.phase === 'p1' || s.phase === 'p2'), '全程冇出現過階段變化');
    return {
      seen: seen,
      lastShot: typeof lastShot !== 'undefined' ? lastShot : null,
      problems: problems,
      ok: problems.length === 0
    };
  } catch (e) { return { err: String((e && e.stack) || e) }; }
})()
