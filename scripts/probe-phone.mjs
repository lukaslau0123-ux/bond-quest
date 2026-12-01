/* Item 4, measurement corrected.
   Two false positives in the first version of this probe, both worth stating
   because they would otherwise hide real problems behind noise:
     1. Glyph ink overflowing its line box (‹ ▤ ›) was counted as "clipped
        text". It is not: with overflow visible the character simply draws
        outside its box, which is fine and normal for punctuation-like glyphs.
        A label is only clipped when an ancestor actually hides the overflow.
     2. Dialogs were measured during the .94 card-in animation, so a 45 px
        button read as 42.3 px. Everything is now measured after animations
        settle.
   What it still refuses to accept: a target under 44 px, a label cut off by a
   real overflow:hidden, HUD overlap, or a panel that does not fit. */
const out = { ok: false, problems: [], checks: {} };
const sleep = ms => new Promise(r => setTimeout(r, ms));

(async () => {
  for (let i = 0; i < 400 && !(window.__bq && window.__bq.tut); i++) await sleep(100);
  const B = window.__bq;
  if (!B) { out.problems.push('game never booted'); return out; }
  const startBtn = document.getElementById('startBtn');
  if (startBtn) startBtn.click();
  await sleep(2600);
  if (B.tut && B.tut.skip) B.tut.skip(true);

  /* MOTION_SETTLE — measure the layout, not a transition frame. The entry
     animations scale the HUD by .96 for about a second, which made a 45 px
     button read as 42.3 px and a correct build look broken. Wait until no
     measured element carries a non-identity transform. */
  const atRest = () => Array.from(document.querySelectorAll('#topbar *, #questPanel *, #qpTab, #minimap'))
    .every(el => {
      const t = getComputedStyle(el).transform;
      return t === 'none' || /^matrix\(1(\.0+)?, 0, 0, 1(\.0+)?, 0, 0(\.0+)?\)$/.test(t);
    });
  for (let i = 0; i < 60 && !atRest(); i++) await sleep(200);
  await sleep(400);

  const P = out.checks;
  P.vw = window.innerWidth; P.vh = window.innerHeight;
  const inOpenModal = el => !!el.closest('.modal.show');
  const inClosedModal = el => { const m = el.closest('.modal'); return !!m && !m.classList.contains('show'); };
  const shown = el => {
    if (inClosedModal(el)) return false;
    const cs = getComputedStyle(el);
    if (cs.display === 'none' || cs.visibility === 'hidden' || Number(cs.opacity) === 0) return false;
    const r = el.getBoundingClientRect();
    return r.width > 1 && r.height > 1;
  };
  const name = el => {
    if (el.id) return el.id;
    const cls = typeof el.className === 'string' ? el.className
      : (el.className && el.className.baseVal) || '';   // SVG className is an object
    return (cls.split(' ')[0] || el.tagName.toLowerCase());
  };
  // The chain of ancestors that can actually hide what is inside them.
  const clipper = el => {
    let n = el.parentElement;
    while (n && n !== document.body) {
      const cs = getComputedStyle(n);
      if (/hidden|clip/.test(cs.overflowX + cs.overflowY)) return name(n);
      n = n.parentElement;
    }
    return null;
  };

  /* ---- 1. text a person cannot read, i.e. ink that lands outside a box that
     hides overflow ----
     Runs twice: once on the world HUD, and again with a modal open. The first
     version of this probe only scanned the HUD, so it missed "Next question"
     being rendered as "Next questio" inside the dialogue - the primary action
     of the whole lesson, cut off. A scan that skips the modal is not a scan.
     The second version over-corrected and reported two false positives, so the
     rule is now stated precisely: ink is only lost when it leaves the box of an
     ancestor whose overflow is hidden. An element's own scrollWidth exceeding
     its clientWidth means nothing on its own - a glyph may paint a few pixels
     outside its line box and still be perfectly readable, as long as every
     ancestor lets it through. */
  const scanClipped = () => {
    const found = [];
    document.querySelectorAll('body *').forEach(el => {
      if (!shown(el)) return;
      if (el.children.length) return;
      const t = (el.textContent || '').trim();
      if (!t) return;
      const cs = getComputedStyle(el);
      if (/auto|scroll/.test(cs.overflowX + cs.overflowY)) return;
      const ownClip = /hidden|clip/.test(cs.overflowX + cs.overflowY);

      // Measure the ink of the text itself, not the padding box: a Range over
      // the text node reports where the glyphs actually land.
      const rg = document.createRange();
      rg.selectNodeContents(el);
      const ink = rg.getBoundingClientRect();
      if (!ink.width && !ink.height) return;

      if (ownClip) {
        const box = el.getBoundingClientRect();
        const lostX = ink.right > box.right + 3 || ink.left < box.left - 3;
        const lostY = ink.bottom > box.bottom + 3 || ink.top < box.top - 3;
        if (lostX || lostY) found.push(name(el) + (lostX ? ' x' : '') + (lostY ? ' y' : '') + ' [' + t.slice(0, 24) + ']');
        return;
      }

      // Overflow visible: walk out until something clips. A scroll container
      // that clips is fine - its content is reachable by scrolling, so stop.
      let n = el.parentElement;
      while (n && n !== document.body) {
        const acs = getComputedStyle(n);
        if (/auto|scroll/.test(acs.overflowX + acs.overflowY)) return;
        const clipX = /hidden|clip/.test(acs.overflowX);
        const clipY = /hidden|clip/.test(acs.overflowY);
        if (clipX || clipY) {
          const ar = n.getBoundingClientRect();
          const lostX = clipX && (ink.right > ar.right + 3 || ink.left < ar.left - 3);
          const lostY = clipY && (ink.bottom > ar.bottom + 3 || ink.top < ar.top - 3);
          if (lostX || lostY) found.push(name(el) + ' 被 ' + name(n) + ' 截住[' + t.slice(0, 24) + ']');
          return;
        }
        n = n.parentElement;
      }
    });
    return found;
  };

  const clipped = scanClipped();
  P.clipped = clipped.slice(0, 8);
  P.clippedCount = clipped.length;
  if (clipped.length) out.problems.push('真正被截斷的文字 ' + clipped.length + ' 處: ' + clipped.slice(0, 6).join(' | '));

  /* Every leaf inside an open modal, measured for horizontal clipping with
     overflow-wrap honoured - a button whose label wraps is fine, one whose
     label is eaten by the row is not. */
  const modalLabelClipped = () => {
    const bad = [];
    document.querySelectorAll('.modal.show button, .modal.show .opt, .modal.show .qpGo').forEach(el => {
      if (!shown(el)) return;
      const cs = getComputedStyle(el);
      if (cs.overflow === 'visible' && el.scrollWidth <= el.clientWidth + 3) return;
      if (el.scrollWidth > el.clientWidth + 3) {
        bad.push(name(el) + ' "' + (el.textContent || '').trim().slice(0, 18) + '" '
          + el.clientWidth + '<' + el.scrollWidth);
      }
    });
    return bad;
  };

  /* ---- 2. touch targets: 44 px, measured at rest ----
     The 44 px floor is a fingertip rule. On a desktop the same control is
     driven by a mouse, where a 34 px glyph is comfortable and shrinking the
     bar to satisfy a phone rule would cost desktop density for nothing. So
     the floor applies to the phone viewport, which is what it protects. */
  const touchSized = window.innerWidth <= 620;
  const small = [];
  document.querySelectorAll('button, [role="button"], a[href], .qpTab, .slot').forEach(el => {
    if (!shown(el)) return;
    if (el.disabled) return;
    const r = el.getBoundingClientRect();
    if (r.width < 44 && r.height < 44) small.push(name(el) + ' ' + Math.round(r.width) + 'x' + Math.round(r.height));
  });
  P.smallTargets = small.slice(0, 10);
  P.smallTargetCount = small.length;
  P.touchSized = touchSized;
  if (touchSized && small.length) {
    out.problems.push('觸控目標細過 44x44 ' + small.length + ' 個: ' + small.slice(0, 6).join(' | '));
  }

  /* ---- 3. HUD overlap / off-screen ----
     The first version of this list used invented ids (qpPanel, hpBar, timerPill)
     that do not exist, so it compared two boxes and always passed. These are the
     real ones, and an element scrolled out of its panel is excluded: it is not
     on screen, so it cannot overlap anything. */
  const hudIds = ['questPanel', 'qpTab', 'minimap', 'hpMeter', 'ultMeter', 'skillMeter', 'lockHint', 'bigHint', 'topbar'];
  const onScreen = el => {
    const r = el.getBoundingClientRect();
    if (r.bottom <= 0 || r.top >= window.innerHeight) return false;
    if (r.right <= 0 || r.left >= window.innerWidth) return false;
    // Clipped away by a scrolling ancestor?
    let n = el.parentElement;
    while (n && n !== document.body) {
      const cs = getComputedStyle(n);
      if (/auto|scroll/.test(cs.overflowX + cs.overflowY)) {
        const ar = n.getBoundingClientRect();
        const vis = Math.min(r.bottom, ar.bottom) - Math.max(r.top, ar.top);
        if (vis < 6) return false;   // scrolled out of view
      }
      if (/hidden|clip/.test(cs.overflowX + cs.overflowY)) {
        const ar = n.getBoundingClientRect();
        const ox = Math.min(r.right, ar.right) - Math.max(r.left, ar.left);
        const oy = Math.min(r.bottom, ar.bottom) - Math.max(r.top, ar.top);
        if (ox < 6 || oy < 6) return false;
      }
      n = n.parentElement;
    }
    return true;
  };
  const boxes = hudIds.map(i => document.getElementById(i)).filter(Boolean).filter(shown).filter(onScreen)
    .map(el => ({ id: name(el), r: el.getBoundingClientRect() }));
  const overlaps = [];
  for (let i = 0; i < boxes.length; i++) {
    for (let j = i + 1; j < boxes.length; j++) {
      if (boxes[i].id === 'topbar' || boxes[j].id === 'topbar') continue;  // contains the others
      if ((boxes[i].id === 'questPanel' && boxes[j].id === 'qpTab')
        || (boxes[i].id === 'qpTab' && boxes[j].id === 'questPanel')) continue;  // the tab is its handle
      const a = boxes[i].r, b = boxes[j].r;
      const ox = Math.min(a.right, b.right) - Math.max(a.left, b.left);
      const oy = Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top);
      if (ox > 6 && oy > 6) overlaps.push(boxes[i].id + '×' + boxes[j].id + ' ' + Math.round(ox) + 'x' + Math.round(oy));
    }
  }
  P.hudCount = boxes.length;
  P.hudOverlaps = overlaps;
  if (overlaps.length) out.problems.push('HUD 重疊: ' + overlaps.join(' | '));
  const off = boxes.filter(b => b.r.left < -1 || b.r.right > window.innerWidth + 1
    || b.r.top < -1 || b.r.bottom > window.innerHeight + 1)
    .map(b => b.id + ' [' + Math.round(b.r.left) + ',' + Math.round(b.r.top) + ',' + Math.round(b.r.right) + ',' + Math.round(b.r.bottom) + ']');
  P.hudOffscreen = off;
  if (off.length) out.problems.push('HUD 出咗畫面: ' + off.join(' | '));

  /* ---- 4. the two panels a beginner meets ---- */
  const audit = tag => {
    const m = document.querySelector('.modal.show');
    if (!m) return { tag: tag, missing: true };
    const card = m.querySelector('.modalCard');
    const r = card.getBoundingClientRect();
    const bad = [];
    if (r.left < -1 || r.right > window.innerWidth + 1) bad.push('cardX');
    if (r.top < -1 || r.bottom > window.innerHeight + 1) bad.push('cardY');
    const bodyEl = m.querySelector('.modalBody');
    const bodyH = bodyEl ? Math.round(bodyEl.getBoundingClientRect().height) : 0;
    if (bodyEl && bodyH < 90) bad.push('bodyH=' + bodyH);
    const foot = m.querySelector('.modalFoot');
    const small = [];
    m.querySelectorAll('.modalFoot button, .opt, #dcToolbar button').forEach(el => {
      if (!shown(el)) return;
      const q = el.getBoundingClientRect();
      if (q.width < 44 && q.height < 44) small.push(name(el) + ' ' + Math.round(q.width) + 'x' + Math.round(q.height));
    });
    if (small.length) bad.push('細掣 ' + small.join(','));
    const cs = getComputedStyle(card);
    /* The card is deliberately overflow:hidden with a scrolling .modalBody
       inside it - that is the panel structure, not a defect. Content is only
       unreachable when the card clips AND nothing inside it can scroll. */
    if (/hidden|clip/.test(cs.overflowY) && card.scrollHeight > card.clientHeight + 2) {
      const scroller = Array.from(card.querySelectorAll('*')).some(el => {
        const s = getComputedStyle(el);
        return /auto|scroll/.test(s.overflowY) && el.scrollHeight > el.clientHeight + 2;
      });
      if (!scroller) bad.push('card 截住內容又冇可捲動區');
    }
    return { tag: tag, card: Math.round(r.width) + 'x' + Math.round(r.height), bodyH: bodyH, bad: bad };
  };

  B.openDialog(B.NODES.filter(n => n.compound === 'nacl')[0]);
  await sleep(1200);
  P.dialog = audit('dialog');
  if (P.dialog.bad && P.dialog.bad.length) out.problems.push('對話面板: ' + P.dialog.bad.join(','));
  P.dialogLabels = modalLabelClipped();
  if (P.dialogLabels.length) out.problems.push('對話按鈕文字被切: ' + P.dialogLabels.join(' | '));
  const dlgClip = scanClipped();
  if (dlgClip.length) out.problems.push('對話面板內截斷: ' + dlgClip.slice(0, 4).join(' | '));
  document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
  await sleep(600);

  B.openDotCross(B.NODES.filter(n => n.dc === 'dc-nacl')[0]);
  await sleep(1200);
  P.dotcross = audit('dotcross');
  if (P.dotcross.bad && P.dotcross.bad.length) out.problems.push('點叉圖面板: ' + P.dotcross.bad.join(','));
  P.dcLabels = modalLabelClipped();
  if (P.dcLabels.length) out.problems.push('點叉圖按鈕文字被切: ' + P.dcLabels.join(' | '));
  const dcClip = scanClipped();
  if (dcClip.length) out.problems.push('點叉圖面板內截斷: ' + dcClip.slice(0, 4).join(' | '));
  const led = document.getElementById('dcLedger');
  P.ledgerH = led ? Math.round(led.getBoundingClientRect().height) : 0;
  document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
  await sleep(400);

  out.ok = out.problems.length === 0;
  return out;
})();
