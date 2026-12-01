/* Item 2 probe: when the dot-and-cross diagram is wrong, the board must show
   exactly which electrons are wrong, and the counting step must name the
   difference instead of saying "try again". */
(async () => {
  const sleep = ms => new Promise(r => setTimeout(r, ms));
  const out = { ok: false, problems: [], checks: {} };
  for (let i = 0; i < 200 && !(window.__bq && window.__bq.tut); i++) await sleep(100);
  const B = window.__bq;
  if (!B) { out.problems.push('window.__bq never appeared'); return out; }
  document.getElementById('startBtn').click();
  await sleep(2200);
  if (B.tut && !B.tut.done && B.tut.skip) B.tut.skip(true);
  await sleep(700);

  const dcNode = B.NODES.find(n => n.dc === 'dc-nacl');
  const stage = () => document.getElementById('dcStage');
  const rings = () => stage().querySelectorAll('.slotBad');
  const ghostBracket = () => stage().querySelectorAll('.slotBracketBad');

  // --- A: blank board, press Check: every empty slot + missing bracket lit
  B.openDotCross(dcNode);
  await sleep(900);
  out.checks.slotsOnBoard = stage().querySelectorAll('.slot').length;
  out.checks.ringsBeforeCheck = rings().length;
  document.getElementById('dcCheckBtn').click();
  await sleep(600);
  out.checks.ringsAfterCheck = rings().length;
  out.checks.ringsNumbered = stage().querySelectorAll('.slotBadNum').length;
  out.checks.ghostBracket = ghostBracket().length;
  out.checks.banner = (document.getElementById('dcFeedback').textContent || '').slice(0, 80);
  out.checks.cardMentionsRing = /Ring|圈/.test(document.getElementById('dcFeedback').textContent || '');
  if (!rings().length) out.problems.push('empty board pressed Check but nothing on the diagram was marked');
  if (!ghostBracket().length) out.problems.push('missing brackets were not drawn as a ghost bracket');
  if (!out.checks.cardMentionsRing) out.problems.push('the cards do not say which ring on the diagram they are about');

  // --- B: fill one pair by hand → rings must still be there afterwards
  const firstSlot = stage().querySelector('.slot');
  firstSlot.dispatchEvent(new MouseEvent('click', { bubbles: true }));
  await sleep(400);
  out.checks.ringsAfterOneFill = rings().length;
  if (!rings().length) out.problems.push('the rings disappear as soon as the player fixes one slot');
  document.getElementById('dcCheckBtn').click();
  await sleep(600);
  out.checks.ringsAfterHalfFill = rings().length;
  out.checks.redStroke = Array.from(rings()).some(r => (r.getAttribute('stroke') || '').toLowerCase() === '#ff8a8a');

  // --- C: reset clears them
  document.getElementById('dcResetBtn').click();
  await sleep(300);
  out.checks.ringsAfterReset = rings().length;
  if (rings().length) out.problems.push('pressing Reset kept the old rings on the board');
  document.getElementById('dcCloseBtn').click();
  await sleep(500);

  // --- D: counting step names the difference
  const nacl = B.COMP.nacl;
  const pairNode = B.NODES.find(n => n.compound === 'nacl' && n.main);
  B.openDialog(pairNode);
  await sleep(900);
  const lone = document.getElementById('pairLone');
  const bond = document.getElementById('pairBond');
  const pp = B.pairsFor ? B.pairsFor(nacl) : null;
  out.checks.pairsFor = pp;
  if (lone && bond && pp) {
    lone.value = String(pp.lone);
    bond.value = String(pp.bond + 1);
    document.getElementById('pairGo').click();
    await sleep(700);
    const fb = document.getElementById('dlgFb').textContent || '';
    out.checks.pairsFeedback = fb.slice(0, 260);
    out.checks.namesTheCount = fb.includes('one shared pair') || fb.includes('ONE shared pair');
    out.checks.givesArithmetic = fb.includes(String(pp.lone * 2));
    if (!out.checks.namesTheCount) out.problems.push('the counting feedback does not name the pair that is wrong');
    if (!out.checks.givesArithmetic) out.problems.push('the counting feedback gives no electron arithmetic');
  } else {
    out.problems.push('the counting step did not render');
  }

  out.ok = out.problems.length === 0;
  return out;
})()
