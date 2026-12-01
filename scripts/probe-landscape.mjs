/* Verify the landscape band after the CSS fix, and stop measuring panels during
   their entrance animation - the earlier run reported "card: null" simply
   because .modalCard animates opacity 0 -> 1 over 500 ms. */
(async () => {
  const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
  const settled = async (el, ms) => {
    const until = Date.now() + (ms || 2600);
    while (Date.now() < until) {
      if (el) {
        const cs = getComputedStyle(el);
        if (cs.visibility !== 'hidden' && Number(cs.opacity) > 0.9 && el.getClientRects().length) return true;
      }
      await sleep(80);
    }
    return false;
  };
  try {
    for (let i = 0; i < 200 && !(window.__bq && window.__bq.tut); i++) await sleep(100);
    if (!(window.__bq && window.__bq.tut)) return { err: 'no __bq' };
    const B = window.__bq;
    const W = window.__world;

    const s = document.getElementById('startBtn');
    if (s) s.click();
    await sleep(2400);
    if (B.tut.step() >= 1 && B.tut.step() < 6) { B.tut.skip(true); await sleep(900); }

    const box = (el) => {
      if (!el) return null;
      const cs = getComputedStyle(el);
      if (cs.display === 'none' || cs.visibility === 'hidden' || Number(cs.opacity) < 0.05) return null;
      const r = el.getBoundingClientRect();
      if (r.width < 2 || r.height < 2) return null;
      return { t: Math.round(r.top), b: Math.round(r.bottom), l: Math.round(r.left), r: Math.round(r.right), h: Math.round(r.height), w: Math.round(r.width) };
    };
    /* Layout does not depend on opacity. A .modalCard fades in over 500 ms, and
       treating "still translucent" as "no box" made this probe report the two
       new panels as unmeasurable on some runs and fine on others - the same
       element, the same layout, a different moment in the entrance animation. */
    const layoutBox = (el) => {
      if (!el) return null;
      const cs = getComputedStyle(el);
      if (cs.display === 'none') return null;
      const r = el.getBoundingClientRect();
      if (r.width < 2 || r.height < 2) return null;
      return { t: Math.round(r.top), b: Math.round(r.bottom), l: Math.round(r.left), r: Math.round(r.right), h: Math.round(r.height), w: Math.round(r.width), op: Math.round(Number(cs.opacity) * 100) / 100 };
    };
    const hit = (a, b) => {
      if (!a || !b) return 0;
      const ox = Math.min(a.r, b.r) - Math.max(a.l, b.l);
      const oy = Math.min(a.b, b.b) - Math.max(a.t, b.t);
      return ox > 2 && oy > 2 ? Math.min(ox, oy) : 0;
    };
    const tiny = (root) => {
      if (!root) return [];
      const out = [];
      const walk = (n) => {
        if (n.nodeType !== 1) return;
        const kids = n.children;
        if (!kids.length && (n.textContent || '').trim()) {
          const fs = parseFloat(getComputedStyle(n).fontSize);
          if (fs > 0 && fs < 17) out.push({ t: (n.textContent || '').trim().slice(0, 20), fs: Math.round(fs * 10) / 10 });
        }
        for (let i = 0; i < kids.length; i++) walk(kids[i]);
      };
      walk(root);
      return out;
    };

    const out = { vw: innerWidth, vh: innerHeight, banner: [], review: {}, index: {}, zone: {}, dialog: {}, problems: [] };
    const WATCH = ['hpMeter', 'skillMeter', 'ultMeter', 'minimap', 'questPanel', 'topbar', 'stickBase', 'touchRight', 'lockHint', 'controlsHint'];

    for (let step = 1; step <= 5; step++) {
      B.tut.show(step);
      await settled(document.getElementById('bigHint'), 1600);
      await sleep(220);
      const bh = box(document.getElementById('bigHint'));
      const row = { step, h: bh ? bh.h : 0, inView: !!(bh && bh.t >= 0 && bh.b <= innerHeight), clashes: [], tiny: tiny(document.getElementById('bigHint')) };
      for (let i = 0; i < WATCH.length; i++) {
        const px = hit(bh, box(document.getElementById(WATCH[i])));
        if (px) row.clashes.push({ with: WATCH[i], px: Math.round(px) });
      }
      if (!bh) out.problems.push('step ' + step + ': banner has no box');
      else if (!row.inView) out.problems.push('step ' + step + ': banner ' + bh.t + '-' + bh.b + ' leaves a ' + innerHeight + 'px viewport');
      if (row.clashes.length) out.problems.push('step ' + step + ': banner hits ' + row.clashes.map(c => c.with + ' ' + c.px).join(', '));
      if (row.tiny.length) out.problems.push('step ' + step + ': text under 17px ' + JSON.stringify(row.tiny.slice(0, 3)));
      out.banner.push(row);
    }
    B.tut.hide();
    await sleep(500);

    B.review.add('nacl', 'comp');
    B.review.open();
    await settled(document.querySelector('#reviewModal .modalCard'), 2600);
    await sleep(300);
    const rvClose = box(document.getElementById('reviewCloseBtn'));
    const rvCard = layoutBox(document.querySelector('#reviewModal .modalCard'));
    const rvBody = document.getElementById('reviewBody');
    out.review = {
      card: rvCard,
      cardInView: !!(rvCard && rvCard.t >= 0 && rvCard.b <= innerHeight + 2),
      closeInView: !!(rvClose && rvClose.t >= 0 && rvClose.b <= innerHeight + 2),
      bodyScrolls: !!rvBody && rvBody.scrollHeight > rvBody.clientHeight + 4,
      tiny: tiny(document.getElementById('reviewModal'))
    };
    if (!out.review.closeInView) out.problems.push('review: Close is outside the viewport');
    if (out.review.tiny.length) out.problems.push('review: text under 17px');
    B.review.close();
    await sleep(400);

    B.index.open();
    await settled(document.querySelector('#indexModal .modalCard'), 2600);
    await sleep(300);
    const ixClose = box(document.getElementById('indexCloseBtn'));
    const ixCard = layoutBox(document.querySelector('#indexModal .modalCard'));
    out.index = {
      card: ixCard,
      cardInView: !!(ixCard && ixCard.t >= 0 && ixCard.b <= innerHeight + 2),
      closeInView: !!(ixClose && ixClose.t >= 0 && ixClose.b <= innerHeight + 2),
      tabs: document.querySelectorAll('#indexTabs .indexTab').length,
      rows: document.querySelectorAll('#indexBody .indexRow').length,
      tiny: tiny(document.getElementById('indexModal'))
    };
    if (!out.index.closeInView) out.problems.push('index: Close is outside the viewport');
    if (out.index.tabs < 4) out.problems.push('index: only ' + out.index.tabs + ' tabs');
    B.index.close();
    await sleep(400);

    if (W) { W.teleportTo(-40, -40); await sleep(300); }
    B.zone.reset();
    B.zone.card('A', true);
    await settled(document.getElementById('zoneCard'), 3000);
    await sleep(400);
    const zc = box(document.getElementById('zoneCard'));
    const zcClash = WATCH.map((id) => ({ with: id, px: hit(zc, box(document.getElementById(id))) })).filter(x => x.px > 0);
    out.zone = {
      card: zc,
      inView: !!(zc && zc.t >= 0 && zc.b <= innerHeight + 2),
      clashes: zcClash,
      tiny: tiny(document.getElementById('zoneCard'))
    };
    if (!out.zone.inView) out.problems.push('zone: card ' + (zc ? zc.t + '-' + zc.b : 'missing') + ' leaves the viewport');
    if (zcClash.length) out.problems.push('zone: card hits ' + zcClash.map(c => c.with + ' ' + c.px).join(', '));
    if (out.zone.tiny.length) out.problems.push('zone: text under 17px');

    const nd = B.NODES.find(n => n.compound === 'nacl') || { id: 'probe-nacl', compound: 'nacl', en: 'NaCl', zh: '氯化鈉' };
    B.openDialog(Object.assign({ pairs: B.COMP.nacl.pairs }, nd));
    await settled(document.querySelector('#dialogModal .modalCard'), 2600);
    await sleep(400);
    const dBody = document.getElementById('dialogBody');
    const dClose = box(document.getElementById('dialogCloseBtn'));
    out.dialog = {
      bodyClientH: dBody ? dBody.clientHeight : 0,
      closeInView: !!(dClose && dClose.t >= 0 && dClose.b <= innerHeight + 2),
      tiny: tiny(document.getElementById('dialogModal'))
    };
    if (out.dialog.bodyClientH < 120) out.problems.push('dialog: body only ' + out.dialog.bodyClientH + 'px');
    if (!out.dialog.closeInView) out.problems.push('dialog: Close is outside the viewport');
    document.getElementById('dialogCloseBtn').click();
    await sleep(400);

    /* Escape must close the two panels added last. */
    B.index.open();
    await sleep(400);
    window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
    await sleep(500);
    const escIndex = { stillOpen: document.getElementById('indexModal').classList.contains('show'), paused: B.getState().paused };
    if (escIndex.stillOpen) out.problems.push('Escape does not close the index panel');
    if (escIndex.paused) out.problems.push('Escape leaves the world paused after the index panel');
    B.review.open();
    await sleep(400);
    window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
    await sleep(500);
    const escReview = { stillOpen: document.getElementById('reviewModal').classList.contains('show'), paused: B.getState().paused };
    if (escReview.stillOpen) out.problems.push('Escape does not close the review panel');
    if (escReview.paused) out.problems.push('Escape leaves the world paused after the review panel');
    out.escape = { index: escIndex, review: escReview };

    out.ok = out.problems.length === 0;
    return out;
  } catch (e) { return { err: String((e && e.stack) || e) }; }
})()
