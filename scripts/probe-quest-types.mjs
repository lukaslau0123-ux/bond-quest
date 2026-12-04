/* Walk the quest list and photograph the objective card for every kind of stop.

   One screenshot of the first card only proves the NPC branch. The card is
   supposed to change its art, its chip colour and its label per quest type, so
   this probe clicks through one row of each type and records what the card
   became - and returns the measurements so a regression in any branch is
   visible without a human re-taking five pictures. */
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
    $('startBtn').click();
    await sleep(2600);
    if (B.tut && B.tut.skip) B.tut.skip(true);
    await sleep(900);
    $('qpToggle').click();
    await sleep(400);

    const rows = Array.from(document.querySelectorAll('#qpList .qpItem'));
    const seen = {};
    for (const r of rows) {
      const m = /(?:^|\s)t-([a-z]+)/.exec(r.className);
      const t = m ? m[1] : '?';
      if (seen[t]) continue;
      seen[t] = true;
      r.click();
      await sleep(650);
      const art = $('qpArt');
      const chip = $('qpChip');
      const rec = {
        rowType: t,
        artClass: art.className,
        hasFace: !!art.querySelector('.qiFace'),
        hasGlyph: !!art.querySelector('.qiGlyph'),
        chip: chip ? chip.textContent.trim() : '',
        chipColour: chip ? getComputedStyle(chip).color : '',
        tag: txt('qpTag'),
        name: txt('qpName'),
        role: txt('qpRole'),
        tagH: Math.round($('qpTag').getBoundingClientRect().height),
        roleClipped: $('qpRole').scrollWidth > $('qpRole').clientWidth + 1,
        tagClipped: $('qpTag').scrollWidth > $('qpTag').clientWidth + 1,
      };
      out.checks[t] = rec;

      /* The art must match the type the row claimed. */
      const artType = (/t-([a-z]+)/.exec(art.className) || [])[1];
      if (artType !== t) bad(t + ' row selected a card of type ' + artType);
      if (t === 'npc' && !rec.hasFace) bad('npc card shows no portrait');
      if (t !== 'npc' && rec.hasFace) bad(t + ' card shows a portrait, so a chest wears a face');
      if (!rec.hasGlyph && t !== 'npc') bad(t + ' card shows no type glyph');
      if (!rec.chip) bad(t + ' card has no type chip');
      if (rec.tagClipped) bad(t + ' card clips its chapter label: "' + rec.tag + '"');
      if (rec.roleClipped) bad(t + ' card clips its region: "' + rec.role + '"');
      if (rec.tagH > 32) bad(t + ' card wraps its chapter label onto ' + rec.tagH + 'px');
      if (!rec.name) bad(t + ' card lost its title');
    }
    out.checks.typesCovered = Object.keys(out.checks).filter((k) => out.checks[k].rowType);
    if (out.checks.typesCovered.length < 3) bad('only ' + out.checks.typesCovered.length + ' quest types were reachable in the list');
  } catch (e) {
    out.ok = false; out.err = String(e && e.stack || e);
  }
  return out;
})();
