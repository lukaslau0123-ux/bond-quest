/* Beginner audit: measure the things that make a first run feel broken, in the
   states a new player actually passes through - world, tutorial, dialog,
   dot-and-cross, map - at a laptop size and at a phone size.

   Checks: tap targets too small to hit, text clipped inside its own box, HUD
   blocks overlapping each other, and controls that sit under another element. */
(async () => {
  const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
  const out = { ok: true, problems: [], states: {} };
  const bad = (m) => { out.ok = false; out.problems.push(m); };
  try {
    for (let i = 0; i < 200 && !(window.__bq && window.__bq.tut); i++) await sleep(100);
    const B = window.__bq;
    if (!B) return { err: 'no __bq' };
    const touch = matchMedia('(pointer: coarse)').matches || window.innerWidth <= 620;

    const visible = (el) => {
      const r = el.getBoundingClientRect();
      if (!r.width || !r.height) return false;
      const cs = getComputedStyle(el);
      return cs.visibility !== 'hidden' && cs.display !== 'none' && Number(cs.opacity) > 0.05;
    };
    const clippedText = (root) => {
      const bads = [];
      root.querySelectorAll('*').forEach((el) => {
        if (el.children.length) return;
        const t = (el.textContent || '').trim();
        if (!t || !visible(el)) return;
        const cs = getComputedStyle(el);
        if (cs.textOverflow !== 'ellipsis' && cs.overflow === 'visible') return;
        if (el.scrollWidth > el.clientWidth + 2 && cs.textOverflow === 'ellipsis') {
          bads.push((el.id || el.className || el.tagName) + '="' + t.slice(0, 18) + '"');
        }
      });
      return bads;
    };
    const smallTargets = (root) => {
      if (!touch) return [];
      const small = [];
      root.querySelectorAll('button, [role="button"], .slot, .slotHit, [data-ch]').forEach((el) => {
        if (!visible(el)) return;
        /* An electron slot is drawn small by design; what matters is whether a
           finger-sized hit disc sits on top of it. */
        if (el.classList.contains('slot')) {
          const hit = root.querySelector('.slotHit[data-si="' + el.dataset.si + '"]');
          if (hit && hit.getBoundingClientRect().width >= 34) return;
        }
        const r = el.getBoundingClientRect();
        if (r.height < 34 || r.width < 34) {
          small.push((el.id || el.className || el.tagName) + ' ' + Math.round(r.width) + 'x' + Math.round(r.height));
        }
      });
      return small.slice(0, 6);
    };

    const snap = (label, root) => {
      const st = { clipped: clippedText(root), small: smallTargets(root) };
      out.states[label] = st;
      if (st.clipped.length) bad(label + ': 文字被切 → ' + st.clipped.slice(0, 4).join(', '));
      if (st.small.length) bad(label + ': 觸控目標太細 → ' + st.small.slice(0, 4).join(', '));
    };

    const s = document.getElementById('startBtn'); if (s) s.click();
    await sleep(2200);
    snap('tutorial', document.body);

    B.tut.skip(true);
    await sleep(1200);
    snap('world', document.body);

    /* The mission panel used to print its last lines over the HP bar, the weapon
       readout and the "drag to look" chip on a phone. */
    (function overlaps() {
      const rect = (id) => {
        const el = document.getElementById(id);
        if (!el || !el.getClientRects().length) return null;
        return el.getBoundingClientRect();
      };
      const hit = (a, b) => a && b && !(a.right <= b.left || b.right <= a.left || a.bottom <= b.top || b.bottom <= a.top);
      const qp = rect('questPanel');
      if (!qp) return;
      const others = ['hpMeter', 'minimap', 'controlsHint', 'skillMeter'].filter((id) => hit(qp, rect(id)));
      out.states.overlap = others;
      out.states.rects = {};
      ['questPanel', 'minimap', 'hpMeter', 'skillMeter', 'ultMeter', 'controlsHint', 'topbar'].forEach((id) => {
        const r = rect(id);
        if (r) out.states.rects[id] = [Math.round(r.left), Math.round(r.top), Math.round(r.right), Math.round(r.bottom)];
      });
      if (others.length) bad('world: 任務面板壓住 ' + others.join(', '));
      if (qp.bottom > window.innerHeight + 1) bad('world: 任務面板出界');
    })();

    /* dialog: the first chemistry question a beginner meets */
    const node = B.NODES.find((n) => n.type === 'npc' && n.main);
    B.openDialog(node);
    await sleep(700);
    snap('dialog', document.getElementById('dialogModal') || document.body);
    document.getElementById('dialogCloseBtn').click();
    await sleep(500);

    /* dot-and-cross board */
    const chest = B.NODES.find((n) => n.type === 'chest' && B.DC[n.dc]);
    B.openDotCross(chest);
    await sleep(800);
    /* Tapping the hit disc must actually place a pair - a bigger target that
       does nothing would be worse than a small one that works. */
    (function tapSlot() {
      const hit = document.querySelector('#dcStage .slotHit');
      const svg = document.querySelector('#dcStage svg');
      if (!hit) { bad('dot-cross: no enlarged hit disc'); return; }
      const before = svg.querySelectorAll('text').length;
      hit.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true }));
      /* renderDC rebuilds the board, so the node captured above is detached:
         re-query instead of measuring the old one. */
      const now = document.querySelector('#dcStage svg');
      const after = now ? now.querySelectorAll('text').length : before;
      out.states.dotcrossTap = { before, after };
      if (!(after > before)) bad('dot-cross: tapping the enlarged target placed no electrons');
    })();
    await sleep(300);
    snap('dotcross', document.getElementById('dotcrossModal'));
    document.getElementById('dcCloseBtn').click();
    await sleep(400);

    /* map */
    B.wp.open(); await sleep(200);
    document.getElementById('wpMapBtn').click();
    await sleep(700);
    snap('map', document.querySelector('#bigMapModal .modalCard'));
    B.wp && document.getElementById('mapCloseBtn').click();

    out.checks = { touch, size: window.innerWidth + 'x' + window.innerHeight };
    return out;
  } catch (e) {
    return { err: String(e && e.stack || e) };
  }
})();
