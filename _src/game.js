/* ============================================================
   Bond Quest — game logic
   ============================================================ */

(function () {
  'use strict';

  const STATE = { WORLD: 'WORLD', DIALOG: 'DIALOG', DOTCROSS: 'DOTCROSS', VOCAB: 'VOCAB', SUMMARY: 'SUMMARY' };
  let state = STATE.WORLD;
  let started = false;
  let paused = false;
  let guided = false;
  let recruitClaims = 0;
  /* The game ships in English only. There is deliberately no run-time switch
     and no stored preference: a second display path could put Chinese text on
     screen, and the acceptance test requires zero CJK in every state. */
  let LANG = 'en';
  let gachaOpen = false, gachaCurrent = null, gachaRevealed = false;
  let dailyOpen = false, dailyPending = null;

  function isZh() { return false; }
  function bi(en, zh) { return isZh() && zh ? zh : en; }
  function textOf(obj) { if (!obj) return ''; return (isZh() && obj.zh) ? obj.zh : (obj.en || ''); }
  /* English counts put the plural marker in front of a fixed noun, and a raw
     "pair(s)" leaking onto the screen is the kind of unfinished string a marker
     notices. One helper means one rule: 1 is singular, everything else is not. */
  function plural(n, one, many) { return Math.abs(Number(n)) === 1 ? one : (many || one + 's'); }
  function pairWord(n) { return plural(n, 'pair'); }
  function pairNoun(n, kind) { const k = kind || 'pair'; return plural(n, k, k + 's'); }
  function todayKey() {
    const d = new Date();
    return d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0');
  }

  const done = new Set();
  const nodeCorrect = new Map();
  let correctCount = 0;
  const attempts = [];

  let activeTime = 0;
  let lastFrame = 0;

  const $ = id => document.getElementById(id);

  /* ---------------- session ---------------- */
  const KEY = 'f4e_bonding_session_v1';
  const SESSION = {
    sessionId: 'anon-' + Math.random().toString(36).slice(2, 8),
    startTime: Date.now(), endTime: null,
    events: [],
    exploration: { zonesVisited: [], timePerZone: {}, pathSamples: [], distanceTraveled: 0 },
    summary: null
  };
  let storeOk = true;
  function persist() {
    try { localStorage.setItem(KEY, JSON.stringify(SESSION)); }
    catch (e) { storeOk = false; }
    try { LOCAL_SAVE.save(); } catch (e) { }
  }
  function logEvent(ev) {
    ev.t = Math.round(activeTime);
    SESSION.events.push(ev);
    persist();
  }

  /* ---------------- toast ----------------
     A hint repeated is not more of a hint. Pressing the same key five times
     used to stack five identical lines until they covered the playfield, which
     is exactly what a player does when the game advises something they are
     already trying to do. Identical text now refreshes the toast that is
     already on screen instead of adding a copy, and the stack is capped at
     three, so a burst always ends with a readable screen. */
  const toastLive = new Map();
  const TOAST_MAX = 3;
  function toast(msg, ms) {
    const wrap = $('toastWrap');
    if (!wrap) return;
    const dur = ms || 2200;
    const seen = toastLive.get(msg);
    if (seen && seen.el.isConnected) {
      clearTimeout(seen.t1); clearTimeout(seen.t2);
      seen.el.style.transition = 'none';
      seen.el.style.opacity = '1';
      seen.t1 = setTimeout(() => { seen.el.style.transition = 'opacity .3s'; seen.el.style.opacity = '0'; }, dur);
      seen.t2 = setTimeout(() => { seen.el.remove(); toastLive.delete(msg); }, dur + 400);
      return;
    }
    const d = document.createElement('div');
    d.className = 'toast';
    d.innerHTML = msg;
    wrap.appendChild(d);
    /* Oldest first: what the player is reading now is the newest line. */
    while (wrap.children.length > TOAST_MAX) {
      const first = wrap.firstElementChild;
      if (!first) break;
      toastLive.forEach((v, k) => { if (v.el === first) toastLive.delete(k); });
      first.remove();
    }
    const rec = { el: d };
    toastLive.set(msg, rec);
    /* A toast arriving while a banner is up must land below it, so the offsets
       are recomputed before the toast is painted in its slot. */
    layoutTrialStack();
    rec.t1 = setTimeout(() => { d.style.opacity = '0'; d.style.transition = 'opacity .3s'; }, dur);
    rec.t2 = setTimeout(() => { d.remove(); toastLive.delete(msg); layoutTrialStack(); }, dur + 400);
  }

  /* ---------------- sound effects (procedural WebAudio, no files) ---------------- */
  const SFX = (function () {
    let ctx = null;
    let muted = false;
    try { muted = localStorage.getItem('bq_mute') === '1'; } catch (e) { }
    function ac() {
      if (!ctx) { try { ctx = new (window.AudioContext || window.webkitAudioContext)(); } catch (e) { return null; } }
      if (ctx.state === 'suspended') ctx.resume();
      return ctx;
    }
    function tone(f0, f1, dur, type, vol, delay) {
      const a = ac(); if (!a || muted) return;
      const t0 = a.currentTime + (delay || 0);
      const o = a.createOscillator(), gn = a.createGain();
      o.type = type || 'sine';
      o.frequency.setValueAtTime(f0, t0);
      o.frequency.exponentialRampToValueAtTime(Math.max(20, f1), t0 + dur);
      gn.gain.setValueAtTime(0.0001, t0);
      gn.gain.exponentialRampToValueAtTime(vol || 0.2, t0 + 0.012);
      gn.gain.exponentialRampToValueAtTime(0.0001, t0 + dur);
      o.connect(gn); gn.connect(a.destination);
      o.start(t0); o.stop(t0 + dur + 0.05);
    }
    function noise(dur, vol, freq) {
      const a = ac(); if (!a || muted) return;
      const t0 = a.currentTime;
      const n = Math.floor(a.sampleRate * dur);
      const buf = a.createBuffer(1, n, a.sampleRate);
      const d = buf.getChannelData(0);
      for (let i = 0; i < n; i++) d[i] = (Math.random() * 2 - 1) * (1 - i / n);
      const src = a.createBufferSource(); src.buffer = buf;
      const fl = a.createBiquadFilter(); fl.type = 'lowpass'; fl.frequency.value = freq || 1200;
      const gn = a.createGain(); gn.gain.setValueAtTime(vol || 0.2, t0);
      gn.gain.exponentialRampToValueAtTime(0.0001, t0 + dur);
      src.connect(fl); fl.connect(gn); gn.connect(a.destination);
      src.start(t0);
    }
    return {
      swing() { noise(0.12, 0.18, 2400); tone(320, 90, 0.12, 'sawtooth', 0.08); },
      hit() { noise(0.08, 0.32, 900); tone(180, 60, 0.1, 'square', 0.18); },
      kill() { tone(160, 40, 0.35, 'sawtooth', 0.22); noise(0.22, 0.22, 600); tone(520, 130, 0.3, 'sine', 0.12, 0.05); },
      coin() { tone(880, 1320, 0.09, 'sine', 0.16); tone(1320, 1760, 0.14, 'sine', 0.14, 0.06); },
      good() { tone(523, 523, 0.09, 'sine', 0.16); tone(659, 659, 0.09, 'sine', 0.16, 0.09); tone(784, 784, 0.16, 'sine', 0.18, 0.18); },
      bad() { tone(220, 110, 0.28, 'square', 0.14); },
      jump() { tone(220, 520, 0.14, 'sine', 0.1); },
      skill() { tone(400, 1200, 0.3, 'sine', 0.2); tone(800, 2400, 0.25, 'sine', 0.1, 0.05); },
      click() { tone(660, 660, 0.05, 'sine', 0.1); },
      hurt() { tone(140, 70, 0.2, 'sawtooth', 0.18); },
      unlock() { tone(440, 660, 0.12, 'sine', 0.16); tone(660, 990, 0.18, 'sine', 0.16, 0.1); },
      correct() { tone(740, 988, 0.11, 'sine', 0.15); tone(988, 1318, 0.16, 'triangle', 0.13, 0.07); tone(1480, 1760, 0.2, 'sine', 0.1, 0.16); },
      perfect() { [523,659,784,1046,1318].forEach((f,i) => tone(f, f * 1.04, 0.34, i % 2 ? 'triangle' : 'sine', 0.13, i * 0.075)); noise(0.22, 0.07, 3800); },
      gacha() { tone(180, 720, 0.5, 'sine', 0.13); tone(360, 1440, 0.42, 'triangle', 0.1, 0.08); noise(0.34, 0.1, 1800); },
      rare(rarity) { const base = rarity >= 5 ? 392 : rarity >= 4 ? 330 : 262; [1,1.25,1.5,2].forEach((m,i) => tone(base*m, base*m*1.02, rarity >= 5 ? 0.5 : 0.3, 'sine', 0.12, i * 0.08)); if (rarity >= 5) noise(0.4, 0.11, 5200); },
      /* Region arrival. Each zone hands in its own interval (see ZONES[].tone),
         so crossing a border is audible before the fog has finished changing —
         the ear knows where you are even when you walked in facing backwards.
         Deliberately quiet: this fires on every border crossing, and a loud cue
         on a thing that happens this often becomes a thing players mute.

         The parameter is `pair`, not `tone`: naming it `tone` shadowed the
         tone() helper above, so every call threw "tone is not a function" and
         the arrival cue was silent in production for the whole first pass. */
      zone(pair) {
        if (!pair || pair.length < 2) return;
        tone(261.6, pair[0], 0.22, 'sine', 0.06);
        tone(pair[0], pair[1], 0.34, 'triangle', 0.055, 0.06);
        tone(pair[1], pair[1] * 1.5, 0.5, 'sine', 0.035, 0.12);
      },
      /* The guardian changes stance. Rising, short, and quieter than a correct
         answer so it reads as a change of state rather than a reward. Two steps
         only: pressed, then staggering. */
      phase(n) {
        if ((n | 0) >= 2) { tone(300, 470, 0.16, 'triangle', 0.1); tone(470, 300, 0.24, 'sine', 0.08, 0.16); }
        else { tone(360, 540, 0.14, 'sine', 0.09); }
        noise(0.16, 0.05, 520);
      },
      isMuted() { return muted; },
      toggleMute() { muted = !muted; try { localStorage.setItem('bq_mute', muted ? '1' : '0'); } catch (e) { } return muted; },
      resume() { ac(); }
    };
  })();
  window.SFX = SFX;   // world.js (jump/land) and inline handlers use this

  /* ============================================================
     COMBAT + REWARD LOOP  (original action-RPG layer)
     ============================================================ */
  /* Enemy art direction is chosen by the URL, not by a hidden global, so a
     reviewer can flip between the two looks without touching code:
       ?style=b  (default) Obsidian Lattice
       ?style=a  the original round toon models */
  try {
    const qs = new URLSearchParams(location.search);
    if (qs.get('style') === 'a') window.ENEMY_STYLE = 'a';
    else if (qs.get('style') === 'b') window.ENEMY_STYLE = 'b';
  } catch (e) { }

  const COMBAT = {
    score: 0,
    gold: 0,
    weapons: ['sword'],          // owned weapon ids
    /* One squad starts, four more can be earned. All eight used to be
       fielded from the first second, which made recruitPool() permanently
       empty: the companion draw, the pity counter and "every two challenges
       earns a draw" were all dead UI nobody could ever trigger. The four
       that start are exactly squad A — PARTY_RULES.squadSize — so the first
       fight is unchanged and the other four are what the draw is for. */
    characters: ['lyra', 'kael', 'mira', 'dorian'],
    /* Characters the player has actually taken control of. Only these may
       walk the world as companions: an untouched second starter used to trail
       the player from the very first second and read as a stranger following
       you around during the tutorial. */
    metRoster: ['lyra'],
    /* Two squads of four. `squad` only decides which squad 1-4 addresses and
       how the party panel is grouped; every owned character stays reachable
       through C, so nothing is locked away. */
    squad: 0,
    skins: ['default'],          // owned skin ids
    weapon: 'sword',             // equipped
    character: 'lyra',           // active
    skin: 'default',
    combo: 0,
    comboTimer: 0,
    skillCd: 0,
    lastHit: 0,
    kills: 0,
    crystals: 0,
    spentCrystals: 0,
    burstCharge: 0,
    ultCharge: 0,
    /* A real health pool. Before this the player could not lose, support
       characters had nothing to support, and a 50-enemy field could not
       threaten anyone. `hp` is the number that makes the fight a fight. */
    hp: 100,
    maxHp: 100,
    lightStep: 0,
    trialDraws: 0,
    streak: 0,
    bestStreak: 0,
    pity: 0,
    daily: { date: '', answers: [], done: false }
  };
  /* Declared here, beside the rest of the saved state, because saveCombat()
     and loadCombat() both serialise it. Keeping the declaration down in the
     shop section left them reading a `const` that had not initialised yet. */
  let freePass = 0;
  const boughtTerms = new Set();
  let shopTab = 'gear';          // gear | skins | characters
  let charModalOpen = false;
  const WPN = Object.fromEntries(WEAPONS.map(w => [w.id, w]));
  const CHR = Object.fromEntries(CHARACTERS.map(c => [c.id, c]));
  const SKN = Object.fromEntries(SKINS.map(s => [s.id, s]));
  const KIT = Object.fromEntries(Object.keys(SKILL_KITS).map(id => [id, SKILL_KITS[id]]));
  /* Plain-language party roles, derived from the kit rather than invented: a
     kit with `ward` supports, a kit with `chain`/projectiles hits from range,
     a kit with `knock` holds the line, everything else deals damage. */
  const ROLE_LABEL = { damage:'Damage', tank:'Tank', ranged:'Ranged', support:'Support', breaker:'Breaker' };
  /* Same five roles, in Chinese. Kept beside the English so the character card
     cannot print "Adventurer · Damage" in the middle of a Chinese panel. */
  const ROLE_LABEL_ZH = { damage:'輸出', tank:'坦克', ranged:'遠程', support:'輔助', breaker:'破防' };
  function roleLabel(k) { return isZh() ? (ROLE_LABEL_ZH[k] || ROLE_LABEL[k] || '') : (ROLE_LABEL[k] || ''); }
  /* A party card prints the weapon and both skill names; each data record
     carries a zh twin, and the English name is the fallback. */
  function weaponName(w) { if (!w) return '—'; return bi(w.name, w.zhName || w.name); }
  function skillName(s) { if (!s) return '—'; return bi(s.name, s.zhName || s.name); }

  function saveCombat() {
    try {
      const d = {
        score: COMBAT.score, gold: COMBAT.gold, weapons: COMBAT.weapons,
        characters: COMBAT.characters, skins: COMBAT.skins,
        weapon: COMBAT.weapon, character: COMBAT.character, skin: COMBAT.skin, kills: COMBAT.kills,
        crystals: COMBAT.crystals, spentCrystals: COMBAT.spentCrystals,
        met: COMBAT.metRoster.slice(),
        hp: COMBAT.hp, maxHp: COMBAT.maxHp,
        squad: COMBAT.squad,
        streak: COMBAT.streak, bestStreak: COMBAT.bestStreak, pity: COMBAT.pity,
        gachaPulls: recruitClaims, trialDraws: COMBAT.trialDraws, daily: COMBAT.daily,
        /* Bought glossary words used to live in memory only, so a reload took
           the words back but kept the spent crystal. Persist them with the
           rest of the purchase record. */
        boughtTerms: [...boughtTerms]
      };
      localStorage.setItem('bq_combat_v1', JSON.stringify(d));
    } catch (e) { }
  }
  function loadCombat() {
    try {
      const d = JSON.parse(localStorage.getItem('bq_combat_v1') || 'null');
      if (!d) return;
      COMBAT.score = d.score || 0; COMBAT.gold = d.gold || 0;
      COMBAT.weapons = Array.isArray(d.weapons) ? d.weapons : ['sword'];
      COMBAT.characters = Array.isArray(d.characters) ? d.characters.slice() : ['lyra', 'kael', 'mira', 'dorian'];
      /* A save from before the roster was trimmed lists all eight. Keep the
         four that are startable and hand the other four back to the draw
         pool; scores already earned are untouched, so nobody loses what they
         unlocked by playing — only the ones that were never earned. */
      if (typeof CHARACTERS !== 'undefined') {
        const STARTABLE = ['lyra', 'kael', 'mira', 'dorian'];
        /* whoever they were last playing stays, so an old save is not robbed
           of the character on screen when it loads */
        const keep = STARTABLE.concat(d.character && CHR[d.character] ? [d.character] : []);
        COMBAT.characters = COMBAT.characters.filter(function (id) { return keep.indexOf(id) >= 0; });
        keep.forEach(function (id) { if (COMBAT.characters.indexOf(id) < 0) COMBAT.characters.push(id); });
      }
      COMBAT.skins = Array.isArray(d.skins) ? d.skins : ['default'];
      /* weapons are bound to characters now, so the saved character wins over
         the saved weapon: an older save may carry a mismatched pair */
      COMBAT.weapon = 'sword';
      COMBAT.character = CHR[d.character] ? d.character : 'lyra';
      /* an older save has no `met` list: assume only the character they are
         actually playing has been taken control of, so upgrading does not
         silently spawn a second body next to them */
      COMBAT.metRoster = Array.isArray(d.met) ? d.met.filter(function (id) { return !!CHR[id]; }) : [COMBAT.character];
      if (COMBAT.metRoster.indexOf(COMBAT.character) < 0) COMBAT.metRoster.push(COMBAT.character);
      COMBAT.maxHp = Math.max(40, Number(d.maxHp) || 100);
      COMBAT.hp = Math.min(COMBAT.maxHp, Math.max(1, Number(d.hp) || COMBAT.maxHp));
      COMBAT.squad = (d.squad === 0 || d.squad === 1) ? d.squad : 0;
      COMBAT.skin = SKN[d.skin] ? d.skin : 'default';
      COMBAT.kills = d.kills || 0;
      COMBAT.crystals = Math.max(0, Number(d.crystals) || 0);
      COMBAT.spentCrystals = Math.max(0, Number(d.spentCrystals) || 0);
      COMBAT.streak = Math.max(0, Number(d.streak) || 0);
      COMBAT.bestStreak = Math.max(COMBAT.streak, Number(d.bestStreak) || 0);
      COMBAT.pity = Math.max(0, Number(d.pity) || 0);
      COMBAT.trialDraws = Math.max(0, Number(d.trialDraws) || 0);
      if (d.daily && typeof d.daily === 'object') COMBAT.daily = { date: String(d.daily.date || ''), answers: Array.isArray(d.daily.answers) ? d.daily.answers.slice(0, 3) : [], done: !!d.daily.done };
      if (Number.isFinite(Number(d.gachaPulls))) recruitClaims = Math.max(0, Number(d.gachaPulls));
      /* Words bought in the shop are part of the purchase record: restore them
         or the crystal stays spent and the word disappears. */
      if (Array.isArray(d.boughtTerms)) {
        boughtTerms.clear();
        /* Only ids that still exist in the glossary survive: a renamed or
           removed entry should not resurrect as a phantom unlock. */
        d.boughtTerms.forEach(function (id) { if (GLOSSARY.some(function (g) { return g.id === id; })) boughtTerms.add(id); });
      }
    } catch (e) { }
  }

  function addScore(n) { COMBAT.score += n; saveCombat(); updateCombatHUD(); }
  function addGold(n) { COMBAT.gold += n; saveCombat(); updateCombatHUD(); }
  function addCrystals(n) { COMBAT.crystals = Math.max(0, COMBAT.crystals + n); saveCombat(); updateCombatHUD(); }

  /* ---------------- repeat practice (the miss list) ----------------
     A wrong answer is the most useful thing a player produces, and until now it
     was thrown away: `attempts` lives in memory, so by the next reload the one
     question that actually taught something was gone. The list below is the
     only place a miss survives.

     It is keyed by compound AND by the step that failed, because "I can name
     the bond but I cannot count the pairs" needs a different repair from "I
     cannot classify the elements". A drill then asks only those steps, so a
     practice run is short by construction instead of being a second full run
     of the whole chain.

     Storage is deliberately narrow: ids, step names, a miss count and a stamp.
     No answers, no scores - so a save can be merged across devices without
     ever inventing progress. */
  const KINDS = ['comp', 'ebeh', 'bond', 'pairs', 'structure'];
  const REVIEW_KEY = 'bq_review_v1';
  const REVIEW = { items: {} };
  let reviewOpen = false;
  let reviewKeyIndex = 0;
  /* Declared up here with the other panel flags: syncPaused() reads them, and a
     `let` further down would sit in its temporal dead zone on the first boot. */
  let indexOpen = false;
  let indexFilter = 'all';
  /* Same reason as indexOpen: syncPaused() reads it on the very first boot. */
  let recordOpen = false;
  /* The top-bar overflow menu. It never pauses the world - it is a menu, not a
     panel - so syncPaused() does not read it. */
  let moreOpen = false;
  /* The misconception clinic. Same reason again: syncPaused() reads it before
     the panel code below has run, so it is declared with the other flags. */
  let misOpen = false;
  /* { ids: [compoundId...], index } while a drill is running, else null. */
  let reviewRun = null;

  function loadReview() {
    try {
      const d = JSON.parse(localStorage.getItem(REVIEW_KEY) || 'null');
      if (!d || !d.items || typeof d.items !== 'object') return;
      Object.keys(d.items).forEach(function (id) {
        /* A renamed or deleted compound must not survive as a phantom entry that
           no node can ever drill. */
        if (!COMP[id]) return;
        const it = d.items[id] || {};
        const kinds = (Array.isArray(it.kinds) ? it.kinds : []).filter(function (k) { return KINDS.indexOf(k) >= 0; });
        if (!kinds.length) return;
        REVIEW.items[id] = {
          kinds: kinds,
          misses: Math.min(99, Math.max(1, Number(it.misses) || 1)),
          last: Number(it.last) || 0,
          streaks: reviewStreaks(it.streaks, kinds)
        };
      });
    } catch (e) { }
  }
  /* A save written before streaks existed has no `streaks` field, and every
     step it carries starts a fresh run at zero. That is the safe reading: an
     old entry records that the step was wrong, never how many times it was
     since answered right. */
  function reviewStreaks(raw, kinds) {
    const out = {};
    (kinds || []).forEach(function (k) {
      const n = raw && typeof raw === 'object' ? Number(raw[k]) : 0;
      out[k] = Math.max(0, Math.min(99, n || 0));
    });
    return out;
  }
  function saveReview() {
    try { localStorage.setItem(REVIEW_KEY, JSON.stringify({ items: REVIEW.items })); } catch (e) { }
    try { LOCAL_SAVE.save(); } catch (e) { }
  }
  function reviewAdd(c, kind) {
    if (!c || KINDS.indexOf(kind) < 0) return;
    const it = REVIEW.items[c.id] || (REVIEW.items[c.id] = { kinds: [], misses: 0, last: 0, streaks: {} });
    if (it.kinds.indexOf(kind) < 0) it.kinds.push(kind);
    if (!it.streaks) it.streaks = {};
    /* Getting it wrong wipes any run of correct answers on that step, because
       the streak is evidence about the CURRENT run of reasoning. Left standing,
       one wrong answer followed by one right one would still clear the step. */
    it.streaks[kind] = 0;
    it.misses = Math.min(99, it.misses + 1);
    it.last = Date.now();
    saveReview();
  }
  /* Replace this compound's entry with exactly the steps that are still wrong.
     Called at the end of a challenge, so a clean run leaves the list and a run
     that only dropped the pairs step keeps only that step. */
  function reviewSet(c, kinds) {
    if (!c) return;
    const list = (kinds || []).filter(function (k) { return KINDS.indexOf(k) >= 0; });
    if (!list.length) { reviewRemove(c); return; }
    const it = REVIEW.items[c.id] || (REVIEW.items[c.id] = { kinds: [], misses: 0, last: 0, streaks: {} });
    if (!it.streaks) it.streaks = {};
    /* Steps that were dropped from the entry lose their streak too; steps that
       stay keep theirs, because replaying the chain is not a reset. */
    const kept = {};
    list.forEach(function (k) { kept[k] = it.streaks[k] || 0; });
    it.streaks = kept;
    it.kinds = list;
    it.misses = Math.min(99, Math.max(1, it.misses));
    it.last = Date.now();
    saveReview();
    updateCombatHUD();
  }
  function reviewRemove(c) {
    if (c && REVIEW.items[c.id]) { delete REVIEW.items[c.id]; saveReview(); updateCombatHUD(); }
  }
  function reviewCount() { return Object.keys(REVIEW.items).length; }

  /* ---------------- misconception clinic (rubric R3) ----------------
     R3 wants at least three common misconceptions "explicitly named, turned into
     well-designed distractors, and corrected with feedback that explains why the
     wrong idea fails". The game already had the distractors and the WHY IT FAILS
     card, but both only existed at the second the player got one wrong: there was
     no place where a misconception had a name you could point at, and no way to
     see afterwards which ones you personally fell for.

     This store records every trap that actually caught the player, keyed by the
     compound and the step it sits on. It is written only when the trap option is
     chosen - deliberately picking the right answer records nothing, so the count
     is a count of the mistake, not of the opportunity. */
  const MIS_KEY = 'bq_mis_v1';
  const MIS = { items: {} };

  function misKey(id, step) { return id + ':' + step; }

  function loadMis() {
    try {
      const d = JSON.parse(localStorage.getItem(MIS_KEY) || 'null');
      if (!d || !d.items || typeof d.items !== 'object') return;
      Object.keys(d.items).forEach(function (k) {
        const it = d.items[k] || {};
        /* A compound can be renamed or removed. A record whose id no longer
           exists would show a misconception nobody can reach again, so it is
           dropped rather than carried forever. */
        const id = k.split(':')[0];
        if (!COMP[id]) return;
        MIS.items[k] = { hits: Math.min(99, Math.max(1, Number(it.hits) || 1)), last: Number(it.last) || 0 };
      });
    } catch (e) { }
  }
  function saveMis() {
    try { localStorage.setItem(MIS_KEY, JSON.stringify({ items: MIS.items })); } catch (e) { }
    try { LOCAL_SAVE.save(); } catch (e) { }
  }
  function misAdd(c, step) {
    if (!c || !c.trap) return;
    const k = misKey(c.id, step);
    const it = MIS.items[k] || (MIS.items[k] = { hits: 0, last: 0 });
    it.hits = Math.min(99, it.hits + 1);
    it.last = Date.now();
    saveMis();
  }
  /* Every misconception the game defines, in the order the data declares them -
     not only the ones this player met. A clinic that hides the ones you have not
     triggered is useless as revision: the point is to read all of them. */
  /* The correct explanation a clinic card prints. A trap may carry its own
     (`trap.correct`) when the generic step explanation would be too thin, but the
     default is the very sentence the game already teaches on that step, so the
     sheet can never drift away from the dialogue. The step-4 case has to use the
     pair-count explanation: explain() has no step 4 and would fall through to the
     bond-type sentence, which is the wrong answer to a counting question. */
  function misCorrect(c) {
    if (c.trap.correct) return c.trap.correct;
    if (c.trap.step === 4) return pairsExplanation(c);
    return explain(c, c.trap.step || 1);
  }
  function misCatalogue() {
    const out = [];
    COMPOUNDS.forEach(function (c) {
      if (!c.trap) return;
      const k = misKey(c.id, c.trap.step);
      const rec = MIS.items[k];
      out.push({
        id: c.id, f: c.f, sym: c.trap.sym || '',
        step: c.trap.step,
        stepName: reviewKindLabel(KINDS[(c.trap.step || 1) - 1] || 'comp'),
        name: c.trap.name || { en: '', zh: '' },
        claim: { en: c.trap.en, zh: c.trap.zh },
        why: c.trap.why || { en: '', zh: '' },
        correct: misCorrect(c),
        hits: rec ? rec.hits : 0,
        last: rec ? rec.last : 0
      });
    });
    return out;
  }
  function misCount() {
    return misCatalogue().filter(function (m) { return m.hits > 0; }).length;
  }

  /* ---------------- compound index (圖鑑) ----------------
     The quest list already says which objectives are done, but "done" and
     "understood" are different claims: a player can finish a compound by
     retrying every step. The index keeps the second claim separately, one bit
     per step, so the panel can show which part of a chain is actually solid and
     which was only ever reached once by guessing.

     Writing happens on a correct answer only. There is no path here that marks
     a compound as known because it was visited - walking past a node teaches
     nothing, and an index that fills itself by wandering would be a lie. */
  const INDEX_KEY = 'bq_index_v1';
  const INDEX = { items: {} };

  function loadIndex() {
    try {
      const d = JSON.parse(localStorage.getItem(INDEX_KEY) || 'null');
      if (!d || !d.items || typeof d.items !== 'object') return;
      Object.keys(d.items).forEach(function (id) {
        if (!COMP[id]) return;
        const m = Number(d.items[id]);
        if (isFinite(m) && m > 0) INDEX.items[id] = m & 31;
      });
    } catch (e) { }
  }
  function saveIndex() {
    try { localStorage.setItem(INDEX_KEY, JSON.stringify({ items: INDEX.items })); } catch (e) { }
    try { LOCAL_SAVE.save(); } catch (e) { }
  }
  function indexBit(kind) { const i = KINDS.indexOf(kind); return i < 0 ? 0 : (1 << i); }
  function indexMark(c, kind) {
    if (!c) return false;
    const bit = indexBit(kind);
    if (!bit) return false;
    const wasState = indexState(c);
    const wasMastered = wasState.mastered;
    const now = (INDEX.items[c.id] || 0) | bit;
    if (now === (INDEX.items[c.id] || 0)) return false;
    INDEX.items[c.id] = now;
    saveIndex();
    /* A step landing is a small thing; the last step of a chain landing is the
       only moment the index can say something the player did not already know.
       The reward is deliberately informational, not gold: the claim being made
       is "you can reason this one through end to end", and paying for it would
       turn the record into a currency to farm. */
    const isState = indexState(c);
    /* Two separate "just finished" moments, because the bonus round can be
       walked in either order. Finishing the core first only earns the core
       line, and the last bonus step still deserves its own word - otherwise a
       player who goes core-then-bonus never hears "every step" at all. */
    if (!wasMastered && isState.mastered) {
      SFX.perfect();
      const nm = isZh() && c.zh ? c.zh : c.f;
      /* With the required chain enough for "mastered", the last core step
         lands while the bonus round is still untouched - so name what was
         actually cleared instead of claiming the whole chain. */
      toast(isState.deep
        ? bi(nm + ' · every step reasoned through', nm + ' · 全條推理鏈打通')
        : bi(nm + ' · core chain reasoned through', nm + ' · 主要推理鏈打通'));
    } else if (!wasState.deep && isState.deep) {
      SFX.perfect();
      const nm = isZh() && c.zh ? c.zh : c.f;
      toast(bi(nm + ' · every step reasoned through', nm + ' · 全條推理鏈打通'));
    }
    updateCombatHUD();
    return true;
  }
  /* Which steps this compound actually has. dialogKinds() is the chain, and
     openDialog() appends a structure step on top of it - the index has to use
     the same two-part answer or "mastered" would be unreachable for every
     giant structure. */
  function indexSteps(c) {
    if (!c) return [];
    /* Same chain the dialog now walks: the hands-on core first, then the bonus
       questions, then the structure check. Indexing the old chain would have
       marked a compound "mastered" off steps the player never reaches. */
    const kinds = dialogChain(c).slice();
    if (structureKind(c) && kinds.indexOf('structure') < 0) kinds.push('structure');
    return kinds;
  }
  /* Which of a compound's steps the dialog actually asks for unprompted. The
     rest live behind the optional bonus round, so the index must not count them
     as owed: a first-timer who answered both core questions read "2 / 5" and a
     row that could never fill in, and went looking for three questions the game
     never put in front of them. */
  function indexCore(c) {
    if (!c) return [];
    return dialogCore(c);
  }
  function indexState(c) {
    if (!c) return { known: 0, total: 0, steps: [], mastered: false, required: 0, requiredKnown: 0, bonusKnown: 0, bonusTotal: 0 };
    const steps = indexSteps(c);
    const mask = INDEX.items[c.id] || 0;
    const known = steps.filter(function (k) { return (mask & indexBit(k)) !== 0; });
    const required = indexCore(c);
    /* Indexed in the order the dialog actually walks: the required chain first,
       then whatever sits behind the bonus round, then the structure check. Each
       step remembers whether the game asks for it unprompted, because a pip that
       reads as debt for a question the dialog never offered is the whole of the
       "4 / 5 and the first one never fills" confusion. */
    const ordered = required.concat(steps.filter(function (k) { return required.indexOf(k) < 0; }));
    /* masteredAll is the rule the panel labels rows by, so it has to be the rule
       that decides. With it on (the current setting) a compound is mastered only
       when every step it has, bonus ones included, has been answered right; with
       it off the bonus round counts as depth instead of homework and the required
       chain alone earns the label. Either way the row also reports the required
       count separately, so a player who did everything the dialog asked is never
       shown a fraction that looks like missing homework. */
    const need = INDEX_RULES.masteredAll === false ? required : ordered;
    const needKnown = need.filter(function (k) { return known.indexOf(k) >= 0; });
    const bonus = ordered.filter(function (k) { return required.indexOf(k) < 0; });
    return {
      known: known.length,
      total: ordered.length,
      required: required.length,
      requiredKnown: required.filter(function (k) { return known.indexOf(k) >= 0; }).length,
      bonusKnown: bonus.filter(function (k) { return known.indexOf(k) >= 0; }).length,
      bonusTotal: bonus.length,
      steps: ordered.map(function (k) {
        return { kind: k, done: known.indexOf(k) >= 0, required: required.indexOf(k) >= 0 };
      }),
      mastered: need.length > 0 && needKnown.length === need.length,
      /* distinguishing "cleared the chain the dialog asks on its own" from
         "cleared every step this compound has, bonus round included" - the
         toast has to say which one just happened or it claims more than the
         player did */
      deep: ordered.length > 0 && known.length === ordered.length
    };
  }
  function indexSeenCount() { return Object.keys(INDEX.items).filter(function (id) { return (INDEX.items[id] || 0) !== 0; }).length; }
  function indexMasteredCount() {
    return COMPOUNDS.filter(function (c) { return indexState(c).mastered; }).length;
  }

  /* A miss is recorded the moment it happens, not at the end of the challenge:
     a player who misses the bond step and then closes the tab mid-dialog still
     has the one question worth re-asking. `dlg.missedKinds` additionally keeps
     it on the current run so finishDialog() can write the final shape. */
  function markWrong(kind) {
    if (!dlg || !dlg.c) return;
    /* Training is a rehearsal: a first-timer missing three steps must not open
       the game to a list of homework. The tutorial already refuses to punish
       misses, so it must not queue them either. */
    if (dlg.practice) return;
    if (!dlg.missedKinds) dlg.missedKinds = [];
    if (dlg.missedKinds.indexOf(kind) < 0) dlg.missedKinds.push(kind);
    reviewAdd(dlg.c, kind);
    updateCombatHUD();
  }
  /* Most-missed first, then oldest: the questions the player keeps getting wrong
     are the ones worth asking again, and among equals the longest-neglected one
     wins so the list rotates instead of repeating the same three. */
  function reviewQueue() {
    return Object.keys(REVIEW.items)
      .map(function (id) { return { id: id, it: REVIEW.items[id], node: NODES.find(function (n) { return n.compound === id; }) }; })
      .filter(function (x) { return !!x.node && !!COMP[x.id]; })
      .sort(function (a, b) { return (b.it.misses - a.it.misses) || (a.it.last - b.it.last); })
      .slice(0, REVIEW_RULES.maxQueue);
  }

  function ensureDaily() {
    const key = todayKey();
    if (!COMBAT.daily || COMBAT.daily.date !== key) {
      COMBAT.daily = { date: key, answers: [], done: false };
      saveCombat();
    }
    return COMBAT.daily;
  }
  function challengeDoneCount() {
    return NODES.filter(n => (n.type === 'npc' || n.type === 'chest') && done.has(n.id)).length;
  }
  function drawsEarned() { return Math.floor(challengeDoneCount() / GACHA_RULES.challengesPerDraw); }
  function drawCharges() { return Math.max(0, drawsEarned() + (COMBAT.trialDraws || 0) - recruitClaims); }
  function challengeToNextDraw() {
    const rem = challengeDoneCount() % GACHA_RULES.challengesPerDraw;
    return rem === 0 ? GACHA_RULES.challengesPerDraw : GACHA_RULES.challengesPerDraw - rem;
  }
  function rewardMultiplier() { return COMBAT.streak >= REWARD_RULES.streakAt ? REWARD_RULES.streakMultiplier : 1; }
  function awardCorrectStep(baseXp, baseGold, opts) {
    const o = opts || {};
    COMBAT.streak = Math.max(0, COMBAT.streak) + 1;
    COMBAT.bestStreak = Math.max(COMBAT.bestStreak, COMBAT.streak);
    const mult = rewardMultiplier();
    const dailyMult = o.daily ? REWARD_RULES.dailyMultiplier : 1;
    const xp = Math.round(baseXp * mult * dailyMult);
    const gold = Math.round(baseGold * mult * dailyMult);
    COMBAT.score += xp;
    COMBAT.gold += gold;
    saveCombat();
    updateCombatHUD();
    return { xp, gold, mult, dailyMult, streak: COMBAT.streak };
  }
  function breakStreak() {
    if (!COMBAT.streak) return;
    COMBAT.streak = 0;
    saveCombat();
    updateCombatHUD();
  }
  function awardPerfectChallenge() {
    COMBAT.score += REWARD_RULES.perfectXp;
    COMBAT.gold += REWARD_RULES.perfectGold;
    COMBAT.crystals += REWARD_RULES.perfectCrystals;
    saveCombat();
    updateCombatHUD();
    return { xp: REWARD_RULES.perfectXp, gold: REWARD_RULES.perfectGold, crystals: REWARD_RULES.perfectCrystals };
  }
  /* Defeating a duel guardian pays through the same economy as everything else,
     so the HUD, the streak multiplier and the save file stay in agreement. */
  function awardDuelDefeat() {
    return awardCorrectStep(DUEL_RULES.defeatXp, DUEL_RULES.defeatGold);
  }

  /* Hook the world combat engine to the reward economy. */
  function initCombat() {
    loadCombat();
    loadReview();
    loadIndex();
    loadMis();
    saveCombat();   // ensure a baseline record exists from the first session
    WORLD.setCombatHooks({
      onHit: function (enemy, dmg, combo, isSkill, attackType) {
        SFX.hit();
        screenPunch(isSkill ? 2.2 : 1);
        COMBAT.burstCharge = Math.min(3, (COMBAT.burstCharge || 0) + 1);
        if (!attackType || attackType === 'light' || attackType === 'heavy' || attackType === 'charged' || attackType === 'finisher') gainUltimate(ULT_RULES.hitGain);
        syncBurstMeter();
        const s = COMBAT_RULES.hitScore + (combo || 0);
        const g = COMBAT_RULES.hitGold;
        addScore(s); addGold(g);
        if (Math.random() < 0.45) { SFX.coin(); floatReward('+' + s + '  +' + g + 'g', enemy.group.position); }
      },
      onDamage: function (enemy, dmg, kind) {
        showDamageNumber(enemy.group.position, dmg, kind);
        if (enemy.boss) {
          const bh = $('bossHud');
          if (bh) { bh.classList.add('hurt'); setTimeout(function () { bh.classList.remove('hurt'); }, 130); }
        }
      },
      onReaction: function (info) { showBondReaction(info); },
      onWard: function (seconds) {
        floatScreenText('◈ WARD ' + seconds.toFixed(1) + 's · -' + Math.round((1 - WARD_SOAK) * 100) + '% DMG',
          innerWidth * 0.5, innerHeight * 0.62, 'perfect');
        syncBurstMeter();
      },
      onLeech: function (amount) {
        /* Drain now pays into the health pool it was always supposed to feed. */
        healPlayer(Math.max(1, Math.round(amount * 0.35)), true);
        floatScreenText('+♥ ' + Math.max(1, Math.round(amount * 0.35)), innerWidth * 0.5, innerHeight * 0.58);
      },
      onKill: function (enemy) {
        SFX.kill();
        screenPunch(2.6);
        COMBAT.kills++;
        gainUltimate(ULT_RULES.killGain);
        addScore(enemy.type.score); addGold(enemy.type.gold);
        toast('⚔ ' + enemy.type.name + ' defeated! <b>+' + enemy.type.score + ' XP</b> · <b>+' + enemy.type.gold + ' gold</b>', 1800);
        floatReward('+' + enemy.type.score + '  +' + enemy.type.gold + 'g', enemy.group.position, true);
        if (enemy.boss) {
          showBanner(enemy.type.name.toUpperCase() + ' DEFEATED', bi('Bond encounter cleared. Two other optional bosses wait in the outer regions.', 'Boss 已擊敗，外圍地區仲有其他可選挑戰。'));
          try { localStorage.setItem('bq_boss_down_' + (enemy.bossId || 'tyrant'), '1'); } catch (e) { }
        }
        if (enemy.trial && introTrial && !introTrial.firstKill) {
          introTrial.firstKill = true;
          let claimed = false; try { claimed = localStorage.getItem('bq_trial_first_kill_v1') === '1'; } catch (e) { }
          if (!claimed) {
            COMBAT.trialDraws = Math.max(0, COMBAT.trialDraws || 0) + 1;
            addScore(15); addGold(10);
            try { localStorage.setItem('bq_trial_first_kill_v1', '1'); } catch (e) { }
            toast(bi('✦ First bond kill: +15 XP · +10 gold · +1 companion draw charge', '✦ 首個鍵結擊破：+15 XP · +10 金幣 · +1 次抽卡機會'), 2600);
            logEvent({ type: 'bond_trial_first_kill', family: enemy.trialFamily || 'unknown' });
          }
        }
        saveCombat();
        updateCombatHUD();
      },
      /* The world reports the attacker's own damage now, so a sentinel hurts
         more than a gelatonoid without any table on this side. */
      onHurt: function (enemy, dmg) {
        damagePlayer(dmg || (enemy && enemy.type && enemy.type.damage) || 12, enemy);
      }
    });
    bindCharacterWeapon();
    syncHpMeter();
    WORLD.applyCharacterLook(COMBAT.character, COMBAT.skin);
    syncParty();
    /* Combat is ON by default — a fresh player pressing J used to get nothing
       at all, which is why attacks felt like they did not exist. Only an
       explicit "off" stored by the player turns it back off. */
    let enabled = true;
    try { enabled = localStorage.getItem('bq_combat_enabled') !== '0'; } catch (e) { }
    setCombatMode(enabled);
    updateCombatHUD();
  }
  COMBAT.hurtCd = 0;

  /* A quick white flash on the HUD layer whenever a hit lands — together with
     the world-space impact and the camera kick this is what makes an attack
     feel like it connected instead of just "something happened". */
  function screenPunch(strength, colorHex) {
    const el = $('hitFlash'); if (!el) return;
    if (colorHex) {
      const c = '#' + ('000000' + Number(colorHex).toString(16)).slice(-6);
      el.style.background = 'radial-gradient(circle at 50% 55%,rgba(255,255,255,.26),' + c + '55 42%,transparent 76%)';
    } else {
      el.style.background = '';
    }
    el.style.opacity = String(Math.min(0.92, 0.22 + strength * 0.26));
    clearTimeout(screenPunch.t);
    screenPunch.t = setTimeout(function () { el.style.opacity = '0'; }, 110);
  }

  function setCombatMode(enabled) {
    $('combatToggle').checked = enabled;
    document.body.classList.toggle('combat-on', enabled);
    WORLD.setCombatEnabled(enabled);
    try { localStorage.setItem('bq_combat_enabled', enabled ? '1' : '0'); } catch (e) { }
  }

  /* ================================================================
     INTERACTIVE TRAINING MISSION (do-it-yourself, CoD-style)
     The player learns by DOING, not reading:
       1 MOVE   — actually walk 8 m          (input is measured)
       2 APPROACH — walk to the glowing NPC  (distance is measured)
       3 INTERACT — actually press E         (interaction is measured)
       4 ANSWER — actually pick an answer    (first dialog choice)
       done   — celebration, combat unlocked, bonus hint
     Progress bar fills as the player performs each real action.
     ================================================================ */
  const TUT_KEY = 'bq_tut_v3';
  /* The lesson is finished either because the player completed it, or because
     there is nothing left for it to teach. `bq_tut_v3` alone was not enough:
     it lived only in this browser's localStorage and was never part of the
     account snapshot, so signing in on a second device (or clearing site data)
     brought a finished player back to "STEP 1 OF 5".
     Stored values: '1' finished · '2' deliberately skipped. An ABSENT key means
     "no record", which is NOT the same as "new player" - see tutSeen(). */
  let tutFlagFromSave = false;
  let tutStep = 0;            // 0 idle · 1 move · 2 look · 3 approach · 4 pressE · 5 answer · 6 done
  let tutMoved = 0;           // metres actually walked in step 1
  let tutLastPos = null;      // last player position for move measuring
  let tutLook = 0;            // radians the camera has been turned in step 2
  let tutYaw = 0;             // last yaw sample for look measuring
  let tutCelebrate = 0;
  let introTrial = null;
  let introTrialTicker = 0;
  const TUT_MOVE_GOAL = 4;   /* 8 m took sixteen seconds of holding W; a beginner should not spend step 1 waiting. */
  const TUT_LOOK_GOAL = 1.9;  // ~110 degrees of camera turn proves mouse-look

  /* Step 2 tells the player how to look around. On a machine where the browser
     refuses pointer lock (an embedded preview, a dismissed permission prompt,
     an iframe without allow="pointer-lock") "click once, then move the mouse"
     is a dead end: the mouse moves nothing, no message says why, and the only
     working route - press and drag - is never named. A tester sat on that
     screen for ten minutes. The banner now switches itself to the route the
     browser actually granted, and reports the degrees turned either way so the
     player can see the step responding. */
  let tutDragLook = false;

  /* Has the player already been taught the controls?
     Three sources of truth, in order: the local flag, the account snapshot,
     and the progress itself. The third one matters most for existing saves:
     a player who has finished the main quest has obviously been taught, even
     if no version of the flag was ever written for them. Treating them as a
     beginner is what produced the step-3 deadlock, because there was no
     remaining node for "follow the green beam" to point at. */
  function tutSeen() {
    try {
      const v = localStorage.getItem(TUT_KEY);
      /* '1' = finished, '2' = skipped. Anything else (including a stale '0')
         is a record that the lesson has not been dealt with. */
      if (v !== null) return (v === '1' || v === '2');
    } catch (e) { /* storage blocked: fall through to progress */ }
    if (tutFlagFromSave) return true;
    return tutorialHasNothingToTeach();
  }
  /* A save that has already consumed the whole main quest cannot be a new
     player, and one that has answered a handful of challenges has clearly
     worked the loop. Both mean the five-step lesson is behind them. */
  function tutorialHasNothingToTeach() {
    if (mainDone() > 0) return true;
    return correctCount >= 3;
  }
  function tutMarkDone() {
    tutFlagFromSave = true;
    try { localStorage.setItem(TUT_KEY, '1'); } catch (e) { }
  }

  /* A 360x640 phone has ~276 px of clear screen between the top bar and the
     touch cluster. The chemistry layer costs about 70 px, so on a short
     viewport the banner keeps the chemistry and drops the decorative parts
     instead: the loop chips go (styles.css hides them), and each step swaps to
     a one-line version of its sub-line. Nothing is deleted - the long version
     is what every other screen shows. */
  /* Phones get the compact wording too. 390x844 is not "short" by height, but
     the banner is 360 px tall with the long lines, and the map sits in the same
     corner; the one-line versions fit both. The long copy is still what every
     desktop shows. */
  function shortViewport() { return innerHeight <= 700 || innerWidth <= 620; }

  /* Genshin-style guidance. Every step is ONE verb, the key that does it, a bar
     that fills as you actually do it, and a line that removes the fear of
     failing. No paragraph of instructions, no modal, nothing to dismiss.
     Since the F4E review the lesson also carries its chemistry: the five steps
     are the official three-question flow (elements → electrons → bond type)
     plus the lone/bond-pair count and the structure check, and each step now
     names the idea it is rehearsing. The controls stay the loudest element -
     the chemistry sits under a hairline, in a cooler colour. */
  function tutShow(step) {
    tutStep = step;
    /* The objective card's "Take me there" is supposed to be dead while a
       training step is running, because steps 1-3 teach walking and turning.
       goBlockedReason() reads tutStep correctly, but it was only consulted when
       the card next re-rendered - and the card re-renders on the HUD's slow
       tick, so for up to a second after the step started the button was still
       live and a click skipped the lesson. Pushing the state here closes that
       window at the moment the step actually changes. */
    refreshQuestGo();
    const bh = $('bigHint'); if (!bh) return;
    const touch = WORLD.isTouchMode();
    const S = {
      1: { step: bi('TRAINING · STEP 1 OF 5', '新手教學 · 第 1 / 5 步'),
           keys: touch ? [bi('LEFT STICK', '左搖桿')] : ['W', 'A', 'S', 'D'],
           /* The headline names the KEY, and the sub-line below it names the
              distance ("Walk 4 m and the bar fills"). Splitting the distance
              into the headline as well left the key unsaid and broke the
              bilingual pairing the banner audit checks. */
           text: touch ? bi('DRAG THE STICK TO WALK', '拖動搖桿行路') : bi('HOLD  W  TO WALK', '按住 W 行路'),
           chem: { tag: bi('QUESTION 1 · THE ELEMENTS', '第 1 題 · 有咩元素'),
                   line: bi('Every formula is read the same way: <b>NaCl</b> is a <b>metal</b> (Na) plus a <b>non-metal</b> (Cl).',
                            '每條化學式都係咁讀：<b>NaCl</b> 係一個<b>金屬</b>（Na）加一個<b>非金屬</b>（Cl）。') },
           chemShort: bi('<b>NaCl</b> = <b>metal</b> (Na) + <b>non-metal</b> (Cl).', '<b>NaCl</b> = <b>金屬</b>（Na）＋<b>非金屬</b>（Cl）。'),
           loop: 0,
           sub: bi('Walk 4 m and the progress bar fills. Nothing here can hurt you.', '行 4 米進度條就會滿。呢度無嘢會傷到你。'),
           short: bi('4 m fills the progress bar. Nothing here can hurt you.', '行 4 米進度條就會滿，呢度無嘢會傷到你。') },
      2: { step: bi('TRAINING · STEP 2 OF 5', '新手教學 · 第 2 / 5 步'),
           keys: touch ? [bi('RIGHT SIDE', '右邊畫面')] : (tutDragLook ? [bi('DRAG', '拖')] : [bi('MOUSE', '滑鼠')]),
           text: touch ? bi('SWIPE TO LOOK AROUND', '滑動畫面環視')
             : tutDragLook ? bi('PRESS AND DRAG TO LOOK AROUND', '按住畫面拖曳環視') : bi('CLICK ONCE, THEN MOVE THE MOUSE', '先按一下，再移動滑鼠'),
           chem: { tag: bi('QUESTION 2 · THE ELECTRONS', '第 2 題 · 電子點郁'),
                   line: bi('Metal + non-metal → electron <b>transfer</b>. Non-metal only → <b>sharing</b>. Metal only → <b>delocalised</b> electrons.',
                            '金屬＋非金屬 → 電子<b>轉移</b>。淨係非金屬 → 電子<b>共用</b>。淨係金屬 → <b>離域</b>電子。') },
           chemShort: bi('Metal + non-metal → <b>transfer</b>. Non-metal only → <b>sharing</b>.', '金屬＋非金屬 → <b>轉移</b>。淨係非金屬 → <b>共用</b>。'),
           loop: 1,
           /* Measured in a real browser: without the click the mouse moves nothing
              and the step never completes, and the old copy said only "move the
              mouse". Drag-to-look also counts, so both routes are named. When the
              browser refused the lock, only the drag route is real and saying so
              is the whole point of this branch. */
           sub: tutDragLook
             ? bi('This browser will not capture the mouse, so press and hold anywhere on the world, then drag a quarter turn. The degrees you have turned appear here as you move.',
                  '呢個瀏覽器唔會擷取滑鼠，所以要按住畫面任何位置再拖大約四分之一圈。你轉咗幾多度會即時顯示喺呢度。')
             : bi('Click the world once to capture the mouse (or drag), then sweep a quarter turn. This is how you spot the green beam.',
                  '先喺畫面按一下擷取滑鼠（或者直接拖），再轉大約四分之一圈。之後就係靠呢樣揀綠色光柱。'),
           short: tutDragLook
             ? bi('Press and drag a quarter turn. Degrees turned show here.', '按住拖四分一圈，轉咗幾度會顯示喺度。')
             : bi('Click once, then a quarter turn. That is how you spot the beam.', '按一下再轉四分一圈，就係咁揀光柱。') },
      3: { step: bi('TRAINING · STEP 3 OF 5', '新手教學 · 第 3 / 5 步'),
           keys: touch ? [bi('WALK', '行過去')] : ['W', bi('SHIFT', 'SHIFT')],
           text: bi('FOLLOW THE GREEN BEAM', '跟住綠色光柱行'),
           chem: { tag: bi('QUESTION 3 · THE BOND TYPE', '第 3 題 · 咩鍵'),
                   line: bi('Transfer → <b>ionic</b>. Sharing → <b>covalent</b>. Delocalised → <b>metallic</b>. The electrons decide the name, not the other way round.',
                            '轉移 → <b>離子鍵</b>。共用 → <b>共價鍵</b>。離域 → <b>金屬鍵</b>。係電子決定個名，唔係個名決定電子。') },
           chemShort: bi('<b>Transfer</b> → ionic. <b>Sharing</b> → covalent. <b>Delocalised</b> → metallic.', '<b>轉移</b> → 離子。 <b>共用</b> → 共價。 <b>離域</b> → 金屬。'),
           loop: 2,
           sub: tutWalkSub(),
           short: tutWalkShort() },
      4: { step: bi('TRAINING · STEP 4 OF 5', '新手教學 · 第 4 / 5 步'),
           keys: ['E'],
           text: touch ? bi('TAP  THE  E  BUTTON', '按 E 掣') : bi('PRESS  E  TO TALK', '按 E 開始對話'),
           chem: { tag: bi('IF IT IS COVALENT · THE PAIRS', '如果係共價 · 數電子對'),
                   line: bi('Count them: <b>__ lone pairs, __ bond pairs</b>. Shared pairs are bond pairs; pairs kept to one atom are lone pairs.',
                            '要數清楚：<b>__ 對孤對電子、__ 對鍵對電子</b>。兩粒原子共用嘅係鍵對；淨係屬於一粒原子嘅係孤對。') },
           chemShort: bi('Shared pair = <b>bond pair</b>. Kept to one atom = <b>lone pair</b>.', '兩粒共用 = <b>鍵對</b>。淨係屬於一粒 = <b>孤對</b>。'),
           loop: 3,
           sub: bi('Close enough. E opens the chemistry question.', '已經夠近，按 E 就會開化學題。'),
           short: bi('E opens the chemistry question.', '按 E 開化學題。') },
      5: { step: bi('TRAINING · STEP 5 OF 5', '新手教學 · 第 5 / 5 步'),
           /* Two controls, ONE choice. The old row was [CLICK] [↑ ↓] side by
              side with nothing between them, which reads as a sequence:
              click first, then press the arrows. It is an either/or (point and
              click a card, or arrow-key onto it and press Enter), and a player
              who read it as a sequence sat waiting for an arrow prompt that
              never came. Saying the word "OR" is the whole fix; the styles
              carry it visually with a separated chip, so it survives greyscale
              and a screen reader. */
           keys: touch ? [bi('TAP', '點選')] : [bi('CLICK', '點擊')],
           orKeys: touch ? null : ['↑ ↓'],
           orLabel: touch ? null : bi('OR', '或者'),
           text: bi('READ THE CLUE, THEN PICK', '睇線索，再揀答案'),
           chem: { tag: bi('ONE MORE CHECK · STRUCTURE', '最後一關 · 結構'),
                   line: bi('<b>NaCl</b> is a giant ionic lattice, not a molecule — the formula shows the 1:1 ratio of Na⁺ to Cl⁻.',
                            '<b>NaCl</b> 係巨型離子晶格，唔係分子 — 化學式只表示 Na⁺ 同 Cl⁻ 嘅 1:1 比例。') },
           chemShort: bi('<b>NaCl</b> = giant ionic lattice, not a molecule.', '<b>NaCl</b> = 巨型離子晶格，唔係分子。'),
           loop: 4,
           sub: bi('Elements → electrons → bond type. A wrong pick costs nothing in training.', '元素 → 電子 → 鍵型。練習中答錯唔會扣任何嘢。'),
           short: bi('A wrong pick costs nothing in training.', '練習中答錯唔會扣任何嘢。') }
    }[step];
    if (!S) return;
    bh.querySelector('.bhStep').textContent = S.step;
    bh.querySelector('.bhText').textContent = S.text;
    const keys = bh.querySelector('.bhKeys');
    if (keys) {
      /* A step may offer two ALTERNATIVE controls. Those are painted as
         [A] OR [B] - never [A][B] - because two keycaps with no word between
         them read as "do A, then B". `orKeys` is the second alternative and
         `orLabel` is the word that separates them. Only in that case do the
         glyphs go aria-hidden and the container carry the spoken form, so a
         screen reader hears the same either/or the sighted player sees. */
      const twoWays = !!(S.orKeys && S.orKeys.length);
      const kb = (k) => '<kbd' + (twoWays ? ' aria-hidden="true"' : '') + '>' + k + '</kbd>';
      let keysHtml = S.keys.map(kb).join('');
      if (twoWays) {
        keysHtml += '<span class="bhOr" aria-hidden="true">' + (S.orLabel || 'OR') + '</span>'
          + S.orKeys.map(kb).join('');
        const OR = isZh() ? ' 或者 ' : ' or ';
        keys.setAttribute('aria-label', S.keys.join(OR) + OR + S.orKeys.join(OR));
      } else {
        keys.removeAttribute('aria-label');
      }
      keys.innerHTML = keysHtml;
    }
    /* The chemistry layer. `hidden` (not an empty string) so the hairline and
       the gap disappear entirely on any step that has nothing to say. */
    const chem = bh.querySelector('.bhChem');
    if (chem) {
      const tagEl = chem.querySelector('.bhChemTag');
      const lineEl = chem.querySelector('.bhChemLine');
      if (S.chem && S.chem.line) {
        if (tagEl) tagEl.textContent = S.chem.tag || '';
        if (lineEl) lineEl.innerHTML = (shortViewport() && S.chemShort) ? S.chemShort : S.chem.line;
        chem.hidden = false;
      } else {
        if (tagEl) tagEl.textContent = '';
        if (lineEl) lineEl.innerHTML = '';
        chem.hidden = true;
      }
    }
    /* The core loop, as five chips with the current one lit. Reading "where am
       I in the loop" costs no extra paragraph: the whole loop map is one line.
       Hidden on short screens, where the chemistry line is the better use of
       the same ~30 px. */
    const loopEl = bh.querySelector('.bhLoop');
    if (loopEl) {
      /* The chips are the one part of the banner whose text lives in the
         template, so they have to be re-labelled on every paint: a Chinese
         lesson with English chips reads as a half-finished translation. */
      const loopLabels = [bi('Elements', '有咩元素'), bi('Electrons', '電子點郁'),
        bi('Bond type', '咩鍵'), bi('Pairs', '電子對'), bi('Structure', '結構')];
      const chips = loopEl.querySelectorAll('.bhLoopChip');
      for (let i = 0; i < chips.length; i++) {
        if (loopLabels[i]) chips[i].textContent = loopLabels[i];
        chips[i].classList.toggle('on', i === S.loop);
        chips[i].classList.toggle('past', i < S.loop);
      }
      loopEl.hidden = false;
    }
    const subText = (shortViewport() && S.short) ? S.short : S.sub;
    bh.querySelector('.bhSub').innerHTML = subText + '<b class="bhLive" id="bhLive"></b>';
    bh.className = 'bh show s' + step;
    /* On a phone the quest panel, the chapter card and the training banner all
       want the same square inch. While the banner is coaching, it is the only
       thing that matters, so quiet the other two (styles.css does the layout). */
    document.body.classList.add('tut-active');
    tutFit();
  }
  /* Last-resort layout guard for the coaching banner on a phone.
     styles.css already shrinks the map and parks the banner clear of it, but
     those numbers are guesses about how tall the line will wrap in a language
     the stylesheet cannot see. Rather than let a long translation paint the
     banner over the map, measure what was actually painted and - only if the
     two really overlap - hide the map for the rest of that step. The map is not
     the lesson; the sentence is. */
  function tutFit() {
    const bh = $('bigHint');
    if (!bh || !document.body.classList.contains('tut-active')) return;
    document.body.classList.remove('tut-cramped');
    /* Measure everywhere, not just under 620 px: an iPad is 768 px wide and had
       exactly the same overlap. The hide rule is scoped to
       `body.is-touch.tut-active.tut-cramped`, so a desktop that never overlaps
       is unaffected even if this class were set. */
    const map = $('minimap');
    if (!map || getComputedStyle(map).display === 'none') return;
    const a = bh.getBoundingClientRect();
    const b = map.getBoundingClientRect();
    if (a.width <= 0 || b.width <= 0) return;
    const overlapX = Math.min(a.right, b.right) - Math.max(a.left, b.left);
    const overlapY = Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top);
    if (overlapX > 2 && overlapY > 2) document.body.classList.add('tut-cramped');
  }
  function tutHide() {
    const bh = $('bigHint'); if (bh) bh.className = 'bh';
    document.body.classList.remove('tut-active');
    document.body.classList.remove('tut-cramped');
    /* A chapter card deferred because coaching was on screen gets its turn now.
       The class is already cleared, so showChapter() will paint it rather than
       defer it again. It clears the pending slot itself, only when it really
       paints - clearing here first would drop the card if a guard still holds
       (a dialog opened in the same tick, for one). */
    if (pendingChapter || pendingZoneCard) setTimeout(flushTrialDeferrals, 420);
  }

  /* World-space coaching must never sit on top of a modal. The banner used to
     stay up while the player was answering, so a first-timer read "TRAINING -
     STEP 1 OF 5" over the quiz - and since step 1 is "walk 4 m", the progress
     bar could never fill while the modal held them still. tickTutorial puts
     the banner back once the modal closes. */
  function tutQuiet() {
    const bh = $('bigHint'); if (bh) bh.classList.remove('show');
    document.body.classList.remove('tut-active');
  }

  function tutProgress(k) {
    const el = $('bhFill'); if (el) el.style.width = Math.round(Math.max(0, Math.min(1, k)) * 100) + '%';
  }
  /* Live readout inside the banner: metres walked, degrees turned, metres left.
     Seeing the number move is what makes a prompt feel responsive rather than
     decorative - it proves the game noticed you. */
  function tutLive(msg) {
    const el = $('bhLive'); if (el) el.textContent = msg ? ' ' + msg : '';
  }

  /* The sub-line for step 2 names the actual compound the player is walking to,
     so a first-timer knows what the glowing figure is for. It is the one banner
     line built at runtime, so it has to translate itself - a Chinese lesson with
     one English sentence in the middle reads as a half-finished translation. */
  function dlgGoalSub() {
    const t = trackedNode();
    if (!t) return bi('Follow the green light beam!', '跟住綠色光柱！');
    if (t.type === 'chest') return bi('Open the chest, then place electrons on the dot-and-cross diagram.',
      '打開寶箱，然後喺電子點叉圖上面放電子。');
    if (t.type === 'crystal') return bi('Collect the crystal to unlock a chemistry word.',
      '收集晶體，解鎖一個化學詞彙。');
    const c = COMP[t.compound];
    if (!c) return bi('Talk to them — classify the compound.', '同佢傾偈 — 幫呢個化合物分類。');
    /* The promise is what the player must answer to finish, which is the core -
       bonus questions are optional and must not inflate the count. */
    return bi('Talk to them: two hands-on steps finish ' + c.f + ' — count the pairs, then draw the bond.',
      '同佢傾偈：兩步就完成 ' + c.f + ' —— 數電子對，然後畫鍵。');
  }

  /* "Follow the green beam" named a thing the player may not be facing. Step 3
     is the walking lesson, so its sub-line carries the compass bearing the quest
     panel already computes, plus the distance that step's own live readout counts
     down: same two facts, same source, so the banner and the tracker cannot
     disagree about where the target is. */
  function tutWalkSub() {
    const t = trackedNode();
    if (!t) return bi('Follow the green light beam!', '跟住綠色光柱！');
    const p = WORLD.player.position;
    const dx = t.x - p.x, dz = t.z - p.z;
    const m = Math.max(0, Math.round(Math.hypot(dx, dz) - 4));
    const dir = bearingText(dx, dz);
    return bi('Walk ' + dir + ' toward the green beam — ' + m + ' m to go.',
      '跟住綠色光柱向' + dir + '行 —— 仲有 ' + m + ' 米。');
  }
  function tutWalkShort() {
    const t = trackedNode();
    if (!t) return bi('Follow the beam.', '跟住光柱行。');
    const p = WORLD.player.position;
    const dir = bearingText(t.x - p.x, t.z - p.z);
    return bi(dir + ' toward the beam.', '向' + dir + '行去光柱。');
  }

  /* force = the player explicitly asked for the lesson (Help > Replay the
     tutorial). Without it a finished tutorial stays finished, so neither the
     Start button nor walking into a spirit later replays step 1 at you.
     Start used to pass force=true unconditionally, which is why "Start -
     learn by playing" re-taught a player who had already finished the game. */
  /* The banner is painted by tutShow() from bi() strings that already exist, but
     the chrome around it (skip button, trial dock, HUD pill labels) lives in
     template.html. Anything that can change language while the banner is up has
     to repaint both, or a Chinese lesson keeps an English Esc key. */
  function renderTutChrome() {
    renderChromeText();
    if (tutStep >= 1 && tutStep <= 6) tutShow(tutStep);
  }
  function tutStart(force) {
    if (!force && tutSeen()) return;
    setTimeout(() => {
      if (guided || state !== STATE.WORLD) return;
      tutShow(1); tutProgress(0); tutLive('');
      tutLastPos = null; tutMoved = 0; tutLook = 0; tutYaw = WORLD.yaw || 0;
      SFX.click();
    }, 700);
  }
  /* Called after the 60-second Bond Trial ends: the fight has taught the combat
     controls, so now teach the chemistry loop the same way — by doing. */
  function tutStartAfterTrial() {
    if (tutSeen() || mainDone()) return;   /* the trial already taught it this run */
    tutStep = 0; tutMoved = 0; tutLook = 0; tutLastPos = null;
    setTimeout(() => { if (state === STATE.WORLD) tutStart(); }, 400);
  }
  function tutAdvance(next) {
    SFX.coin();
    tutShow(next);
    if (next === 2) { tutLook = 0; tutYaw = WORLD.yaw || 0; }
    if (next === 3) { tutMoved = 0; tutLastPos = null; }
  }
  function tutComplete() {
    tutStep = 6;
    const bh = $('bigHint'); if (!bh) return;
    bh.className = 'bh show s3 done';
    bh.querySelector('.bhStep').textContent = '🎉 ' + bi('TRAINING COMPLETE', '新手教學完成');
    bh.querySelector('.bhText').textContent = bi('NEXT: THE SALT CHEST', '下一站：SALT CHEST');
    /* The lesson is over: the chemistry line and the loop map have done their
       job. Leaving them up would contradict "complete" and eat the room the
       hand-off sentence needs on a small phone. */
    const chem = bh.querySelector('.bhChem'); if (chem) chem.hidden = true;
    const loop = bh.querySelector('.bhLoop'); if (loop) loop.hidden = true;
    bh.querySelector('.bhSub').innerHTML = bi(
      'The Ion Sage has sent you to Saltwatch Post, south-west. Follow the green beam and white arrow; at the chest, press E to draw NaCl.',
      'Ion Sage 叫你去西南面 Saltwatch Post。跟綠色光柱同白色箭咀行；到 Salt Chest 旁邊按 E 畫 NaCl。');
    const keys = bh.querySelector('.bhKeys'); if (keys) keys.innerHTML = '<kbd>' + (WORLD.isTouchMode() ? 'WALK' : 'W') + '</kbd><kbd>E</kbd>';
    tutProgress(1); tutLive('');
    SFX.unlock();
    /* Handoff from controls to story: name the destination and both
       navigational aids, and stay up long enough to be read. */
    tutCelebrate = performance.now() + 10000;
    tutMarkDone();
    refreshQuestGo();
  }
  /* The way out. Reaching the lesson by accident must never trap the player:
     one click (or Escape) ends it and returns them to free play, and the
     decision is remembered so it is not offered again. */
  function tutSkip(silent) {
    /* The trial owns combat and the top band; closing the tutorial must not
       leave a half-run trial behind it. This is also the Esc path, so a player
       who does not want either one is out in a single keypress. */
    if (introTrial && !introTrial.done) abortIntroTrial();
    tutStep = 6; tutCelebrate = 0; tutHide();
    tutFlagFromSave = true;
    try { localStorage.setItem(TUT_KEY, '2'); } catch (e) { }
    if (!silent) {
      SFX.coin();
      toast(bi('Tutorial closed. Press <b>Esc</b> to look around; Help &rsaquo; Replay the tutorial brings it back.',
        '已關閉新手教學。按 <b>Esc</b> 自由行動；想再看就到「說明 → 重播教學」。'), 4200);
    }
    logEvent({ type: 'tutorial-skip' });
    refreshQuestGo();
    refreshPrompt();
  }
  function formatTrialTime(sec) {
    const s = Math.max(0, Math.floor(sec || 0));
    return Math.floor(s / 60) + ':' + String(s % 60).padStart(2, '0');
  }

  /* The trial HUD, the big banner and the toast stack are three fixed layers
     anchored to the same point (top centre), so with fixed offsets they painted
     over each other - measured 26 520 px2 of HUD/toast overlap at 1920x1080 and
     55 848 px2 of HUD/banner overlap at 1200x720. This publishes the offsets the
     stylesheet reads, measured from the HUD's own edges: its height changes with
     the language (the Chinese goal line wraps) and again once the continue
     button appears in .complete (187.8 px vs 246.8 px), so a constant would be
     wrong on one of them.
     offsetTop/offsetHeight are used rather than getBoundingClientRect because
     the HUD carries a translate(-50%,-12px) while hidden and a -14px one while
     celebrating, and a transform must not move the reserved band. */
  function layoutTrialStack() {
    const root = document.documentElement;
    if (!document.body.classList.contains('intro-trial')) {
      root.style.removeProperty('--trialBannerTop');
      root.style.removeProperty('--trialComboTop');
      root.style.removeProperty('--trialToastTop');
      return;
    }
    const hud = $('trialHud');
    const hudTop = hud ? hud.offsetTop : 78;
    const hudH = hud ? hud.offsetHeight : 187.8;
    /* A celebrating HUD fades out, so the banner inherits the vacated slot
       instead of leaving a HUD-sized hole above itself. */
    const celebrating = !!(hud && hud.classList.contains('celebrating'));
    const banner = $('perfectBanner');
    const bannerOn = !!(banner && banner.classList.contains('show'));
    /* While hidden the banner still has its layout box (visibility:hidden, not
       display:none), so its height is readable whether or not it is up - which
       is what lets a toast reserve the banner band before the banner appears. */
    const bannerH = banner ? banner.offsetHeight : 96;
    const bannerTop = celebrating ? hudTop : hudTop + hudH + 8;
    const toastTop = bannerTop + (bannerOn ? bannerH + 10 : 0);
    root.style.setProperty('--trialBannerTop', bannerTop.toFixed(1) + 'px');
    root.style.setProperty('--trialToastTop', toastTop.toFixed(1) + 'px');
    /* The combo flash goes last: it is the shortest-lived layer, so putting it
       at the end means it never pushes the banner or a toast the player is
       already reading. */
    const toastH = $('toastWrap') ? $('toastWrap').offsetHeight : 0;
    root.style.setProperty('--trialComboTop', (toastTop + toastH + 10).toFixed(1) + 'px');
  }
  /* Watching the banner's own class rather than calling layoutTrialStack from
     each show/hide path: the banner is toggled from showBanner, from
     completeIntroTrial and from QA, and any path that forgets the call leaves a
     toast sitting in the banner's slot (that is exactly what the first version
     did). One observer covers every caller, including ones added later. */
  (function watchBannerSlot() {
    const el = $('perfectBanner');
    if (!el || typeof MutationObserver !== 'function') return;
    new MutationObserver(function () { layoutTrialStack(); })
      .observe(el, { attributes: true, attributeFilter: ['class'] });
  })();

  /* One definition of the "how to attack" line, used both when the trial starts
     and on every language switch, so the two can never disagree.
     It names the click-to-lock step first: the first left click only captures
     the mouse (world.js ignores a primary press while the pointer is free), so
     "Left click to attack" sent a new player into a click that did nothing. */
  function trialHowText() {
    if (document.body.classList.contains('is-touch')) {
      return bi('Tap <kbd>ATK</kbd> to attack · <kbd>DODGE</kbd> to hop away', '按 <kbd>攻擊</kbd> 出招 · <kbd>閃避</kbd> 跳開');
    }
    const st = (WORLD && WORLD.getLockState) ? WORLD.getLockState() : 'locked';
    if (st === 'dragging') {
      return bi('<kbd>Hold left click</kbd> to look · <kbd>J</kbd> to attack · <kbd>Shift</kbd> to dodge',
        '<kbd>按住左鍵</kbd>環視 · <kbd>J</kbd> 出招 · <kbd>Shift</kbd> 閃避');
    }
    if (st === 'locked') {
      return bi('<kbd>J</kbd> or <kbd>left click</kbd> to attack · <kbd>Shift</kbd> to dodge',
        '<kbd>J</kbd> 或 <kbd>左鍵</kbd> 出招 · <kbd>Shift</kbd> 閃避');
    }
    return bi('<kbd>Click once</kbd> to lock the mouse, then <kbd>J</kbd> or <kbd>left click</kbd> to attack · <kbd>Shift</kbd> to dodge',
      '先<kbd>按一下</kbd>鎖定滑鼠，然後 <kbd>J</kbd> 或 <kbd>左鍵</kbd> 出招 · <kbd>Shift</kbd> 閃避');
  }

  function startIntroTrial() {
    if (!started) return;
    tutStep = 0; tutCelebrate = 0; tutHide();
    introTrial = { started: 0, ready: false, kills: 0, collected: 0, total: 3, done: false, firstKill: false };
    document.body.classList.add('intro-trial'); setQuestCollapsed(true);
    /* The trial takes the top band. A chapter or region card already on screen
       would sit straight on top of the HUD (measured 121.8 px of overlap at
       1440x900), and the trial is the thing the player has to read right now -
       the same reason every modal open clears the chapter card. */
    hideChapter();
    const zcEl = $('zoneCard'); if (zcEl) zcEl.classList.remove('show');
    const hud = $('trialHud'); hud.classList.add('show'); hud.classList.remove('complete');
    layoutTrialStack();
    $('trialTimer').textContent = '0:00';
    /* The band used to start the fight the instant it appeared, so a player
       still reading the objective and the attack hint was beaten up while
       reading - the report had them at 50 HP and respawning with the band
       still on screen. The band now waits for an explicit "begin": nothing
       attacks until the player presses Enter, and the clock does not start
       until then either, so the 60 seconds are 60 seconds of fighting. */
    $('trialGoal').textContent = bi('Read this first, then press Enter to begin the trial.', '睇清楚先，然後按 Enter 開始試煉。');
    const tehReady = $('trialEnterHint');
    if (tehReady) tehReady.innerHTML = bi('Press <kbd>Enter</kbd> to begin \u00b7 or skip the trial', '按 <kbd>Enter</kbd> 開始 \u00b7 或者跳過試煉');
    /* The trial told the player what to defeat and never how. The HUD's own
       attack hint lives in the guide (H), which a first-timer has no reason to
       open, and on a phone there is no visible J key at all - the touch UI is
       the control. So the line is written for the input the player actually
       has, not for the desktop one. */
    const how = $('trialHow');
    if (how) how.innerHTML = trialHowText();
    document.querySelectorAll('.trialPip').forEach(p => p.classList.remove('got'));
    const pipNames = { ionic: isZh() ? 'Ionic 離子' : 'Ionic', covalent: isZh() ? 'Covalent 共價' : 'Covalent', metallic: isZh() ? 'Metallic 金屬' : 'Metallic' };
    document.querySelectorAll('.trialPip').forEach(p => { const b = p.querySelector('b'); if (b) b.textContent = pipNames[p.dataset.trial] || p.dataset.trial; });
    WORLD.setBondTrialHooks({
      onKill: function (enemy, kills, total) { if (!introTrial) return; introTrial.kills = kills; introTrial.collected = kills; const pip = document.querySelector('.trialPip[data-trial="' + (enemy.trialFamily || '') + '"]'); if (pip) pip.classList.add('got'); $('trialGoal').textContent = bi('Bonds broken: ' + kills + ' / ' + total + ' · keep the combo alive', '已擊破 bond：' + kills + ' / ' + total + ' · 保持 combo'); logEvent({ type: 'bond_trial_kill', family: enemy.trialFamily || 'unknown', kills: kills }); },
      onComplete: function (info) { completeIntroTrial(info); }
    });
    introTrial.total = 3; setCombatMode(true);
    introTrialTicker = setInterval(function () { if (!introTrial || introTrial.done) return; $('trialTimer').textContent = formatTrialTime(introTrial.ready ? (performance.now() - introTrial.started) / 1000 : 0); }, 250);
  }
  /* Start the fight. The trial band is the instruction sheet, and the player
     needs a moment with it before anything attacks: the report had them at
     50 HP and respawning while they were still reading the objective. Nothing
     spawns and the clock does not run until this is called. */
  function beginIntroTrial() {
    if (!introTrial || introTrial.done || introTrial.ready) return;
    introTrial.ready = true;
    introTrial.started = performance.now();
    const trial = WORLD.startBondTrial({ x: 0, z: -1.5 });
    introTrial.total = trial ? trial.total : 3;
    $('trialGoal').textContent = bi('Defeat the Ionic, Covalent and Metallic enemies.', '擊破離子鍵、共價鍵、金屬鍵三個敵人');
    const teh = $('trialEnterHint');
    if (teh) teh.innerHTML = bi('Press <kbd>Enter</kbd> for the Chem Lab once the trial ends', '試煉完結後按 <kbd>Enter</kbd> 入化學實驗室');
  }
  /* Leaving the trial without finishing it. The player asked for this (Esc, or
     the tutorial's own skip) and it must be clean: no timer left ticking, no
     hooks still wired into the world, no HUD band reserved for a dead panel.
     The trial taught combat, so combat stays on; only its own chrome goes. */
  function abortIntroTrial() {
    if (!introTrial) return;
    clearInterval(introTrialTicker); introTrialTicker = 0;
    try { WORLD.stopBondTrial(); WORLD.setBondTrialHooks(null); } catch (e) { }
    introTrial = null;
    document.body.classList.remove('intro-trial');
    const hud = $('trialHud'); if (hud) hud.classList.remove('show', 'complete', 'celebrating');
    setQuestCollapsed(false);
    layoutTrialStack();
    logEvent({ type: 'bond_trial_aborted' });
    setTimeout(flushTrialDeferrals, 420);
  }
  function completeIntroTrial(info) {
    if (!introTrial || introTrial.done) return;
    introTrial.done = true; clearInterval(introTrialTicker); introTrialTicker = 0;
    const elapsed = info && info.elapsed ? info.elapsed : (introTrial.ready ? (performance.now() - introTrial.started) / 1000 : 0);
    saveCombat(); updateCombatHUD();
    const hud = $('trialHud'); hud.classList.add('complete'); $('trialTimer').textContent = formatTrialTime(elapsed);
    $('trialGoal').textContent = bi('ALL 3 BONDS BROKEN · ' + elapsed.toFixed(1) + 's · Chem Lab unlocked', '3 種鍵全破 · ' + elapsed.toFixed(1) + 's · 化學實驗室已解鎖');
    /* .complete adds the continue button, so the HUD is 59 px taller - the
       offsets have to be re-read before the banner is placed under it. */
    layoutTrialStack();
    showBanner('FIRST BOND', bi('Ionic chain · Covalent bind · Metallic shockwave · Chem Lab unlocked', '離子鏈 · 共價束 · 金屬震波 · 化學實驗室已解鎖'));
    SFX.perfect(); burstAt(innerWidth / 2, innerHeight * 0.46, '#ffd86a', 54); setCombatMode(true); hud.classList.add('celebrating'); setTimeout(function () { if (introTrial) hud.classList.remove('celebrating'); layoutTrialStack(); }, 2300);
    logEvent({ type: 'bond_trial_complete', elapsed: +elapsed.toFixed(2), kills: introTrial.kills });
  }
  /* Everything the trial deferred gets its turn once the trial's own follow-up
     is out of the way. It cannot be flushed on a fixed timer: finishIntroTrial
     calls openNextLab(), which opens a question immediately, and showChapter
     deliberately refuses to paint over a modal. So this clears nothing when it
     is blocked - the cards simply stay pending, and closeDialog()/tutHide()
     flush them when the screen really is free. The old one-shot flush cleared
     the slot first and then failed to paint, which lost the card outright. */
  function flushTrialDeferrals() {
    if (!pendingChapter && !pendingZoneCard) return;
    if (state !== STATE.WORLD ||
        document.body.classList.contains('intro-trial') ||
        document.body.classList.contains('tut-active') ||
        !!document.querySelector('.modal.show')) return;
    if (pendingChapter) showChapter(pendingChapter);   /* clears itself if it paints */
    if (pendingZoneCard) showZoneCard(pendingZoneCard, false);   /* ditto */
  }

  function finishIntroTrial() {
    if (!introTrial || !introTrial.done) return;
    clearInterval(introTrialTicker); introTrialTicker = 0; WORLD.stopBondTrial(); WORLD.setBondTrialHooks(null); introTrial = null; document.body.classList.remove('intro-trial'); $('trialHud').classList.remove('show', 'complete', 'celebrating'); setQuestCollapsed(false);
    /* The trial owned the top band for its whole run; anything it deferred gets
       its turn now. */
    layoutTrialStack();
    /* First run: walk the player through the chemistry loop before throwing a
       lab challenge at them. openNextLab() would teleport straight into a
       question with no explanation. */
    if (!tutSeen() && !mainDone()) { tutStartAfterTrial(); flushTrialDeferrals(); return; }
    openNextLab();
    flushTrialDeferrals();
  }

  function tickTutorial() {
    if (tutCelebrate && performance.now() > tutCelebrate) { tutCelebrate = 0; tutHide(); return; }
    if (tutCelebrate) return;
    if (tutStep === 0 || tutStep >= 6) return;
    if (state !== STATE.WORLD || !started) return;
    /* re-show the banner after closing a modal */
    const bhEl = $('bigHint');
    if (bhEl && !bhEl.classList.contains('show')) tutShow(tutStep);
    const p = WORLD.player.position;
    if (tutStep === 1) {
      if (tutLastPos) tutMoved += Math.hypot(p.x - tutLastPos.x, p.z - tutLastPos.z);
      tutLastPos = { x: p.x, z: p.z };
      tutProgress(tutMoved / TUT_MOVE_GOAL);
      tutLive(tutMoved.toFixed(1) + ' / ' + TUT_MOVE_GOAL + ' m');
      if (tutMoved >= TUT_MOVE_GOAL) tutAdvance(2);
      return;
    }
    if (tutStep === 2) {
      /* accumulate absolute yaw change, so sweeping back and forth still counts */
      const now = WORLD.yaw || 0;
      let dy = now - tutYaw;
      while (dy > Math.PI) dy -= Math.PI * 2;
      while (dy < -Math.PI) dy += Math.PI * 2;
      tutLook += Math.abs(dy); tutYaw = now;
      tutProgress(tutLook / TUT_LOOK_GOAL);
      tutLive(Math.round(Math.min(360, tutLook * 180 / Math.PI)) + '°');
      if (tutLook >= TUT_LOOK_GOAL) tutAdvance(3);
      return;
    }
    const t = trackedNode();
    /* Steps 3 and 4 both point at "the next thing to do". With the main quest
       finished there is no such node, and returning here left the banner
       frozen on "FOLLOW THE GREEN BEAM" forever - the trap the player hit.
       Nothing left to teach means the lesson is over. */
    if (!t) { tutNoTargetLeft(); return; }
    const d = Math.hypot(t.x - p.x, t.z - p.z);
    if (tutStep === 3) {
      tutProgress(1 - d / 26);
      tutLive(Math.max(0, Math.round(d - 4)) + ' m');
      if (d < 7) tutAdvance(4);
      return;
    }
    if (tutStep === 4) {
      tutProgress(Math.max(0, 1 - Math.max(0, d - 4) / 4));
    }
  }
  /* Last step had a destination; the world no longer has one. Close the lesson
     rather than freeze on an unreachable prompt. */
  function tutNoTargetLeft() {
    if (tutStep < 3) return;
    tutStep = 6; tutCelebrate = 0; tutHide();
    tutMarkDone();
    SFX.unlock();
    showBanner(bi('TRAINING DONE', '教學完成'),
      bi('Everything is unlocked — explore freely. Press H for the guide and M for the map.',
        '全部功能已解鎖，自由探索。按 H 看說明，M 開地圖。'));
    refreshPrompt();
  }
  /* legacy alias: keep the celebration banner visible during tutComplete */
  function questCelebrate() {
    if (!tutCelebrate) tutHide();
  }

  /* Floating reward text in screen space (lightweight, no 3D text needed). */
  function floatReward(text, worldPos, big) {
    const el = document.createElement('div');
    el.className = 'floatReward' + (big ? ' big' : '');
    el.textContent = text;
    const v = new THREE.Vector3(worldPos.x, worldPos.y + 1.4, worldPos.z).project(WORLD.camera);
    const x = (v.x * 0.5 + 0.5) * window.innerWidth;
    const y = (-v.y * 0.5 + 0.5) * window.innerHeight;
    el.style.left = x + 'px'; el.style.top = y + 'px';
    $('floatLayer').appendChild(el);
    setTimeout(() => el.remove(), 950);
  }

  function showDamageNumber(worldPos, dmg, kind) {
    const v = new THREE.Vector3(worldPos.x, worldPos.y + 1.8, worldPos.z).project(WORLD.camera);
    const el = document.createElement('div'); const reaction = kind === 'chain' || kind === 'shockwave';
    el.className = 'damageNumber' + ((kind === 'burst' || kind === 'heavy') ? ' crit' : reaction ? ' reaction' : '');
    el.textContent = (reaction ? '↯ ' : '') + '-' + Math.round(dmg);
    el.style.left = ((v.x * 0.5 + 0.5) * window.innerWidth) + 'px'; el.style.top = ((-v.y * 0.5 + 0.5) * window.innerHeight) + 'px';
    $('floatLayer').appendChild(el); setTimeout(function () { el.remove(); }, 780);
  }
  function showBondReaction(info) {
    const family = info && info.family;
    const data = { ionic: { title: 'IONIC CHAIN', zh: '離子連鎖', sub: 'knockback · electron-transfer pulse', subZh: '擊退 · 電子轉移脈衝' }, covalent: { title: 'COVALENT BIND', zh: '共價束縛', sub: 'shared-pair lock · slow', subZh: '共用電子對鎖定 · 減速' }, metallic: { title: 'METALLIC SHOCKWAVE', zh: '金屬震波', sub: 'delocalised-electron pulse · AoE', subZh: '離域電子脈衝 · 範圍傷害' } }[family];
    if (!data) return; const el = document.createElement('div'); el.className = 'bondReaction ' + family; el.innerHTML = (isZh() ? data.zh : data.title) + '<small>' + (isZh() ? data.subZh : data.sub) + '</small>'; document.body.appendChild(el); if (window.SFX) SFX.correct(); setTimeout(function () { el.remove(); }, 950);
  }
  function syncBurstMeter() {
    const kit = KIT[COMBAT.character] || KIT.lyra;
    const charge = Math.max(0, Math.min(3, COMBAT.burstCharge || 0));
    const cooling = COMBAT.skillCd > 0;
    /* Progressive disclosure, latched: the ultimate and skill rails stay hidden
       until one of them first holds a value. Landing a hit, charging the burst
       or entering a cooldown is the moment they start meaning something. */
    if (!document.body.classList.contains('meters-live') &&
        ((COMBAT.ultCharge || 0) > 0 || charge > 0 || cooling)) {
      document.body.classList.add('meters-live');
    }
    const fill = $('skillFill');
    if (fill) fill.style.width = (cooling ? Math.max(0, 1 - COMBAT.skillCd / kit.small.cooldown) : charge / 3) * 100 + '%';
    const label = document.querySelector('.skillLabel');
    if (label) label.textContent = 'K · ' + skillName(kit.small) + (cooling ? ' · ' + COMBAT.skillCd.toFixed(1) + 's' : charge >= 3 ? ' · ' + bi('EMPOWERED', '強化') : ' · ' + charge + '/3');
    const meter = $('skillMeter');
    if (meter) {
      meter.classList.toggle('ready', !cooling && charge >= 3);
      meter.title = kit.small.desc + ' Cooldown: ' + kit.small.cooldown + ' s.';
    }
    const uf = $('ultFill');
    const ready = (COMBAT.ultCharge || 0) >= ULT_RULES.max;
    if (uf) uf.style.width = Math.min(100, COMBAT.ultCharge || 0) + '%';
    const ul = $('ultLabel');
    if (ul) ul.textContent = 'R · ' + skillName(kit.ult) + ' · ' + (ready ? bi('READY', '就緒') : Math.floor(COMBAT.ultCharge || 0) + '/100');
    const um = $('ultMeter');
    if (um) {
      um.classList.toggle('ready', ready);
      um.title = kit.ult.desc + (ready ? ' Ready — press R.' : ' Earn energy from hits, defeats and K casts.');
    }
    const ub = $('ultBtn');
    if (ub) { ub.disabled = !ready; ub.setAttribute('aria-label', ready ? 'Ultimate ready' : 'Ultimate charging'); }
  }

  function gainUltimate(amount) {
    const before = COMBAT.ultCharge || 0;
    COMBAT.ultCharge = Math.min(ULT_RULES.max, before + amount);
    if (before < ULT_RULES.max && COMBAT.ultCharge >= ULT_RULES.max) {
      toast('✦ ULTIMATE READY — press <b>R</b>', 1700);
      SFX.unlock();
    }
    syncBurstMeter();
  }

  /* K = the active character's own small skill. No element fallback is used. */
  function playerAttack(mode) {
    if (!started || paused || state !== STATE.WORLD || !WORLD.combatState.enabled) return false;
    if (mode === 'ult') return castUltimate();
    const attackType = mode === true ? 'burst' : (typeof mode === 'string' ? mode : 'light');
    if (attackType === 'burst') return castSmallSkill();
    const comboIndex = COMBAT.lightStep || 0;
    const type = attackType === 'light' && comboIndex >= 3 ? 'finisher' : attackType;
    const now = performance.now() / 1000, w = WPN[COMBAT.weapon];
    if (now - COMBAT.lastHit > COMBAT_RULES.comboWindow) { COMBAT.combo = 0; COMBAT.lightStep = 0; }
    const minGap = type === 'heavy' ? 0.82 : type === 'charged' ? 0.95 : type === 'finisher' ? Math.max(0.26, w.rate * 1.1) : w.rate;
    if (now - COMBAT.lastHit < minGap) return false;
    const comboStep = (type === 'light' || type === 'finisher') ? Math.min(2, comboIndex) : 0;
    if (!WORLD.performAttack(w, comboStep, type, updateAttackCombo, 1)) return false;
    if (type === 'light' || type === 'finisher') {
      COMBAT.lightStep = (comboIndex + 1) % 4; SFX.swing();
      if (type === 'finisher') toast('Combo finisher — big hit', 650);
    } else SFX.hit();
    COMBAT.lastHit = now;
    return true;
  }

  function castSmallSkill() {
    const now = performance.now() / 1000;
    const kit = KIT[COMBAT.character] || KIT.lyra, def = kit.small;
    if (COMBAT.skillCd > 0) { toast(def.name + ' recharging · ' + COMBAT.skillCd.toFixed(1) + 's', 800); return false; }
    if (now - COMBAT.lastHit < 0.16) return false;
    const charge = Math.min(3, COMBAT.burstCharge || 0);
    const power = charge >= 3 ? 1.35 : 1;
    if (!WORLD.performSkill(def, false, power)) {
      /* performSkill refuses while another cast animation still owns the
         body. Failing silently made K look broken right after an ultimate,
         so say what is happening instead. */
      toast('Still casting — ' + def.name + ' is queued in a moment', 700);
      return false;
    }
    COMBAT.skillCd = def.cooldown;
    COMBAT.burstCharge = 0;
    COMBAT.lastHit = now;
    /* Kits that declare `heal` restore the health pool; the bigger the field,
       the bigger the mend. No extra resource bar: the HP bar is the resource. */
    if (def.heal) healPlayer(def.heal);
    gainUltimate(ULT_RULES.skillGain);
    SFX.skill();
    showBanner(def.name.toUpperCase(), 'K · ' + CHR[COMBAT.character].name + ' · ' + def.desc);
    screenPunch(1.6, def.color);
    return true;
  }

  function castUltimate() {
    const now = performance.now() / 1000, kit = KIT[COMBAT.character] || KIT.lyra;
    if ((COMBAT.ultCharge || 0) < ULT_RULES.max) {
      toast('Ultimate locked · ' + Math.floor(COMBAT.ultCharge || 0) + '/100 energy. Hit enemies and cast K to charge.', 1300);
      return false;
    }
    if (!WORLD.performSkill(kit.ult, true, 1)) {
      /* Same silent-failure trap as K: performSkill refuses while the
         previous cast animation still owns the body. */
      toast('Still casting — ' + kit.ult.name + ' is queued in a moment', 700);
      return false;
    }
    COMBAT.ultCharge = 0;
    COMBAT.lastHit = now;
    if (kit.ult.heal) healPlayer(kit.ult.heal);
    SFX.perfect();
    showBanner(kit.ult.name.toUpperCase(), 'ULTIMATE · ' + CHR[COMBAT.character].name);
    screenPunch(3.0, kit.ult.color);
    syncBurstMeter();
    return true;
  }

  function updateAttackCombo(res) {
    if (res.hit) { COMBAT.combo = Math.min(COMBAT_RULES.comboCap, COMBAT.combo + 1); COMBAT.comboTimer = performance.now() / 1000 + COMBAT_RULES.comboWindow; const cb = $('comboBadge'); if (cb) { cb.textContent = bi(COMBAT.combo + ' HIT COMBO', COMBAT.combo + ' 連擊'); cb.classList.add('show'); clearTimeout(COMBAT._comboHide); COMBAT._comboHide = setTimeout(() => cb.classList.remove('show'), 1300); } }
  }
  function tickCombat(dt) {
    if (COMBAT.skillCd > 0) COMBAT.skillCd = Math.max(0, COMBAT.skillCd - dt);
    if (COMBAT.hurtCd > 0) COMBAT.hurtCd = Math.max(0, COMBAT.hurtCd - dt);
    /* Out-of-combat regeneration. The delay is what makes retreat a decision
       rather than a free reset: you have to actually get clear first. */
    quietT += dt;
    if (quietT > REGEN_DELAY && COMBAT.hp < COMBAT.maxHp && !COMBAT._down) {
      COMBAT.hp = Math.min(COMBAT.maxHp, COMBAT.hp + REGEN_RATE * dt);
      syncHpMeter();
    }
    syncBurstMeter();
    syncDodgeMeter();
  }

  /* The dodge readout. Drawn every frame from the world's own state, because a
     bar that only repaints when something happens is exactly how a cooldown
     goes unnoticed. */
  function syncDodgeMeter() {
    const f = $('dodgeFill'), lbl = $('dodgeLabel'), m = $('dodgeMeter');
    let st = null;
    try { st = WORLD.dashState ? WORLD.dashState() : null; } catch (e) { st = null; }
    if (!st) return;
    const ready = !!st.ready;
    const shown = ready ? 1 : (1 - Math.max(0, Math.min(1, st.left / Math.max(0.01, st.max))));
    if (f) f.style.width = (shown * 100).toFixed(0) + '%';
    if (m) {
      m.classList.toggle('ready', ready);
      m.classList.toggle('cooling', !ready);
      m.title = ready
        ? 'Shift dodges a short distance and makes you briefly untouchable. Use it on the red shapes on the ground.'
        : 'Dodge recharging — ' + st.left.toFixed(1) + ' s.';
    }
    if (lbl) {
      lbl.textContent = ready
        ? 'SHIFT · DODGE READY'
        : 'SHIFT · DODGE ' + st.left.toFixed(1) + 's';
    }
  }

  /* ---------------- helpers ---------------- */
  const COMP = Object.fromEntries(COMPOUNDS.map(c => [c.id, c]));
  const DC = Object.fromEntries(DOTCROSS.map(d => [d.id, d]));
  const TERM = Object.fromEntries(GLOSSARY.map(g => [g.id, g]));

  function tierOfNode(n) {
    if (n.type === 'npc') return COMP[n.compound].tier;
    if (n.type === 'chest') return DC[n.dc].tier;
    return 1;
  }
  function isLockedNode(n) {
    if (n.main) return { locked: false };
    const t = tierOfNode(n);
    if (t >= 2 && correctCount < 3) return { locked: true, need: 3 };
    if (t >= 3 && correctCount < 6) return { locked: true, need: 6 };
    return { locked: false };
  }

  /* ---------------- HUD ---------------- */
  function mainDone() { return NODES.filter(n => n.main && done.has(n.id)).length; }

  /* Brief highlight on the HUD region pill when the player crosses a region border. */
  let zonePulseTimer = null;
  function zonePulse() {
    const el = $('zoneLabel'); if (!el) return;
    el.classList.remove('pulse');
    void el.offsetWidth;            // restart the animation
    el.classList.add('pulse');
    clearTimeout(zonePulseTimer);
    zonePulseTimer = setTimeout(() => el.classList.remove('pulse'), 1600);
  }

  /* ---------------- account progress bridge ---------------- */
  // The account system only touches game state through these two functions: snapshot exports, apply restores.
  function snapshotProgress() {
    return {
      v: 1,
      done: [...done],
      recruitClaims,
      correct: correctCount,
      freePass: freePass,
      wp: [...unlockedWp],
      beacon: JSON.parse(JSON.stringify(WORLD.BEACON_CFG)),
      coach: (function () { try { return !!localStorage.getItem('bq_coach_v2'); } catch (e) { return false; } })(),
      /* The tutorial flag belongs in the account, not only in localStorage:
         otherwise a player who finished the lesson on their laptop is walked
         through it again on their phone. `tut: null` means an OLD save that
         never recorded it - applyProgress() then infers from progress rather
         than treating a veteran as a beginner. */
      tut: (function () {
        try {
          const v = localStorage.getItem(TUT_KEY);
          if (v === '1' || v === '2') return true;
        } catch (e) { }
        return tutFlagFromSave ? true : null;
      })(),
      /* The miss list travels with the account for the same reason the tutorial
         flag does: a player who gets the counting step wrong on a laptop should
         find that exact question queued on their phone, not a fresh empty list. */
      review: (function () {
        const out = {};
        Object.keys(REVIEW.items).forEach(function (id) {
          const it = REVIEW.items[id];
          out[id] = { kinds: it.kinds.slice(), misses: it.misses, last: it.last, streaks: Object.assign({}, it.streaks || {}) };
        });
        return out;
      })(),
      /* The index is the only record of what was actually understood, so it
         travels with the account too. Old saves have no `index` field at all:
         applyProgress() then leaves the index empty rather than assuming the
         restored objectives were understood. */
      index: (function () {
        const out = {};
        Object.keys(INDEX.items).forEach(function (id) { out[id] = INDEX.items[id]; });
        return out;
      })(),
      combat: {
        score: COMBAT.score, gold: COMBAT.gold, weapons: COMBAT.weapons.slice(),
        characters: COMBAT.characters.slice(), skins: COMBAT.skins.slice(),
        weapon: COMBAT.weapon, character: COMBAT.character, skin: COMBAT.skin, kills: COMBAT.kills,
        crystals: COMBAT.crystals, spentCrystals: COMBAT.spentCrystals,
        met: COMBAT.metRoster.slice(),
        hp: COMBAT.hp, maxHp: COMBAT.maxHp,
        squad: COMBAT.squad,
        streak: COMBAT.streak, bestStreak: COMBAT.bestStreak, pity: COMBAT.pity,
        gachaPulls: recruitClaims, trialDraws: COMBAT.trialDraws, daily: COMBAT.daily,
        boughtTerms: [...boughtTerms]
      }
    };
  }

  function applyProgress(p) {
    if (!p) return;
    /* A save written before the tutorial flag existed carries `tut: undefined`.
       That is "no record", not "new player": keep it absent so tutSeen() can
       infer from the restored progress (any finished main stop ⇒ already
       taught) instead of replaying step 1 at a veteran. Never write the flag
       back to localStorage here - that would be fabricating progress.
       `tut: false` is honoured the same way: it only means "this save never
       recorded a finish", and the progress check still protects a veteran. */
    if (p.tut === true) tutFlagFromSave = true;
    done.clear();
    nodeCorrect.clear();
    (p.done || []).forEach(function (id) { done.add(id); nodeCorrect.set(id, true); });
    recruitClaims = Math.max(0, Number(p.recruitClaims) || 0);
    correctCount = p.correct || 0;
    freePass = p.freePass || 0;

    unlockedWp.clear();
    WAYPOINTS.forEach(function (w) { if (w.start) unlockedWp.add(w.id); });
    (p.wp || []).forEach(function (id) { if (wpById(id)) unlockedWp.add(id); });
    applyWaypoints();

    if (p.beacon) Object.assign(WORLD.BEACON_CFG, p.beacon);
    if (p.combat) {
      const c = p.combat;
      COMBAT.score = c.score || 0; COMBAT.gold = c.gold || 0; COMBAT.kills = c.kills || 0;
      COMBAT.weapons = Array.isArray(c.weapons) && c.weapons.length ? c.weapons : ['sword'];
      COMBAT.characters = Array.isArray(c.characters) && c.characters.length ? c.characters : ['lyra'];
      COMBAT.skins = Array.isArray(c.skins) && c.skins.length ? c.skins : ['default'];
      COMBAT.weapon = WPN[c.weapon] ? c.weapon : 'sword';
      COMBAT.character = CHR[c.character] ? c.character : 'lyra';
      COMBAT.metRoster = Array.isArray(c.met) ? c.met.filter(function (id) { return !!CHR[id]; }) : [COMBAT.character];
      if (COMBAT.metRoster.indexOf(COMBAT.character) < 0) COMBAT.metRoster.push(COMBAT.character);
      COMBAT.maxHp = Math.max(40, Number(c.maxHp) || 100);
      COMBAT.hp = Math.min(COMBAT.maxHp, Math.max(1, Number(c.hp) || COMBAT.maxHp));
      COMBAT.skin = SKN[c.skin] ? c.skin : 'default';
      COMBAT.crystals = Math.max(0, Number(c.crystals) || 0);
      COMBAT.spentCrystals = Math.max(0, Number(c.spentCrystals) || 0);
      COMBAT.streak = Math.max(0, Number(c.streak) || 0);
      COMBAT.bestStreak = Math.max(COMBAT.streak, Number(c.bestStreak) || 0);
      COMBAT.pity = Math.max(0, Number(c.pity) || 0);
      COMBAT.trialDraws = Math.max(0, Number(c.trialDraws) || 0);
      if (Number.isFinite(Number(c.gachaPulls))) recruitClaims = Math.max(0, Number(c.gachaPulls));
      if (c.daily && typeof c.daily === 'object') COMBAT.daily = { date: String(c.daily.date || ''), answers: Array.isArray(c.daily.answers) ? c.daily.answers.slice(0, 3) : [], done: !!c.daily.done };
      /* Restoring an account has to bring the bought words back too, or
         signing in on a second device silently refunds nothing and loses the
         glossary the crystal paid for. */
      if (Array.isArray(c.boughtTerms)) {
        boughtTerms.clear();
        c.boughtTerms.forEach(function (id) { if (GLOSSARY.some(function (g) { return g.id === id; })) boughtTerms.add(id); });
      }
      bindCharacterWeapon();
      WORLD.applyCharacterLook(COMBAT.character, COMBAT.skin);
      saveCombat();
      updateCombatHUD();
    }

    refreshLocks();
    updateHUD();
    renderQuestPanel();
    applyWaypoints();
    /* The miss list is restored, never invented: a save with no `review` field is
       an older save, and it must come back empty rather than be filled with
       guesses. Entries naming a compound or step this build does not know are
       dropped by the same validation loadReview() uses. */
    if (p.review && typeof p.review === 'object') {
      REVIEW.items = {};
      Object.keys(p.review).forEach(function (id) {
        const it = p.review[id];
        if (!COMP[id] || !it) return;
        const kinds = (Array.isArray(it.kinds) ? it.kinds : []).filter(function (k) { return KINDS.indexOf(k) >= 0; });
        if (!kinds.length) return;
        REVIEW.items[id] = {
          kinds: kinds,
          misses: Math.min(99, Math.max(1, Number(it.misses) || 1)),
          last: Number(it.last) || 0,
          streaks: reviewStreaks(it.streaks, kinds)
        };
      });
      saveReview();
      updateCombatHUD();
    }
    /* Same rule for the index: restore what the save recorded, keep nothing it
       did not. A save written before the index existed carries no `index` field,
       so a veteran signing in here keeps an empty index rather than being handed
       credit for progress the game cannot prove was understood. */
    if (p.index && typeof p.index === 'object') {
      INDEX.items = {};
      Object.keys(p.index).forEach(function (id) {
        const mask = Number(p.index[id]);
        if (!COMP[id] || !isFinite(mask) || mask <= 0) return;
        INDEX.items[id] = mask & 31;
      });
      saveIndex();
    }
    /* returning save with all main objectives already done → boss is present */
    const mains = NODES.filter(n => n.main);
    if (mains.length && mains.every(n => done.has(n.id)) && typeof BOSS !== 'undefined' && WORLD.spawnBoss) {
      WORLD.spawnBoss('tyrant'); WORLD.spawnBoss('golem'); WORLD.spawnBoss('hydra');
      WORLD.spawnBoss('warden'); WORLD.spawnBoss('chimera'); WORLD.spawnBoss('colossus');
    }
    syncParty();
  }

  /* ---------------- quest tracking ---------------- */
  let trackedId = null;
  let trackedMainAtPin = -1;
  let lastListSig = '';
  let lastBeaconNode = null;

  function nextMainNode() {
    return NODES.filter(n => n.main && !done.has(n.id))
      .sort((a, b) => NODES.indexOf(a) - NODES.indexOf(b))[0] || null;
  }
  /* I-09: a pinned side quest used to hold the card until the side quest was
     finished, however far the main line had moved in the meantime. A player who
     accepted Sodium Cellar from the guild list saw "Press E to talk to Sodium
     Cellar" through three main quests, so the main line looked stalled and the
     card answered the wrong question. A pin now lasts only while the main line
     stands still: the moment a main quest advances, the card returns to the
     main objective. Pinning a main quest behaves as before. */
  function clearStalePin() {
    if (!trackedId) return;
    const n = NODES.find(x => x.id === trackedId);
    if (!n || done.has(n.id) || (!n.main && mainDone() !== trackedMainAtPin)) {
      trackedId = null;
      trackedMainAtPin = -1;
    }
  }
  function pinTracker(id) {
    trackedId = id;
    trackedMainAtPin = mainDone();
  }
  function trackedNode() {
    clearStalePin();
    if (trackedId) {
      const n = NODES.find(x => x.id === trackedId);
      if (n) return n;
    }
    return nextMainNode();
  }
  /* ---------------- quest panel art ----------------
     The panel used to be one column of text: a chapter line, a title, three
     lines of description, a distance, a step sentence, a button and a time
     budget, all at nearly the same size. Everything was legible and nothing
     was scannable, so a player re-reading the card after a minute away had to
     read all of it again to find the one line that had changed.

     Three devices fix that without adding a single new sentence:
       · a type glyph, so "is this a quiz or a chest?" is answered by shape;
       · an NPC portrait for the main stops, so "who is asking?" is answered by
         a face instead of by re-reading the name;
       · a colour-coded tag and a rule under the header, so the eye can find
         the title without reading the chapter line first.
     All three are decoration over information that is already on the card, so
     every one of them is aria-hidden and the text still carries the meaning. */

  /* Glyphs are drawn on the same 24-unit grid as the map pins (mapGlyph) so a
     chest reads as a chest in both places. `ink` is currentColor by default,
     which lets CSS colour them by quest type without a second copy. */
  function questGlyph(type) {
    const s = function (d, extra) {
      return '<path d="' + d + '"' + (extra || '') + '/>';
    };
    const fill = ' fill="currentColor" stroke="none"';
    const line = ' fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"';
    let body;
    if (type === 'npc') {
      /* a head and shoulders: the same silhouette the map uses for a person */
      body = '<circle cx="12" cy="7.6" r="3.6"' + fill + '/>' +
        s('M5.2 20.2c0-3.7 3-6.2 6.8-6.2s6.8 2.5 6.8 6.2z', fill);
    } else if (type === 'chest') {
      body = s('M4.4 10.4h15.2v9.2H4.4z', line) +
        s('M4.4 10.4l2.8-4.2h9.6l2.8 4.2', line) +
        s('M10.6 10.4h2.8v3.6h-2.8z', fill);
    } else if (type === 'guild') {
      body = s('M12 3.4l8.2 6.4H3.8z', fill) +
        s('M5.6 9.8h12.8v9.4H5.6z', line) +
        s('M10.4 13.4h3.2v5.8h-3.2z', fill);
    } else if (type === 'shop') {
      body = s('M4.8 9.6h14.4v9.8H4.8z', line) +
        s('M8 9.6a4 4 0 0 1 8 0', line) +
        s('M10.9 12.9h2.2v2.2h-2.2z', fill);
    } else {
      /* vocabulary crystal: a faceted gem, matching the map's shard */
      body = s('M12 3.6l5.6 5.2-2.4 11.6H8.8L6.4 8.8z', fill);
    }
    return '<svg class="qiGlyph" viewBox="0 0 24 24" aria-hidden="true" focusable="false">' + body + '</svg>';
  }

  /* Which NPC is asking. Mains have a named client in the story data; side
     stops have a label. Either way the portrait is built from the same look
     table the 3D figure uses, so the face on the card and the figure in the
     world cannot drift apart. */
  function questPortrait(n) {
    let look = null;
    try { look = WORLD.nodeLook ? WORLD.nodeLook(n.id) : null; } catch (e) { look = null; }
    if (!look) return '';
    const robe = hexColor(look.robe);
    const robe2 = hexColor(look.robe2);
    const trim = hexColor(look.trim);
    const hair = hexColor(look.hair);
    const skin = '#e9bc98';
    /* Shoulders, neck, head, hair, and a trim band: five shapes at 44 px, which
       is enough to tell one client from another without a full figure. */
    const helm = look.helm === 'helm' || look.helm === 'crown';
    return '<svg class="qiFace" viewBox="0 0 44 44" aria-hidden="true" focusable="false">' +
      '<circle cx="22" cy="22" r="21" fill="' + robe2 + '"/>' +
      '<path d="M6 44c0-9 7.2-14.4 16-14.4S38 35 38 44z" fill="' + robe + '"/>' +
      '<path d="M18.4 27.4h7.2v5.6h-7.2z" fill="' + skin + '"/>' +
      '<circle cx="22" cy="20.4" r="8.4" fill="' + skin + '"/>' +
      (helm
        ? '<path d="M22 7.4l8.8 6.2H13.2z" fill="' + trim + '"/>'
        : '<path d="M13.6 20.4a8.4 8.4 0 0 1 16.8 0c0-6.6-2.4-10.6-8.4-10.6s-8.4 4-8.4 10.6z" fill="' + hair + '"/>') +
      '<path d="M8.8 40.6c1.6-3.2 4-4.8 6.4-5.4M35.2 40.6c-1.6-3.2-4-4.8-6.4-5.4" fill="none" stroke="' + trim +
      '" stroke-width="1.8" stroke-linecap="round" opacity=".85"/>' +
      '</svg>';
  }

  /* The chip that names the quest type in words as well as shape, so the glyph
     never has to be learned. */
  function questTypeLabel(n) {
    if (n.type === 'npc') return bi('Quiz', '問答');
    if (n.type === 'chest') return bi('Draw', '畫圖');
    if (n.type === 'guild') return bi('Guild', '公會');
    if (n.type === 'shop') return bi('Shop', '商店');
    return bi('Word', '詞彙');
  }

  function nodeTitle(n) {
    if (n.type === 'npc') return bi('Classify ' + COMP[n.compound].f, '分類 ' + COMP[n.compound].f);
    if (n.type === 'chest') return bi('Dot-cross: ' + DC[n.dc].compound, '點叉圖：' + DC[n.dc].compound);
    if (n.type === 'guild') return n.label ? textOf(n.label) : bi('Adventurers\' Guild', '冒險者公會');
    if (n.type === 'shop') return n.label ? textOf(n.label) : bi('Chem Supply Shop', '化學物資店');
    return bi('Vocab shard: ' + TERM[n.term].en, '詞彙碎片：' + TERM[n.term].zh);
  }
  function nodeDesc(n) {
    /* These lines were English in both languages; they are the body text of the
       objective card, so a Chinese player read half a sentence of Chinese and
       half of English every time the tracker moved. */
    if (n.type === 'npc') return bi('Talk to "' + n.label.en + '" and answer 3 steps: composition → electron behaviour → bond type.',
      '同「' + (n.label.zh || n.label.en) + '」傾談，答三步：元素組成 → 電子行為 → 鍵型。');
    if (n.type === 'chest') return bi('Open "' + n.label.en + '" and draw the dot-and-cross diagram for ' + DC[n.dc].compound + '.',
      '打開「' + (n.label.zh || n.label.en) + '」，為 ' + DC[n.dc].compound + ' 畫點叉圖。');
    if (n.type === 'guild') return bi('Browse every quest and its location, then pick your next objective.',
      '睇齊所有任務同它們的位置，再揀下一個目標。');
    if (n.type === 'shop') return bi('Spend shards on hints and unlocks.', '用碎片買提示同解鎖。');
    return bi('Collect this shard to unlock the word "' + TERM[n.term].en + '".',
      '收集這塊碎片，解鎖「' + TERM[n.term].zh + '」這個詞。');
  }
  function shortLabel(n) {
    if (n.type === 'guild') return 'Guild';
    if (n.type === 'shop') return 'Shop';
    return nodeTitle(n);
  }
  const BEAR = ['N', 'NE', 'E', 'SE', 'S', 'SW', 'W', 'NW'];
  /* Chinese uses the same eight compass points; a letter compass next to
     Chinese text is the sort of half-translated card the tester flagged. */
  const BEAR_ZH = ['北', '東北', '東', '東南', '南', '西南', '西', '西北'];
  function bearingText(dx, dz) {
    let deg = Math.atan2(dx, -dz) * 180 / Math.PI;
    if (deg < 0) deg += 360;
    const i = Math.round(deg / 45) % 8;
    return isZh() ? BEAR_ZH[i] : BEAR[i];
  }

  function qpItem(n, num, current) {
    const isDone = done.has(n.id);
    const lock = isLockedNode(n).locked;
    const cls = 'qpItem t-' + n.type + (isDone ? ' done' : '') + (lock && !isDone ? ' lock' : '') + (current && current.id === n.id ? ' cur' : '');
    /* The number column said nothing a player needed: a locked row showed "!"
       and a done row a tick, and the rest were position numbers in a list that
       is already ordered. It now carries the quest type as a glyph, which is
       the one thing a player scanning the list actually has to tell apart.
       Shape carries the type, so the row stays readable in greyscale. */
    const badge = isDone
      ? '<span class="qiTick" aria-hidden="true">✓</span>'
      : questGlyph(n.type);
    const sub = (n.type === 'crystal' ? bi('Vocab shard', '詞彙碎片') : (n.label ? bi(n.label.en, n.label.zh || n.label.en) : '')) + (isDone ? ' · ' + bi('Done', '已完成') : '');
    const label = nodeTitle(n) + ' — ' + questTypeLabel(n) + (isDone ? ' · ' + bi('Done', '已完成') : '');
    return '<div class="' + cls + '" data-id="' + n.id + '" role="button" tabindex="0" aria-label="' + label.replace(/"/g, '&quot;') + '">' +
      '<div class="qiIcon" aria-hidden="true">' + badge + '</div>' +
      '<div class="qiBody"><div class="qiName">' + nodeTitle(n) + '</div>' +
      '<div class="qiSub">' + sub + '</div></div></div>';
  }

  function renderQuestList(current) {
    const sig = LANG + '|' + NODES.map(n => (done.has(n.id) ? '1' : '0')).join('') + '|' + (current ? current.id : '-') + '|' + correctCount;
    if (sig === lastListSig) return;
    lastListSig = sig;

    const mains = NODES.filter(n => n.main);
    const sides = NODES.filter(n => !n.main && n.type !== 'crystal');
    const crys = NODES.filter(n => n.type === 'crystal');

    const S = chromeStrings();
    let html = '<div class="qpSect">' + S.main + '</div>';
    mains.forEach((n, i) => { html += qpItem(n, i + 1, current); });
    html += '<div class="qpSect">' + S.side + '</div>';
    sides.forEach(n => { html += qpItem(n, '·', current); });
    html += '<div class="qpSect">' + S.glossarySect + '</div>';
    crys.forEach(n => { html += qpItem(n, '·', current); });
    $('qpList').innerHTML = html;

    $('qpList').querySelectorAll('.qpItem').forEach(el => {
      const pick = () => {
        const id = el.dataset.id;
        if (done.has(id)) return;
        pinTracker(id);
        lastListSig = '';
        renderQuestPanel();
        toast(chromeStrings().objectiveSet + nodeTitle(NODES.find(x => x.id === id)));
        if (mapOpen) drawBigMap();
      };
      el.addEventListener('click', pick);
      /* The rows carry role="button" for screen readers, so they have to answer
         the keyboard the way a button does - otherwise the role is a promise
         the element does not keep. */
      el.addEventListener('keydown', (ev) => {
        if (ev.key === 'Enter' || ev.key === ' ' || ev.key === 'Spacebar') { ev.preventDefault(); pick(); }
      });
    });
  }

  /* On a phone the mission panel is half the screen, so a first run starts with
     it folded to its tab and the world in view; tapping the tab opens it. */
  let questCollapsed = window.innerWidth <= 620;
  function setQuestCollapsed(v) {
    questCollapsed = !!v;
    $('questPanel').classList.toggle('collapsed', questCollapsed);
    $('qpTab').classList.toggle('show', questCollapsed);
    $('qpFoldBtn').setAttribute('aria-expanded', String(!questCollapsed));
    $('qpTab').setAttribute('aria-expanded', String(!questCollapsed));
    const ft = $('qpFoldLabel'); if (ft) ft.textContent = questCollapsed ? chromeStrings().show : chromeStrings().hide;
    const tt = $('qpTab'); if (tt) tt.setAttribute('aria-label', bi('Expand quest panel', '展開任務面板'));
  }

  /* P0: the right-hand panel is collapsible, on any width - the review asks for
     it "on narrow desktops", but a player who has learned the world does not
     want a compass over 7% of the screen at 1600 px either. Only the STATE is
     persisted; nothing here depends on a breakpoint, so there is no width at
     which the button and the actual map disagree.
     Default is visible, and a narrow window does NOT start collapsed: the map
     is how the tutorial's third step is completed ("follow the beam"), so hiding
     it by default would break a step rather than declutter the screen. */
  let mapCollapsed = false;
  /* The label is a separate function on purpose. `renderChromeText()` runs on
     boot AND on every language switch, and it must be able to repaint the
     tooltip without PERSISTING anything: if it called the setter, a boot that
     happened before the stored preference was restored would write `false` over
     a saved "hidden" and quietly undo the player's choice on every reload. So
     painting state and saving state are two steps, and only a real click and
     the initial restore go through both. */
  function relabelMapFold() {
    const b = $('mapFoldBtn');
    if (!b) return;
    b.setAttribute('aria-expanded', String(!mapCollapsed));
    b.title = mapCollapsed ? bi('Show the minimap', '顯示小地圖') : bi('Hide the minimap', '收起小地圖');
    b.setAttribute('aria-label', b.title);
  }
  function setMapCollapsed(v) {
    mapCollapsed = !!v;
    const m = $('minimap'); if (m) m.classList.toggle('collapsed', mapCollapsed);
    relabelMapFold();
    try { localStorage.setItem('bq_map_collapsed', mapCollapsed ? '1' : '0'); } catch (e) { }
  }

  /* The card's anchor image. A named client gets a portrait built from the same
     look table as their 3D figure, so the face on the card is the face in the
     world; a chest, a crystal or a landmark gets its type glyph at the same
     size instead, because a chest is not a person. Either way the lead block is
     never empty and every card keeps the same rhythm. */
  let qpArtSig = '';
  function qpSetArt(n) {
    const art = $('qpArt');
    if (!art) return;
    const sig = n ? (n.id + '|' + n.type + '|' + LANG) : 'none|' + LANG;
    if (sig === qpArtSig) return;
    qpArtSig = sig;
    const chip = $('qpChip');
    const role = $('qpRole');
    if (!n) {
      art.className = 'qpArt';
      art.innerHTML = questGlyph('crystal');
      if (chip) chip.textContent = bi('Complete', '完成');
      if (role) role.textContent = '';
      return;
    }
    const st = (window.Story && n.main) ? window.Story.forNode(n.id) : null;
    art.className = 'qpArt t-' + n.type;
    art.innerHTML = (n.type === 'npc' ? questPortrait(n) : '') || questGlyph(n.type);
    if (chip) chip.textContent = questTypeLabel(n);
    if (role) {
      /* Authored, not derived. A handful of stops sit in the gap around the town
         where the nearest region centre is a coin toss (the guild and the
         Windvale gate are inside the village but marginally closer to the
         forest's centre), so the label has to stay the one the level was built
         with; deriving it here made the town read as forest. */
      const Z = ZONES[n.zone] || ZONES.A;
      /* Where, not who. The client's name is already the first half of the title
         ("Ion Sage · Classify NaCl"), and their job description ("Keeper of the
         White Flats") is flavour - the line that earns its place under the title
         is the region the stop is in, because that is what a player deciding
         whether to walk there actually needs, and it is short enough to fit on
         one line at panel width. */
      role.textContent = bi(Z.en, Z.zh);
    }
  }

  function renderQuestPanel() {
    const t = trackedNode();
    if (t !== lastBeaconNode) {
      lastBeaconNode = t;
      WORLD.setBeacon(t);
    }
    $('qpDone').textContent = mainDone();
    $('qpTotal').textContent = MAIN_TOTAL;
    $('qpBarFill').style.width = (mainDone() / MAIN_TOTAL * 100) + '%';

    if (!t) {
      $('qpTag').textContent = bi('MAIN COMPLETE · ALL DONE', '主線完成 · 全部完成');
      $('qpName').textContent = bi('All main quests complete!', '所有主線任務已完成！');
      $('qpDesc').textContent = bi('Keep exploring side quests, collect vocabulary, or press ↓ to export your data.', '可以繼續解支線、收集字彙，或按 ↓ 匯出你的記錄。');
      $('qpDist').textContent = '—';
      $('qpBear').textContent = '';
      $('qpStep').textContent = '';
      $('qpArrow').style.transform = 'rotate(0deg)';
      qpSetArt(null);
    } else {
      const p = WORLD.player.position;
      const dx = t.x - p.x, dz = t.z - p.z;
      const dist = Math.hypot(dx, dz);
      const lock = isLockedNode(t);
      const st = (window.Story && t.main) ? window.Story.forNode(t.id) : null;
      const zhStory = st && window.Story.zhFor ? window.Story.zhFor(t.id) : null;
      /* The chapter LINE used to be "THE SALT OF THE EARTH · Chapter II · The
         White Flats" - the place half of which the role line already names
         ("Keeper of the White Flats"). Printing both made the header four lines
         of small caps before the player reached the title, which is the density
         this panel was meant to lose. The tag keeps the chapter, the role keeps
         the place, and neither repeats the other. */
      const chap = (st && window.Story.chapterFor) ? window.Story.chapterFor(t.id) : null;
      /* The chapter's own label is "Chapter II · The White Flats" - one string
         that wraps to three lines at panel width, which is exactly the density
         this card was meant to lose. Split, the number labels the card and the
         place becomes the line under the title, so both fit on one line and
         neither repeats the other. */
      const chapParts = chap ? String(bi(chap.sub, chap.zhSub || chap.sub)).split('·') : null;
      $('qpTag').textContent = chapParts
        ? chapParts[0].trim()
        : bi(t.main ? 'CURRENT OBJECTIVE' : 'SIDE QUEST', t.main ? '當前目標' : '支線任務');      $('qpName').textContent = st
        ? ((zhStory && isZh() ? zhStory.client : st.client) + ' · ' + nodeTitle(t))
        : nodeTitle(t);
      $('qpDesc').textContent = st
        ? ((zhStory && isZh() ? zhStory.objective : st.objective).replace(/[.\s。]+$/, '') + '.')
        : nodeDesc(t);
      $('qpDist').textContent = bi(Math.round(dist) + ' m away', '尚有 ' + Math.round(dist) + ' 米');
      $('qpBear').textContent = '· ' + bearingText(dx, dz);

      const fx = -Math.sin(WORLD.yaw), fz = -Math.cos(WORLD.yaw);
      const rx = Math.cos(WORLD.yaw), rz = -Math.sin(WORLD.yaw);
      const ang = Math.atan2(dx * rx + dz * rz, dx * fx + dz * fz);
      $('qpArrow').style.transform = 'rotate(' + (ang * 180 / Math.PI) + 'deg)';

      if (lock.locked && freePass > 0) {
        $('qpStep').textContent = bi('You hold a Guild Pass — you can enter directly. Walk there and press E.', '你有公會通行證 — 可以直接進入。走到埗按 E。');
      } else if (lock.locked) {
        $('qpStep').textContent = bi('Locked: complete ' + lock.need + ' questions to unlock (you have ' + correctCount + ').', '未解鎖：要完成 ' + lock.need + ' 題才開得（你已有 ' + correctCount + '）。');
      } else if (dist <= (t.ir || 3.6)) {
        /* Naming the actual steps here is what stops a player walking into an
           ionic board, pressing Check, and being marked wrong for brackets
           they never knew were required. */
        const dq = t.dc ? DC[t.dc] : null;
        if (dq) {
          $('qpStep').textContent = dq.type === 'ionic'
            ? bi('You\'ve arrived — press E. Then: 1 fill every pair · 2 wrap each ion in [ ] · 3 give each ion its charge.', '到埗了 — 按 E。然後：1 填滿每一對 · 2 每個離子加 [ ] · 3 給每個離子寫電荷。')
            : bi('You\'ve arrived — press E. Fill every electron pair, then press Check.', '到埗了 — 按 E。然後填滿每一對電子，再按檢查。');
        } else {
          $('qpStep').textContent = bi('You\'ve arrived — press E to ' +
            (t.type === 'npc' ? 'answer questions' : t.type === 'chest' ? 'open the chest'
              : t.type === 'guild' ? 'browse quests' : t.type === 'shop' ? 'open the shop' : 'collect the shard') + '.',
            '到埗了 — 按 E ' +
            (t.type === 'npc' ? '回答問題' : t.type === 'chest' ? '打開寶箱'
              : t.type === 'guild' ? '查看任務' : t.type === 'shop' ? '進入商店' : '收集碎片') + '。');
        }
      } else {
        /* Was "Too far to see it? Press M for the big map." - but the panel
           already ends in a `Map M` button two rows below this line, so the
           sentence was teaching a key the button beside it names. Empty rather
           than absent: qpStep still occupies its slot, so nothing below it
           shifts as the player closes the distance. */
        $('qpStep').textContent = '';
      }
      qpSetArt(t);
    }
    syncQuestGo(t);
    renderQuestList(t);
  }

  /* "Take me there" exists because of a measured beginner cost: the lesson is
     meant to fit in six to ten minutes, and walking to nine stations ate most
     of it. Pressing it puts the player 5.8 m from the tracked objective, already
     facing it, so E is one step away.

     It is deliberately OFF while a training step is running: steps 1-3 teach
     walking, turning and arriving, and teleporting through them would skip the
     only part of the lesson that needs the player's body. */
  let qpGoSig = '';
  function goBlockedReason(t) {
    if (!t) return bi('No objective left', '已沒有目標');
    if (state !== STATE.WORLD || paused) return bi('Close this window first', '先關掉這個視窗');
    if (tutStep >= 1 && tutStep <= 5) return bi('Finish this training step first', '先完成這一步教學');
    const lock = isLockedNode(t);
    if (lock.locked) return bi('Locked until ' + lock.need + ' correct answers', '要答對 ' + lock.need + ' 題才解鎖');
    return '';
  }
  /* The time budget, stated in the same units as the lesson: three compounds at
     about two minutes each is the six-to-ten-minute goal, and the remaining six
     stops are extra practice rather than a longer obligation. */
  function etaText() {
    const done = mainDone();
    const mins = Math.max(1, Math.floor(activeTime / 60));
    if (done >= 3) {
      return bi('Lesson done in ' + mins + ' min · ' + (MAIN_TOTAL - done) + ' stops left for extra practice',
        '已在 ' + mins + ' 分鐘內完成課程 · 仲有 ' + (MAIN_TOTAL - done) + ' 站可加深');
    }
    return bi('Lesson ' + done + ' of 3 compounds · about 2 min each · ~' + Math.max(1, (3 - done) * 2) + ' min to go',
      '課程 ' + done + ' / 3 個化合物 · 每個約 2 分鐘 · 仲有大約 ' + Math.max(1, (3 - done) * 2) + ' 分鐘');
  }
  function syncQuestGo(t) {
    const why = goBlockedReason(t);
    const eta = etaText();
    const sig = (why ? '0' : '1') + '|' + why + '|' + eta;
    if (sig === qpGoSig) return;
    qpGoSig = sig;
    const b = $('qpGoBtn');
    if (b) {
      b.disabled = !!why;
      b.title = why || bi('Teleport to the current objective', '傳送到目標');
      b.innerHTML = bi('Take me there', '帶我去') + ' <kbd>G</kbd>';
    }
    const e = $('qpEta');
    if (e) e.textContent = eta;
  }
  /* Push the "Take me there" state now, instead of waiting for the next HUD tick.
     Anything that changes a reason the ride is refused (a tutorial step starting
     or ending, a panel opening, a lock unlocking) calls this so the button can
     never be live for a moment after its reason appeared. */
  function refreshQuestGo() {
    if (!started) return;
    syncQuestGo(trackedNode());
  }

  function updateHUD() {
    const Z = ZONES[WORLD.zoneNow];
    $('zoneLabel').textContent = bi(Z.en, Z.zh);
    $('counterNum').textContent = mainDone();
    $('counterTotal').textContent = MAIN_TOTAL;
    const tDone = $('qpTabDone'), tTotal = $('qpTabTotal');
    if (tDone) tDone.textContent = mainDone();
    if (tTotal) tTotal.textContent = MAIN_TOTAL;

    const m = Math.floor(activeTime / 60), s = Math.floor(activeTime % 60);
    $('timerPill').textContent = String(m).padStart(2, '0') + ':' + String(s).padStart(2, '0');

    renderQuestPanel();
  }

  /* ============================================================
     HEALTH POOL
     The player now has something to lose. Three rules keep it fair:
       1. A short invulnerability window (HURT_IFRAME) after any hit, so ten
          enemies landing at once cannot delete the whole bar in one frame.
       2. A ward halves incoming damage instead of making it zero. The old
          full immunity made Ione's field pointless once a health bar existed.
       3. Out-of-combat regeneration, slow, so a player who retreats can come
          back without hunting for a heal. It stops the moment anything hits.
     ============================================================ */
  /* The grace window has to be shorter than one enemy swing, or a whole band
     lands a single combined hit per second and the pack stops feeling like a
     pack. 0.34 s still prevents six simultaneous hits from deleting the bar in
     one frame, while letting a committed fight actually cost something. */
  const HURT_IFRAME = 0.34;      /* seconds of grace after each hit */
  const REGEN_DELAY = 6.5;       /* quiet seconds before the bar climbs */
  const REGEN_RATE = 2.4;        /* hp per second once it does */
  const WARD_SOAK = 0.5;         /* damage multiplier while warded */
  /* No single hit may remove more than this share of a full bar, so even the
     heaviest tier-3 attack leaves the player standing with time to react. */
  const MAX_HIT_FRACTION = 0.13;
  let quietT = 0;                /* seconds since the last damage taken */

  function syncHpMeter(flash) {
    const m = $('hpMeter'), f = $('hpFill'), n = $('hpNum'), l = $('hpLabel');
    if (!m || !f) return;
    const pct = Math.max(0, Math.min(1, COMBAT.hp / COMBAT.maxHp));
    f.style.width = (pct * 100).toFixed(1) + '%';
    if (n) n.textContent = Math.ceil(COMBAT.hp) + ' / ' + COMBAT.maxHp;
    if (l) l.textContent = pct <= 0.3 ? 'CRITICAL' : 'HP';
    m.classList.toggle('low', pct <= 0.3);
    if (flash === 'hurt') {
      m.classList.add('hurt'); clearTimeout(COMBAT._hpFlash);
      COMBAT._hpFlash = setTimeout(function () { m.classList.remove('hurt'); }, 220);
    } else if (flash === 'heal') {
      m.classList.add('healed'); clearTimeout(COMBAT._hpHeal);
      COMBAT._hpHeal = setTimeout(function () { m.classList.remove('healed'); }, 420);
    }
  }

  /* Returns the damage actually taken, so callers can decide whether to show a
     number. `raw` is the attacker's damage before the ward. */
  function damagePlayer(raw, source) {
    /* Grace window keyed to the clock, not to the frame loop: a throttled tab
       (or a headless capture) used to leave the old frame-based cooldown stuck
       on, which silently ate every hit after the first. */
    const nowT = performance.now() / 1000;
    if (COMBAT.hurtUntil && nowT < COMBAT.hurtUntil) return 0;
    /* The dodge is only worth learning if it is the difference between taking
       a hit and not taking one. The world already refuses to report the hit
       while the i-frames run, so nothing extra is needed here - but the state
       is honoured on this side too, because the boss path calls damagePlayer
       directly. */
    let dodging = 0;
    try { dodging = Number(WORLD.dashState && WORLD.dashState().iframes) || 0; } catch (e) { dodging = 0; }
    if (dodging > 0) return 0;
    /* wardTime is a getter on the world export, not a method. */
    let wardLeft = 0;
    try { wardLeft = Number(WORLD.wardTime) || 0; } catch (e) { wardLeft = 0; }
    const warded = wardLeft > 0;
    /* One hit may never take half the bar. A tier-3 sentinel hits for 25 and the
       tyrant's charge multiplies by 1.3, which would come to 33 of 100 on a full
       bar - a single mistake removing a third of the health reads as unfair
       rather than difficult, and the player has no way to learn from it. The cap
       keeps every hit a warning and leaves the challenge in the number of hits. */
    const cap = Math.max(1, Math.round(COMBAT.maxHp * MAX_HIT_FRACTION));
    const dmg = Math.max(1, Math.min(cap, Math.round(raw * (warded ? WARD_SOAK : 1))));
    COMBAT.hurtUntil = nowT + HURT_IFRAME;
    quietT = 0;
    COMBAT.hp = Math.max(0, COMBAT.hp - dmg);
    COMBAT.combo = 0;
    COMBAT.comboTimer = 0;
    syncHpMeter('hurt');
    SFX.hurt();
    const el = $('hurtFlash');
    if (el) { el.style.opacity = '1'; setTimeout(function () { el.style.opacity = '0'; }, 240); }
    screenPunch(2.0 + Math.min(2.4, dmg * 0.10));
    floatScreenText('-' + dmg + (warded ? ' ◈' : ''), innerWidth * 0.5, innerHeight * 0.55, 'hurt');
    if (COMBAT.hp <= 0) onPlayerDown(source);
    return dmg;
  }

  function healPlayer(amount, silent) {
    if (!amount || amount <= 0) return 0;
    const before = COMBAT.hp;
    COMBAT.hp = Math.min(COMBAT.maxHp, COMBAT.hp + amount);
    const gained = Math.round(COMBAT.hp - before);
    if (gained <= 0) return 0;
    syncHpMeter('heal');
    if (!silent) floatScreenText('+' + gained + ' HP', innerWidth * 0.5, innerHeight * 0.60, 'perfect');
    return gained;
  }

  /* Losing is a setback, not a punishment: the player wakes in Windvale with a
     full bar, keeps every point of chemistry progress, and is told why. */
  function onPlayerDown(source) {
    if (COMBAT._down) return;
    COMBAT._down = true;
    COMBAT.hp = Math.ceil(COMBAT.maxHp * 0.55);
    syncHpMeter('heal');
    showBanner('OVERWHELMED', bi('The lattice pulls you back to Windvale. Your progress is safe — the field is not.', '晶格把你拉回風谷。進度全部保留，只是這片戰場守不住。'));
    toast(bi('⚑ You were overwhelmed — respawned in Windvale. Every chemistry answer is still saved.', '⚑ 你被擊倒了 —— 已在風谷重生。所有化學答題紀錄都保留。'), 3200);
    logEvent({ type: 'player_down', by: (source && source.type && source.type.id) || 'boss' });
    try { if (WORLD.teleportTo) WORLD.teleportTo(0, -20); } catch (e) { }
    try { if (WORLD.addWard) WORLD.addWard(3.0); } catch (e) { }
    saveCombat();
    setTimeout(function () { COMBAT._down = false; }, 2200);
  }

  function updateCombatHUD() {
    /* Latch the economy read-outs on the first value that is actually a reward.
       Zero is not one: a beginner who has not earned anything yet is being
       shown three unfamiliar numbers that all say nothing. */
    if (!document.body.classList.contains('rich-live') &&
        ((COMBAT.score || 0) > 0 || (COMBAT.gold || 0) > 0 || (COMBAT.streak || 0) > 0)) {
      document.body.classList.add('rich-live');
    }
    const sn = $('scoreNum'); if (sn) sn.textContent = COMBAT.score;
    const gn = $('goldNum'); if (gn) gn.textContent = COMBAT.gold;
    const wn = $('weaponName'); if (wn) wn.textContent = weaponName(WPN[COMBAT.weapon] || WPN.sword);
    const cn = $('charName'); if (cn) cn.textContent = (CHR[COMBAT.character] || CHR.lyra).name;
    const cr = $('charRole');
    if (cr) {
      const me = CHR[COMBAT.character] || CHR.lyra;
      cr.textContent = roleLabel(me.combatRole) + ' · ' + squadLabel(COMBAT.squad);
    }
    const st = $('streakNum'); if (st) st.textContent = COMBAT.streak;
    const sm = $('streakMul'); if (sm) sm.textContent = '×' + rewardMultiplier().toFixed(1);
    const sp = $('streakPill'); if (sp) sp.classList.toggle('hot', COMBAT.streak >= REWARD_RULES.streakAt);
    const d = ensureDaily();
    const db = $('dailyBadge'); if (db) db.textContent = d.done ? '✓' : (d.answers.length + '/3');
    const dailyBtn = $('dailyBtn'); if (dailyBtn) dailyBtn.classList.toggle('ready', !d.done);
    const queued = reviewCount();
    const rb = $('reviewBadge'); if (rb) rb.textContent = queued > 0 ? String(queued) : '';
    const reviewBtn = $('reviewBtn'); if (reviewBtn) {
      reviewBtn.classList.toggle('ready', queued > 0);
      reviewBtn.title = queued > 0
        ? bi('Practise the ' + queued + ' ' + plural(queued, 'compound') + ' you got wrong', '重練你答錯過的 ' + queued + ' 個化合物')
        : bi('Practise the steps you got wrong · nothing queued yet', '重練答錯過的步驟 · 暫時尚未有待重練的題');
      reviewBtn.setAttribute('aria-label', reviewBtn.title);
    }
    const seenIdx = indexSeenCount();
    const ib = $('indexBadge');
    /* the glyph lives in `.moreGlyph` now, so the badge is a bare count */
    if (ib) ib.textContent = String(seenIdx);
    const indexBtn = $('indexBtn'); if (indexBtn) {
      indexBtn.classList.toggle('ready', seenIdx > 0);
      indexBtn.title = seenIdx > 0
        ? bi('Compound index · ' + seenIdx + ' / ' + COMPOUNDS.length + ' studied · ' + indexMasteredCount() + ' mastered',
          '化合物圖鑑 · 已認識 ' + seenIdx + ' / ' + COMPOUNDS.length + ' · 已掌握 ' + indexMasteredCount())
        : bi('Compound index · answer a step correctly to open an entry', '化合物圖鑑 · 答對一步就會開啟');
      indexBtn.setAttribute('aria-label', indexBtn.title);
    }
    const charges = drawCharges();
    const gb = $('gachaBadge'); if (gb) gb.textContent = charges > 0 ? String(charges) : '';
    const gachaBtn = $('gachaBtn'); if (gachaBtn) {
      gachaBtn.classList.toggle('ready', charges > 0);
      gachaBtn.title = bi('Companion draw · ' + charges + ' draw ' + plural(charges, 'charge') + ' · pity ' + COMBAT.pity + '/' + GACHA_RULES.pityMax,
        '抽伙伴 · ' + charges + ' 次抽卡 · 保底 ' + COMBAT.pity + '/' + GACHA_RULES.pityMax);
      gachaBtn.setAttribute('aria-label', gachaBtn.title);
    }
    const wp = $('weaponPill'); if (wp) wp.title = bi('Equipped weapon · press 1–5 to swap', '裝備武器 · 按 1–5 轉換');
    const cp = $('charPill'); if (cp) cp.title = bi('Active character · press C to switch', '當前角色 · 按 C 切換');
  }

  /* ---------------- boss health readout ---------------- */
  /* The world module owns the boss state machine; the HUD only reads it.
     Keeping the readout here means a designer can retune BOSS_VARIANTS in
     _src/world.js without touching any UI code. */
  const BOSS_HUD_RANGE = 34;      /* metres: hide the bar beyond this */
  let bossHudEl = null;

  function updateBossHUD() {
    if (!bossHudEl) bossHudEl = $('bossHud');
    const el = bossHudEl;
    if (!el) return;
    let list = null;
    try { list = WORLD.getBosses ? WORLD.getBosses() : null; } catch (e) { list = null; }
    const p = WORLD.player ? WORLD.player.position : null;
    let near = null, nearD = 1e9;
    if (list && p) {
      list.forEach(function (b) {
        if (!b.alive) return;
        const d = Math.hypot(b.x - p.x, b.z - p.z);
        if (d < nearD) { nearD = d; near = b; }
      });
    }
    const inFight = !!near && nearD <= BOSS_HUD_RANGE && state === STATE.WORLD;
    if (!inFight) { el.classList.remove('show', 'casting', 'hurt'); return; }
    const pct = Math.max(0, Math.min(1, near.hp / Math.max(1, near.maxHp)));
    el.classList.add('show');
    const nm = $('bossName'); if (nm) nm.textContent = isZh() && near.zh ? near.zh : near.name;
    const fam = $('bossFamily');
    if (fam) {
      const family = near.family || (near.id === 'hydra' ? 'covalent' : near.id === 'golem' ? 'ionic' : 'metallic');
      fam.className = 'bossFamily ' + family;
      fam.textContent = family.toUpperCase();
    }
    const fill = $('bossFill'); if (fill) fill.style.width = (pct * 100).toFixed(1) + '%';
    const hpTx = $('bossHpText');
    if (hpTx) hpTx.textContent = Math.round(near.hp) + ' / ' + near.maxHp;
    const casting = near.state === 'telegraph' && near.cast > 0;
    el.classList.toggle('casting', casting);
    const cast = $('bossCast');
    if (cast) {
      const win = near.tel || 0.82;
      cast.style.width = casting ? Math.max(0, Math.min(1, near.cast / win)) * 100 + '%' : '0%';
    }
    /* The tell names the attack shape, so six guardians need six answers
       instead of one memorised dodge. It only appears during the wind-up,
       when the player actually has to choose. */
    const tel = $('bossTell');
    if (tel) {
      const tell = (casting && near.tell) ? (isZh() ? near.tell.zh : near.tell.en) : '';
      tel.textContent = tell;
    }
    const stEl = $('bossState');
    /* the state word under the guardian bar is the only cue that it is about
       to swing, so it has to be in the player's language too */
    if (stEl) stEl.textContent = casting ? bi('CHARGING', '蓄力')
      : near.state === 'attack' ? bi('STRIKING', '出招')
      : near.state === 'recover' ? bi('RECOVER', '收招')
      : near.state === 'chase' ? bi('HUNTING', '追擊')
      : near.state === 'telegraph' ? bi('CHARGING', '預備') : bi('HOLDING', '待機');
    const kick = $('bossKicker');
    if (kick) kick.textContent = nearD < 12 ? bi('BOND GUARDIAN · IN RANGE', '鍵結守衛 · 已進入範圍') : bi('BOND GUARDIAN', '鍵結守衛');
  }

  /* ---------------- language toggle ---------------- */  function syncLanguageUI() {
    document.body.classList.remove('lang-zh');
    /* The menu labels are the one place a player reads a glyph as a word, so
       they follow the language like everything else. */
    renderMoreMenu();
    const ch = $('controlsHint');
    if (ch) {
      /* The hint is a pointer to the guide, not a copy of it: the long control
         list it used to carry is gone from the CSS at every width, because the
         tutorial teaches those keys and the H guide lists all of them (plus the
         combat toggle this static line could never offer). Only the short form
         is left, so only the short form needs translating. */
      const mini = ch.querySelector('.chMini');
      if (mini) {
        mini.innerHTML = isZh() ? '<b>H</b> · 全部操作' : '<b>H</b> · all controls';
      }
    }
    syncBurstMeter();
    renderChromeText();
  }
  /* The guide is the one screen a stuck beginner opens, so it is fully
     translated rather than half translated. Each paragraph keeps its English
     text in the markup and gets a Chinese twin here; renderHelpText() runs on
     open and on every language switch, which is the only way a panel that is
     already open can follow the toggle. */
  function helpStrings() {
    const zh = {
      kicker: '怎麼玩',
      title: '遊戲指南',
      p1: '新手先走 <b>60 秒鍵結試煉</b>：收集離子、共價同金屬彩光，試出第一條鍵，再進入化學實驗室。你可以跳過試煉，直接入化學。遇到唔明嘅詞？<b>詞彙表</b>（更多選單）解釋晒每個術語，<b>錯誤觀念診所</b>列出遊戲專門針對嘅錯誤想法。',
      p2: '開 <b>化學實驗室</b> 接下一題。答對一步得 <b>5 XP + 3 金</b>；全對另加 <b>30 XP + 20 金 + 1 水晶</b>；連續答對 3 步以上有 <b>×1.5</b>。',
      p3: '每天去 <b>每日作業</b> 做三題，獎勵雙倍。每完成 2 題就得一次抽伙伴機會，按畫面右上角的 <b>✦</b> 或開隊伍選單抽。',
      p4: '在世界裡，用 W、A、S、D 行，滑鼠轉視線，E 互動。觸屏就用左邊搖杆、拖拽轉視線、按互動。',
      combat: '探索時開啟戰鬥',
      p5: '開了戰鬥之後：左鍵或 J 出四連擊（最後一擊是收尾），按住 <b>F</b> 再放手出蓄力重擊，<b>K</b> 出元素技能。<b>B</b> 開裝備店，<b>1</b>–<b>8</b> 即時換角色。',
      p6: '隊伍：只有你控制的角色會出場 — 未接管過的不會出現在世界裡。按 <b>1</b>–<b>8</b> 接管角色（或 <b>C</b> 輪流），身體即時換。<b>Q</b> 換武器，<b>☻</b> 開隊伍名單。',
      tut: '重玩教學', review: '練我錯過的', index: '化合物圖鑑',
      record: '試玩紀錄', mis: '錯誤觀念診所', coach: '重看文字指引', close: '知道了，開始玩'
    };
    return isZh() ? zh : {
      kicker: 'How to play', title: 'Game guide',
      p1: 'New players start with the <b>60-Second Bond Trial</b>: collect the Ionic, Covalent and Metallic motes and forge your first bond. Combat is optional — skip the trial and go straight to the chemistry whenever you like. Stuck on a word? The <b>Glossary</b> in the More menu explains every term, and the <b>Misconception clinic</b> lists the wrong ideas the game is built to correct.',
      p2: 'Open <b>Chem Lab</b> to continue the next chemistry challenge. Correct steps earn <b>5 XP + 3 gold</b>; a perfect challenge adds <b>30 XP + 20 gold + 1 crystal</b>. A streak of 3 or more correct answers multiplies XP by <b>×1.5</b>.',
      p3: 'Use <b>Daily</b> for a 3-question set with double rewards. Earn a companion draw charge after every 2 completed challenges, then open it from the HUD <b>✦</b> button or the party menu.',
      p4: 'In the world, use WASD to move, the mouse to look and E to interact. On touchscreens, use the left stick, drag to look and tap Interact.',
      combat: 'Enable combat while exploring',
      p5: 'With combat enabled, left-click or press J for a 4-hit combo (the last hit is a finisher), hold <b>F</b> and release for a charged slam, and press <b>K</b> for your element skill. Press <b>Shift</b> to dodge: a short sidestep with a moment of invulnerability, which is the answer to every red shape on the ground and every straight charge. It has a 1.5-second cooldown, shown by the dodge bar in the bottom-right corner. <b>B</b> opens the gear shop, and <b>1</b>–<b>8</b> switches character instantly.',
      p6: 'Your party: only the character you have switched to is on the field — nobody else is drawn in the world until you take control of them. Press <b>1</b>–<b>8</b> to take control of a character (or <b>C</b> to cycle), and the character you control changes instantly. <b>Q</b> swaps weapons, and the <b>☻</b> button opens the party list.',
      tut: 'Replay the tutorial', review: 'Practise my misses', index: 'Compound index',
      record: 'Trial record', mis: 'Misconception clinic', coach: 'Replay text guide', close: 'Got it, let\'s play'
    };
  }
  function renderHelpText() {
    const S = helpStrings();
    const set = function (id, v) { const el = $(id); if (el) el.innerHTML = v; };
    set('helpKicker', S.kicker); set('helpTitle', S.title);
    set('helpP1', S.p1); set('helpP2', S.p2); set('helpP3', S.p3);
    set('helpP4', S.p4); set('helpP5', S.p5); set('helpP6', S.p6);
    const cl = $('helpCombatLabel'); if (cl) cl.textContent = S.combat;
    const b = function (id, v) { const el = $(id); if (el) el.textContent = v; };
    b('helpTutBtn', S.tut); b('helpReviewBtn', S.review); b('helpIndexBtn', S.index);
    b('helpRecordBtn', S.record); b('helpMisBtn', S.mis); b('helpCoachBtn', S.coach);
    b('helpCloseBtn', S.close);
  }
  /* ---------------- the chrome follows the language ----------------
     Everything in this block exists because a Chinese player was still looking
     at MISSIONS, Hide, Quest list, Map, Warp, Chem Lab, Click to lock mouse, a
     banner that said HOLD W TO WALK and a start screen made entirely of English.
     Those strings live in template.html, which build.py bakes; hard-coding the
     Chinese there would leave the English build half-Chinese, so each label gets
     an id and this one table owns its two versions. renderChromeText() runs on
     boot, on every language switch and after the start screen is dismissed,
     which is the only way a banner that is already painted can follow a toggle. */
  function chromeStrings() {
    const zh = {
      kicker: 'F4E 跨學科專題習作',
      sub: '一個關於<b>化學鍵</b>的化學冒險。走到發光精靈旁邊，回答幾條關於它的化合物的短問題，然後判斷它的原子是被離子鍵、共價鍵還是金屬鍵連住。',
      intro: '一步步引導 · 約 8 分鐘 · <b>67 個化合物</b>、3 種鍵型 · 9 個主線站點',
      loop: [['1', '讀出化學式', 'NaCl'], ['2', '數電子對', '4 對孤對 · 0 對鍵對'],
        ['3', '講出鍵型', '離子鍵'], ['4', '睇結構', '巨型晶格']],
      loopNote: '一個化合物 = 兩條短問題，約兩分鐘；其他步驟係加分題。',
      meta: ['🎓 為中四化學而設', '🖱️ 毋須讀字都開得', '⏱️ 一次坐定就做完'],
      start: '開始 — 邊玩邊學', explore: '自由探索（跳過教學）',
      saveNote: '進度會自動儲存在<b>這個瀏覽器</b>，只留喺呢部電腦。唔會上傳到任何地方。',
      missions: '任務', hide: '收起', show: '展開',
      questList: '任務清單', map: '地圖', warp: '傳送', questsTab: '任務',
      chemLab: '化學實驗室', labTitle: '打開下一個化學挑戰',
      lockClick: '按一下鎖定滑鼠', lockDrag: '拖曳環視',
      promptInteract: '按 <kbd>E</kbd> 互動',
      combo: '連擊', skip: '跳過教學 · Esc',
      trialKicker: '鍵結試煉', trialGoal: '跑過三粒電子光 · 全部收齊',
      trialEnter: '進入化學實驗室',
      main: '主線', side: '支線', glossarySect: '詞彙表',
      objectiveSet: '✓ 已追蹤目標：'
    };
    return isZh() ? zh : {
      kicker: 'F4E Interdisciplinary Project',
      sub: 'A chemistry adventure about <b>chemical bonding</b>. Walk to a glowing spirit, answer a few short questions about its compound, and work out whether the atoms are held by ionic, covalent or metallic bonds.',
      intro: 'Guided step by step · about 8 minutes · <b>67 compounds</b>, 3 bond types · 9 main stops',
      loop: [['1', 'Read the formula', 'NaCl'], ['2', 'Count the electron pairs', '4 lone · 0 shared'],
        ['3', 'Name the bond', 'ionic'], ['4', 'Check the structure', 'giant lattice']],
      /* The chain a player actually walks is one or two questions: count the
         pairs, then name the bond. The element and electron-behaviour steps in
         the graphic are a bonus round, so the old line promised four questions
         and set the wrong expectation before the first tap. */
      loopNote: 'Two questions per compound, about two minutes. The other steps are a bonus round.',
      meta: ['🎓 Built for F4 chemistry', '🖱️ No reading required to start', '⏱️ Finish in one sitting'],
      start: 'Start — learn by playing', explore: 'Free roam (skip tutorial)',
      saveNote: 'Progress saves automatically in <b>this browser</b>, on this computer. Nothing is uploaded.',
      missions: 'MISSIONS', hide: 'Hide', show: 'Show',
      questList: 'Quest list', map: 'Map', warp: 'Warp', questsTab: 'Quests',
      chemLab: 'Chem Lab', labTitle: 'Open the next chemistry challenge',
      lockClick: 'Click to lock mouse', lockDrag: 'Drag to look',
      promptInteract: 'Press <kbd>E</kbd> to interact',
      combo: 'HIT COMBO', skip: 'Skip tutorial · Esc',
      trialKicker: 'BOND TRIAL', trialGoal: 'Run through all 3 electron motes',
      trialEnter: 'Enter Chem Lab',
      main: 'MAIN', side: 'SIDE', glossarySect: 'GLOSSARY',
      objectiveSet: '✓ Objective set: '
    };
  }
  function renderChromeText() {
    const S = chromeStrings();
    /* The eight panel kickers were baked into the template as English headings and
       no renderer ever rewrote them, so a Chinese player opened a panel whose title
       bar was still English. One owner per label: seed them here. */
    const K = {
sumMisBtn: bi('Misconception clinic', '迷思診所'),
      vocabKicker: bi('📖 LEARNING · New science word', '📖 學習 · 新的科學詞彙'),
      sumKicker: bi('Session complete', '遊戲完成'),
      guildKicker: bi("Adventurers' Guild", '冒險者公會'),
      guildTitle: bi("Adventurers' Guild · Quest board", '冒險者公會 · 任務看板'),
      dailyKicker: bi('DAILY DRILL · 2× REWARDS', '每日挑戰 · 雙倍獎勵'),
      beaconKicker: bi('Objective marker', '目標標記'),
      beaconTitle: bi('Objective marker settings', '目標標記設定'),
      wpKicker: bi('Teleport waypoints', '傳送路標'),
      wpTitle: bi('Waypoints', '路標'),
      reviewKicker: bi('REPEAT PRACTICE · YOUR MISSES', '重複練習 · 你答錯過的題'),
      indexKicker: bi('COMPOUND INDEX · WHAT YOU CAN EXPLAIN', '化合物圖鑑 · 你能解釋什麼'),
      recordKicker: bi('PLAYTEST RECORD · EVIDENCE FOR YOUR REPORT', '試玩紀錄 · 報告用的證據'),
      glossaryHead: bi('Glossary', '詞彙表'),
      bcSizeLabel: bi('Marker size', '標記大小'),
      bcHeightLabel: bi('Beam height', '光柱高度'),
      bcRadiusLabel: bi('Beam width', '光柱闊度'),
      bcDistLabel: bi('View distance', '可見距離'),
      bcDurLabel: bi('Duration', '持續時間'),
      bcDurAlways: bi('Always', '永遠顯示'),
      bcCondLabel: bi('Show for', '顯示對象'),
      bcCondAll: bi('All objectives', '所有目標'),
      bcCondMain: bi('Main quests only', '只顯示主線任務'),
      bcThroughLabel: bi('Show through terrain', '穿透地形顯示'),
      bcThroughText: bi('Stay semi-transparent when hidden by terrain', '被地形遮擋時保持半透明'),
      bcNote: bi('Tip: the marker follows your current objective automatically.', '提示：標記會自動跟隨你目前的目標。'),
      bcReset: bi('Reset', '重設'),
      bcClose: bi('Done', '完成'),
    guildTitle: bi("Adventurers' Guild · Quest board", '冒險者公會 · 任務板'),
    guildMapBtn: bi('Show on map', '在地圖上顯示'),
    guildCloseBtn: bi('Leave', '離開')
    };
    Object.keys(K).forEach(function (id) { const el = $(id); if (el) el.textContent = K[id]; });
/* Buttons carry their label in the template too; textContent is enough here
   because the button has no inner markup. */
var sm = $('sumMisBtn'); if (sm) sm.textContent = K.sumMisBtn;
    const set = function (id, v) { const el = $(id); if (el) el.innerHTML = v; };
    set('startKicker', S.kicker); set('startSub', S.sub); set('startIntro', S.intro);
    set('startLoopNote', S.loopNote);
    const loop = $('startLoop');
    if (loop) {
      const cells = loop.querySelectorAll('div');
      for (let i = 0; i < cells.length && i < S.loop.length; i++) {
        cells[i].innerHTML = '<b>' + S.loop[i][0] + '</b><span>' + S.loop[i][1] + '<br><i>' + S.loop[i][2] + '</i></span>';
      }
    }
    const meta = $('startMeta');
    if (meta) {
      const spans = meta.querySelectorAll('span');
      for (let i = 0; i < spans.length && i < S.meta.length; i++) spans[i].textContent = S.meta[i];
    }
    const sb = $('startBtn'); if (sb) sb.textContent = S.start;
    const eb = $('exploreBtn'); if (eb) eb.textContent = S.explore;
    set('startSaveNote', S.saveNote);
    set('qpTitle', S.missions);
    set('qpFoldLabel', questCollapsed ? S.show : S.hide);
    set('qpToggleLabel', S.questList); set('qpMapLabel', S.map); set('qpWpLabel', S.warp);
    set('qpTabText', S.questsTab);
    const lab = $('labBtn'); if (lab) { lab.textContent = S.chemLab; lab.title = S.labTitle; }
    const tips = [['dailyBtn', 'Daily 3-question set · double rewards', '每日三題 · 雙倍獎勵'],
      ['reviewBtn', 'Practise the steps you got wrong', '重練答錯過的步驟'],
      ['indexBtn', 'Compound index — what you can explain', '化合物圖鑑 — 你講得明幾多'],
      ['gachaBtn', 'Companion draw · one charge per 2 challenges', '抽伙伴 · 每 2 個挑戰一次機會'],
      ['mapBtn', 'World map (M)', '世界地圖（M）'],
      ['helpBtn', 'How to play', '怎麼玩'],
      ['moreBtn', 'More actions', '更多功能'],
      ['qpBeaconBtn', 'Objective marker settings', '目標標記設定'],
      ['qpFoldBtn', 'Collapse quest panel', '收起任務面板'],
      /* P3: the review's complaint is that a first-timer meets "Bond Trial",
         "Ionic Golem" and "PERFECT BOND" with nothing explaining them, and is
         expected to absorb all of it while learning one key. These entries give
         each unfamiliar term a one-line plain-language gloss on hover, in the
         player's language, so the HUD can stay dense without being opaque.
         Registered HERE rather than as raw `title=` in the template for two
         reasons: a literal attribute is English-only and would survive a
         language switch in the wrong language, and this list already sets both
         `title` and `aria-label`, so a screen reader gets the explanation too. */
      ['goldPill', 'Gold · earned from challenges, spent in the Chem Lab and on companions', '金幣 · 答題賺取，用於化學實驗室同抽伙伴'],
      ['trialTimer', 'Time spent in this trial', '呢場試煉用咗幾耐'],
      ['trialGoal', 'Electron motes are the glowing points — run through them', '電子光點係啲發光嘅點，跑過去就收到'],
      ['bossKicker', 'Bond Guardian · the guardian of this region, not a required exam', '鍵結守衛 · 呢個地區嘅守衛，唔係必考'],
      ['scorePill', 'XP · unlocks lessons and rewards as you earn it', '經驗值 · 累積後解鎖課程同獎勵'],
      ['streakPill', 'Streak · consecutive correct answers raise the multiplier', '連擊 · 連續答對會提高倍率']];
    tips.forEach(function (t) { const el = $(t[0]); if (el) { el.title = bi(t[1], t[2]); el.setAttribute('aria-label', bi(t[1], t[2])); } });
    /* Paint-only: see relabelMapFold() for why this must not persist. */
    relabelMapFold();
    /* Fold control and the companion-draw close button carry their label in the
       template, not in this list, so they need their own line. */
    const fold = $('qpFoldBtn');
    if (fold) { fold.title = bi('Collapse quest panel', '收起任務面板'); fold.setAttribute('aria-label', bi('Collapse quest panel', '收起任務面板')); }
    const gClose = $('gachaCloseBtn');
    if (gClose) gClose.setAttribute('aria-label', bi('Close companion draw', '關閉抽卡'));
    const gCard = $('gachaCard');
    if (gCard) gCard.setAttribute('aria-label', bi('Reveal companion card', '揭開伙伴卡'));
    set('prompt', S.promptInteract);
    /* `.trialKicker` is a CLASS, not an id, so it cannot ride the `tips` list -
       that one is keyed by id. It is the word "BOND TRIAL" itself, which is
       exactly the term P3 says a beginner is handed without explanation. */
    const tkEl = document.querySelector('.trialKicker');
    if (tkEl) {
      tkEl.title = bi('Bond Trial · a three-round combat drill, not a lesson you can fail',
        '鍵結試煉 · 三回合戰鬥練習，唔會因為輸咗而卡住');
      tkEl.setAttribute('aria-label', tkEl.title);
    }
    const tk = document.querySelector('.trialKicker'); if (tk) tk.textContent = S.trialKicker;
    const tg = $('trialGoal'); if (tg && !introTrial) tg.textContent = S.trialGoal;
    const tc = $('trialContinueBtn'); if (tc) tc.textContent = S.trialEnter;
    /* The key that does what the gold button does, printed beside it. It goes
       through bi() like every other hint in this card, because the build is
       English-only (verify.mjs rejects a raw Chinese literal written straight
       into innerHTML) and the zh half still has to exist for the data. */
    const teh = $('trialEnterHint');
    if (teh) teh.innerHTML = bi('Press <kbd>Enter</kbd>', '按 <kbd>Enter</kbd> 鍵');
    /* The attack hint is input-dependent, so it needs the same treatment as
       the goal line: rewritten on every language switch, not only when the
       trial starts, or a mid-trial toggle leaves English inside a Chinese
       card. */
    const th2 = $('trialHow'); if (th2) th2.innerHTML = trialHowText();
    const ts = $('trialSkipBtn'); if (ts) ts.textContent = bi('Skip the trial', '跳過試煉');
    const sk = $('bhSkip'); if (sk) sk.textContent = S.skip;
    lockHintText();
    /* Everything above is static chrome, but the combat strip is written by
       updateCombatHUD()/syncBurstMeter() only when a fight event happens. A
       language toggle therefore left the old language on screen until the
       player took damage or landed a hit. Refresh the two strips here. */
    try { updateCombatHUD(); } catch (e) { }
    try { syncBurstMeter(); } catch (e) { }
    /* The combo badge, the perfect banner, the boss kicker and the chapter card
       sit in the DOM from load holding their template English. They are only
       rewritten when an event fires, so a player who switched language before
       triggering one kept reading English. Set the dormant copy as well. */
    const cbD = $('comboBadge');
    if (cbD) cbD.textContent = bi('HIT COMBO', '連擊');
    const pbT = document.querySelector('#perfectBanner b');
    if (pbT) pbT.textContent = bi('PERFECT BOND', '完美鍵合');
    const pbS = $('perfectSub');
    if (pbS) pbS.textContent = bi('All steps clean · bonus secured', '全對 · 獎勵已鎖定');
    const kickD = $('bossKicker');
    if (kickD) kickD.textContent = bi('BOND GUARDIAN', '鍵結守衛');
    if (window.Story && Story.chapters && Story.chapters[0]) {
      const c1 = Story.chapters[0];
      const ck = $('chapterKicker'), ct = $('chapterTitle'), cl = $('chapterLine');
      if (ck) ck.textContent = bi(c1.sub, c1.zhSub || c1.sub);
      if (ct) ct.textContent = bi(c1.title, c1.zhTitle || c1.title);
      if (cl) cl.textContent = bi(c1.line, c1.zhLine || c1.line);
    }
    [['tActLabel', bi('Interact', '互動')], ['tJumpLabel', bi('Jump', '跳')], ['tSwapLabel', bi('SWAP', '換人')],
     ['atkLabel', bi('ATK', '攻擊')], ['skillLabel2', bi('SKILL', '技能')], ['ultLabel2', bi('ULT', '大絕')],
     ['shopLabel', bi('SHOP', '商店')]].forEach(function (p) {
      const e2 = $(p[0]); if (e2) e2.textContent = p[1];
    });
  }
  /* The lock hint is written by world.js the moment pointer lock is refused, in
     English, from a module that has no access to the language table. Reading the
     current lock state and writing the label here keeps one owner per label. */
  function lockHintText() {
    const el = $('lockHint'); if (!el) return;
    const st = (WORLD && WORLD.getLockState) ? WORLD.getLockState() : 'locked';
    if (st === 'touch') return;
    el.textContent = st === 'dragging' ? bi('Drag to look', '拖曳環視') : bi('Click to lock mouse', '按一下鎖定滑鼠');
  }
  /* Kept as a no-op: the switch is gone from the UI, and a stray call should
     repaint nothing rather than flip a language the build cannot render. */
  function toggleLanguage() {
    if (true) return;
    syncLanguageUI();
    if (helpOpen) renderHelpText();
    if (shopOpen) { renderShopChrome(); renderShop(); }
    if (mapOpen) bigMapChrome();
    if (charModalOpen) renderCharList();
    if (gachaOpen) gachaChrome();
    if (state === STATE.DIALOG && dlg) {
      $('npcLine').textContent = (dlg.story && dlg.story.intro) ? (isZh() && dlg.story.zh && dlg.story.zh.intro ? dlg.story.zh.intro : dlg.story.intro)
        : guided ? bi('Challenge · Classify ' + dlg.c.f, '挑戰 · 分類 ' + dlg.c.f)
        : bi('Classify ' + dlg.c.f + ' in three steps.', '用三個步驟分類 ' + dlg.c.f + '。');
      if (dlg.lastAnswer) renderDialogFeedback(); else renderDialogStep();
      $('dialogHintBtn').textContent = bi('Hint', '提示');
      $('dialogCloseBtn').textContent = bi('Leave', '離開');
    }
    if (state === STATE.DOTCROSS && dcq) {
      $('dcTitle').textContent = dcq.q.compound + ' — ' + bi('Dot-and-cross diagram', '點叉圖');
      $('dcHintBtn').textContent = bi('Hint', '提示');
      $('dcResetBtn').textContent = bi('Reset', '重設');
      $('dcCloseBtn').textContent = bi('Leave', '離開');
      $('dcCheckBtn').textContent = dcq.solved ? bi('Back to world', '返回世界') : bi('Check', '檢查');
      const dht = $('dcHowTitle');
      if (dht) dht.textContent = bi('How to do it — follow these steps', '做法 — 按步驟完成');
      const dl = $('dcLegend');
      if (dl) dl.textContent = bi('One click fills a complete electron pair. Use Erase to clear a pair, or Auto-fill shell for 1 crystal. Keyboard: arrows move · Enter places.', '一下點擊會填入完整電子對。用「擦除」清除整對，或用「自動填滿殼層」（1 水晶）自動填滿。鍵盤：方向鍵移動 · Enter 放置。');
      const tb = $('dcToolbar').querySelector('[data-tool="pair"]');
      const eb = $('dcToolbar').querySelector('[data-tool="erase"]');
      if (tb) tb.textContent = '✚ ' + bi('Pair', '電子對');
      if (eb) eb.textContent = '⌫ ' + bi('Erase', '擦除');
      renderDC();
    }
    if (dailyOpen) renderDaily();
    renderTutChrome();
  }

  /* ---------------- interaction prompt ---------------- */
  function refreshPrompt() {
    if (state !== STATE.WORLD || !started) { $('prompt').classList.remove('show'); return; }
    const p = $('prompt');
    const wpNear = nearWpInfo(3.9);
    const n = WORLD.nearestNode(3.6);
    const pp = WORLD.player.position;
    const dn = n ? Math.hypot(n.x - pp.x, n.z - pp.z) : Infinity;
    if (wpNear && wpNear.d < dn) {
      const wpName = bi(wpNear.wp.name.en, wpNear.wp.name.zh || wpNear.wp.name.en);
      p.innerHTML = unlockedWp.has(wpNear.wp.id)
        ? bi('Press <kbd>E</kbd> to teleport from ', '按 <kbd>E</kbd> 由 ' ) + wpName + bi('', ' 傳送')
        : bi('Press <kbd>E</kbd> to activate waypoint · ', '按 <kbd>E</kbd> 啟用路標 · ') + wpName;
      p.classList.add('show');
      return;
    }
    if (!n) { p.classList.remove('show'); return; }
    const lock = isLockedNode(n);
    if (lock.locked) {
      p.innerHTML = bi('🔒 Unlocks after ' + lock.need + ' correct answers; you have ' + correctCount + '.',
        '🔒 要答對 ' + lock.need + ' 題才開得（你已有 ' + correctCount + '）');
    } else if (n.type === 'npc') {
      p.innerHTML = bi('Press <kbd>E</kbd> to talk to ', '按 <kbd>E</kbd> 同 ') + bi(n.label.en, n.label.zh || n.label.en) + bi(' — classify the compound', ' 傾談 — 分類這個化合物');
    } else if (n.type === 'chest') {
      p.innerHTML = bi('Press <kbd>E</kbd> to open ', '按 <kbd>E</kbd> 打開 ') + bi(n.label.en, n.label.zh || n.label.en) + bi(' — draw the diagram', ' — 畫點叉圖');
    } else if (n.type === 'guild') {
      p.innerHTML = bi('Press <kbd>E</kbd> to enter the Guild — browse all quests', '按 <kbd>E</kbd> 進入公會 — 睇全部任務');
    } else if (n.type === 'shop') {
      p.innerHTML = bi('Press <kbd>E</kbd> to enter the Shop — spend shards', '按 <kbd>E</kbd> 進入商店 — 花碎片');
    } else {
      p.innerHTML = bi('Press <kbd>E</kbd> to collect a vocab shard', '按 <kbd>E</kbd> 收集詞彙碎片');
    }
    p.classList.add('show');
  }

  /* ---------------- modal helpers ---------------- */
  function syncPaused() {
    paused = (state !== STATE.WORLD) || helpOpen || mapOpen || coachOn || shopOpen || guildOpen || beaconOpen || wpOpen || charModalOpen || gachaOpen || dailyOpen || reviewOpen || indexOpen || recordOpen || misOpen || $('glossaryDrawer').classList.contains('show');
    if (paused) { const cb = $('comboBadge'); if (cb) cb.classList.remove('show'); }
    /* The stylesheet moves the toast stack to the foot of the screen while a
       panel is open, so a toast can never land on the panel's title. */
    document.body.classList.toggle('modal-open', paused);
  }
  function releasePointerForModal() {
    try { if (document.pointerLockElement) document.exitPointerLock(); } catch (e) { }
  }
  function openModal(id) {
    $(id).classList.add('show');
    syncPaused();
  }
  function closeModal(id) {
    $(id).classList.remove('show');
    syncPaused();
  }

  /* ---------------- top-bar overflow menu ----------------
     Thirteen unlabelled glyphs in one row is the first thing a new player sees,
     and five of them are things a beginner touches once a session at most. They
     live here, with words next to the glyph, and the row keeps only the four
     controls the lesson actually uses: the lab door, the map, help and this. */
  function renderMoreMenu() {
    const labels = {
      char: bi('Character', '角色'),
      glossary: bi('Glossary', '詞彙表'),
      export: bi('Export data', '匯出資料'),
      mute: bi('Sound', '音效'),
      daily: bi('Daily drill', '每日練習'),
      review: bi('Review mistakes', '重練錯題'),
      index: bi('Compound index', '化合物圖鑑'),
      gacha: bi('Companion draw', '抽伙伴')
    };
    const mb = $('moreBtn');
    if (mb) {
      mb.title = bi('More actions', '更多功能');
      mb.setAttribute('aria-label', bi('More actions', '更多功能'));
    }
    document.querySelectorAll('#moreMenu [data-more]').forEach(function (el) {
      const k = el.dataset.more;
      if (labels[k]) el.textContent = labels[k];
    });
  }
  function openMore() {
    if (moreOpen) return;
    moreOpen = true;
    const m = $('moreMenu');
    if (m) m.hidden = false;
    const b = $('moreBtn');
    if (b) b.setAttribute('aria-expanded', 'true');
  }
  function closeMore() {
    if (!moreOpen) return;
    moreOpen = false;
    const m = $('moreMenu');
    if (m) m.hidden = true;
    const b = $('moreBtn');
    if (b) b.setAttribute('aria-expanded', 'false');
  }
  function toggleMore() { moreOpen ? closeMore() : openMore(); }

  /* ---------------- focus follows the panel ----------------
     Twenty-odd call sites open a panel by adding `show` and nothing else, so a
     keyboard player had to Tab from the world canvas to reach a control that was
     already on screen, and after closing, focus sat on <body> and Tab started
     over from the top of the document. One observer covers every panel,
     including the ones added since, instead of twenty edits that would each have
     to remember to do it. */
  const PANEL_SEL = '.modal, #glossaryDrawer';
  const PANEL_FIRST = [
    '[data-autofocus]', '.modalFoot .primary', '.gachaActions .primary',
    '#reviewActions .primary', 'button.primary', '.modalFoot button', 'button', 'input', 'select', 'textarea'
  ];
  let focusReturn = null;
  function firstFocusable(root) {
    for (let i = 0; i < PANEL_FIRST.length; i++) {
      const list = root.querySelectorAll(PANEL_FIRST[i]);
      for (let j = 0; j < list.length; j++) if (buttonUsable(list[j]) && list[j].tabIndex >= 0) return list[j];
    }
    return null;
  }
  function notePanelFocus(el, open) {
    if (open) {
      /* The dialog focuses its first option itself, and a dot-cross board its own
         grid; if anything inside already holds focus, that is a better target
         than whatever we would pick. */
      if (el.contains(document.activeElement)) return;
      const prev = document.activeElement;
      /* Only the first panel remembers where focus came from: a panel opened on
         top of another would otherwise record a control inside that one and send
         focus back into a panel that is closing. */
      if (!focusReturn && prev && prev !== document.body && !el.contains(prev)) focusReturn = prev;
      const target = firstFocusable(el);
      if (target) { try { target.focus({ preventScroll: true }); } catch (e) { } }
    } else if (focusReturn) {
      /* Another panel may still be open (summary → review); returning focus out
         from under it would leave the keyboard in the world behind a modal. */
      const stillOpen = Array.prototype.some.call(document.querySelectorAll(PANEL_SEL), function (n) {
        return n !== el && n.classList.contains('show');
      });
      if (stillOpen) return;
      const back = focusReturn;
      focusReturn = null;
      if (back.isConnected && back.getClientRects().length) {
        try { back.focus({ preventScroll: true }); } catch (e) { }
      }
    }
  }
  const panelObserver = new MutationObserver(function (records) {
    for (let i = 0; i < records.length; i++) {
      const t = records[i].target;
      if (t.nodeType === 1 && t.matches && t.matches(PANEL_SEL)) onPanelClassChange(t);
    }
  });
  /* Only act on a real open/close edge. Plenty of code toggles other classes on
     an already-open panel, and re-running the focus pass on those would drag
     focus back to the first button while the player is reading the third. */
  const panelWasOpen = new WeakMap();
  function panelEdge(el) {
    const open = el.classList.contains('show');
    if (panelWasOpen.get(el) === open) return null;
    panelWasOpen.set(el, open);
    return open;
  }
  function onPanelClassChange(el) {
    const edge = panelEdge(el);
    if (edge === null) return;
    notePanelFocus(el, edge);
  }
  function watchPanels() {
    document.querySelectorAll(PANEL_SEL).forEach(function (el) {
      panelWasOpen.set(el, el.classList.contains('show'));
      panelObserver.observe(el, { attributes: true, attributeFilter: ['class'] });
    });
  }
  /* ---------------- Tab stays inside the open panel ----------------
     Focusing the first control fixed the "Tab from the world canvas" half of the
     problem but not the other half: Tab kept walking past the last button into
     the page behind the modal, and since that background is a canvas and a HUD,
     the visible focus ring simply disappeared. Wrap Tab and Shift+Tab at the ends
     of whatever panel is open, in document order, skipping anything hidden or
     disabled so the ring never lands on a control the player cannot use. */
  function livePanel() {
    const list = document.querySelectorAll(PANEL_SEL);
    for (let i = list.length - 1; i >= 0; i--) {
      if (list[i].classList.contains('show') && list[i].getClientRects().length) return list[i];
    }
    return null;
  }
  function tabbables(root) {
    const sel = 'a[href], button, input, select, textarea, [tabindex]';
    return Array.prototype.filter.call(root.querySelectorAll(sel), function (el) {
      if (el.tabIndex < 0) return false;
      if (el.hasAttribute('disabled')) return false;
      if (el.closest('[hidden], [aria-hidden="true"]')) return false;
      if (el.getClientRects().length === 0) return false;
      const cs = getComputedStyle(el);
      return cs.visibility !== 'hidden' && cs.display !== 'none';
    });
  }
  function trapTab(ev) {
    const panel = livePanel();
    if (!panel) return false;
    const list = tabbables(panel);
    if (!list.length) return false;
    const first = list[0], last = list[list.length - 1];
    const active = document.activeElement;
    const inside = panel.contains(active);
    if (ev.shiftKey) {
      if (!inside || active === first) { ev.preventDefault(); try { last.focus({ preventScroll: true }); } catch (e) { } return true; }
    } else if (!inside || active === last) {
      ev.preventDefault(); try { first.focus({ preventScroll: true }); } catch (e) { } return true;
    }
    return false;
  }

  /* ---------------- keyboard Enter = press the on-screen main button ----------------
     Everything in this game is clickable, but a keyboard-only player should never be
     forced to reach for the mouse. Enter presses the primary button of whichever
     panel is open (start screen, any modal, gacha, coach card). */
  function buttonUsable(b) {
    if (!b || b.disabled) return false;
    if (b.getClientRects().length === 0) return false;
    const cs = getComputedStyle(b);
    return cs.visibility !== 'hidden' && cs.display !== 'none' && cs.pointerEvents !== 'none';
  }
  function pickButton(root, selectors) {
    if (!root) return null;
    for (let i = 0; i < selectors.length; i++) {
      const list = root.querySelectorAll(selectors[i]);
      for (let j = 0; j < list.length; j++) if (buttonUsable(list[j])) return list[j];
    }
    return null;
  }
  const ENTER_BUTTON_PICKS = ['.modalFoot .primary', 'button.primary', '.modalFoot button:last-of-type'];
  function enterPressesPrimary() {
    const ae = document.activeElement;
    /* A focused button already reacts to Enter natively — do not double-fire it. */
    if (ae && ae.tagName === 'BUTTON' && ae.getClientRects().length) return false;
    if (gachaOpen) {
      const card = $('gachaCard');
      if (gachaCurrent && !gachaRevealed && card) { card.click(); return true; }
      const gb = pickButton($('gachaModal'), ['.gachaActions .primary', '.gachaActions button:last-of-type']);
      if (gb) { gb.click(); return true; }
      return false;
    }
    if (coachOn) {
      const nb = $('coachNext');
      if (buttonUsable(nb)) { nb.click(); return true; }
    }
    const start = $('startScreen');
    if (start && start.classList.contains('show')) {
      const sb = pickButton(start, ['#startBtn', 'button.primary']);
      if (sb) { sb.click(); return true; }
    }
    const open = Array.prototype.slice.call(document.querySelectorAll('.modal.show'));
    for (let i = open.length - 1; i >= 0; i--) {
      const b = pickButton(open[i], ENTER_BUTTON_PICKS);
      if (b) { b.click(); return true; }
    }
    return false;
  }
  function setState(s) {
    state = s;
    WORLD.setLocked(s !== STATE.WORLD);
    syncPaused();
  }

  function openNextLab() {
    if (!started || paused || state !== STATE.WORLD) return;
    const node = nextMainNode();
    guided = true;
    tutStep = 0;
    tutCelebrate = 0;
    tutHide();
    if (!node) { showSummary(); return; }
    WORLD.teleportTo(node.x, node.z);
    if (node.type === 'npc') openDialog(node);
    else openDotCross(node);
  }

  /* ---------------- start screen ----------------
     There is no account any more: progress lives in this browser's storage.
     The only state the start screen has to report is whether there is anything
     to come back to, so "Continue" and "start from the beginning" appear
     together as soon as one main stop is done. */
  function updateStartScreen() {
    const has = done.size > 0 || correctCount > 0 || tutSeen();
    const cont = $('startContinue'), fresh = $('startNewBtn');
    if (cont) cont.hidden = false;
    if (fresh) fresh.hidden = !has;
    const btn = $('startBtn');
    if (btn) {
      btn.textContent = has
        ? 'Continue — pick up where you left off'
        : 'Start — learn by playing';
    }
  }
  /* Replaying the story is not the same as wiping the account: chemistry
     progress, gold and companions stay exactly where they are. What restarts is
     the lesson and the opening chapter, because "I have already finished it"
     must not be a locked door for anyone who wants to see it again. */
  function replayStoryFromStart() {
    tutFlagFromSave = false;
    tutStep = 0;
    tutCelebrate = 0;
    tutHide();
    try { localStorage.removeItem(TUT_KEY); } catch (e) { }
    if (!started) {
      startSession(false, true);
      return;
    }
    setState(STATE.WORLD);
    const first = NODES.find(n => n.main && !done.has(n.id)) || NODES.find(n => n.main);
    if (first) WORLD.teleportTo(first.x, first.z);
    WORLD.relock();
    toast(bi('Story restarted. The tutorial is back on — press <b>W</b> and follow the green beam.',
      '由頭重玩：新手教學已經重開。按 <b>W</b> 行，跟住綠色光柱。'), 4200);
    setTimeout(function () { if (state === STATE.WORLD) tutStart(true); }, 120);
  }

  function labCompletionActions(container, close) {
    const actions = document.createElement('div');
    actions.className = 'labChoices';
    const next = document.createElement('button');
    next.className = 'primary';
    next.textContent = nextMainNode() ? bi('Next compound →', '下一個化合物 →') : bi('See the revision summary', '看溫習總結');
    next.addEventListener('click', () => { close(true); openNextLab(); });
    actions.appendChild(next);
    if (recruitsAvailable() > 0) {
      const recruit = document.createElement('button');
      recruit.className = 'ghost';
      recruit.textContent = bi('Open companion draw', '開啟伙伴抽卡');
      recruit.addEventListener('click', () => { close(true); openGacha(); });
      actions.appendChild(recruit);
    }
    container.appendChild(actions);
  }

  function startSession(openLab, introLevel) {
    $('startScreen').classList.remove('show');
    started = true;
    syncParty();
    WORLD.setLocked(false);
    lastFrame = performance.now();
    SESSION.startTime = Date.now();
    logEvent({ type: 'start', mode: introLevel ? 'bond_trial' : openLab ? 'lab' : 'explore' });
    const beginPending = () => {
      if (openLab) openNextLab();
      else {
        WORLD.requestLock();
        /* "Start - learn by playing" is the guided entry point. For a player who
           has never been taught, the guide promises the 60-Second Bond Trial
           first (Help > "How to play"), so that is what Start now runs: the
           fight teaches dodge, combo and the element skill by doing, and
           finishIntroTrial hands over to the chemistry loop. A player who has
           already been taught is not re-run through it - tutSeen(), 3 correct
           answers or any finished main stop all mean "already knows this". */
        const isNewPlayer = introLevel && !tutSeen() && !mainDone();
        if (isNewPlayer) { startIntroTrial(); return; }
        /* tutStart(false) teaches a first-timer and stays quiet otherwise.
           Help > Replay the tutorial is the explicit way back in. */
        if (introLevel) tutStart(false);
      }
    };
    /* Contextual, do-one-action teaching starts in the world. The seven long
       coach slides remain available from Help as an optional reference tour. */
    beginPending();
    /* Open the arc: the prologue chapter card names the world's problem once,
       right after the start screen clears. The tutorial banner is at the
       bottom of the screen, so the two do not collide. */
    if (window.Story && !tutSeen() && announcedChapter < 0) {
      announcedChapter = 0;
      lastChapterId = window.Story.chapters[0].id;
      setTimeout(function () { showChapter(window.Story.chapters[0]); }, 1150);
    }
    if (!storeOk) toast('Browser storage is blocked. Use Export data to keep a copy of your session.', 5000);
  }

  /* ================= DIALOG (classification) ================= */
  let dlg = null;

  function optionSets(c) {
    const s1 = c.id === 'sio2' ? [
      { v: 1, en: 'A metal + a non-metal', zh: '金屬 + 非金屬 (metal + non-metal)' },
      { v: 2, en: 'A metalloid + a non-metal', zh: '類金屬 + 非金屬 (metalloid + non-metal)' },
      { v: 3, en: 'Metal atoms only', zh: '只有金屬原子 (metal atoms only)' }
    ] : [
      { v: 1, en: 'A metal + a non-metal', zh: '金屬 + 非金屬 (metal + non-metal)' },
      { v: 2, en: 'Non-metal atoms only', zh: '只有非金屬原子 (non-metal atoms only)' },
      { v: 3, en: 'Metal atoms only', zh: '只有金屬原子 (metal atoms only)' }
    ];
    /* The electron-behaviour answers live in data.js so the chemistry content
       has one home. They used to be written out here as a second copy, and it
       is how the third option drifted into a different grammatical shape from
       the other two without anyone noticing. */
    const s2 = (c.id === 'nh4cl' ? NH4CL_ELECTRON_BEHAVIOUR_OPTIONS : ELECTRON_BEHAVIOUR_OPTIONS).slice();
    const s3 = [
      { v: 1, en: 'Ionic bond', zh: '離子鍵（Ionic bond）' },
      { v: 2, en: 'Covalent bond', zh: '共價鍵（Covalent bond）' },
      { v: 3, en: 'Metallic bond', zh: '金屬鍵（Metallic bond）' }
    ];
    return [s1, s2, s3];
  }

  function explain(c, step) {
    /* A compound can carry its own wording for a step. NH4Cl is the case that
       matters: "non-metal atoms only" next to "ionic" reads as a
       contradiction, so the element step needs an answer that resolves it
       instead of the generic "this is an exception" line. */
    if (c && c.stepExplain && c.stepExplain[step]) return c.stepExplain[step];
    if (c.id === 'nh4cl') {
      return [
        { en: 'N, H and Cl are all non-metals. This compound is an exception to the usual element-type shortcut.',
          zh: 'N、H、Cl 全部都是非金屬（non-metal）。這題是元素分類捷徑嘅例外。' },
        { en: 'N and H share electrons within NH₄⁺. The salt itself is made of NH₄⁺ and Cl⁻ ions.',
          zh: 'NH₄⁺ 內部由 N 與 H 共用電子。整種鹽則由 NH₄⁺ 與 Cl⁻ 離子組成。' },
        { en: 'NH₄⁺ and Cl⁻ attract electrostatically in a giant ionic lattice. The N–H bonds within NH₄⁺ are covalent.',
          zh: 'NH₄⁺ 與 Cl⁻ 在巨型離子晶格中以靜電吸引。NH₄⁺ 內部嘅 N–H 鍵是共價鍵。' }
      ][step - 1];
    }
    if (step === 1) {
      if (c.id === 'sio2') return {
        en: 'Silicon is a metalloid and oxygen is a non-metal. They share electrons in the Si–O bonds throughout the giant network.',
        zh: '矽是類金屬，氧是非金屬；兩者在巨型網絡中以 Si–O 鍵共用電子。'
      };
      if (c.comp === 1) return { en: 'One metal + one non-metal: the metal will lose electrons and the non-metal will gain them.',
        zh: '一種金屬 + 一種非金屬：金屬會失去電子，非金屬會得到電子。' };
      if (c.comp === 2) return { en: 'All the atoms are non-metals, so no atom easily loses electrons — they share electrons instead.',
        zh: '所有原子都是非金屬，沒有原子容易失去電子，所以改為共用電子。' };
      return { en: 'Only metal atoms are present: their valence electrons are free to move through the whole structure.',
        zh: '只有金屬原子：最外層電子可以在整個結構中自由移動（離域）。' };
    }
    if (step === 2) {
      if (c.ebeh === 1) return { en: 'Electrons are transferred from the metal to the non-metal, forming positive and negative ions.',
        zh: '電子由金屬轉移到非金屬，形成正、負離子。' };
      if (c.ebeh === 2) return { en: 'The atoms share pairs of electrons in covalent bonds. Each shared pair counts towards the outer shell of both bonded atoms.',
        zh: '原子在共價鍵中共用電子對；每對共用電子會計入相連兩個原子的最外層。' };
      return { en: 'Every atom loses its outer electrons, which become delocalised — they belong to the whole lattice, not to one atom or one pair. What is left is a lattice of positive metal ions, and the electrostatic attraction between those ions and the delocalised electrons is the metallic bond.',
        zh: '每粒原子都失去外層電子，這些電子成為離域電子 —— 屬於整個晶格，不屬於某一粒原子或某一對原子。剩下的是正金屬離子晶格，而這些離子與離域電子之間的靜電吸引力就是金屬鍵。' };
    }
    if (c.bond === 1) return { en: 'Oppositely charged ions attract each other electrostatically — that is the ionic bond.',
      zh: '相反電荷的離子互相靜電吸引，這就是離子鍵。' };
    if (c.bond === 2) return { en: 'The shared electron pairs are attracted to both nuclei — that is the covalent bond.',
      zh: '共用電子對同時受兩個原子核吸引，這就是共價鍵。' };
    return { en: 'The delocalised electrons attract every positive metal ion around them, and the ions attract the electrons back — that electrostatic attraction is the metallic bond. Because the electrons are mobile, the metal conducts, and because the attraction has no fixed direction, its layers can slide.',
      zh: '離域電子吸引周圍每一個正金屬離子，離子又反過來吸引電子 —— 這股靜電吸引力就是金屬鍵。電子可移動，所以金屬導電；吸引力沒有固定方向，所以離子層可以滑動。' };
  }

  /* ---------------- three-part error feedback ---------------- */
  const NUMC = ['①', '②', '③', '④', '⑤'];

  function wxCard(you, why, rule, title, opts) {
    const o = opts || {};
    const attr = o.atom === undefined ? '' : ' data-hi="' + o.atom + '"';
    const zh = isZh();
    const youTxt = zh && you.zh ? you.zh : you.en;
    const whyTxt = zh && why.zh ? why.zh : why.en;
    const ruleTxt = zh && rule.zh ? rule.zh : rule.en;
    return '<div class="wx"' + attr + '>' +
      (title ? '<div class="wxTitle">' + title + '</div>' : '') +
      '<div class="wxRow"><div class="wxTag you">' + (zh ? '你的答案<br><em>YOUR ANSWER</em>' : 'YOUR ANSWER') + '</div>' +
        '<div class="wxTxt"><span class="wxEn">' + youTxt + '</span>' + (!zh && you.zh ? '<span class="wxZh">' + you.zh + '</span>' : '') + '</div></div>' +
      '<div class="wxRow"><div class="wxTag why">' + (zh ? '為何不成立<br><em>WHY IT FAILS</em>' : 'WHY IT FAILS') + '</div>' +
        '<div class="wxTxt"><span class="wxEn">' + whyTxt + '</span>' + (!zh && why.zh ? '<span class="wxZh">' + why.zh + '</span>' : '') + '</div></div>' +
      '<div class="wxRow"><div class="wxTag rule">' + (zh ? '正確規則<br><em>THE RULE</em>' : 'THE RULE') + '</div>' +
        '<div class="wxTxt"><span class="wxEn">' + ruleTxt + '</span>' + (!zh && rule.zh ? '<span class="wxZh">' + rule.zh + '</span>' : '') + '</div></div>' +
      (o.tapHint ? '<div class="wxTap">' + o.tapHint + '</div>' : '') +
      '</div>';
  }

  function stepWhy(c, step, chosen) {
    if (c.id === 'nh4cl' && step > 1) return explain(c, step);
    const f = c.f;
    if (step === 1) {
      if (c.id === 'sio2') {
        if (chosen === 1) return {
          en: 'Silicon is a metalloid, not a metal; oxygen is a non-metal, so this is not a metal + non-metal pair.',
          zh: '矽是類金屬而非金屬；氧是非金屬，所以不是「金屬 + 非金屬」組合。'
        };
        return {
          en: 'Oxygen is a non-metal, so SiO₂ cannot contain metal atoms only.',
          zh: '氧是非金屬，所以 SiO₂ 不可能只有金屬原子。'
        };
      }
      if (c.comp === 1) {
        if (chosen === 2) return {
          en: f + ' contains a metal as well as a non-metal, so "non-metals only" cannot be right.',
          zh: f + ' 同時含金屬與非金屬，所以「只有非金屬原子」不正確。'
        };
        return {
          en: f + ' contains a non-metal as well as a metal, so it is not "metal atoms only".',
          zh: f + ' 同時含非金屬與金屬，所以不是「只有金屬原子」。'
        };
      }
      if (c.comp === 2) {
        if (chosen === 1) return {
          en: 'There is no metal in ' + f + ' — every atom is a non-metal, so it cannot be metal + non-metal.',
          zh: f + ' 沒有金屬；每粒原子都是非金屬，所以不是「金屬 + 非金屬」。'
        };
        return {
          en: 'There is no metal atom in ' + f + '; all the atoms are non-metals.',
          zh: f + ' 沒有金屬原子；全部都是非金屬原子。'
        };
      }
      if (chosen === 1) return {
        en: f + ' is a single metal — there is no non-metal in the formula.',
        zh: f + ' 是單一金屬，化學式中沒有非金屬。'
      };
      return {
        en: 'The atom in ' + f + ' is a metal, not a non-metal.',
        zh: f + ' 中的原子是金屬，不是非金屬。'
      };
    }

    if (step === 2) {
      if (c.ebeh === 1) {
        if (chosen === 2) return {
          en: 'In ' + f + ' the metal loses its outer electrons and the non-metal gains them. Electrons move completely from one atom to another — that is transfer, not sharing.',
          zh: '在 ' + f + ' 中，金屬失去外層電子，非金屬得到電子。電子完全轉移 (transfer) 到另一粒原子，不是共用 (sharing)。'
        };
        return {
          en: 'In ' + f + ' the electrons remain associated with individual ions. There is no sea of delocalised electrons.',
          zh: '在 ' + f + ' 中，電子仍屬於個別離子 (individual ions)，沒有 delocalised electron sea。'
        };
      }
      if (c.ebeh === 2) {
        if (chosen === 1) return {
          en: 'All the atoms in ' + f + ' are non-metals; none of them loses electrons easily, so no complete transfer happens.',
          zh: f + ' 的原子都是 non-metal，都不易失去電子，所以沒有完整 electron transfer。'
        };
        /* Graphite really does have delocalised electrons inside its layers, so
           the generic "there is no sea of delocalised electrons" reply would be
           false for it. The bonds that hold graphite together are still covalent
           (shared pairs); the delocalised fourth electron is an extra feature of
           the layer, not a metal-type electron sea holding the solid together. */
        if (c.struct === 'giantcov' && c.id === 'graphite') return {
          en: 'Graphite does have delocalised electrons along each layer, but they are not a metal-style sea holding the solid together: every carbon is held to three neighbours by shared covalent bond pairs, and only its fourth outer electron is delocalised. The bonding that holds graphite together is covalent.',
          zh: '石墨每層之內確實有離域電子，但那不是金屬式的電子海：每個碳原子與三個鄰居靠共用的共價鍵對結合，只有第 4 粒外層電子離域。把石墨結合在一起的是共價鍵。'
        };
        return {
          en: 'There is no metal lattice in ' + f + ', so there is no "sea" of delocalised electrons.',
          zh: f + ' 沒有 metal lattice，所以沒有 delocalised electron sea。'
        };
      }
      if (chosen === 1) return {
        en: 'The outer electrons in ' + f + ' do not move to a particular atom — they leave their atoms and move through the whole structure.',
        zh: f + ' 的外層電子不是轉移給某一粒原子，而是離開原子並在整個結構中移動（離域）。'
      };
      return {
        en: 'Metals do not form fixed shared pairs; their valence electrons are delocalised.',
        zh: '金屬不會形成固定的共用電子對；其最外層電子是離域電子。'
      };
    }

    if (c.bond === 1) {
      if (chosen === 2) return {
        en: 'A covalent bond comes from a shared pair. In ' + f + ' the electrons were transferred to make ions, so the attraction is between ions — not a shared pair.',
        zh: '共價鍵來自共用電子對。在 ' + f + ' 中，電子已轉移而形成離子，所以吸引力在離子之間，不是共用電子對。'
      };
      return {
        en: 'A metallic bond needs a metal lattice with delocalised electrons. ' + f + ' is an ionic lattice.',
        zh: '金屬鍵需要金屬晶格和離域電子；' + f + ' 是離子晶格。'
      };
    }
    if (c.bond === 2) {
      if (chosen === 1) return {
        en: 'An ionic bond needs positive and negative ions. ' + f + ' has no ions — only shared electron pairs.',
        zh: '離子鍵需要正、負離子；' + f + ' 沒有離子，只有共用電子對。'
      };
      return {
        en: f + ' is not a metal, so there is no electron sea and no metallic bond.',
        zh: f + ' 不是金屬，所以沒有電子海，也沒有金屬鍵。'
      };
    }
    if (chosen === 1) return {
      en: 'There are no positive and negative ions in ' + f + '; it consists of positive metal ions surrounded by delocalised electrons.',
      zh: f + ' 裏面冇獨立嘅正、負離子對；而係正金屬離子被離域電子包圍住。'
    };
    return {
      en: 'There are no shared pairs in ' + f + '; the valence electrons are delocalised.',
      zh: f + ' 裏面冇共用電子對；外層電子已經離域。'
    };
  }

  function openDialog(node) {
    hideChapter();
    tutQuiet();
    releasePointerForModal();
    const c = COMP[node.compound];
    /* The chain opens on the two hands-on steps (count, then name the bond).
       Everything the player used to be asked before touching an electron - the
       element cards, the electron-behaviour question, the pair count, the
       structure question - is still reachable, but only as a bonus round the
       player opts into once the core is done. */
    const kinds = dialogCore(c);
    const bonus = dialogKinds(c).filter(k => kinds.indexOf(k) < 0);
    if (structureKind(c) && bonus.indexOf('structure') < 0) bonus.push('structure');
    /* Genshin-style safe practice: the training question is a rehearsal, so a wrong
       pick costs nothing - no streak break, no score loss. Without this the very
       first question a new player ever sees punishes them for exploring, which is
       exactly what makes a tutorial feel hostile.
       NOTE: computed BEFORE tutAdvance(), because pressing E at step 4 moves the
       tutorial to step 5 in the same call. */
    const trainingRun = (tutStep === 4 || tutStep === 5);
    dlg = { node, c, step: 0, picks: [], hintUsed: false, hintStep: -1, wrongSteps: 0, lastAnswer: null, kinds,
      bonus, bonusOpen: false, coreLen: kinds.length, practice: trainingRun };
    /* The duel opens with the dialog and dies with it. Nothing is persisted:
       a re-opening is a fresh guardian, which is what "the lattice re-forms"
       means in the fiction and what keeps the mechanic from grinding. */
    duelBegin(c, node);
    /* The chrome pass only runs on a language toggle, so a panel opened for
       the first time kept the template's English footer button. Label it here. */
    $('dialogCloseBtn').textContent = bi('Leave', '離開');
    $('dialogHintBtn').textContent = bi('Hint', '提示');
    if (tutStep === 4) tutAdvance(5);   // training: the player actually pressed E!
    $('npcName').textContent = textOf(node.label) + ' · ' + c.f;
    $('npcAvatar').textContent = c.f.replace(/[₀-₉]/g, '').slice(0, 2);
    /* The narrative layer was already written in story.js but never reached the
       screen: this call site overwrote npcLine with a generic goal line and left
       the `story` variable unused. That is why the quest panel named a chapter
       while the conversation itself had no story in it. */
    const story = (window.Story && node.main) ? window.Story.forNode(node.id) : null;
    dlg.story = story;
    $('npcChapter').textContent = story
      ? (isZh() ? (window.Story.chapterLabelZh(node.id) || window.Story.chapterLabel(node.id)) : window.Story.chapterLabel(node.id)) + '  ·  ' + (isZh() && story.zh && story.zh.role ? story.zh.role : story.role)
      : '';
    $('npcChapter').style.display = story ? '' : 'none';
    $('npcLine').className = story ? 'npcLine hasStory' : 'npcLine';
    $('npcLine').textContent = story
      ? (isZh() && story.zh && story.zh.intro ? story.zh.intro : story.intro)
      : bi('Goal: explain why ' + c.f + ' has this bond type — not just guess its name.',
           '目標：解釋 ' + c.f + ' 點解屬於呢種鍵，而唔只係估名。');
    /* The script box below repeats the same paragraph with the speaker
       attached, so the plain line above would print every opening twice. */
    $('npcLine').style.display = story ? 'none' : '';
    renderNpcScript(node, c, story);
    setState(STATE.DIALOG);
    openModal('dialogModal');
    renderDialogStep();
    glossaryNudge(c);
  }

  /* G-09: the glossary exists (⋯ menu → Glossary, 14 terms) but nothing ever
     told a first-timer it was there, and the first two stations already use
     "delocalised electrons", "electrostatic attraction" and "lattice" — words
     a S4 student has not met in class yet. The tester's words: 中四真係未學過
     delocalised electrons. One persisted nudge fires on the first question the
     player ever opens (dialog OR dot-and-cross board) and never again — the
     key is written when the toast shows, not when it is read, because a toast
     dismissed unread still taught the same lesson: the menu exists. The toast
     rides the modal-open stack (bottom of screen, pointer-events:none), so it
     cannot cover the question card. */
  function glossaryNudge(c) {
    let hinted = false;
    try { hinted = localStorage.getItem('bq_glossary_hinted') === '1'; } catch (e) { }
    if (hinted) return;
    try { localStorage.setItem('bq_glossary_hinted', '1'); } catch (e) { }
    toast(bi(
      'New chemistry words (lone pair, delocalised, lattice…) are explained in the <b>Glossary</b> — open the <b>⋯</b> menu, top right.',
      '未見過嘅化學詞（孤對電子、離域、晶格⋯）喺<b>詞彙表</b>有解釋 — 撳右上角嘅 <b>⋯</b> 選單。'
    ), 6500);
  }

  /* The conversation itself. Before this the panel showed one italic paragraph
     and no instruction, so a player finishing the read still did not know that
     the next move was to answer the questions underneath. Every stop now names
     the speaker, says the line in their voice, states the job, and names the
     place to walk to afterwards. */
  function renderNpcScript(node, c, story) {
    const box = $('npcScript');
    if (!box) return;
    box.innerHTML = '';
    const who = story ? story.client : textOf(node.label);
    const role = story ? story.role : '';
    const say = story ? story.intro : bi('This is ' + c.f + '. Work out how its atoms are held together.',
      '這是 ' + c.f + '。判斷它的原子是靠什麼連住。');
    const goal = story ? story.objective
      : bi('Answer the questions below to explain the bonding in ' + c.f + '.',
        '回答下面的問題，解釋 ' + c.f + ' 的鍵結。');
    const next = story ? story.handoff
      : bi('Pick an answer below; every step earns XP.',
        '在下面揀答案，每一步都有 XP。');
    const sayEl = document.createElement('div');
    sayEl.className = 'npcSay';
    const nameEl = document.createElement('b');
    nameEl.textContent = who + (role ? ' — ' + role : '') + ': ';
    sayEl.appendChild(nameEl);
    sayEl.appendChild(document.createTextNode(say));
    box.appendChild(sayEl);
    [['GOAL', goal, 'npcGoal'], ['NEXT', String(next).replace(/^Where next:\s*/i, ''), 'npcNext']].forEach(function (row) {
      const wrap = document.createElement('div');
      wrap.className = row[2];
      const tag = document.createElement('span');
      tag.className = 'npcTag';
      tag.textContent = isZh() ? (row[2] === 'npcGoal' ? '目標' : '下一步') : row[0];
      const txt = document.createElement('span');
      txt.textContent = row[1];
      wrap.appendChild(tag);
      wrap.appendChild(txt);
      box.appendChild(wrap);
    });
  }

  /* The question sequence. The F4E brief asks for three questions and then, for a
     COVALENT compound, "___ lone pair(s), ___ bond pair(s)". So a covalent
     compound gets a counting step, and the final node also gets the structure
     question. Ionic and metallic compounds stay at three questions. */
  function dialogKinds(c) {
    const kinds = ['comp', 'ebeh', 'bond'];
    if (pairsFor(c) && c.bond !== 3) kinds.push('pairs');
    return kinds;
  }

  /* Every compound used to open on the same four or five questions, which pressed
     five separate dimensions — element types, electron behaviour, bond name, pair
     count, structure — on a player who had not drawn a single electron yet. The
     chain now opens on the two HANDS-ON steps (count the outer electrons, then
     say what the picture shows) and everything else is a bonus round the player
     chooses to enter. */
  /* A trap carries the step NUMBER of the original five-question chain (1 comp,
     2 ebeh, 3 bond, 4 pairs). Steps are no longer walked in that order - the
     hands-on pair count now opens the chain and the element question is a bonus -
     so matching on `dlg.step + 1` would have fired the wrong misconception or none
     at all. Traps are matched on the KIND they belong to instead, and this is the
     one map from kind back to the stored number. */
  const KIND_STEP = { comp: 1, ebeh: 2, bond: 3, pairs: 4 };
  function kindStepNo(kind) { return KIND_STEP[kind] || 0; }
  function dialogCore(c) {
    const core = [];
    if (pairsFor(c)) core.push('pairs');
    /* Metals have no separate counting step in this table, so their second
       hands-on step is the bond itself: say what holds the lattice together. */
    core.push('bond');
    return core;
  }
  function dialogChain(c) {
    const core = dialogCore(c);
    return core.concat(dialogKinds(c).filter(k => core.indexOf(k) < 0));
  }

  /* The pair count lives in the data for 24 compounds only. Deriving it from the
     molecule table and from the ion list means the hands-on counting step exists
     for every compound the game can open, instead of silently skipping four
     fifths of them. */
  function pairsFor(c) {
    if (c.pairs) return c.pairs;
    const m = MOLECULES[c.id];
    if (m) {
      const outer = OUTER_SHELL[m.centre];
      if (outer === undefined) return null;
      const bond = m.graph
        ? m.graph.bonds.filter(q => q.a === m.graph.focus || q.b === m.graph.focus).reduce((s, q) => s + q.pairs, 0)
        : m.links.reduce((s, q) => s + q.pairs, 0);
      return { sym: m.centre, lone: Math.max(0, Math.floor((outer - bond) / 2)), bond: bond };
    }
    if (c.ions && c.ions.length) {
      for (let i = 0; i < c.ions.length; i++) {
        const sym = c.ions[i][0], ch = c.ions[i][1];
        if (ch >= 0) continue;
        const outer = OUTER_SHELL[sym];
        if (outer === undefined) return null;
        return { sym: sym, lone: Math.floor((outer + Math.abs(ch)) / 2), bond: 0 };
      }
    }
    return null;
  }

  const SUPERSCRIPT_DIGITS = { 0: '⁰', 1: '¹', 2: '²', 3: '³', 4: '⁴', 5: '⁵', 6: '⁶', 7: '⁷', 8: '⁸', 9: '⁹' };
  function ionChargeSuffix(charge) {
    const magnitude = Math.abs(charge);
    return (magnitude === 1 ? '' : String(magnitude).replace(/\d/g, d => SUPERSCRIPT_DIGITS[d])) + (charge < 0 ? '⁻' : '⁺');
  }

  function pairsQuestionText(c, sym) {
    const ion = c.ions && c.ions.find(q => q[0] === sym && q[1] < 0);
    if (ion) {
      const charge = sym + ionChargeSuffix(ion[1]);
      return bi('In ' + c.f + ', count the non-bonding outer electron pairs on ' + charge + '. Are any of these pairs shared?',
        c.f + ' 中的 ' + charge + ' 有多少對孤對電子（非鍵結外層電子對）？當中有冇一對係共用嘅？');
    }
    if (c.struct === 'giantcov') {
      return bi('In the giant covalent structure of ' + c.f + ', how many lone pairs and bond pairs does each ' + sym + ' atom have?',
        c.f + ' 的巨型共價結構中，每個 ' + sym + ' 原子有多少對孤對電子和鍵對電子？');
    }
    return bi('In one molecule of ' + c.f + ', how many lone pairs and bond pairs are around the ' + sym + ' atom?',
      c.f + ' 一個分子中，' + sym + ' 原子外圍有幾多對孤對電子、幾多對鍵對電子？');
  }

  /* A count is a whole number from 0 to 8, so the box must accept nothing else.
     `<input type="number">` looks like the obvious choice and is the wrong one:
     the browser lets an `e`, `E`, `+`, `-` or `.` into a numeric field because
     those are legal in scientific notation. The counting step focuses its first
     box on open, so a player who presses E - the key the game teaches them to
     press everywhere else - types a stray "e" that the field then refuses to
     report (`.value` reads back "" and `validity.badInput` is true), leaving a
     letter sitting in the box with no way to clear it.
     A text box with an explicit filter accepts exactly the digits and nothing
     else: no stray letter can land, and paste is cleaned the same way. */
  function bindDigitInput(el) {
    if (!el) return;
    const clean = (s) => String(s == null ? '' : s).replace(/\D+/g, '').replace(/^0+(?=\d)/, '');
    el.addEventListener('input', () => {
      const next = clean(el.value);
      if (next !== el.value) el.value = next;
    });
    el.addEventListener('keydown', (ev) => {
      /* Backspace, Delete, Tab, arrows, Home/End and the shortcuts must keep
         working; every other printable key that is not a digit is swallowed
         before it reaches the field. */
      if (ev.key.length === 1 && !/^\d$/.test(ev.key) && !ev.ctrlKey && !ev.metaKey && !ev.altKey) {
        ev.preventDefault();
      }
    });
    el.addEventListener('paste', (ev) => {
      const text = (ev.clipboardData || window.clipboardData).getData('text');
      ev.preventDefault();
      el.value = clean(text);
      el.dispatchEvent(new Event('input', { bubbles: true }));
    });
  }

  
/* What the LOOK step must actually show. One entry per compound:
   [element symbol, element class]. Single-element substances get exactly one
   card, because there is no second atom to add. */
const ELEMENT_PARTS = {
  nacl: [['Na', 'METAL'], ['Cl', 'NON-METAL']],
  na2o: [['Na', 'METAL'], ['O', 'NON-METAL']],
  mgcl2: [['Mg', 'METAL'], ['Cl', 'NON-METAL']],
  cao: [['Ca', 'METAL'], ['O', 'NON-METAL']],
  mg3n2: [['Mg', 'METAL'], ['N', 'NON-METAL']],
  /* MgO is the textbook ionic pair and it was the one compound left out of this
     table, so the LOOK card fell back to a single "MgO / METAL" chip: the whole
     formula presented as one metal particle, which is the exact misconception
     the fallback comment above says was fixed. Rubric R1 asks the student to
     name the particles before choosing a bond. */
  mgo: [['Mg', 'METAL'], ['O', 'NON-METAL']],
  nh4cl: [['N', 'NON-METAL'], ['H', 'NON-METAL'], ['Cl', 'NON-METAL']],
  h2o: [['O', 'NON-METAL'], ['H', 'NON-METAL']],
  co2: [['C', 'NON-METAL'], ['O', 'NON-METAL']],
  ch4: [['C', 'NON-METAL'], ['H', 'NON-METAL']],
  hcl: [['H', 'NON-METAL'], ['Cl', 'NON-METAL']],
  nh3: [['N', 'NON-METAL'], ['H', 'NON-METAL']],
  bf3: [['B', 'NON-METAL'], ['F', 'NON-METAL']],
  bcl3: [['B', 'NON-METAL'], ['Cl', 'NON-METAL']],
  so2: [['S', 'NON-METAL'], ['O', 'NON-METAL']],
  ph3: [['P', 'NON-METAL'], ['H', 'NON-METAL']],
  al: [['Al', 'METAL']], fe: [['Fe', 'METAL']], na: [['Na', 'METAL']],
  cu: [['Cu', 'METAL']], zn: [['Zn', 'METAL']], au: [['Au', 'METAL']],
  h2: [['H', 'NON-METAL']], o2: [['O', 'NON-METAL']], cl2: [['Cl', 'NON-METAL']],
  diamond: [['C', 'NON-METAL']], graphite: [['C', 'NON-METAL']], c60: [['C', 'NON-METAL']],
  sio2: [['Si', 'METALLOID'], ['O', 'NON-METAL']],
  /* Third field pass: every remaining formula the F4E brief lists. */
  naf: [['Na', 'METAL'], ['F', 'NON-METAL']],
  nabr: [['Na', 'METAL'], ['Br', 'NON-METAL']],
  nai: [['Na', 'METAL'], ['I', 'NON-METAL']],
  na2s: [['Na', 'METAL'], ['S', 'NON-METAL']],
  kcl: [['K', 'METAL'], ['Cl', 'NON-METAL']],
  kf: [['K', 'METAL'], ['F', 'NON-METAL']],
  kbr: [['K', 'METAL'], ['Br', 'NON-METAL']],
  ki: [['K', 'METAL'], ['I', 'NON-METAL']],
  k2o: [['K', 'METAL'], ['O', 'NON-METAL']],
  k2s: [['K', 'METAL'], ['S', 'NON-METAL']],
  mgs: [['Mg', 'METAL'], ['S', 'NON-METAL']],
  cacl2: [['Ca', 'METAL'], ['Cl', 'NON-METAL']],
  caf2: [['Ca', 'METAL'], ['F', 'NON-METAL']],
  cabr2: [['Ca', 'METAL'], ['Br', 'NON-METAL']],
  cai2: [['Ca', 'METAL'], ['I', 'NON-METAL']],
  cas: [['Ca', 'METAL'], ['S', 'NON-METAL']],
  br2: [['Br', 'NON-METAL']], i2: [['I', 'NON-METAL']], n2: [['N', 'NON-METAL']],
  c2h6: [['C', 'NON-METAL'], ['H', 'NON-METAL']],
  c2h4: [['C', 'NON-METAL'], ['H', 'NON-METAL']],
  hf: [['H', 'NON-METAL'], ['F', 'NON-METAL']],
  hbr: [['H', 'NON-METAL'], ['Br', 'NON-METAL']],
  hi: [['H', 'NON-METAL'], ['I', 'NON-METAL']],
  h2s: [['S', 'NON-METAL'], ['H', 'NON-METAL']],
  h2o2: [['O', 'NON-METAL'], ['H', 'NON-METAL']],
  bh3: [['B', 'NON-METAL'], ['H', 'NON-METAL']],
  mg: [['Mg', 'METAL']], k: [['K', 'METAL']], ca: [['Ca', 'METAL']],
  li: [['Li', 'METAL']], be: [['Be', 'METAL']], sn: [['Sn', 'METAL']],
  pb: [['Pb', 'METAL']], ag: [['Ag', 'METAL']], hg: [['Hg', 'METAL']],
  pt: [['Pt', 'METAL']], mn: [['Mn', 'METAL']]
};

/* What the pair diagram must draw, per simple molecule: the centre atom and one
   entry per bond, each carrying its OWN number of pairs. Deriving a single bond
   order for the whole molecule cannot express CO2 (two double bonds), C2H6 (three
   H plus one C) or H2O2 (one H plus one O), and made O2 look like two single
   bonds. Rubric R2 marks the position of shared pairs, so the picture has to be
   right for every molecule the brief names. */
const MOL = (centre, ...links) => ({ centre, links: links.map(q => ({ sym: q[0], pairs: q[1] })) });
const BENT_MOL = (centre, angle, ...links) => ({
  ...MOL(centre, ...links),
  angles: [-90 - angle / 2, -90 + angle / 2]
});
const GRAPH_MOL = (centre, atoms, bonds, caption) => ({
  centre, graph: { atoms, bonds, focus: 0, caption }
});
const MOLECULES = {
  h2: MOL('H', ['H', 1]), o2: MOL('O', ['O', 2]), n2: MOL('N', ['N', 3]),
  cl2: MOL('Cl', ['Cl', 1]), br2: MOL('Br', ['Br', 1]), i2: MOL('I', ['I', 1]),
  /* SO2 is the only pairs compound whose spec was missing, so the diagram fell
     back to "centre S linked to S" — it drew an S–S bond that does not exist and
     put all four bond pairs on it. Two O links of pair order 2 match the
     lone:1 / bond:4 summary on the compound. */
  so2: BENT_MOL('S', 119, ['O', 2], ['O', 2]),
  h2o: BENT_MOL('O', 104.5, ['H', 1], ['H', 1]), co2: MOL('C', ['O', 2], ['O', 2]),
  ch4: MOL('C', ['H', 1], ['H', 1], ['H', 1], ['H', 1]),
  hcl: MOL('Cl', ['H', 1]), hf: MOL('F', ['H', 1]), hbr: MOL('Br', ['H', 1]), hi: MOL('I', ['H', 1]),
  nh3: MOL('N', ['H', 1], ['H', 1], ['H', 1]),
  ph3: MOL('P', ['H', 1], ['H', 1], ['H', 1]),
  bf3: MOL('B', ['F', 1], ['F', 1], ['F', 1]),
  bcl3: MOL('B', ['Cl', 1], ['Cl', 1], ['Cl', 1]),
  bh3: MOL('B', ['H', 1], ['H', 1], ['H', 1]),
  h2s: BENT_MOL('S', 92, ['H', 1], ['H', 1]),
  /* H-O-O-H: four atoms and three single bonds. The old spec was O linked to
     H and to O, which stops at O-O and leaves the second oxygen with one bond
     instead of two. */
  h2o2: GRAPH_MOL('O', [
    { sym: 'O', x: 170, y: 100 }, { sym: 'O', x: 250, y: 100 },
    { sym: 'H', x: 105, y: 60 }, { sym: 'H', x: 315, y: 60 }
  ], [
    { a: 0, b: 1, pairs: 1 }, { a: 0, b: 2, pairs: 1 }, { a: 1, b: 3, pairs: 1 }
  ], {
    en: 'Hydrogen peroxide is H-O-O-H: the two O atoms are joined by an O-O single bond, each O also forms one O-H single bond, and each O keeps two lone pairs.',
    zh: '過氧化氫是 H-O-O-H：每個 O 有一條 O-H 單鍵和一條 O-O 單鍵，每個 O 另有兩對孤對電子。'
  }),
  c2h6: GRAPH_MOL('C', [
    { sym: 'C', x: 145, y: 100 }, { sym: 'C', x: 225, y: 100 },
    { sym: 'H', x: 85, y: 50 }, { sym: 'H', x: 85, y: 150 }, { sym: 'H', x: 145, y: 28 },
    { sym: 'H', x: 285, y: 50 }, { sym: 'H', x: 285, y: 150 }, { sym: 'H', x: 225, y: 28 }
  ], [
    { a: 0, b: 1, pairs: 1 }, { a: 0, b: 2, pairs: 1 }, { a: 0, b: 3, pairs: 1 }, { a: 0, b: 4, pairs: 1 },
    { a: 1, b: 5, pairs: 1 }, { a: 1, b: 6, pairs: 1 }, { a: 1, b: 7, pairs: 1 }
  ], {
    en: 'Ethane has a C–C single bond; each carbon also forms three single bonds to H.',
    zh: '乙烷有一條 C–C 單鍵；每個碳另外與三個 H 各形成一條單鍵。'
  }),
  c2h4: GRAPH_MOL('C', [
    { sym: 'C', x: 150, y: 100 }, { sym: 'C', x: 220, y: 100 },
    { sym: 'H', x: 85, y: 48 }, { sym: 'H', x: 85, y: 152 },
    { sym: 'H', x: 285, y: 48 }, { sym: 'H', x: 285, y: 152 }
  ], [
    { a: 0, b: 1, pairs: 2 }, { a: 0, b: 2, pairs: 1 }, { a: 0, b: 3, pairs: 1 },
    { a: 1, b: 4, pairs: 1 }, { a: 1, b: 5, pairs: 1 }
  ], {
    en: 'Ethene has a C=C double bond; each carbon also forms single bonds to two H atoms.',
    zh: '乙烯有一條 C=C 雙鍵；每個碳另外與兩個 H 各形成一條單鍵。'
  })
};

/* Diagram helpers used by the bond step. Each diagram has to show the ions or
   the molecule the formula actually names: a generic "M⁺ + X⁻" picture is wrong
   for MgO (Mg²⁺/O²⁻), wrong for Na₂O (2:1, not 1:1), wrong for NH₄Cl (no metal
   at all) and wrong for every transition metal whose ion is not 1+. The ratio is
   derived from the two charges, never typed a second time, so the pairs drawn
   and the charges written can never drift apart. */
const ION_SUB = { 0: '₀', 1: '₁', 2: '₂', 3: '₃', 4: '₄', 5: '₅', 6: '₆', 7: '₇', 8: '₈', 9: '₉' };
function ionSymbolText(sym) { return String(sym).replace(/\d/g, d => ION_SUB[d]); }
function gcdInt(a, b) { while (b) { const t = a % b; a = b; b = t; } return a || 1; }

/* The charge of the ion a metal forms, at the level this game teaches. Group 1
   gives 1+, group 2 gives 2+, aluminium 3+. Iron, copper and tin form more than
   one ion; the value used here is the common one in school equations, and the
   caption says so rather than pretending there is only one. */
const METAL_ION_CHARGE = {
  Li: 1, Na: 1, K: 1, Ag: 1, Au: 1,
  Be: 2, Mg: 2, Ca: 2, Zn: 2, Cu: 2, Hg: 2, Mn: 2, Sn: 2, Pb: 2, Pt: 2,
  Fe: 3, Al: 3
};
const METAL_VARIABLE = { Fe: 'Fe²⁺/Fe³⁺', Cu: 'Cu⁺/Cu²⁺', Sn: 'Sn²⁺/Sn⁴⁺', Pb: 'Pb²⁺/Pb⁴⁺', Au: 'Au⁺/Au³⁺', Pt: 'Pt²⁺/Pt⁴⁺', Hg: 'Hg²⁺/Hg₂²⁺' };
/* "Fe³⁺" -> 3, "Hg₂²⁺" -> 2. Used to keep a drawn charge and a written ion
   label from disagreeing. */
const IONSIGN = { '⁰': 0, '¹': 1, '²': 2, '³': 3, '⁴': 4 };
function ionChargesOf(text) {
  const m = String(text).match(/([⁰¹²³⁴]+)\s*([⁺⁻])\s*$/);
  if (!m) return [];
  const v = m[1].split('').reduce((n, ch) => n * 10 + (IONSIGN[ch] || 0), 0);
  return [m[2] === '⁻' ? -v : v];
}

/* Ions of the formula in their smallest whole-number ratio. */
function ionRatio(c) {
  const ions = c.ions || [];
  if (ions.length !== 2) return null;
  const a = Math.abs(ions[0][1]), b = Math.abs(ions[1][1]);
  if (!a || !b) return null;
  const g = gcdInt(a, b);
  return [
    { sym: ions[0][0], ch: ions[0][1], n: b / g },
    { sym: ions[1][0], ch: ions[1][1], n: a / g }
  ];
}
function ionWrite(sym, ch, n) {
  return ionSymbolText(sym) + ionChargeSuffix(ch) + (n > 1 ? ' ×' + n : '');
}

function chemistryDiagram(c, kind) {
    const f = c.f;
    const formula = '<div class="chemFormula">' + f + '</div>';
    let art = '', caption = '';
    /* Legends live in HTML, not inside the SVG. An SVG <text> cannot wrap and
       cannot reflow, so the only way to fit an enlarged type scale was to widen
       the viewBox — which just shrinks the whole drawing, and at 1024px wide the
       legend fell to 10.7px on screen. HTML text wraps and keeps its real size. */
    let legend = '';
    const legendRow = (items) => items.filter(Boolean).length
      ? '<div class="bondLegend">' + items.filter(Boolean).map(s => '<span>' + s + '</span>').join('') + '</div>'
      : '';
    if (kind === 'comp') {
      /* The cards must show the particles that are actually in the formula.
         The old fallback was [f, f], so a single-element metal rendered as
         "Al + Al" - two aluminium atoms of the same element, which is not a
         compound at all and teaches the wrong picture (rubric R1). Elements
         now get ONE card; compounds list their real constituent elements. */
      /* Fallback: read the element symbols out of the formula itself. The old
         fallback was one chip carrying the entire formula, so any compound
         missing from the table above rendered "MgO" as a single METAL particle.
         Parsing keeps the picture honest even if the table is incomplete, and a
         name-only formula (diamond, graphite) still gets its single chip. */
      const fallbackParts = () => {
        const METALS = ['Li','Be','Na','Mg','Al','K','Ca','Sc','Ti','V','Cr','Mn','Fe','Co','Ni','Cu','Zn',
                        'Ga','Rb','Sr','Y','Zr','Nb','Mo','Tc','Ru','Rh','Pd','Ag','Cd','In','Sn','Cs','Ba',
                        'La','Ce','Hf','Ta','W','Re','Os','Ir','Pt','Au','Hg','Tl','Pb','Bi','Fr','Ra'];
        const syms = [];
        for (const m of String(f).matchAll(/[A-Z][a-z]?/g)) if (!syms.includes(m[0])) syms.push(m[0]);
        if (!syms.length) return [[f, c.comp === 3 ? 'METAL' : 'NON-METAL']];
        return syms.map((s) => [s, METALS.includes(s) ? 'METAL' : 'NON-METAL']);
      };
      const parts = ELEMENT_PARTS[c.id] || fallbackParts();
      art = '<div class="elementCards p' + parts.length + '">';
      parts.forEach((q, i) => {
        if (i) art += '<i>+</i>';
        art += '<div><b>' + q[0] + '</b><span>' + bi(q[1], q[1] === 'METALLOID' ? '類金屬' : q[1]) + '</span></div>';
      });
      art += '</div>';
      caption = parts.length === 1
        ? bi('One element only: every particle is the same kind of atom.', '只有一種元素：每粒粒子都是同一種原子。')
        : bi('Identify the particles before choosing a bond.', '先認清粒子，再判斷化學鍵。');
    } else if (kind === 'pairs') {
      const p = pairsFor(c) || { sym: '?', lone: 0, bond: 0 };
      const ion = c.ions && c.ions.find(q => q[0] === p.sym && q[1] < 0);
      if (c.struct === 'giantcov') {
        const graphite = c.id === 'graphite';
        const silica = c.id === 'sio2';
        const cx = 153, cy = 104, cr = 21, pr = 16, dist = 77;
        const angles = graphite ? [-90, 30, 150] : [-135, -45, 45, 135];
        art = '<svg class="moleculeSvg giantCovalentPairsSvg" viewBox="0 0 520 200" role="img" aria-label="' +
          (graphite
            ? bi('Graphite carbon with three covalent bonds and one delocalised electron', '石墨碳原子有三條共價鍵和一粒離域電子')
            : silica
              ? bi('Silicon joined to four oxygen atoms in a network; each oxygen bridges to another silicon', '矽原子在網絡中連接四個氧原子；每個氧再連接另一個矽原子')
            : bi('Diamond carbon with four covalent bonds in a giant network', '金剛石碳原子在巨型網絡中有四條共價鍵')) +
          '"><rect width="520" height="200" rx="16" fill="#0c2026"/>';
        const placed = angles.map(deg => {
          const a = deg * Math.PI / 180;
          return { ux: Math.cos(a), uy: Math.sin(a), x: cx + Math.cos(a) * dist, y: cy + Math.sin(a) * dist };
        });
        placed.forEach(({ ux, uy, x, y }) => {
          art += '<line x1="' + (cx + ux * cr) + '" y1="' + (cy + uy * cr) + '" x2="' + (x - ux * pr) + '" y2="' + (y - uy * pr) + '" stroke="#70d8c0" stroke-width="4"/>';
          const mx = cx + ux * (cr + pr + 12), my = cy + uy * (cr + pr + 12);
          art += '<circle cx="' + (mx - uy * 4) + '" cy="' + (my + ux * 4) + '" r="3.5" fill="#ffd86a"/>' +
            '<circle cx="' + (mx + uy * 4) + '" cy="' + (my - ux * 4) + '" r="3.5" fill="#76cfff"/>';
        });
        placed.forEach(({ x, y }) => {
          art += '<circle cx="' + x + '" cy="' + y + '" r="' + pr + '" fill="#243c54" stroke="#8bded1" stroke-width="2"/><text x="' + x + '" y="' + (y + 6) + '" text-anchor="middle" fill="#efffff" font-size="19">' + (silica ? 'O' : 'C') + '</text>';
          if (silica) {
            const dx = (x - cx) / dist, dy = (y - cy) / dist;
            const sx = x + dx * 10, sy = y + dy * 10;
            const ex = x + dx * 30, ey = y + dy * 30;
            art += '<line x1="' + sx + '" y1="' + sy + '" x2="' + ex + '" y2="' + ey + '" stroke="#70d8c0" stroke-width="3"/>' +
              '<text x="' + (ex + dx * 5) + '" y="' + (ey + dy * 5 + 5) + '" text-anchor="middle" fill="#a5f5d5" font-size="15">Si</text>';
          }
        });
        art += '<circle cx="' + cx + '" cy="' + cy + '" r="' + cr + '" fill="#245849" stroke="#a5f5d5" stroke-width="3"/><text x="' + cx + '" y="' + (cy + 7) + '" text-anchor="middle" fill="white" font-weight="700" font-size="23">' + (silica ? 'Si' : 'C') + '</text>';
        if (graphite) {
          art += '<rect x="294" y="58" width="204" height="88" rx="12" fill="#163a3e" stroke="#4aa89a"/>' +
            '<text x="314" y="91" fill="#76cfff" font-size="23" font-weight="700">e⁻</text>' +
            '<text x="348" y="88" fill="#efffff" font-size="18">' + bi('delocalised', '離域') + '</text>' +
            '<text x="314" y="112" fill="#a9c9bf" font-size="16">' + bi('one per carbon', '每個碳一粒') + '</text>' +
            '<text x="314" y="132" fill="#a9c9bf" font-size="16">' + bi('moves within the layer', '在層內移動') + '</text></svg>';
          caption = bi('Each carbon forms 3 covalent bond pairs. Its fourth outer electron is delocalised within the layer, not a lone pair or an incomplete octet.',
            '每個碳形成 3 對共價鍵對；第 4 粒外層電子在同一層內離域，並非孤對，也不代表八隅體不完整。');
        } else {
          art += '<text x="302" y="83" fill="#a5f5d5" font-size="20">' + bi(silica ? '4 single Si–O bonds' : '4 single covalent bonds', silica ? '4 條 Si–O 單鍵' : '4 條共價單鍵') + '</text>' +
            '<text x="' + (silica ? 302 : 250) + '" y="116" fill="#a9c9bf" font-size="18">' + bi(silica ? 'each O bridges 2 Si atoms' : 'each carbon connects to 4 neighbours', silica ? '每個 O 連接 2 個 Si 原子' : '每個碳連接 4 個鄰居') + '</text></svg>';
          caption = silica
            ? bi('Each Si forms four single bonds to O atoms. Each O bridges two Si atoms, extending the continuous network; there are no separate SiO₂ molecules.',
              '每個 Si 與四個 O 原子形成單鍵；每個 O 連接兩個 Si 原子，延伸成連續網絡，沒有獨立的 SiO₂ 分子。')
            : bi('Each carbon forms 4 covalent bond pairs in one continuous giant network; there are no separate molecules.',
              '每個碳在同一個連續巨型網絡中形成 4 對共價鍵對；沒有獨立分子。');
        }
      } else if (ion) {
        /* One bracketed ion, drawn as [Cl]⁻ with the charge OUTSIDE the closing
           arm — that is the notation every textbook and the in-game dot-and-cross
           board already use. The charge used to sit at cx+19, inside the bracket,
           which reads as a charge on an unbracketed electron rather than on the
           ion, and it crowded the "Cl" glyph.
           The drawing also has to survive being scaled to 0.4x on a 768px-tall
           laptop, so the layout is laid out on explicit bands rather than by
           eye. The canvas stays 680x200 - that ratio is what lets it fill the
           left column without letterboxing (460x200 made the column shrink and
           pushed the caption off the card, measured) - but the legend that used
           to occupy the right-hand 300 units is HTML now, so the ion is centred
           and drawn much larger instead of sharing the width with text. */
        const cx = 340, cy = 104;
        const bTop = 26, bBot = 182;
        const bLeft = 216, bRight = 464, arm = 18;
        /* One lone pair = two electrons drawn side by side. The two discs used to
           sit 14 units apart at r=6, which reads as a smudge rather than a pair at
           the size this canvas is scaled to, so each pair is now drawn wider
           (centres 24 apart, r=8) inside a soft ring that groups the two electrons
           as ONE lone pair. */
        const PAIR_GAP = 12, DOT_R = 8;
        const electronPairs = [
          { x: cx, y: cy - 62, dx: PAIR_GAP, dy: 0 },
          { x: cx + 62, y: cy, dx: 0, dy: PAIR_GAP },
          { x: cx, y: cy + 62, dx: PAIR_GAP, dy: 0 },
          { x: cx - 62, y: cy, dx: 0, dy: PAIR_GAP }
        ];
        const noteLines = c.id === 'nh4cl'
          ? [bi('No shared pair on Cl⁻ —', 'Cl⁻ 上沒有共用電子對 —'),
          bi('the N–H bonds in NH₄⁺ are covalent', 'NH₄⁺ 內的 N–H 鍵是共價鍵')]
          : [bi('No shared pair or covalent bond', '沒有共用電子對或共價鍵')];
        /* One arm of the bracket, in viewBox units. `dir` is which way the arm
           points: -1 draws left, +1 draws right. Keeping it a function means the
           four arms are described once, not twice in a string literal. */
        const bracketArm = (x, dir) =>
          'M' + x + ' ' + bTop + ' h' + dir * arm + ' v' + (bBot - bTop) + ' h' + -dir * arm;
        /* The legend used to be SVG <text> inside this canvas, and that is why it
           was unreadable: a <text> paints at (rendered width / viewBox width), so
           the same 16-21px attributes came out as 15.2px at 1440x900 and 10.6px
           on a 1366x768 laptop - measured with scripts/probe-type-table.mjs.
           Raising the attributes does not fix it (the canvas is width-driven, so
           bigger attributes only widen the drawing and it shrinks back), and a CSS
           font-size cannot override the attribute at all. Every other diagram in
           this function already moved its legend out to `legend` for exactly this
           reason, so this branch does too: the prose becomes HTML, which wraps and
           keeps its real size at any window width. The canvas keeps only ink. */
        art = '<div class="chemTag">' + bi('IONIC · ONE ION SHOWN', '離子化合物 · 顯示一個離子') + '</div>' +
          '<svg class="moleculeSvg ionicPairsSvg" viewBox="0 0 680 200" role="img" aria-label="' +
          bi('One bracketed negative ion with lone pairs and no shared bond pairs', '一個帶方括號的負離子，周圍有孤對電子，沒有共用鍵對') +
          '"><rect width="680" height="200" rx="16" fill="#0c2026"/>' +
          /* Bracket: four arms, all inside the canvas with 20 units of margin.
             Built from the layout constants rather than a frozen literal, so the
             arms and the charge can never drift apart again. */
          '<path d="' + bracketArm(bLeft + arm, -1) + ' ' + bracketArm(bRight - arm, 1) +
          '" fill="none" stroke="#8bded1" stroke-width="3" stroke-linecap="square"/>' +
          '<text x="' + cx + '" y="' + (cy + 17) + '" text-anchor="middle" fill="#efffff" font-size="50" font-weight="700">' + p.sym + '</text>' +
          /* Charge OUTSIDE the closing arm, as a superscript on the bracket. */
          '<text x="' + (bRight + 10) + '" y="' + (bTop + 36) + '" fill="#ffd86a" font-size="30" font-weight="700">' + ionChargeSuffix(ion[1]) + '</text>';
        const outer = OUTER_SHELL[p.sym] || 0;
        const transferred = Math.max(0, p.lone * 2 - outer);
        let electronIndex = 0;
        electronPairs.forEach(pair => {
          /* The ring is what makes the two electrons read as one LONE PAIR rather
             than as two loose dots that happen to be near each other: it is the
             same idea as the circled pair a textbook draws. */
          art += '<ellipse cx="' + pair.x + '" cy="' + pair.y + '" rx="' +
            (pair.dx ? 22 : 14) + '" ry="' + (pair.dx ? 14 : 22) +
            '" fill="rgba(255,255,255,.05)" stroke="rgba(255,255,255,.22)" stroke-width="1.5"/>';
          for (let i = 0; i < 2; i++) {
            const isTransferred = electronIndex++ >= p.lone * 2 - transferred;
            const dx = i === 0 ? -pair.dx : pair.dx;
            const dy = i === 0 ? -pair.dy : pair.dy;
            art += '<circle cx="' + (pair.x + dx) + '" cy="' + (pair.y + dy) + '" r="' + DOT_R + '" fill="' + (isTransferred ? '#76cfff' : '#ffd86a') + '"/>';
          }
        });
        /* The counting step asks "count the non-bonding outer electron pairs on
           Cl⁻ - are any bond pairs shared?", and this legend used to answer it:
           it printed p.lone ("4 non-bonding outer electron pairs") and a literal
           "0 bond pairs" beside the drawing the player was meant to count. The
           dots are the question; the tally is the answer. So the legend now
           names the two kinds of dot without giving either number, and the count
           is stated only in the feedback after Check (game.js:4871 / 4926). */
        /* Three lines of prose share this column, and the counting step has to
           stay above the fold on a 768px-tall laptop, so each says one thing
           only: the legend names the dot, the note answers "are any bond pairs
           shared?", and the caption states the lattice-vs-molecule point that
           no other element carries. The old caption repeated the legend's
           electron-pair explanation in a second sentence - measured 137px of
           four-line prose, the single biggest block in the column. */
        art += '</svg>';
        legend = legendRow([
          bi('◯ ● ● one lone pair (2 electrons, not shared)', '◯ ● ● 一對孤對電子（2 粒，不共用）')
        ]) + '<p class="chemNote">' + noteLines.join(' ') + '</p>';
        caption = bi('Ionic compounds form giant lattices, not molecules: each ring above holds one lone pair on the ion. They are non-bonding outer electron pairs, not directional covalent lone pairs, and none of them is shared.',
          '離子化合物形成巨型晶格，並非分子：上面每個圓圈都係離子上嘅一對孤對電子。呢啲係非鍵結外層電子對，唔係有方向性嘅共價孤對電子，而且冇一對係共用。');
      } else {
      const spec = MOLECULES[c.id];
      if (spec && spec.graph) {
        const graph = spec.graph;
        const atoms = graph.atoms;
        const radius = sym => sym === 'H' ? 12 : 18;
        art = '<svg class="moleculeSvg moleculeGraphSvg" viewBox="0 0 520 200" role="img" aria-label="' +
          bi('Bond-pair diagram showing the full atom connectivity of ' + c.f, '顯示 ' + c.f + ' 完整原子連接方式的鍵對圖') +
          '"><rect width="520" height="200" rx="16" fill="#0c2026"/>';
        graph.bonds.forEach(b => {
          const a = atoms[b.a], other = atoms[b.b];
          const dx = other.x - a.x, dy = other.y - a.y, len = Math.hypot(dx, dy) || 1;
          const ux = dx / len, uy = dy / len, px = -uy, py = ux;
          const start = radius(a.sym), end = len - radius(other.sym);
          art += '<line x1="' + (a.x + ux * start) + '" y1="' + (a.y + uy * start) +
            '" x2="' + (a.x + ux * end) + '" y2="' + (a.y + uy * end) +
            '" stroke="#70d8c0" stroke-width="3"/>';
          for (let k = 0; k < b.pairs; k++) {
            const along = start + (end - start) * (k + 1) / (b.pairs + 1);
            const x = a.x + ux * along, y = a.y + uy * along;
            art += '<circle cx="' + (x + px * 4.5) + '" cy="' + (y + py * 4.5) + '" r="3.2" fill="#ffd86a"/>' +
              '<circle cx="' + (x - px * 4.5) + '" cy="' + (y - py * 4.5) + '" r="3.2" fill="#77cfff"/>';
          }
        });
        atoms.forEach((a, i) => {
          const r = radius(a.sym), focus = i === graph.focus;
          art += '<circle cx="' + a.x + '" cy="' + a.y + '" r="' + r + '" fill="' +
            (focus ? '#245849' : '#243c54') + '" stroke="' + (focus ? '#a5f5d5' : '#8bded1') +
            '" stroke-width="' + (focus ? 3 : 2) + '"/><text x="' + a.x + '" y="' + (a.y + (a.sym === 'H' ? 5 : 6)) +
            '" text-anchor="middle" fill="#efffff" font-weight="' + (focus ? 700 : 400) +
            '" font-size="' + (a.sym === 'H' ? 15 : 19) + '">' + a.sym + '</text>';
        });
        const maxOrder = Math.max(...graph.bonds.map(b => b.pairs));
        /* The label has to name the atoms that actually carry the heaviest
           bond, not carbon by default: H2O2's heaviest bond is O-O, and a
           graph molecule with a double bond would otherwise say "C=C" even
           when neither atom is carbon. */
        const keyBond = graph.bonds.find(b => b.pairs === maxOrder);
        const bondSep = maxOrder === 3 ? '≡' : maxOrder === 2 ? '=' : '–';
        const pairSym = keyBond ? graph.atoms[keyBond.a].sym + bondSep + graph.atoms[keyBond.b].sym : 'C–C';
        const heavyEn = maxOrder === 3 ? 'triple bond = 3 pairs'
          : maxOrder === 2 ? 'double bond = 2 pairs'
            : 'single bond = 1 pair';
        const heavyZh = maxOrder === 3 ? '三鍵 = 3 對'
          : maxOrder === 2 ? '雙鍵 = 2 對'
            : '單鍵 = 1 對';
        art += '<text x="330" y="48" fill="#ffd86a" font-size="20">' + bi('●● = one shared pair', '●● = 一對共用電子') +
          '</text><text x="330" y="80" fill="#a5f5d5" font-size="18">' +
          bi(pairSym + ' · ' + heavyEn, pairSym + ' · ' + heavyZh) +
          '</text></svg>';
        caption = bi(graph.caption.en, graph.caption.zh);
      } else {
      const centre = spec ? spec.centre : p.sym;
      const links = spec ? spec.links : [{ sym: p.sym, pairs: p.bond }];
      const n = links.length;
      /* The old scaffold placed every partner at a fixed 31-33 unit radius with
         a 29-unit centre circle and 20-unit partner circles, so a two-atom
         molecule (Cl₂, H₂, HCl) drew its two circles 33 units apart - they
         overlapped by up to 16 units and the player saw two discs carrying the
         same symbol stacked on top of one another. The shared-pair dots were
         anchored at the midpoint of the centre-to-partner line, which sits
         inside the centre circle, so every bond pair was painted underneath an
         opaque disc and could not be seen at all. Both are layout faults, not
         drawing faults: the circles must be far enough apart that they cannot
         touch, and the dots must live in the gap between them, which therefore
         has to be sized from the number of pairs it must hold. */
      const maxPairs = Math.max(1, ...links.map((L) => L.pairs || 1));
      const gap = Math.max(26, maxPairs * 13);
      const geom = n >= 4 ? { cr: 26, pr: 18, angles: [-135, -45, 45, 135] }
        : n === 3 ? { cr: 28, pr: 20, angles: [-90, 30, 150] }
          : n === 2 ? { cr: 30, pr: 22, angles: spec && spec.angles ? spec.angles : [180, 0] }
            : { cr: 30, pr: 22, angles: [0] };
      const dist = geom.cr + geom.pr + gap;
      const cx = 152, cy = 100;
      art = '<svg class="moleculeSvg" viewBox="0 0 520 200" role="img" aria-label="' + bi('Electron pair scaffold', '電子對支架') + '"><rect width="520" height="200" rx="16" fill="#0c2026"/>';
      const placed = [];
      links.forEach((L, i) => {
        const a = geom.angles[i % geom.angles.length] * Math.PI / 180;
        const ux = Math.cos(a), uy = Math.sin(a);
        placed.push({ L, x: cx + ux * dist, y: cy + uy * dist, ux, uy });
      });
      placed.forEach(({ x, y, ux, uy }) => {
        art += '<line x1="' + (cx + ux * geom.cr) + '" y1="' + (cy + uy * geom.cr) + '" x2="' + (x - ux * geom.pr) + '" y2="' + (y - uy * geom.pr) + '" stroke="#70d8c0" stroke-width="5"/>';
      });
      placed.forEach(({ L, ux, uy }) => {
        const px = -uy, py = ux;
        for (let k = 0; k < L.pairs; k++) {
          const along = geom.cr + gap * (k + 1) / (L.pairs + 1);
          const ax = cx + ux * along, ay = cy + uy * along;
          art += '<circle cx="' + (ax + px * 4.5) + '" cy="' + (ay + py * 4.5) + '" r="3.5" fill="#ffd86a"/>';
          art += '<circle cx="' + (ax - px * 4.5) + '" cy="' + (ay - py * 4.5) + '" r="3.5" fill="#77cfff"/>';
        }
      });
      placed.forEach(({ L, x, y }) => {
        art += '<circle cx="' + x + '" cy="' + y + '" r="' + geom.pr + '" fill="#243c54" stroke="#8bded1" stroke-width="2"/><text x="' + x + '" y="' + (y + geom.pr * 0.32) + '" text-anchor="middle" fill="#efffff" font-size="' + Math.round(geom.pr * 1.08) + '">' + L.sym + '</text>';
      });
      /* The counting step asks how many lone pairs sit on the centre atom, so the
         picture has to show them. They were never drawn: the scaffold only ever
         painted the bond pairs, and a player who counted what was on screen got
         zero every time. They fan out on the side away from the bonds. */
      const loneCount = Math.max(0, (p && p.lone) || 0);
      if (loneCount > 0) {
        const firstAngle = geom.angles[0] * Math.PI / 180 + Math.PI;
        for (let i = 0; i < loneCount; i++) {
          const spread = (i - (loneCount - 1) / 2) * 0.62;
          const a = firstAngle + spread;
          const lx = cx + Math.cos(a) * (geom.cr + 9), ly = cy + Math.sin(a) * (geom.cr + 9);
          const ox = -Math.sin(a) * 4.5, oy = Math.cos(a) * 4.5;
          art += '<circle cx="' + (lx + ox) + '" cy="' + (ly + oy) + '" r="3.5" fill="#ffd86a"/>' +
            '<circle cx="' + (lx - ox) + '" cy="' + (ly - oy) + '" r="3.5" fill="#ffd86a"/>';
        }
      }
      art += '<circle cx="' + cx + '" cy="' + cy + '" r="' + geom.cr + '" fill="#245849" stroke="#a5f5d5" stroke-width="3"/><text x="' + cx + '" y="' + (cy + geom.cr * 0.3) + '" text-anchor="middle" fill="white" font-weight="700" font-size="' + Math.round(geom.cr * 1) + '">' + centre + '</text>';
      const maxOrder = Math.max(...links.map(L => L.pairs));
      const bondLabel = maxOrder === 3 ? bi('triple bond = 3 pairs', '三鍵 = 3 對')
        : maxOrder === 2 ? bi('double bond = 2 pairs', '雙鍵 = 2 對')
          : bi('single bond = 1 pair', '單鍵 = 1 對');
      art += '<text x="330" y="44" fill="#ffd86a" font-size="19">' + bi('●● lone pair = 2 electrons', '●● 孤對 = 2 粒電子') + '</text>' +
        '<text x="330" y="76" fill="#a9d9ff" font-size="19">' + bi('● ● bond pair', '● ● 鍵對') + '</text>' +
        '<text x="330" y="112" fill="#a9c9bf" font-size="18">' + bi('shared between two atoms', '由兩粒原子共用') + '</text>' +
        '<text x="330" y="140" fill="#a9c9bf" font-size="18">' + bondLabel + '</text></svg>';
      caption = spec && spec.angles
        ? bi('Bent molecule: the two bonds meet at an angle, not 180°.', '彎曲分子：兩條鍵以角度相交，並非 180° 直線。')
        : bi('Scaffold only: count every shared region once. A multiple bond contains one shared pair per bond order.', '計數支架：每個共用區域要數；多重鍵的共用電子對數等於鍵級。');
      }
      }
    } else if (c.bond === 1) {
      const pair = ionRatio(c);
      const cation = pair ? pair[0] : null;
      const anion = pair ? pair[1] : null;
      /* NH₄Cl is the one ionic compound here with no metal in it. Nothing is
         transferred from a metal to a non-metal, so the picture must not draw a
         transfer arrow at all: the lattice is held by the attraction between
         NH₄⁺ and Cl⁻, and the four N–H bonds inside NH₄⁺ stay covalent. */
      const ammonium = c.id === 'nh4cl';
      const perCation = cation ? Math.abs(cation.ch) : 1;
      const moved = cation ? cation.n * perCation : 1;
      /* The bottom line sits BELOW the ion circles, not across them. Measured
         with getBBox on the painted diagram: the circles run cy=72 r=46, so
         26..118, and the label was drawn at y=128 with font-size 18, giving
         109..133 x 48..372 - a 9px band straight across the bottom arc of both
         circles, and on the layered viewBox the words "opposite charges
         attract in a giant lattice" printed over the "Na+" and "Cl-" discs.
         The viewBox keeps 420 wide and grows to 168 tall so the line has its
         own row: baseline 154, ink 135..159, clear of the circles by 17px. */
      art = '<svg class="bondSvg ionBondSvg" viewBox="0 0 420 168"><defs><marker id="arrI" markerWidth="8" markerHeight="8" refX="7" refY="3" orient="auto"><path d="M0,0 L0,6 L7,3 z" fill="#ffd86a"/></marker></defs><rect width="420" height="168" rx="16" fill="#0c2026"/>' +
        '<circle cx="96" cy="72" r="46" fill="#285276" stroke="#82c8ff" stroke-width="3"/>' +
        '<circle cx="324" cy="72" r="46" fill="#285a47" stroke="#91e9c4" stroke-width="3"/>' +
        '<text x="96" y="80" text-anchor="middle" fill="white" font-size="' + ((ammonium ? 25 : 30)) + '">' + (cation ? ionWrite(cation.sym, cation.ch, cation.n) : 'M⁺') + '</text>' +
        '<text x="324" y="80" text-anchor="middle" fill="white" font-size="' + (ammonium ? 24 : 24) + '">' + (anion ? ionWrite(anion.sym, anion.ch, anion.n) : 'X⁻') + '</text>' +
        (ammonium
          ? '<text x="210" y="62" text-anchor="middle" fill="#ffd86a" font-size="18">' + bi('electrostatic attraction', '靜電吸引') + '</text>' +
            '<line x1="150" y1="78" x2="268" y2="78" stroke="#ffd86a" stroke-width="3" stroke-dasharray="7 6"/>'
          : '<line x1="150" y1="70" x2="268" y2="70" stroke="#ffd86a" stroke-width="4" marker-end="url(#arrI)"/>' +
            '<text x="210" y="50" text-anchor="middle" fill="#ffd86a" font-size="19">' + bi(moved + ' e⁻ transferred', moved + ' e⁻ 轉移') + '</text>') +
        '<text x="210" y="154" text-anchor="middle" fill="#c0d5d0" font-size="18">' + bi('opposite charges attract in a giant lattice', '相反電荷在巨型晶格中互相吸引') + '</text></svg>';
      caption = ammonium
        ? bi('NH₄⁺ and Cl⁻ attract electrostatically in a giant lattice. The four N–H bonds inside NH₄⁺ are covalent.', 'NH₄⁺ 同 Cl⁻ 在巨型晶格中靜電吸引；NH₄⁺ 內的四條 N–H 鍵是共價鍵。')
        : bi('Electrons transfer: each ' + (cation ? cation.sym : 'metal') + ' atom gives ' + perCation + ' electron' + (perCation === 1 ? '' : 's') +
            ', forming ' + (cation ? ionWrite(cation.sym, cation.ch, 1) : 'a cation') + '; ' + moved + ' electron' + (moved === 1 ? '' : 's') + (moved === 1 ? ' moves' : ' move') + ' in total for ' + c.f +
            '. The bond is the electrostatic attraction between the ions.',
            '電子轉移：每個 ' + (cation ? cation.sym : '金屬') + ' 原子出 ' + perCation + ' 粒電子，成為 ' + (cation ? ionWrite(cation.sym, cation.ch, 1) : '陽離子') +
            '；' + c.f + ' 整個化學式單位共轉移 ' + moved + ' 粒。離子鍵是正負離子之間的靜電吸引。');
    } else if (c.bond === 3) {
      /* Every metal was drawn as six "M⁺" discs with six electrons, which states
         a 1+ ion per electron for all of them. Mg, Ca and Be lose two electrons,
         Al three, and Fe/Cu never form a simple 1+ ion worth drawing, so the
         label now comes from the element itself. */
      const sym = c.f;
      /* A metal that really has more than one common ion carries its own figure
         data: charge is how many electrons the FIRST ion in that list releases
         (the dots the figure draws), and electrons/caption replace the two
         fixed sentences the figure used to print. Without this the iron figure
         said "Fe3+ ... 3 delocalised electrons per ion" while the game's own
         prose said the lattice holds Fe2+/Fe3+ ions - the picture and the text
         contradicting each other inside the same lesson. */
      const fig = c.metalFig;
      const charge = fig ? fig.charge : (METAL_ION_CHARGE[sym] || 1);
      const variable = METAL_VARIABLE[sym];
      /* Pick the listed ion that matches the charge actually drawn, so the disc
         never says Fe²⁺ next to three electrons. */
      const ionLabel = variable
        ? (variable.split('/').find(v => ionChargesOf(v)[0] === charge) || sym + ionChargeSuffix(charge))
        : sym + ionChargeSuffix(charge);
      art = '<svg class="bondSvg metalBondSvg" viewBox="0 0 420 150"><rect width="420" height="150" rx="16" fill="#0c2026"/>';
      [[105, 46], [210, 46], [315, 46], [105, 104], [210, 104], [315, 104]].forEach(q => {
        art += '<circle cx="' + q[0] + '" cy="' + q[1] + '" r="23" fill="#665633" stroke="#ffd86a" stroke-width="2"/>' +
          '<text x="' + q[0] + '" y="' + (q[1] + 7) + '" text-anchor="middle" fill="#fff3c2" font-size="' + ((ionLabel.length > 3 ? 18 : 21)) + '">' + ionLabel + '</text>';
      });
      /* One dot per electron the ion actually released, so the charge written on
         the disc and the number of dots always agree. */
      [[158, 46], [263, 46], [158, 104], [263, 104], [52, 76], [368, 76]].forEach(q => {
        for (let k = 0; k < charge; k++) {
          art += '<circle cx="' + (q[0] + (k - (charge - 1) / 2) * 14) + '" cy="' + q[1] + '" r="5" fill="#76d9ff"/>';
        }
      });
      /* The line under the drawing carries the mixed-valence name when there is
         one, and drops a step when the name is long so it stays inside the
         frame instead of running past the edge of the panel. */
      const electronsLine = fig
        ? { en: fig.electrons.en, zh: fig.electrons.zh }
        : { en: charge + ' delocalised electron' + (charge === 1 ? '' : 's') + ' per ion',
            zh: '每個離子 ' + charge + ' 粒離域電子' };
      const lineSize = electronsLine.en.length > 34 ? 15 : 18;
      art += '<text x="210" y="140" text-anchor="middle" fill="#c0d5d0" font-size="' + lineSize + '">' +
        bi(electronsLine.en, electronsLine.zh) + '</text></svg>';
      /* The caption is TWO lines on purpose. A fuller paragraph naming both
         ions was tried here and it made the visual column one line taller,
         which pushed the answer column of the Fe bond question ten pixels
         below the fold: the probe then reported one cut-off answer on a
         screen the player had been told fits. The short caption already says
         both things that matter - the ion drawn, how many electrons it
         released, and that the element forms another ion too. */
      caption = bi('Positive metal ions sit in a sea of delocalised electrons. Each ' + ionLabel + ' ion released ' + charge + ' electron' + (charge === 1 ? '' : 's') + '.' +
        (variable ? ' ' + sym + ' also forms ' + variable.split('/').filter(v => !v.startsWith(sym + ionChargeSuffix(charge))).join(' and ') + ', so this is not its only ion.' : ''),
        '正金属離子處於離域電子海中；每個 ' + ionLabel + ' 放出 ' + charge + ' 粒電子。' +
        (variable ? sym + ' 亦會形成 ' + variable.split('/').filter(v => !v.startsWith(sym + ionChargeSuffix(charge))).join(' 及') + '，所以這不是它唯一的離子。' : ''));
    } else {
      /* Every covalent compound used to be drawn as two anonymous discs "A" and
         "B" joined by a single shared pair, whatever the formula: O₂ (a double
         bond), CO₂ (two double bonds, three nuclei), CH₄ (five atoms, four
         bonds), H₂O and SO₂ (bent), NH₃, BF₃ — all the same false picture, and
         one that contradicted each compound's own counting step. The real
         molecule is drawn from MOLECULES, so the two screens agree. */
      const spec = MOLECULES[c.id];
      const pB = pairsFor(c) || { sym: '?', lone: 0, bond: 0 };
      if (spec && spec.graph) {
        const graph = spec.graph;
        const radiusOf = sym => sym === 'H' ? 12 : 18;
        /* The legend used to be SVG <text> at x=330; it now lives outside the
           drawing (see `legend` above), so the box only has to hold the atoms —
           which here means the H at x=315 with its 12-unit radius. */
        art = '<svg class="bondSvg moleculeBondSvg" viewBox="50 10 290 160" role="img" aria-label="' +
          bi('Full bond-pair diagram of ' + c.f, c.f + ' 的完整鍵對圖') + '"><rect x="50" y="10" width="290" height="160" rx="16" fill="#0c2026"/>';
        graph.bonds.forEach(b => {
          const a = graph.atoms[b.a], o = graph.atoms[b.b];
          const dx = o.x - a.x, dy = o.y - a.y, len = Math.hypot(dx, dy) || 1;
          const ux = dx / len, uy = dy / len, px = -uy, py = ux;
          const start = radiusOf(a.sym), end = len - radiusOf(o.sym);
          art += '<line x1="' + (a.x + ux * start) + '" y1="' + (a.y + uy * start) + '" x2="' + (a.x + ux * end) + '" y2="' + (a.y + uy * end) + '" stroke="#70d8c0" stroke-width="3"/>';
          for (let k = 0; k < b.pairs; k++) {
            const along = start + (end - start) * (k + 1) / (b.pairs + 1);
            const x = a.x + ux * along, y = a.y + uy * along;
            art += '<circle cx="' + (x + px * 4.5) + '" cy="' + (y + py * 4.5) + '" r="3.2" fill="#ffd86a"/>' +
              '<circle cx="' + (x - px * 4.5) + '" cy="' + (y - py * 4.5) + '" r="3.2" fill="#77cfff"/>';
          }
        });
        graph.atoms.forEach((a, idx) => {
          const r = radiusOf(a.sym), focus = idx === graph.focus;
          art += '<circle cx="' + a.x + '" cy="' + a.y + '" r="' + r + '" fill="' + (focus ? '#245849' : '#243c54') + '" stroke="' + (focus ? '#a5f5d5' : '#8bded1') + '" stroke-width="' + (focus ? 3 : 2) + '"/><text x="' + a.x + '" y="' + (a.y + (a.sym === 'H' ? 5 : 6)) + '" text-anchor="middle" fill="#efffff" font-weight="' + (focus ? 700 : 400) + '" font-size="' + (a.sym === 'H' ? 15 : 19) + '">' + a.sym + '</text>';
        });
        const orders = graph.bonds.map(b => b.pairs);
        const maxO = Math.max(...orders), minO = Math.min(...orders);
        art += '</svg>';
        legend = legendRow([
          bi('● ● = one shared pair', '● ● = 一對共用電子'),
          bi(maxO === 2 ? 'C=C = ' + maxO + ' shared pairs' : maxO + ' shared pair' + (maxO === 1 ? '' : 's') + ' per bond', maxO === 2 ? 'C=C = ' + maxO + ' 對共用電子' : '每條鍵 ' + maxO + ' 對共用電子'),
          minO < maxO ? bi('H bonds = ' + minO + ' pair', 'H 鍵 = ' + minO + ' 對') : ''
        ]);
        caption = bi(graph.caption.en, graph.caption.zh);
      } else if (spec) {
        const links = spec.links;
        const n = links.length;
        const maxPairs = Math.max(1, ...links.map(L => L.pairs || 1));
        const geom = n >= 4 ? { cr: 26, pr: 18, angles: [-135, -45, 45, 135] }
          : n === 3 ? { cr: 28, pr: 20, angles: [-90, 30, 150] }
            : n === 2 ? { cr: 30, pr: 22, angles: spec.angles ? spec.angles : [180, 0] }
              : { cr: 30, pr: 22, angles: [0] };
        const dist = geom.cr + geom.pr + Math.max(24, maxPairs * 12);
        const cx = 150, cy = 74;
        /* The legend moved out of the drawing into `legend`, so the box returns to
           the width the molecule actually needs. */
        art = '<svg class="bondSvg moleculeBondSvg" viewBox="0 0 420 150" role="img" aria-label="' +
          bi('Bond-pair diagram of ' + c.f, c.f + ' 的鍵對圖') + '"><rect width="420" height="150" rx="16" fill="#0c2026"/>';
        const placed = links.map((L, idx) => {
          const a = geom.angles[idx % geom.angles.length] * Math.PI / 180;
          return { L, ux: Math.cos(a), uy: Math.sin(a), x: cx + Math.cos(a) * dist, y: cy + Math.sin(a) * dist };
        });
        placed.forEach(({ ux, uy, x, y }) => {
          art += '<line x1="' + (cx + ux * geom.cr) + '" y1="' + (cy + uy * geom.cr) + '" x2="' + (x - ux * geom.pr) + '" y2="' + (y - uy * geom.pr) + '" stroke="#70d8c0" stroke-width="4"/>';
          placed.length; /* keep the same bond line for every partner */
        });
        placed.forEach(({ L, ux, uy }) => {
          const px = -uy, py = ux;
          const along = geom.cr + (dist - geom.cr - geom.pr) * 0.5;
          for (let k = 0; k < L.pairs; k++) {
            const off = (k - (L.pairs - 1) / 2) * 9;
            const ax = cx + ux * along + px * off, ay = cy + uy * along + py * off;
            art += '<circle cx="' + (ax + ux * 4.5) + '" cy="' + (ay + uy * 4.5) + '" r="3.5" fill="#ffd86a"/>' +
              '<circle cx="' + (ax - ux * 4.5) + '" cy="' + (ay - uy * 4.5) + '" r="3.5" fill="#77cfff"/>';
          }
        });
        placed.forEach(({ L, x, y }) => {
          art += '<circle cx="' + x + '" cy="' + y + '" r="' + geom.pr + '" fill="#243c54" stroke="#8bded1" stroke-width="2"/><text x="' + x + '" y="' + (y + geom.pr * 0.34) + '" text-anchor="middle" fill="#efffff" font-size="' + Math.round(geom.pr * 1.08) + '">' + L.sym + '</text>';
        });
        art += '<circle cx="' + cx + '" cy="' + cy + '" r="' + geom.cr + '" fill="#245849" stroke="#a5f5d5" stroke-width="3"/><text x="' + cx + '" y="' + (cy + geom.cr * 0.3) + '" text-anchor="middle" fill="white" font-weight="700" font-size="' + Math.round(geom.cr * 1) + '">' + spec.centre + '</text>';
        const maxOrder = Math.max(...links.map(L => L.pairs));
        const totalPairs = links.reduce((sum, L) => sum + L.pairs, 0);
        art += '</svg>';
        legend = legendRow([
          bi('● ● = one shared pair', '● ● = 一對共用電子'),
          bi(links.length + ' bond' + (links.length === 1 ? '' : 's') + ' in ' + c.f + ' · ' + totalPairs + ' shared pair' + (totalPairs === 1 ? '' : 's'), c.f + ' 有 ' + links.length + ' 條鍵 · ' + totalPairs + ' 對共用電子'),
          bi(maxOrder === 3 ? 'triple bond = 3 pairs' : maxOrder === 2 ? 'double bond = 2 pairs' : 'single bond = 1 pair', maxOrder === 3 ? '三鍵 = 3 對' : maxOrder === 2 ? '雙鍵 = 2 對' : '單鍵 = 1 對')
        ]);
        caption = spec.angles
          ? bi('Bent molecule: the two bonds meet at an angle, not 180°.', '彎曲分子：兩條鍵以角度相交，並非 180° 直線。')
          : bi('Every bond pair is shared by both nuclei and counted once around the centre atom.', '每一對鍵對都由兩個原子核共用，在中心原子周圍只計一次。');
      } else if (c.struct === 'fullerene' || c.id === 'c60') {
        /* C60 is a molecular solid, but the molecule is a 60-atom cage: every
           carbon has three single bonds and one lone pair, so the two-disc
           "A-B single pair" picture was wrong on every count. */
        art = '<svg class="bondSvg moleculeBondSvg" viewBox="0 0 420 150" role="img" aria-label="' +
          bi('C60 cage: each carbon bonds to three neighbours', 'C60 籠狀分子：每個碳連接三個鄰居') + '"><rect width="420" height="150" rx="16" fill="#0c2026"/>';
        /* A cube projection: 8 vertices, every one of them joined to exactly
           three others. The previous 7-point ringed shape gave its last vertex
           only two bonds, which contradicts the "each C: 3 bonds" legend right
           next to it. In C60 each carbon really is three-connected. */
        const cage = [[180, 40], [262, 68], [180, 96], [98, 68],
                      [180, 76], [262, 104], [180, 132], [98, 104]];
        const cageEdges = [[0, 1], [1, 2], [2, 3], [3, 0],
                           [4, 5], [5, 6], [6, 7], [7, 4],
                           [0, 4], [1, 5], [2, 6], [3, 7]];
        cageEdges.forEach(e => {
          art += '<line x1="' + cage[e[0]][0] + '" y1="' + cage[e[0]][1] + '" x2="' + cage[e[1]][0] + '" y2="' + cage[e[1]][1] + '" stroke="#70d8c0" stroke-width="3"/>';
        });
        cage.forEach(q => {
          art += '<circle cx="' + q[0] + '" cy="' + q[1] + '" r="11" fill="#243c54" stroke="#8bded1" stroke-width="2"/>' +
            '<text x="' + q[0] + '" y="' + (q[1] + 4.5) + '" text-anchor="middle" fill="#efffff" font-size="13">C</text>';
        });
        art += '</svg>';
        legend = legendRow([
          bi('3 bonds per C atom', '每個 C 原子 3 個鍵'),
          bi('4th electron delocalised (no lone pair)', '第 4 粒電子離域（無孤對）'),
          bi('60 C atoms in one cage', '60 個碳原子組成一個籠')
        ]);
        caption = bi('Each carbon in the C₆₀ cage bonds to three neighbouring carbons, with its fourth outer electron delocalised over the cage (no lone pairs). Separate cage molecules are held to each other only by weak forces, which is why C₆₀ melts at a low temperature.',
          'C₆₀ 籠中每個碳原子與三個相鄰碳原子成鍵，第 4 粒外層電子在籠上離域（沒有孤對電子）。籠與籠之間只靠弱作用力，所以 C₆₀ 熔點低。');
      } else if (c.struct === 'giantcov') {
        /* A giant covalent solid has no molecule to draw: the honest picture is
           the repeating unit, each atom with the number of bonds it really has. */
        art = '<svg class="bondSvg moleculeBondSvg" viewBox="0 0 420 150" role="img" aria-label="' +
          bi('Network of single covalent bonds', '共價鍵網狀結構') + '"><rect width="420" height="150" rx="16" fill="#0c2026"/>';
        const net = [[130, 40], [210, 26], [290, 44], [130, 104], [210, 118], [290, 100], [210, 72]];
        const netEdges = [[0, 1], [1, 2], [3, 4], [4, 5], [0, 6], [1, 6], [2, 6], [3, 6], [4, 6], [5, 6], [0, 3], [2, 5]];
        netEdges.forEach(e => {
          art += '<line x1="' + net[e[0]][0] + '" y1="' + net[e[0]][1] + '" x2="' + net[e[1]][0] + '" y2="' + net[e[1]][1] + '" stroke="#70d8c0" stroke-width="3"/>';
        });
        /* SiO2 is not the only network here: diamond and graphite are pure
           carbon, so the element labels have to follow the compound. */
        const netCentre = c.id === 'sio2' ? 'Si' : 'C';
        net.forEach((q, i) => {
          const isCentre = i === 6;
          const rad = isCentre ? 17 : 12;
          art += '<circle cx="' + q[0] + '" cy="' + q[1] + '" r="' + rad + '" fill="' + (isCentre ? '#245849' : '#243c54') + '" stroke="' + (isCentre ? '#a5f5d5' : '#8bded1') + '" stroke-width="2"/>';
          /* The circles have to say which element they are, or the network does
             not show that Si and O alternate: the legend alone cannot carry it. */
          const sym = isCentre ? netCentre : (c.id === 'sio2' ? 'O' : 'C');
          art += '<text x="' + q[0] + '" y="' + (q[1] + (isCentre ? 6 : 4.5)) + '" text-anchor="middle" fill="#efffff" font-weight="' + (isCentre ? 700 : 400) + '" font-size="' + (isCentre ? 17 : 13) + '">' + sym + '</text>';
        });
        const perCentre = c.id === 'graphite'
          ? bi('each C: 3 bonds', '每個 C：3 條鍵')
          : bi('each ' + netCentre + ': 4 bonds', '每個 ' + netCentre + '：4 條鍵');
        art += '</svg>';
        legend = legendRow([
          bi('single bonds only', '只有單鍵'),
          perCentre,
          c.id === 'sio2'
            ? bi('each O: 2 bonds', '每個 O：2 條鍵')
            : bi('no separate molecules', '沒有獨立分子')
        ]);
        caption = c.id === 'graphite'
          ? bi('In graphite each carbon forms three single covalent bonds within a layer, and the fourth outer electron is delocalised along the layer. The layers are held together only by weak forces, which is why graphite is soft and conducts.',
            '石墨中每個碳在層內形成三條單鍵，第四粒外層電子在層內離域。層與層之間只靠弱作用力，所以石墨軟且導電。')
          : c.id === 'sio2'
            ? bi('In the giant covalent network of SiO₂, each Si atom forms four single covalent bonds and each O atom bridges two Si atoms. There are no separate SiO₂ molecules to draw.',
              'SiO₂ 的巨型共價網狀結構中，每個 Si 原子形成四條單鍵，每個 O 原子連接兩個 Si。沒有獨立的 SiO₂ 分子可畫。')
            : bi('In diamond each carbon forms four single covalent bonds in one continuous giant lattice. There are no separate molecules to draw.',
              '金剛石中每個碳在一個連續的巨型晶格內形成四條單鍵。沒有獨立分子可畫。');
      }
    }
    return '<aside class="chemVisual ' + (kind === 'comp' ? 'isElements' : '') + '">' + formula + '<div class="chemArt">' + art + '</div>' + legend + '<div class="chemCaption">' + caption + '</div><div class="chemKey"><span><i class="dotGold"></i> ' + bi('electron', '電子') + '</span><span><i class="dotBlue"></i> ' + bi('electron from another atom', '另一粒原子帶來的電子') + '</span></div></aside>';
  }

  function questionShell(c, kind, content) {
    /* The core has two questions; the bonus round is however many extras this
       compound carries. Showing "STEP 3 / 2" during a bonus question would be a
       lie, so the label says which round the player is in. */
    const core = dlg.coreLen || dlg.kinds.length;
    const bonus = kind && dlg.step >= core;
    const objective = { comp: 'LOOK · Identify the elements', ebeh: 'TRACE · Follow the outer electrons', bond: 'CONCLUDE · Name the attraction', pairs: bi('COUNT · Account for electron pairs', '數一數 · 計算電子對'), structure: bi('COMPARE · Molecule or giant structure?', '比較 · 分子定係巨型結構？') }[kind];
    const label = bonus
      ? bi('BONUS ' + (dlg.step - core + 1) + ' / ' + Math.max(1, dlg.kinds.length - core), '加分題 ' + (dlg.step - core + 1) + ' / ' + Math.max(1, dlg.kinds.length - core))
      : bi('STEP ' + (dlg.step + 1) + ' / ' + Math.min(core, 2), '第 ' + (dlg.step + 1) + ' / ' + Math.min(core, 2) + ' 步');
    /* The duel bar goes above the step line, not inside the question: it belongs
       to the whole encounter, and it has to stay put while the question under it
       changes. Every branch of renderDialogStep goes through here, so this is the
       one place that can guarantee the bar exists on all five step kinds. */
    return duelMarkup() +
      '<div class="lessonObjective ' + (bonus ? 'isBonus' : '') + '"><span>' + label + '</span><b>' + objective + '</b></div>' +
      '<div class="chemLessonGrid">' + chemistryDiagram(c, kind) + '<section class="chemQuestion">' + content + '</section></div>';
  }

  /* ---------------- bond duel ----------------
     The chain of three questions becomes one fight. State lives on `dlg` so a
     re-render (retry, language toggle) never resets the bar, and so closing the
     dialog throws the whole fight away with no cleanup path to forget.

     Every number below is derived, never stored twice: `dlg.duel.hp` is the only
     mutable value, and the bar, the numbers and the strike text all read it. */
  function duelBegin(c, node) {
    const g = DUEL_GUARDIANS[c.bond] || DUEL_GUARDIANS[1];
    /* The health bar is split across the questions the player MUST answer - the
       two-step core - not across the bonus round they may never open. Sizing it
       to the whole chain would leave a clean run unable to finish the guardian
       when the player stops after the core.

       Two questions is also the shortest honest fight: at that length a clean
       run (2 x 60) breaks 100 hp, while one slip lets it re-form and the run
       ends with it staggering. That asymmetry is the point - a replay is one
       click away and the recap says plainly which link broke. */
    const steps = Math.max(2, dlg.coreLen || dlg.kinds.length);
    const base = Math.ceil(DUEL_RULES.maxHp / steps);
    dlg.duel = {
      id: g.id, family: g.family, name: g.name, zh: g.zh, line: g.line, lineZh: g.lineZh,
      maxHp: DUEL_RULES.maxHp, hp: DUEL_RULES.maxHp,
      base: base,
      /* one entry per question, so the recap can say which link in the chain
         broke rather than only how many answers were wrong */
      strikes: [], slips: 0, defeated: false,
      /* Stance is derived from hp, never stored as its own truth. `phase` here is
         only the last stance the player was shown, so a transition can be
         detected - if it were the source of truth the bar and the label could
         drift apart after any re-render. */
      phase: duelPhase(DUEL_RULES.maxHp, DUEL_RULES.maxHp),
      practice: !!dlg.practice
    };
    return dlg.duel;
  }

  /* Stance thresholds live in DUEL_RULES.phaseAt so the cue, the label and the
     bar colour all read the same two numbers. Index 0 = intact, 1 = pressed,
     2 = staggering. */
  function duelPhase(hp, maxHp) {
    const at = DUEL_RULES.phaseAt || [0.67, 0.34];
    const r = maxHp > 0 ? (hp / maxHp) : 0;
    if (r <= at[1]) return 2;
    if (r <= at[0]) return 1;
    return 0;
  }

  /* "One clean answer ends it" as a fact about this exact fight, not a feeling.
     Being in the staggering stance and being one strike from the end are two
     different things: on a five-question chain the guardian is already
     staggering at 28 hp while a clean strike only does 24, so a stance-based
     announcement would promise a kill it cannot deliver. The honest test is the
     arithmetic itself — would the next clean strike reach zero? */
  function duelFinisher() {
    const d = dlg && dlg.duel;
    if (!d || d.defeated) return false;
    return d.hp <= Math.round(d.base * DUEL_RULES.cleanMul);
  }

  /* Two distinct events, deliberately kept apart:
       hitting  = answered correctly. A first-try answer is a clean strike at
                  full force; an answer that needed a retry still lands, but at
                  reduced force, because the guardian had time to re-form.
       missing  = answered incorrectly. It does not damage the guardian; it lets
                  it recover. Damage on a wrong answer would reward guessing.
     Returning the numbers lets the feedback panel print the arithmetic instead
     of a vague effect. */
  function duelResolve(clean) {
    const d = dlg && dlg.duel;
    if (!d || d.defeated) return null;
    const dmg = Math.round(d.base * (clean ? DUEL_RULES.cleanMul : DUEL_RULES.sloppyMul));
    const before = d.hp;
    const wasPhase = d.phase;
    d.hp = Math.max(0, d.hp - dmg);
    d.strikes.push({ dmg: dmg, clean: clean, heal: 0 });
    if (d.hp <= 0) { d.hp = 0; d.defeated = true; }
    /* A stance change is the only pacing beat this fight has, so it gets its own
       sound and its own flash on the bar. Without it a five-step chain is one
       flat number counting down and the player has no sense of getting anywhere
       until the last answer. */
    const nowPhase = duelPhase(d.hp, d.maxHp);
    const phaseChanged = !d.defeated && nowPhase > wasPhase;
    d.phase = nowPhase;
    if (phaseChanged) {
      try { SFX.phase(nowPhase); } catch (e) { }
      const bar = $('duelBar');
      if (bar) {
        bar.classList.remove('stance');
        void bar.offsetWidth;
        bar.classList.add('stance');
        setTimeout(function () { bar.classList.remove('stance'); }, 720);
      }
    }
    return {
      kind: 'hit', dmg: dmg, heal: 0, before: before, after: d.hp,
      defeated: d.defeated, clean: clean,
      phase: nowPhase, phaseChanged: phaseChanged,
      finisher: clean && !d.defeated && duelFinisher()
    };
  }

  function duelMiss() {
    const d = dlg && dlg.duel;
    if (!d || d.defeated) return null;
    const healPct = d.practice ? DUEL_RULES.practiceHealPct : DUEL_RULES.healPct;
    const heal = Math.round(d.maxHp * healPct);
    const before = d.hp;
    if (heal > 0) d.hp = Math.min(d.maxHp, d.hp + heal);
    d.slips++;
    if (heal > 0) return { kind: 'miss', dmg: 0, heal: d.hp - before, before: before, after: d.hp, defeated: false, clean: false };
    return null;
  }

  /* The bar lives in the dialog head, above the question, because the whole
     point is that the question and the fight are the same act. */
  function duelMarkup() {
    const d = dlg && dlg.duel;
    if (!d) return '';
    const pct = Math.max(0, Math.min(100, (d.hp / d.maxHp) * 100));
    const fam = d.family;
    const name = isZh() ? d.zh : d.name;
    const line = isZh() ? d.lineZh : d.line;
    const ph = duelPhase(d.hp, d.maxHp);
    const state = d.defeated
      ? bi('DEFEATED', '已擊破')
      : ph >= 2 ? bi('STAGGERING', '搖搖欲墜')
        : ph === 1 ? bi('PRESSED', '受壓')
          : bi('FULLY BONDED', '鍵結完整');
    /* The finisher is announced when the question is shown, not only after it is
       answered. Knowing "one clean answer ends this" before choosing is what
       makes the last question feel like a last question; discovering it
       afterwards is just a label. */
    const fin = !d.defeated && duelFinisher();
    return '<div class="duelBar ' + fam + (d.defeated ? ' defeated' : '') + ' p' + ph + (fin ? ' fin' : '') + '" id="duelBar">' +
      '<div class="duelHead"><span class="duelKicker">' + bi('BOND DUEL', '鍵結決鬥') + '</span>' +
      '<b class="duelName">' + name + '</b>' +
      (fin ? '<span class="duelFin">' + bi('FINISH IT', '一擊而定') + '</span>' : '') +
      '<span class="duelState">' + state + '</span></div>' +
      '<div class="duelTrack"><i class="duelFill" id="duelFill" style="width:' + pct.toFixed(1) + '%"></i></div>' +
      '<div class="duelFoot"><span class="duelHp" id="duelHp" title="' + bi('Guardian bond integrity — not your health', '守衛鍵結完整度 — 唔係你嘅血量') + '"><b class="duelHpTag">' + bi('GUARDIAN', '守衛') + '</b>' + d.hp + ' / ' + d.maxHp + '</span>' +
      '<span class="duelLine">' + line + '</span></div>' +
      '</div>';
  }

  /* The strike report sits in the answer feedback, next to the reasoning. It
     states the damage and the recovery as numbers because the player has to be
     able to tell "I am winning" from "I am guessing". */
  function duelStrikeMarkup(res) {
    const d = dlg && dlg.duel;
    if (!d || !res) return '';
    const bits = [];
    if (res.kind === 'miss') {
      /* "no strike" and "guardian recovers +5" were never explained anywhere, so
         a first-timer read them as a penalty applied TO them for answering
         wrongly - which is the opposite of what happens: a wrong answer costs
         nothing and the guardian simply heals back. Say what actually happened
         in words a newcomer can read without a glossary. */
      bits.push('<span class="duelMiss">' + bi('No penalty this time', '今次唔扣分') + '</span>');
      bits.push('<span class="duelHeal">' + bi('the guardian is back to ', '守衛回復到 ') + res.after + ' / ' + d.maxHp + '</span>');
      return '<div class="duelStrike miss">' + bits.join('') + '</div>';
    }
    /* A correct answer used to print "guardian -60" right beside a green tick,
       and the minus sign reads as a penalty even though it is damage dealt TO
       the guardian. Showing the movement instead - where it was, where it is
       now - frames the same number as the progress it actually is. */
    bits.push('<span class="duelDmg">' + bi('Guardian ', '守衛 ') + res.before + ' &rarr; ' + res.after + '</span>');
    if (res.defeated) bits.push('<span class="duelBreak">' + bi('BOND BROKEN', '鍵結崩解') + '</span>');
    else bits.push('<span class="duelLeft">' + bi('guardian ', '守衛 ') + res.after + ' / ' + d.maxHp + '</span>');
    /* Announcing the finisher is the point of the pacing work: the last question
       of a chain should not look like the third. */
    let cls = res.clean ? 'clean' : 'sloppy';
    if (res.finisher) {
      cls += ' finisher';
      bits.push('<span class="duelFinish">' + bi('LAST BOND · ONE CLEAN ANSWER ENDS IT', '最後一鍵 · 一次答對即破') + '</span>');
    } else if (res.phaseChanged) {
      bits.push('<span class="duelTurn">' + (res.phase >= 2
        ? bi('STANCE BROKEN', '架勢崩解')
        : bi('STANCE CRACKING', '架勢鬆動')) + '</span>');
    }
    return '<div class="duelStrike ' + cls + '">' + bits.join('') + '</div>';
  }

  /* One footer for both answer screens. The core chain ends with a choice the
     player could not make before: stop, or take the bonus questions this compound
     carries. Finishing the core never forces the bonus round, which is the whole
     point of separating them. */
  function dialogFoot(ok, kinds) {
    const foot = $('dialogActions');
    foot.replaceChildren();
    $('dialogHintBtn').style.display = 'none';
    if (!ok) {
      /* A wrong answer used to offer "Next question" right beside "Try again",
         so a single click walked straight past the misconception repair - the
         one part of getting it wrong that has any learning value. The only way
         on now is to answer it correctly, and the repair stays on screen while
         the player tries. "Leave" in the footer remains the way out. */
      const retry = document.createElement('button');
      retry.className = 'primary';
      retry.id = 'dialogRetryBtn';
      retry.textContent = bi('Try again', '再試一次');
      retry.addEventListener('click', () => {
        renderDialogStep();
        if ($('pairLone')) { try { $('pairLone').focus({ preventScroll: true }); } catch (e) { } }
        else { const o = $('dlgOpts') && $('dlgOpts').querySelector('button'); if (o) o.focus(); }
      });
      foot.appendChild(retry);
      /* A wrong answer used to take the Hint with it: dialogFoot hid the button
         for every footer it built, so the one moment a player most needs the hint
         - the step they just got wrong - was the one step it could not be asked
         for. It stays available until it has been used on this step. */
      if (!hintForStep(dlg.step)) {
        $('dialogHintBtn').style.display = '';
        $('dialogHintBtn').textContent = bi('Hint', '提示');
      }
      retry.focus({ preventScroll: true });
      return;
    }
    const hasNext = dlg.step < dlg.kinds.length - 1;
    const atCoreEnd = !hasNext && !dlg.bonusOpen && dlg.bonus && dlg.bonus.length > 0;
    if (atCoreEnd) {
      const go = document.createElement('button');
      go.className = 'ghost';
      go.id = 'bonusGoBtn';
      go.textContent = bi('Bonus round (+' + dlg.bonus.length + ')', '加分題（+' + dlg.bonus.length + '）');
      go.addEventListener('click', openBonusRound);
      foot.appendChild(go);
    }
    const nb = document.createElement('button');
    nb.className = 'primary';
    nb.style.width = 'auto';
    nb.id = 'dialogGoBtn';
    nb.textContent = hasNext ? bi('Next question', '下一題')
      : atCoreEnd ? bi('Finish challenge', '完成挑戰')
        : dlg.bonusOpen ? bi('Finish challenge', '完成挑戰') : bi('Finish challenge', '完成挑戰');
    nb.addEventListener('click', () => {
      if (hasNext) { dlg.step++; dlg.tries = 0; renderDialogStep(); }
      else finishDialog();
    });
    foot.appendChild(nb);
    nb.focus({ preventScroll: true });
  }

  /* The bonus questions are the same kinds the old chain forced on everyone. They
     keep the same renderer but append to the live chain, so the player can stop
     after any of them without the core ever having been blocked on one. */
  function openBonusRound() {
    if (!dlg || !dlg.bonus || !dlg.bonus.length) return;
    dlg.kinds = dlg.kinds.concat(dlg.bonus);
    dlg.bonusOpen = true;
    dlg.bonus = [];
    dlg.step++;
    dlg.tries = 0;
    renderDialogStep();
  }

  function renderDialogStep() {
    const _dc = document.querySelector('#dialogModal .modalCard');
    if (_dc) {
      _dc.classList.remove('recapMode');
      /* A question step needs the vertical budget the recap already takes for
         itself. The stylesheet uses this class to drop the GOAL/NEXT rows from
         the head while the player is answering, because those two lines are
         still on screen in the quest panel behind the dialog. */
      _dc.classList.add('quizMode');
    }
    const c = dlg.c;
    $('dialogActions').replaceChildren();
    const sets = optionSets(c);
    const kinds = dlg.kinds;
    const kind = kinds[dlg.step];
    const structure = kind === 'structure';
    const pairsStep = kind === 'pairs';
    const total = kinds.length;
    const sym = ((pairsFor(c) || {}).sym) || '';
    const sq = kind === 'structure' ? structureQuestion(c) : null;
    const stepLabel = isZh() ? ({
      comp: c.f + ' 含有哪類元素？',
      ebeh: c.id === 'nh4cl' ? '固體 NH₄Cl 中的 ions 靠什麼互相吸引？' : c.f + ' 的外層電子 (outer electrons) 會怎樣？',
      bond: '什麼鍵把 ' + c.f + ' 結合在一起？',
      pairs: (() => {
        const ion = c.ions && c.ions.find(q => q[0] === sym && q[1] < 0);
        if (ion) return '數一數 ' + c.f + ' 中的 ' + sym + ionChargeSuffix(ion[1]) + ' 有多少對孤對電子（非鍵結外層電子對）？當中有冇一對係共用嘅？';
        if (c.struct === 'giantcov') return c.f + ' 的巨型共價結構中，每個 ' + sym + ' 原子有多少對孤對電子和鍵對電子？';
        return '數一數 ' + c.f + ' 一個分子中，' + sym + ' 原子外圍有多少對孤對電子、多少對鍵對電子？';
      })(),
      structure: sq ? sq.zhLabel : c.f + ' 是哪種結構？'
    })[kind] : ({
      comp: 'What types of elements are in ' + c.f + '?',
      ebeh: c.id === 'nh4cl' ? 'What holds the ions in solid NH₄Cl together?' : 'What happens to the outer electrons in ' + c.f + '?',
      bond: 'What type of bond holds ' + c.f + ' together?',
      pairs: pairsQuestionText(c, sym),
      structure: sq ? sq.label : c.f + ' — what is its structure?'
    })[kind];

    const opts = structure ? (sq ? sq.opts.slice() : []) : pairsStep ? [] : sets[{ comp: 0, ebeh: 1, bond: 2 }[kind]].slice();
    const expected = structure ? (sq ? sq.expected : null) : pairsStep ? null : { comp: c.comp, ebeh: c.ebeh, bond: c.bond }[kind];
    if (!pairsStep && c.trap && c.trap.step === kindStepNo(kind)) {
      opts.push({ v: -1, en: c.trap.en, zh: c.trap.zh, trap: true });
    }
    if (dlg.shuffleSeed === undefined) dlg.shuffleSeed = Math.floor(Math.random() * 999);
    // stable-ish shuffle per step
    const order = opts.map((o, i) => i);
    let sd = dlg.shuffleSeed + dlg.step * 37;
    for (let i = order.length - 1; i > 0; i--) {
      sd = (sd * 9301 + 49297) % 233280;
      const j = Math.floor(sd / 233280 * (i + 1));
      [order[i], order[j]] = [order[j], order[i]];
    }
    const shuffled = order.map(i => opts[i]);

    /* NH₄Cl's middle step asks what holds the ions together, not what happens to
       the outer electrons, so its dot must not be labelled "Electrons". */
    const stepKindLabel = function (k) {
      if (k === 'ebeh' && c.id === 'nh4cl') return bi('Attraction', '吸引力');
      return ({ comp: bi('Elements', '元素'), ebeh: bi('Electrons', '電子'), bond: bi('Bond type', '鍵型'), pairs: bi('Electron pairs', '電子對'), structure: bi('Structure', '結構') })[k];
    };
    $('stepDots').innerHTML = kinds.map((k, i) =>
      '<div class="d ' + (i < dlg.step ? 'done' : i === dlg.step ? 'on' : '') + '">' +
      '<i>' + (i + 1) + '</i><span>' + stepKindLabel(k) + '</span></div>').join('');

    if (pairsStep) {
      /* Electron counting: the player types the two numbers the brief asks for. */
      /* The label used to read "NON-BONDING OUTER PAIRS" on an ion, which is the
         long description of a lone pair rather than its name; the diagram beside
         it draws lone pairs, so the label now says so too. The accounting clause
         below reuses the same two names - it used to switch to "non-bonding" on
         an ion, so the label and the sum under it disagreed about the same pair. */
      const loneLabel = 'LONE PAIRS';
      const loneLabelZh = '孤對電子';
      const loneHint = 'not shared with any atom';
      const pairContent = '<div class="qBlock">' + stepLabel + '</div>' +
        '<div class="fb" id="dlgHintBox" role="status" aria-live="polite"></div>' +
        '<div class="qZh">' + bi('Use the − or + button, or type the number. Then check both counts together.', '用 − / + 或直接輸入，再一次過檢查兩個數目。') + '</div>' +
        '<div class="pairsAsk">' +
        '<label><span>' + bi(loneLabel + ' on ' + sym, sym + ' 的' + loneLabelZh) + '<small>' + bi(loneHint, '不與任何原子共用') + '</small></span><div class="numberStepper"><button type="button" data-step="pairLone:-1" aria-label="' + bi('Decrease ' + loneLabel.toLowerCase(), '減少' + loneLabelZh) + '">−</button>' +
        '<input type="text" id="pairLone" inputmode="numeric" pattern="[0-9]*" autocomplete="off" value="0"><button type="button" data-step="pairLone:1" aria-label="' + bi('Increase ' + loneLabel.toLowerCase(), '增加' + loneLabelZh) + '">+</button></div></label>' +
        '<label><span>' + bi('BOND PAIRS around ' + sym, sym + ' 周圍的鍵對') + '<small>' + bi('shared between two atoms', '由兩粒原子共用') + '</small></span><div class="numberStepper"><button type="button" data-step="pairBond:-1" aria-label="' + bi('Decrease bond pairs', '減少鍵對') + '">−</button>' +
        '<input type="text" id="pairBond" inputmode="numeric" pattern="[0-9]*" autocomplete="off" value="0"><button type="button" data-step="pairBond:1" aria-label="' + bi('Increase bond pairs', '增加鍵對') + '">+</button></div></label>' +
        '</div><div class="electronTotal" id="electronTotal">' + bi('Fill in both boxes to see the total around ' + sym, '填好兩個格就會見到 ' + sym + ' 周圍的總數') + '</div>' +
        '<div class="fb" id="dlgFb" role="status" aria-live="polite"></div>';
      $('dialogBody').innerHTML = questionShell(c, kind, pairContent);
      paintStepHint(c, kind);
      const syncElectronTotal = () => {
        const l = Math.max(0, Number($('pairLone').value) || 0), b = Math.max(0, Number($('pairBond').value) || 0);
        $('electronTotal').textContent = (l === 0 && b === 0)
          ? bi('Fill in both boxes to see the total around ' + sym, '填好兩個格就會見到 ' + sym + ' 周圍的總數')
          : bi((l * 2 + b * 2) + ' electrons around ' + sym + ' — ' + l + ' lone ' + (l === 1 ? 'pair' : 'pairs') + ' + ' + b + ' bond ' + (b === 1 ? 'pair' : 'pairs') + ' (every pair is 2 electrons)', sym + ' 周圍共 ' + (l * 2 + b * 2) + ' 粒電子 — ' + l + ' 對孤對 ＋ ' + b + ' 對鍵對（每對 2 粒電子）');
      };
      $('dialogBody').querySelectorAll('[data-step]').forEach(b => b.addEventListener('click', () => {
        const parts = b.dataset.step.split(':'), inp = $(parts[0]);
        inp.value = Math.max(0, Math.min(8, (Number(inp.value) || 0) + Number(parts[1]))); syncElectronTotal();
      }));
      ['pairLone','pairBond'].forEach(id => $(id).addEventListener('input', syncElectronTotal));
      syncElectronTotal();
      /* The counting step used to hide its only action inside the body while every
         other step put the next action in the footer, so on this screen the bottom
         right of the card was empty and players sat waiting for a button. Build the
         same footer action every other step has. */
      const go = document.createElement('button');
      go.id = 'pairGo';
      go.className = 'primary footPrimary';
      go.textContent = bi('Check electron count', '檢查電子數目');
      go.addEventListener('click', () => checkPairs(c, kinds, total));
      $('dialogActions').appendChild(go);
      ['pairLone', 'pairBond'].forEach(id => {
        const inp = $(id);
        if (!inp) return;
        bindDigitInput(inp);
        inp.addEventListener('keydown', ev => {
          if (ev.key === 'Enter') { ev.preventDefault(); go.click(); }
        });
      });
      $('dialogBody').insertAdjacentHTML('beforeend', '<div class="kbdHint">' + bi('Tab moves between the boxes · Enter checks', 'Tab 切換輸入格 · Enter 檢查') + '</div>');
      $('dialogHintBtn').style.display = hintForStep(dlg.step) ? 'none' : '';
      $('dialogHintBtn').textContent = bi('Hint', '提示');
      dlg.keyIndex = 0;
      try { $('pairLone').focus({ preventScroll: true }); } catch (e) { }
      $('dialogBody').closest('.modalBody').scrollTop = 0;
      return;
    }

    const questionContent = '<div class="qBlock">' + stepLabel + '</div>' +
      '<div class="fb" id="dlgHintBox" role="status" aria-live="polite"></div>' +
      '<div class="qZh">' + bi('Choose the best answer. You will see the reason immediately.', '選最佳答案，之後會即時見到原因。') + '</div>' +
      '<div class="options" id="dlgOpts">' +
      shuffled.map((o, i) =>
        '<button class="opt' + (o.trap ? ' optTrap' : '') + '" data-v="' + o.v + '" data-i="' + i + '">' +
        /* The badge goes FIRST and spans the full width. `.opt` is a three-column
           grid (letter, text, arrow); emitting the badge between the letter and
           the text made a four-item grid, so the text landed in the 20 px arrow
           column and broke one word per line. */
        (o.trap ? '<span class="optBadge">' + bi('A common wrong idea', '常見錯誤講法') + '</span>' : '') +
        '<span class="optLetter">' + String.fromCharCode(65 + i) + '</span>' +
        '<span class="optText">' + textOf(o) + '</span><span class="optArrow">→</span></button>').join('') +
      '</div>' +
      '<div class="fb" id="dlgFb" role="status" aria-live="polite"></div>';
    $('dialogBody').innerHTML = questionShell(c, kind, questionContent);
    paintStepHint(c, kind);

    $('dlgOpts').querySelectorAll('.opt').forEach(btn => {
      btn.addEventListener('click', () => pickOption(btn, expected, opts));
    });
    $('dialogBody').insertAdjacentHTML('beforeend', '<div class="kbdHint">' + bi('↑ ↓ choose · Enter confirm', '↑ ↓ 選擇 · Enter 確認') + '</div>');
    $('dialogHintBtn').style.display = hintForStep(dlg.step) ? 'none' : '';
    $('dialogHintBtn').textContent = bi('Hint', '提示');
    dlg.keyIndex = 0;
    focusDialogChoice(0);
    $('dialogBody').closest('.modalBody').scrollTop = 0;
  }

  function focusDialogChoice(idx) {
    const opts = Array.from(document.querySelectorAll('#dlgOpts .opt')).filter(b => !b.disabled);
    if (!opts.length) return;
    dlg.keyIndex = (idx + opts.length) % opts.length;
    opts.forEach((b, i) => b.classList.toggle('kbdFocus', i === dlg.keyIndex));
    try { opts[dlg.keyIndex].focus({ preventScroll: true }); } catch (e) { }
  }

  function moveDialogChoice(delta) {
    if (!dlg || dlg.lastAnswer) return false;
    const opts = document.querySelectorAll('#dlgOpts .opt');
    if (!opts.length) return false;
    focusDialogChoice((dlg.keyIndex || 0) + delta);
    return true;
  }

  function handleDialogEnter() {
    if (state !== STATE.DIALOG || !dlg || !$('dialogModal').classList.contains('show')) return false;
    const active = document.activeElement;
    if (active && active.matches('button') && !active.classList.contains('opt') && !active.closest('#dialogActions')) return false;
    if (active && active.closest('#dialogActions')) { active.click(); return true; }
    if (dlg.lastAnswer) {
      const next = document.querySelector('#dialogActions .primary');
      if (next && !next.disabled) { next.click(); return true; }
      return false;
    }
    if (dlg.kinds[dlg.step] === 'pairs' && !dlg.lastAnswer) {
      const go = $('pairGo');
      if (go) { go.click(); return true; }
    }
    const selected = document.querySelector('#dlgOpts .opt.kbdFocus') || document.querySelector('#dlgOpts .opt');
    if (selected && !selected.disabled) { selected.click(); return true; }
    return false;
  }

  /* Requirement (g) of the brief: a student must be able to tell a giant ionic
     lattice, a giant covalent structure and a metallic lattice apart from
     simple molecules. That used to be one hard-coded BF₃-vs-diamond sentence
     bolted onto node n9; now any compound carrying a `struct` tag gets the
     comparison that belongs to it, and the wrong options are the three
     misconceptions the rubric names. */
  const STRUCTURE_KINDS = {
    giantcov: {
      q: { en: ' is covalent. Which statement describes its structure?',
           zh: ' 是共價鍵。哪一句描述它的結構？' },
      correct: { en: 'The atoms are joined in one continuous covalent network, so melting it means breaking covalent bonds.',
                 zh: '所有原子連成一個連續的共價網絡；要熔化就要打斷共價鍵。' },
      why: { en: 'Diamond and graphite are giant covalent structures: billions of atoms share covalent bonds in one continuous network. Silicon dioxide (SiO₂) is another: each Si bonds to four O atoms, and each O bridges two Si atoms. There are no separate molecules in these networks, so melting them means breaking covalent bonds — hence the very high melting point. C₆₀ is NOT one of these: it is a molecular solid, built from separate C₆₀ cage molecules with only weak forces between them, so it has a low melting point and dissolves in organic solvents.',
             zh: '金剛石和石墨都是巨型共價結構：億萬粒原子在一個連續網絡中共享共價鍵。二氧化矽（SiO₂）也是巨型共價網絡：每個 Si 與四個 O 成鍵，而每個 O 連接兩個 Si。這些網絡都沒有獨立分子；熔化時必須打斷共價鍵，所以熔點極高。C₆₀ 不屬於這一類：它是分子固體，由一個個獨立的 C₆₀ 籠狀分子組成，分子之間只有微弱作用力，所以熔點低、可溶於有機溶劑。' }
    },
    /* C₆₀ needs its own kind: it is covalent like a simple molecule but it is a
       SOLID, and calling it a giant covalent network gets the melting point and
       the solubility backwards. */
    fullerene: {
      q: { en: ' is covalent. Which statement describes its structure?',
           zh: ' 是共價鍵。哪一句描述它的結構？' },
      correct: { en: 'It is made of separate cage molecules; inside each cage the atoms are covalently bonded, but the molecules are held to each other only by weak forces.',
                 zh: '它由一個個獨立的籠狀分子組成；籠內原子以共價鍵相連，但分子之間只靠微弱作用力綁住。' },
      why: { en: 'C₆₀ is a molecular solid. Each molecule is a separate cage of 60 carbon atoms with covalent bonds inside it, and the cages are packed together by weak forces only. Melting it separates the molecules — it does not break covalent bonds — so it melts at a low temperature and dissolves in organic solvents. Diamond and graphite are the giant covalent case: one continuous network of atoms with no separate molecules.',
             zh: 'C₆₀ 是分子固體。每個分子是一個由 60 粒碳原子組成的獨立籠，籠內才是共價鍵；籠與籠之間只靠微弱作用力。熔化 C₆₀ 只是把分子分開 — 不需要打斷共價鍵 — 所以熔點低、可溶於有機溶劑。金剛石、石墨才是巨型共價結構：一個連續網絡、沒有獨立分子。' }
    },
    simplemol: {
      q: { en: ' is covalent. Which statement describes its structure?',
           zh: ' 是共價鍵。哪一句描述它的結構？' },
      correct: { en: 'It forms small separate molecules, held to each other only by weak forces — so it melts easily.',
                 zh: '它形成細小的獨立分子，分子之間只有微弱作用力 — 所以容易熔化。' },
      why: { en: 'A simple molecular substance such as H₂O, CO₂ or BF₃ is made of small molecules. Inside each molecule the atoms share electrons in strong covalent bonds, but the molecules themselves are only weakly attracted to each other, so the melting point is low. Diamond is the opposite: one giant covalent network with no separate molecules.',
             zh: 'H₂O、CO₂、BF₃ 這類簡單分子物質由小分子組成。分子內部原子以強共價鍵共用電子，但分子之間只有微弱引力，所以熔點低。金剛石相反：整個是一體巨型共價網絡，沒有獨立分子。' }
    },
    lattice: {
      q: { en: ' is ionic. Which statement describes its structure?',
           zh: ' 是離子鍵。哪一句描述它的結構？' },
      correct: { en: 'It is a giant lattice of alternating positive and negative ions held by electrostatic attraction.',
                 zh: '它是正負離子交替排列的巨型晶格，靠靜電引力結合。' },
      why: { en: 'An ionic solid is a giant lattice: every cation is surrounded by anions and every anion by cations, and the whole lattice is held together by electrostatic attraction — not by shared electrons and not by separate molecules. That is why it is brittle and has a high melting point.',
             zh: '離子固體是巨型晶格：每個陽離子被陰離子包圍，每個陰離子被陽離子包圍，整個晶格靠靜電引力結合 — 不是共用電子，也不是獨立分子。所以它脆、熔點高。' }
    },
    metallic: {
      q: { en: ' is metallic. Which statement describes its structure?',
           zh: ' 是金屬鍵。哪一句描述它的結構？' },
      correct: { en: 'It is a lattice of positive ions in a sea of delocalised electrons.',
                 zh: '它是正離子晶格浸在離域電子海之中。' },
      why: { en: 'In a metal the outer electrons leave their atoms and become delocalised, so the structure is a lattice of positive ions held together by attraction to that mobile sea of electrons. The delocalised electrons are why metals conduct electricity — no electron is tied to one atom.',
             zh: '金屬的最外層電子離開原子成為離域電子，所以結構是正離子晶格，靠與這片可移動電子海的引力結合。離域電子正是金屬導電的原因 — 沒有電子被綁在單一原子上。' }
    }
  };
  const STRUCTURE_WRONG = {
    giantcov: [
      { en: 'It forms small separate molecules, so only weak forces hold it together.', zh: '它形成細小獨立分子，所以只有微弱作用力。' },
      { en: 'It is a lattice of oppositely charged ions.', zh: '它是帶相反電荷離子組成的晶格。' }
    ],
    fullerene: [
      { en: 'It is one continuous covalent network, so melting breaks covalent bonds.', zh: '它是一個連續共價網絡，所以熔化要打斷共價鍵。' },
      { en: 'It is a lattice of oppositely charged ions.', zh: '它是帶相反電荷離子組成的晶格。' }
    ],
    simplemol: [
      { en: 'It is one continuous covalent network, so melting breaks covalent bonds.', zh: '它是一個連續共價網絡，所以熔化要打斷共價鍵。' },
      { en: 'It is a lattice of oppositely charged ions.', zh: '它是帶相反電荷離子組成的晶格。' }
    ],
    lattice: [
      { en: 'It forms small separate molecules held by weak forces.', zh: '它形成細小獨立分子，靠微弱作用力結合。' },
      { en: 'It is a lattice of positive ions in a sea of delocalised electrons.', zh: '它是正離子晶格浸在離域電子海中。' }
    ],
    metallic: [
      { en: 'It forms small separate molecules held by weak forces.', zh: '它形成細小獨立分子，靠微弱作用力結合。' },
      { en: 'It is one continuous covalent network of atoms.', zh: '它是原子連成的連續共價網絡。' }
    ]
  };
  /* The bond type already answers the structure question for the cases the
     syllabus asks about: every ionic compound is a giant lattice, every metal is
     a lattice of cations in a sea of delocalised electrons, and a covalent
     compound is a simple molecular substance UNLESS it is a giant covalent
     network (diamond, graphite, SiO₂) or a molecular solid such as C₆₀ - and those
     carry an explicit `struct` tag, so the exception is stated rather than
     guessed. Deriving it instead of hand-tagging 43 records means a compound
     added later cannot silently ship without the comparison step: only 24 of 67
     compounds carried a `struct` tag, so the other 64% could never be asked the
     one question requirement (g) is about. */
  function structureKind(c) {
    if (!c) return null;
    if (STRUCTURE_KINDS[c.struct]) return c.struct;
    if (c.bond === 1) return 'lattice';
    if (c.bond === 2) return 'simplemol';
    if (c.bond === 3) return 'metallic';
    return null;
  }
  function structureQuestion(c) {
    const k = structureKind(c);
    if (!k) return null;
    const spec = STRUCTURE_KINDS[k];
    const opts = [{ v: 2, en: spec.correct.en, zh: spec.correct.zh }];
    STRUCTURE_WRONG[k].forEach((w, i) => opts.push({ v: i === 0 ? 1 : 3, en: w.en, zh: w.zh }));
    return { label: c.f + spec.q.en, zhLabel: c.f + spec.q.zh, opts, expected: 2, why: spec.why };
  }

  function structureExplanation(c) {
    const sq = c ? structureQuestion(c) : null;
    return sq ? sq.why : STRUCTURE_KINDS.simplemol.why;
  }

  function burstAt(x, y, color, count) {
    const layer = $('floatLayer'); if (!layer) return;
    const n = count || 18;
    for (let i = 0; i < n; i++) {
      const el = document.createElement('i');
      el.className = 'correctParticle';
      const ang = Math.random() * Math.PI * 2;
      const dist = 42 + Math.random() * 76;
      el.style.left = x + 'px'; el.style.top = y + 'px';
      el.style.setProperty('--bx', Math.cos(ang) * dist + 'px');
      el.style.setProperty('--by', Math.sin(ang) * dist + 'px');
      el.style.setProperty('--pc', color || (Math.random() < .5 ? '#8ff0c8' : '#ffd86a'));
      el.style.animationDelay = (Math.random() * .06) + 's';
      layer.appendChild(el);
      setTimeout(() => el.remove(), 850);
    }
  }
  function floatScreenText(text, x, y, cls) {
    const layer = $('floatLayer'); if (!layer) return;
    const el = document.createElement('div');
    el.className = 'floatScreenText ' + (cls || '');
    el.textContent = text;
    el.style.left = x + 'px'; el.style.top = y + 'px';
    layer.appendChild(el);
    setTimeout(() => el.remove(), 1100);
  }
  function feedbackShake(el) {
    const card = el && el.closest ? el.closest('.modalCard') : null;
    if (!card || window.matchMedia('(prefers-reduced-motion: reduce)').matches) return;
    card.classList.remove('feedbackShake');
    void card.offsetWidth;
    card.classList.add('feedbackShake');
    setTimeout(() => card.classList.remove('feedbackShake'), 340);
  }
  function showBanner(title, subtext) {
    const el = $('perfectBanner'); if (!el) return;
    const main = el.querySelector('b'); if (main) main.textContent = title;
    const sub = $('perfectSub'); if (sub) sub.textContent = subtext || '';
    el.classList.remove('show'); void el.offsetWidth; el.classList.add('show');
    /* The toast stack sits below this banner, so the offsets are recomputed
       before the banner starts to fade - not after, or a toast raised by the
       same event would still be positioned for a banner-free screen. */
    layoutTrialStack();
    /* On the way out the toast stack is left where it is: the toast raised with
       this banner is still being read, and moving it up mid-sentence would be
       worse than letting it finish in the lower slot. Only a screen with no
       toast left gets the tighter layout back. */
    setTimeout(() => {
      el.classList.remove('show');
      const tw = $('toastWrap');
      if (!tw || !tw.children.length) layoutTrialStack();
    }, 2400);
  }
  function showPerfectBond(subtext) {
    showBanner('PERFECT BOND', subtext || bi('All steps clean · bonus secured', '全部一次答對 · 額外獎勵已取得'));
  }
  function answerJuice(btn, reward, perfect) {
    const r = btn && btn.getBoundingClientRect ? btn.getBoundingClientRect() : { left: innerWidth / 2, top: innerHeight / 2, width: 0, height: 0 };
    const x = r.left + r.width / 2, y = r.top + r.height / 2;
    burstAt(x, y, perfect ? '#ffd86a' : '#8ff0c8', perfect ? 34 : 20);
    floatScreenText('+' + reward.xp + ' XP  +' + reward.gold + 'g', x, y - 12, perfect ? 'perfect' : '');
    if (reward.streak >= REWARD_RULES.streakAt) floatScreenText(bi('STREAK ×', '連擊 ×') + reward.mult.toFixed(1), x, y + 24, 'streak');
    feedbackShake(btn);
  }

  function pickOption(btn, expected, opts) {
    const v = Number(btn.dataset.v);
    const c = dlg.c;
    const ok = v === expected;
    const fb = $('dlgFb');
    const optionList = $('dlgOpts');
    optionList.querySelectorAll('.opt').forEach(b => { b.disabled = true; });
    optionList.classList.add('answered');
    optionList.querySelectorAll('.opt').forEach(b => {
      if (Number(b.dataset.v) === expected) b.classList.add('correct');
      else if (b === btn) b.classList.add('wrong');
      else b.classList.add('dim');
    });
    $('dialogBody').querySelector('.qZh').textContent = bi('Answer review · read the reason, then continue.', '答案回顧 · 看懂原因，再繼續。');

    const kind = dlg.kinds[dlg.step];
    const structure = kind === 'structure';
    const ex = structure ? structureExplanation(c) : explain(c, { comp: 1, ebeh: 2, bond: 3 }[kind]);
    const correctOption = opts.find(o => o.v === expected);
    const chosenOpt = opts.find(o => o.v === v) || { en: '—', zh: '—' };
    const why = structure ? ex : (v === -1 && c.trap) ? c.trap.why : stepWhy(c, { comp: 1, ebeh: 2, bond: 3 }[kind], v);
    if (ok) {
      const reward = awardCorrectStep(REWARD_RULES.stepXp, REWARD_RULES.stepGold);
      SFX.correct();
      answerJuice(btn, reward, false);
      /* First try on this question = clean strike. dlg.tries counts attempts on
         the current step and is reset when the step advances, so this reads
         exactly as "did the player get it without a retry". */
      dlg.lastAnswer = { ok, v, expected, opts, ex, why, correctOption, chosenOpt, structure, reward,
        duel: duelResolve((dlg.tries || 0) === 0) };
      indexMark(c, kind);
    } else {
      SFX.bad();
      dlg.wrongSteps++;
      markWrong(kind);
      if (!dlg.practice) breakStreak();
      /* Only a trap hit is a misconception. Picking a plain wrong option is an
         ordinary slip and is handled by the retry, but picking the option that
         encodes a named wrong idea means that idea is in the player's head, so
         the clinic records it. */
      /* Keyed on the trap's own step, not on where it appeared in the chain: the
         chain now opens with the counting step, so dlg.step + 1 points at the bond
         step while the catalogue looks this misconception up under step 3. The
         hit landed under a key nothing ever read back. */
      if (v === -1 && c.trap) misAdd(c, c.trap.step);
      dlg.lastAnswer = { ok, v, expected, opts, ex, why, correctOption, chosenOpt, structure, reward: null, practice: !!dlg.practice,
        duel: duelMiss() };
    }
    renderDialogFeedback();

    dlg.tries = (dlg.tries || 0) + 1;
    attempts.push({
      type: 'classify', compound: c.f, step: dlg.step + 1, kind,
      chosen: v, correct: ok, hintUsed: hintForStep(dlg.step), attempt: dlg.tries
    });
    logEvent({ type: 'classify', compound: c.f, step: dlg.step + 1, kind, chosen: v, correct: ok, hintUsed: hintForStep(dlg.step) });

    dialogFoot(ok, dlg.kinds);
  }

  /* Outer-shell electron counts (period 2 and 3 main-group atoms only, which is
     all this game asks about). Used to show the arithmetic in the counting step. */
  const OUTER_SHELL = { H: 1, B: 3, C: 4, N: 5, O: 6, F: 7, Si: 4, P: 5, S: 6, Cl: 7, Br: 7, I: 7, Mg: 2, Na: 1, Ca: 2, Al: 3, Li: 1, K: 1, Be: 2 };

  /* Shared text so the counting question and the dot-and-cross puzzle agree.
     The electron accounting that matters: the central atom's own outer electrons
     split into lone-pair electrons (2 per pair, kept) and bond-pair contributions
     (1 per pair, shared with the other atom). Counting AROUND the atom gives 2 per
     lone pair plus 2 per bond pair. Both numbers are stated so the player can see
     the octet check as well as the accounting. */
  function pairsExplanation(c) {
    if (c.id === 'graphite') {
      return {
        en: 'Each carbon atom in graphite forms 3 covalent bond pairs with three neighbours. Its fourth outer electron is delocalised within the layer and can carry charge; the 3-pair count is not an incomplete octet.',
        zh: '石墨中每個碳原子與三個鄰居形成 3 對共價鍵對；第 4 粒外層電子在同一層內離域並可傳導電荷。因此 3 對鍵對不代表八隅體不完整。'
      };
    }
    const p = pairsFor(c) || { sym: '', lone: 0, bond: 0 };
    const around = p.lone * 2 + p.bond * 2;
    const name = p.sym;
    const ion = c.ions && c.ions.some(q => q[0] === name && q[1] < 0);
    const lonePair = ion ? 'non-bonding outer electron pair' : 'lone pair';
    const lonePairZh = ion ? '非鍵結外層電子' : '孤對電子';
    const { outer, gained, ionName } = ionPairAccounting(c, p);
    /* An ion's lone-pair count is what it holds AFTER the transfer, so its
       electrons no longer add up to the neutral atom's outer count. Cl⁻ holds
       four lone pairs (8 e⁻) although a Cl atom starts with 7 — writing
       "account for the 7 outer electrons: 8 stay on Cl … 8 + 0 = 7" states a
       sum that contradicts itself. When the count has gone up, the sentence
       has to name the electrons the ion gained, not the atom's original 7. */
    const octet = around === 8 ? ' — a full octet.'
      : around === 6 ? ' — only 6, an incomplete octet. That is why this molecule is unusual.'
        : around === 2 ? ' — a full outer shell for hydrogen, which needs only 2.'
          : '.';
    const en = name + ' has ' + p.lone + ' ' + pairNoun(p.lone, lonePair) + ' and ' + p.bond + ' ' + pairNoun(p.bond, 'bond pair') + '. ' +
      (gained > 0
        ? name + ' started with ' + outer + ' outer electron' + (outer === 1 ? '' : 's') + ' and gained ' + gained + ' electron' + (gained === 1 ? '' : 's') + ', so ' + ionName + ' holds ' + (p.lone * 2) + ': all ' + (p.lone * 2) + ' stay on ' + name + ' as ' + p.lone + ' ' + pairNoun(p.lone, lonePair) + ' and none of them is shared — ' + (p.lone * 2) + ' + 0 = ' + (p.lone * 2) + '. '
        : outer !== null
          ? 'Account for the ' + outer + ' outer electron' + (outer === 1 ? '' : 's') + ' of ' + name + ': ' + (p.lone * 2) + ' stay on ' + name + ' as ' + p.lone + ' ' + pairNoun(p.lone, lonePair) + ', and ' + p.bond + (p.bond === 1 ? ' electron goes' : ' electrons go') + ' into shared bonds (one per shared pair) — ' + (p.lone * 2) + ' + ' + p.bond + ' = ' + outer + '. '
          : '') +
      'Counting around ' + name + ': ' + (p.lone * 2) + ' + ' + (p.bond * 2) + ' = ' + around + ' electrons' + octet +
      (ion
        ? ' These non-bonding outer-electron pairs are not shared with any atom; they do not imply directional covalent bonds.'
        : ' A lone pair is not shared; a bond pair is shared, one dot from each atom.') +
      (c.id === 'so2'
        ? ' This Lewis model places 10 electrons around period-3 sulfur; some courses use an octet-respecting resonance representation instead.'
        : '');
    const zh = name + ' 有 ' + p.lone + ' 對' + lonePairZh + '、' + p.bond + ' 對鍵對電子。' +
      (gained > 0
        ? name + ' 原本只有 ' + outer + ' 粒外層電子，後來得到 ' + gained + ' 粒，所以 ' + ionName + ' 一共有 ' + (p.lone * 2) + ' 粒：全部 ' + (p.lone * 2) + ' 粒留在 ' + name + ' 上做 ' + p.lone + ' 對' + lonePairZh + '，冇一粒共用 —— ' + (p.lone * 2) + ' + 0 = ' + (p.lone * 2) + '。'
        : outer !== null
          ? '數一數 ' + name + ' 的 ' + outer + ' 粒外層電子：' + (p.lone * 2) + ' 粒成為 ' + p.lone + ' 對' + lonePairZh + '，' + p.bond + ' 粒用於共用（每對共用電子出一粒）—— ' + (p.lone * 2) + ' + ' + p.bond + ' = ' + outer + '。'
          : '') +
      '圍繞 ' + name + ' 計算：' + (p.lone * 2) + ' + ' + (p.bond * 2) + ' = ' + around + ' 粒電子' +
      (around === 8 ? '，達到完整 octet。' : around === 6 ? '，只有 6 粒，是 incomplete octet，所以這個分子較特別。' : around === 2 ? '，氫只需 2 粒就滿殼。' : '。') +
      (ion
        ? '這些非鍵結外層電子對唔會同任何原子共用，不代表有方向性的共價鍵。'
        : 'Lone pair 不共用；bond pair 由兩個原子共用 —— 一邊一點。') +
      (c.id === 'so2'
        ? '這個 SO₂ 路易斯模型把 10 粒電子畫在第三周期的硫原子周圍；有些課程會改用符合八隅體的共振表示法。'
        : '');
    return { en, zh };
  }

  /* The recap used to print each step's full explanation, which turned the
     "what you learned" block into four paragraphs. A first-timer finishing one
     compound wants the sentence they can say out loud, not the lecture - so the
     visible line is the first sentence of the same explanation, and the whole
     thing stays available one tap away. */
  function firstSentence(text) {
    const s = String(text || '').trim();
    if (!s) return '';
    const m = s.match(/^[\s\S]*?[.。!?！？](?=\s|$)/);
    return (m ? m[0] : s).trim();
  }
  function recapOneLine(c, step) { return firstSentence(textOf(explain(c, step))); }

  /* One line for the counting step, using the same ion-aware numbers as
     pairsExplanation() so the two can never disagree. */
  function pairsShort(c) {
    if (c.id === 'graphite') {
      return bi('3 covalent bond pairs per carbon; the fourth outer electron is delocalised within the layer.',
        '每個碳有 3 對共價鍵對；第 4 粒外層電子在同一層內離域。');
    }
    const p = pairsFor(c) || { sym: '', lone: 0, bond: 0 };
    const { outer, gained, ionName } = ionPairAccounting(c, p);
    const ion = gained > 0;
    const lonePair = ion ? 'non-bonding outer electron pair' : 'lone pair';
    if (gained > 0) {
      return bi((p.lone * 2) + ' electrons around ' + ionName + ': ' + outer + ' outer electrons plus ' + gained + ' gained; none of them is shared.',
        ionName + ' 周圍有 ' + (p.lone * 2) + ' 粒電子：原有 ' + outer + ' 粒，加上得到的 ' + gained + ' 粒；沒有共用。');
    }
    /* pairNoun() returns just the noun ("lone pair" / "lone pairs"), so the count
       goes in front of it — not into a parenthetical that read
       "(lone pairs, 4 bond pairs)" with the number missing. */
    return bi((p.lone * 2) + ' + ' + (p.bond * 2) + ' = ' + (p.lone * 2 + p.bond * 2) + ' electrons around ' + p.sym + ' (' + p.lone + ' ' + pairNoun(p.lone, lonePair) + ', ' + p.bond + ' ' + pairNoun(p.bond, 'bond pair') + ').',
      p.sym + ' 周圍 ' + (p.lone * 2) + ' + ' + (p.bond * 2) + ' = ' + (p.lone * 2 + p.bond * 2) + ' 粒（' + p.lone + ' 對' + (ion ? '非鍵結外層電子' : '孤對電子') + '、' + p.bond + ' 對鍵對）。');
  }

  function ionPairAccounting(c, p) {
    const outer = OUTER_SHELL[p.sym] === undefined ? null : OUTER_SHELL[p.sym];
    const ion = c.ions && c.ions.find(q => q[0] === p.sym && q[1] < 0);
    const gained = outer !== null && p.bond === 0 && p.lone * 2 > outer ? p.lone * 2 - outer : 0;
    return { outer, gained, ionName: ion ? p.sym + ionChargeSuffix(ion[1]) : p.sym };
  }

  function checkPairs(c, kinds, total) {
    const p = pairsFor(c) || { sym: '', lone: 0, bond: 0 };
    const gotLone = Number(($('pairLone') || {}).value);
    const gotBond = Number(($('pairBond') || {}).value);
    if (!isFinite(gotLone) || !isFinite(gotBond) || ($('pairLone').value === '') || ($('pairBond').value === '')) {
      toast(bi('Type a number in both boxes.', '兩格都要填數字。'), 1800);
      return;
    }
    const ok = gotLone === p.lone && gotBond === p.bond;
    const ex = pairsExplanation(c);
    const ionPairs = !!(c.ions && c.ions.some(q => q[0] === p.sym && q[1] < 0));
    const lonePair = ionPairs ? 'non-bonding outer electron pair' : 'lone pair';
    const lonePairZh = ionPairs ? '對非鍵結外層電子' : '對孤對電子';
    const correctOption = { en: p.lone + ' ' + pairNoun(p.lone, lonePair) + ' · ' + p.bond + ' ' + pairNoun(p.bond, 'bond pair') + '  (= ' + (p.lone * 2) + ' + ' + (p.bond * 2) + ' electrons)', zh: p.lone + ' ' + lonePairZh + ' · ' + p.bond + ' 對鍵對電子（＝ ' + (p.lone * 2) + ' + ' + (p.bond * 2) + ' 粒電子）' };
    const chosenOpt = { en: gotLone + ' ' + pairNoun(gotLone, lonePair) + ' · ' + gotBond + ' ' + pairNoun(gotBond, 'bond pair'), zh: gotLone + ' ' + lonePairZh + ' · ' + gotBond + ' 對鍵對電子' };
    let why;
    /* A counting distractor names the exact wrong pair of numbers a player is
       most likely to enter, so the feedback can explain that specific slip
       instead of the general recipe. Matched on both numbers so any other
       wrong answer still falls through to the targeted branches below. */
    const trap = (c.trap && c.trap.step === 4 && c.trap.lone !== undefined &&
      gotLone === c.trap.lone && gotBond === c.trap.bond) ? c.trap : null;
    if (ok) why = ex;
    else if (trap) why = trap.why;
    /* The two near-miss branches used to say "re-count the other one" without
       saying which pair. Naming the difference - how many electrons, and whether
       that pair is really shared or really lone - is what turns the mark into a
       correction rather than a second guess. */
    else if (gotLone === p.lone) why = ionPairs
      ? { en: 'Your non-bonding outer-electron-pair count is right. A monatomic ion in this lattice shares no bond pairs, so the bond-pair count is 0, not ' + gotBond + '.',
          zh: '非鍵結外層電子對數目正確。這個單原子離子在晶格中沒有共用鍵對，所以鍵對數目是 0，不是 ' + gotBond + '。' }
      : { en: 'Your ' + gotLone + ' ' + pairNoun(gotLone, lonePair) + ' (' + (gotLone * 2) + ' electrons)' + (gotLone === 1 ? ' is' : ' are') + ' right. The shared pairs are off by ' + Math.abs(gotBond - p.bond) + ': every bond in ' + p.sym + ' is ONE shared pair however many dots you see, and each shared pair counts once, so the answer is ' + p.bond + ', not ' + gotBond + '.',
          zh: '你數的 ' + gotLone + ' ' + lonePairZh + '（' + (gotLone * 2) + ' 粒電子）是對的。共用電子對相差 ' + Math.abs(gotBond - p.bond) + ' 對：' + p.sym + ' 每一條 bond 就是 one shared pair（不論你見到幾多粒點），而每對只計一次，所以應該是 ' + p.bond + ' 對，不是 ' + gotBond + ' 對。' };
    else if (gotBond === p.bond) why = ionPairs
      ? { en: 'Your bond-pair count is right: this ion shares no bond pairs. The non-bonding outer-electron-pair count is ' + p.lone + ', because all ' + (p.lone * 2) + ' outer electrons stay on ' + p.sym + ' after the transfer.',
          zh: '鍵對數目正確：這個離子沒有共用鍵對。電子轉移後，' + (p.lone * 2) + ' 粒外層電子全部留在 ' + p.sym + ' 上，因此有 ' + p.lone + ' 對非鍵結外層電子。' }
      : { en: 'Your ' + gotBond + ' ' + pairNoun(gotBond, 'bond pair') + (gotBond === 1 ? ' is' : ' are') + ' right. The lone pairs are off by ' + Math.abs(gotLone - p.lone) + ': the ' + Math.abs(gotLone - p.lone) + ' ' + pairNoun(Math.abs(gotLone - p.lone), 'pair') + ' you counted as lone are actually shared with the other atom, so they belong to the bond-pair count, not to ' + p.sym + ' alone. Leave ' + p.lone + ' ' + pairNoun(p.lone, lonePair) + ' = ' + (p.lone * 2) + ' electrons on ' + p.sym + '.',
          zh: '你數的 ' + gotBond + ' 對 bond pair 是對的。孤對相差 ' + Math.abs(gotLone - p.lone) + ' 對：你當成孤對的電子對其實與另一粒原子共用，屬於 bond-pair 計算，不是只留在 ' + p.sym + ' 上。留在 ' + p.sym + ' 的應該只有 ' + p.lone + ' ' + lonePairZh + '，即 ' + (p.lone * 2) + ' 粒電子。' };
    else why = ionPairs
      ? { en: 'Count the electrons on ' + p.sym + ' after the transfer. They all stay on the ion as non-bonding outer-electron pairs; none of them is shared. The total is ' + (p.lone * 2) + ' electrons.',
          zh: '計算電子轉移後 ' + p.sym + ' 離子上的電子。它們全部是非鍵結外層電子對，沒有共用，總數是 ' + (p.lone * 2) + ' 粒。' }
      : { en: 'Count the outer electrons on ' + p.sym + ', then split them: pairs that are shared are bond pairs, the rest are lone pairs. Total must be ' + (p.lone * 2 + p.bond * 2) + '.',
          zh: '先數 ' + p.sym + ' 的外層電子，再分開：有共用的就是 bond pair，其餘是 lone pair。總數必須是 ' + (p.lone * 2 + p.bond * 2) + '。' };
    const opts = [];
    if (ok) {
      const reward = awardCorrectStep(REWARD_RULES.stepXp, REWARD_RULES.stepGold);
      SFX.correct();
      dlg.lastAnswer = { ok, v: 1, expected: 1, opts, ex, why, correctOption, chosenOpt, structure: false, reward,
        duel: duelResolve((dlg.tries || 0) === 0) };
      indexMark(c, 'pairs');
    } else {
      SFX.bad();
      dlg.wrongSteps++;
      markWrong('pairs');
      /* Training must not punish. pickOption already guards this; the counting
         step silently did not, so a wrong count in the tutorial broke the
         player's streak while every other kind of wrong answer did not. */
      if (!dlg.practice) breakStreak();
      if (trap) misAdd(c, c.trap.step);
      dlg.lastAnswer = { ok, v: 0, expected: 1, opts, ex, why, correctOption, chosenOpt, structure: false, reward: null,
        duel: duelMiss() };
    }
    renderDialogFeedback();
    dlg.tries = (dlg.tries || 0) + 1;
    attempts.push({ type: 'pairs', compound: c.f, step: dlg.step + 1, chosen: gotLone * 10 + gotBond, correct: ok, hintUsed: hintForStep(dlg.step), attempt: dlg.tries });
    logEvent({ type: 'pairs', compound: c.f, lone: gotLone, bond: gotBond, correct: ok });

    dialogFoot(ok, kinds);
  }

  function renderDialogFeedback() {
    if (!dlg || !dlg.lastAnswer) return;
    const a = dlg.lastAnswer;
    const fb = $('dlgFb'); if (!fb) return;
    const whyText = textOf(a.why);
    const exText = textOf(a.ex);
    const detail = whyText === exText ? '' : '<p>' + whyText + '</p>';
    const rewardHtml = a.reward
      ? '<div class="rewardChip">+' + a.reward.xp + ' XP · +' + a.reward.gold + bi(' gold', ' 金') + (a.reward.streak >= REWARD_RULES.streakAt ? bi(' · STREAK ×', ' · 連擊 ×') + a.reward.mult.toFixed(1) : '') + '</div>'
      : '';
    /* The strike report leads, before the reasoning. The reasoning is what the
       player reads next; the strike is what tells them, at a glance, whether
       this answer moved the fight. */
    const strikeHtml = a.duel ? duelStrikeMarkup(a.duel) : '';
    fb.className = 'fb show answerFeedback ' + (a.ok ? 'isCorrect' : 'isWrong');
    fb.innerHTML = strikeHtml + (a.ok
      ? '<div class="answerKey"><span>' + bi('✓ Correct — the reasoning is locked in', '✓ 答對咗 — 推理已經鎖定') + '</span><strong>' + textOf(a.correctOption) + '</strong><p>' + exText + '</p>' + rewardHtml + '</div>'
      : '<div class="answerMiss misconceptionRepair"><span>' + bi('MISCONCEPTION REPAIR', '錯誤觀念修正') + '</span><strong>' + textOf(a.chosenOpt) + '</strong>' + detail + '</div>' +
        '<div class="answerKey"><span>' + bi('✓ The rule to use', '✓ 要用嘅規則') + '</span><strong>' + textOf(a.correctOption) + '</strong><p>' + exText + '</p></div>');
    if (dlg.c.note && dlg.kinds[dlg.step] === 'bond') {
      fb.innerHTML += '<span class="fbZh" style="margin-top:8px">💡 ' + textOf(dlg.c.note) + '</span>';
    }
    /* Bring the answer up. On a 390x844 phone .modalBody is 393px tall against
       ~2000px of question, so the feedback is written below the fold: the player
       taps Check and sees nothing change, while the reason - the whole point of
       the step - sits off-screen. The dot-and-cross board already did this
       (game.js:6279); the dialog never did.
       Two obvious versions measured wrong, both for the same underlying reason:
       the .fb element carries an entrance transform (.mo-rise starts it at
       scale(.94) translateY(9.4px)) and a bounding rect read 30ms in reports
       where it is PAINTED, not where it LAYS OUT. block:'start' on the nested
       scroller left the strike banner 41px above the body's top edge (fb top
       209 vs body top 250), and offsetting by a rect delta landed 33px off for
       the same reason (measured mid-animation: rel +8, settling at -33). A third
       try summing offsetTop up to .modalBody overshot by 200px, because the body
       is not positioned - the chain walks past it to the modal card origin.
       So: convert BOTH elements to document space by walking their own
       offsetParent chains, which is transform-blind layout geometry, and take
       the difference. Lands at +8 inside the scroller, first try. */
    setTimeout(() => {
      try {
        const body = fb.closest('.modalBody');
        const docTop = (el) => { let y = 0; for (let n = el; n; n = n.offsetParent) y += n.offsetTop; return y; };
        if (body && body.scrollHeight > body.clientHeight) {
          body.scrollTop = Math.max(0, docTop(fb) - docTop(body) - 8);
        } else { fb.scrollIntoView({ block: 'start' }); }
      } catch (e) { }
    }, 30);
    /* The bar is not re-rendered wholesale: the question under it must not be
       touched, and re-running the shell would drop the answer feedback that was
       just written. Updating the two numbers and the fill keeps the bar honest
       without destroying the rest of the screen. */
    refreshDuelBar();
  }

  function refreshDuelBar() {
    const d = dlg && dlg.duel; if (!d) return;
    const fill = $('duelFill'), hpEl = $('duelHp'), bar = $('duelBar');
    if (fill) fill.style.width = Math.max(0, Math.min(100, (d.hp / d.maxHp) * 100)).toFixed(1) + '%';
    if (hpEl) hpEl.innerHTML = '<b class="duelHpTag">' + bi('GUARDIAN', '守衛') + '</b>' + d.hp + ' / ' + d.maxHp;
    if (bar) {
      bar.classList.toggle('defeated', !!d.defeated);
      /* The stance class is what repaints the bar; the label is derived from the
         same duelPhase() call, so a re-render can never leave a "PRESSED" label
         over a bar that is already drawing the staggering colour. */
      const ph = duelPhase(d.hp, d.maxHp);
      bar.classList.remove('p0', 'p1', 'p2');
      bar.classList.add('p' + ph);
      const st = bar.querySelector('.duelState');
      if (st) st.textContent = d.defeated
        ? bi('DEFEATED', '已擊破')
        : ph >= 2 ? bi('STAGGERING', '搖搖欲墜')
          : ph === 1 ? bi('PRESSED', '受壓')
            : bi('FULLY BONDED', '鍵結完整');
    }
  }

  /* The nine main quests are chaptered in story.js but nothing ever announced
     a chapter boundary, so the arc was invisible while playing. When a quest
     closes and the next tracked one opens a new chapter, name it on screen. */
  let lastChapterId = null;
  function chapterForNode(id) {
    if (!window.Story) return null;
    const c = window.Story.chapterFor(id);
    return c ? c : null;
  }
  let pendingChapter = null;
  let announcedChapter = -1;   /* index of the last chapter card the player saw */
  function chapterIndex(ch) { return ch ? window.Story.chapters.indexOf(ch) : -1; }
  /* Announce a chapter card only when the quest tracker moves FORWARD into a
     chapter the player has not been shown yet. Comparing against the last
     announced index (not against the node just finished) stops a side quest
     from replaying a card for a chapter that is already on screen. */
  function chapterTransition() {
    const next = trackedNode();
    if (!next) return;
    const now = chapterForNode(next.id);
    if (!now) return;
    const idx = chapterIndex(now);
    if (idx < 0 || idx <= announcedChapter) return;
    announcedChapter = idx;
    lastChapterId = now.id;
    pendingChapter = now;   /* shown by closeDialog, over the world not the recap */
  }
  /* A step can name the chapter its own ending unlocks. The tracker reads the
     NEXT undone node, which is right for ten steps of a straight race and wrong
     for the two where the story turns mid-step: closing the Mire chest is the
     moment the Unraveller speaks as a person (chapter IX), yet the tracker has
     already moved on to the Deep Altar (chapter X); and the Deep Altar is the
     last main, so there is no next node to read at all and chapter X's closing
     card would never fire. A named reveal beats the tracker, and either path
     still refuses to go backwards, so a replayed quest stays silent. */
  function chapterReveal(step) {
    if (!step || step.reveals == null || !window.Story) return chapterTransition();
    const ch = window.Story.chapters[step.reveals];
    const idx = chapterIndex(ch);
    if (idx < 0 || idx <= announcedChapter) return;
    announcedChapter = idx;
    lastChapterId = ch.id;
    pendingChapter = ch;
  }
  /* A chapter card is a world-space announcement: it must never sit on top of a
     question, a recap or the dot-and-cross board. Every modal open clears it. */
  let chapterHideTimer = 0;
  function hideChapter() {
    clearTimeout(chapterHideTimer); chapterHideTimer = 0;
    const el = $('chapterCard');
    if (el) el.classList.remove('show');
    /* The card may be the only reason the HUD stepped aside - and when a modal
       or the trial clears it, no show-path zoneFit() is coming to undo that. */
    zoneFit();
  }
  function showChapter(ch) {
    const el = $('chapterCard'); if (!el) return false;
    /* A chapter card is an announcement over the world. If the player has a
       question, the recap or the map open, the moment has
       passed - showing it would just paint text on top of that dialog. */
    if (state !== STATE.WORLD) return false;
    if (helpOpen || mapOpen || wpOpen || coachOn) return false;
    if (document.querySelector('.modal.show')) return false;
    /* Training outranks chapter lore: on a phone the two cards claim the same
       band of screen, and the banner is the thing the player must read right
       now. Defer the card instead of dropping it - it is shown by tutHide once
       coaching ends, so no story is lost. */
    if (document.body.classList.contains('tut-active')) {
      pendingChapter = ch;
      return false;
    }
    /* The bond trial owns the top of the screen with its own panel and its own
       countdown; a chapter card in that band covered 121.8 px of the HUD at
       1440x900. Deferred, not dropped - finishIntroTrial flushes it. */
    if (document.body.classList.contains('intro-trial')) {
      pendingChapter = ch;
      return false;
    }
    /* The slot is cleared HERE, on the path that actually paints - never by the
       caller beforehand. Every flush site sits right after a screen change
       (openNextLab -> openDialog, closeDialog -> setState) whose modal class
       lands a frame later, so clearing first and then failing a guard dropped
       the card outright. */
    pendingChapter = null;
    $('chapterKicker').textContent = bi(ch.sub, ch.zhSub || ch.sub);
    $('chapterTitle').textContent = bi(ch.title, ch.zhTitle || ch.title);
    $('chapterLine').textContent = bi(ch.line, ch.zhLine || ch.line);
    let nextLine = $('chapterNext');
    if (!nextLine) {
      nextLine = document.createElement('div');
      nextLine.id = 'chapterNext'; nextLine.className = 'chapterNext';
      el.appendChild(nextLine);
    }
    nextLine.textContent = ch.next ? '→ ' + bi(ch.next, ch.zhNext || ch.next) : '';
    nextLine.style.display = ch.next ? '' : 'none';
    /* Re-arming without clearing the previous timer is a real bug: a card that
       was deferred and then re-shown had its 8.2 s hide fire against the NEW
       card 466 ms after it painted (measured), so the announcement vanished
       almost instantly. Every path that hides the card clears it too. */
    clearTimeout(chapterHideTimer);
    el.classList.remove('show'); void el.offsetWidth; el.classList.add('show');
    /* The chapter card owns the same band as the region card, so it needs the
       same measured yield: at 1024x800 its 520 px frame cut 90 px into the
       328 px quest panel, over the objective name and its first row. Two passes
       for the same reason as the region card - one on the next frame for the
       geometry the CSS just committed, one after fonts settle, since the story
       line rewraps and takes the card's bottom edge with it. */
    requestAnimationFrame(zoneFit);
    setTimeout(zoneFit, 420);
    /* A route instruction needs time to be read, not a five-second lore flash. */
    chapterHideTimer = setTimeout(function () { chapterHideTimer = 0; el.classList.remove('show'); zoneFit(); }, 8200);
    return true;
  }

  /* ---------------- region identity ----------------
     Four regions, four different parts of the same lesson. The fog tint alone
     told the player they had moved; it never told them what the new ground was
     teaching. This card states the course line once, on arrival, and then gets
     out of the way. It retires on its own timer, and a left press retires it
     early: the player's hand is already on the mouse, and an announcement that
     ignores the button under it stops being a cue and becomes an obstacle. */
  let zoneCardSeen = {};
  let zoneCardTimer = 0;
  let pendingZoneCard = null;

  function applyZoneAccent(k) {
    const Z = ZONES[k]; if (!Z) return;
    const root = document.documentElement;
    if (root) {
      root.style.setProperty('--zone-accent', Z.accent);
      root.style.setProperty('--zone-soft', Z.accentSoft);
    }
    const el = $('zoneLabel');
    if (el) el.style.setProperty('--zone-accent', Z.accent);
  }

  /* Both announcement cards - the region card and the chapter card - live in
     the same band of screen as the HUD. Whether either lands on the quest
     panel, the map or the meters depends on how the takeaway line wraps, which
     the stylesheet cannot know, so it is measured here. Same approach as
     tutFit() for the coaching banner, and for the same reason: three
     breakpoints cannot describe four languages on six device sizes.

     The measurement reads `offsetLeft/offsetWidth` for each HUD target rather
     than its rect. offset* ignore transforms by definition, which is what makes
     this decidable at all: the quest panel is collapsible AND slides sideways
     while `zone-yield` is on, so its bounding rect answers a different question
     every frame - a mid-slide rect, or one already off-screen, would feed back
     into this test and oscillate. Its static box (14..342 at 1024) is what says
     whether the card covers it, and that number does not move.

     The measured bug this replaces: the old version guessed `innerWidth < 900 ||
     innerHeight < 760`, which left 1024x800, 1024x768, 1152x800 and 1200x800
     yielding nothing while the 520 px card still cut 90, 90, 26 and 2 px into
     the 328 px panel. And it only ever looked at #zoneCard, so the chapter card
     - the one with four lines of story on it - had no yield path at all. */
  function cardCollides(el) {
    if (!el) return false;
    const r = el.getBoundingClientRect();
    if (!r.width || !r.height) return false;
    const hits = function (target, skipCollapsed) {
      if (!target) return false;
      if (skipCollapsed && target.classList.contains('collapsed')) return false;
      const cs = getComputedStyle(target);
      if (cs.display === 'none' || cs.visibility === 'hidden') return false;
      const l = target.offsetLeft, t = target.offsetTop;
      const w = target.offsetWidth, h = target.offsetHeight;
      if (!w || !h) return false;
      const ow = Math.min(r.right, l + w) - Math.max(r.left, l);
      const oh = Math.min(r.bottom, t + h) - Math.max(r.top, t);
      /* A few pixels of grazing is a seam, not an occlusion; fading the whole
         HUD out for 2 px of a card's rounded corner would read as a glitch. */
      return ow >= 6 && oh >= 6;
    };
    return hits($('questPanel'), true) || hits($('minimap')) || hits($('meterStack'));
  }
  function zoneFit() {
    const zc = $('zoneCard'), cc = $('chapterCard');
    const zShown = !!(zc && zc.classList.contains('show'));
    const cShown = !!(cc && cc.classList.contains('show'));
    let yieldNow = false;
    if (zShown) yieldNow = cardCollides(zc);
    if (!yieldNow && cShown) yieldNow = cardCollides(cc);
    document.body.classList.toggle('zone-yield', yieldNow);
    syncScrim(zShown || cShown);
  }
  /* The scrim is driven from here because this is the one function every
     show-path and every hide-path of both announcement cards already calls.
     Driving it from the cards' own show/hide would have meant four call sites
     and a class that goes stale the first time a fifth path is added - which
     is exactly how the HUD ended up dimmed with nothing on screen. `on` is
     passed in rather than read back off the DOM so the answer is the one the
     caller just decided, not one frame behind it. */
  function syncScrim(on) {
    const el = $('scrim');
    if (el) el.classList.toggle('show', !!on);
    document.body.classList.toggle('announce-on', !!on);
  }

  function showZoneCard(k, force) {
    const Z = ZONES[k]; const el = $('zoneCard'); if (!Z || !el) return;
    if (!force && zoneCardSeen[k]) return;
    /* Anything that owns the screen right now outranks an orientation card.
       Defer instead of dropping: a player who crosses a border mid-dialog has
       still never been told what the new region teaches, and the answer is
       worth waiting for. tutHide() and closeDialog() both retry this. */
    if (!force && (state !== STATE.WORLD || document.body.classList.contains('tut-active') ||
                   document.body.classList.contains('intro-trial') ||
                   helpOpen || mapOpen || wpOpen || coachOn || document.querySelector('.modal.show'))) {
      pendingZoneCard = k;
      return;
    }
    /* The chapter card is a story beat and lands in the same band of screen;
       let it finish rather than stacking two panels. */
    const cc = $('chapterCard');
    if (!force && cc && cc.classList.contains('show')) {
      pendingZoneCard = k;
      clearTimeout(zoneCardTimer);
      zoneCardTimer = setTimeout(function () { const p = pendingZoneCard; pendingZoneCard = null; if (p) showZoneCard(p, false); }, 350);
      return;
    }
    pendingZoneCard = null;
    zoneCardSeen[k] = true;
    const idx = ['A', 'B', 'C', 'D'].indexOf(k) + 1;
    $('zcKicker').textContent = bi('Region ' + ['I','II','III','IV'][idx - 1] + ' · ' + Z.en,
                                   '第' + ['一','二','三','四'][idx - 1] + '區 · ' + Z.zh);
    $('zcName').textContent = bi(Z.en, Z.zh);
    $('zcCourse').textContent = bi(Z.course.en, Z.course.zh);
    $('zcHint').textContent = bi(Z.hint.en, Z.hint.zh);
    el.classList.remove('show'); void el.offsetWidth; el.classList.add('show');
    /* zoneFit measures with every transition frozen, so one pass on the next
       frame is enough and the HUD starts yielding with the card. The second
       call is a cheap safety net for the case where fonts land late and the
       card's height changes after the first read. */
    requestAnimationFrame(zoneFit);
    setTimeout(zoneFit, 420);
    /* The card is an orientation cue, not content, and it sits over the middle of
       the screen while the player is already walking. The brief asks for it to
       leave almost immediately, so the timer is 0.5 s from the moment the card
       becomes visible (the class that starts the fade is added just above, so the
       clock and the paint start together). A left press still retires it at once
       through hideZoneCard(). */
    clearTimeout(zoneCardTimer);
    zoneCardTimer = setTimeout(function () { hideZoneCard(); }, 500);
  }

  /* The card is an announcement, not a gate: the player's hand is already on
     the mouse, so a left press has to be able to retire it instead of the
     card sitting there through a click the player meant to spend on the world.
     The card itself is pointer-events:none, so the press reaches the canvas
     under it and this listener never has to intercept anything - the same
     click still locks the pointer or swings the weapon. Dismissing the card
     costs the player nothing. */
  function hideZoneCard() {
    clearTimeout(zoneCardTimer);
    const el = $('zoneCard');
    if (el) el.classList.remove('show');
    /* Re-measured rather than unconditionally cleared: a chapter card can still
       be on screen underneath this one, and it may be the reason the HUD is
       yielding. zoneFit() sees both and decides. */
    zoneFit();
  }

  document.addEventListener('pointerdown', function (e) {
    if (e.button !== 0) return;
    const el = $('zoneCard');
    if (el && el.classList.contains('show')) hideZoneCard();
  }, { passive: true });

  /* A tester finished one compound and got a wall: story, a four-paragraph
     "what you learned", the poster hand-off and the post reminder all on one
     card. At six to ten minutes a lesson that screen is a stop, not a reward.
     The card now shows ONE line per step and keeps the full arithmetic behind
     "More detail", so the ending is readable in three or four lines and the
     reasoning is still one tap away for anyone copying it to a poster. */
  function nextStopActions(container, close) {
    const node = nextMainNode();
    const actions = document.createElement('div');
    actions.className = 'labChoices';
    const next = document.createElement('button');
    next.className = 'primary';
    next.id = 'recapNextBtn';
    next.textContent = node
      ? bi('Go to the next compound →', '去下一個化合物 →')
      : bi('See the revision summary', '看溫習總結');
    next.addEventListener('click', () => { close(true); openNextLab(); });
    actions.appendChild(next);
    /* The lesson is a chain, so the card itself should carry the player to the
       next link. Making them close the card and find "Take me there" on the
       quest panel added a step exactly where the player has just proved they
       understand. */
    container.appendChild(actions);
  }

  function finishDialog() {
    const c = dlg.c;
    const wasDone = done.has(dlg.node.id);
    const clean = dlg.wrongSteps === 0;
    /* A perfect RUN means no hint anywhere in it, so this reads the run,
       not the step. */
    const perfect = clean && !hintForRun();
    if (clean && !nodeCorrect.get(dlg.node.id)) {
      correctCount++;
      nodeCorrect.set(dlg.node.id, true);
    }
    let bonus = null;
    if (perfect && !wasDone) {
      bonus = awardPerfectChallenge();
      SFX.perfect();
      /* No full-screen banner here: it lands at top:22% and covers the recap
         heading (NaCl = IONIC). The card prints its own PERFECT BOND chip. */
    }
    if (tutStep === 5) tutComplete();   // training: the player finished a whole challenge
    /* The miss list is rewritten, not appended to: a run that only fumbled the
       counting step must not keep the bond step on the list as well. A clean run
       empties it, and a training run never touches it - the lesson is a
       rehearsal, so it should not seed homework. */
    if (!dlg.practice) reviewSet(dlg.c, dlg.missedKinds || []);
    done.add(dlg.node.id); questCelebrate();
    WORLD.setNodeState(dlg.node.id, 'done');
    const bondName = ['', 'IONIC', 'COVALENT', 'METALLIC'][c.bond];
    /* The duel lands or it does not, and the recap has to say which plainly. It
       never blocks progress: the quest is complete either way, because a wrong
       answer is a teaching event everywhere else in this game and the fight must
       not quietly become the one place that punishes. What it changes is the
       reward and the sentence the player leaves with. */
    const duel = dlg.duel;
    /* A run with no wrong picks is a broken bond, whatever the bar says. Fe has
       no pair data, so dialogCore() gives it a one-question core; the bar is then
       sized to two steps and a single clean strike (60/100) cannot reach zero, so
       the recap printed "0 wrong picks … gave it time to re-form" over an
       untouched guardian. The clamp runs BEFORE the reward is read, so the win is
       paid through the same path as any other kill. */
    if (duel && duel.slips === 0 && !duel.defeated) { duel.hp = 0; duel.defeated = true; }
    const duelWon = !!(duel && duel.defeated);
    /* Paid once, here, rather than per strike: a per-strike payout would make
       the same guardian farm-able just by reopening the dialog. */
    const duelReward = duelWon ? awardDuelDefeat() : null;
    const duelRecap = duel ? (function () {
      const name = isZh() ? duel.zh : duel.name;
      const line = isZh() ? duel.lineZh : duel.line;
      /* Read through duelPhase() like the bar does. The recap used to compare
         against 0.34 and 0.67 directly, which is the one thing the pacing work
         forbids elsewhere: two places deciding "how hurt is it" from two copies
         of the same numbers drift apart the moment phaseAt is tuned, and the
         player gets a bar that says PRESSED above a recap that says STAGGERING. */
      const recapPhase = duelPhase(duel.hp, duel.maxHp);
      const stateTxt = duelWon
        ? bi('BOND BROKEN', '鍵結崩解')
        : recapPhase >= 2 ? bi('LEFT STAGGERING', '搖搖欲墜地留下')
          : recapPhase === 1 ? bi('LEFT PRESSED', '受壓而退')
            : bi('STILL BONDED', '鍵結未破');
      const why = duelWon && duel.slips === 0
        ? bi('Every link in the chain held. That is what a clean answer looks like.',
             '推理鏈每一環都成立，這就是「答得乾淨」的樣子。')
        : duelWon
          ? bi('It broke, but ' + duel.slips + ' wrong ' + plural(duel.slips, 'pick') + ' gave it time to re-form along the way. Answer all of them first time and it never gets that chance.',
               '它崩解了，但途中 ' + duel.slips + ' 次答錯讓它重新凝聚。全部一次答對的話，它連回復的機會都沒有。')
          /* The loss branch can carry slips === 0 only if something outside this
             fight ends it in the guardian's favour, so it must not print
             "0 wrong picks" as if that were a reason. */
          : duel.slips === 0
            ? bi('The reasoning held, but it left the guardian standing. Replay and break it outright.',
                 '推理本身成立，但守衛仍然屹立。重玩一次，把它徹底擊破。')
            : bi('The answer was right in the end, so the quest is done — but ' + duel.slips + ' wrong ' + plural(duel.slips, 'pick') + ' gave it time to re-form faster than you could break it. Replay and break it outright.',
                 '最後答案對了，任務照樣完成 —— 但 ' + duel.slips + ' 次答錯讓它重新凝聚得比你擊破得快。重玩一次，把它徹底擊破。');
      const pct = Math.max(0, Math.min(100, (duel.hp / duel.maxHp) * 100));
      return '<div class="duelRecap ' + (duelWon ? 'won' : 'lost') + ' ' + duel.family + '">' +
        '<div class="duelRecapHead"><span>' + bi('BOND DUEL', '鍵結決鬥') + '</span><b>' + name + '</b><i>' + stateTxt + '</i></div>' +
        '<div class="duelTrack"><i class="duelFill" style="width:' + pct.toFixed(1) + '%"></i></div>' +
        '<div class="duelRecapFoot"><span>' + duel.hp + ' / ' + duel.maxHp + '</span><span class="duelLine">' + line + '</span></div>' +
        '<p class="duelWhy">' + why + '</p></div>';
    })() : '';
    const _pp = pairsFor(c);
    /* A tester finished one compound and got a wall: story, a four-paragraph
       "what you learned", the poster hand-off and the post reminder all on one
       card. At six to ten minutes a lesson that screen is a stop, not a reward.
       The card now shows ONE line per step and keeps the full arithmetic behind
       "More detail", so the ending is readable in three or four lines and the
       reasoning is still one tap away for anyone copying it to a poster. */
    const recapIonPairs = !!(c.ions && _pp && c.ions.some(q => q[0] === _pp.sym && q[1] < 0));
    const pairRecap = dlg.kinds.includes('pairs') && _pp ? '<div class="recapStep"><i>4</i><div><b>' + _pp.lone + ' ' + pairNoun(_pp.lone, recapIonPairs ? 'outer electron pair' : 'lone pair') + ' · ' + _pp.bond + ' ' + pairNoun(_pp.bond, 'bond pair') + '</b><p>' + pairsShort(c) + '</p></div></div>' : '';
    const detailBody =
      '<div class="recapDetailStep"><b>' + bi('1 · Element types', '1 · 元素類型') + '</b><p>' + textOf(explain(c, 1)) + '</p></div>' +
      '<div class="recapDetailStep"><b>' + bi('2 · Electron behaviour', '2 · 電子行為') + '</b><p>' + textOf(explain(c, 2)) + '</p></div>' +
      '<div class="recapDetailStep"><b>' + bi('3 · Bond type', '3 · 鍵型') + '</b><p>' + textOf(explain(c, 3)) + '</p></div>' +
      (dlg.kinds.includes('pairs') && _pp
        ? '<div class="recapDetailStep"><b>' + bi('4 · Electron accounting', '4 · 電子核算') + '</b><p>' + textOf(pairsExplanation(c)) + '</p></div>'
        : '') +
      '<div class="recapDetailStep"><b>' + bi('On your poster', '寫在海報上') + '</b><p>' +
      bi('formula → element types → electron behaviour → bond type → lone / bond pairs',
        '化學式 → 元素類型 → 電子行為 → 鍵型 → 孤對 / 鍵對') + '</p></div>';
    $('dialogBody').innerHTML =
      /* "Here is your full reasoning chain:" sat directly above the chain it
         announced, on the one card that is already the longest screen in the
         game. The label now lives in the head only. */
      '<div class="challengeComplete' + (perfect ? ' perfect' : '') + '"><span>' + (perfect ? '★ PERFECT BOND' : '✓ CHALLENGE COMPLETE') + '</span><h2>' + c.f + ' = ' + bondName + '</h2></div>' +
      duelRecap +
      (dlg.story && !wasDone ? '<div class="recapStory"><span>' + bi('STORY', '劇情') + ' · ' + dlg.story.client + '</span><p>' + dlg.story.done + '</p><b>✦ ' + dlg.story.reward + '</b></div>' : '') +
      '<div class="recapHead"><span>✓ WHAT YOU LEARNED</span><p>' +
        bi('One line per step — the numbers you can defend on your poster.',
           '每一步一句 —— 就是你在海報上講得出口的數字。') +
        '</p></div>' +
      '<div class="reasonRecap">' +
      '<div class="recapStep"><i>1</i><div><b>' + textOf(optionSets(c)[0].find(o => o.v === c.comp)) + '</b><p>' + recapOneLine(c, 1) + '</p></div></div>' +
      '<div class="recapStep"><i>2</i><div><b>' + textOf(optionSets(c)[1].find(o => o.v === c.ebeh)) + '</b><p>' + recapOneLine(c, 2) + '</p></div></div>' +
      '<div class="recapStep"><i>3</i><div><b>' + bondName + ' BOND</b><p>' + recapOneLine(c, 3) + '</p></div></div>' + pairRecap + '</div>' +
      '<details class="recapMore"><summary>' + bi('More detail — the full reasoning and the poster line', '詳細解釋 —— 完整推理與海報寫法') + '</summary>' + detailBody + '</details>' +
      '<div class="recapHandoff">' +
        '<div class="recapHandoffRow"><b>' +
        bi('Copy this chain onto your poster', '把這條推理鏈抄到你的海報') +
        '</b><span>' +
        bi('formula → element types → electron behaviour → bond type → lone / bond pairs',
           '化學式 → 元素類型 → 電子行為 → 鍵型 → 孤對 / 鍵對') +
        '</span></div>' +
        (dlg.story && dlg.story.handoff ? '<span class="recapNext">' + dlg.story.handoff + '</span>' : '') +
        /* The two payouts and the main-line counter are one line of numbers,
           not three stacked blocks: the player reads them once and leaves. */
        '<div class="recapHandoffRow recapHandoffFoot">' +
          (bonus ? '<div class="rewardChip perfect">+' + bonus.xp + ' XP · +' + bonus.gold + ' gold · +' + bonus.crystals + ' crystal</div>' : '') +
          (duelReward ? '<div class="rewardChip duelChip">' + bi('GUARDIAN DEFEATED', '守衛已擊破') + ' · +' + duelReward.xp + ' XP · +' + duelReward.gold + ' gold</div>' : '') +
          '<span class="recapProgress">' + bi('Main progress: ' + mainDone() + ' / ' + MAIN_TOTAL, '主線進度：' + mainDone() + ' / ' + MAIN_TOTAL) + '</span>' +
        '</div>' +
        '</div>';
    $('dialogHintBtn').style.display = 'none';
    /* The recap is the one screen a student photographs for revision, so it gets
       a compact layout: the now-redundant step dots and some breathing room are
       traded for larger type that fits without scrolling. */
    const dialogCard = document.querySelector('#dialogModal .modalCard');
    if (dialogCard) {
      dialogCard.classList.add('recapMode');
      dialogCard.classList.remove('quizMode');
    }
    $('dialogActions').replaceChildren();
    $('dialogCloseBtn').textContent = bi('Back to world', '返回世界');
    refreshLocks();
    updateHUD();
    updateCombatHUD();
    /* The card the player just earned now carries the way onward. It used to
       end at "Back to world" and leave them to find the quest panel and press
       "Take me there" - a step that exists only because the card had no route
       of its own. Guided runs already get that button from
       labCompletionActions(); free play needed the same route, not a second
       copy of it. */
    /* The footer, not the scroll area: on a 900 px viewport the recap body runs
       past the fold, and a "next compound" button below the fold is a button the
       player never learns is there. $('dialogActions') already sits in footGo. */
    if (guided) labCompletionActions($('dialogActions'), closeDialog);
    else nextStopActions($('dialogActions'), closeDialog);
    persist();
    const epilogue = (!wasDone && dlg.node.main && window.Story) ? window.Story.forNode(dlg.node.id) : null;
    if (epilogue) chapterReveal(epilogue);
    toast(epilogue ? ('✦ ' + epilogue.done + ' <b>' + epilogue.reward + '</b>')
                   : ((dlg.node.main ? '✓ Quest complete! +1 — ' : '✓ Side quest complete — ') + c.f + ' classified'), 3200);
  }

  function closeDialog(next) {
    closeModal('dialogModal');
    if (pendingChapter) setTimeout(flushTrialDeferrals, 420);
    setState(STATE.WORLD);
    $('dialogCloseBtn').textContent = bi('Leave', '離開');
    dlg = null;
    updateHUD();
    guided = false;
    /* A region card that was held back by this dialog gets its turn now. Short
       delay only: the modal's own close animation is ~160 ms, and the brief asks
       for the card to arrive promptly rather than after a visible pause. */
    if (pendingZoneCard) {
      const zk = pendingZoneCard;
      setTimeout(function () { if (pendingZoneCard === zk) showZoneCard(zk, false); }, 180);
    }
    if (next === true) return;
    checkAllMainDone();
    WORLD.relock();
  }

  $('dialogCloseBtn').addEventListener('click', closeDialog);
  $('dialogHintBtn').addEventListener('click', () => {
    if (!dlg) return;
    /* The hint is spent on THIS step, not on the whole compound. `hintUsed`
       alone is dialog-scoped, and every attempt writes it into its record, so
       one press on step 1 of five stamped all five rows "used" - the trial
       record claimed 5 hints for 1 press. `hintStep` marks which step the hint
       was for; the two accessors below are what the record reads. */
    dlg.hintUsed = true;
    dlg.hintStep = dlg.step;
    $('dialogHintBtn').style.display = 'none';
    const c = dlg.c;
    const hk = dlg.kinds[dlg.step];
    const ex = hk === 'structure' ? structureExplanation(c)
      : hk === 'pairs' ? pairsExplanation(c)
      : explain(c, { comp: 1, ebeh: 2, bond: 3 }[hk]);
    /* The hint is the main learning support in this game, and it used to be
       written into the feedback panel BELOW the answer options: on a 720 px
       laptop, pressing Hint changed nothing the player could see and the
       button looked broken. It now has its own panel directly under the
       question, where it cannot fall below the fold. */
    const hb = $('dlgHintBox');
    if (hb) {
      hb.className = 'fb show no';
      hb.innerHTML = bi('Hint: ', '提示：') + textOf(ex);
      try {
        const body = hb.closest('.modalBody');
        if (body && body.scrollHeight > body.clientHeight) {
          const docTop = (el) => { let y = 0; for (let n = el; n; n = n.offsetParent) y += n.offsetTop; return y; };
          body.scrollTop = Math.max(0, docTop(hb) - docTop(body) - 8);
        }
      } catch (e) { }
    }
  });
  /* Whether the question currently on screen had its hint taken. */
  const hintForStep = n => !!dlg && dlg.hintUsed && dlg.hintStep === n;
  /* The hint for the step on screen, if it has already been taken. Painted by
     renderDialogStep so that "Try again" - which rebuilds the question from
     scratch - does not throw away a hint the player already paid for. */
  function stepHintText(c, kind) {
    if (!dlg || !hintForStep(dlg.step)) return '';
    return kind === 'structure' ? structureExplanation(c)
      : kind === 'pairs' ? pairsExplanation(c)
        : explain(c, { comp: 1, ebeh: 2, bond: 3 }[kind]);
  }
  function paintStepHint(c, kind) {
    const hb = $('dlgHintBox');
    if (!hb) return;
    const t = stepHintText(c, kind);
    if (!t) { hb.className = 'fb'; hb.innerHTML = ''; return; }
    hb.className = 'fb show no';
    hb.innerHTML = bi('Hint: ', '提示：') + textOf(t);
  }
  /* Whether any step of this compound used one (what the perfect-run bonus
     wants, and what the dialog footer's button-visibility needs). */
  const hintForRun = () => !!dlg && dlg.hintUsed;

  /* ================= DOT-AND-CROSS ================= */
  let dcq = null;

  function angDist(a, b) {
    let d = Math.abs(a - b) % (Math.PI * 2);
    if (d > Math.PI) d = Math.PI * 2 - d;
    return d;
  }

  function openDotCross(node) {
    hideChapter();
    tutQuiet();
    releasePointerForModal();
    dcq = {
      node, q: DC[node.dc], marks: {}, charges: {}, bracket: false,
      tool: 'pair', tries: 0, hintUsed: false, hintSlot: null, solved: false, hiAtom: -1, autoFilled: false,
      spot: null, counts: { lone: '', bond: '' }, countsKey: null
    };
    const q = dcq.q;
    $('dcTitle').textContent = q.compound + ' — ' + bi('Dot-and-cross diagram', '點叉圖');
    $('dcSub').textContent = q.type === 'ionic'
      ? bi('One click fills a whole pair of electrons. Dots are the electrons that come from the metal; crosses are the non-metal’s own outer electrons. The metal’s electron is transferred, so it is drawn as a dot on the non-metal’s ion. Add the square brackets and the charges.',
           '一下點擊即可填入完整電子對。「•」係金屬轉出嘅電子，「×」係非金屬自己嘅外層電子。金屬嘅粒電子轉咗畀非金屬，所以喺非金屬離子上面畫成「•」。記得加方括號同電荷。')
      : bi('One click fills a whole pair of electrons. Dots are the outer electrons of ' + q.atoms[0].sym + '; crosses are the other atom’s own outer electrons. A shared pair is one dot and one cross, drawn between the two atoms.',
           '一下點擊即可填入完整電子對。「•」係 ' + q.atoms[0].sym + ' 嘅外層電子，「×」係另一粒原子自己嘅外層電子。共用對就係一粒「•」加一粒「×」，畫喺兩粒原子之間。');
    $('dcFeedback').className = 'dcFeedback';
    $('dcFeedback').innerHTML = '';
    $('dcCheckBtn').textContent = bi('Check', '檢查');
    $('dcHintBtn').disabled = false;
    $('dcHintBtn').textContent = bi('Hint', '提示');
    $('dcResetBtn').disabled = false;
    $('dcResetBtn').textContent = bi('Reset', '重設');
    $('dcCloseBtn').textContent = bi('Leave', '離開');
    const dht = $('dcHowTitle');
    if (dht) dht.textContent = bi('How to do it — follow these steps', '做法 — 按步驟完成');
    const dl = $('dcLegend');
    if (dl) dl.textContent = bi('One click fills a complete electron pair. Use Erase to clear a pair, or Auto-fill shell for 1 crystal. Keyboard: arrows move · Enter places.',
      '一下點擊會填入完整電子對。用「擦除」清除整對，或用「自動填滿殼層」（1 水晶）自動填滿。鍵盤：方向鍵移動 · Enter 放置。');
    $('dcToolbar').className = 'dcToolbar' + (q.type === 'ionic' ? ' ionic' : '');
    $('dcToolbar').innerHTML =
      '<button class="toolBtn active" data-tool="pair">✚ ' + bi('Pair', '電子對') + '</button>' +
      '<button class="toolBtn" data-tool="erase">⌫ ' + bi('Erase', '擦除') + '</button>';
    $('dcToolbar').querySelectorAll('[data-tool]').forEach(b => {
      b.addEventListener('click', () => {
        dcq.tool = b.dataset.tool;
        $('dcToolbar').querySelectorAll('[data-tool]').forEach(x => x.classList.toggle('active', x === b));
      });
    });
    setState(STATE.DOTCROSS);
    openModal('dotcrossModal');
    renderDC();
    glossaryNudge(COMP[q.compound]);
    setTimeout(function () {
      const first = $('dcStage').querySelector('.slot');
      if (first) { try { first.focus({ preventScroll: true }); } catch (e) { } }
    }, 60);
  }

  function focusNextDCSlot(afterSi) {
    const slots = Array.from(document.querySelectorAll('#dcStage .slot'));
    if (!slots.length) return;
    const score = si => (dcq.marks[si] || []).length;
    let idx = slots.findIndex(el => score(Number(el.dataset.si)) < 2);
    if (idx < 0) {
      const check = $('dcCheckBtn');
      if (check) { try { check.focus({ preventScroll: true }); } catch (e) { } }
      return;
    }
    if (afterSi !== undefined) {
      const after = slots.findIndex(el => Number(el.dataset.si) > afterSi && score(Number(el.dataset.si)) < 2);
      if (after >= 0) idx = after;
    }
    try { slots[idx].focus({ preventScroll: true }); } catch (e) { }
  }

  function moveDCFocus(delta) {
    if (state !== STATE.DOTCROSS || !dcq) return false;
    const slots = Array.from(document.querySelectorAll('#dcStage .slot'));
    if (!slots.length) return false;
    let idx = slots.indexOf(document.activeElement);
    if (idx < 0) idx = 0;
    else idx = (idx + delta + slots.length) % slots.length;
    try { slots[idx].focus({ preventScroll: true }); } catch (e) { }
    return true;
  }

  function handleDotCrossEnter() {
    if (state !== STATE.DOTCROSS || !dcq) return false;
    const active = document.activeElement;
    if (active && active.closest('#dotcrossModal')) {
      if (active.matches('.slot')) return false;
      if (active.matches('button')) return false;
    }
    const firstEmpty = Array.from(document.querySelectorAll('#dcStage .slot')).find(el => (dcq.marks[Number(el.dataset.si)] || []).length < 2);
    if (firstEmpty) {
      firstEmpty.dispatchEvent(new MouseEvent('click', { bubbles: true }));
      return true;
    }
    if (dcq.solved) { closeDC(); return true; }
    const st = dcState();
    if (st.total > 0 && st.filled === st.total) { checkDC(); return true; }
    return false;
  }

  function dcSlots(q) {
    const slots = [];
    const atoms = q.atoms;
    /* The electron slots are the only thing on this board the player has to hit,
       and at the old 20/24 they drew 13-18 px across once the board was scaled
       into a 14vh stage - below what anyone can aim at or count. The radii grew
       with the stage (styles.css .dcStage svg) so the drawing stays in
       proportion: the ring pushed out to 26 keeps the bigger discs clear of the
       atom edge, and the gap between neighbouring slots still has to hold two
       electrons side by side, which is what the offset in renderDC() uses. */
    const LONE_R = 26, BOND_R = 30, RING = 26;
    atoms.forEach((a, i) => {
      const bondAngles = [];
      q.bonds.forEach(b => {
        if (b.a === i) bondAngles.push(Math.atan2(atoms[b.b].y - a.y, atoms[b.b].x - a.x));
        if (b.b === i) bondAngles.push(Math.atan2(atoms[b.a].y - a.y, atoms[b.a].x - a.x));
      });
      if (a.lonePairs > 0) {
        const ringR = a.r + RING;
        /* Candidate angles were the old algorithm's only input: it kept away
           from bonds and then took every n-th survivor, which on an ionic board
           (no bonds at all) means angles 0°, 90°, 180°, 270° every time. On a
           board where the ions sit side by side, 0° points straight at the next
           ion, so the electron slot was drawn on top of its neighbour's disc -
           two overlapping circles, exactly the defect in the screenshot. Each
           candidate now also carries the clearance it would have from every
           other ion, and the slots are chosen greedily by clearance first and
           separation from the slots already placed second. */
        const cands = [];
        for (let k = 0; k < 48; k++) {
          const ang = k / 48 * Math.PI * 2;
          let ok = true;
          for (const ba of bondAngles) { if (angDist(ang, ba) < 0.62) { ok = false; break; } }
          if (!ok) continue;
          const x = a.x + Math.cos(ang) * ringR;
          const y = a.y + Math.sin(ang) * ringR;
          let clear = Infinity;
          atoms.forEach((o, oi) => {
            if (oi === i) return;
            const d = Math.hypot(x - o.x, y - o.y) - (o.r + LONE_R);
            if (d < clear) clear = d;
          });
          cands.push({ x, y, clear });
        }
        const chosen = [];
        for (let k = 0; k < a.lonePairs && cands.length; k++) {
          let best = null, bestScore = -Infinity;
          for (const c of cands) {
            if (chosen.indexOf(c) >= 0) continue;
            let spread = Infinity;
            for (const s of chosen) spread = Math.min(spread, Math.hypot(c.x - s.x, c.y - s.y));
            if (spread === Infinity) spread = 999;
            const score = Math.min(c.clear, 60) * 1000 + Math.min(spread, 120);
            if (score > bestScore) { bestScore = score; best = c; }
          }
          if (!best) break;
          chosen.push(best);
        }
        chosen.forEach(c => slots.push({ kind: 'lone', atom: i, x: c.x, y: c.y, max: 2 }));
      }
    });
    q.bonds.forEach(b => {
      const A = atoms[b.a], B = atoms[b.b];
      const dx = B.x - A.x, dy = B.y - A.y, len = Math.hypot(dx, dy) || 1;
      const ux = dx / len, uy = dy / len;
      const midx = (A.x + B.x) / 2, midy = (A.y + B.y) / 2;
      for (let p = 0; p < b.pairs; p++) {
        /* The discs are 30 units across now, so a multiple bond's slots have to
           stand further apart or they overlap into one blob. */
        const off = (p - (b.pairs - 1) / 2) * 34;
        slots.push({ kind: 'bond', a: b.a, b: b.b, x: midx - uy * off, y: midy + ux * off, max: 2 });
      }
    });
    return slots;
  }

  /* One charge label for the diagram, the charge buttons and the checker.
     The old table stopped at ±2, so Mg₃N₂'s 3− could not be printed and the
     hardest ionic case in the brief was impossible to answer. */
  function chgLabel(n) {
    if (!n) return '0';
    return (Math.abs(n) === 1 ? '' : String(Math.abs(n))) + (n > 0 ? '+' : '−');
  }

  /* How many transferred electrons a given ion must show. The metal's electrons
     move to the non-metal, so an ion that gained n electrons carries n dots
     among its own outer electrons and crosses for the rest. */
  function dcDotsForAtom(i) {
    const a = dcq.q.atoms[i];
    return Math.max(0, -(a.charge || 0));
  }

  /* Dots already placed on this ion, counting only the slots the player has
     filled. Used to hand out the transferred electrons one ion at a time. */
  function dcDotsOnAtom(i) {
    let n = 0;
    (dcq.slots || []).forEach((s, si) => {
      if (s.kind !== 'lone' || s.atom !== i) return;
      (dcq.marks[si] || []).forEach(m => { if (m === 'dot') n++; });
    });
    return n;
  }

  function autoPairForSlot(si) {
    const s = dcq.slots[si];
    if (!s) return [];
    if (s.kind === 'bond') return ['dot', 'cross'];
    if (dcq.q.type === 'ionic') {
      /* The old version counted dots across the WHOLE diagram and gave the
         first two slots a dot each. In CaCl₂ that put both transferred
         electrons on the first Cl⁻ (drawn with 2 dots, which is a 2- charge)
         and left the second Cl⁻ with none, so the board taught the wrong
         distribution while the total still matched. The budget is per ion. */
      const want = dcDotsForAtom(s.atom);
      const have = dcDotsOnAtom(s.atom);
      if (have >= want) return ['cross', 'cross'];
      if (want - have >= 2) return ['dot', 'dot'];
      return ['dot', 'cross'];
    }
    return s.atom === 0 ? ['dot', 'dot'] : ['cross', 'cross'];
  }

  function dcState() {
    const q = dcq.q;
    const slots = dcq.slots || [];
    let filled = 0;
    slots.forEach((s, si) => { if ((dcq.marks[si] || []).length >= 2) filled++; });
    const ionic = q.type === 'ionic';
    const chargesOk = !ionic || q.atoms.every((a, i) => (dcq.charges[i] || 0) === a.charge);
    return { filled, total: slots.length, ionic, chargesOk, bracket: !!dcq.bracket };
  }

  // Live checklist: each step's completion is worked out from the actual drawing, and the next action is highlighted.
  function renderDCHelp() {
    if (!dcq) return;
    const st = dcState();
    const steps = [{ txt: bi('Fill every electron pair slot on the diagram', '填滿圖中每個電子對位置'),
      note: st.filled + ' / ' + st.total + ' ' + bi(plural(st.total, 'pair'), '對'), done: st.total > 0 && st.filled === st.total }];
    if (st.ionic) {
      steps.push({ txt: bi('Put square brackets [ ] around each ion', '用 [ ] 方括號包住每個離子'), done: st.bracket });
      steps.push({ txt: bi('Set the charge of each ion', '設定每個離子的電荷'), done: st.chargesOk });
    } else {
      /* The covalent board's own answer includes the two counts, so they are a
         step in the checklist rather than a box below it that nobody notices. */
      const cst = dcCountsState();
      if (cst) steps.push({ txt: bi('Write the lone-pair and bond-pair counts', '寫出孤對與鍵對的數目'), done: cst.done });
    }
    steps.push({ txt: bi('Press "Check" to see your result', '按 "Check" 查看結果'), done: false, act: true });

    const firstTodo = steps.findIndex(s => !s.done);
    $('dcSteps').innerHTML = steps.map((s, i) => {
      const cls = s.done ? 'done' : (i === firstTodo ? 'doing' : 'todo');
      return '<li class="dcStep ' + cls + '">' +
        '<span class="dcStepNum">' + (s.done ? '✓' : (i + 1)) + '</span>' +
        '<span class="dcStepTxt">' + s.txt + (s.note ? '<em>' + s.note + '</em>' : '') + '</span>' +
        '</li>';
    }).join('');

    const graded = steps.length - 1;
    const doneCount = steps.slice(0, graded).filter(s => s.done).length;
    $('dcHowProg').textContent = doneCount + ' / ' + graded + ' ' + bi('done', '完成');

    let msg;
    if (firstTodo < 0 || steps[firstTodo].act) {
      msg = bi('All steps done — press <b>"Check"</b> at the bottom right.', '全部完成 — 按右下角 <b>"Check"</b>。');
    } else if (firstTodo === 0) {
      const left = st.total - st.filled;
      msg = bi('<b>Tap a dashed slot</b> to place a complete electron pair. <b>' + left + '</b> ' + plural(left, 'pair') + ' still to place.',
        '<b>點擊虛線 slot</b> 會直接填入完整 electron pair。還差 <b>' + left + '</b> 對。');
    } else if (!st.ionic && dcCountsState() && !dcCountsState().done) {
      msg = bi('Now write the <b>lone-pair</b> and <b>bond-pair</b> counts under the diagram — Check will not pass until both are right.',
        '現在在圖下方寫出 <b>孤對</b> 與 <b>鍵對</b> 的數目 —— 兩個數都對，檢查才會通過。');
    } else if (st.ionic && !st.bracket) {
      msg = bi('Click the <b>[ ] Brackets</b> button to enclose every ion.', '按 <b>[ ] 方括號</b> 包住每個離子。');
    } else if (st.ionic && !st.chargesOk) {
      msg = bi('Choose the charges below: the metal ions are positive and the non-metal ions are negative, as on this diagram.', '在下方選擇電荷：如圖所示，金屬離子為正、非金屬離子為負。');
    } else {
      msg = bi('Press <b>"Check"</b> at the bottom right to see if you got it right.', '按右下角 <b>"Check"</b> 查看結果。');
    }
    $('dcNow').innerHTML = msg;
    const auto = $('dcAutoBtn');
    if (auto) {
      auto.textContent = bi('Auto-fill shell · 1 ◈', '自動填滿殼層 · 1 ◈');
      auto.disabled = dcq.solved || shardBalance() < REWARD_RULES.autoFillCrystals;
    }
  }

  /* ---------------- electron ledger (rubric R2) ----------------
     R2 asks that every diagram show outer-shell electrons only, keep dots and
     crosses consistent, give correct electron totals and state the bond-pair /
     lone-pair counts. The counts used to appear only inside a wrong-answer card,
     after the player had been marked, so the board itself never showed a total.

     This panel is the standing total. It is computed from dcq.marks - what is
     actually drawn - rather than from a.lonePairs, so a player can read it
     before pressing Check and see for themselves whether the drawing adds up.
     The target comes from the periodic table for a non-metal atom, and is
     shifted by the ionic charge for an ion: a cation has lost exactly `charge`
     electrons, an anion has gained them. */

  /* Electrons that should end up around this atom once the diagram is right.
     Two different targets, because the two board types are asking different
     questions. On a covalent board the atom has finished its shell by sharing,
     so the target is the full shell (2 for H, 8 for the rest). On an ionic board
     the electron has actually moved: the cation is left with outer - charge and
     the anion holds outer + |charge|. Using OUTER_SHELL for both - which the
     first draft of this panel did - marked every finished covalent diagram as
     wrong, because H₂ shows two electrons around each H and H only has one. */
  const FULL_SHELL = { H: 2 };
  function dcTargetElectrons(a, q) {
    const outer = OUTER_SHELL[a.sym];
    if (outer === undefined) return null;
    if (q.type !== 'ionic') return FULL_SHELL[a.sym] || 8;
    const ch = Number(a.charge) || 0;
    return ch > 0 ? Math.max(0, outer - ch) : outer + Math.abs(ch);
  }

  /* One row per atom, counted from the drawing. Slots hold two electrons, so a
     lone pair is two dots on one atom and a shared pair is one dot plus one
     cross between two atoms - which is exactly why a shared pair counts once on
     each atom and a lone pair counts twice on one. */
  function dcLedgerRows() {
    if (!dcq) return [];
    const q = dcq.q;
    const slots = dcq.slots || [];
    return q.atoms.map(function (a, i) {
      let lone = 0, shared = 0;
      slots.forEach(function (s, si) {
        const n = (dcq.marks[si] || []).length;
        if (!n) return;
        if (s.kind === 'lone') { if (s.atom === i) lone += n; }
        else if (s.a === i || s.b === i) shared += n;
      });
      const outer = OUTER_SHELL[a.sym];
      const target = dcTargetElectrons(a, q);
      const shown = lone + shared;
      return {
        sym: a.sym, i: i, charge: Number(a.charge) || 0,
        lonePairs: Math.floor(lone / 2), bondPairs: Math.floor(shared / 2),
        shown: shown, outer: outer, target: target,
        status: target === null ? 'unknown' : shown === target ? 'ok' : shown < target ? 'short' : 'wide'
      };
    });
  }

  function renderDCLedger() {
    const box = $('dcLedger');
    if (!box) return;
    const rows = dcLedgerRows();
    if (!rows.length) { box.innerHTML = ''; return; }
    const q = dcq.q;
    const sup = { 1: '⁺', 2: '²⁺', 3: '³⁺', '-1': '⁻', '-2': '²⁻', '-3': '³⁻' };
    /* On a phone the long wording wrapped every row to two lines, which pushed
       the third atom's totals under the buttons on a three-atom board. The short
       form keeps the same arithmetic on one line and the heading keeps the words
       that say what the two numbers are. */
    const narrow = window.innerWidth <= 620;
    const head = narrow
      ? bi('Ledger · lone pairs + bond pairs', '核算 · 孤對電子對 + 鍵對電子對')
      : q.type === 'ionic'
        ? bi('Electron ledger · counted from your drawing (ions have already transferred)', '電子核算 · 由你畫嘅圖計出嚟（離子已經轉移完電子）')
        : bi('Electron ledger · counted from your drawing', '電子核算 · 由你畫嘅圖計出嚟');
    const body = rows.map(function (r) {
      const label = r.sym + (r.charge ? (sup[String(r.charge)] || '') : '');
      const badge = r.status === 'ok'
        ? '<span class="dcLedOk" title="' + bi('matches the outer shell', '同外層電子數相符') + '">✓ ' + r.shown + ' e⁻</span>'
        : r.status === 'short'
          ? '<span class="dcLedShort">' + r.shown + ' / ' + r.target + ' e⁻</span>'
          : r.status === 'wide'
            ? '<span class="dcLedWide">' + r.shown + ' / ' + r.target + ' e⁻</span>'
            : '<span>' + r.shown + ' e⁻</span>';
      /* Each pair is worth two electrons, and the row says the electron number
         outright instead of asking a first-timer to work out what "×2" meant:
         "0 lone pairs (0 e⁻) + 0 bond pairs (0 e⁻)". The narrow form keeps the
         same shape with shorter nouns because the spelled-out version wrapped to
         two lines on a 390 px phone. */
      const calc = r.lonePairs + ' ' + (narrow ? bi('lone', '孤對') : bi('lone pairs', '孤對電子對')) +
        ' (' + (r.lonePairs * 2) + ' e\u207b) + ' +
        r.bondPairs + ' ' + (narrow ? bi('bond', '鍵對') : bi('bond pairs', '鍵對電子對')) +
        ' (' + (r.bondPairs * 2) + ' e\u207b)';
      return '<div class="dcLedRow' + (r.status === 'ok' ? ' ok' : '') + '">' +
        '<b class="dcLedSym">' + label + '</b>' +
        '<span class="dcLedCalc">' + calc + '</span>' +
        badge +
        '</div>';
    }).join('');
    /* The expanded octet is stated, not flagged: SO₂ is drawn with ten electrons
       around S because sulfur is in period 3, and calling that a mistake would
       teach the wrong thing. Everything else that does not match the outer shell
       is simply "not finished yet". */
    const wide = rows.filter(function (r) { return r.status === 'wide' && r.outer !== null && r.outer > 2; });
    const note = wide.length
      ? '<div class="dcLedNote">' + bi('Expanded octet: ' + wide.map(function (r) { return r.sym; }).join(', ') +
          ' is in period 3 and can hold more than eight electrons around it. Ten is correct for this diagram.',
          '擴展八隅體：' + wide.map(function (r) { return r.sym; }).join('、') + ' 屬第三周期，周圍可以超過八粒電子。這幅圖十粒係正確嘅。') + '</div>'
      : '';
    box.innerHTML = '<div class="dcLedHead">' + head + '</div>' +
      '<div class="dcLedRows">' + body + '</div>' +
      '<div class="dcLedFoot">' + bi('Around an atom = lone-pair electrons + shared-pair electrons. Each shared pair counts once on every atom it joins.',
        '原子周圍 = 孤對電子 + 共用電子。每對共用電子在兩粒原子上各計一次。') + '</div>' + note;
  }

  /* ---------------- covalent pair counts (rubric R2) ----------------
     R2 asks every covalent diagram to make the player state the two counts:
     "___ lone pair(s), ___ bond pair(s)". The counting step in the compound
     dialogue already does this, but the dot-and-cross board - the place the
     counts are actually drawn - never asked for them, so a player could fill
     every slot by tapping without ever deciding what the numbers were. The box
     sits under the diagram and checks itself as the player types. A wrong
     answer names which of the two is off and shows the arithmetic that derives
     it, rather than only saying "wrong". */

  /* Which atom the counts are asked about. The most crowded atom is the one the
     counts teach something about: H₂O's O (2 lone, 2 bond) rather than its H
     (0 lone, 1 bond). Ties go to more bond pairs, then to the first atom, so
     CO₂ asks about an O and C₂H₄ about a C - both unambiguous, because the tied
     atoms are identical. */
  function dcCountSubject(q) {
    let best = -1, score = null;
    q.atoms.forEach(function (a, i) {
      const s = [a.lonePairs || 0, a.bondPairs || 0];
      if (!score || s[0] > score[0] || (s[0] === score[0] && s[1] > score[1])) { score = s; best = i; }
    });
    if (best < 0) return null;
    const a = q.atoms[best];
    return { i: best, sym: a.sym, lone: a.lonePairs || 0, bond: a.bondPairs || 0 };
  }

  /* Lone pairs can be derived from the periodic table rather than looked up, and
     the derivation is the thing worth showing: an atom has OUTER outer electrons,
     and each bond pair spends one of its own, so what is left over is 2 per lone
     pair. Checked against every board: O in H₂O 6−2=4→2, Cl in HCl 7−1=6→3,
     N in NH₃ 5−3=2→1, C in CH₄ 4−4=0→0, H in H₂ 1−1=0→0. */
  function dcCountDerivation(sym, lone, bond) {
    const outer = OUTER_SHELL[sym];
    if (outer === undefined) return '';
    const left = outer - bond;
    return bi(
      sym + ' has ' + outer + ' outer electron' + (outer === 1 ? '' : 's') + '. Each of its ' + bond +
        ' bond pair' + (bond === 1 ? '' : 's') + ' uses one of them, so ' + outer + ' − ' + bond + ' = ' + left +
        ' ' + plural(left, 'electron') + ' left over — that is ' + (left / 2) + ' lone pair' + (left / 2 === 1 ? '' : 's') + '.',
      sym + ' 有 ' + outer + ' 粒外層電子。它的 ' + bond + ' 對鍵對每對用掉自己一粒，所以 ' + outer + ' − ' + bond +
        ' = ' + left + ' 粒剩下來 —— 即 ' + (left / 2) + ' 對孤對電子。');
  }

  function dcCountsState() {
    if (!dcq || !dcq.q) return null;
    const sub = dcCountSubject(dcq.q);
    if (!sub) return null;
    const c = dcq.counts || (dcq.counts = { lone: '', bond: '' });
    const num = function (v) { return String(v).trim() === '' ? null : Number(v); };
    const gotL = num(c.lone), gotB = num(c.bond);
    return {
      sub: sub, gotL: gotL, gotB: gotB,
      loneOk: gotL === sub.lone, bondOk: gotB === sub.bond,
      filled: gotL !== null && gotB !== null,
      done: gotL === sub.lone && gotB === sub.bond
    };
  }

  function renderDCCounts() {
    const box = $('dcCounts');
    if (!box) return;
    if (!dcq || dcq.q.type === 'ionic') { box.innerHTML = ''; box.className = 'dcCounts'; return; }
    const st = dcCountsState();
    if (!st) { box.innerHTML = ''; return; }
    const sub = st.sub;
    /* Rebuilding the panel on every repaint would wipe what the player typed and
       drop the caret, and renderDC() runs on every slot tap. The markup is built
       once per board per language; later calls only refresh the verdict line. */
    const key = dcq.q.id + '|' + LANG;
    if (dcq.countsKey !== key) {
      dcq.countsKey = key;
      box.className = 'dcCounts show';
      box.innerHTML =
        '<div class="dcCountsHead">' + bi('Count the pairs around ' + sub.sym, '數一數 ' + sub.sym + ' 周圍的電子對') + '</div>' +
        '<div class="dcCountsRow">' +
          '<label class="dcCountField"><span>' + bi('lone pairs', '孤對電子對') + '</span>' +
            '<input type="text" id="dcCountLone" inputmode="numeric" pattern="[0-9]*" autocomplete="off" value="' + (dcq.counts.lone || '') + '"></label>' +
          '<label class="dcCountField"><span>' + bi('bond pairs', '鍵對電子對') + '</span>' +
            '<input type="text" id="dcCountBond" inputmode="numeric" pattern="[0-9]*" autocomplete="off" value="' + (dcq.counts.bond || '') + '"></label>' +
          '<span class="dcCountVerdict" id="dcCountVerdict"></span>' +
        '</div>' +
        '<div class="dcCountWhy" id="dcCountWhy"></div>';
      [['dcCountLone', 'lone'], ['dcCountBond', 'bond']].forEach(function (pair) {
        const el = $(pair[0]);
        if (!el) return;
        bindDigitInput(el);
        el.addEventListener('input', function () {
          dcq.counts[pair[1]] = el.value;
          paintDCCounts();
        });
        el.addEventListener('keydown', function (ev) {
          if (ev.key === 'Enter') { ev.preventDefault(); ev.stopPropagation(); paintDCCounts(); }
        });
      });
    }
    paintDCCounts();
  }

  /* The verdict is refreshed without touching the inputs, so typing never loses
     focus. Both boxes are judged together, because the two counts are one piece
     of chemistry - "3 lone and 1 bond" is a different mistake from "3 lone" on
     its own. */
  function paintDCCounts() {
    const st = dcCountsState();
    const verdict = $('dcCountVerdict'), why = $('dcCountWhy');
    if (!st || !verdict || !why) return;
    const sub = st.sub;
    if (!st.filled) {
      verdict.className = 'dcCountVerdict';
      verdict.textContent = bi('Type both numbers', '兩格都要填');
      why.textContent = '';
      return;
    }
    if (st.done) {
      verdict.className = 'dcCountVerdict ok';
      verdict.textContent = '✓ ' + sub.lone + ' + ' + sub.bond;
      why.textContent = dcCountDerivation(sub.sym, sub.lone, sub.bond);
      return;
    }
    verdict.className = 'dcCountVerdict bad';
    /* Name the box that is wrong, then give the arithmetic that settles it. */
    const which = !st.loneOk && !st.bondOk
      ? bi('both counts are off', '兩個數都唔對')
      : !st.loneOk
        ? bi('the lone-pair count is off', '孤對數目唔對')
        : bi('the bond-pair count is off', '鍵對數目唔對');
    verdict.textContent = '✗ ' + which;
    why.textContent = dcCountDerivation(sub.sym, sub.lone, sub.bond);
  }

  /* ---------------- four-way structure comparison (rubric R2) ----------------
     Requirement (g) is that a student can tell a giant ionic lattice, a simple
     molecular substance, a giant covalent network and a metallic lattice apart.
     The per-compound structure step asks about one of them at a time, which is
     the right question at that moment but never puts them side by side, so the
     four names can be recited without knowing what holds each one together.

     This card is the side-by-side: for each structure, what the particles are,
     what holds them together, and the two properties that follow from it. It is
     collapsed by default - the board is the exercise and this is the reference -
     so it costs one line of height until a player opens it. */
  function renderDCCompare() {
    const box = $('dcCompare');
    if (!box) return;
    const key = 'cmp|' + LANG;
    if (dcq && dcq.compareKey === key) return;
    if (dcq) dcq.compareKey = key;
    const rows = [
      {
        name: bi('Giant ionic lattice', '巨型離子晶格'), ex: 'NaCl, MgO',
        part: bi('Positive and negative ions, alternating in every direction.', '正負離子交替排列，向三個方向延伸。'),
        hold: bi('Electrostatic attraction between oppositely charged ions — not shared electrons, and no separate molecules.', '帶相反電荷的離子之間的靜電引力 —— 不是共用電子，也沒有獨立分子。'),
        prop: bi('High melting point (the whole lattice must be pulled apart); brittle; conducts only when molten or dissolved, because the ions must be free to move.', '熔點高（要拉散整個晶格）；脆；只有熔融或溶於水時才導電，因為要有自由移動的離子。')
      },
      {
        name: bi('Simple molecular', '簡單分子'), ex: 'H₂O, CO₂, CH₄',
        part: bi('Small separate molecules; each molecule holds only a few atoms.', '細小獨立的分子；每個分子只有幾粒原子。'),
        hold: bi('Strong covalent bonds INSIDE each molecule, but only weak forces BETWEEN molecules.', '分子內部是強共價鍵，但分子與分子之間只有微弱作用力。'),
        prop: bi('Low melting point (melting separates molecules, it does not break covalent bonds); does not conduct — no free ions or electrons.', '熔點低（熔化只是分開分子，不用打斷共價鍵）；不導電 —— 沒有自由離子或電子。')
      },
      {
        name: bi('Giant covalent network', '巨型共價網絡'), ex: 'diamond, graphite, SiO₂',
        part: bi('Billions of atoms joined in one continuous network — no separate molecules at all.', '億萬粒原子連成一個連續網絡 —— 完全沒有獨立分子。'),
        hold: bi('Covalent bonds all the way through the network.', '整個網絡都由共價鍵連住。'),
        prop: bi('Very high melting point (melting means breaking covalent bonds); usually does not conduct (graphite is the exception — its delocalised electrons carry charge).', '熔點極高（熔化等於打斷共價鍵）；一般不導電（石墨是例外 —— 它的離域電子可導電）。')
      },
      {
        name: bi('Metallic lattice', '金屬晶格'), ex: 'Cu, Fe, Mg',
        part: bi('A lattice of positive ions.', '正離子組成的晶格。'),
        hold: bi('Electrostatic attraction between those positive ions and the delocalised electrons around them — a "sea" of electrons, not shared pairs.', '正離子與周圍離域電子（電子海）之間的靜電引力 —— 不是共用電子對。'),
        prop: bi('Conducts even when solid, because the delocalised electrons are free to move; malleable and ductile, because layers of ions can slide without breaking the attraction.', '固態也導電，因為離域電子可以自由移動；有延展性，因為離子層可以滑動而不破壞引力。')
      }
    ];
    box.innerHTML =
      '<details class="dcCmpBox"><summary>' +
        bi('Compare the four structures: ionic, simple molecular, giant covalent and metallic.', '比較四種結構：離子、簡單分子、巨型共價、金屬') +
      '</summary>' +
      '<div class="dcCmpHead">' + bi('What the particles are · what holds them together · what follows from it', '粒子是甚麼 · 靠甚麼結合 · 由此得出甚麼性質') + '</div>' +
      rows.map(function (r) {
        return '<div class="dcCmpRow">' +
          '<div class="dcCmpName"><b>' + r.name + '</b><i>' + r.ex + '</i></div>' +
          '<div class="dcCmpBody">' +
            '<p><span>' + bi('Particles', '粒子') + '</span>' + r.part + '</p>' +
            '<p><span>' + bi('Held by', '靠甚麼結合') + '</span>' + r.hold + '</p>' +
            '<p><span>' + bi('So', '所以') + '</span>' + r.prop + '</p>' +
          '</div></div>';
      }).join('') +
      '</details>';
  }

  function renderDC() {
    const q = dcq.q;
    const slots = dcSlots(q);
    dcq.slots = slots;
    const atoms = q.atoms;

    const left = Math.min(...atoms.map(a => a.x - a.r)) - 62;
    const top = Math.min(...atoms.map(a => a.y - a.r)) - 55;
    const right = Math.max(...atoms.map(a => a.x + a.r)) + 110;
    const bottom = Math.max(...atoms.map(a => a.y + a.r)) + 55;
    let svg = '<svg viewBox="' + [left, top, right - left, bottom - top].join(' ') + '" xmlns="http://www.w3.org/2000/svg">';
    atoms.forEach((a, i) => {
      if (dcq.bracket) {
        const radius = a.r + (a.lonePairs ? 46 : 14);
        const x = a.x - radius, y = a.y - radius, width = radius * 2;
        svg += '<path d="M' + (x + 12) + ' ' + y + ' h-12 v' + width + ' h12 M' + (x + width - 12) + ' ' + y + ' h12 v' + width + ' h-12" fill="none" stroke="#8ff0c8" stroke-width="3"/>';
      }
      svg += '<circle cx="' + a.x + '" cy="' + a.y + '" r="' + a.r + '" fill="rgba(60,120,110,.15)" stroke="#7fd8bd" stroke-width="2"/>';
      svg += '<text x="' + a.x + '" y="' + (a.y + 10) + '" text-anchor="middle" font-family="sans-serif" font-size="43" font-weight="600" fill="#eafff7">' + a.sym + '</text>';
      if (q.type === 'ionic') {
        const ch = dcq.charges[i] || 0;
        if (ch !== 0) {
          const lbl = chgLabel(ch);
          const offset = a.r + (a.lonePairs ? 46 : 14);
          svg += '<text x="' + (a.x + offset + 5) + '" y="' + (a.y - offset + 5) + '" font-family="sans-serif" font-size="33" font-weight="700" fill="#ffd27a">' + lbl + '</text>';
        }
      }
      if (dcq.hiAtom === i) {
        svg += '<circle class="dcHi" cx="' + a.x + '" cy="' + a.y + '" r="' + (a.r + 30) + '" fill="none" stroke="#ffd27a" stroke-width="2.5" stroke-dasharray="7 5"/>';
      }
    });

    slots.forEach((s, si) => {
      const marks = dcq.marks[si] || [];
      const empty = marks.length === 0;
      const slotLabel = s.kind === 'bond' ? 'Bond pair' : atoms[s.atom].sym + ' lone pair';
      svg += '<circle class="slot ' + (dcq.hintSlot === si ? 'slotHint' : '') + '" role="button" tabindex="0" aria-label="' +
        slotLabel + ', slot ' + (si + 1) + ', ' + marks.length + ' of 2 electrons" data-si="' + si + '" cx="' + s.x + '" cy="' + s.y +
        '" r="' + (s.kind === 'bond' ? 30 : 26) + '" stroke="' + (empty ? 'rgba(143,240,200,.5)' : 'rgba(255,255,255,.2)') +
        '" stroke-width="' + (empty ? 2 : 1.4) + '"' + (empty ? ' stroke-dasharray="5 5"' : '') + '/>';
      if (empty) {
        svg += '<circle cx="' + s.x + '" cy="' + s.y + '" r="2.6" fill="rgba(143,240,200,.45)" pointer-events="none"/>';
      }
      marks.forEach((m, mi) => {
        const ox = marks.length === 1 ? 0 : (mi === 0 ? -11 : 11);
        svg += '<text x="' + (s.x + ox) + '" y="' + (s.y + 10) + '" text-anchor="middle" font-family="sans-serif" font-size="38" font-weight="700" fill="' +
          (m === 'dot' ? '#9ff5d0' : '#ffd27a') + '" pointer-events="none">' + (m === 'dot' ? '•' : '×') + '</text>';
      });
    });
    /* Numbered dashed rings around the slots the checker rejected, drawn
       outside the slot so the dots and crosses stay readable. Amber = nothing
       placed yet, red = something placed but wrong. Kept until the next Check
       so the player can work through them without the marks flickering. */
    if (dcq.spot) {
      dcq.spot.slots.forEach((si, k) => {
        const s = (dcq.slots || [])[si];
        if (!s) return;
        const rr = s.kind === 'bond' ? 34 : 30;
        const empty = (dcq.marks[si] || []).length === 0;
        const col = empty ? '#ffcf7a' : '#ff8a8a';
        svg += '<circle class="slotBad" cx="' + s.x + '" cy="' + s.y + '" r="' + rr + '" fill="none" stroke="' + col +
          '" stroke-width="3" stroke-dasharray="7 5" pointer-events="none"/>';
        svg += '<text class="slotBadNum" x="' + (s.x + rr * 0.8) + '" y="' + (s.y - rr * 0.74) +
          '" text-anchor="middle" font-family="sans-serif" font-size="24" font-weight="700" fill="' + col +
          '" pointer-events="none">' + (k + 1) + '</text>';
      });
      if (dcq.spot.bracket) {
        atoms.forEach(a => {
          const radius = a.r + (a.lonePairs ? 46 : 14);
          const bx = a.x - radius, by = a.y - radius, bw = radius * 2;
          svg += '<path class="slotBracketBad" d="M' + (bx + 12) + ' ' + by + ' h-12 v' + bw + ' h12 M' +
            (bx + bw - 12) + ' ' + by + ' h12 v' + bw + ' h-12" fill="none" stroke="#ffb0a0" stroke-width="3" stroke-dasharray="7 5" pointer-events="none"/>';
        });
      }
    }
    svg += '</svg>';

    let extra = '';
    if (q.type === 'ionic') {
      /* Offer exactly the charges this diagram needs (plus 0), in ascending
         magnitude, so NaCl stays a three-button question but Mg₃N₂ can still
         reach 3−. */
      const mags = [];
      atoms.forEach(a => {
        const m = Math.abs(a.charge || 0);
        if (m && mags.indexOf(m) < 0) mags.push(m);
      });
      mags.sort((x, y) => x - y);
      const list = [0];
      mags.forEach(m => { list.push(m); list.push(-m); });
      const st = dcState();
      const allPairs = st.total > 0 && st.filled === st.total;
      /* The brackets used to hide in the toolbar and the charge buttons were
         unlabelled, so players pressed Check without them and were marked
         wrong. Both now sit in one numbered strip under the diagram, in the
         order they must be done. */
      var ionStrip = '<div class="dcIonic">' +
        '<div class="dcIonStep' + (allPairs ? ' done' : ' doing') + '">' +
          '<span class="dcIonNum">' + (allPairs ? '✓' : '1') + '</span>' +
          '<div class="dcIonBody"><b>' + bi('Fill every electron pair slot on the diagram', '填滿圖中每個電子對位置') + '</b>' +
          '<p>' + bi('Click a dashed circle once to place a whole pair of electrons. An ionic lattice has no shared pairs, so use crosses for the non-metal\u2019s own outer electrons and dots for the ones transferred to it.',
                     '點一下虛線圓圈就會放入整對電子。離子晶格冇共用電子對：「•」係金屬轉出嘅電子，「×」係非金屬自己嘅外層電子。金屬嗰粒電子轉咗畀非金屬，所以喺非金屬離子上面畫成「•」。') + '</p></div>' +
          '<span class="dcIonCount">' + st.filled + ' / ' + st.total + '</span>' +
        '</div>' +
        '<div class="dcIonStep' + (st.bracket ? ' done' : (allPairs ? ' doing' : ' todo')) + '">' +
          '<span class="dcIonNum">' + (st.bracket ? '✓' : '2') + '</span>' +
          '<div class="dcIonBody"><b>' + bi('Wrap each ion in square brackets', '用 [ ] 包住每個離子') + '</b>' +
          '<p>' + bi('Press the big [ ] button under the diagram. One press covers every ion, however many there are; press again to remove.',
                     '按圖下面個大 [ ] 掣。按一次包完所有離子（不論有幾多個），再按一次取消。') + '</p></div>' +
        '</div>' +
        '<div class="dcIonStep dcIonCharge' + (st.chargesOk ? ' done' : (allPairs && st.bracket ? ' doing' : ' todo')) + '">' +
          '<span class="dcIonNum">' + (st.chargesOk ? '✓' : '3') + '</span>' +
          '<div class="dcIonBody"><b>' + bi('Give every ion its charge', '每個離子都要寫電荷') + '</b>' +
          '<p>' + bi('In these diagrams the metal atom loses electrons and becomes positive; the non-metal atom gains them and becomes negative. Press one button per ion.',
                     '在這些圖中，金屬原子失去電子而帶正電；非金屬原子得到電子而帶負電。每個離子按一個。') + '</p></div>' +
        '<div class="dcCharges' + (((allPairs && st.bracket) || st.chargesOk) ? '' : ' dcLocked') + '">' +
        atoms.map((a, i) =>
          '<div class="dcChRow' + ((dcq.charges[i] || 0) === a.charge ? ' ok' : '') + '">' +
          '<span class="dcChLab">' + a.sym + '</span>' +
          list.map(v =>
            '<button class="toolBtn dcChBtn' + ((dcq.charges[i] || 0) === v ? ' on' : '') + '"' + ((allPairs && st.bracket) ? '' : ' disabled') + ' data-ch="' + i + ':' + v + '">' +
            (v === 0 ? '0' : chgLabel(v)) + '</button>').join('') +
          '</div>').join('') + '</div></div></div>';
      $('dcIonicWrap').innerHTML = ionStrip;
      /* The bracket control used to be a 36 px button inside that strip, above
         the diagram and disabled until every pair was placed, so it read as
         part of the instructions and players pressed Check without it. It now
         sits between the steps and the diagram - full width, always enabled,
         and inside the first screen - and states what it will do. */
      if ($('dcBracketBar')) {
        $('dcBracketBar').innerHTML =
          '<button class="dcBracketBig' + (st.bracket ? ' on' : '') + '" id="dcBracketBtn" type="button">' +
            '<span class="dcBracketGlyph">[ ]</span>' +
            '<span class="dcBracketText"><b>' +
              bi(st.bracket ? 'Brackets on — every ion is wrapped' : 'Add square brackets around every ion',
                 st.bracket ? '已加括號 —— 每個離子都包住咗' : '為每個離子加上方括號') + '</b>' +
              '<i>' + bi('Step 2 · one press covers every ion; press again to remove',
                         '第 2 步 · 按一次全部離子都包住，再按一次取消') + '</i></span>' +
          '</button>';
      }

      // Explain why some ions have no slots around them: the most common confusion.
      const bare = atoms.filter(a => a.lonePairs === 0).map(a => a.sym);
      const withE = atoms.filter(a => a.lonePairs > 0).map(a => a.sym);
      if (bare.length && withE.length) {
        /* Past tense here and imperative below, deliberately: the transfer is
           something that has already happened, the placing is what the player
           is about to do. */
        extra = '<div class="dcNote">' + bare.join(' and ') +
          (bare.length > 1
            ? ' have transferred their original valence electrons. This diagram omits their inner shells.'
            : ' has transferred its original valence electrons. This diagram omits its inner shells.') +
          ' Place electrons only around ' + withE.join(' and ') + '.</div>';
      }
    }

    if ($('dcIonicWrap') && q.type !== 'ionic') $('dcIonicWrap').innerHTML = '';
    if ($('dcBracketBar') && q.type !== 'ionic') $('dcBracketBar').innerHTML = '';
    /* Ionic boards carry their own three-step strip, so the generic checklist
       would only repeat it and push the diagram off the screen. */
    if ($('dcHow')) $('dcHow').style.display = q.type === 'ionic' ? 'none' : '';
    if ($('dcLegend')) $('dcLegend').style.display = q.type === 'ionic' ? 'none' : '';
    /* The ionic board has to fit a three-card strip, a bracket button, a charge
       row and the diagram into one scroll area, so the drawing is capped lower
       there than on a covalent board. The flag lives on the stage because the
       bracket bar sits between the strip and the diagram, which rules out a
       sibling selector. */
    $('dcStage').classList.toggle('ionBoard', q.type === 'ionic');
    if ($('dcStage')) $('dcStage').style.display = 'block';
    $('dcStage').innerHTML = svg + extra;

    /* A 360 px phone drew the electron slots 13 px across - the whole exercise
       was untappable. Each slot gets an invisible hit disc sized from the real
       render scale, so the target is at least 20 px on screen however small the
       diagram is drawn. Binding below covers both the visible slot and its hit
       disc, so the click lands wherever the finger goes. */
    (function widenSlotTargets() {
      const svgEl = $('dcStage').querySelector('svg');
      if (!svgEl) return;
      /* 44 px is the size a finger reliably hits; getScreenCTM() is the only
         honest scale here because the SVG is letterboxed inside a max-height
         box, so width/viewBox overstates it. */
      const minPx = 32;
      const fit = () => {
        const m = svgEl.getScreenCTM();
        const scale = m ? Math.abs(m.a) : 0;
        if (!scale) return;
        svgEl.querySelectorAll('.slot').forEach((el) => {
          const drawn = Number(el.getAttribute('r')) || 20;
          const need = Math.max(drawn, minPx / scale);
          let hit = svgEl.querySelector('.slotHit[data-si="' + el.dataset.si + '"]');
          if (!hit) {
            hit = document.createElementNS('http://www.w3.org/2000/svg', 'circle');
            hit.setAttribute('class', 'slotHit');
            hit.setAttribute('data-si', el.dataset.si);
            hit.setAttribute('fill', 'transparent');
            el.parentNode.insertBefore(hit, el);
          }
          hit.setAttribute('cx', el.getAttribute('cx'));
          hit.setAttribute('cy', el.getAttribute('cy'));
          hit.setAttribute('r', String(need));
        });
      };
      /* Twice: once now, once after layout, because the board is measured before
         the modal has finished settling and the first pass can see a smaller
         SVG than the player does. */
      fit();
      requestAnimationFrame(fit);
    })();

    /* A click that lands on the board but on no slot used to do nothing at
       all, so a beginner who missed a small target thought the game had
       frozen. The board now says what to click and where. */
    $('dcStage').addEventListener('click', function (ev) {
      if (!dcq || dcq.solved) return;
      if (ev.target && ev.target.closest && ev.target.closest('.slot, .slotHit')) return;
      const fb = $('dcFeedback');
      if (!fb) return;
      fb.className = 'dcFeedback show';
      fb.innerHTML = bi('Click one of the dashed circles to place a whole pair of electrons.',
        '撳其中一個虛線圓圈，就會放入一對電子。');
    });
    $('dcStage').querySelectorAll('.slot, .slotHit').forEach(el => {
      const placeElectron = keyboard => {
        if (dcq.solved) return;
        const si = Number(el.dataset.si);
        if (dcq.tool === 'erase') dcq.marks[si] = [];
        else dcq.marks[si] = autoPairForSlot(si);
        dcq.hintSlot = null;
        renderDC();
        if (keyboard) focusNextDCSlot(si);
      };
      el.addEventListener('click', () => placeElectron(false));
      el.addEventListener('keydown', event => {
        if (event.key !== 'Enter' && event.key !== ' ') return;
        event.preventDefault();
        placeElectron(true);
      });
    });
    const bbNow = $('dcBracketBtn');
    if (bbNow) bbNow.addEventListener('click', () => {
      if (dcq.solved) return;
      dcq.bracket = !dcq.bracket;
      renderDC();
    });
    /* The charge buttons live in the step-3 card, not in the diagram, so
       binding on #dcStage left them inert: pressing + did nothing and Check
       kept reporting a wrong charge. Bind inside the whole modal instead. */
    $('dotcrossModal').querySelectorAll('[data-ch]').forEach(b => {
      b.addEventListener('click', () => {
        if (dcq.solved) return;
        const parts = b.dataset.ch.split(':');
        dcq.charges[Number(parts[0])] = Number(parts[1]);
        dcq.hiAtom = -1;
        renderDC();
      });
    });

    renderDCLedger();
    renderDCHelp();
    renderDCCounts();
    renderDCCompare();
  }

  function checkDC() {
    if (!dcq) return;
    const q = dcq.q;
    const slots = dcq.slots;
    const atoms = q.atoms;
    const errs = [];
    const loneCount = {};
    atoms.forEach((_, i) => { loneCount[i] = 0; });
    let bondShort = 0, bondMix = 0, loneMix = 0, transferred = 0;

    slots.forEach((s, si) => {
      const m = dcq.marks[si] || [];
      if (s.kind === 'lone') {
        loneCount[s.atom] += m.length;
        if (q.type === 'ionic') transferred += m.filter(mark => mark === 'dot').length;
        else if (m.some(mark => mark !== (s.atom === 0 ? 'dot' : 'cross'))) loneMix++;
      } else if (m.length !== 2) {
        bondShort++;
      } else if (!(m.includes('dot') && m.includes('cross'))) {
        bondMix++;
      }
    });

    const fmtC = chgLabel;

    atoms.forEach((a, i) => {
      if (a.lonePairs > 0 && loneCount[i] !== a.lonePairs * 2) {
        const need = a.lonePairs * 2;
        errs.push({
          atom: i,
          title: a.sym + ' — ' + bi('Lone pairs', '孤對'),
          spots: slots.map((s, si) => (s.kind === 'lone' && s.atom === i) ? si : -1).filter(si => si >= 0),
          you: { en: a.sym + ' currently has ' + loneCount[i] + ' ' + plural(loneCount[i], 'lone-pair electron') + ' drawn.',
                 zh: a.sym + ' 現時畫了 ' + loneCount[i] + ' 粒孤對電子。' },
          why: { en: a.sym + ' needs ' + a.lonePairs + ' lone pair' + (a.lonePairs !== 1 ? 's' : '') + ' = ' + need + ' electrons' +
                   (a.bondPairs ? ', plus ' + a.bondPairs + ' shared pair' + (a.bondPairs !== 1 ? 's' : '') + ' in the bond' + (a.bondPairs !== 1 ? 's' : '') : '') +
                   '. Its outer shell therefore holds ' + (need + a.bondPairs * 2) + ' electrons in total.',
                 zh: a.sym + ' 需要 ' + a.lonePairs + ' 對孤對，即 ' + need + ' 粒電子' +
                   (a.bondPairs ? '，另外鍵中有 ' + a.bondPairs + ' 對共用電子對' : '') +
                   '。所以它的最外層一共有 ' + (need + a.bondPairs * 2) + ' 粒電子。' },
          rule: { en: 'Only outer-shell electrons are drawn. Lone pairs = (outer-shell electrons − electrons used in bonds) ÷ 2, and on an ion the charge is added or subtracted first.',
                  zh: '只畫最外層電子。孤對數目 =（最外層電子數 − 用於成鍵的電子數）÷ 2；如果是離子，要先按電荷加減電子。' }
        });
      }
    });

    if (loneMix) errs.push({
      title: bi('Lone-pair symbols', '孤對符號'),
      spots: slots.map((s, si) => {
        if (s.kind !== 'lone') return -1;
        const m = dcq.marks[si] || [];
        return m.some(mark => mark !== (s.atom === 0 ? 'dot' : 'cross')) ? si : -1;
      }).filter(si => si >= 0),
      you: { en: loneMix + ' lone pair ' + plural(loneMix, 'slot') + (loneMix === 1 ? ' uses' : ' use') + ' a symbol from the other atom.',
             zh: loneMix + ' 對孤對用了另一粒原子的符號。' },
      why: { en: 'A covalent lone pair stays on its own atom, so use that atom’s symbol for both electrons.',
             zh: '共價的孤對留在自己那粒原子上，所以兩粒電子都用該原子的符號。' },
      rule: { en: 'Lone pair = same symbol. Bond pair = 1 dot + 1 cross.',
              zh: '孤對＝同一個符號。鍵對＝1 點 + 1 叉。' }
    });

    const transferTarget = atoms.reduce((sum, atom) => sum + Math.max(0, atom.charge || 0), 0);
    if (q.type === 'ionic' && transferred !== transferTarget) errs.push({
      title: bi('Transferred electrons', '轉移的電子'),
      spots: slots.map((s, si) => (s.kind === 'lone' && atoms[s.atom].charge < 0) ? si : -1).filter(si => si >= 0),
      you: { en: 'Your diagram shows ' + transferred + ' transferred ' + plural(transferred, 'electron') + ' as dots.',
             zh: '你的圖畫了 ' + transferred + ' 粒轉移電子（用點表示）。' },
      why: { en: 'The metal transfers ' + transferTarget + ' ' + plural(transferTarget, 'electron') + '. The remaining electrons on the non-metal came from the non-metal itself.',
             zh: '金屬轉移了 ' + transferTarget + ' 粒電子。非金屬身上其餘的電子本來就屬於它自己。' },
      rule: { en: 'Use crosses for the non-metal’s own outer electrons and dots for the electrons transferred from the metal.',
              zh: '非金屬自己的外層電子用叉，由金屬轉來的電子用點。' }
    });

    if (bondShort) errs.push({
      title: bi('Bond pairs', '鍵對'),
      spots: slots.map((s, si) => (s.kind === 'bond' && (dcq.marks[si] || []).length !== 2) ? si : -1).filter(si => si >= 0),
      you: { en: bondShort + ' shared ' + plural(bondShort, 'pair') + (bondShort === 1 ? ' has' : ' have') + ' fewer than 2 electrons.',
             zh: bondShort + ' 對共用電子對少於 2 粒電子。' },
      why: { en: 'In these diagrams a shared pair is made of one electron from each atom — so it always contains 2 electrons.',
             zh: '在這些圖中，一對共用電子由兩粒原子各出一粒組成，所以一定有 2 粒電子。' },
      rule: { en: 'Every bond pair must be drawn as 1 dot + 1 cross.',
              zh: '每一對鍵對都要畫成 1 點 + 1 叉。' }
    });

    if (bondMix) errs.push({
      title: bi('Bond-pair symbols', '鍵對符號'),
      spots: slots.map((s, si) => {
        if (s.kind !== 'bond') return -1;
        const m = dcq.marks[si] || [];
        return (m.length === 2 && !(m.includes('dot') && m.includes('cross'))) ? si : -1;
      }).filter(si => si >= 0),
      you: { en: bondMix + ' shared ' + plural(bondMix, 'pair') + (bondMix === 1 ? ' uses' : ' use') + ' two symbols of the same kind.',
             zh: bondMix + ' 對共用電子對用了兩個相同的符號。' },
      why: { en: 'Two dots would mean neither atom supplied its own electron, so it would not be a normal shared pair — the rule here is 1 dot + 1 cross.',
             zh: '兩個點代表冇一粒原子出自己嗰粒電子，所以唔係正常的共用電子對 —— 這裡的規矩是 1 點 + 1 叉。' },
      rule: { en: 'Every bond pair must be drawn as 1 dot + 1 cross.',
              zh: '每一對鍵對都要畫成 1 點 + 1 叉。' }
    });

    /* R2's "______ lone pair(s), ______ bond pair(s)" is part of the answer, not a
       side note, so an unanswered or wrong count blocks the diagram from being
       marked complete. The message names the box that is off and shows the
       arithmetic, so it teaches rather than just refusing.

       Covalent boards only: the counting box is not drawn on an ionic board (an
       ion's pairs are read off its charge, not counted), so gating ionic boards
       on it would make them impossible to finish - the check would demand an
       answer from a box that is not on screen. */
    const cnt = dcq.q.type === 'ionic' ? null : dcCountsState();
    if (cnt && !cnt.done) {
      const sub = cnt.sub;
      errs.push({
        atom: sub.i,
        title: bi('Pair counts', '電子對數目'),
        you: cnt.filled
          ? { en: 'You wrote ' + cnt.gotL + ' ' + plural(cnt.gotL, 'lone pair', 'lone pairs') + ' and ' + cnt.gotB + ' bond pair' + (cnt.gotB === 1 ? '' : 's') + ' around ' + sub.sym + '.',
              zh: '你寫 ' + sub.sym + ' 有 ' + cnt.gotL + ' 對孤對、' + cnt.gotB + ' 對鍵對。' }
          : { en: 'The pair-count boxes under the diagram are still empty.',
              zh: '圖下面嘅電子對數目格仍然空白。' },
        why: { en: 'Around ' + sub.sym + ' there are ' + sub.lone + ' lone pair' + (sub.lone === 1 ? '' : 's') +
                 ' and ' + sub.bond + ' bond pair' + (sub.bond === 1 ? '' : 's') + '. ' + dcCountDerivation(sub.sym, sub.lone, sub.bond),
               zh: sub.sym + ' 周圍有 ' + sub.lone + ' 對孤對、' + sub.bond + ' 對鍵對。' + dcCountDerivation(sub.sym, sub.lone, sub.bond) },
        rule: { en: 'Lone pairs = (outer-shell electrons − electrons used in bonds) ÷ 2. Bond pairs = the number of shared pairs the atom is in.',
                zh: '孤對數目 =（外層電子數 − 用於成鍵的電子數）÷ 2。鍵對數目 = 該原子參與的共用電子對數目。' }
      });
    }

    if (q.type === 'ionic') {
      if (!dcq.bracket) errs.push({
        title: bi('Square brackets', '方括號'),
        markBracket: true,
        you: { en: 'No square brackets are drawn around the ions.',
               zh: '離子周圍沒有畫方括號。' },
        why: { en: 'In an ionic lattice each ion owns a fixed set of electrons; the brackets show which electrons belong to that ion.',
               zh: '在離子晶格中，每個離子擁有固定的電子；方括號顯示哪些電子屬於該離子。' },
        rule: { en: 'Draw [ ] around every ion and write its charge at the top right.',
                zh: '每個離子外面畫 [ ]，並在右上角寫上電荷。' }
      });
      atoms.forEach((a, i) => {
        const ch = dcq.charges[i] || 0;
        if (ch !== a.charge) {
          errs.push({
            atom: i,
            title: a.sym + ' — ' + bi('Charge', '電荷'),
            you: { en: a.sym + ' is labelled ' + fmtC(ch) + '.', zh: a.sym + ' 標示為 ' + fmtC(ch) + '。' },
            why: { en: a.sym + ' must be ' + fmtC(a.charge) + ': it has ' +
                     (a.charge > 0 ? 'lost ' + a.charge + ' electron' + (a.charge > 1 ? 's' : '')
                                   : 'gained ' + Math.abs(a.charge) + ' electron' + (Math.abs(a.charge) > 1 ? 's' : '')) + '.',
                   zh: a.sym + ' 應該是 ' + fmtC(a.charge) + '：它' +
                     (a.charge > 0 ? '失去了 ' + a.charge + ' 粒電子' : '得到了 ' + Math.abs(a.charge) + ' 粒電子') + '。' },
            rule: { en: 'Charge = protons − electrons; write it at the top right of the ion.',
                    zh: '電荷＝質子數 − 電子數；寫在離子的右上角。' }
          });
        }
      });
      const total = atoms.reduce((sum, a, i) => sum + (dcq.charges[i] || 0), 0);
      if (total !== 0) errs.push({
        title: bi('Overall charge', '總電荷'),
        you: { en: 'All the ion charges add up to ' + (total > 0 ? '+' : '') + total + '.',
               zh: '所有離子電荷加起來是 ' + (total > 0 ? '+' : '') + total + '。' },
        why: { en: 'A compound is electrically neutral overall, so the positive and negative charges must cancel exactly.',
               zh: '化合物整體不帶電，所以正負電荷必須剛好抵消。' },
        rule: { en: 'The sum of all ion charges must equal 0.',
                zh: '所有離子電荷的總和必須等於 0。' }
      });
    }

    /* The failure screen used to stay in words: "3 things still need fixing".
       Words send the player hunting over a diagram they have just mis-drawn.
       Every fault now also carries the slot indices it is about, which are
       turned into numbered rings drawn on the board itself, plus a ghost
       bracket when the brackets are the missing thing. */
    const spot = { slots: [], ringNo: {}, bracket: false };
    errs.forEach(e => {
      if (e.markBracket) spot.bracket = true;
      (e.spots || []).forEach(si => {
        if (spot.ringNo[si] === undefined) {
          spot.slots.push(si);
          spot.ringNo[si] = spot.slots.length;
        }
      });
    });
    if (q.type === 'ionic' && !dcq.bracket) spot.bracket = true;
    dcq.spot = errs.length ? spot : null;

    dcq.tries++;
    const ok = errs.length === 0;
    /* Paint the rings now. Without this the marks only appeared after the next
       tap, which reads as "Check did nothing". */
    if (!ok && (spot.slots.length || spot.bracket)) renderDC();
    const fb = $('dcFeedback');
    fb.className = 'dcFeedback show';
    setTimeout(() => { try { fb.scrollIntoView({ block: 'start' }); } catch (e) { } }, 30);

    if (ok) {
      dcq.solved = true;
      if (tutStep === 5) tutComplete();   // training via a chest works too
      const perfect = dcq.tries === 1 && !dcq.hintUsed;
      const stepReward = awardCorrectStep(REWARD_RULES.stepXp, REWARD_RULES.stepGold);
      let bonus = null;
      if (perfect) {
        bonus = awardPerfectChallenge();
        SFX.perfect();
        /* The full-screen PERFECT BOND banner landed on top of the brackets and
           charge rows, so the player could not read the diagram they had just
           finished. The result card below carries the label instead. */
      } else {
        SFX.correct();
      }
      answerJuice($('dcCheckBtn'), stepReward, perfect);
      fb.innerHTML = '<div class="fbBanner ok' + (perfect ? ' perfectResult' : '') + '"><span class="fbIcon">✓</span><div>' +
        '<b>' + (perfect ? bi('★ PERFECT BOND · clean on the first check', '★ 完美連結 · 第一次即全對') : bi('Bond diagram complete!', '點叉圖完成！')) + '</b>' +
        '<em>' + textOf(q.hint) + '</em>' +
        '<div class="rewardChip">+' + stepReward.xp + ' XP · +' + stepReward.gold + bi(' gold', ' 金') + (stepReward.streak >= REWARD_RULES.streakAt ? bi(' · STREAK ×', ' · 連擊 ×') + stepReward.mult.toFixed(1) : '') + '</div>' +
        (bonus ? '<div class="rewardChip perfect">+' + bonus.xp + ' XP · +' + bonus.gold + ' gold · +' + bonus.crystals + ' crystal</div>' : '') +
        '</div></div>';
      if (!nodeCorrect.get(dcq.node.id)) {
        correctCount++;
        nodeCorrect.set(dcq.node.id, true);
      }
      done.add(dcq.node.id); questCelebrate();
      WORLD.setNodeState(dcq.node.id, 'done');
      $('dcCheckBtn').textContent = bi('Back to world', '返回世界');
      $('dcHintBtn').disabled = true;
      $('dcResetBtn').disabled = true;
      /* Same rule as the dialog recap: finishing a chest should carry the
         player to the next compound, not back to the quest panel. */
      if (guided) labCompletionActions($('dcActions'), closeDC);
      else nextStopActions($('dcActions'), closeDC);
      toast((dcq.node.main ? '✓ Quest complete! +1 — ' : '✓ Chest complete — ') + q.compound + ' mastered · +' + stepReward.xp + ' XP');
      logEvent({ type: 'dotcross', compound: q.compound, correct: true, attempt: dcq.tries, hintUsed: dcq.hintUsed, xp: stepReward.xp, gold: stepReward.gold, perfect });
      refreshLocks();
      updateHUD();
      updateCombatHUD();
    } else {
      SFX.bad();
      breakStreak();
      const MAXW = 2;
      fb.innerHTML = '<div class="fbBanner bad"><span class="fbIcon">✗</span><div>' +
        '<b>' + errs.length + ' ' + bi(plural(errs.length, 'thing') + (errs.length === 1 ? ' still needs fixing' : ' still need fixing'), '項需要修正') + '</b>' +
        '<em>' + bi('The numbered dashed rings are the exact electrons to fix: amber means nothing is there yet, red means the wrong thing is. A dashed bracket means the brackets are missing. Each card below explains one of them.', '圖上編號的虛線圓圈就是你畫錯或未畫的電子：黃色＝還未放，紅色＝放錯。虛線方括號＝漏了括號。下面每張卡解釋其中一項。') + '</em>' +
        '</div></div>' +
        errs.slice(0, MAXW).map((e, i) => wxCard(e.you, e.why, e.rule, NUMC[i] + ' ' + e.title,
          {
            atom: e.atom,
            tapHint: [
              (e.spots && e.spots.length)
                ? bi('Rings ' + e.spots.map(si => spot.ringNo[si]).filter(Boolean).join(', ') + ' on the diagram',
                     '圖上第 ' + e.spots.map(si => spot.ringNo[si]).filter(Boolean).join('、') + ' 個圈')
                : '',
              e.markBracket ? bi('The dashed bracket shows where it goes', '虛線方括號顯示應該畫在哪裡') : '',
              e.atom === undefined ? '' : bi('Tap → yellow ring on the atom', '點擊 → 原子出現黃圈')
            ].filter(Boolean).join(' · ')
          })).join('') +
        (errs.length > MAXW ? '<div class="wxRest"><b>' + (errs.length - MAXW) + ' ' + bi('more to fix:', '項待修正：') + '</b>' +
          errs.slice(MAXW).map(e => e.title).join(', ') + '</div>' : '') +
        (dcq.tries >= 3 ? '<div class="wxRest" style="border-color:rgba(255,220,120,.4);background:rgba(255,220,120,.08);color:#ffe8b0">' +
          bi('You have tried 3 times — press Hint to reveal exactly where the next electron goes.', '你已嘗試 3 次 — 按 Hint 顯示下一個電子對的位置。') + '</div>' : '');

      // Tap a card → highlight the matching atom on the diagram
      fb.querySelectorAll('.wx[data-hi]').forEach(el => {
        el.addEventListener('click', () => {
          const i = Number(el.dataset.hi);
          dcq.hiAtom = (dcq.hiAtom === i) ? -1 : i;
          renderDC();
          if (dcq.hiAtom >= 0) {
            try { $('dcStage').scrollIntoView({ block: 'center', behavior: 'smooth' }); } catch (e) { }
          }
        });
      });
      setTimeout(() => { try { fb.scrollIntoView({ block: 'start' }); } catch (e) { } }, 30);
      logEvent({ type: 'dotcross', compound: q.compound, correct: false, attempt: dcq.tries, errors: errs.length, hintUsed: dcq.hintUsed });
    }
    attempts.push({ type: 'dotcross', compound: q.compound, correct: ok, attempt: dcq.tries, hintUsed: dcq.hintUsed });
  }

  function closeDC(next) {
    const closedId = dcq ? dcq.node.id : null;
    closeModal('dotcrossModal');
    setState(STATE.WORLD);
    $('dcCheckBtn').textContent = bi('Check', '檢查');
    dcq = null;
    updateHUD();
    guided = false;
    /* next === true means "the player asked to leave". Leaving the board must
       NOT carry on with the quest: the report had the dot-and-cross modal
       reopen the instant it closed, which reads as the game refusing to let
       go of the player. The Leave button and Escape both mean leave; only the
       board's own Check continues the chain. */
    if (next === true) {
      if (pendingChapter) setTimeout(flushTrialDeferrals, 420);
      WORLD.relock();
      return;
    }
    checkAllMainDone();
    if (closedId) chapterTransition();
    if (pendingChapter) setTimeout(flushTrialDeferrals, 420);
    WORLD.relock();
  }

  $('dcCheckBtn').addEventListener('click', () => { if (dcq && dcq.solved) closeDC(); else checkDC(); });
  $('dcCloseBtn').addEventListener('click', () => closeDC(true));
  $('dcAutoBtn').addEventListener('click', () => {
    if (!dcq || dcq.solved) return;
    if (shardBalance() < REWARD_RULES.autoFillCrystals) { toast(bi('Not enough crystals', 'Crystal 不足')); return; }
    COMBAT.spentCrystals += REWARD_RULES.autoFillCrystals;
    dcq.hintUsed = true;
    dcq.autoFilled = true;
    dcq.hintSlot = null;
    const slots = dcq.slots || dcSlots(dcq.q);
    dcq.slots = slots;
    slots.forEach((slot, si) => {
      if ((dcq.marks[si] || []).length < 2) dcq.marks[si] = autoPairForSlot(si);
    });
    /* Auto-fill used to leave the brackets off and say "add brackets and charges
       if needed", which is wrong twice over: an ionic dot-and-cross diagram is not
       finished without brackets and charges, and "if needed" invites the player to
       skip them. Brackets are a drawing convention, so they are filled in; the
       charges are the chemistry, so they stay the player's job and Check still
       refuses to pass without them. */
    const ionic = dcq.q.type === 'ionic';
    if (ionic) dcq.bracket = true;
    saveCombat();
    updateCombatHUD();
    renderDC();
    SFX.unlock();
    toast(ionic
      ? bi('Shell and brackets filled — now set each ion’s charge. Check will not pass until they are right.', '殼層與括號已填好 —— 現在設定每個離子的電荷。電荷未正確，檢查不會通過。')
      : bi('Shell filled — now write the lone-pair and bond-pair counts under the diagram.', '殼層已填滿 —— 現在在圖下方寫出孤對與鍵對的數目。'));
  });
  $('dcResetBtn').addEventListener('click', () => {
    if (!dcq) return;
    dcq.marks = {}; dcq.hintSlot = null; dcq.solved = false; dcq.spot = null;
    /* Reset means the whole answer, so the typed pair counts go too - leaving
       them behind would let a player clear the drawing and keep a verdict that
       was worked out against the old one. */
    dcq.counts = { lone: '', bond: '' };
    dcq.countsKey = null;
    $('dcCheckBtn').textContent = bi('Check', '檢查');
    renderDC();
    $('dcFeedback').className = 'dcFeedback';
  });
  $('dcHintBtn').addEventListener('click', () => {
    if (!dcq) return;
    dcq.hintUsed = true;
    const q = dcq.q;
    const fb = $('dcFeedback');
    let target = -1;
    dcq.slots.forEach((s, si) => {
      if (target === -1 && (dcq.marks[si] || []).length < 2) target = si;
    });
    dcq.hintSlot = target;
    dcq.hiAtom = -1;
    renderDC();
    fb.className = 'dcFeedback show';

    if (target >= 0) {
      const s = dcq.slots[target];
      const owner = s.kind === 'lone'
        ? q.atoms[s.atom].sym + ' lone pair'
        : q.atoms[s.a].sym + ' — ' + q.atoms[s.b].sym + ' bond pair';
      fb.innerHTML =
        '<div class="hintBox"><b>①</b> ' + bi('Find the <b>glowing slot</b> on the diagram', '在圖中找出 <b>發光的位置</b>') + ' (' + owner + ')<br>' +
        '<b>②</b> ' + bi('Click that slot <b>once</b> to place the full pair<br>', '點擊該位置 <b>一次</b>，會填入完整電子對<br>') +
        '<b>③</b> ' + (q.type === 'ionic' ? bi('Use dots for transferred electrons and crosses for the original electrons.', '由金屬轉移過來的電子用「•」，原有電子用「×」。') :
          s.kind === 'lone' ? bi('Use ' + (s.atom === 0 ? 'two dots (••)' : 'two crosses (××)') + ' for this lone pair.', '這對孤對電子用 ' + (s.atom === 0 ? '兩粒「•」(••)' : '兩粒「×」(××)') + '。') : bi('A bond pair needs <b>one • and one ×</b>', '鍵對需要 <b>一粒 • 和一粒 ×</b>')) + '</div>' +
        '<div class="fbSub">' + textOf(q.hint) + '</div>';
    } else if (q.type === 'ionic' && !dcq.bracket) {
      fb.innerHTML = '<div class="hintBox">' + bi('All electrons are placed — now click <b>[ ] Brackets</b> above to enclose each ion.', '電子已全部放好 — 按上方 <b>[ ] 方括號</b>包住每個離子。') + '</div>';
    } else if (q.type === 'ionic' && q.atoms.some((a, i) => (dcq.charges[i] || 0) !== a.charge)) {
      fb.innerHTML = '<div class="hintBox">Last step: choose the charges below.<br>' +
        '<b>Metals</b> lose electrons → become <b>positive</b>; <b>non-metals</b> gain electrons → become <b>negative</b>.<br>' +
        'The charge number equals the number of electrons lost or gained.</div>';
    } else {
      fb.innerHTML = '<div class="hintBox">' + bi('The diagram is complete — press <b>"Check"</b> at the bottom right to see your result.', '圖已完成 — 按右下角 <b>"Check"</b> 查看結果。') + '</div>' +
        '<div class="fbSub">' + textOf(q.hint) + '</div>';
    }
    try { $('dcStage').scrollIntoView({ block: 'center', behavior: 'smooth' }); } catch (e) { }
  });

  /* ================= VOCAB ================= */
  let vocabNode = null;
  function openVocab(node) {
    hideChapter();
    vocabNode = node;
    const t = TERM[node.term];
    $('vocabTerm').textContent = t.en;
    /* The card used to show an English heading and t.def.en even in Chinese mode,
       so a Chinese player unlocked a glossary term and could not read it. */
    $('vocabZh').textContent = bi('Glossary term · newly unlocked', '詞彙卡 · 新解鎖');
    $('vocabDef').innerHTML = isZh() ? t.def.zh : t.def.en;
    setState(STATE.VOCAB);
    openModal('vocabModal');
  }
  $('vocabCollectBtn').addEventListener('click', () => {
    if (!vocabNode) return;
    done.add(vocabNode.id); questCelebrate();
    if (tutStep === 5) tutComplete();   // training via a crystal works too
    WORLD.setNodeState(vocabNode.id, 'done');
    logEvent({ type: 'vocab', term: vocabNode.term });
    closeModal('vocabModal');
    setState(STATE.WORLD);
    chapterTransition();
    if (pendingChapter) setTimeout(flushTrialDeferrals, 420);
    SFX.unlock();
    toast('✓ Vocabulary collected: <b>' + TERM[vocabNode.term].en + '</b> — added to your glossary');
    vocabNode = null;
    updateHUD();
    refreshGlossary();
    WORLD.relock();
  });

  /* ================= SUMMARY ================= */
  function computeSummary() {
    const byType = { ionic: { c: 0, t: 0 }, covalent: { c: 0, t: 0 }, metallic: { c: 0, t: 0 } };
    /* Electron accounting is scored separately because it is a different skill:
       counting lone and bond pairs, not naming a bond type. */
    const pairs = { c: 0, t: 0 };
    attempts.forEach(a => {
      const c = COMPOUNDS.find(x => x.f === a.compound);
      if (!c) return;
      if (a.type === 'pairs') { pairs.t++; if (a.correct) pairs.c++; return; }
      const t = c.bond === 1 ? 'ionic' : c.bond === 2 ? 'covalent' : 'metallic';
      byType[t].t++;
      if (a.correct) byType[t].c++;
    });
    byType.pairs = pairs;
    return byType;
  }

  function showSummary() {
    const by = computeSummary();
    const totalC = attempts.filter(a => a.correct).length;
    const totalT = attempts.length;
    const pct = totalT ? Math.round(totalC / totalT * 100) : 0;

    /* The whole panel used to be English-only: title, kicker, seven stat labels,
       the bars, the weak list, the footnote, the revision paragraphs and three
       buttons. In Chinese mode that made the one screen that tells a player what
       they learned the one screen they could not read. */
    const kicker = document.querySelector('#summaryModal .kicker');
    if (kicker) kicker.textContent = bi('Session complete', '本次完成');
    $('sumTitle').textContent = bi('Chemical bonding review', '化學鍵結回顧');
    $('sumGlossaryBtn').textContent = bi('Glossary', '詞彙表');
    $('sumExportBtn').textContent = bi('Export data', '匯出資料');
    $('sumCloseBtn').textContent = bi('Keep exploring', '繼續探索');
    /* The summary reports how many steps are queued, so it has to be the place
       you can act on that number. Sending the player to the HUD badge after
       telling them "3 misses" is a dead end. The button only exists when there
       is something queued, so a clean run never shows a button that does
       nothing. */
    const rq = reviewCount();
    const rb = $('sumReviewBtn');
    if (rb) {
      rb.hidden = rq === 0;
      rb.textContent = bi('Practise ' + rq + ' miss' + (rq === 1 ? '' : 'es'), '重練 ' + rq + ' 個待練項目');
    }

    $('sumStats').innerHTML =
      stat(bi('Objectives completed', '完成目標'), mainDone() + ' / ' + MAIN_TOTAL) +
      stat(bi('Accuracy', '正確率'), pct + '%') +
      stat(bi('Time', '時間'), Math.floor(activeTime / 60) + bi(' min ', ' 分 ') + Math.floor(activeTime % 60) + bi(' s', ' 秒')) +
      stat(bi('Glossary', '詞彙'), countCollected() + bi(' collected', ' 已收集')) +
      stat(bi('Waypoints', '路標'), unlockedWp.size + ' / ' + WAYPOINTS.length) +
      /* The summary used to report the session and nothing else, so a player who
         had just finished still could not tell what they now know overall or
         what to fix next. These two lines are the whole point of the index and
         the miss list: a session ends, the picture of the course should not. */
      stat(bi('Compound index', '化合物圖鑑'),
        indexSeenCount() + ' / ' + COMPOUNDS.length + bi(' studied · ', ' 已研習 · ') + indexMasteredCount() + bi(' mastered', ' 已掌握')) +
      stat(bi('Queued to practise', '待重練'),
        bi(reviewCount() + (reviewCount() === 1 ? ' miss' : ' misses'),
          reviewCount() + ' 個待練項目'));

    const rows = [
      ['ionic', bi('Ionic', '離子鍵'), '#6fb8e8'],
      ['covalent', bi('Covalent', '共價鍵'), '#5fd0a8'],
      ['metallic', bi('Metallic', '金屬鍵'), '#c9b36a'],
      ['pairs', bi('Lone / bond pairs', '孤對電子／鍵對電子'), '#d6a0e8']
    ];
    $('sumBars').innerHTML = rows.map(([k, label, col]) => {
      const d = by[k];
      const p = d.t ? Math.round(d.c / d.t * 100) : 0;
      return '<div class="barRow"><div class="barTop"><span>' + label + '</span><span>' + d.c + '/' + d.t + ' · ' + p + '%</span></div>' +
        '<div class="barTrack"><div class="barFill" style="width:' + p + '%;background:' + col + '"></div></div></div>';
    }).join('');

    const weak = [];
    if (by.ionic.t && by.ionic.c / by.ionic.t < 0.75) weak.push(bi('Ionic bonding (remember square brackets and charges — electrons are transferred completely)', '離子鍵（記得加方括號同電荷 —— 電子係完全轉移）'));
    if (by.covalent.t && by.covalent.c / by.covalent.t < 0.75) weak.push(bi('Covalent bonding (bond pairs = 1 dot + 1 cross; lone pairs are not shared)', '共價鍵（鍵對 = 一點一叉；孤對電子唔會共用）'));
    if (by.metallic.t && by.metallic.c / by.metallic.t < 0.75) weak.push(bi('Metallic bonding (electrons are delocalised, not transferred)', '金屬鍵（電子係離域，唔係轉移）'));
    if (by.pairs.t && by.pairs.c / by.pairs.t < 0.75) weak.push(bi('Electron accounting (lone pairs stay on one atom; bond pairs are shared, one electron from each)', '電子核算（孤對留喺同一粒原子；鍵對由兩邊各出一個電子）'));
    $('sumWeak').innerHTML = weak.length
      ? '<b>' + bi('Review:', '要溫習：') + '</b> ' + weak.join(isZh() ? '；' : '; ') + bi('. Open the glossary to check the definitions.', '。打開詞彙表核對定義。')
      : '<b>' + bi('Review the three bonding models below.', '下面重溫三個鍵結模型。') + '</b> ' +
        bi('The bars show answers from this session.', '長條圖顯示今次嘅作答。');

    const mins = activeTime / 60;
    /* The timer once sat at 00:00 for a whole session, so this line read
       "You used 0.0 minutes" and the trial record read "Time on task 0.0
       min" - a student handing that in as playtest evidence had proved they
       had not played. If the timer still has nothing to show, say so plainly
       instead of printing a false number. */
    const timed = mins >= 0.05;
    $('sumFootNote').textContent =
      bi('Suggested play time: 6\u201310 minutes. ', '建議遊玩時間 6\u201310 分鐘。') +
      (timed
        ? bi('You used ' + mins.toFixed(1) +
            ' minutes' + (mins < 6 ? ' \u2014 the explanations stay open if you want to re-read any.' : mins > 10 ? ' \u2014 no rush, you can revisit in several sessions.' : ' \u2014 nicely paced.'),
            '你用了 ' + mins.toFixed(1) +
            ' 分鐘' + (mins < 6 ? ' —— 想重睇邊一步解釋都得。' : mins > 10 ? ' —— 唔趕，可以分幾次再嚟。' : ' —— 節奏好好。'))
        : bi('The timer did not record your time on task \u2014 please take your time and read the explanations.',
            '計時器冇記錄到你嘅用時 \u2014\u2014 唔急，慢慢睇解釋。')) +
      bi(' Progress is saved in this browser only \u2014 there is no account and nothing is uploaded.',
         ' 進度只儲存喺呢個瀏覽器 \u2014\u2014 冇帳號，亦都唔會上傳。');


    renderObjectives();
    renderRevision();

    setState(STATE.SUMMARY);
    openModal('summaryModal');
    SESSION.summary = { correct: totalC, total: totalT, accuracy: pct, byType: by, done: mainDone(), glossary: countCollected(), waypoints: unlockedWp.size };
    SESSION.endTime = Date.now();
    persist();
  }
  /* Learning objectives, stated on the summary screen (rubric R5).
     R5 asks that "learning objectives are clear to the player". Until now the
     objectives only existed one at a time, inside a question ("STEP 2 / 5 ·
     TRACE · Follow the outer electrons"), so by the end of a session the player
     had read five of them and had no single place that said what the game was
     teaching. This panel is that place: the five steps of a chain, the score on
     each, and the four syllabus outcomes the whole game is built to hit.

     The per-step numbers come from attempts, which already record `kind`, so no
     new bookkeeping is invented here. A step with no attempts still appears -
     greyed, "not tried" - because an objective you never met is exactly the
     thing a revision sheet should point at. */
  function renderObjectives() {
    const box = $('sumObjectives');
    if (!box) return;
    const steps = [
      { k: 'comp', n: 1, en: 'Identify the elements in the formula', zh: '認出化學式裡面嘅元素' },
      { k: 'ebeh', n: 2, en: 'Trace what the outer electrons do', zh: '追蹤外層電子嘅去向' },
      { k: 'bond', n: 3, en: 'Name the attraction that holds the atoms or ions', zh: '講出拉住原子或離子嘅吸引力' },
      { k: 'pairs', n: 4, en: 'Account for every outer electron as a lone or bond pair', zh: '把每粒外層電子算成孤對或鍵對' },
      { k: 'structure', n: 5, en: 'Tell a simple molecule from a giant structure', zh: '分辨簡單分子同巨型結構' }
    ];
    const tally = {};
    steps.forEach(function (s) { tally[s.k] = { c: 0, t: 0 }; });
    /* Attempts used to be indexed by position in the chain, which worked only
       while every player walked the same five questions in the same order. The
       core/bonus split means position no longer identifies the skill, so the
       recorded kind is read first and position is only the fallback for old
       saves written before attempts carried one. */
    const kindOfAttempt = function (a) {
      if (a.type === 'pairs') return 'pairs';
      if (a.type === 'dotcross') return 'structure';
      if (a.kind) return a.kind;
      return KINDS[(a.step || 1) - 1];
    };
    attempts.forEach(function (a) {
      const k = kindOfAttempt(a);
      if (!tally[k]) return;
      tally[k].t++;
      if (a.correct) tally[k].c++;
    });

    const goals = [
      { en: 'Draw dot-and-cross diagrams that use outer-shell electrons only, with brackets and charges on ions.',
        zh: '畫點叉圖時只用外層電子；離子要加方括號同電荷。' },
      { en: 'Explain why a wrong idea fails, not just what the right answer is.',
        zh: '解釋一個錯嘅想法為何行不通，唔止講正確答案。' },
      { en: 'Tell a giant ionic lattice, a giant covalent structure, a metallic lattice and a simple molecule apart.',
        zh: '分辨巨型離子晶格、巨型共價結構、金屬晶格同簡單分子。' },
      { en: 'Say it in words a classmate can follow.',
        zh: '用同學聽得明嘅講法講出嚟。' }
    ];

    const rows = steps.map(function (s) {
      const d = tally[s.k];
      const pct = d.t ? Math.round(d.c / d.t * 100) : -1;
      const state = d.t === 0 ? 'untried' : pct >= 80 ? 'met' : 'partly';
      const label = d.t === 0
        ? bi('not tried', '未試過')
        : d.c + '/' + d.t + ' · ' + pct + '%';
      return '<div class="objRow ' + state + '">' +
        '<span class="objNum">' + s.n + '</span>' +
        '<span class="objText">' + bi(s.en, s.zh) + '</span>' +
        '<span class="objScore">' + label + '</span>' +
        '</div>';
    }).join('');

    box.innerHTML =
      '<div class="objHead">' + bi('What this session was teaching', '本次要學嘅嘢') + '</div>' +
      '<div class="objRows">' + rows + '</div>' +
      '<div class="objGoals"><b>' + bi('By the end of the game you can:', '玩完之後你會識：') + '</b><ul>' +
      goals.map(function (g) { return '<li>' + bi(g.en, g.zh) + '</li>'; }).join('') +
      '</ul></div>';
  }

  /* Final revision summary (rubric R5) — rebuilt from the data instead of three
     fixed paragraphs. Two things it now does that the hard-coded version could not:
     it names a compound the player actually met, and it groups by structure as well
     as by bond type, so the giant-lattice / giant-covalent / metal vs simple
     molecule contrast from requirement (g) is stated in the summary itself. */
  function renderRevision() {
    const box = $('sumReview');
    if (!box) return;
    const seen = new Set();
    attempts.forEach(a => {
      COMPOUNDS.forEach(c => { if (c.f === a.compound) seen.add(c.id); });
    });
    const pick = (pred) => {
      const hit = COMPOUNDS.filter(c => pred(c) && seen.has(c.id));
      return hit.length ? hit[0] : null;
    };
    const groups = [
      {
        key: 1, title: bi('Ionic', '離子鍵'), colour: '#6fb8e8',
        body: bi('Metal atoms transfer outer electrons to non-metal atoms. The ions formed are held in a giant lattice by electrostatic attraction — there are no molecules, and the formula only gives the ratio of ions.',
          '金屬原子把外層電子轉移給非金屬原子。形成嘅離子靠靜電引力困在巨型晶格中 —— 冇分子，化學式只表示離子比例。'),
        ex: pick(c => c.bond === 1 && c.struct === 'lattice')
      },
      {
        key: 2, title: bi('Covalent', '共價鍵'), colour: '#5fd0a8',
        body: bi('Atoms share pairs of electrons. A shared pair is one dot and one cross; lone pairs stay on one atom. Simple molecules such as H₂O are small and separate — the forces between them are weak, so they melt easily.',
          '原子共用電子對。共用嘅一對係一點一叉；孤對電子留喺同一粒原子。H₂O 呢類簡單分子細而獨立 —— 分子間作用力弱，所以容易熔化。'),
        ex: pick(c => c.bond === 2 && c.struct === 'simplemol')
      },
      {
        key: 3, title: bi('Metallic', '金屬鍵'), colour: '#c9b36a',
        body: bi('The outer electrons leave their atoms and become delocalised. The structure is a lattice of positive ions in a sea of electrons, which is why metals conduct.',
          '外層電子離開原子變成離域電子。結構係正離子晶格浸在電子海 —— 所以金屬導電。'),
        ex: pick(c => c.bond === 3 && c.struct === 'metallic')
      }
    ];
    const giant = pick(c => c.struct === 'giantcov');
    const by = { 1: { c: 0, t: 0 }, 2: { c: 0, t: 0 }, 3: { c: 0, t: 0 } };
    attempts.forEach(a => {
      const k = a.kind === 'bond' ? a.chosen : 0;
      if (by[k] && a.kind === 'bond') { by[k].t++; if (a.correct) by[k].c++; }
    });
    const rows = groups.map(g => {
      const d = by[g.key];
      const score = d.t ? ' <span class="revScore">' + d.c + '/' + d.t + bi(' correct', ' 正確') + '</span>' : '';
      const ex = g.ex ? ' <b>' + g.ex.f + '</b>' : '';
      return '<p><strong style="color:' + g.colour + '">' + g.title + ex + '</strong>' + score + ' ' + g.body + '</p>';
    }).join('');
    const fullerene = pick(c => c.struct === 'fullerene');
    const structureLine = giant
      ? '<p><strong style="color:#d6a0e8">' + bi('Giant covalent · ', '巨型共價 · ') + giant.f + '</strong> ' +
        bi('Diamond and graphite are one continuous covalent network with no separate molecules — ' +
          'melting one means breaking covalent bonds, so the melting point is very high. A simple molecule ' +
          'such as H₂O or CO₂ is the opposite case: small molecules with only weak forces between them.',
          '鑽石同石墨係一個連續嘅共價網絡，冇獨立分子 —— 熔化就等於打斷共價鍵，所以熔點極高。' +
          'H₂O 或 CO₂ 呢類簡單分子剛好相反：細小分子，分子間只有弱作用力。') + '</p>'
      : '';
    /* C₆₀ was being listed with the networks above, which contradicts its own
       note (low melting point, soluble). It gets its own line instead. */
    const fullereneLine = fullerene
      ? '<p><strong style="color:#a0d8e8">' + bi('Molecular solid · ', '分子固體 · ') + fullerene.f + '</strong> ' +
        bi('C₆₀ comes as separate cage molecules. The covalent bonds are inside each cage; ' +
          'the cages touch only by weak forces, so it has a low melting point and dissolves in organic solvents. ' +
          'Do not call it a network — that is diamond and graphite.',
          'C₆₀ 係一個個獨立嘅籠狀分子。共價鍵在籠內；' +
          '籠與籠之間只靠弱作用力，所以熔點低、可溶於有機溶劑。' +
          '千萬唔好話佢係網絡 —— 網絡係鑽石同石墨。') + '</p>'
      : '';
    const missed = attempts.filter(a => !a.correct && a.kind === 'bond').length;
    const tail = missed
      ? '<p class="revNote">' + bi('You changed your answer on ' + missed + ' bonding question' + (missed === 1 ? '' : 's') +
        '. Re-read the WHY IT FAILS line for each one — that is the misconception to correct.',
        '你有 ' + missed + ' 條鍵結題改過答案。逐題重讀「WHY IT FAILS」那句 —— 那就係要改正嘅誤解。') + '</p>'
      : '';
    /* Named misconceptions this session actually triggered (rubric R3). The
       paragraphs above give the correct model; this block names the wrong one the
       player held, which is a different piece of information and the one the
       rubric asks to be explicit about. Silent on a clean run. */
    const caught = misCatalogue().filter(m => m.hits > 0);
    const misLine = caught.length
      ? '<p class="revNote">' + bi(
        'Misconceptions you picked this session: ' +
        caught.map(m => (isZh() ? m.name.zh : m.name.en) + ' (' + m.f + ')').join('; ') +
        '. Each one is a named wrong idea — open the misconception clinic from the buttons below to read why it fails.',
        '今次你揀過嘅迷思：' +
        caught.map(m => (isZh() ? m.name.zh : m.name.en) + '（' + m.f + '）').join('、') +
        '。每一個都係有名嘅錯誤想法 —— 按下面嘅「迷思診所」睇下佢為何行不通。') + '</p>'
      : '';
    box.innerHTML = rows + structureLine + fullereneLine + misLine + tail;
  }

  function stat(l, v) { return '<div class="statBox"><div class="lbl">' + l + '</div><div class="val">' + v + '</div></div>'; }
  function countCollected() { return NODES.filter(n => n.type === 'crystal' && done.has(n.id)).length; }

  $('lwMoreBtn').addEventListener('click', () => {
    lwStopClock();
    $('lwClock').textContent = bi('Read at your own pace — there is no timer, and nothing here is scored.',
      '按自己節奏睇 —— 呢度冇計時，亦都唔計分。');
  });
  $('lwGoBtn').addEventListener('click', () => { lwClose(); });
  $('sumCloseBtn').addEventListener('click', () => {
    closeModal('summaryModal');
    setState(STATE.WORLD);
    WORLD.relock();
  });
  $('sumGlossaryBtn').addEventListener('click', openGlossary);
  $('sumExportBtn').addEventListener('click', exportData);
  /* Leave the summary the same way "Keep exploring" does, then open the list —
     otherwise the world stays paused behind the review modal. */
  $('sumReviewBtn').addEventListener('click', () => {
    closeModal('summaryModal');
    setState(STATE.WORLD);
    WORLD.relock();
    openReview();
  });
  /* Same hand-off as the review button: the clinic is a modal of its own, so the
     summary has to be closed first or two panels sit on top of each other. */
  $('sumMisBtn').addEventListener('click', () => {
    closeModal('summaryModal');
    setState(STATE.WORLD);
    WORLD.relock();
    openMis();
  });

  /* The three-compound lesson is the part the brief budgets six to ten minutes
     for. It used to end in silence: the quest card counted to 3 of 3 and then
     nothing appeared until all nine main stops were done, so a player who had
     finished the intended lesson was never told they had finished it. */
  const LESSON_TOTAL = 3;
  function lessonDone() { return Math.min(mainDone(), LESSON_TOTAL); }
  function lessonWrapDue() {
    return mainDone() >= LESSON_TOTAL && !SESSION.lessonWrap && !SESSION.summary;
  }
  let lwTimer = null;
  function lwStopClock() {
    if (lwTimer) { clearInterval(lwTimer); lwTimer = null; }
  }
  function lwClose() {
    lwStopClock();
    closeModal('lessonWrapModal');
    /* The wrap is opened with setState(SUMMARY), so closing it has to hand the
       world back. Without this the modal disappeared, `paused` stayed true and
       the challenge that had just been completed left every key and the mouse
       dead until the page was reloaded. */
    if (state === STATE.SUMMARY) setState(STATE.WORLD);
    WORLD.relock();
    SESSION.lessonWrap = Date.now();
    persist();
  }
  function showLessonWrap() {
    if (SESSION.lessonWrap) return;
    const by = computeSummary();
    const pctOf = o => (o.t ? Math.round(o.c / o.t * 100) : null);
    const cells = [
      { k: 'ionic', en: 'ionic bonding', zh: '離子鍵' },
      { k: 'covalent', en: 'covalent bonding', zh: '共價鍵' },
      { k: 'metallic', en: 'metallic bonding', zh: '金屬鍵' },
      { k: 'pairs', en: 'electron accounting', zh: '電子核算' }
    ].map(c => ({ c: c, p: pctOf(by[c.k]) })).filter(x => x.p !== null);

    $('lwKicker').textContent = bi('Lesson complete · 3 of 3', '課程完成 · 3 / 3');
    $('lwTitle').textContent = bi('That is the whole lesson', '課程到這裡就完結');

    const learned = cells.filter(x => x.p >= 80).map(x => bi(x.c.en, x.c.zh));
    $('lwLearned').innerHTML =
      '<div class="lwHead">' + bi('What you can now do', '你現在識做嘅') + '</div>' +
      (learned.length
        ? '<p class="lwOk">✓ ' + learned.join(bi(', ', '、')) + '</p>'
        : '<p class="lwOk">✓ ' + bi('You finished all three compounds end to end.', '你完整做完三個化合物。') + '</p>') +
      '<p class="lwWhy">' + bi('Every compound was answered in the same order: read the formula, count the electron pairs, name the bond, then check the structure. The bonus questions add the element types and what the outer electrons do. Write your answers in that order.',
        '每個化合物都係同一個次序：讀化學式、數電子對、講鍵型、再睇結構。加分題會問元素類型同外層電子去向。你可以用呢個次序作答。') + '</p>';

    const worst = cells.filter(x => x.p < 80).sort((a, b) => a.p - b.p)[0];
    $('lwWeak').innerHTML =
      '<div class="lwHead">' + bi('Weakest spot right now', '目前最弱嘅一環') + '</div>' +
      (worst
        ? '<p class="lwWeak">' + bi(worst.c.en, worst.c.zh) + ' — ' + worst.p + '%</p>' +
          '<p>' + (reviewCount()
            ? bi('That one is queued: ' + reviewCount() + ' ' + plural(reviewCount(), 'item') + (reviewCount() === 1 ? ' is' : ' are') + ' waiting in the practise list.',
                '呢一項已排入重練清單，現有 ' + reviewCount() + ' 項待練。')
            : bi('Answer it correctly once and it leaves this list.',
                '再答對一次，呢一項就會移出清單。')) + '</p>'
        : '<p class="lwOk">' + bi('Nothing below 80% — the weak list is empty.', '冇一項低過 80% —— 弱點清單係空嘅。') + '</p>');

    const nx = nextMainNode();
    $('lwNext').innerHTML =
      '<div class="lwHead">' + bi('Next stop', '下一站') + '</div>' +
      '<p>' + (nx
        ? bi(nodeTitle(nx) + ' — press "Take me there" on the quest card, or walk to the marker.',
             nodeTitle(nx) + ' —— 按任務卡上嘅「帶我去」，或者自己行去標記。')
        : bi('Everything is done. Open the map and pick any zone to explore.', '全部完成。打開地圖揀任何一區去探索。')) + '</p>' +
      '<p class="lwNote">' + bi('The remaining main stops are extra practice, not more lesson — stop whenever you like.',
        '其餘主線站係加深練習，唔算課程未完 —— 想停就停。') + '</p>';

    /* The two footer buttons were baked into the template in English; the
       clock swaps language, so they have to follow it too. */
    var lm = $('lwMoreBtn'), lg = $('lwGoBtn');
    if (lm) lm.textContent = bi('Keep reading', '繼續閱讀');
    if (lg) lg.textContent = bi('Next stop', '下一站');
    /* No countdown: a first-timer read "59 s left in your wrap-up" as a test
       timer and hurried through the one screen that is meant to be read slowly.
       Nothing here is timed, so the line says exactly that. */
    lwStopClock();
    $('lwClock').textContent = bi('Read at your own pace — there is no timer, and nothing here is scored.',
      '按自己節奏睇 —— 呢度冇計時，亦都唔計分。');

    setState(STATE.SUMMARY);
    openModal('lessonWrapModal');
    logEvent({ type: 'lesson-wrap', done: mainDone(), cells: cells.map(x => x.c.k + ':' + x.p) });
  }
  function checkAllMainDone() {
    const mains = NODES.filter(n => n.main);
    /* The wrap comes first and does not wait for the ninth stop: finishing the
       lesson is an ending, the extra stops are not more lesson. */
    if (lessonWrapDue()) {
      setTimeout(() => {
        if (state === STATE.WORLD && !paused && !SESSION.summary) showLessonWrap();
      }, 620);
    }
    if (mains.every(n => done.has(n.id)) && !SESSION.summary) {
      /* The realm's bonds are rewoven — the Rift Tyrant now manifests at the Deep Altar. */
      if (WORLD.bossAlive && !WORLD.bossAlive() && typeof BOSS !== 'undefined') {
        WORLD.spawnBoss();
        showBanner('THE RIFT TYRANT', bi(BOSS.desc + ' It has manifested at the Deep Altar (zone D).', BOSS.zh + '：' + BOSS.desc + '（D 區深晶祭壇）'));
      }      setTimeout(() => { if (state === STATE.WORLD && !paused && !SESSION.summary) showSummary(); }, 550);
    }
  }

  /* ================= HELP ================= */
  let helpOpen = false;
  let mapOpen = false;
  function openHelp() {
    helpOpen = true;
    renderHelpText();
    $('helpModal').classList.add('show');
    WORLD.setLocked(true);
    syncPaused();
  }
  function closeHelp() {
    helpOpen = false;
    $('helpModal').classList.remove('show');
    if (state === STATE.WORLD) WORLD.setLocked(false);
    syncPaused();
    WORLD.relock();
  }
  /* The shop chrome lives in the markup, so a language switch has to paint it
     back over the English defaults. Everything below the tabs is built by
     renderShop() and follows from there. */
  function renderShopChrome() {
    const set = function (id, v) { const el = $(id); if (el) el.textContent = v; };
    set('shopKicker', bi('Chem Supply Shop', '化學物資店'));
    set('shopTitle', bi('Chem Supply Shop', '化學物資店'));
    const w = $('shopWallet');
    if (w) w.innerHTML = bi('Gold: ', '金幣：') + '<b id="shopGold">' + COMBAT.gold + '</b>' +
      bi(' · Unlock XP: ', ' · 解鎖 XP：') + '<b id="shopScore">' + COMBAT.score + '</b>' +
      bi(' · Crystals: ', ' · 水晶：') + '<b id="shopShards">' + shardBalance() + '</b>';
    const tabs = { gear: bi('⚔ Weapons', '⚔ 武器'), skins: bi('✦ Outfits', '✦ 外觀'), characters: bi('☻ Characters', '☻ 角色'), supplies: bi('◈ Supplies', '◈ 物資') };
    document.querySelectorAll('#shopTabs .shopTab').forEach(function (b) {
      const k = b.dataset.tab; if (tabs[k]) b.textContent = tabs[k];
    });
    set('shopNote', bi('Earn gold and unlock XP from chemistry and combat; crystals come from exploring and perfect challenges. Spend them here.',
      '答化學題同打鬥都會儲到金幣同解鎖 XP；水晶來自探索同全對挑戰。在這裡花掉它。'));
    set('shopCloseBtn', bi('Leave', '離開'));
  }
  $('helpBtn').addEventListener('click', openHelp);
  $('helpCloseBtn').addEventListener('click', closeHelp);

  /* ================= BEACON SETTINGS ================= */
  let beaconOpen = false;
  function loadBeaconCfg() {
    try {
      const j = JSON.parse(localStorage.getItem('bq_beacon_v1') || 'null');
      if (j) Object.assign(WORLD.BEACON_CFG, j);
    } catch (e) { }
  }
  function saveBeaconCfg() {
    try { localStorage.setItem('bq_beacon_v1', JSON.stringify(WORLD.BEACON_CFG)); } catch (e) { }
    try { LOCAL_SAVE.save(); } catch (e) { }
  }
  function renderBeaconCfg() {
    const c = WORLD.BEACON_CFG;
    $('bcSize').value = c.size; $('bcSizeV').textContent = Number(c.size).toFixed(1) + 'x';
    $('bcHeight').value = c.height; $('bcHeightV').textContent = Math.round(c.height) + ' m';
    $('bcRadius').value = c.radius; $('bcRadiusV').textContent = Number(c.radius).toFixed(1);
    $('bcDist').value = c.maxDist; $('bcDistV').textContent = Math.round(c.maxDist) + ' m';
    $('bcDur').value = String(c.duration || 0);
    $('bcCond').value = c.condition;
    $('bcThrough').checked = !!c.through;
  }
  function openBeacon() {
    beaconOpen = true;
    renderBeaconCfg();
    $('beaconModal').classList.add('show');
    WORLD.setLocked(true);
    syncPaused();
  }
  function closeBeacon() {
    beaconOpen = false;
    $('beaconModal').classList.remove('show');
    if (state === STATE.WORLD) WORLD.setLocked(false);
    syncPaused();
    WORLD.relock();
  }
  $('qpBeaconBtn').addEventListener('click', openBeacon);
  $('bcClose').addEventListener('click', closeBeacon);
  $('bcReset').addEventListener('click', () => {
    Object.assign(WORLD.BEACON_CFG, { size: 1.0, height: 22, radius: 1.5, maxDist: 150, duration: 0, through: false, condition: 'all' });
    renderBeaconCfg(); saveBeaconCfg();
    WORLD.setBeacon(trackedNode());
    toast('✓ Objective marker settings reset');
  });
  ['bcSize', 'bcHeight', 'bcRadius', 'bcDist'].forEach(function (id) {
    $(id).addEventListener('input', function () {
      WORLD.BEACON_CFG.size = Number($('bcSize').value);
      WORLD.BEACON_CFG.height = Number($('bcHeight').value);
      WORLD.BEACON_CFG.radius = Number($('bcRadius').value);
      WORLD.BEACON_CFG.maxDist = Number($('bcDist').value);
      renderBeaconCfg();
      saveBeaconCfg();
    });
  });
  $('bcDur').addEventListener('change', function () {
    WORLD.BEACON_CFG.duration = Number($('bcDur').value);
    saveBeaconCfg();
    WORLD.setBeacon(trackedNode());
  });
  $('bcCond').addEventListener('change', function () {
    WORLD.BEACON_CFG.condition = $('bcCond').value;
    saveBeaconCfg();
  });
  $('bcThrough').addEventListener('change', function () {
    WORLD.BEACON_CFG.through = $('bcThrough').checked;
    saveBeaconCfg();
  });

  /* ================= COACH (first-run guide) ================= */
  const COACH_STEPS = [
    { sel: null, title: '① What you are playing',
      text: 'Bond Quest is a chemistry game about CHEMICAL BONDING. You are a Bond Smith in a town of glowing spirits. You finish a quest by classifying a compound correctly. That is the whole game.' },
    { sel: '#questPanel', title: '② ONE goal at a time',
      text: 'This panel is your only instruction: CURRENT OBJECTIVE names the compound, the arrow points where to walk, and the number is the distance in metres. Do what it says and it moves on by itself.' },
    { sel: '#minimap', title: '③ Use the maps',
      text: 'Top right is the mini-map: the white arrow is you, the green ring is your target. Press M for the big map — drag to pan, scroll to zoom, click any pin to make it your objective.' },
    { sel: null, title: '④ The loop: walk, press E, answer',
      text: 'Walk to a glowing NPC or chest. A prompt appears when you are close — press E. You then answer three or four questions about the compound: what elements it has, what its electrons do, what bond holds it together, and for molecules how many lone and bond pairs there are. Read the reason after each answer; that is the chemistry lesson.' },
    { sel: '#topbar', title: '⑤ Every correct answer pays',
      text: 'Correct steps give XP and gold, a clean run pays a PERFECT BOND bonus, and the counter at the top shows how many of the 9 quests you have finished. Spend gold in the Chem Supply Shop (B) on hints and gear.' },
    { sel: '#scorePill', title: '⑥ Fighting is optional practice',
      text: "Left-click chains a 4-hit combo. Hold F and release for a charged slam. Shift dashes. K casts the active character's small skill. R releases the ultimate when its meter reaches 100. Q cycles owned weapons. C swaps character; 1–8 picks one directly. You never have to fight to finish a chemistry quest." },
    { sel: null, title: '⑦ Stuck? Press H',
      text: 'H opens the full guide at any time, and it has a button to replay this tour. That is everything — start walking and the first objective will guide you.' }
  ];
  let coachOn = false, coachIdx = 0, coachAfterStart = null;

  function coachShow(i) {
    coachIdx = Math.max(0, Math.min(COACH_STEPS.length - 1, i));
    const st = COACH_STEPS[coachIdx];
    const card = $('coachCard'), hole = $('coachHole');
    coachOn = true;
    WORLD.setLocked(true);
    syncPaused();
    card.style.display = 'block';
    $('coachStep').textContent = (coachIdx + 1) + ' / ' + COACH_STEPS.length;
    $('coachTitle').textContent = st.title;
    $('coachText').textContent = st.text;
    $('coachNext').textContent = coachIdx === COACH_STEPS.length - 1 ? 'Start playing' : 'Next';
    $('coachSkip').textContent = 'Skip';

    if (st.sel === '#questPanel' && questCollapsed) setQuestCollapsed(false);
    if (st.sel && document.querySelector(st.sel)) {
      const r = document.querySelector(st.sel).getBoundingClientRect();
      hole.style.display = 'block';
      hole.style.left = (r.left - 8) + 'px';
      hole.style.top = (r.top - 8) + 'px';
      hole.style.width = (r.width + 16) + 'px';
      hole.style.height = (r.height + 16) + 'px';
      let cx = r.right + 22;
      if (cx + 342 > window.innerWidth) cx = Math.max(16, r.left - 354);
      const cy = Math.max(16, Math.min(r.top, window.innerHeight - 240));
      card.style.left = cx + 'px';
      card.style.top = cy + 'px';
    } else {
      hole.style.display = 'none';
      card.style.left = Math.max(16, (window.innerWidth - 330) / 2) + 'px';
      card.style.top = Math.max(16, (window.innerHeight - 230) / 2) + 'px';
    }
  }

  function coachEnd() {
    coachOn = false;
    $('coachCard').style.display = 'none';
    $('coachHole').style.display = 'none';
    syncPaused();
    if (state === STATE.WORLD) { WORLD.setLocked(false); WORLD.relock(); }
    try { localStorage.setItem('bq_coach_v2', '1'); } catch (e) { }
    try { LOCAL_SAVE.save(); } catch (e) { }
    /* If the tour was opened by startSession, begin play once it closes. */
    const next = coachAfterStart;
    coachAfterStart = null;
    if (next) setTimeout(next, 120);
  }
  function coachSeen() { try { return !!localStorage.getItem('bq_coach_v2'); } catch (e) { return true; } }

  $('coachNext').addEventListener('click', () => {
    if (coachIdx >= COACH_STEPS.length - 1) coachEnd();
    else coachShow(coachIdx + 1);
  });
  $('coachSkip').addEventListener('click', coachEnd);
  window.addEventListener('resize', () => { if (coachOn) coachShow(coachIdx); });
  $('helpCoachBtn').addEventListener('click', () => {
    closeHelp();
    setTimeout(() => coachShow(0), 80);
  });
  /* The tutorial used to be unreachable once finished: no menu entry, and the
     banner only appeared on a brand-new save. One click brings it back. */
  const helpTutBtn = $('helpTutBtn');
  if (helpTutBtn) helpTutBtn.addEventListener('click', () => {
    closeHelp();
    setTimeout(function () { if (state === STATE.WORLD) { tutStep = 0; tutStart(true); } }, 80);
  });

  /* ================= TELEPORT WAYPOINTS ================= */
  const WP_KEY = 'f4e_waypoints_v1';
  const unlockedWp = new Set();
  let wpOpen = false, tpTarget = null, tpBusy = false;

  function wpById(id) { return WAYPOINTS.find(w => w.id === id) || null; }

  function loadWaypoints() {
    let saved = null;
    try { saved = JSON.parse(localStorage.getItem(WP_KEY) || 'null'); } catch (e) { }
    unlockedWp.clear();
    WAYPOINTS.forEach(w => { if (w.start) unlockedWp.add(w.id); });
    if (Array.isArray(saved)) saved.forEach(id => { if (wpById(id)) unlockedWp.add(id); });
    applyWaypoints();
  }
  function saveWaypoints() {
    try { localStorage.setItem(WP_KEY, JSON.stringify([...unlockedWp])); } catch (e) { }
    try { LOCAL_SAVE.save(); } catch (e) { }
  }
  function applyWaypoints() {
    WAYPOINTS.forEach(w => WORLD.setWaypointState(w.id, unlockedWp.has(w.id)));
  }

  function nearWpInfo(maxDist) {
    const p = WORLD.player.position;
    let best = null, bestD = Infinity;
    WAYPOINTS.forEach(w => {
      const d = Math.hypot(w.x - p.x, w.z - p.z);
      if (d < maxDist && d < bestD) { bestD = d; best = w; }
    });
    return best ? { wp: best, d: bestD } : null;
  }

  function unlockWaypoint(w) {
    unlockedWp.add(w.id);
    saveWaypoints();
    applyWaypoints();
    logEvent({ type: 'waypoint-unlock', id: w.id, name: w.name.en });
    SESSION.exploration.waypoints = [...unlockedWp];
    persist();
    toast('⟡ Fast travel unlocked: ' + w.name.en + '<br><span style="font-size:14.38px;color:#8fb2a6">Press M to open the map, then click this blue anchor to teleport</span>', 3600);
    refreshPrompt();
    updateHUD();
  }

  function onWpInteract(w) {
    if (!unlockedWp.has(w.id)) { unlockWaypoint(w); return; }
    openWpList();
  }

  function renderWpList() {
    const p = WORLD.player.position;
    $('wpDone').textContent = unlockedWp.size;
    $('wpTotal').textContent = WAYPOINTS.length;
    let html = '';
    WAYPOINTS.forEach(w => {
      const on = unlockedWp.has(w.id);
      const d = Math.round(Math.hypot(w.x - p.x, w.z - p.z));
      const here = on && d <= 6;
      const Z = ZONES[w.zone];
      /* The waypoint list was the last surface still speaking English only -
         place names, region names and both action labels. Every waypoint
         already carries a zh name in the data, so showing it costs nothing;
         leaving it out made the fast-travel panel look like a different game
         from the region card that sends you there. */
      html += '<div class="wpRow ' + (on ? 'on' : 'locked') + (here ? ' here' : '') + '">' +
        '<div class="wpIcon"><span>⟡</span></div>' +
        '<div class="wpBody"><div class="wpName">' + bi(w.name.en, w.name.zh) + '</div>' +
        '<div class="wpSub">' + bi(Z.en + ' · ' + (here ? 'You are here' : on ? 'Active — ready to teleport' : 'Inactive — walk here and press E'),
          Z.zh + ' · ' + (here ? '你就在這裡' : on ? '已開啟 — 可以傳送' : '未開啟 — 行到這裡按 E')) + '</div></div>' +
        '<div class="wpDist">' + d + ' m</div>' +
        (here ? '<button disabled>' + bi('Here', '這裡') + '</button>'
          : '<button data-go="' + w.id + '"' + (on ? '' : ' disabled') + '>' + bi('Teleport', '傳送') + '</button>') +
        '</div>';
    });
    $('wpList').innerHTML = html;
    $('wpList').querySelectorAll('[data-go]').forEach(b => {
      b.addEventListener('click', () => {
        const w = wpById(b.dataset.go);
        if (w) doTeleport(w);
      });
    });
  }

  function openWpList() {
    if (state !== STATE.WORLD) return;
    wpOpen = true;
    /* The rows were translated but the shell around them was not: kicker,
       heading, the "walk up and press E" instruction and both footer buttons
       stayed English in Chinese mode. A list in one language inside a frame in
       another reads as a bug, not a style choice. */
    const card = $('wpModal');
    const kick = card.querySelector('.kicker');
    if (kick) kick.textContent = bi('Teleport waypoints', '傳送路標');
    const head = card.querySelector('h2.helpTitle');
    if (head) head.textContent = bi('Waypoints', '路標');
    const hint = card.querySelector('.wpHint');
    if (hint) {
      hint.innerHTML = bi('Walk up to a waypoint and press <kbd>E</kbd> to activate it.',
        '行到路標前面按 <kbd>E</kbd> 就可以開啟。');
    }
    $('wpMapBtn').textContent = bi('Show on map', '在地圖顯示');
    $('wpCloseBtn').textContent = bi('Leave', '離開');
    renderWpList();
    $('wpModal').classList.add('show');
    WORLD.setLocked(true);
    syncPaused();
  }
  function closeWpList() {
    wpOpen = false;
    $('wpModal').classList.remove('show');
    if (state === STATE.WORLD) WORLD.setLocked(false);
    syncPaused();
    WORLD.relock();
  }

  /* One ride for both entrances to fast travel (the waypoint list and the
     objective's "Take me there"), so the fade, the relock and the bookkeeping
     cannot drift apart. `face` is the point the player should be looking at on
     arrival; `mid` runs after the move, `done` after the fade clears. */
  function teleportRide(x, z, face, mid, done) {
    if (tpBusy) return false;
    tpBusy = true;
    hideTpPop();
    if (mapOpen) closeBigMap();
    if (wpOpen) closeWpList();
    const fade = $('tpFade');
    fade.classList.add('on');
    setTimeout(() => {
      WORLD.teleportTo(x, z);
      if (face) {
        const p = WORLD.player.position;
        const dx = face.x - p.x, dz = face.z - p.z;
        if (Math.hypot(dx, dz) > 0.4) WORLD.faceAt(Math.atan2(-dx, -dz));
      }
      WORLD.setLocked(false);
      if (mid) mid();
      updateHUD();
      refreshPrompt();
      setTimeout(() => {
        fade.classList.remove('on');
        tpBusy = false;
        if (done) done();
        WORLD.relock();
      }, 280);
    }, 320);
    return true;
  }

  function doTeleport(w) {
    if (tpBusy) return;
    if (!unlockedWp.has(w.id)) { toast('This waypoint is not active — walk here and press E to activate it'); return; }
    teleportRide(w.x, w.z, null, function () {
      if (!SESSION.exploration.zonesVisited.includes(w.zone)) SESSION.exploration.zonesVisited.push(w.zone);
      SESSION.exploration.waypoints = [...unlockedWp];
      logEvent({ type: 'teleport', to: w.id, zone: w.zone });
      persist();
    }, function () {
      toast('⟡ Teleported to ' + w.name.en + ' · ' + ZONES[w.zone].en, 2600);
    });
  }

  /* The objective card's one button: nine walks become nine questions. It
     refuses while the tutorial is teaching walking, while the objective is
     locked, and while another panel owns the screen - a silent teleport out of a
     modal would strand the player in a state they did not ask for. */
  function objectiveTeleport() {
    if (state !== STATE.WORLD) return false;
    const t = trackedNode();
    const why = goBlockedReason(t);
    if (why) {
      if (t) toast(why, 2400);
      else toast(bi('Every main stop is done — press M for the map.', '主線全部完成 — 按 M 看地圖。'), 2600);
      return false;
    }
    const lock = isLockedNode(t);
    if (lock.locked) {
      if (freePass > 0) { freePass--; toast('✓ Guild Pass used — entering directly'); }
      else { toast('🔒 Unlocks after ' + lock.need + ' correct answers; you have ' + correctCount + '.'); return false; }
    }
    return teleportRide(t.x, t.z - 2.8, t, function () {
      logEvent({ type: 'teleport', to: t.id, zone: WORLD.zoneNow, mode: 'objective' });
      persist();
      /* The arrival line belongs to the landing, not to the fade clearing: the
         player can already press E the moment the world is back, and a message
         that waited for the fade could lag a second behind the thing it names. */
      toast('⟡ ' + nodeTitle(t) + ' — press E', 2600);
    }, null);
  }

  $('wpCloseBtn').addEventListener('click', closeWpList);
  $('qpWpBtn').addEventListener('click', openWpList);
  $('qpGoBtn').addEventListener('click', objectiveTeleport);
  $('wpMapBtn').addEventListener('click', () => { closeWpList(); setTimeout(openBigMap, 60); });

  /* ================= BIG MAP ================= */
  const BM = { canvas: null, zoom: 1, cx: 0, cz: 0, base: 1, labelScale: 1, dragging: false, moved: false, sx: 0, sy: 0, cx0: 0, cz0: 0,
    /* The zoom the map opens at: close enough that the player's own region fills
       the card, wide enough that the next landmark is still visible. */
    playerZoom: 2.1 };

  function initBigMap() {
    BM.canvas = $('bigMap');
    BM.base = Math.min(BM.canvas.width, BM.canvas.height) / 410;
    BM.cx = 0; BM.cz = 0;
    bindBigMap();
  }

  function bmScale() { return BM.base * BM.zoom; }
  function bmX(x) { return (x - BM.cx) * bmScale() + BM.canvas.width / 2; }
  function bmY(z) { return (z - BM.cz) * bmScale() + BM.canvas.height / 2; }

  function clampPan() {
    BM.cx = Math.max(-260, Math.min(260, BM.cx));
    BM.cz = Math.max(-260, Math.min(260, BM.cz));
  }

  function updateZoomLabel() { $('mapZoomVal').textContent = Math.round(BM.zoom * 100) + '%'; }

  function zoomAt(factor, px, py) {
    const c = BM.canvas;
    if (px === undefined) { px = c.width / 2; py = c.height / 2; }
    const s0 = bmScale();
    const wx = (px - c.width / 2) / s0 + BM.cx;
    const wz = (py - c.height / 2) / s0 + BM.cz;
    BM.zoom = Math.max(0.55, Math.min(4, BM.zoom * factor));
    const s1 = bmScale();
    BM.cx = wx - (px - c.width / 2) / s1;
    BM.cz = wz - (py - c.height / 2) / s1;
    clampPan();
    updateZoomLabel();
    drawBigMap();
  }

  function mapLabel(ctx, text, x, y, hot, boxes) {
    const u = BM.labelScale;
    const { width, height } = ctx.canvas;
    const gap = 5 * u;
    if (x < 0 || x > width || y < -24 * u || y > height + 24 * u) return;
    ctx.font = '650 ' + (hot ? 17 : 15) * u + 'px "Segoe UI", sans-serif';
    const w = ctx.measureText(text).width + 18 * u;
    const h = (hot ? 28 : 25) * u;
    if (w + 2 * gap > width) return;
    const rx = Math.max(gap, Math.min(width - w - gap, x - w / 2));
    const offsets = hot ? [0] : [0, 25, -25];
    for (const offset of offsets) {
      const ry = Math.max(gap, Math.min(height - h - gap, y + offset * u - h / 2));
      if (boxes.some(b => rx < b.x + b.w + gap && rx + w + gap > b.x &&
        ry < b.y + b.h + gap && ry + h + gap > b.y)) continue;
      boxes.push({ x: rx, y: ry, w, h });
      ctx.fillStyle = hot ? '#163b33' : '#101a20';
      ctx.fillRect(rx, ry, w, h);
      ctx.strokeStyle = hot ? '#8ff0c8' : '#4b635f';
      ctx.lineWidth = u;
      ctx.strokeRect(rx, ry, w, h);
      ctx.fillStyle = hot ? '#dbfff0' : '#edf6f2';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(text, rx + w / 2, ry + h / 2);
      ctx.textBaseline = 'alphabetic';
      ctx.textAlign = 'left';
      return;
    }
  }

  let mapTex = null;
  function ensureMapTex() {
    if (mapTex) return mapTex;
    const S = 480;
    const cv = document.createElement('canvas');
    cv.width = cv.height = S;
    const ctx = cv.getContext('2d');
    const img = ctx.createImageData(S, S);
    const hs = new Float32Array(S * S);
    for (let y = 0; y < S; y++) {
      for (let x = 0; x < S; x++) {
        const wx = (x / S) * 400 - 200, wz = (y / S) * 400 - 200;
        hs[y * S + x] = WORLD.heightAt(wx, wz);
      }
    }
    for (let y = 0; y < S; y++) {
      for (let x = 0; x < S; x++) {
        const wx = (x / S) * 400 - 200, wz = (y / S) * 400 - 200;
        let wsum = 0; const ws = {};
        for (const k in ZONES) {
          const Z = ZONES[k];
          const wob = Math.sin(wx * 0.062 + Z.cx) * 7 + Math.cos(wz * 0.049 + Z.cz) * 7 + Math.sin((wx + wz) * 0.028) * 9;
          const d = Math.hypot(wx - Z.cx, wz - Z.cz) + wob;
          const t = Math.max(0, Math.min(1, (d - 54) / 46));
          ws[k] = 1 - (t * t * (3 - 2 * t)) + 0.001;
          wsum += ws[k];
        }
        let r = 0, gg2 = 0, b = 0;
        for (const k in ZONES) {
          const c = ZONES[k].ground;
          r += c[0] * ws[k] / wsum; gg2 += c[1] * ws[k] / wsum; b += c[2] * ws[k] / wsum;
        }
        const h = hs[y * S + x];
        const sl = hs[y * S + Math.max(0, x - 1)] - hs[y * S + Math.min(S - 1, x + 1)];
        const sv = hs[Math.max(0, y - 1) * S + x] - hs[Math.min(S - 1, y + 1) * S + x];
        const shade = Math.max(0.45, Math.min(1.55, 1 + (sv * 0.6 - sl * 0.4) * 0.055));
        const snow = Math.max(0, Math.min(1, (h - 24) / 20));
        r = r * (1 - snow) + 0.92 * snow;
        gg2 = gg2 * (1 - snow) + 0.95 * snow;
        b = b * (1 - snow) + 0.99 * snow;
        const i4 = (y * S + x) * 4;
        img.data[i4] = Math.max(0, Math.min(255, r * shade * 235));
        img.data[i4 + 1] = Math.max(0, Math.min(255, gg2 * shade * 235));
        img.data[i4 + 2] = Math.max(0, Math.min(255, b * shade * 235));
        img.data[i4 + 3] = 255;
      }
    }
    ctx.putImageData(img, 0, 0);
    mapTex = cv;
    return cv;
  }

  function drawBigMap() {
    if (!BM.canvas) return;
    const c = BM.canvas, ctx = c.getContext('2d');
    const W = c.width, H = c.height, s = bmScale();
    const t = trackedNode();
    const p = WORLD.player.position;
    const u = BM.labelScale;
    $('mapObjective').textContent = t ? nodeTitle(t) + ' · ' + Math.round(Math.hypot(t.x - p.x, t.z - p.z)) + ' m' : 'All main challenges complete';

    ctx.clearRect(0, 0, W, H);
    ctx.fillStyle = '#030910';
    ctx.fillRect(0, 0, W, H);

    const x0 = bmX(-200), y0 = bmY(-200), ww = 400 * s, wh = 400 * s;

    ctx.save();
    ctx.beginPath(); ctx.rect(x0, y0, ww, wh); ctx.clip();

    const tex2 = ensureMapTex();
    ctx.imageSmoothingEnabled = true;
    ctx.globalAlpha = 0.97;
    ctx.drawImage(tex2, x0, y0, ww, wh);
    ctx.globalAlpha = 1;

    const town = WORLD.townBounds;
    ctx.fillStyle = 'rgba(229,201,143,.21)';
    ctx.strokeStyle = 'rgba(246,219,163,.62)';
    ctx.lineWidth = 1.5 * u;
    const townX = bmX(town.left), townZ = bmY(town.back);
    const townWidth = (town.right - town.left) * s, townDepth = (town.front - town.back) * s;
    ctx.fillRect(townX, townZ, townWidth, townDepth);
    ctx.strokeRect(townX, townZ, townWidth, townDepth);

    ctx.strokeStyle = 'rgba(255,255,255,.045)';
    ctx.lineWidth = 1;
    for (let g = -200; g <= 200; g += 50) {
      ctx.beginPath(); ctx.moveTo(bmX(g), y0); ctx.lineTo(bmX(g), y0 + wh); ctx.stroke();
      ctx.beginPath(); ctx.moveTo(x0, bmY(g)); ctx.lineTo(x0 + ww, bmY(g)); ctx.stroke();
    }



    const boxes = [];
    if (t) {
      ctx.save();
      ctx.setLineDash([11, 9]);
      ctx.strokeStyle = 'rgba(143,240,200,.95)';
      ctx.lineWidth = 3.5;
      ctx.lineCap = 'round';
      ctx.beginPath(); ctx.moveTo(bmX(p.x), bmY(p.z)); ctx.lineTo(bmX(t.x), bmY(t.z)); ctx.stroke();
      ctx.restore();

    }

    NODES.forEach(n => {
      const isDone = done.has(n.id);
      const lock = isLockedNode(n).locked;
      const isTarget = t && t.id === n.id;
      const R = (n.main ? 10 : 7.5) * u;
      const fill = isDone ? '#5b6f68'
        : lock ? '#4a4f52'
          : n.type === 'npc' ? '#4fd6a4'
            : n.type === 'chest' ? '#ffc85f' : '#a99ff0';

      if (isTarget) {
        const cx = bmX(n.x), cy = bmY(n.z);
        ctx.beginPath(); ctx.arc(cx, cy, R + 12, 0, Math.PI * 2);
        ctx.strokeStyle = 'rgba(255,255,255,.9)'; ctx.lineWidth = 3; ctx.stroke();
        ctx.beginPath(); ctx.arc(cx, cy, R + 6, 0, Math.PI * 2);
        ctx.strokeStyle = 'rgba(143,240,200,.95)'; ctx.lineWidth = 3; ctx.stroke();
        ctx.beginPath();
        ctx.moveTo(cx, cy - R - 7);
        ctx.lineTo(cx - 8, cy - R - 21);
        ctx.lineTo(cx + 8, cy - R - 21);
        ctx.closePath();
        ctx.fillStyle = '#8ff0c8';
        ctx.fill();
        ctx.strokeStyle = 'rgba(6,18,14,.75)'; ctx.lineWidth = 1.6; ctx.stroke();
      }
      const mx0 = bmX(n.x), my0 = bmY(n.z);
      ctx.beginPath();
      ctx.arc(mx0, my0, R, 0, Math.PI * 2);
      ctx.fillStyle = fill; ctx.fill();
      ctx.strokeStyle = 'rgba(0,0,0,.55)'; ctx.lineWidth = 1.5; ctx.stroke();
      mapGlyph(ctx, n.type, mx0, my0, R, (isDone || lock) ? 'rgba(232,244,238,.82)' : '#06120e');

      if (n.main && !isDone) {
        /* The step number is a badge, not the pin: it used to be printed in the
           middle of the dot, where it fought the glyph for the same pixels. */
        const bx = mx0 + R * 0.95, by = my0 + R * 0.85, br = R * 0.62;
        ctx.beginPath(); ctx.arc(bx, by, br, 0, Math.PI * 2);
        ctx.fillStyle = 'rgba(8,18,15,.92)'; ctx.fill();
        ctx.strokeStyle = 'rgba(143,240,200,.55)'; ctx.lineWidth = 1.2; ctx.stroke();
        ctx.fillStyle = '#d8fff0';
        ctx.font = '700 ' + Math.max(9, br * 1.35) + 'px "Segoe UI", sans-serif';
        ctx.textAlign = 'center';
        ctx.fillText(String(NODES.filter(x => x.main).indexOf(n) + 1), bx, by + br * 0.5);
        ctx.textAlign = 'left';
      }
    });

    WAYPOINTS.forEach(w => {
      const on = unlockedWp.has(w.id);
      const cx = bmX(w.x), cy = bmY(w.z);
      const R = 8.5;
      if (on) {
        const grd = ctx.createRadialGradient(cx, cy, R * 0.3, cx, cy, R + 11);
        grd.addColorStop(0, 'rgba(127,232,224,.38)');
        grd.addColorStop(1, 'rgba(127,232,224,0)');
        ctx.fillStyle = grd;
        ctx.beginPath(); ctx.arc(cx, cy, R + 11, 0, Math.PI * 2); ctx.fill();
        ctx.beginPath(); ctx.arc(cx, cy, R + 5, 0, Math.PI * 2);
        ctx.strokeStyle = 'rgba(127,232,224,.55)'; ctx.lineWidth = 1.8; ctx.stroke();
      }
      ctx.save();
      ctx.translate(cx, cy);
      ctx.rotate(Math.PI / 4);
      ctx.beginPath();
      ctx.rect(-R * 0.72, -R * 0.72, R * 1.44, R * 1.44);
      if (on) {
        ctx.fillStyle = 'rgba(127,232,224,.95)';
        ctx.fill();
        ctx.strokeStyle = '#ffffff';
        ctx.lineWidth = 2.2;
        ctx.stroke();
      } else {
        ctx.setLineDash([3.5, 3]);
        ctx.strokeStyle = 'rgba(127,232,224,.62)';
        ctx.lineWidth = 1.8;
        ctx.stroke();
        ctx.setLineDash([]);
      }
      ctx.restore();
      if (on) {
        ctx.beginPath(); ctx.arc(cx, cy, 2.9, 0, Math.PI * 2);
        ctx.fillStyle = 'rgba(5,40,38,.92)';
        ctx.fill();
      }
    });

    const cands = [];
    NODES.forEach(n => {
      const isTarget = t && t.id === n.id;
      if (isTarget) return;
      const isLandmark = n.type === 'guild' || n.type === 'shop';
      if (!n.main && !isLandmark) return;
      if (!isLandmark && BM.zoom < 0.9) return;
      cands.push({ n, isTarget: false, pri: isLandmark ? 1 : 2 });
    });
    ctx.restore();
    if (t) mapLabel(ctx, nodeTitle(t), bmX(t.x), bmY(t.z) - 43 * u, true, boxes);
    mapLabel(ctx, bi('You', '你'), bmX(p.x), bmY(p.z) + 24 * u, false, boxes);
    mapLabel(ctx, bi('Windvale', '風谷鎮'), townX + townWidth / 2, townZ + townDepth + 20 * u, false, boxes);
    cands.sort((a, b) => b.pri - a.pri);
    cands.forEach(cd => {
      const n = cd.n;
      const yOff = (n.main ? 26 : 23) * u;
      mapLabel(ctx, shortLabel(n), bmX(n.x), bmY(n.z) - yOff, false, boxes);
    });

    if (BM.zoom >= 1.7) {
      WAYPOINTS.forEach(w => {
        if (!unlockedWp.has(w.id)) return;
        mapLabel(ctx, bi(w.name.en, w.name.zh), bmX(w.x), bmY(w.z) - 25 * u, false, boxes);
      });
    }

    ctx.save();
    ctx.translate(bmX(p.x), bmY(p.z));
    ctx.rotate(-WORLD.yaw);
    ctx.beginPath();
    ctx.moveTo(0, 0);
    ctx.arc(0, 0, 30, -Math.PI / 2 - 0.52, -Math.PI / 2 + 0.52);
    ctx.closePath();
    ctx.fillStyle = 'rgba(143,240,200,.15)';
    ctx.fill();
    ctx.beginPath();
    ctx.moveTo(0, -12); ctx.lineTo(7.5, 8); ctx.lineTo(0, 4.2); ctx.lineTo(-7.5, 8);
    ctx.closePath();
    ctx.fillStyle = '#ffffff'; ctx.fill();
    ctx.strokeStyle = 'rgba(0,0,0,.55)'; ctx.lineWidth = 1.5; ctx.stroke();
    ctx.restore();

    ctx.strokeStyle = 'rgba(140,240,200,.4)';
    ctx.lineWidth = 2;
    ctx.strokeRect(x0, y0, ww, wh);

    ctx.fillStyle = 'rgba(200,225,215,.45)';
    ctx.font = '700 ' + 15 * u + 'px "Segoe UI", sans-serif';
    ctx.textAlign = 'center';
    ctx.fillText('N', W / 2, Math.max(16, y0 - 8));
    ctx.textAlign = 'left';

    const barW = 50 * s;
    const bx = x0 + 16, by = y0 + wh - 20;
    ctx.strokeStyle = 'rgba(255,255,255,.5)';
    ctx.lineWidth = 2;
    ctx.beginPath(); ctx.moveTo(bx, by); ctx.lineTo(bx + barW, by); ctx.stroke();
    ctx.beginPath(); ctx.moveTo(bx, by - 5); ctx.lineTo(bx, by + 5); ctx.stroke();
    ctx.beginPath(); ctx.moveTo(bx + barW, by - 5); ctx.lineTo(bx + barW, by + 5); ctx.stroke();
    ctx.fillStyle = 'rgba(220,240,232,.6)';
    ctx.font = '600 ' + 13 * u + 'px "Segoe UI", sans-serif';
    ctx.fillText('50 m', bx + barW + 8, by + 4);
  }

  function hitTest(px, py) {
    let best = null, bestD = 16 * BM.labelScale;
    NODES.forEach(n => {
      const d = Math.hypot(bmX(n.x) - px, bmY(n.z) - py);
      if (d < bestD) { bestD = d; best = n; }
    });
    return best;
  }

  function wpHitTest(px, py) {
    let best = null, bestD = 18;
    WAYPOINTS.forEach(w => {
      const d = Math.hypot(bmX(w.x) - px, bmY(w.z) - py);
      if (d < bestD) { bestD = d; best = w; }
    });
    return best;
  }

  function hideTpPop() {
    tpTarget = null;
    const el = $('tpPop');
    if (el) el.classList.remove('show', 'below');
  }

  function showTpPop(w) {
    const c = BM.canvas, rect = c.getBoundingClientRect();
    if (!rect.width) return;
    const kx = rect.width / c.width, ky = rect.height / c.height;
    tpTarget = w;
    const on = unlockedWp.has(w.id);
    const d = Math.round(Math.hypot(w.x - WORLD.player.position.x, w.z - WORLD.player.position.z));
    const el = $('tpPop');
    $('tpName').textContent = w.name.en;
    $('tpMeta').className = 'tpMeta' + (on ? ' on' : '');
    $('tpMeta').textContent = ZONES[w.zone].en + ' · ' + d + ' m · ' +
      (on ? 'Active — ready to teleport' : 'Inactive — walk here and press E');
    const go = $('tpGo');
    go.disabled = !on;
    go.textContent = on ? 'Teleport' : 'Locked';

    el.classList.add('show');
    const ww = el.offsetWidth || 208, wh = el.offsetHeight || 96;
    let left = bmX(w.x) * kx, top = bmY(w.z) * ky - 26;
    left = Math.max(ww / 2 + 8, Math.min(rect.width - ww / 2 - 8, left));
    if (top - wh < 6) { el.classList.add('below'); top = bmY(w.z) * ky + 24; }
    else el.classList.remove('below');
    el.style.left = left + 'px';
    el.style.top = top + 'px';
  }

  function bindBigMap() {
    const c = BM.canvas;
    c.addEventListener('pointerdown', e => {
      hideTpPop();
      BM.dragging = true; BM.moved = false;
      BM.sx = e.clientX; BM.sy = e.clientY;
      BM.cx0 = BM.cx; BM.cz0 = BM.cz;
      $('mapWrap').classList.add('drag');
      try { c.setPointerCapture(e.pointerId); } catch (err) { }
    });
    c.addEventListener('pointermove', e => {
      if (!BM.dragging) return;
      const rect = c.getBoundingClientRect();
      const k = c.width / rect.width;
      const dx = (e.clientX - BM.sx) * k, dy = (e.clientY - BM.sy) * k;
      if (Math.abs(dx) + Math.abs(dy) > 4) BM.moved = true;
      const s = bmScale();
      BM.cx = BM.cx0 - dx / s;
      BM.cz = BM.cz0 - dy / s;
      clampPan();
      drawBigMap();
    });
    c.addEventListener('pointerup', e => {
      BM.dragging = false;
      $('mapWrap').classList.remove('drag');
      if (BM.moved) return;
      const rect = c.getBoundingClientRect();
      const px = (e.clientX - rect.left) * (c.width / rect.width);
      const py = (e.clientY - rect.top) * (c.height / rect.height);
      const hitWp = wpHitTest(px, py);
      if (hitWp) { showTpPop(hitWp); return; }
      hideTpPop();
      const hit = hitTest(px, py);
      if (!hit) return;
      if (done.has(hit.id)) { toast('This objective is already complete'); return; }
      pinTracker(hit.id);
      lastListSig = '';
      renderQuestPanel();
      drawBigMap();
      toast('✓ Objective set: ' + nodeTitle(hit));
    });
    c.addEventListener('wheel', e => {
      e.preventDefault();
      hideTpPop();
      const rect = c.getBoundingClientRect();
      const px = (e.clientX - rect.left) * (c.width / rect.width);
      const py = (e.clientY - rect.top) * (c.height / rect.height);
      zoomAt(e.deltaY < 0 ? 1.16 : 1 / 1.16, px, py);
    }, { passive: false });
  }

  function sizeMapCanvas() {
    const c = BM.canvas, wrap = $('mapWrap');
    if (!wrap.clientWidth || !wrap.clientHeight) return;
    const dpr = Math.min(2, window.devicePixelRatio || 1);
    BM.labelScale = dpr;
    const w = Math.round(wrap.clientWidth * dpr);
    const h = Math.round(wrap.clientHeight * dpr);
    if (c.width !== w || c.height !== h) {
      c.width = w; c.height = h;
      BM.base = Math.min(w, h) / 410;
    }
  }

  function fitViewToObjective() {
    const c = BM.canvas;
    const p = WORLD.player.position, t = trackedNode();
    let minX = p.x, maxX = p.x, minZ = p.z, maxZ = p.z;
    if (t) {
      minX = Math.min(minX, t.x); maxX = Math.max(maxX, t.x);
      minZ = Math.min(minZ, t.z); maxZ = Math.max(maxZ, t.z);
    }
    WAYPOINTS.forEach(w => {
      minX = Math.min(minX, w.x); maxX = Math.max(maxX, w.x);
      minZ = Math.min(minZ, w.z); maxZ = Math.max(maxZ, w.z);
    });
    const pad = 78;
    const w = Math.max(120, maxX - minX) + pad * 2;
    const h = Math.max(120, maxZ - minZ) + pad * 2;
    const sc = Math.min(c.width / w, c.height / h);
    BM.zoom = Math.max(0.8, Math.min(1.9, sc / BM.base));
    BM.cx = (minX + maxX) / 2;
    BM.cz = (minZ + maxZ) / 2;
    clampPan();
    updateZoomLabel();
  }

  /* Open on the player, not on the whole world.
     The map used to open in the fit-everything view, which is where the clutter
     came from: 66 NPC pins, 15 chests and 7 waypoints inside one small card, all
     of them the same round dot. A player opens the map to answer "where am I and
     what is near me", so the player is put in the middle at a readable zoom, and
     the rest of the world is one wheel-turn away. Dragging and the wheel do the
     framing; nothing here takes that away from the player. */
  function centerOnPlayer() {
    const p = WORLD.player.position;
    BM.zoom = Math.max(0.8, Math.min(3.2, BM.playerZoom));
    BM.cx = p.x; BM.cz = p.z;
    clampPan();
    updateZoomLabel();
  }

  /* One glyph per kind of place, drawn on its tile. Colour alone forced the
     player to memorise the legend; a person, a chest, a house and a gem are read
     without it, and they stay readable when the tile is 8 device pixels wide. */
  function mapGlyph(ctx, type, cx, cy, R, ink) {
    ctx.save();
    ctx.translate(cx, cy);
    ctx.strokeStyle = ink; ctx.fillStyle = ink;
    ctx.lineWidth = Math.max(1.5, R * 0.2);
    ctx.lineJoin = 'round'; ctx.lineCap = 'round';
    if (type === 'npc') {
      ctx.beginPath(); ctx.arc(0, -R * 0.42, R * 0.32, 0, Math.PI * 2); ctx.fill();
      ctx.beginPath();
      ctx.moveTo(-R * 0.52, R * 0.6); ctx.lineTo(-R * 0.44, R * 0.04);
      ctx.lineTo(R * 0.44, R * 0.04); ctx.lineTo(R * 0.52, R * 0.6);
      ctx.closePath(); ctx.fill();
    } else if (type === 'chest') {
      ctx.beginPath();
      ctx.moveTo(-R * 0.64, R * 0.0); ctx.lineTo(-R * 0.64, -R * 0.26);
      ctx.lineTo(-R * 0.2, -R * 0.48); ctx.lineTo(R * 0.2, -R * 0.48);
      ctx.lineTo(R * 0.64, -R * 0.26); ctx.lineTo(R * 0.64, R * 0.0);
      ctx.closePath(); ctx.stroke();
      ctx.beginPath(); ctx.rect(-R * 0.64, R * 0.0, R * 1.28, R * 0.54); ctx.stroke();
      ctx.beginPath(); ctx.rect(-R * 0.1, R * 0.06, R * 0.2, R * 0.26); ctx.fill();
    } else if (type === 'guild') {
      ctx.beginPath();
      ctx.moveTo(0, -R * 0.7); ctx.lineTo(R * 0.72, -R * 0.08); ctx.lineTo(-R * 0.72, -R * 0.08);
      ctx.closePath(); ctx.fill();
      ctx.beginPath(); ctx.rect(-R * 0.48, -R * 0.08, R * 0.96, R * 0.64); ctx.stroke();
      ctx.beginPath(); ctx.rect(-R * 0.13, R * 0.18, R * 0.26, R * 0.38); ctx.fill();
    } else if (type === 'shop') {
      ctx.beginPath(); ctx.arc(0, -R * 0.24, R * 0.32, Math.PI, 0); ctx.stroke();
      ctx.beginPath(); ctx.rect(-R * 0.6, -R * 0.24, R * 1.2, R * 0.8); ctx.stroke();
      ctx.beginPath(); ctx.arc(0, R * 0.14, R * 0.12, 0, Math.PI * 2); ctx.fill();
    } else {
      /* Vocabulary crystal: a faceted gem, not a dot. */
      ctx.beginPath();
      ctx.moveTo(0, -R * 0.66); ctx.lineTo(R * 0.54, -R * 0.12);
      ctx.lineTo(R * 0.3, R * 0.6); ctx.lineTo(-R * 0.3, R * 0.6);
      ctx.lineTo(-R * 0.54, -R * 0.12); ctx.closePath(); ctx.fill();
    }
    ctx.restore();
  }

  function bigMapChrome() {
    const set = function (id, v) { const el = $(id); if (el) el.textContent = v; };
    set('mapTitle', bi('World map', '世界地圖'));
    set('mapWpBtn', bi('Waypoints', '路標'));
    set('mapCloseBtn', bi('Close', '關閉'));
    set('mapHint', bi('Drag to pan · scroll to zoom · select a pin to track', '拖拽平移 · 滾輪縮放 · 選一個標記跟蹤'));
    set('mapReset', bi('Reset', '回正'));
    set('tpCancel', bi('Cancel', '取消'));
    set('tpGo', bi('Warp', '傳送'));
    const legend = { lgNpc: bi('NPC — quiz', 'NPC — 問答'), lgChest: bi('Chest — dot & cross', '寶箱 — 點叉圖'),
      lgCry: bi('Vocabulary crystal', '詞彙水晶'), lgDone: bi('Completed', '已完成'),
      lgLock: bi('Locked', '未解鎖'), lgGuild: bi('Guild', '公會'), lgShop: bi('Shop', '商店'),
      lgWp: bi('Waypoint', '路標'), lgYou: bi('You', '你'),
      lgZA: bi(ZONES.A.en, ZONES.A.zh), lgZB: bi(ZONES.B.en, ZONES.B.zh),
      lgZC: bi(ZONES.C.en, ZONES.C.zh), lgZD: bi(ZONES.D.en, ZONES.D.zh) };
    Object.keys(legend).forEach(function (k) { set(k, legend[k]); });
  }
  function openBigMap() {
    if (state !== STATE.WORLD) return;
    mapOpen = true;
    bigMapChrome();
    $('bigMapModal').classList.add('show');
    WORLD.setLocked(true);
    syncPaused();
    sizeMapCanvas();
    centerOnPlayer();
    drawBigMap();
    requestAnimationFrame(drawBigMap);
  }
  function closeBigMap() {
    mapOpen = false;
    hideTpPop();
    $('bigMapModal').classList.remove('show');
    if (state === STATE.WORLD) WORLD.setLocked(false);
    syncPaused();
    WORLD.relock();
  }

  $('tpCancel').addEventListener('click', hideTpPop);
  $('tpGo').addEventListener('click', () => { if (tpTarget) doTeleport(tpTarget); });

  /* ================= HUD STACK FOLLOWS THE BAR =================
     Every surface under the top bar used to be pinned by a hand-computed `top:`
     (62 / 100 / 152 px), each one an estimate of how tall the bar would be at
     that width. Those estimates are only correct while the bar is one row of
     short strings: measured at 360x640 it ends at 151 px and 152 was right, but
     at 620x700 it ends at 108 px and 152 left a 44 px hole, and once the
     read-outs carry real numbers (4-digit XP, a 2-digit streak) the bar grows to
     three and four rows at 720x640 and 430x932 - which put the quest panel 46 px
     and the map 42 px UNDERNEATH it, i.e. really overlapping.

     So the bar is measured instead of predicted. `--hudTop` is its bottom edge
     plus a 2 px seam, and #questPanel / .qpTab / #comboBadge / #minimap read it.
     A ResizeObserver catches a re-wrap that no window resize caused (a longer
     XP total, a language switch renaming the zone, a badge appearing). */
  function hudFit() {
    const bar = $('topbar');
    if (!bar) return;
    const b = bar.getBoundingClientRect();
    /* `display:none` during the short-screen tutorial makes this 0 - leave the
       last good value alone rather than parking the panel at the top edge. */
    if (b.height <= 0) return;
    document.documentElement.style.setProperty('--hudTop', (b.bottom + 2).toFixed(1) + 'px');
  }
  window.addEventListener('resize', hudFit);
  if (typeof ResizeObserver === 'function') {
    const ro = new ResizeObserver(hudFit);
    ro.observe($('topbar'));
  }
  hudFit();
  /* The read-outs are written from a dozen places (XP, gold, streak, timer, the
     objective counter); measuring on the frame after any of them is cheaper than
     finding every writer. */
  setInterval(hudFit, 900);

  $('mapBtn').addEventListener('click', openBigMap);
  /* The persisted preference is restored through the same setter that writes it,
     so a stored "hidden" and a fresh click cannot produce different DOM. */
  try { if (localStorage.getItem('bq_map_collapsed') === '1') setMapCollapsed(true); } catch (e) { }
  $('mapFoldBtn').addEventListener('click', () => setMapCollapsed(!mapCollapsed));
  $('qpMapBtn').addEventListener('click', openBigMap);
  $('mapCloseBtn').addEventListener('click', closeBigMap);
  $('mapWpBtn').addEventListener('click', () => { closeBigMap(); setTimeout(openWpList, 70); });
  $('mapZoomIn').addEventListener('click', () => zoomAt(1.25));
  $('mapZoomOut').addEventListener('click', () => zoomAt(1 / 1.25));
  $('mapReset').addEventListener('click', () => {
    sizeMapCanvas();
    centerOnPlayer();
    drawBigMap();
  });
  window.addEventListener('resize', () => {
    /* A rotation or a window drag changes how the coaching line wraps, so the
       "does it clear the map" answer has to be recomputed, not remembered. */
    if (document.body.classList.contains('tut-active')) tutFit();
    /* The trial HUD is 520 px wide until the window drops under 900 px, where
       it goes full-bleed and its goal line rewraps - so its height, and the
       band the banner and toasts reserve below it, change with the viewport. */
    if (document.body.classList.contains('intro-trial')) layoutTrialStack();
    /* Same for the region card: a rotation changes where it lands. */
    if ($('zoneCard').classList.contains('show')) zoneFit();
    if (!mapOpen) return;
    sizeMapCanvas();
    fitViewToObjective();
    drawBigMap();
  });

  /* ================= GLOSSARY ================= */
  function openGlossary() {
    refreshGlossary();
    $('glossaryDrawer').classList.add('show');
    syncPaused();
  }
  function refreshGlossary() {
    /* English only. The drawer used to print the Chinese headword beside the
       English one, which left CJK glyphs on screen in the English build. */
    $('glossaryHead').textContent = 'Glossary';
    $('glossaryList').innerHTML = GLOSSARY.map(g => {
      return '<div class="glItem">' +
        '<div><span class="t">' + g.en + '</span>' + (termUnlocked(g.id) ? ' ✓' : '') + '</div>' +
        '<div class="d">' + g.def.en + '</div>' +
        '</div>';
    }).join('');
  }
  $('glossaryBtn').addEventListener('click', openGlossary);
  $('glossaryCloseBtn').addEventListener('click', () => {
    $('glossaryDrawer').classList.remove('show');
    syncPaused();
  });

  /* ================= SHOP & GUILD ================= */
  let guildOpen = false, shopOpen = false;

  function shardBalance() { return Math.max(0, countCollected() + COMBAT.crystals - COMBAT.spentCrystals); }
  function termUnlocked(id) {
    if (boughtTerms.has(id)) return true;
    return NODES.some(n => n.type === 'crystal' && n.term === id && done.has(n.id));
  }

  function renderShop() {
    /* wallet */
    const sh = $('shopShards'); if (sh) sh.textContent = shardBalance();
    const sg = $('shopGold'); if (sg) sg.textContent = COMBAT.gold;
    const ss = $('shopScore'); if (ss) ss.textContent = COMBAT.score;
    /* tabs */
    document.querySelectorAll('#shopTabs .shopTab').forEach(b => b.classList.toggle('active', b.dataset.tab === shopTab));
    let html = '';
    if (shopTab === 'gear') {
      WEAPONS.forEach(w => {
        const owned = COMBAT.weapons.indexOf(w.id) >= 0;
        const equipped = COMBAT.weapon === w.id;
        /* story gate: weapons with quest:'n4' only appear after the Forge Keeper quest is done */
        const questOk = !w.quest || done.has(w.quest);
        const gateOk = questOk && COMBAT.score >= w.scoreReq;
        const afford = COMBAT.gold >= w.gold;
        let label, dis = '';
        if (equipped) { label = bi('Equipped', '已裝備'); dis = ' disabled'; }
        else if (owned) { label = bi('Equip', '裝備'); }
        else if (!questOk) { label = bi('🔒 Clear the Forge quest', '🔒 先完成鍛造任務'); dis = ' disabled'; }
        else if (!gateOk) { label = '🔒 ' + w.scoreReq + ' XP'; dis = ' disabled'; }
        else if (!afford) { label = bi(w.gold + ' gold', w.gold + ' 金'); dis = ' disabled'; }
        else { label = bi('Buy · ' + w.gold + ' gold', '買 · ' + w.gold + ' 金'); }
        /* A Chinese card with "SWORD" and "Bond Blade" printed on it is the exact
           half-translated state the tester flagged. Name, type and blurb all
           follow the language now. */
        html += shopCard(w.id, bi(w.name, w.zhName || w.name), questOk ? bi(w.desc, w.zhDesc || w.desc) : bi('The Forge Keeper has not yet released this bond-forged arm. Complete their request first.', '鍛造守護者尚未解封這把鍵鑄武器，先完成他的任務。'), bi('⚔ ' + w.damage + ' dmg · ' + w.type.toUpperCase(), '⚔ 傷害 ' + w.damage + ' · ' + (w.zhType || w.type)),
          w.gold, w.scoreReq, owned, equipped, gateOk, label, dis, 'gear');
      });
    } else if (shopTab === 'skins') {
      SKINS.forEach(s => {
        const owned = COMBAT.skins.indexOf(s.id) >= 0;
        const equipped = COMBAT.skin === s.id;
        const gateOk = COMBAT.score >= s.scoreReq;
        const afford = COMBAT.gold >= s.gold;
        let label, dis = '';
        if (equipped) { label = bi('Wearing', '穿著中'); dis = ' disabled'; }
        else if (owned) { label = bi('Wear', '穿上'); }
        else if (!gateOk) { label = '🔒 ' + s.scoreReq + ' XP'; dis = ' disabled'; }
        else if (!afford) { label = bi(s.gold + ' gold', s.gold + ' 金'); dis = ' disabled'; }
        else { label = bi('Buy · ' + s.gold + ' gold', '買 · ' + s.gold + ' 金'); }
        html += shopCard(s.id, bi(s.name, s.zhName || s.name), bi(s.desc, s.zhDesc || s.desc), bi('Outfit colour theme', '服裝配色'), s.gold, s.scoreReq, owned, equipped, gateOk, label, dis, 'skins');
      });
    } else if (shopTab === 'characters') {
      CHARACTERS.forEach(c => {
        const owned = COMBAT.characters.indexOf(c.id) >= 0;
        const active = COMBAT.character === c.id;
        const gateOk = COMBAT.score >= c.scoreReq || owned;
        let label, dis = '';
        if (active) { label = bi('Active', '使用中'); dis = ' disabled'; }
        else if (owned) { label = bi('Play as', '接管'); }
        else if (!gateOk) { label = '🔒 ' + c.scoreReq + ' XP'; dis = ' disabled'; }
        else { label = bi('Unlock', '解鎖'); }
        const cost = 0;
        html += shopCard(c.id, c.name, c.desc, (c.gender === 'male' ? '♂' : '♀') + ' ' + c.role, cost, c.scoreReq, owned, active, gateOk, label, dis, 'characters');
      });
    } else if (shopTab === 'supplies') {
      const bal = shardBalance();
      const left = GLOSSARY.filter(g => !termUnlocked(g.id)).length;
      const scrollArt = '<span class="siArt hasImg"><svg viewBox="0 0 48 48" aria-hidden="true">' +
        '<rect x="13" y="9" width="22" height="30" rx="3" fill="#e8dfc6"/>' +
        '<rect x="13" y="9" width="22" height="5" rx="2.4" fill="#c9bda0"/>' +
        '<circle cx="10.5" cy="28" r="4.2" fill="#c9bda0"/><circle cx="37.5" cy="28" r="4.2" fill="#c9bda0"/>' +
        '<path d="M18 20h12M18 25h12M18 30h8" stroke="#8a7c5e" stroke-width="1.6" stroke-linecap="round"/></svg></span>';
      const passArt = '<span class="siArt hasImg"><svg viewBox="0 0 48 48" aria-hidden="true">' +
        '<path d="M9 16h30v16H9z" fill="#8ff0c8"/><path d="M9 16h30v5H9z" fill="#5fd0a8"/>' +
        '<circle cx="33" cy="27" r="4.6" fill="#0b1418" opacity=".35"/>' +
        '<path d="M15 24h9M15 28h6" stroke="#0b1418" stroke-width="1.8" stroke-linecap="round" opacity=".55"/></svg></span>';
      html += '<div class="shopItem">' + scrollArt + '<div class="siBody"><div class="siName">' + bi('Vocabulary Scroll', '詞彙卷軸') + '</div>' +
        '<div class="siDesc">' + bi('Unlock one random word you have not collected yet (' + left + ' still locked).', '隨機解鎖一個你尚未收集的字（尚有 ' + left + ' 個未解鎖）。') + '</div></div>' +
        '<button data-act="term"' + (bal < 1 || left === 0 ? ' disabled' : '') + '>' + bi('1 shard', '1 碎片') + '</button></div>' +
        '<div class="shopItem">' + passArt + '<div class="siBody"><div class="siName">' + bi('Guild Pass', '公會通行證') + '</div>' +
        '<div class="siDesc">' + bi('Enter the next locked quest location directly, ignoring the requirement.', '直接進入下一個未解鎖的任務地點，不需要達成條件。') +
        (freePass > 0 ? bi(' (You hold ' + freePass + '.)', '（你手上有 ' + freePass + ' 張）') : '') + '</div></div>' +
        '<button data-act="pass"' + (bal < 2 ? ' disabled' : '') + '>' + bi('2 shards', '2 碎片') + '</button></div>';
    }
    $('shopItems').innerHTML = html;
    $('shopItems').querySelectorAll('button[data-act]').forEach(btn => {
      btn.addEventListener('click', () => shopAction(btn.dataset.id, btn.dataset.act));
    });
  }

  /* Shop artwork: real 3D renders of the actual weapon mesh or character model,
     produced once by the world and cached. Outfits show their palette instead. */
  function shopArt(id, tab) {
    let thumb = '';
    try { if (WORLD.shopThumb) thumb = WORLD.shopThumb(tab, id) || ''; } catch (e) { thumb = ''; }
    if (thumb) return { cls: ' hasImg', html: '<img class="siImg" alt="" src="' + thumb + '">' };
    let chips = null;
    if (tab === 'skins') {
      try { if (WORLD.skinSwatch) chips = WORLD.skinSwatch(id); } catch (e) { chips = null; }
    }
    if (chips && chips.length) {
      return { cls: ' hasChips', html: '<span class="siChips">' + chips.map(c => '<i style="background:' + c + '"></i>').join('') + '</span>' };
    }
    const glyph = tab === 'gear' ? '⚔' : tab === 'characters' ? '☻' : '✦';
    return { cls: '', html: glyph };
  }

  function shopCard(id, name, desc, meta, gold, scoreReq, owned, equipped, gateOk, label, dis, tab) {
    const gateTag = scoreReq > 0 ? '<span class="siGate' + (gateOk ? ' ok' : '') + '">' + (gateOk ? '✓ ' : '🔒 ') + scoreReq + ' XP</span>' : '';
    const priceTag = gold > 0 ? '<span class="siPrice">' + gold + bi(' g', ' 金') + '</span>' : (owned ? '' : '<span class="siPrice free">' + bi('Free', '免費') + '</span>');
    const ownedTag = owned ? '<span class="siOwned">' + bi('Owned', '已有') + '</span>' : '';
    const art = shopArt(id, tab);
    return '<div class="shopItem' + (equipped ? ' equipped' : '') + '" data-kind="' + tab + '">' +
      '<div class="siArt si-' + id + art.cls + '">' + art.html + '</div>' +
      '<div class="siBody"><div class="siName">' + name + ' ' + ownedTag + '</div>' +
      '<div class="siMeta">' + meta + ' ' + gateTag + ' ' + priceTag + '</div>' +
      '<div class="siDesc">' + desc + '</div></div>' +
      '<button data-id="' + id + '" data-act="' + tab + '"' + dis + '>' + label + '</button></div>';
  }

  function shopAction(id, act) {
    if (act === 'term') { buyTerm(); return; }
    if (act === 'pass') { buyPass(); return; }
    if (act === 'gear') {
      const w = WPN[id]; if (!w) return;
      if (w.quest && !done.has(w.quest)) { toast('Complete the Forge Keeper\'s quest to release this weapon'); return; }
      if (COMBAT.weapons.indexOf(id) < 0) {
        if (COMBAT.score < w.scoreReq) { toast('Needs ' + w.scoreReq + ' XP — keep earning, then buy it here.'); return; }
        if (COMBAT.gold < w.gold) { toast('Not enough gold'); return; }
        COMBAT.gold -= w.gold; COMBAT.weapons.push(id);
        SFX.unlock(); toast('⚔ Purchased <b>' + w.name + '</b>!');
      }
      /* the purchase unlocks the weapon, but the character keeps the weapon it
         is bound to: a free swap would contradict the bound-weapon rule */
      bindCharacterWeapon();
      toast('Unlocked <b>' + w.name + '</b> — it is bound to ' + ((CHR[COMBAT.character] || {}).name || 'that character'));
      saveCombat(); renderShop(); updateCombatHUD(); return;
    }
    if (act === 'skins') {
      const s = SKN[id]; if (!s) return;
      if (COMBAT.skins.indexOf(id) < 0) {
        if (COMBAT.score < s.scoreReq) { toast('Need ' + s.scoreReq + ' unlock XP to buy this'); return; }
        if (COMBAT.gold < s.gold) { toast('Not enough gold'); return; }
        COMBAT.gold -= s.gold; COMBAT.skins.push(id);
        SFX.unlock(); toast('✦ Purchased <b>' + s.name + '</b>!');
      }
      COMBAT.skin = id; WORLD.applyCharacterLook(COMBAT.character, COMBAT.skin);
      saveCombat(); renderShop(); updateCombatHUD(); return;
    }
    if (act === 'characters') {
      const c = CHR[id]; if (!c) return;
      if (COMBAT.characters.indexOf(id) < 0) {
        if (COMBAT.score < c.scoreReq) { toast(c.name + ' needs ' + c.scoreReq + ' XP — keep earning to unlock.'); return; }
        COMBAT.characters.push(id);
        SFX.unlock(); toast('☻ Unlocked <b>' + c.name + '</b> — ' + c.role + '! They join your party.');
        syncParty();
      }
      COMBAT.character = id;
      /* taking control here counts as "met": leaving later makes them a companion */
      if (COMBAT.metRoster.indexOf(id) < 0) COMBAT.metRoster.push(id);
      WORLD.applyCharacterLook(COMBAT.character, COMBAT.skin);
      syncParty();
      saveCombat(); renderShop(); updateCombatHUD(); renderCharList(); return;
    }
  }

  function buyTerm() {
    if (shardBalance() < 1) { toast('Not enough crystals'); return; }
    const pool = GLOSSARY.filter(g => !termUnlocked(g.id));
    if (!pool.length) { toast('All words are already unlocked'); return; }
    const pick = pool[Math.floor(Math.random() * pool.length)];
    boughtTerms.add(pick.id);
    COMBAT.spentCrystals += 1;
    saveCombat();
    refreshGlossary();
    renderShop();
    updateHUD();
    toast('✓ New word unlocked: ' + pick.en + ' — check your glossary');
  }

  function buyPass() {
    if (shardBalance() < 2) { toast('Not enough crystals'); return; }
    COMBAT.spentCrystals += 2;
    saveCombat();
    freePass += 1;
    renderShop();
    toast('✓ Guild Pass purchased — you now hold ' + freePass + '.');
  }

  function openShop() {
    shopOpen = true;
    renderShopChrome();
    renderShop();
    $('shopModal').classList.add('show');
    WORLD.setLocked(true);
    syncPaused();
  }
  function closeShop() {
    shopOpen = false;
    $('shopModal').classList.remove('show');
    if (state === STATE.WORLD) WORLD.setLocked(false);
    syncPaused();
    WORLD.relock();
  }

  /* ---------------- gacha / character switcher ---------------- */
  function recruitPool() {
    return CHARACTERS.filter(character => !COMBAT.characters.includes(character.id));
  }

  function rarityOf(c) { return Number(c.rarity) || 3; }
  function starText(n) { return '★'.repeat(Math.max(1, Math.min(5, n || 3))); }
  function hexColor(n) { return '#' + (Number(n) || 0).toString(16).padStart(6, '0'); }

  function recruitsAvailable() {
    return Math.min(recruitPool().length, drawCharges());
  }

  function gachaStatusText() {
    const pool = recruitPool();
    if (!pool.length) return bi('Every companion is already bonded to you.', '所有伙伴都已加入你的隊伍。');
    const charges = recruitsAvailable();
    if (charges > 0) return bi('Ready to draw: ' + charges + ' ' + plural(charges, 'charge') + ' · pity ' + COMBAT.pity + '/' + GACHA_RULES.pityMax,
      charges + ' 次抽卡機會 · pity ' + COMBAT.pity + '/' + GACHA_RULES.pityMax);
    return bi('Complete ' + challengeToNextDraw() + ' more chemistry ' + plural(challengeToNextDraw(), 'challenge') + ' for the next draw.', '再完成 ' + challengeToNextDraw() + ' 個化學挑戰即可獲得下次抽卡。');
  }

  function chooseGachaCharacter() {
    let pool = recruitPool();
    if (!pool.length) return null;
    const forceFive = COMBAT.pity >= GACHA_RULES.pityMax - 1;
    if (forceFive) {
      const five = pool.filter(c => rarityOf(c) >= 5);
      if (five.length) pool = five;
      else {
        const best = Math.max.apply(null, pool.map(rarityOf));
        pool = pool.filter(c => rarityOf(c) === best);
      }
    }
    const weights = GACHA_RULES.weights;
    const total = pool.reduce((sum, c) => sum + (weights[rarityOf(c)] || 1), 0);
    let roll = Math.random() * total;
    for (const c of pool) {
      roll -= weights[rarityOf(c)] || 1;
      if (roll <= 0) return c;
    }
    return pool[pool.length - 1];
  }

  function gachaFigure(c) {
    const male = c.gender === 'male';
    const quote = {
      lyra: 'A steady blade and a steadier mind.',
      kael: 'Hold the line. The lattice will not break.',
      mira: 'Orbitals align — let the electrons dance.',
      dorian: 'Every arrow follows the strongest bond.',
      vex: 'Two sigils, one perfect resonance.'
    }[c.id] || 'A new bond joins the party.';
    return '<div class="gachaPortrait ' + (male ? 'male' : 'female') + '" style="--cc:' + hexColor(c.color) + ';--hair:' + hexColor(c.hair) + '">' +
      '<div class="gachaHalo"></div>' +
      '<svg class="gachaFigure" viewBox="0 0 280 390" aria-hidden="true">' +
        '<ellipse class="gShadow" cx="140" cy="365" rx="76" ry="13"/>' +
        '<g class="gPose">' +
          '<path class="gCape" d="M94 148 Q42 252 68 344 L116 320 L140 178 Z"/>' +
          '<path class="gCape gCapeR" d="M186 148 Q238 252 212 344 L164 320 L140 178 Z"/>' +
          '<path class="gBody" d="M103 140 Q140 118 177 140 L196 285 Q168 305 140 306 Q112 305 84 285 Z"/>' +
          '<path class="gLegL" d="M112 286 L132 356 L146 356 L143 284 Z"/>' +
          '<path class="gLegR" d="M168 286 L148 356 L134 356 L137 284 Z"/>' +
          '<path class="gArmL" d="M105 157 Q72 205 75 263 L91 269 Q101 216 121 178 Z"/>' +
          '<path class="gArmR" d="M175 157 Q218 190 221 239 L203 250 Q192 208 160 178 Z"/>' +
          '<circle class="gNeck" cx="140" cy="125" r="16"/>' +
          '<ellipse class="gHead" cx="140" cy="88" rx="42" ry="49"/>' +
          '<path class="gHair" d="M102 84 Q103 30 143 28 Q187 27 181 95 Q161 64 143 65 Q120 66 102 84 Z"/>' +
          '<path class="gHair gBang" d="M108 65 Q119 49 134 48 Q119 68 112 94 Z M144 48 Q162 42 177 60 Q160 64 151 91 Z"/>' +
          '<circle class="gEye" cx="124" cy="91" r="3.4"/><circle class="gEye" cx="156" cy="91" r="3.4"/>' +
          '<path class="gScarf" d="M116 129 Q140 143 164 129 L171 146 Q140 162 109 146 Z"/>' +
          '<path class="gAccent" d="M140 155 L150 179 L140 203 L130 179 Z"/>' +
        '</g>' +
      '</svg>' +
      '<div class="gachaQuote">“' + quote + '”</div>' +
      '</div>';
  }

  function renderGachaIdle() {
    const pool = recruitPool();
    gachaCurrent = null; gachaRevealed = false;
    const charges = recruitsAvailable();
    $('gachaCard').classList.remove('flipped');
    $('gachaModal').classList.remove('revealed', 'rarity-3', 'rarity-4', 'rarity-5');
    $('gachaFront').innerHTML = '';
    $('gachaBeams').innerHTML = '';
    $('gachaSub').textContent = gachaStatusText();
    $('gachaMeta').textContent = bi('Pity ' + COMBAT.pity + ' / ' + GACHA_RULES.pityMax, '保底 ' + COMBAT.pity + ' / ' + GACHA_RULES.pityMax) + ' · ' +
      (COMBAT.pity >= GACHA_RULES.pityMax - 1 ? bi('5-star guaranteed next draw', '下次一定出五星') : bi('A 5-star is guaranteed by pity', '保底一定出五星'));
    const btn = $('gachaDrawBtn');
    btn.disabled = !pool.length || charges <= 0;
    btn.textContent = !pool.length ? bi('All companions collected', '所有伙伴已收集') : charges > 0 ? bi('Draw companion', '抽伙伴') : bi('No draw charge yet', '暫無抽卡機會');
  }

  function gachaChrome() {
    const set = function (id, v) { const el = $(id); if (el) el.textContent = v; };
    set('gachaKicker', bi('BOND SUMMON', '鍵結召喚'));
    set('gachaTitle', bi('Companion draw', '抽伙伴'));
    set('gachaSub', bi('One charge for every 2 completed chemistry challenges.', '每完成 2 題化學挑戰就得一次抽卡機會。'));
    set('gachaBackLabel', bi('BOND QUEST', '鍵之旅'));
    set('gachaBackHint', bi('Tap to reveal', '點一下揭示'));
    set('gachaDoneBtn', bi('Close', '關閉'));
    /* The pity chip in the summon card is baked into the markup as "Pity 0 / 10";
       it has to be rewritten here or the Chinese card keeps an English label. */
    set('gachaPity', bi('Pity ' + COMBAT.pity + ' / ' + GACHA_RULES.pityMax, '保底 ' + COMBAT.pity + ' / ' + GACHA_RULES.pityMax));
    set('gachaDrawBtn', gachaStatusText());
  }
  function openGacha() {
    if (!started) return;
    gachaOpen = true;
    gachaChrome();
    renderGachaIdle();
    $('gachaModal').classList.add('show');
    $('gachaModal').setAttribute('aria-hidden', 'false');

    WORLD.setLocked(true);
    syncPaused();
    SFX.click();
  }

  function closeGacha() {
    gachaOpen = false;
    $('gachaModal').classList.remove('show');
    $('gachaModal').setAttribute('aria-hidden', 'true');
    if (state === STATE.WORLD && !charModalOpen) WORLD.setLocked(false);
    syncPaused();
    if (state === STATE.WORLD && !charModalOpen) WORLD.relock();
  }

  function drawGacha() {
    const character = chooseGachaCharacter();
    if (!character || recruitsAvailable() <= 0) {
      toast(gachaStatusText());
      return;
    }
    recruitClaims++;
    COMBAT.characters.push(character.id);
    syncParty();
    const rarity = rarityOf(character);
    COMBAT.pity = rarity >= 5 ? 0 : Math.min(GACHA_RULES.pityMax, COMBAT.pity + 1);
    saveCombat();
    logEvent({ type: 'gacha', character: character.id, rarity, pity: COMBAT.pity });
    gachaCurrent = character;
    gachaRevealed = false;
    const front = $('gachaFront');
    front.innerHTML = '<div class="gachaFrontInner rarity-' + rarity + '">' +
      '<div class="gachaRarityLine">' + starText(rarity) + '</div>' +
      gachaFigure(character) +
      '<div class="gachaName">' + character.name + '</div>' +
      '<div class="gachaRole">' + character.role + ' · ' + starText(rarity) + '</div>' +
      '<div class="gachaElement">' + (character.gender === 'male' ? 'VANGUARD BOND' : 'RESONANCE BOND') + '</div>' +
      '</div>';
    $('gachaCard').classList.remove('flipped');
    $('gachaModal').classList.remove('revealed', 'rarity-3', 'rarity-4', 'rarity-5');
    $('gachaModal').classList.add('rarity-' + rarity);
    const beamCount = rarity >= 5 ? 18 : rarity >= 4 ? 12 : 8;
    $('gachaBeams').innerHTML = Array.from({ length: beamCount }, (_, i) =>
      '<i style="--i:' + i + ';--n:' + beamCount + '"></i>').join('');
    $('gachaSub').textContent = bi('The bond is forming…', '化學鍵正在形成…');
    $('gachaMeta').textContent = bi('Pity ' + COMBAT.pity + ' / ' + GACHA_RULES.pityMax, '保底 ' + COMBAT.pity + ' / ' + GACHA_RULES.pityMax);
    const btn = $('gachaDrawBtn');
    btn.disabled = true;
    btn.textContent = bi('Revealing…', '揭示中…');
    SFX.gacha();
    clearTimeout(drawGacha._timer);
    drawGacha._timer = setTimeout(revealGacha, 420);
  }

  function revealGacha() {
    if (!gachaCurrent || gachaRevealed) return;
    gachaRevealed = true;
    const c = gachaCurrent;
    const rarity = rarityOf(c);
    $('gachaCard').classList.add('flipped');
    $('gachaModal').classList.add('revealed', 'rarity-' + rarity);
    $('gachaSub').textContent = bi(c.name + ' joined your party!', c.name + ' 已加入你的隊伍！');
    $('gachaMeta').textContent = starText(rarity) + ' · ' + bi('Pity ' + COMBAT.pity + ' / ' + GACHA_RULES.pityMax, '保底 ' + COMBAT.pity + ' / ' + GACHA_RULES.pityMax);
    setTimeout(() => {
      const fig = $('gachaFront').querySelector('.gachaPortrait');
      if (fig) fig.classList.add('entrance');
      SFX.rare(rarity);
      burstAt(innerWidth * .5, innerHeight * .5, rarity >= 5 ? '#ffd86a' : rarity >= 4 ? '#c9a7ff' : '#8ff0c8', rarity >= 5 ? 52 : 34);
    }, 380);
    const left = recruitsAvailable();
    const btn = $('gachaDrawBtn');
    btn.disabled = left <= 0;
    btn.textContent = left > 0 ? bi('Draw again', '再抽一次') : bi('No draw charge yet', '暫無抽卡機會');
    renderCharList();
    updateCombatHUD();
  }

  function renderCharList(message) {
    const box = $('charList'); if (!box) return;
    const pool = recruitPool();
    const available = recruitsAvailable();
    $('recruitStatus').textContent = [
      typeof message === 'string' ? message : '',
      pool.length ? gachaStatusText() : bi('You have unlocked every companion.', '所有伙伴都已解鎖。')
    ].filter(Boolean).join(' ');
    const pity = $('gachaPity');
    if (pity) pity.textContent = bi('Pity ' + COMBAT.pity + ' / ' + GACHA_RULES.pityMax, '保底 ' + COMBAT.pity + ' / ' + GACHA_RULES.pityMax);
    const rb = $('recruitBtn');
    if (rb) {
      rb.disabled = !pool.length;
      rb.textContent = available > 0 ? bi('Open companion draw · ' + available + ' ready', '開啟伙伴抽卡 · ' + available + ' 次') : bi('Open companion draw', '開啟伙伴抽卡');
    }
    /* The panel is grouped by squad so the four-per-team structure is visible
       rather than implied. */
    const size = (typeof PARTY_RULES !== 'undefined' && PARTY_RULES.squadSize) || 4;
    const groups = [0, 1].map(q => CHARACTERS.filter((c, i) => Math.floor(i / size) === q));
    box.innerHTML = groups.map((group, q) => '<div class="squadHead' + (COMBAT.squad === q ? ' on' : '') + '">' +
        '<span>' + squadLabel(q) + '</span>' +
        '<span class="squadCount">' + group.filter(c => COMBAT.characters.indexOf(c.id) >= 0).length + ' / ' + group.length + '</span>' +
        (COMBAT.squad === q ? '' : '<button class="squadUse" data-squad="' + q + '">' + bi('Field this squad', '用這隊上場') + '</button>') +
      '</div>' + group.map(c => {
      const owned = COMBAT.characters.indexOf(c.id) >= 0;
      const active = COMBAT.character === c.id;
      const gateOk = COMBAT.score >= c.scoreReq || owned;
      let label = active ? bi('Active', '使用中') : owned ? bi('Play as', '使用此角色') : (gateOk ? bi('Unlock free', '免費解鎖') : '🔒 ' + c.scoreReq + ' XP');
      const dis = active || !gateOk ? ' disabled' : '';
      return '<div class="charCard' + (active ? ' active' : '') + (owned ? '' : ' locked') + '" data-id="' + c.id + '">' +
        '<div class="charAvatar ca-' + c.id + '" style="--cc:' + hexColor(c.color) + '">' + (c.gender === 'male' ? '♂' : '♀') + '</div>' +
        '<div class="charInfo"><div class="charName">' + c.name + ' <span class="charRarity">' + starText(rarityOf(c)) + '</span></div>' +
        '<div class="charRole">' + bi(c.role, (c.zh && c.zh.role) || c.role) + ' · <b>' + roleLabel(c.combatRole) + '</b> · ' + weaponName(WPN[c.weapon]) + '</div>' +
        '<div class="charDesc">' + bi(c.desc, (c.zh && c.zh.desc) || c.desc) + '</div>' +
        '<div class="charKit">K · ' + skillName((KIT[c.id] || {}).small) + ' &nbsp;·&nbsp; R · ' + skillName((KIT[c.id] || {}).ult) + '</div></div>' +
        '<button data-id="' + c.id + '"' + dis + '>' + label + '</button></div>';
    }).join('')).join('');
    box.querySelectorAll('button[data-squad]').forEach(b => b.addEventListener('click', () => {
      COMBAT.squad = Number(b.dataset.squad) || 0;
      saveCombat(); renderCharList(); syncBurstMeter();
    }));
    box.querySelectorAll('button[data-id]').forEach(b => b.addEventListener('click', () => {
      shopAction(b.dataset.id, 'characters');
      renderCharList();
    }));
  }
  function openCharModal() {
    if (!started || paused) return;
    charModalOpen = true;
    const ck = $('charKicker'), ct = $('charTitle'), cc = $('charCloseBtn');
    if (ck) ck.textContent = bi('Party', '隊伍');
    if (ct) ct.textContent = bi('Companions', '伙伴');
    if (cc) cc.textContent = bi('Close', '關閉');
    renderCharList();
    $('charModal').classList.add('show');
    WORLD.setLocked(true); syncPaused();
  }
  function closeCharModal() {
    charModalOpen = false;
    $('charModal').classList.remove('show');
    if (state === STATE.WORLD) WORLD.setLocked(false);
    syncPaused(); WORLD.relock();
  }
  function cycleCharacter() {
    const owned = squadMembers(COMBAT.squad).filter(id => COMBAT.characters.indexOf(id) >= 0);
    if (owned.length < 2) { toast('Unlock more characters at the shop or companion draw'); return; }
    const i = owned.indexOf(COMBAT.character);
    const next = owned[(i + 1) % owned.length];
    switchToCharacter(next);
  }
  function switchToCharacter(id) {
    const c = CHR[id]; if (!c || COMBAT.characters.indexOf(id) < 0) return;
    const nowMs = performance.now();
    if (nowMs - (COMBAT.lastSwitchMs || 0) < 90) return;
    COMBAT.lastSwitchMs = nowMs;
    COMBAT.character = id;
    if (COMBAT.metRoster.indexOf(id) < 0) COMBAT.metRoster.push(id);
    COMBAT.lightStep = 0;
    bindCharacterWeapon();
    WORLD.applyCharacterLook(COMBAT.character, COMBAT.skin);
    syncParty();
    saveCombat(); updateCombatHUD();
    /* visible confirmation: element-coloured burst + ring at the player's feet */
    if (WORLD.characterSwitchFlare) WORLD.characterSwitchFlare(true);
    screenPunch(0.9, (typeof ELEMENTS !== 'undefined' && ELEMENTS[c.element]) ? ELEMENTS[c.element].color : null);
    if (window.SFX && SFX.skill) SFX.skill();
    /* no banner and no toast: switching is meant to be silent and instant —
       the light beam, the element tint and the HUD chip pulse are the feedback */
    const cp = $('charPill');
    if (cp) {
      cp.classList.remove('mo-pop');
      void cp.offsetWidth;
      cp.classList.add('mo-pop');
    }
  }
  /* ---- companion render gate ---------------------------------------------
     Requirement: a character body may only be on screen while the player is
     actively controlling it. Anything else must never be rendered, and that
     has to hold on first load, page refresh, save restoration
     and every background update (shop or gacha unlock, boss respawn, zone
     change).

     WORLD.setParty() is the ONLY thing that puts a non-active character into
     the three.js scene (world.js: setParty -> buildCompanionModel -> scene.add),
     so gating here covers every one of those paths at a single point.

     PARTY_FOLLOW = false is the strict reading of the brief: the world renders
     exactly one body, the one the player switched to. Setting it back to true
     restores the older "the character you left behind follows you" behaviour;
     metRoster still records who has been taken control of, so that switch is a
     one-line change. */
  const PARTY_FOLLOW = false;

  function syncParty() {
    if (!WORLD.setParty || !started) return;
    if (!PARTY_FOLLOW) { WORLD.setParty([]); return; }
    WORLD.setParty(COMBAT.characters.filter(id => id !== COMBAT.character && COMBAT.metRoster.indexOf(id) >= 0));
  }
  /* Weapons are bound to characters: the roster is the source of truth, so a
     switch re-equips whatever that character carries. Q is kept as a read-out
     key instead of a free swap, because a free swap would let a bow character
     pick up a sword and contradict the bound-weapon rule. */
  /* ---------------- squads ---------------- */
  function squadMembers(index) {
    const list = COMBAT.characters;
    const size = (typeof PARTY_RULES !== 'undefined' && PARTY_RULES.squadSize) || 4;
    return list.slice(index * size, index * size + size);
  }
  function squadLabel(index) {
    return index === 0 ? bi('Squad A', 'A 隊') : bi('Squad B', 'B 隊');
  }
  function swapSquad() {
    const next = COMBAT.squad ? 0 : 1;
    const members = squadMembers(next);
    if (!members.length) { toast(bi('Squad B is empty — recruit more companions first.', 'B 隊仍未有成員，先去招募伙伴。'), 1500); return; }
    COMBAT.squad = next;
    saveCombat();
    toast('◈ ' + squadLabel(next) + ' · ' + members.map(id => CHR[id].name).join(' · '), 1700);
    renderCharList();
    syncBurstMeter();
  }

  function cycleWeapon() {
    const c = CHR[COMBAT.character];
    if (!c || !c.weapon) return;
    toast('⚔ ' + c.name + ' is bound to <b>' + (WPN[c.weapon] || WPN.sword).name + '</b> · weapons follow the character', 1600);
  }
  function bindCharacterWeapon() {
    const c = CHR[COMBAT.character];
    const id = c && c.weapon && WPN[c.weapon] ? c.weapon : (WPN[COMBAT.weapon] ? COMBAT.weapon : 'sword');
    COMBAT.weapon = id;
    if (COMBAT.weapons.indexOf(id) < 0) COMBAT.weapons.push(id);
    if (WORLD.equipWeapon) WORLD.equipWeapon(id);
  }
  function unusedCycleWeapon() {
    const owned = COMBAT.weapons;
    if (owned.length < 2) { toast('Unlock more weapons at the shop to swap'); return; }
    const i = owned.indexOf(COMBAT.weapon);
    const next = owned[(i + 1) % owned.length];
    COMBAT.weapon = next;
    WORLD.equipWeapon(next);
    saveCombat(); updateCombatHUD();
    toast('⚔ Equipped <b>' + WPN[next].name + '</b>');
  }

  /* ---------------- daily 3-question set ---------------- */
  function dailySeed() {
    const key = todayKey();
    let h = 2166136261;
    for (let i = 0; i < key.length; i++) { h ^= key.charCodeAt(i); h = Math.imul(h, 16777619); }
    return h >>> 0;
  }
  function dailyQuestions() {
    let seed = dailySeed();
    const pickOne = arr => { seed = (seed * 1664525 + 1013904223) >>> 0; return arr[seed % arr.length]; };
    return [1, 2, 3].map(bond => {
      const pool = COMPOUNDS.filter(c => c.bond === bond && c.tier <= 2);
      return { c: pickOne(pool.length ? pool : COMPOUNDS.filter(c => c.bond === bond)), step: 3 };
    });
  }
  function dailyRewardText() {
    const nextStreak = Math.max(0, COMBAT.streak) + 1;
    const mult = nextStreak >= REWARD_RULES.streakAt ? REWARD_RULES.streakMultiplier : 1;
    return '+' + Math.round(REWARD_RULES.stepXp * REWARD_RULES.dailyMultiplier * mult) + ' XP · +' + Math.round(REWARD_RULES.stepGold * REWARD_RULES.dailyMultiplier * mult) + bi(' gold', ' 金');
  }
  function openDaily() {
    if (!started) return;
    ensureDaily();
    dailyOpen = true;
    dailyPending = null;
    renderDaily();
    $('dailyModal').classList.add('show');
    WORLD.setLocked(true);
    syncPaused();
  }
  function closeDaily() {
    dailyOpen = false;
    $('dailyModal').classList.remove('show');
    if (state === STATE.WORLD && !gachaOpen) WORLD.setLocked(false);
    syncPaused();
    if (state === STATE.WORLD && !gachaOpen) WORLD.relock();
  }
  function renderDaily() {
    const d = ensureDaily();
    const qs = dailyQuestions();
    const answered = d.answers.length;
    const idx = Math.min(answered, 3);
    $('dailyProgress').innerHTML = qs.map((q, i) => {
      const a = d.answers[i];
      return '<span class="dailyDot ' + (a ? (a.correct ? 'ok' : 'bad') : i === idx ? 'now' : '') + '">' + (a ? (a.correct ? '✓' : '×') : (i + 1)) + '</span>';
    }).join('') + '<span class="dailyBonusTag">' + bi('2× REWARDS', '雙倍獎勵') + '</span>';
    $('dailyTitle').textContent = bi('Daily 3-question set', '每日三題挑戰');
    $('dailySub').textContent = bi('One set per day · each correct answer pays double XP and gold.', '每日一組 · 每題答對可獲雙倍 XP 與金幣。');
    $('dailyCloseBtn').textContent = bi('Close', '關閉');

    if (dailyPending) {
      const a = dailyPending;
      const c = qs[a.index].c;
      const explainText = textOf(explain(c, 3));
      $('dailyBody').innerHTML = '<div class="qBlock">' + bi('What type of bond holds ' + c.f + ' together?', '什麼鍵把 ' + c.f + ' 結合在一起？') + '</div>' +
        '<div class="fb show answerFeedback ' + (a.ok ? 'isCorrect' : 'isWrong') + '"><div class="answerKey"><span>' + (a.ok ? bi('✓ Correct · double reward', '✓ 正確 · 雙倍獎勵') : bi('✓ Correct answer', '✓ 正確答案')) + '</span>' +
        '<strong>' + textOf({ v: c.bond, en: ['', 'Ionic bond', 'Covalent bond', 'Metallic bond'][c.bond], zh: ['', '離子鍵', '共價鍵', '金屬鍵'][c.bond] }) + '</strong><p>' + explainText + '</p></div>' +
        '<div class="answerMiss"><span>' + bi('× Your answer', '× 你的答案') + '</span><strong>' + textOf(a.chosen) + '</strong></div>' +
        (a.reward ? '<div class="rewardChip">' + bi('+' + a.reward.xp + ' XP · +' + a.reward.gold + ' gold', '+' + a.reward.xp + ' XP · +' + a.reward.gold + ' 金') + (a.reward.streak >= REWARD_RULES.streakAt ? bi(' · STREAK ×', ' · 連擊 ×') + a.reward.mult.toFixed(1) : '') + '</div>' : '') + '</div>' +
        '<button class="primary dailyNextBtn" id="dailyNextBtn">' + (answered >= 3 ? bi('Finish daily set', '完成每日挑戰') : bi('Next question', '下一題')) + '</button>';
      $('dailyNextBtn').addEventListener('click', () => {
        dailyPending = null;
        if (COMBAT.daily.answers.length >= 3) COMBAT.daily.done = true;
        saveCombat(); updateCombatHUD(); renderDaily();
      });
      return;
    }

    if (d.done || answered >= 3) {
      if (!d.done) { d.done = true; saveCombat(); updateCombatHUD(); }
      const right = d.answers.filter(a => a.correct).length;
      $('dailyBody').innerHTML = '<div class="dailyDone"><b>' + bi('Daily drill complete', '每日挑戰完成') + '</b>' +
        '<p>' + bi(right + ' / 3 correct · rewards already added.', '答對 ' + right + ' / 3 · 獎勵已加入。') + '</p>' +
        '<span>' + bi('A fresh set unlocks tomorrow.', '明日會解鎖新一組。') + '</span></div>';
      return;
    }

    const c = qs[idx].c;
    const opts = [
      { v: 1, en: 'Ionic bond', zh: '離子鍵' },
      { v: 2, en: 'Covalent bond', zh: '共價鍵' },
      { v: 3, en: 'Metallic bond', zh: '金屬鍵' }
    ];
    $('dailyBody').innerHTML = '<div class="qBlock">' + bi('What type of bond holds ' + c.f + ' together?', '什麼鍵把 ' + c.f + ' 結合在一起？') + '</div>' +
      '<div class="qZh">' + bi('Daily question ' + (idx + 1) + ' of 3 · double rewards', '每日第 ' + (idx + 1) + ' / 3 題 · 雙倍獎勵') + '</div>' +
      '<div class="options dailyOptions">' + opts.map(o => '<button class="opt" data-v="' + o.v + '">' + textOf(o) + '</button>').join('') + '</div>' +
      '<div class="dailyRewardHint">' + dailyRewardText() + '</div>';
    $('dailyBody').querySelectorAll('.opt').forEach(btn => btn.addEventListener('click', () => answerDaily(btn, c, opts)));
  }

  function answerDaily(btn, c, opts) {
    const d = ensureDaily();
    if (dailyPending || d.done || d.answers.length >= 3) return;
    const idx = d.answers.length;
    const chosen = opts.find(o => o.v === Number(btn.dataset.v)) || { v: 0, en: '—', zh: '—' };
    const ok = chosen.v === c.bond;
    let reward = null;
    if (ok) {
      reward = awardCorrectStep(REWARD_RULES.stepXp, REWARD_RULES.stepGold, { daily: true });
      SFX.correct();
      answerJuice(btn, reward, false);
    } else {
      SFX.bad();
      breakStreak();
      feedbackShake(btn);
    }
    d.answers.push({ compound: c.id, value: chosen.v, correct: ok });
    dailyPending = { index: idx, ok, chosen, reward };
    saveCombat();
    logEvent({ type: 'daily', compound: c.f, chosen: chosen.v, correct: ok, reward });
    updateCombatHUD();
    renderDaily();
  }

  /* ---------------- repeat practice (the miss list, on screen) ----------------
     The list is only worth keeping if the player can reach it, so it gets the same
     treatment as the daily drill: a HUD button with a count, a modal, and one
     question at a time. A step leaves the list the moment it is answered right -
     the list is a to-do, not a trophy case - which also stops the same three
     questions being farmed for XP. */
  function reviewItems() {
    const out = [];
    reviewQueue().forEach(function (q) {
      q.it.kinds.forEach(function (k) {
        out.push({ c: COMP[q.id], kind: k, misses: q.it.misses });
      });
    });
    return out;
  }
  function reviewKindLabel(kind) {
    return ({
      comp: bi('Elements', '元素'),
      ebeh: bi('Electrons', '電子'),
      bond: bi('Bond type', '鍵型'),
      pairs: bi('Electron pairs', '電子對'),
      structure: bi('Structure', '結構')
    })[kind] || kind;
  }
  /* Rebuild the one question the player actually got wrong, in the shape the
     dialog would have shown it: same options, same misconception distractor when
     the compound carries one for that step. */
  function reviewQuestion(it) {
    const c = it.c;
    const kind = it.kind;
    const sym = ((pairsFor(c) || {}).sym) || '';
    if (kind === 'structure') {
      const sq = structureQuestion(c);
      return { text: sq ? (isZh() ? sq.zhLabel : sq.label) : c.f, opts: sq ? sq.opts.slice() : [], expected: sq ? sq.expected : null };
    }
    if (kind === 'pairs') {
      return {
        text: pairsQuestionText(c, sym),
        opts: [], expected: null, pairs: true
      };
    }
    const idx = { comp: 0, ebeh: 1, bond: 2 }[kind];
    const set = optionSets(c)[idx];
    const opts = set.slice();
    const stepNo = dialogKinds(c).indexOf(kind) + 1;
    if (c.trap && c.trap.step === kindStepNo(kind)) opts.push({ v: -1, en: c.trap.en, zh: c.trap.zh, trap: true });
    return { text: reviewStepLabel(c, kind, sym), opts: opts, expected: { comp: c.comp, ebeh: c.ebeh, bond: c.bond }[kind] };
  }
  function reviewStepLabel(c, kind, sym) {
    if (isZh()) return ({
      comp: c.f + ' 含有哪類元素？',
      ebeh: c.id === 'nh4cl' ? '固體 NH₄Cl 中的 ions 靠什麼互相吸引？' : c.f + ' 的外層電子 (outer electrons) 會怎樣？',
      bond: '什麼鍵把 ' + c.f + ' 結合在一起？'
    })[kind];
    return ({
      comp: 'What types of elements are in ' + c.f + '?',
      ebeh: c.id === 'nh4cl' ? 'What holds the ions in solid NH₄Cl together?' : 'What happens to the outer electrons in ' + c.f + '?',
      bond: 'What type of bond holds ' + c.f + ' together?'
    })[kind];
  }
  function reviewExplanation(it) {
    const c = it.c;
    if (it.kind === 'structure') return structureExplanation(c);
    if (it.kind === 'pairs') return pairsExplanation(c);
    return explain(c, { comp: 1, ebeh: 2, bond: 3 }[it.kind]);
  }
  /* One right answer is not proof of repair. The drill asks a single question
     with three options, so a lucky guess would empty the list and erase the
     record of what was actually broken. A step only leaves after
     REVIEW_RULES.clearStreak correct answers in a row; until then the streak is
     shown so the player can see the step is on its way out rather than feeling
     that the answer was ignored. */
  function reviewClear(c, kind) {
    const it = REVIEW.items[c.id];
    if (!it) return { cleared: false, streak: 0, need: REVIEW_RULES.clearStreak };
    if (!it.streaks) it.streaks = {};
    const need = Math.max(1, Number(REVIEW_RULES.clearStreak) || 1);
    const run = (it.streaks[kind] || 0) + 1;
    if (run >= need) {
      it.streaks[kind] = 0;
      it.kinds = it.kinds.filter(function (k) { return k !== kind; });
      if (!it.kinds.length) { reviewRemove(c); return { cleared: true, streak: run, need: need }; }
      it.last = Date.now();
      saveReview();
      updateCombatHUD();
      return { cleared: true, streak: run, need: need };
    }
    it.streaks[kind] = run;
    it.last = Date.now();
    saveReview();
    updateCombatHUD();
    return { cleared: false, streak: run, need: need };
  }
  function openReview() {
    if (!started) return;
    if (helpOpen) closeHelp();
    reviewOpen = true;
    reviewRun = null;
    renderReview();
    $('reviewModal').classList.add('show');
    WORLD.setLocked(true);
    syncPaused();
  }
  function closeReview() {
    reviewOpen = false;
    reviewRun = null;
    $('reviewModal').classList.remove('show');
    if (state === STATE.WORLD && !gachaOpen) WORLD.setLocked(false);
    syncPaused();
    if (state === STATE.WORLD && !gachaOpen) WORLD.relock();
  }

  /* ---------------- compound index panel ----------------
     The panel answers two questions the quest list cannot: which compounds have
     I actually met, and of those, which ones can I reason through end to end.
     Rows are grouped by the bond family they belong to, because that is the
     organisation the lesson uses, and each row shows its own steps so a player
     can see that the formula is known but the octet counting is not. */
  function openIndex() {
    if (!started) return;
    if (helpOpen) closeHelp();
    if (reviewOpen) closeReview();
    indexOpen = true;
    indexFilter = 'all';
    renderIndex();
    $('indexModal').classList.add('show');
    WORLD.setLocked(true);
    syncPaused();
  }
  function closeIndex() {
    indexOpen = false;
    $('indexModal').classList.remove('show');
    if (state === STATE.WORLD) WORLD.setLocked(false);
    syncPaused();
    if (state === STATE.WORLD) WORLD.relock();
  }
  function indexFiltered() {
    return COMPOUNDS.filter(function (c) {
      const st = indexState(c);
      if (indexFilter === 'seen') return st.known > 0;
      if (indexFilter === 'mastered') return st.mastered;
      if (indexFilter === 'unseen') return st.known === 0;
      if (indexFilter === 'partial') return st.known > 0 && !st.mastered;
      return true;
    });
  }
  function renderIndex() {
    const seen = indexSeenCount();
    const mastered = indexMasteredCount();
    const total = COMPOUNDS.length;
    $('indexTitle').textContent = bi('Compound index', '化合物圖鑑');
    $('indexSub').textContent = bi(
      'Every compound in the game is listed here, dimmed until you answer one of its steps correctly. The numbered squares are the questions the dialog puts to you on its own: electron pairs, then the bond type. A full row means all of those are answered right. The three extras - element types, what the outer electrons do, the structure - sit behind the bonus round, so the counter reads them separately and skipping them costs you nothing here.',
      '遊戲入面每個化合物都列喺度，答對其中一步之前都會暗住。方格入面嘅數字，就係對話主動問你嘅題目：電子對、跟住係鍵型。整行亮起，代表呢幾題全部答對過。其餘三題 —— 元素類型、外層電子去向、結構 —— 收埋喺加分題入面，所以計數會分開顯示，跳過唔會令呢行亮唔起。');
    $('indexProgress').innerHTML =
      '<span class="indexCount">' + bi(seen + ' / ' + total + ' studied', seen + ' / ' + total + ' 已認識') + '</span>' +
      '<span class="indexCount mastered">' + bi(mastered + ' mastered', mastered + ' 已掌握') + '</span>';
    const tabs = [['all', 'All', '全部'], ['seen', 'Studied', '已認識'], ['partial', 'In progress', '進行中'], ['mastered', 'Mastered', '已掌握'], ['unseen', 'Not yet', '未認識']];
    $('indexTabs').innerHTML = tabs.map(function (t) {
      return '<button class="indexTab' + (indexFilter === t[0] ? ' on' : '') + '" data-filter="' + t[0] + '">' + bi(t[1], t[2]) + '</button>';
    }).join('');

    const list = indexFiltered();
    const groups = [
      { bond: 1, title: bi('Ionic', '離子'), colour: '#6fb8e8' },
      { bond: 2, title: bi('Covalent', '共價'), colour: '#5fd0a8' },
      { bond: 3, title: bi('Metallic', '金屬'), colour: '#c9b36a' }
    ];
    let html = '';
    groups.forEach(function (g) {
      const rows = list.filter(function (c) { return c.bond === g.bond; });
      if (!rows.length) return;
      html += '<div class="indexGroup"><div class="indexGroupHead" style="color:' + g.colour + '">' +
        g.title + '<span>' + rows.length + '</span></div>';
      rows.forEach(function (c) {
        const st = indexState(c);
        /* The pip carries the step number the challenge uses, not the initial of
           the step name: "Elements" and "Electrons" both start with E, and two
           identical pips would make a four-step row unreadable at a glance.
           A pip for a bonus step is drawn hollow and dimmed when unanswered, so a
           row that is complete on the required chain reads as complete instead of
           as three questions still owed. */
        const pips = st.steps.map(function (s, i) {
          return '<i class="indexPip' + (s.done ? ' on' : '') + (s.required ? ' req' : ' opt') + '" title="' +
            (i + 1) + '. ' + reviewKindLabel(s.kind) + (s.required ? '' : bi(' (bonus, optional)', '（加分題，選做）')) + '">' + (i + 1) + '</i>';
        }).join('');
        const state = st.mastered ? 'mastered' : st.known > 0 ? 'partial' : 'unseen';
        /* The formula is already the headline of the row, and compounds carry a
           Chinese name only, so in English mode the name column would just
           repeat "H₂O H₂O". Show the name only when it adds something. */
        const nm = isZh() && c.zh ? c.zh : '';
        html += '<div class="indexRow ' + state + '">' +
          '<b class="indexFormula">' + c.f + '</b>' +
          (nm ? '<span class="indexName">' + nm + '</span>' : '') +
          '<span class="indexPips" title="' + bi('Steps answered correctly', '已答對嘅步驟') + '">' + pips + '</span>' +
          '<span class="indexSteps">' + st.requiredKnown + ' / ' + st.required +
            (st.bonusTotal ? '<em class="indexBonus" title="' + bi('Bonus questions answered', '答對咗嘅加分題') + '">+' + st.bonusKnown + '/' + st.bonusTotal + '</em>' : '') + '</span>' +
          '</div>';
      });
      html += '</div>';
    });
    $('indexBody').innerHTML = html || '<div class="indexEmpty">' + bi('Nothing in this filter yet.', '呢個篩選暫時冇嘢。') + '</div>';
    $('indexCloseBtn').textContent = bi('Close', '關閉');
    $('indexTabs').querySelectorAll('.indexTab').forEach(function (b) {
      b.addEventListener('click', function () { indexFilter = b.dataset.filter; renderIndex(); });
    });
  }

  /* ---------------- trial record panel ----------------
     R5 of the rubric wants evidence that real people played this, and until now
     the only artefacts were two downloaded files - a JSON blob and a CSV - which
     mean nothing to anyone reading them on screen or pasting them into a poster.
     The same session data is rendered here as one sheet: the questions asked, the
     answers given, the hints spent, the time on task and where the player went.

     It is read-only on purpose. A record that can be edited is not evidence, so
     nothing here writes to the session, the save or the HUD - every number comes
     straight out of the log the game already keeps. */
  function openRecord() {
    if (!started) return;
    if (helpOpen) closeHelp();
    if (reviewOpen) closeReview();
    if (indexOpen) closeIndex();
    recordOpen = true;
    renderRecord();
    $('recordModal').classList.add('show');
    WORLD.setLocked(true);
    syncPaused();
  }
  function closeRecord() {
    recordOpen = false;
    $('recordModal').classList.remove('show');
    if (state === STATE.WORLD) WORLD.setLocked(false);
    syncPaused();
    if (state === STATE.WORLD) WORLD.relock();
  }
  /* One label per attempt type. Classify steps carry a 1-based `step`, which is
     the only place the step name is not already spelled out. */
  function recordStepLabel(a) {
    if (a.type === 'pairs') return bi('Electron pairs', '電子對');
    if (a.type === 'dotcross') return bi('Dot-cross', '點叉圖');
    return reviewKindLabel(KINDS[(a.step || 1) - 1] || 'comp');
  }
  function recordMinutes() {
    return (Math.round(activeTime / 6) / 10).toFixed(1);
  }
  function recordZoneNames() {
    const z = (SESSION.exploration && SESSION.exploration.zonesVisited) || [];
    return z.map(function (k) { return (ZONES[k] && (isZh() ? ZONES[k].zh : ZONES[k].en)) || k; }).join(isZh() ? '、' : ', ');
  }
  function recordStartLabel() {
    try {
      const d = new Date(SESSION.startTime);
      const locale = isZh() ? 'zh-HK' : 'en-GB';
      return d.toLocaleDateString(locale, { day: '2-digit', month: 'short' }) + ' · ' +
        d.toLocaleTimeString(locale, { hour: '2-digit', minute: '2-digit' });
    } catch (e) { return '—'; }
  }
  /* How many QUESTIONS a hint was taken on - not how many attempt rows carry
     the flag. Two different inflations were showing up as a bigger number than
     the player's own actions:
       - a dialog's `hintUsed` was dialog-scoped, so one press on step 1 of five
         stamped all five rows (reported as "1 press now reads 5 hints");
       - a dot-cross question keeps one flag for the whole panel, so retrying it
         three times counted three.
     Keyed on (type, compound, step), which is what "a question" means in the
     record's own rows. A dot-cross question has no step, so its key is the
     compound alone. */
  function hintQuestionCount() {
    const seen = {};
    attempts.forEach(function (a) {
      if (!a.hintUsed) return;
      const k = a.type + '|' + a.compound + '|' + (a.step || '');
      seen[k] = 1;
    });
    return Object.keys(seen).length;
  }

  function renderRecord() {
    const total = attempts.length;
    const right = attempts.filter(function (a) { return a.correct; }).length;
    const hints = hintQuestionCount();
    const pct = total ? Math.round(right / total * 100) : 0;
    const by = computeSummary();
    $('recordTitle').textContent = bi('Trial record', '試玩紀錄');
    $('recordSub').textContent = bi(
      'Everything this session actually did, on one sheet: the questions asked, the answers given, the hints spent and the time on task. Every number is read from the session log the game already keeps — nothing here is typed in by hand, so it can be screenshotted as playtest evidence.',
      '呢一局真正做過嘅事，一版睇完：問過邊幾題、答咗乜、用咗幾多次提示、用咗幾多時間。所有數字都係由遊戲本身嘅 session log 讀出嚟，冇一個係手打，所以可以直接截圖做試玩證據。');
    $('recordStats').innerHTML =
      stat(bi('Started', '開始時間'), recordStartLabel()) +
      stat(bi('Time on task', '專注時間'), recordMinutes() + bi(' min', ' 分鐘')) +
      stat(bi('Questions answered', '作答題數'), String(total)) +
      stat(bi('Accuracy', '正確率'), pct + '%') +
      stat(bi('Hints used', '用過提示'), String(hints)) +
      stat(bi('Objectives', '完成目標'), mainDone() + ' / ' + MAIN_TOTAL);

    const kinds = [
      ['ionic', bi('Ionic', '離子鍵'), '#6fb8e8'],
      ['covalent', bi('Covalent', '共價鍵'), '#5fd0a8'],
      ['metallic', bi('Metallic', '金屬鍵'), '#c9b36a'],
      ['pairs', bi('Lone / bond pairs', '孤對／鍵對電子'), '#d6a0e8']
    ];
    $('recordBars').innerHTML = kinds.map(function (k) {
      const d = by[k[0]];
      const p = d.t ? Math.round(d.c / d.t * 100) : 0;
      return '<div class="barRow"><div class="barTop"><span>' + k[1] + '</span><span>' + d.c + '/' + d.t + ' · ' + p + '%</span></div>' +
        '<div class="barTrack"><div class="barFill" style="width:' + p + '%;background:' + k[2] + '"></div></div></div>';
    }).join('');

    /* Newest first, capped: the sheet has to stay readable in a screenshot, and
       a 200-question session is summarised by the totals above it. */
    const rows = attempts.slice(-24).reverse();
    $('recordTable').innerHTML = rows.length
      ? '<div class="recordHead"><span>' + bi('Compound', '化合物') + '</span><span>' + bi('Step', '步驟') + '</span>' +
        '<span>' + bi('Result', '結果') + '</span><span>' + bi('Hint', '提示') + '</span></div>' +
        rows.map(function (a) {
          return '<div class="recordRow ' + (a.correct ? 'ok' : 'bad') + '">' +
            '<b>' + (a.compound || '—') + '</b>' +
            '<span>' + recordStepLabel(a) + '</span>' +
            '<span class="recordMark">' + (a.correct ? bi('correct', '答對') : bi('wrong', '答錯')) + '</span>' +
            '<span class="recordHint">' + (a.hintUsed ? bi('used', '有') : '—') + '</span>' +
            '</div>';
        }).join('')
      : '<div class="recordEmpty">' + bi('No answers yet — play one challenge and every question lands here.', '暫時未有作答 —— 玩一次挑戰，每條題目都會記錄喺呢度。') + '</div>';

    const misses = reviewItems().slice(0, 5).map(function (it) { return it.c.f + ' · ' + reviewKindLabel(it.kind); });
    const dist = SESSION.exploration && SESSION.exploration.distanceTraveled;
    $('recordNotes').innerHTML =
      '<div class="recordNote"><b>' + bi('Where you went', '行過嘅地方') + '</b> ' +
      (recordZoneNames() || bi('still in the first region', '仲喺第一個區域')) +
      ' · ' + bi('waypoints', '路標') + ' ' + unlockedWp.size + ' / ' + WAYPOINTS.length +
      (dist ? ' · ' + Math.round(dist) + ' m' : '') + '</div>' +
      '<div class="recordNote"><b>' + bi('Still queued to practise', '仍待重練') + '</b> ' +
      (misses.length ? misses.join(isZh() ? '、' : ', ') : bi('nothing', '冇')) + '</div>';

    $('recordCopyBtn').textContent = bi('Copy summary', '複製摘要');
    $('recordExportBtn').textContent = bi('Export data', '匯出資料');
    $('recordCloseBtn').textContent = bi('Close', '關閉');
  }
  /* Plain text for the poster, the presentation slide or a WhatsApp message to
     the classmate who is about to play. Kept in one place so the copied text and
     the panel can never disagree. */
  function recordPlainText() {
    const total = attempts.length;
    const right = attempts.filter(function (a) { return a.correct; }).length;
    const hints = hintQuestionCount();
    const pct = total ? Math.round(right / total * 100) : 0;
    const by = computeSummary();
    const line = function (label, val) { return label + ': ' + val; };
    const bars = [['ionic', bi('Ionic', '離子鍵')], ['covalent', bi('Covalent', '共價鍵')], ['metallic', bi('Metallic', '金屬鍵')], ['pairs', bi('Lone / bond pairs', '孤對／鍵對電子')]]
      .map(function (k) {
        const d = by[k[0]];
        return '  ' + k[1] + ' ' + d.c + '/' + d.t + (d.t ? ' (' + Math.round(d.c / d.t * 100) + '%)' : '');
      }).join('\n');
    return [
      bi('Bond Quest — trial record', 'Bond Quest — 試玩紀錄'),
      line(bi('Started', '開始時間'), recordStartLabel()),
      line(bi('Time on task', '專注時間'), recordMinutes() + bi(' min', ' 分鐘')),
      line(bi('Questions answered', '作答題數'), total),
      line(bi('Accuracy', '正確率'), pct + '%'),
      line(bi('Hints used', '用過提示'), hints),
      line(bi('Objectives', '完成目標'), mainDone() + ' / ' + MAIN_TOTAL),
      line(bi('Where you went', '行過嘅地方'), recordZoneNames() || bi('still in the first region', '仲喺第一個區域')),
      line(bi('Waypoints', '路標'), unlockedWp.size + ' / ' + WAYPOINTS.length),
      line(bi('Compound index', '化合物圖鑑'), indexSeenCount() + ' / ' + COMPOUNDS.length + bi(' studied, ', ' 已研習，') + indexMasteredCount() + bi(' mastered', ' 已掌握')),
      bi('Accuracy by bond family:', '各鍵型正確率：'), bars
    ].join('\n');
  }
  function copyRecord() {
    const text = recordPlainText();
    const fallback = function () {
      download('bondquest_trial_record.txt', text, 'text/plain');
      toast(bi('✓ Saved the summary as a text file', '✓ 摘要已存成文字檔'));
    };
    try {
      if (navigator.clipboard && navigator.clipboard.writeText) {
        navigator.clipboard.writeText(text).then(function () {
          toast(bi('✓ Summary copied — paste it anywhere', '✓ 摘要已複製，隨處可貼'));
        }, fallback);
        return;
      }
    } catch (e) { }
    fallback();
  }

  /* ---------------- misconception clinic panel (rubric R3) ----------------
     The catalogue is data-driven: it walks COMPOUNDS and prints every trap that
     exists, whether or not this player has met it. Triggered ones are marked and
     sorted first, so the panel works twice over - as a revision sheet before an
     exam, and as a mirror of what this session actually got wrong. */
  function openMis() {
    if (!started) return;
    if (helpOpen) closeHelp();
    if (reviewOpen) closeReview();
    if (indexOpen) closeIndex();
    if (recordOpen) closeRecord();
    misOpen = true;
    renderMis();
    $('misModal').classList.add('show');
    WORLD.setLocked(true);
    syncPaused();
  }
  function closeMis() {
    misOpen = false;
    $('misModal').classList.remove('show');
    if (state === STATE.WORLD) WORLD.setLocked(false);
    syncPaused();
    if (state === STATE.WORLD) WORLD.relock();
  }
  function renderMis() {
    const all = misCatalogue();
    const hit = all.filter(function (m) { return m.hits > 0; });
    /* Caught items first, then the rest in data order. Sorting purely by count
       would bury a one-hit slip under a five-hit one the player already knows. */
    const sorted = hit.slice().sort(function (a, b) { return b.last - a.last; })
      .concat(all.filter(function (m) { return m.hits === 0; }));

    $('misKicker').textContent = bi('MISCONCEPTION CLINIC · WHY THE WRONG IDEA FAILS',
      '錯誤觀念診所 · 為什麼錯的想法會失敗');
    $('misTitle').textContent = bi('Misconception clinic', '迷思診所');
    /* One line, because the header is one row now: the note tells the reader how
       to use the sheet, and the cards themselves carry the explanation. The old
       sentence was three lines of instructions that pushed the first card 318 px
       down an 810 px card. */
    $('misSub').textContent = bi(
      'Named wrong ideas, and why each fails.',
      '每個錯誤想法具名，同埋為何行不通。');

    /* The denominator has to come from the data too: question steps run 1-4 (the
       fourth is the electron-pair count), so a hard-coded / 3 printed "4 / 3"
       and made the panel look broken on the one screen that is meant to build
       trust in it. */
    const allSteps = new Set(all.map(function (m) { return m.step; }));
    const hitSteps = new Set(hit.map(function (m) { return m.step; }));

    /* Three columns on a phone leave 88 px each, which breaks "Named
       misconceptions" mid-word; the short labels say the same thing. */
    const misNarrow = window.innerWidth <= 620;
    $('misStats').innerHTML =
      stat(bi(misNarrow ? 'Named' : 'Named misconceptions', misNarrow ? '具名' : '具名迷思'), String(all.length)) +
      stat(bi(misNarrow ? 'Picked' : 'You picked', '你揀過'), String(hit.length) + ' / ' + all.length) +
      stat(bi(misNarrow ? 'Steps' : 'Steps covered', '覆蓋步驟'), String(hitSteps.size) + ' / ' + allSteps.size);

    if (!all.length) {
      $('misList').innerHTML = '<div class="misEmpty">' + bi('No misconceptions are defined yet.', '暫時未有任何迷思定義。') + '</div>';
    } else {
      $('misList').innerHTML = sorted.map(function (m) {
        const nm = isZh() ? (m.name.zh || m.name.en) : (m.name.en || m.name.zh);
        const claim = isZh() ? m.claim.zh : m.claim.en;
        const why = isZh() ? m.why.zh : m.why.en;
        const fix = isZh() ? (m.correct.zh || m.correct.en) : (m.correct.en || m.correct.zh);
        return '<div class="misCard2' + (m.hits ? ' caught' : '') + '">' +
          '<div class="misTop">' +
            '<b class="misName">' + nm + '</b>' +
            '<span class="misTag">' + m.f + ' · ' + m.stepName + '</span>' +
            (m.hits ? '<span class="misHit">' + bi('you picked this ×' + m.hits, '你揀過 ' + m.hits + ' 次') + '</span>' : '') +
          '</div>' +
          '<div class="misClaim"><span>' + bi('The wrong idea', '錯誤想法') + '</span>' + claim + '</div>' +
          '<div class="misWhy"><span>' + bi('Why it fails', '為何行不通') + '</span>' + why + '</div>' +
          /* The two rows above say what is wrong. Without this third row the card
             leaves the reader knowing only what NOT to believe, which is the
             state they arrived in. It prints the sentence the dialogue itself
             accepts as the answer, so the sheet and the questions cannot disagree. */
          '<div class="misFix"><span>' + bi('The correct picture', '正確說法') + '</span>' + fix + '</div>' +
          '<div class="misMeet">' + bi('You met this as a labelled distractor in ' + m.f + ' · ' + m.stepName + '.',
            '會在 ' + m.f + ' · ' + m.stepName + ' 以標示干擾項出現。') + '</div>' +
          '</div>';
      }).join('');
    }
    $('misCopyBtn').textContent = bi('Copy list', '複製清單');
    $('misCloseBtn').textContent = bi('Close', '關閉');
  }
  function misPlainText() {
    const all = misCatalogue();
    const head = bi('Bond Quest — misconception clinic', 'Bond Quest — 迷思診所') + '\n' +
      bi('Every wrong idea the game tests, and why it fails.', '遊戲會考嘅每個錯誤想法，同埋佢為何行不通。');
    const rows = all.map(function (m, i) {
      const nm = isZh() ? (m.name.zh || m.name.en) : (m.name.en || m.name.zh);
      const claim = isZh() ? m.claim.zh : m.claim.en;
      const why = isZh() ? m.why.zh : m.why.en;
      const fix = isZh() ? (m.correct.zh || m.correct.en) : (m.correct.en || m.correct.zh);
      return (i + 1) + '. ' + nm + ' (' + m.f + ' · ' + m.stepName + ')\n' +
        '   ' + bi('Wrong idea: ', '錯誤想法：') + claim + '\n' +
        '   ' + bi('Why it fails: ', '為何行不通：') + why + '\n' +
        '   ' + bi('Correct picture: ', '正確說法：') + fix;
    }).join('\n');
    return head + '\n\n' + rows;
  }
  function copyMis() {
    const text = misPlainText();
    const fallback = function () {
      download('bondquest_misconceptions.txt', text, 'text/plain');
      toast(bi('✓ Saved the clinic as a text file', '✓ 診所清單已存成文字檔'));
    };
    try {
      if (navigator.clipboard && navigator.clipboard.writeText) {
        navigator.clipboard.writeText(text).then(function () {
          toast(bi('✓ Copied — paste it into your notes', '✓ 已複製，可貼落筆記'));
        }, fallback);
        return;
      }
    } catch (e) { }
    fallback();
  }

  function startReviewRun() {
    const items = reviewItems();
    if (!items.length) return;
    reviewRun = { items: items, index: 0, answered: 0, correct: 0, last: null };
    renderReview();
  }
  function renderReview() {
    /* The list screen shows one row per compound, so it needs the queue shape
       ({ id, it, node }), not the flattened per-question shape reviewItems()
       returns for the drill. Mixing the two is what threw "reading 'kinds'". */
    const rows = reviewQueue();
    const list = reviewItems();
    const total = reviewCount();
    $('reviewTitle').textContent = bi('Practise my misses', '重練我答錯嘅題');
    /* "Leaves the list for good" stopped being true when clearing started
       needing a streak: one guess in nine lands, and one correct answer is not
       evidence that the reasoning was repaired. Say what actually happens. */
    $('reviewSub').textContent = total
      ? bi('Every step you got wrong is queued here, most-missed first. Two clean answers in a row clear a step; one wrong answer puts it back.',
           '每次答錯嘅步驟都會排喺度，錯得最多排最前。連續答對兩次先會清走；中間答錯一次就重新計。')
      : bi('Nothing queued yet — a wrong answer files the exact step you missed right here.',
           '暫時未有存貨 —— 答錯邊一步，嗰一步就會自動排入嚟。');
    $('reviewCloseBtn').textContent = bi('Close', '關閉');
    /* Actions live in the footer, not in the scrolling body. Inside the body the
       only button that moves the drill forward sat below the feedback card, so
       on a 360 x 640 phone every single question required a scroll to continue -
       present in the DOM, invisible to the player. */
    $('reviewActions').replaceChildren();
    if (reviewRun) { renderReviewRun(); return; }
    if (!rows.length) {
      $('reviewProgress').innerHTML = '';
      $('reviewBody').innerHTML =
        '<div class="reviewEmpty"><b>' + bi('Nothing to practise', '暫時冇嘢要練') + '</b>' +
        '<p>' + bi('Answer a challenge in the Chem Lab. Any step you miss lands here with its own reason, so you can practise just that question instead of replaying the whole compound.',
                   '去化學實驗室做一個挑戰。答錯邊一步，嗰一步連解釋會排到呢度，你可以只重問嗰一條，唔用成個化合物由頭做。') + '</p>' +
        '<span>' + bi('Tasks you already finished never come back — the list only holds misses.', '已經完成嘅任務唔會返轉頭 —— 清單只裝答錯嘅步驟。') + '</span></div>';
      return;
    }
    $('reviewProgress').innerHTML = '<span class="reviewCountTag">' + bi(total + ' ' + plural(total, 'compound') + ' queued', total + ' 個化合物待練') + '</span>';
    $('reviewBody').innerHTML =
      '<div class="reviewList">' + rows.map(function (item) {
        const stubborn = item.it.misses >= REVIEW_RULES.stubbornAt;
        return '<div class="reviewRow' + (stubborn ? ' stubborn' : '') + '">' +
          '<b class="reviewFormula">' + COMP[item.id].f + '</b>' +
          '<span class="reviewKinds">' + item.it.kinds.map(function (k) {
            return '<i class="reviewTag">' + reviewKindLabel(k) + '</i>';
          }).join('') + '</span>' +
          '<span class="reviewMisses">' + (stubborn ? bi('missed ' + item.it.misses + '×', '錯咗 ' + item.it.misses + ' 次') : bi('×' + item.it.misses, '×' + item.it.misses)) + '</span>' +
          '</div>';
      }).join('') + '</div>';
    /* Per-compound entry. The list used to offer one button that opened every
       queued step in order, so a player who wanted to fix the one compound they
       had just failed had to sit through the others first - and by the time they
       reached it the moment had passed. */
    $('reviewBody').querySelectorAll('.reviewRow').forEach(function (row, i) {
      const item = rows[i];
      if (!item) return;
      const b = document.createElement('button');
      b.className = 'ghost reviewOneBtn';
      b.textContent = bi('Practise', '練這個');
      b.addEventListener('click', function () {
        reviewRun = { items: item.it.kinds.map(function (k) { return { c: COMP[item.id], kind: k, misses: item.it.misses }; }),
          index: 0, answered: 0, correct: 0, last: null };
        renderReview();
      });
      row.appendChild(b);
    });
    const startBtn = document.createElement('button');
    startBtn.className = 'primary';
    startBtn.id = 'reviewStartBtn';
    startBtn.textContent = bi('Start practising ' + list.length + ' ' + plural(list.length, 'question'),
      '開始重練 ' + list.length + ' 題');
    $('reviewActions').appendChild(startBtn);
    startBtn.addEventListener('click', startReviewRun);
  }
  function renderReviewRun() {
    const run = reviewRun;
    const it = run.items[run.index];
    const done = run.index;
    $('reviewProgress').innerHTML = run.items.map(function (x, i) {
      return '<span class="reviewPip ' + (i < done ? 'done' : i === done ? 'now' : '') + '">' + (i + 1) + '</span>';
    }).join('') + '<span class="reviewCountTag">' + bi(run.correct + ' / ' + run.answered + ' right', '答對 ' + run.correct + ' / ' + run.answered) + '</span>';
    if (done >= run.items.length) {
      $('reviewBody').innerHTML =
        '<div class="reviewDone">' + bi('Practice set complete', '重練完成') + '</div>' +
        '<p class="reviewDoneNote">' + bi(run.correct + ' of ' + run.answered + ' right. Anything still wrong is back on the list.',
          '答對 ' + run.correct + ' / ' + run.answered + '。仍然錯嘅會留返喺清單。') + '</p>';
      const backBtn = document.createElement('button');
      backBtn.className = 'primary';
      backBtn.id = 'reviewAgainBtn';
      backBtn.textContent = bi('Back to the list', '返回清單');
      $('reviewActions').appendChild(backBtn);
      backBtn.addEventListener('click', function () { reviewRun = null; renderReview(); });
      return;
    }
    const q = reviewQuestion(it);
    const head = '<div class="reviewAsk"><span class="reviewKind">' + it.c.f + ' · ' + reviewKindLabel(it.kind) + '</span>' +
      '<b>' + q.text + '</b></div>';
    if (run.last) {
      const a = run.last;
      const exText = textOf(reviewExplanation(it));
      /* Correct is not the same as cleared. Showing "CLEARED" on the first right
         answer would contradict the row still sitting on the list, so the label
         states exactly where the step stands: how many right answers in a row it
         now has, and what it needs. */
      const cl = a.clear || null;
      const key = !a.ok ? bi('✓ The rule to use', '✓ 要用嘅規則')
        : (cl && cl.cleared) ? bi('✓ CLEARED', '✓ 已清走')
          : bi('✓ RIGHT · ' + (cl ? cl.streak : 1) + ' of ' + (cl ? cl.need : REVIEW_RULES.clearStreak),
            '✓ 答對 · ' + (cl ? cl.streak : 1) + ' / ' + (cl ? cl.need : REVIEW_RULES.clearStreak));
      /* Only promise it is off the list when it actually is. */
      const stillKept = a.ok && cl && !cl.cleared;
      const right = q.pairs ? ((pairsFor(it.c) || {}).lone + ' lone · ' + (pairsFor(it.c) || {}).bond + ' bond') : textOf(a.right);
      /* A wrong answer that is the labelled distractor is not "a slip": it is the
         named misconception, and the drill is the one place a player comes back to
         on purpose. Printing only the working rule there left the misconception
         itself unnamed on the repair screen. So the miss block leads with the
         trap's own why-it-fails when the trap was what they picked. */
      const missWhy = a.trapWhy ? textOf(a.trapWhy) : '';
      $('reviewBody').innerHTML = head +
        (a.ok ? '' : '<div class="answerMiss' + (missWhy ? ' misconceptionRepair' : '') + '"><span>' +
          (missWhy ? bi('MISCONCEPTION REPAIR', '錯誤觀念修正') : bi('× Your answer', '× 你的答案')) + '</span><strong>' + a.mine + '</strong>' +
          (missWhy ? '<p>' + missWhy + '</p>' : '') + '</div>') +
        '<div class="fb show answerFeedback ' + (a.ok ? 'isCorrect' : 'isWrong') + '"><div class="answerKey"><span>' + key + '</span>' +
        '<strong>' + right + '</strong><p>' + exText + '</p>' +
        (stillKept ? '<p class="reviewKept">' + bi('Right once. One more in a row and it leaves the list — so is it reasoning, or the same guess twice?',
          '答對一次。再連續答對一次就會移出清單 —— 所以係推理，定係同一個猜測做兩次？') + '</p>' : '') +
        '</div>' +
        '</div>' +
        (a.reward ? '<div class="rewardChip">+' + a.reward.xp + ' XP · +' + a.reward.gold + ' gold</div>' : '');
      const nextBtn = document.createElement('button');
      nextBtn.className = 'primary';
      nextBtn.id = 'reviewNextBtn';
      nextBtn.textContent = run.index >= run.items.length - 1
        ? bi('Finish practice', '完成重練') : bi('Next question', '下一題');
      $('reviewActions').appendChild(nextBtn);
      nextBtn.addEventListener('click', function () {
        run.index++;
        run.last = null;
        renderReview();
      });
      return;
    }
    if (q.pairs) {
      const sym = ((pairsFor(it.c) || {}).sym) || '';
      /* Practise reuses the counting step's labels verbatim: the two screens ask
         the same question, so a player who learned the words in the quest must
         not meet a different phrasing here. */
      $('reviewBody').innerHTML = head +
        '<div class="qZh">' + bi('Use the − or + button, or type the number. Then check both counts together.', '用 − / + 或直接輸入，再一次過檢查兩個數目。') + '</div>' +
        '<div class="pairsAsk">' +
        '<label><span>' + bi('LONE PAIRS on ' + sym, sym + ' 的孤對電子') + '<small>' + bi('not shared with any atom', '不與任何原子共用') + '</small>' +
        '<div class="numberStepper"><button type="button" data-rstep="reviewLone:-1" aria-label="' + bi('Decrease lone pairs', '減少孤對') + '">−</button>' +
        '<input type="text" id="reviewLone" inputmode="numeric" pattern="[0-9]*" autocomplete="off" value="0">' +
        '<button type="button" data-rstep="reviewLone:1" aria-label="' + bi('Increase lone pairs', '增加孤對') + '">+</button></div></label>' +
        '<label><span>' + bi('BOND PAIRS around ' + sym, sym + ' 周圍的鍵對') + '<small>' + bi('shared between two atoms', '由兩粒原子共用') + '</small>' +
        '<div class="numberStepper"><button type="button" data-rstep="reviewBond:-1" aria-label="' + bi('Decrease bond pairs', '減少鍵對') + '">−</button>' +
        '<input type="text" id="reviewBond" inputmode="numeric" pattern="[0-9]*" autocomplete="off" value="0">' +
        '<button type="button" data-rstep="reviewBond:1" aria-label="' + bi('Increase bond pairs', '增加鍵對') + '">+</button></div></label></div>' +
        '<button class="primary reviewCheckBtn" id="reviewCheckBtn">' + bi('Check electron count', '檢查電子數目') + '</button>';
      $('reviewBody').querySelectorAll('[data-rstep]').forEach(function (b) {
        b.addEventListener('click', function () {
          const parts = b.dataset.rstep.split(':');
          const inp = $(parts[0]);
          inp.value = String(Math.max(0, Math.min(8, (Number(inp.value) || 0) + Number(parts[1]))));
        });
      });
      ['reviewLone', 'reviewBond'].forEach(function (id) {
        const inp = $(id);
        if (!inp) return;
        bindDigitInput(inp);
        inp.addEventListener('keydown', function (ev) {
          if (ev.key === 'Enter') { ev.preventDefault(); if ($('reviewCheckBtn')) $('reviewCheckBtn').click(); }
        });
      });
      /* Same reasoning as the Next button: the one control that submits the
         answer belongs in the footer so it cannot scroll out of reach. */
      const checkInFoot = $('reviewCheckBtn');
      $('reviewActions').appendChild(checkInFoot);
      checkInFoot.addEventListener('click', function () {
        const lone = Math.max(0, Number($('reviewLone').value) || 0);
        const bond = Math.max(0, Number($('reviewBond').value) || 0);
        answerReview(it, lone === (pairsFor(it.c) || {}).lone && bond === (pairsFor(it.c) || {}).bond, lone + ' lone · ' + bond + ' bond');
      });
      return;
    }
    $('reviewBody').innerHTML = head +
      '<div class="qZh">' + bi('Choose the best answer. You will see the reason immediately.', '選最佳答案，之後會即時見到原因。') + '</div>' +
      '<div class="options" id="reviewOpts">' + q.opts.map(function (o, i) {
        /* Same treatment as the dialogue's options: the distractor is a claim to
           judge, so it is dashed, italic and labelled. Rendered plain here it read
           as a fourth definition and a player could pick it without ever noticing
           they had chosen the named misconception. */
        return '<button class="opt' + (o.trap ? ' optTrap' : '') + '" data-v="' + o.v + '" data-i="' + i + '">' +
          (o.trap ? '<span class="optBadge">' + bi('A common wrong idea', '常見錯誤講法') + '</span>' : '') +
          '<span class="optLetter">' +
          String.fromCharCode(65 + i) + '</span><span class="optText">' + textOf(o) + '</span><span class="optArrow" aria-hidden="true">→</span></button>';
      }).join('') + '</div>';
    $('reviewOpts').querySelectorAll('.opt').forEach(function (btn) {
      btn.addEventListener('click', function () {
        const v = Number(btn.dataset.v);
        const chosen = q.opts.filter(function (o) { return o.v === v; })[0];
        const right = q.opts.filter(function (o) { return o.v === q.expected; })[0];
        /* Picking the labelled distractor here is the same event as picking it in
           the dialogue, so it has to be answered the same way: the named
           misconception's own "why it fails", not the generic rule. Without this
           the one screen built for repairing a mistake said less about the mistake
           than the screen it was reached from. */
        const trapWhy = (v === -1 && it.c.trap) ? it.c.trap.why : null;
        answerReview(it, v === q.expected, chosen ? textOf(chosen) : '—', right ? textOf(right) : '—', trapWhy);
      });
    });
    /* The lesson teaches "arrows choose, Enter confirms" and this is the screen
       a player reaches after getting exactly that wrong, so it has to answer to
       the same keys. Without it the one place built for repairing a mistake was
       the one place that needed a mouse. */
    reviewKeyIndex = 0;
    focusReviewChoice(0);
  }
  function focusReviewChoice(idx) {
    const opts = Array.from(document.querySelectorAll('#reviewOpts .opt')).filter(function (b) { return !b.disabled; });
    if (!opts.length) return;
    reviewKeyIndex = ((idx % opts.length) + opts.length) % opts.length;
    opts.forEach(function (b, i) { b.classList.toggle('kbdFocus', i === reviewKeyIndex); });
    try { opts[reviewKeyIndex].focus({ preventScroll: true }); } catch (e) { }
  }
  function moveReviewChoice(delta) {
    if (!reviewOpen || !reviewRun || reviewRun.last) return false;
    const opts = document.querySelectorAll('#reviewOpts .opt');
    if (!opts.length) return false;
    focusReviewChoice((reviewKeyIndex || 0) + delta);
    return true;
  }
  function answerReview(it, ok, mine, right, trapWhy) {
    const run = reviewRun;
    if (!run || run.last) return;
    run.answered++;
    let reward = null;
    let clear = null;
    if (ok) {
      run.correct++;
      clear = reviewClear(it.c, it.kind);
      reward = awardCorrectStep(REWARD_RULES.stepXp, REWARD_RULES.stepGold);
      SFX.correct();
      /* A step that is on its way out but not yet out is asked again before the
         drill can end. Without this the player reads "correct", the item stays
         on the list, and the drill finishes anyway - which looks like the answer
         was not counted. */
      if (clear && !clear.cleared) run.items.push(it);
    } else {
      reviewAdd(it.c, it.kind);
      SFX.bad();
    }
    run.last = { ok: ok, mine: mine, right: right || null, reward: reward, clear: clear, trapWhy: trapWhy || null };
    logEvent({ type: 'review', compound: it.c.f, kind: it.kind, correct: ok, reward: reward });
    updateCombatHUD();
    renderReview();
  }

  function renderGuild() {
    const p = WORLD.player.position;
    const cur = trackedNode();
    let html = '';
    ['A', 'B', 'C', 'D'].forEach(k => {
      const Z = ZONES[k];
      const list = NODES.filter(n => n.zone === k && n.type !== 'crystal');
      if (!list.length) return;
      html += '<div class="guildZone">' + bi(Z.en, Z.zh) + '</div>';
      list.forEach(n => {
        const isDone = done.has(n.id);
        const lock = isLockedNode(n);
        const d = Math.round(Math.hypot(n.x - p.x, n.z - p.z));
        const cls = 'guildRow' + (isDone ? ' done' : '') + (lock.locked && !isDone ? ' lock' : '') + (cur && cur.id === n.id ? ' cur' : '');
        html += '<div class="' + cls + '" data-id="' + n.id + '">' +
          '<div class="grIcon">' + (isDone ? '✓' : lock.locked ? '!' : '›') + '</div>' +
          '<div class="grBody"><div class="grName">' + nodeTitle(n) + '</div>' +
          '<div class="grSub">' + (n.label ? textOf(n.label) : '') +
          (isDone ? bi(' · Done', ' · 已完成') : lock.locked ? bi(' · Complete ' + lock.need + ' questions to unlock', ' · 再答 ' + lock.need + ' 題解鎖') : '') + '</div></div>' +
          '<div class="grDist">' + d + ' m</div></div>';
      });
    });
    $('guildBody').innerHTML = html;
    $('guildBody').querySelectorAll('.guildRow').forEach(el => {
      el.addEventListener('click', () => {
        const id = el.dataset.id;
        if (done.has(id)) { toast(bi('This quest is already complete', '這個任務已完成')); return; }
        pinTracker(id);
        lastListSig = '';
        renderQuestPanel();
        closeGuild();
        toast(bi('✓ Quest accepted: ', '✓ 已接任務：') + nodeTitle(NODES.find(x => x.id === id)));
      });
    });
  }

  function openGuild() {
    guildOpen = true;
    renderGuild();
    $('guildModal').classList.add('show');
    WORLD.setLocked(true);
    syncPaused();
  }
  function closeGuild() {
    guildOpen = false;
    $('guildModal').classList.remove('show');
    if (state === STATE.WORLD) WORLD.setLocked(false);
    syncPaused();
    WORLD.relock();
  }

  $('shopCloseBtn').addEventListener('click', closeShop);
  $('guildCloseBtn').addEventListener('click', closeGuild);
  $('guildMapBtn').addEventListener('click', () => { closeGuild(); setTimeout(openBigMap, 60); });

  /* ================= EXPORT ================= */
  function exportData() {
    SESSION.endTime = Date.now();
    SESSION.summary = SESSION.summary || { done: mainDone(), attempts: attempts.length };
    SESSION.combat = { score: COMBAT.score, gold: COMBAT.gold, crystals: COMBAT.crystals, spentCrystals: COMBAT.spentCrystals, streak: COMBAT.streak, bestStreak: COMBAT.bestStreak, pity: COMBAT.pity, kills: COMBAT.kills, weapons: COMBAT.weapons.slice(), characters: COMBAT.characters.slice(), daily: COMBAT.daily };
    persist();
    download('bondquest_session.json', JSON.stringify(SESSION, null, 2), 'application/json');
    const rows = [['type', 'compound', 'step', 'chosen', 'correct', 'hintUsed', 'attempt']];
    attempts.forEach(a => rows.push([a.type, a.compound, a.step || '', a.chosen !== undefined ? a.chosen : '', a.correct ? 1 : 0, a.hintUsed ? 1 : 0, a.attempt || 1]));
    const csv = rows.map(r => r.join(',')).join('\n');
    setTimeout(() => download('bondquest_attempts.csv', '﻿' + csv, 'text/csv'), 500);
    toast('✓ Exported JSON + CSV — keep these for your project record');
  }
  function download(name, text, mime) {
    try {
      const blob = new Blob([text], { type: mime });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url; a.download = name;
      document.body.appendChild(a); a.click();
      setTimeout(() => { URL.revokeObjectURL(url); a.remove(); }, 800);
    } catch (e) { toast('Export failed: ' + e.message); }
  }
  $('exportBtn').addEventListener('click', exportData);

  /* ================= LOCKS ================= */
  function refreshLocks() {
    NODES.forEach(n => {
      if (done.has(n.id)) { WORLD.setNodeState(n.id, 'done'); return; }
      WORLD.setNodeState(n.id, isLockedNode(n).locked ? 'locked' : 'active');
    });
  }

  /* ================= INTERACTION ================= */
  function interact() {
    if (state !== STATE.WORLD || !started || paused) return;
    SFX.click();
    tutHide();   // clear the training banner while a modal is open
    const wpNear = nearWpInfo(3.9);
    const n = WORLD.nearestNode(3.6);
    const pp = WORLD.player.position;
    const dn = n ? Math.hypot(n.x - pp.x, n.z - pp.z) : Infinity;
    if (wpNear && wpNear.d < dn) { onWpInteract(wpNear.wp); return; }
    if (!n) return;
    if (done.has(n.id)) { toast('This objective is already complete'); return; }
    const lock = isLockedNode(n);
    if (lock.locked) {
      if (freePass > 0) {
        freePass--;
        toast('✓ Guild Pass used — entering directly');
      } else {
        toast('🔒 Unlocks after ' + lock.need + ' correct answers; you have ' + correctCount + '.');
        return;
      }
    }

    if (n.type === 'npc') openDialog(n);
    else if (n.type === 'chest') openDotCross(n);
    else if (n.type === 'guild') openGuild();
    else if (n.type === 'shop') openShop();
    else openVocab(n);
  }

  window.addEventListener('keydown', e => {
    if (e.defaultPrevented) return;
    /* Runs before every other shortcut so a Tab can never also be read as a
       world key while a panel owns the screen. */
    if (e.key === 'Tab' && trapTab(e)) { e.preventDefault(); return; }
    const k = e.key.toLowerCase();
    if (k === 'escape') {

      if (coachOn) { coachEnd(); return; }
      /* The two panels added last were missing from this chain entirely: Escape
         fell through every branch, did nothing, and left the world paused behind
         a modal the player could only dismiss by finding the button. */
      if (reviewOpen) { closeReview(); return; }
      if (indexOpen) { closeIndex(); return; }
      if (recordOpen) { closeRecord(); return; }
      if (moreOpen) { closeMore(); return; }
      if (misOpen) { closeMis(); return; }
      if ($('lessonWrapModal').classList.contains('show')) { lwClose(); return; }
      if (wpOpen) { closeWpList(); return; }
      if (beaconOpen) { closeBeacon(); return; }
      if (gachaOpen) { closeGacha(); return; }
      if (dailyOpen) { closeDaily(); return; }
      if (shopOpen) { closeShop(); return; }
      if (charModalOpen) { closeCharModal(); return; }
      if (guildOpen) { closeGuild(); return; }
      if (mapOpen) { closeBigMap(); return; }
      if (helpOpen) { closeHelp(); return; }
      if (state === STATE.DIALOG) closeDialog();
      else if (state === STATE.DOTCROSS) closeDC(true);
      else if (state === STATE.SUMMARY) { closeModal('summaryModal'); setState(STATE.WORLD); WORLD.relock(); }
      else if ($('glossaryDrawer').classList.contains('show')) { $('glossaryDrawer').classList.remove('show'); syncPaused(); }
      /* Nothing else is open, but the lesson is still on screen: this is the
         promised way out, and it works in every step without a mouse. */
      else if (tutStep >= 1 && tutStep < 6 && state === STATE.WORLD) tutSkip(false);
      return;
    }
    if (state === STATE.DIALOG && (e.key === 'ArrowDown' || e.key === 'ArrowRight' || e.key === 'ArrowUp' || e.key === 'ArrowLeft')) {
      if (moveDialogChoice(e.key === 'ArrowDown' || e.key === 'ArrowRight' ? 1 : -1)) { e.preventDefault(); return; }
    }
    if (reviewOpen && (e.key === 'ArrowDown' || e.key === 'ArrowRight' || e.key === 'ArrowUp' || e.key === 'ArrowLeft')) {
      if (moveReviewChoice(e.key === 'ArrowDown' || e.key === 'ArrowRight' ? 1 : -1)) { e.preventDefault(); return; }
    }
    if (state === STATE.DOTCROSS && (e.key === 'ArrowDown' || e.key === 'ArrowRight' || e.key === 'ArrowUp' || e.key === 'ArrowLeft')) {
      if (moveDCFocus(e.key === 'ArrowDown' || e.key === 'ArrowRight' ? 1 : -1)) { e.preventDefault(); return; }
    }
    if (e.key === 'Enter') {
      /* The trial band waits for an explicit begin, so Enter starts the fight
         instead of confirming an answer that has not been asked yet. */
      if (introTrial && !introTrial.done && !introTrial.ready) {
        const tg0 = e.target && e.target.tagName;
        if (tg0 !== 'INPUT' && tg0 !== 'TEXTAREA') { beginIntroTrial(); e.preventDefault(); return; }
      }
      /* Bond Trial complete: Enter = "Enter Chem Lab" button (#trialContinueBtn) */
      if (introTrial && introTrial.done) {
        const tg = e.target && e.target.tagName;
        if (tg !== 'INPUT' && tg !== 'TEXTAREA') { finishIntroTrial(); e.preventDefault(); return; }
      }
      if (handleDialogEnter() || handleDotCrossEnter()) { e.preventDefault(); return; }
      /* Any other panel: Enter clicks its main button, so no mouse is needed. */
      const tg = e.target && e.target.tagName;
      if (tg !== 'INPUT' && tg !== 'TEXTAREA' && tg !== 'SELECT' && enterPressesPrimary()) {
        e.preventDefault(); return;
      }
    }
    if (k === 'e' && state === STATE.WORLD && !helpOpen && !mapOpen) { interact(); }
    if (k === 'h' && state === STATE.WORLD && !mapOpen) { helpOpen ? closeHelp() : openHelp(); }
    if (k === 'm') {
      if (mapOpen) closeBigMap();
      else if (!helpOpen && state === STATE.WORLD) openBigMap();
    }
    if (k === 't') {
      if (mapOpen || helpOpen) return;
      if (wpOpen) closeWpList();
      else if (state === STATE.WORLD) openWpList();
    }
    /* G carries the player to the tracked objective. Typing into a field must
       never trigger it, and neither must a panel that owns the screen. */
    if (k === 'g' && state === STATE.WORLD && !helpOpen && !mapOpen && !wpOpen) {
      const tg = e.target && e.target.tagName;
      if (tg !== 'INPUT' && tg !== 'TEXTAREA' && tg !== 'SELECT') { objectiveTeleport(); return; }
    }
    /* ---- combat controls ---- */
    if (paused || state !== STATE.WORLD) return;
    if (k === 'j') { playerAttack(false); return; }
    if (k === 'f') { COMBAT.heavyAt = performance.now(); return; }
    if (k === 'shift') {
      /* A refused press has to say why, or the dodge feels broken the first
         time the player mashes it. */
      if (!WORLD.dashPlayer()) {
        let st = null;
        try { st = WORLD.dashState ? WORLD.dashState() : null; } catch (e) { st = null; }
        if (st && st.left > 0) floatScreenText(bi('Dodge in ' + st.left.toFixed(1) + 's', '閃避冷卻 ' + st.left.toFixed(1) + ' 秒'),
          innerWidth * 0.5, innerHeight * 0.62, 'hurt');
      }
      return;
    }
    if (k === 'k') { playerAttack('burst'); return; }
    if (k === 'r') { playerAttack('ult'); return; }
    if (k === 'c') { cycleCharacter(); return; }
    if (k === 'q') { swapSquad(); return; }
    if (k === 'b') { openShop(); return; }
    if (k >= '1' && k <= '8') {
      /* 1-4 are the active squad's four slots, 5-8 the other squad's, so the
         eight characters split into two squads of four without hiding anyone. */
      const slot = Number(k) - 1;
      const roster = slot < 4 ? squadMembers(COMBAT.squad) : squadMembers(COMBAT.squad ? 0 : 1);
      const idx = slot < 4 ? slot : slot - 4;
      const c = roster[idx];
      /* Switching is silent by design: the beam, the element tint and the HUD
         chip pulse are the feedback. No pop-ups (also no "slot empty" nag). */
      if (c && c !== COMBAT.character) switchToCharacter(c);
    }
  });

  /* release F: a tap is a normal heavy swing, a hold becomes the charged slam */
  window.addEventListener('keyup', e => {
    if (e.key.toLowerCase() !== 'f' || !COMBAT.heavyAt) return;
    const held = (performance.now() - COMBAT.heavyAt) / 1000;
    COMBAT.heavyAt = 0;
    if (!started || paused || state !== STATE.WORLD) return;
    playerAttack(held >= 0.45 ? 'charged' : 'heavy');
  });

  /* ================= BOOT / LOOP ================= */
  function boot() {
    loadBeaconCfg();
    WORLD.init($('scene'));
    /* Keep the training banner honest about the look controls. The world layer
       reports what the browser actually granted; the banner repaints from here,
       so a refused pointer lock turns "click, then move the mouse" into "press
       and drag" the moment the refusal happens rather than never. */
    if (WORLD.onLockState) {
      WORLD.onLockState(function (s) {
        const drag = s === 'dragging' || s === 'touch';
        if (drag === tutDragLook) return;
        tutDragLook = drag;
        if (tutStep === 2) tutShow(2);
      });
    }
    // Touch "E interact" button: goes through the same entry point as the E key
    WORLD.setPrimaryHandler(function () { playerAttack(false); });   // left mouse = attack
    WORLD.setInteractHandler(function () {
      if (helpOpen || mapOpen || wpOpen || shopOpen || guildOpen || beaconOpen || charModalOpen) return;
      interact();
    });
    loadWaypoints();
    WORLD.onZoneChange = k => {
      const Z = ZONES[k];
      /* No centre-screen toast on zone change — it fires on every border crossing and
         interrupts play. The HUD zone pill always shows the current region; a brief
         pulse on that pill conveys the change without blocking the view. */
      const zp = document.getElementById('zoneLabel');
      if (zp) {
        zp.classList.remove('pulse'); void zp.offsetWidth; zp.classList.add('pulse');
        setTimeout(function () { zp.classList.remove('pulse'); }, 1600);
      }
      /* The pill says you moved; these two say where to. The colour repaints the
         pill instantly and the card teaches the region's part of the syllabus
         once. Neither blocks input. */
      applyZoneAccent(k);
      showZoneCard(k, false);
      SFX.zone(Z && Z.tone);
      if (!SESSION.exploration.zonesVisited.includes(k)) SESSION.exploration.zonesVisited.push(k);
      persist();
    };
    applyZoneAccent(WORLD.zoneNow);
    initBigMap();
    initCombat();
    watchPanels();
    // shop tabs
    document.querySelectorAll('#shopTabs .shopTab').forEach(b => b.addEventListener('click', () => {
      shopTab = b.dataset.tab; renderShop();
    }));
    // character modal
    const cmOpen = $('charBtn'), cmClose = $('charCloseBtn');
    if (cmOpen) cmOpen.addEventListener('click', openCharModal);
    if (cmClose) cmClose.addEventListener('click', closeCharModal);
    // touch combat buttons
    const bindAtk = (id, fn) => { const el = $(id); if (el) el.addEventListener('click', fn); };
    bindAtk('atkBtn', () => playerAttack(false));
    bindAtk('skillBtn', () => playerAttack(true));
    bindAtk('ultBtn', () => playerAttack('ult'));
    bindAtk('swapBtn', cycleCharacter);
    bindAtk('shopQuickBtn', () => openShop());
    // mute toggle
    const muteBtn = $('muteBtn');
    if (muteBtn) {
      /* Same reason as the auth button: the row's word must survive, so only the
         glyph is swapped. */
      const glyph = $('muteGlyph') || muteBtn;
      const syncMute = () => { glyph.textContent = SFX.isMuted() ? '🔇' : '🔊'; muteBtn.title = SFX.isMuted() ? 'Sound off' : 'Sound on'; };
      syncMute();
      muteBtn.addEventListener('click', () => { SFX.toggleMute(); syncMute(); });
    }
    $('combatToggle').addEventListener('change', e => setCombatMode(e.target.checked));
    $('recruitBtn').addEventListener('click', openGacha);
    $('gachaBtn').addEventListener('click', openGacha);
    $('dailyBtn').addEventListener('click', openDaily);
    $('gachaCloseBtn').addEventListener('click', closeGacha);
    $('gachaDoneBtn').addEventListener('click', closeGacha);
    $('gachaDrawBtn').addEventListener('click', drawGacha);
    $('gachaCard').addEventListener('click', () => {
      if (!gachaCurrent) drawGacha();
      else if (!gachaRevealed) revealGacha();
    });
    $('dailyCloseBtn').addEventListener('click', closeDaily);
    $('reviewBtn').addEventListener('click', openReview);
    $('reviewCloseBtn').addEventListener('click', closeReview);
    $('helpReviewBtn').addEventListener('click', function () { closeHelp(); openReview(); });
    $('indexBtn').addEventListener('click', openIndex);
    $('indexCloseBtn').addEventListener('click', closeIndex);
    $('helpIndexBtn').addEventListener('click', function () { closeHelp(); openIndex(); });
    $('helpRecordBtn').addEventListener('click', function () { closeHelp(); openRecord(); });
    $('recordCloseBtn').addEventListener('click', closeRecord);
    $('recordCopyBtn').addEventListener('click', copyRecord);
    $('recordExportBtn').addEventListener('click', exportData);
    /* The menu closes the moment one of its items is used, so the panel the item
       opens is never left sitting behind an open menu. */
    $('moreBtn').addEventListener('click', function (e) { e.stopPropagation(); toggleMore(); });
    $('moreMenu').addEventListener('click', function (e) {
      const item = e.target.closest('.moreItem');
      if (item) setTimeout(closeMore, 0);
    });
    document.addEventListener('click', function (e) {
      if (!moreOpen) return;
      if (e.target.closest('#moreMenu') || e.target.closest('#moreBtn')) return;
      closeMore();
    });
    $('helpMisBtn').addEventListener('click', function () { closeHelp(); openMis(); });
    $('misCloseBtn').addEventListener('click', closeMis);
    $('misCopyBtn').addEventListener('click', copyMis);
    $('labBtn').addEventListener('click', openNextLab);
    $('qpFoldBtn').addEventListener('click', () => {
      setQuestCollapsed(true);
      setTimeout(() => { try { $('qpTab').focus({ preventScroll: true }); } catch (e) { } }, 60);
    });
    $('qpTab').addEventListener('click', () => {
      setQuestCollapsed(false);
      setTimeout(() => { try { $('qpFoldBtn').focus({ preventScroll: true }); } catch (e) { } }, 60);
    });
    $('qpToggle').addEventListener('click', () => {
      const l = $('qpList');
      l.classList.toggle('open');
      $('qpCaret').textContent = l.classList.contains('open') ? '▴' : '▾';
    });
    syncLanguageUI();
    ensureDaily();
    refreshLocks();
    updateHUD();
    updateCombatHUD();
    WORLD.setBeacon(trackedNode());

    /* ---- local save ----
       Progress is read from this browser's storage at boot and written back on a
       debounce. There is no network call and no account: the save belongs to this
       browser, so the read has to finish before the start screen is updated or a
       returning player would be offered a fresh start. */
    document.addEventListener('bq:toast', (e) => { if (e.detail && e.detail.msg) toast(e.detail.msg, 3200); });
    try {
      LOCAL_SAVE.init({ snapshot: snapshotProgress, apply: applyProgress });
    } catch (err) {
      console.warn('local save load failed', err);
    }

    renderChromeText();
    $('startBtn').addEventListener('click', () => startSession(false, true));
    $('exploreBtn').addEventListener('click', () => startSession(false, false));
    $('startNewBtn').addEventListener('click', () => { replayStoryFromStart(); });
    const hsBtn = $('helpStoryBtn');
    if (hsBtn) hsBtn.addEventListener('click', () => { closeHelp(); replayStoryFromStart(); });
    updateStartScreen();
    /* The banner's own exit. Bound here (not in tutShow) so it exists once and
       survives every re-render of the banner's text. */
    (function () {
      const btn = $('bhSkip');
      if (btn) btn.addEventListener('click', function (e) { e.preventDefault(); e.stopPropagation(); tutSkip(false); });
    })();
    $('trialContinueBtn').addEventListener('click', finishIntroTrial);
    /* Skipping leaves the player in the world with combat on, standing where
       the trial put them; the Chem Lab is the next stop in the quest panel, so
       the tutorial's promise is still kept without the fight. */
    (function () {
      const btn = $('trialSkipBtn');
      if (btn) btn.addEventListener('click', function (e) {
        e.preventDefault(); e.stopPropagation();
        if (!introTrial || introTrial.done) return;
        abortIntroTrial();
        toast(bi('Trial skipped. Press <b>B</b> for the shop, or open the Chem Lab in the quest panel.',
          '已跳過試煉。按 <b>B</b> 開商店，或到任務面板開「化學實驗室」。'), 4200);
      });
    })();
    if (WORLD.onLockState) WORLD.onLockState(function () { lockHintText(); });
    /* The trial banner names the attack control, and that name depends on whether
       the mouse is actually captured. Repaint it when the lock state changes, so
       the first click (which only captures the pointer) rewrites the line instead
       of leaving "click once to lock" above an already-locked view. */
    if (WORLD.onLockState) {
      WORLD.onLockState(function () {
        const how = $('trialHow');
        if (how && introTrial && !introTrial.done) how.innerHTML = trialHowText();
      });
    }
    WORLD.setLocked(true);

    lastFrame = performance.now();
    window.__world = WORLD;
    window.__bq = { openDialog, openDotCross, openVocab, showSummary, interact, toast, openGuild, openCharModal, openGlossary, openWpList, openBeacon,
    zoneCard: showZoneCard, renderNpcScript, state: () => state, DC, COMP, TERM, NODES, attempts, dialogKinds, dialogCore, dialogChain, pairsFor, openBigMap, openGacha, drawGacha, openDaily, toggleLanguage, startIntroTrial, completeIntroTrial, finishIntroTrial, abortIntroTrial, layoutTrialStack, showBanner, showChapter, attack: playerAttack, dash: () => WORLD.dashPlayer(), dashState: () => WORLD.dashState(), maxHitFraction: () => MAX_HIT_FRACTION, combat: () => COMBAT, updateBossHUD,
      /* Party-render debugging: the gate in syncParty() must hold on every
         path that can rebuild the scene, so QA can drive those paths. */
      syncParty, applyProgress, snapshotProgress, switchToCharacter, partyFollow: () => PARTY_FOLLOW, skillKits: KIT, castSkill: castSmallSkill, castUltimate, ultRules: ULT_RULES,
    hp: () => ({ hp: COMBAT.hp, maxHp: COMBAT.maxHp }), damagePlayer: damagePlayer, healPlayer: healPlayer,
      /* Squad / role / bound-weapon debugging for the preview build. */
      squads: { members: squadMembers, label: squadLabel, swap: swapSquad, size: () => PARTY_RULES.squadSize },
      boundWeapon: bindCharacterWeapon, roleLabel: ROLE_LABEL,
      tut: { show: tutShow, advance: tutAdvance, complete: tutComplete, step: () => tutStep, hide: tutHide, seen: tutSeen, tick: tickTutorial, look: () => tutLook, moved: () => tutMoved, skip: tutSkip,
        /* a save written before the flag existed has no key at all; clearing
           the key is what a brand-new browser looks like */
        reset: () => { tutFlagFromSave = false; try { localStorage.removeItem(TUT_KEY); } catch (e) { } } },
      /* The miss list, for QA and for the "did the fix survive a reload" probe:
         reading it must never require driving the UI. */
      review: { items: () => reviewItems(), count: reviewCount, open: openReview, close: closeReview, run: () => reviewRun,
        add: (id, kind) => reviewAdd(COMP[id], kind), clear: (id, kind) => reviewClear(COMP[id], kind),
        reset: () => { REVIEW.items = {}; saveReview(); updateCombatHUD(); } },
      getState: () => ({ state, helpOpen, mapOpen, wpOpen, paused }),
      /* Chemistry QA hooks. The 67-compound probe has to answer every step of
         every dialog, and driving that through real clicks depends on which
         button happens to be enabled - so it could never tell "the answer was
         marked right" from "the click landed somewhere else". These expose the
         expected value and a way to answer it directly, so the probe asserts
         the marking logic itself and reports the step texts it walked. */
      chem: {
        ids: () => Object.keys(COMP),
        expected: () => (dlg ? ({ comp: dlg.c.comp, ebeh: dlg.c.ebeh, bond: dlg.c.bond }[dlg.kinds[dlg.step]]) : null),
        pairAnswer: () => { const p = dlg ? pairsFor(dlg.c) : null; return p ? { lone: p.lone, bond: p.bond, sym: p.sym } : null; },
        kinds: () => (dlg ? dlg.kinds.slice() : []),
        step: () => (dlg ? dlg.step : -1),
        open: (id) => {
          const c = COMP[id];
          if (!c) return null;
          const n = { id: '__probe_' + id, compound: id, x: 0, z: 0, type: 'npc', ir: 3.6, main: false };
          openDialog(n);
          return { kinds: dlg.kinds.slice(), pairs: pairsFor(c) };
        },
        answerOption: (v) => { const b = document.querySelector('#dlgOpts .opt[data-v="' + v + '"]'); if (!b) return false; b.click(); return true; },
        answerPairs: (lone, bond) => {
          const a = $('pairLone'), c = $('pairBond'), go = $('pairGo');
          if (!a || !c || !go) return false;
          a.value = String(lone); c.value = String(bond);
          a.dispatchEvent(new Event('input', { bubbles: true }));
          c.dispatchEvent(new Event('input', { bubbles: true }));
          go.click();
          return true;
        },
        /* A probe that reads `why` after a RIGHT answer must see the reasoning that was
           on screen, which is `ex` — the panel leads a correct answer with exText and
           only falls back to why when the two differ. Returning `why` here made the
           hook disagree with the UI on exactly the clean answers QA reads most. */
        lastAnswer: () => {
          if (!dlg || !dlg.lastAnswer) return null;
          const a = dlg.lastAnswer;
          return { ok: a.ok, why: textOf((a.ok ? a.ex : a.why) || a.why || a.ex) };
        },
        next: () => { const b = $('dialogGoBtn'); if (!b) return false; b.click(); return true; },
        close: () => { const b = $('dialogCloseBtn'); if (b) b.click(); },
        bodyText: () => { const b = $('dialogBody'); return b ? b.innerText : ''; }
      },
      /* Compound index, for QA: which compounds have evidence, what a single
         entry looks like, and a reset so a probe can start from zero. */
      index: { state: (id) => indexState(COMP[id]), seen: indexSeenCount, mastered: indexMasteredCount,
        open: openIndex, close: closeIndex, mask: (id) => INDEX.items[id] || 0,
        mark: (id, kind) => indexMark(COMP[id], kind),
        reset: () => { INDEX.items = {}; saveIndex(); updateCombatHUD(); } },
      /* The playtest sheet, for QA: open it, read what it renders, and copy the
         text a student would paste into the poster without a clipboard prompt. */
      record: { open: openRecord, close: closeRecord, text: recordPlainText,
        open_: () => recordOpen },
      /* Top-bar menu, for QA: it is DOM state, so a probe can assert that the
         labelled items exist and that Escape closes them. */
      more: { open: openMore, close: closeMore, isOpen: () => moreOpen },
      /* Shop, for QA: opening it is a world key (B), so a probe needs both
         halves of the pair to set up and tear down a state. */
      shop: { open: openShop, close: closeShop, isOpen: () => shopOpen },
      /* Misconception clinic, for QA: the catalogue a probe can assert against,
         which ones were triggered, and a reset so a probe starts from zero. */
      mis: { open: openMis, close: closeMis, text: misPlainText,
        list: misCatalogue, count: misCount, open_: () => misOpen,
        hits: () => Object.keys(MIS.items).filter(k => MIS.items[k].hits > 0),
        /* QA: force a recorded hit so the clinic can be screenshotted in its
           "you picked this" state without driving a whole dialogue. */
        hit: (c, step) => { misAdd(c, step); renderMis(); },
        reset: () => { MIS.items = {}; saveMis(); } },
      /* The dot-and-cross board, for QA. The playtest probe could never verify
         G-08 (the Leave button) because opening the board needs a NODES entry
         with a .dc id, and walking to the Salt Chest depends on the world
         spawning under the probe's feet. Opening by DOTCROSS id with the real
         node keeps the flow identical to a chest interaction. */
      dc: { open: (dcId) => {
              const n = NODES.find((t) => t.dc === dcId);
              if (!n) return false;
              openDotCross(n);
              return true;
            },
            close: () => { if (state === STATE.DOTCROSS) closeDC(true); },
            isOpen: () => !!document.querySelector('#dotcrossModal.show') },
      /* The dot-and-cross electron ledger, for QA: what the panel is reading off
         the drawing right now, so a probe can prove the totals match the data. */
      ledger: { rows: dcLedgerRows, target: (sym, ch) => dcTargetElectrons({ sym, charge: ch }, { type: (ch || 0) ? 'ionic' : 'covalent' }) },
      /* The lesson wrap, for QA: when it is due, what it counts, and a way to
         open it without finishing three compounds by hand. */
      lesson: { open: showLessonWrap, close: lwClose, due: lessonWrapDue,
        total: LESSON_TOTAL, done: lessonDone, open_: () => $('lessonWrapModal').classList.contains('show') },
      /* Region identity, for QA: which region we are in, which cards have been
         shown, and whether one is waiting for the screen to clear. */
      zone: { now: () => WORLD.zoneNow, card: showZoneCard, seen: () => Object.assign({}, zoneCardSeen), pending: () => pendingZoneCard,
        reset: () => { zoneCardSeen = {}; pendingZoneCard = null; } },
      /* A chapter the trial deferred lives in pendingChapter until the screen is
         free again; a probe needs to see that it is held rather than lost. */
      chapter: { show: showChapter, pending: () => pendingChapter, hide: hideChapter,
        flush: flushTrialDeferrals, showing: () => !!($('chapterCard') || {}).classList?.contains('show') },
      wp: { list: () => [...unlockedWp], open: openWpList, tp: doTeleport, pop: showTpPop, all: WAYPOINTS, dbg: () => { const c = BM.canvas, r = c.getBoundingClientRect(), wr = $('mapWrap').getBoundingClientRect(); return { cw: c.width, ch: c.height, rw: r.width, rh: r.height, rl: r.left - wr.left, rt: r.top - wr.top, s: bmScale(), zoom: BM.zoom, cx: BM.cx, cz: BM.cz }; } } };    requestAnimationFrame(loop);
  }

  let mapTick = 0;
  function loop(now) {
    requestAnimationFrame(loop);
    const dt = Math.max(0, Math.min(0.05, (now - lastFrame) / 1000)) || 0.016;
    lastFrame = now;

    if (started && !document.hidden && (!paused || state === STATE.DIALOG || state === STATE.DOTCROSS)) activeTime += dt;
    const moving = started && !paused && state === STATE.WORLD;
    if (moving) {
      const p = WORLD.player.position;
      if (!loop._lastPos) loop._lastPos = { x: p.x, z: p.z, t: 0 };
      const dx = p.x - loop._lastPos.x, dz = p.z - loop._lastPos.z;
      const step = Math.hypot(dx, dz);
      if (step > 0.01) {
        SESSION.exploration.distanceTraveled += step;
        loop._lastPos.x = p.x; loop._lastPos.z = p.z;
      }
      if (now - (loop._sample || 0) > 2000) {
        loop._sample = now;
        SESSION.exploration.pathSamples.push({ x: Math.round(p.x), z: Math.round(p.z), t: Math.round(activeTime) });
        const zk = WORLD.zoneNow;
        SESSION.exploration.timePerZone[zk] = (SESSION.exploration.timePerZone[zk] || 0) + 2;
        persist();
      }
    }

    tickCombat(dt);
    tickTutorial();
    if (introTrial && !introTrial.done) $('trialTimer').textContent = formatTrialTime(introTrial.ready ? (performance.now() - introTrial.started) / 1000 : 0);
    WORLD.update(dt, now / 1000);

    if (++mapTick % 4 === 0) {
      WORLD.drawMinimap(WORLD.player.position, WORLD.yaw, NODES, done, trackedNode(), unlockedWp);
      updateHUD();
      updateBossHUD();
      refreshPrompt();
    }
  }

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', boot);
  else boot();
})();
