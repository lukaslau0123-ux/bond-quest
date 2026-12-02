
/* Headless runs at a few frames per second, so a fixed sleep between swings
   either fires into a still-running animation (the attack is refused) or waits
   far longer than the animation needed. Poll the animation state instead: that
   is the only timing the game itself promises. */
const waitAnimFree = async (limit) => {
  const t0 = performance.now();
  while (performance.now() - t0 < (limit || 4000)) {
    if (!window.__world.attackState) return true;
    await new Promise(r => setTimeout(r, 60));
  }
  return false;
};
(async () => {
  const sleep = (ms) => new Promise(r => setTimeout(r, ms));
  const out = { ok: false, problems: [], checks: {} };
  for (let i = 0; i < 260 && !(window.__bq && window.__bq.tut && window.__world); i++) await sleep(100);
  const B = window.__bq, W = window.__world;
  if (!B || !W) { out.problems.push('game never booted'); return out; }
  const sb = document.getElementById('startBtn'); if (sb) sb.click();
  await sleep(2600); B.tut.skip(true); await sleep(1500);

  const C = B.combat();
  const before = { score: C.score, gold: C.gold, kills: C.kills };
  out.checks.before = Object.assign({}, before);

  /* Forward is (+sin, +cos) of the BODY rotation: that is the vector the melee
     arc tests against, so spawning along the camera yaw can put the target
     behind the player and turn a reach bug into a false report. */
  const rot = W.player.rotation.y, p = W.player.position;
  W.spawnEnemyOfType('slime', p.x + Math.sin(rot) * 2.0, p.z + Math.cos(rot) * 2.0);
  await sleep(350);
  /* getEnemies() lists corpses too (alive:false) so the death animation can
     still be read; "gone" therefore means "not alive", not "not listed". */
  const dbg = () => (((W.getEnemies ? W.getEnemies() : []) || []).filter(e => String(e.id).indexOf('dbg-') === 0 && e.alive))[0] || null;
  const first = dbg();
  out.checks.spawned = !!first;
  out.checks.hpBefore = first ? first.hp : null;
  out.checks.distance = first ? Math.round(Math.hypot(first.x - p.x, first.z - p.z) * 10) / 10 : null;
  if (!first) { out.problems.push('the spawn hook refused to place an enemy'); return out; }

  const hpSeries = [first.hp];
  let swings = 0, refused = 0;
  for (let i = 0; i < 30; i++) {
    await waitAnimFree(4000);
    const started = B.attack();
    if (!started) { refused++; await sleep(200); continue; }
    swings++;
    await sleep(120);
    await waitAnimFree(4000);
    const e = dbg();
    hpSeries.push(e ? Math.round(e.hp) : 'gone');
    if (!e) break;
  }
  await sleep(600);
  const after = { score: C.score, gold: C.gold, kills: C.kills };
  out.checks.after = Object.assign({}, after);
  out.checks.swings = swings;
  out.checks.refused = refused;
  out.checks.hpSeries = hpSeries;
  out.checks.scoreDelta = after.score - before.score;
  out.checks.goldDelta = after.gold - before.gold;
  out.checks.killsDelta = after.kills - before.kills;
  out.checks.enemyGone = !dbg();
  out.checks.kills = after.kills;

  /* Two separate questions the reviewer could not tell apart: did the swing
     connect, and did the kill pay out. They need different fixes, so they are
     reported separately. */
  if (hpSeries.length < 2 || hpSeries[1] === hpSeries[0]) out.problems.push('the first swing did not damage the enemy beside the player');
  if (!out.checks.enemyGone) out.problems.push('the enemy survived every swing (' + hpSeries.join(',') + ')');
  if (out.checks.enemyGone && out.checks.killsDelta < 1) out.problems.push('the enemy died but kills did not go up');
  if (out.checks.enemyGone && out.checks.scoreDelta < 1) out.problems.push('the enemy died but score did not go up');
  if (out.checks.enemyGone && out.checks.goldDelta < 1) out.problems.push('the enemy died but gold did not go up');
  out.ok = out.problems.length === 0;
  return out;
})();
