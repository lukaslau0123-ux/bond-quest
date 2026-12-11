/* The quest panel, read the way a player reads it.

   The complaint was that the panel was one dense column of text: chapter line,
   title, three lines of description, distance, a step sentence, a button and a
   time budget, all at almost the same size, so nothing told the eye where to
   land. The fix was decoration over information that was already there - a
   portrait for the client, a glyph for the quest type, a chip that names the
   type, and a rule under the header.

   This probe checks the things that make that true rather than the things that
   merely look like it:

   1. the card has art, and the art is not the same picture for every kind of
      stop (a chest must not wear an NPC's face);
   2. the art is decorative, so it must not be announced - and the text it
      replaces must still be present, or the panel got quieter by losing
      information;
   3. every listed row carries a type glyph, and the glyphs differ by type;
   4. the type chip is colour-coded per type, and the colours are the map pins';
   5. the description, distance, "Take me there" and the time budget survive:
      the redesign was allowed to change how the card looks, not what it says;
   6. nothing overflows the panel: a portrait that pushes the button out of the
      band would be a regression dressed as an improvement. */
(async () => {
  const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
  const out = { ok: true, problems: [], checks: {} };
  const bad = (m) => { out.ok = false; out.problems.push(m); };
  const $ = (id) => document.getElementById(id);
  const txt = (id) => { const e = $(id); return e ? (e.textContent || '').replace(/\s+/g, ' ').trim() : ''; };

  try {
    for (let i = 0; i < 200 && !(window.__bq && window.__bq.tut); i++) await sleep(100);
    const B = window.__bq;
    if (!B) return { err: 'no __bq' };

    const start = $('startBtn');
    if (!start) return { err: 'no start button' };
    start.click();
    await sleep(2600);
    if (B.tut && B.tut.skip) B.tut.skip(true);
    await sleep(900);

    /* Motion settles: the HUD entry animation scales the panel by .96 for about
       a second, and a rect measured mid-animation is not the layout. */
    const atRest = () => Array.from(document.querySelectorAll('#questPanel *')).every((el) => {
      const t = getComputedStyle(el).transform;
      return t === 'none' || /^matrix\(1(\.0+)?, 0, 0, 1(\.0+)?, 0, 0(\.0+)?\)$/.test(t);
    });
    for (let i = 0; i < 60 && !atRest(); i++) await sleep(200);
    await sleep(400);

    const art = $('qpArt');
    if (!art) { bad('the objective card has no art block'); return out; }

    /* ---- 1. art exists and matches the kind of stop ---- */
    const artBox = art.getBoundingClientRect();
    out.checks.art = {
      w: Math.round(artBox.width), h: Math.round(artBox.height),
      hasFace: !!art.querySelector('.qiFace'), hasGlyph: !!art.querySelector('.qiGlyph'),
      cls: art.className,
    };
    if (artBox.width < 24 || artBox.height < 24) bad('the art block is ' + Math.round(artBox.width) + 'x' + Math.round(artBox.height) + ', too small to read as a portrait');
    if (!art.querySelector('svg')) bad('the art block is empty');

    /* The art block names its own type, which is what CSS colours it by, so the
       probe reads the type the card believes it is showing rather than asking
       the tracker a second question that could disagree. */
    const typeMatch = /(?:^|\s)t-([a-z]+)/.exec(art.className);
    const type = typeMatch ? typeMatch[1] : null;
    out.checks.trackedType = type;
    if (!type) bad('the art block does not carry a quest type, so nothing can colour it');
    if (type === 'npc' && !art.querySelector('.qiFace')) bad('a named client is tracked but the card shows no portrait');
    if (type && type !== 'npc' && art.querySelector('.qiFace')) bad('a ' + type + ' is tracked but the card shows a person\'s face');

    /* ---- 2. decorative, and nothing lost ---- */
    if (!art.getAttribute('aria-hidden')) bad('the art block is announced to screen readers, so the card reads the portrait aloud');
    const chip = txt('qpChip');
    out.checks.chip = chip;
    if (!chip) bad('the card has no quest-type chip, so the glyph has to be learned');
    if (!txt('qpName')) bad('the card lost its title');
    if (!txt('qpDesc')) bad('the card lost its description');
    if (!txt('qpDist')) bad('the card lost the distance');
    if (!txt('qpEta') || !/min/i.test(txt('qpEta'))) bad('the card lost its time budget');

    /* ---- 3/4. list rows: one glyph each, coloured by type ---- */
    $('qpToggle').click();
    await sleep(500);
    const rows = Array.from(document.querySelectorAll('#qpList .qpItem'));
    out.checks.rows = rows.length;
    if (!rows.length) { bad('the quest list rendered no rows'); return out; }
    const noGlyph = rows.filter((r) => !r.querySelector('.qiIcon svg, .qiIcon .qiTick'));
    if (noGlyph.length) bad(noGlyph.length + ' rows have no type glyph');

    const byType = {};
    rows.forEach((r) => {
      const m = /(?:^|\s)t-([a-z]+)/.exec(r.className);
      const t = m ? m[1] : '?';
      const g = r.querySelector('.qiIcon svg');
      if (!g) return;
      /* A glyph is identified by its geometry, not by its colour, so this still
         means something in greyscale. */
      const shape = Array.from(g.querySelectorAll('path, circle')).map((p) => (p.getAttribute('d') || '') + (p.getAttribute('cx') || '')).join('');
      byType[t] = byType[t] || new Set();
      byType[t].add(shape.slice(0, 60));
      const col = getComputedStyle(r.querySelector('.qiIcon')).color;
      byType[t + ':col'] = byType[t + ':col'] || new Set();
      byType[t + ':col'].add(col);
    });
    const typeKeys = Object.keys(byType).filter((k) => !k.includes(':col'));
    out.checks.glyphShapes = typeKeys.map((k) => k + '=' + byType[k].size).join(' ');
    /* Same type must use one shape; different types must not share one. */
    const shared = typeKeys.filter((k) => byType[k].size !== 1);
    if (shared.length) bad('rows of the same type use different glyphs: ' + shared.join(', '));
    const allShapes = typeKeys.map((k) => [...byType[k]][0]);
    if (typeKeys.length > 1 && new Set(allShapes).size < typeKeys.length) {
      bad('two different quest types share one glyph, so the shape does not tell them apart');
    }
    const colours = typeKeys.map((k) => [...(byType[k + ':col'] || [])][0]).filter(Boolean);
    out.checks.typeColours = typeKeys.map((k, i) => k + '=' + colours[i]).join(' ');
    if (new Set(colours).size < Math.min(3, colours.length)) {
      bad('quest types are not colour-coded: ' + out.checks.typeColours);
    }

    /* ---- 6. the band still holds the card ---- */
    const panel = $('questPanel');
    const pr = panel.getBoundingClientRect();
    const go = $('qpGoBtn').getBoundingClientRect();
    out.checks.panel = { top: Math.round(pr.top), bottom: Math.round(pr.bottom), h: Math.round(pr.height) };
    out.checks.go = { top: Math.round(go.top), bottom: Math.round(go.bottom), h: Math.round(go.height) };
    if (go.bottom > Math.min(pr.bottom, innerHeight) + 1) {
      bad('"Take me there" ends at y=' + Math.round(go.bottom) + ', past the panel band (' + Math.round(pr.bottom) + ')');
    }
    if (go.height < 34) bad('"Take me there" is ' + Math.round(go.height) + 'px tall');
    if (go.width < 120) bad('"Take me there" is only ' + Math.round(go.width) + 'px wide');
    /* "Covers the play area" has to be measured against the play area. This used
       to compare the width to a flat 300 px, which went stale the moment the
       panel was widened to 328 to stop the header's fold button being cut off
       (the reason is recorded at the #questPanel rule). A number picked out of
       the air cannot tell a wide panel that sits clear of the map from a narrow
       one sitting on top of it, so this measures the overlap instead. */
    const overlap = (a, b) => {
      const ox = Math.min(a.right, b.right) - Math.max(a.left, b.left);
      const oy = Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top);
      return (ox > 1 && oy > 1) ? Math.round(ox) + 'x' + Math.round(oy) + 'px' : null;
    };
    const map = $('minimap');
    const mapBox = map && getComputedStyle(map).display !== 'none' ? map.getBoundingClientRect() : null;
    const onMap = mapBox ? overlap(pr, mapBox) : null;
    out.checks.panelWidth = Math.round(pr.width);
    out.checks.panelOverMap = onMap;
    if (onMap) {
      bad('the panel (' + Math.round(pr.width) + 'px wide) overlaps the minimap by ' + onMap);
    }
    /* And it must still leave the play field itself: half the viewport, minus
       the panel, has to remain open in front of the player. */
    const openShare = (innerWidth - pr.right) / innerWidth;
    out.checks.playShare = +openShare.toFixed(3);
    if (openShare < 0.5) {
      bad('the panel leaves only ' + Math.round(openShare * 100) + '% of the width as play area');
    }

    /* The card must not have become taller than it was: this change is about
       hierarchy, and buying it with panel height would cost the play area. The
       budget is what the panel actually has - the header, the toggle, the two
       map buttons and the row list all live in the same 808 px column, so the
       card is measured against the space left over rather than against a number
       picked out of the air. */
    const head = $('questPanel').querySelector('.qpHead').getBoundingClientRect().height;
    const toggle = $('qpToggle').getBoundingClientRect().height;
    const btnRow = $('questPanel').querySelector('.qpBtnRow').getBoundingClientRect().height;
    const spare = pr.height - head - toggle - btnRow;
    out.checks.cardHeight = Math.round(($('qpArt').closest('.qpCur') || pr).getBoundingClientRect().height);
    out.checks.cardBudget = Math.round(spare);
    if (out.checks.cardHeight > spare) {
      bad('the objective card is ' + out.checks.cardHeight + 'px tall but only ' + Math.round(spare) + 'px is left in the panel, so the list is pushed out');
    }
    /* And the chapter line must not have become a paragraph: it is a label. */
    const tagH = $('qpTag').getBoundingClientRect().height;
    const roleH = $('qpRole').getBoundingClientRect().height;
    out.checks.tagHeight = Math.round(tagH);
    out.checks.roleHeight = Math.round(roleH);
    if (tagH > 32) bad('the chapter label is ' + Math.round(tagH) + 'px tall - it has wrapped into a paragraph above the title');
    if (roleH > 32) bad('the place line is ' + Math.round(roleH) + 'px tall - it has wrapped');
    /* Both are single-line labels, so neither may be cut off mid-word either:
       an ellipsis here hides the one thing the line was added to say. */
    const tag = $('qpTag'), role = $('qpRole');
    if (tag.scrollWidth > tag.clientWidth + 1) bad('the chapter label is clipped: "' + tag.textContent + '"');
    if (role.scrollWidth > role.clientWidth + 1) bad('the place line is clipped: "' + role.textContent + '"');
  } catch (e) {
    out.ok = false; out.err = String(e && e.stack || e);
  }
  return out;
})();
