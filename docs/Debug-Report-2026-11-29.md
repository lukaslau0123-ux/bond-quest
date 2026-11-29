# Bond Quest — Debug Report (2026-11-29)

Scope: full interactive audit of the live build at
`https://lukaslau0123-ux.github.io/bond-quest/`, driven through CDP against a
real Chrome (headless + real touch emulation). Every claim below was measured,
not inferred.

## Fixed in this pass — commit `1016e2e`

### 1. Bought glossary words vanished on reload, crystals stayed spent

**Symptom.** Buy 3 Vocabulary Scrolls (1 shard each), reload: 3 words gone,
3 shards still deducted.

**Cause.** `const boughtTerms = new Set();` lived in memory only. Neither
`saveCombat()` (`_src/game.js:195`) nor `snapshotProgress()` (`_src/game.js:804`)
carried it, so nothing ever wrote it down.

**Fix.** The Set moved up to the state block (`_src/game.js:184`) because
`saveCombat()` runs earlier and would otherwise hit a temporal-dead-zone error.
It now rides in three places: the combat save payload, the cloud snapshot, and
both restore paths. Restore filters against `GLOSSARY`, so a stale id from an
older save cannot resurrect a word that no longer exists.

**Verified.** `wordsBeforeReload: 3 → wordsAfterReload: 3`, `LOST: 0`,
`crystalsStillSpent: 3` — identical locally and on the live site.

### 2. `favicon.ico` 404 on every visit

**Cause.** The site is served from `/bond-quest/` but declared no icon, so the
browser still requested the domain root. Nothing existed there.

**Fix.** Inline SVG data-URI in `<head>` (`_src/template.html:7`) — two circles
joined by a bond, on the game's dark green.

**Verified.** Live request log went from 3 requests / 1 failure to
**2 requests / 0 failures**.

### 3. Report claimed the wrong reachable-compound count

`docs/Chemistry-Gameplay-Rebuild-Report.md` said 16 reachable / 11
unreachable. Parsing `_src/data.js` directly gives **18 / 9**. Corrected, and
the 9 unreachable compounds are now named in the doc.

## Audited and found sound

| Area | Method | Result |
|---|---|---|
| Load-time errors | CDP runtime + log capture | 0 errors, 0 warnings, 0 failed requests |
| All 27 compounds, dialog flow | walked every compound, answered correctly | **92/92 steps `isCorrect`**, 0 wrong, 0 dead ends |
| Answer key correctness | matched `data-v` against each compound's `comp`/`ebeh`/`bond` | every compound reachable by its own key; `bf3` correctly the only 5-step (extra `structure` kind) |
| Electron-pair counts | compared `pairs` against expected lone/bond pairs | all 11 pair-typed compounds exact |
| dot-and-cross | opened all 6 chests, Auto-fill + Check | covalent boards solve in one press; ionic boards correctly require brackets + charges by hand |
| Boss combat | spawned the endgame Tyrant, closed to 2 m, swung | HP 420 → 360, 12/12 swings landed for 109 damage, score and gold awarded |
| All 8 characters | `castSkill` per character + ultimate + dash | all fire |
| Map and waypoints | opened big map, painted-pixel check, teleported to all 7 | map genuinely renders (60000/60000 opaque px), every waypoint works |
| Touch controls | **real** touch emulation, 390×844 | stick moves the player 3.63 m; ATK, SKILL, SWAP, INTERACT all fire; zero overlap, zero overflow, every button ≥ 62 px |
| Memory | 40 attack/skill cycles, heap + scene + fx counts | heap flat at 23 MB, fx count returns to baseline |
| Chapter cards | read the story table | 10 chapters, titles and kicker render |

## Two footguns that produced false bug reports

Worth writing down, because both cost real time and both looked like product
bugs at first:

1. **Headless renders at ~1 FPS.** `attackAnim` clears against animation frames,
   so a 0.36 s swing took ~4 s of wall-clock. Probing every 300 ms saw 4 of 30
   attacks accepted and looked like a broken cooldown. Waiting for
   `attackState` to clear instead gave 12/12. Measure the frame rate before
   believing any timing-based result.
2. **`W.teleportTo(x, z)` lands the player at `z + 5.8`**, an approach offset
   meant for talking to nodes. Standing "2 m from the boss" actually put the
   player 7.4 m away, outside the 3.4 m sword reach.

## Still open (tracked as task-board cards)

- **9 unreachable compounds** — `na`, `cao`, `zn`, `bcl3`, `so2`, `ph3`,
  `mg3n2`, `graphite`, `au` have no node. `graphite` missing means the giant
  covalent structure is represented by `diamond` alone.
- **MgO has no `COMPOUNDS` entry** — the `dc-mgo` chest is fully playable but its
  compound does not exist in the data, so it never appears in the glossary.
- **Boss count** — 3 (one per bond type, ~7 min run) or 6 (adds a second tier,
  pushes a run to 11–13 min, over the 6–10 min target).
- **Boss art direction** — keep the toon low-poly language or establish a
  separate Boss style. Note the hard build ceiling: 1.5 MB (1536 KB) against a
  current 1440 KB build, so roughly 96 KB of headroom left.
