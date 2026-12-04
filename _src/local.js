/* ---------------- local save ----------------
   Progress lives in this browser and nowhere else. There is no account, no
   sign-in and no network call in this file: the whole module is a debounced
   write of snapshotProgress() into localStorage and a read of it at boot.

   The save key is deliberately the one the old guest mode used. Any progress
   a player already has on this device is sitting under that key, so reading it
   first means the switch to local-only storage costs nobody their progress.
   The old key is never deleted - a player who goes back to an older build
   still finds their save exactly where they left it.

   Failure is not fatal. Private windows, a full disk and blocked site data all
   make setItem throw; the game keeps running and says so once, rather than
   dying at the first quest. */

const LOCAL_SAVE = (function () {
  'use strict';

  const SAVE_KEY = 'bq_guest_v1';   // the key the old guest mode wrote to
  const LEGACY_KEY = 'bq_local_save_v1';
  const SAVE_VERSION = 1;

  let hook = null;
  let timer = null;
  let lastError = '';
  let lastSavedAt = 0;
  let blocked = false;

  function readRaw() {
    const keys = [SAVE_KEY, LEGACY_KEY];
    for (let i = 0; i < keys.length; i++) {
      try {
        const raw = localStorage.getItem(keys[i]);
        if (!raw) continue;
        const parsed = JSON.parse(raw);
        if (parsed && typeof parsed === 'object') return parsed;
      } catch (e) {
        /* A corrupt or unreadable entry must not stop the game from starting.
           Try the next key, and if that fails too the player begins fresh. */
      }
    }
    return null;
  }

  function writeNow() {
    if (!hook) return null;
    let payload;
    try { payload = hook.snapshot(); } catch (e) { return null; }
    if (!payload) return null;
    payload.v = SAVE_VERSION;
    payload.savedAt = Date.now();
    try {
      localStorage.setItem(SAVE_KEY, JSON.stringify(payload));
      lastError = '';
      lastSavedAt = payload.savedAt;
      blocked = false;
    } catch (e) {
      blocked = true;
      lastError = 'This browser would not store the save (storage may be full or blocked)';
    }
    return payload;
  }

  /* Writing on every keystroke of a quest would be a localStorage write per
     event. 900 ms is the same debounce the old cloud layer used, so the
     existing probes that wait for a save still see one land. */
  function save() {
    if (!hook) return;
    clearTimeout(timer);
    timer = setTimeout(function () { timer = null; writeNow(); }, 900);
  }

  function flush() {
    if (timer) { clearTimeout(timer); timer = null; }
    return writeNow();
  }

  function load() {
    return readRaw();
  }

  function init(h) {
    hook = h;
    const payload = readRaw();
    if (hook && payload) {
      try { hook.apply(payload); } catch (e) { /* a bad save must not block boot */ }
    }
    return { payload: payload, blocked: blocked };
  }

  function status() {
    return {
      key: SAVE_KEY,
      savedAt: lastSavedAt,
      blocked: blocked,
      error: lastError,
      hasSave: !!readRaw(),
    };
  }

  /* Clearing is an explicit player action from the help panel, never something
     the game does on its own. */
  function clear() {
    try { localStorage.removeItem(SAVE_KEY); } catch (e) { }
    try { localStorage.removeItem(LEGACY_KEY); } catch (e) { }
    lastSavedAt = 0;
    return true;
  }

  return {
    init: init,
    save: save,
    saveNow: flush,
    load: load,
    status: status,
    clear: clear,
    KEY: SAVE_KEY,
  };
})();
