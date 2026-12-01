/* ============================================================
   Bond Quest — 雲端帳號（WorkBuddy Cloud Service）

   認證方式：Email 一次性驗證碼（OTP）
   - 唔存密碼：冇密碼就冇外洩風險，亦冇重設流程要維護
   - 驗證碼由平台寄出、一次性、有時效
   - 會話由 SDK 管理（access token + refresh handle 都唔會經過我哋嘅程式碼）

   進度：存喺雲端 `progress` 表，一行一個用戶
   - owner_id 由 DB 的 DEFAULT auth.uid() 填入，前端永遠唔會送
   - RLS：SELECT/INSERT/UPDATE/DELETE 全部 owner_id = auth.uid()
   - 未登入（anon）冇 GRANT，所以未登入讀唔到任何人的資料

   注意：雲端認證綁定已發佈網域（Origin 必須完全一致），
   所以 file:// 或 localhost 打不開帳號功能，會顯示明確提示。
   ============================================================ */

const CLOUD = (function () {
  'use strict';

  // publicConfig（由 workbuddy_cloud_service 提供，可安全放在前端）
  const CFG = {
    endpoint: 'https://bond-quest.app.workbuddy.host',
    oauthRelayBaseUrl: 'https://www.workbuddy.cn/v2/as/genie-baas/oauth',
    publishableKey: 'wbpk_TgQ6cTAiyoqwbKTyZMQz4R_kEGINiDWp7HiZFCblz0S4TThhfHg5G3E'
  };

  const GUEST_KEY = 'bq_guest_v1';
  const TABLE = 'progress';

  let sdk = null;
  let hook = null;
  let session = null;
  let pending = null;          // { email, verificationId, isExistingUser }
  let saveTimer = null;
  let countdownTimer = null;
  let busy = false;
  let ready = null;

  const $ = (id) => document.getElementById(id);

  /* ---------------- helpers ---------------- */
  function toast(msg) {
    document.dispatchEvent(new CustomEvent('bq:toast', { detail: { msg: msg } }));
  }
  function onPublishedOrigin() {
    try { return location.origin === new URL(CFG.endpoint).origin; }
    catch (e) { return false; }
  }
  function setErr(id, msg) {
    const el = $(id);
    if (!el) return;
    el.textContent = msg || '';
    el.classList.toggle('show', !!msg);
  }
  function msg(text, kind) {
    const m = $('clMsg');
    if (!m) return;
    m.textContent = text || '';
    m.className = 'authMsg' + (text ? ' show ' + (kind || 'err') : '');
  }
  // 後端訊息可能夾住 gRPC 細節（例如 %!(EXTRA ...)），一律唔直接顯示
  function clean(text) {
    const s = String(text || '');
    const cut = s.split('%!(')[0].split('rpc error')[0].trim();
    return cut;
  }
  function errText(error, fallback) {
    if (!error) return fallback;
    const raw = clean(error.message);
    const kind = error.kind || error.code || '';
    if (/验证码|驗證碼|verification code|code does not match|invalid.*code/i.test(raw)) {
      return 'The code is incorrect or expired. Please request a new one.';
    }
    if (/rate|429|too many|frequent/i.test(raw) || kind === 'rate_limited') {
      return 'Too many requests. Please wait a minute and try again.';
    }
    if (/not enabled|未打开|disabled/i.test(raw)) return 'This sign-in method is temporarily unavailable. Please contact support.';
    if (kind === 'network' || kind === 'backend-unavailable') return 'Network or server temporarily unavailable.';
    if (kind === 'unauthenticated' || kind === 'invalid_grant') return 'Your session expired. Please sign in again.';
    return raw || fallback;
  }

  /* ---------------- session ---------------- */
  function readGuest() {
    try { return JSON.parse(localStorage.getItem(GUEST_KEY) || 'null'); } catch (e) { return null; }
  }
  function userOf(s) {
    const u = (s && s.user) || null;
    if (!u) return null;
    return {
      id: u.id || u.uid || '',
      email: u.email || '',
      name: u.name || u.email || 'Player'
    };
  }
  function render() {
    const guest = !session;
    const g = $('clGuest'), u = $('clUser');
    if (g) g.style.display = guest ? '' : 'none';
    if (u) u.style.display = guest ? 'none' : '';
    const btn = $('authBtn');
    if (btn) {
      const me = userOf(session);
      /* Only the glyph changes: this button is a labelled row in the top-bar
         menu now, and writing textContent would wipe the word "Sign in". */
      const glyph = $('authGlyph') || btn;
      glyph.textContent = me ? (me.name || 'P').slice(0, 1) : '◎';
      btn.title = me ? ('Signed in: ' + me.name) : 'Sign in / Register';
      btn.classList.toggle('signed', !!me);
    }
    if (!guest) {
      const me = userOf(session);
      if ($('clAvatar')) $('clAvatar').textContent = (me.name || '?').slice(0, 1).toUpperCase();
      if ($('clName')) $('clName').textContent = me.name;
      if ($('clEmailView')) $('clEmailView').textContent = me.email || '(no email provided by this sign-in method)';
      updateStats();
    }
  }
  function setSession(s) {
    session = s || null;
    render();
  }

  /* ---------------- progress ---------------- */
  async function loadProgress() {
    if (!session) {
      try { return JSON.parse(localStorage.getItem(GUEST_KEY) || 'null'); } catch (e) { return null; }
    }
    const { data, error } = await sdk.database.from(TABLE).select('data').maybeSingle();
    if (error) return { __error: errText(error, 'Failed to load progress') };
    return data ? data.data : null;
  }
  async function saveNow() {
    if (!hook) return;
    let payload;
    try { payload = hook.snapshot(); } catch (e) { return; }
    if (!payload) return;
    payload.savedAt = Date.now();

    if (!session) {
      try { localStorage.setItem(GUEST_KEY, JSON.stringify(payload)); } catch (e) { }
      return;
    }
    const me = userOf(session);
    const { error } = await sdk.database
      .from(TABLE)
      .upsert({ data: payload, owner_name: me && me.name, updated_at: new Date().toISOString() }, { onConflict: 'owner_id' });
    if (error) {
      // 靜默失敗會令玩家以為進度已存 —— 至少留在 log 並在下次開窗提示
      console.warn('[cloud] progress save failed:', error.code || error.kind || 'unknown');
      lastSaveError = errText(error, 'Could not sync progress to cloud');
    } else {
      lastSaveError = '';
      lastSavedAt = Date.now();
    }
  }
  let lastSaveError = '';
  let lastSavedAt = 0;
  function save() {
    if (!hook) return;
    clearTimeout(saveTimer);
    saveTimer = setTimeout(function () { saveTimer = null; saveNow(); }, 900);
  }
  function flush() {
    if (saveTimer) { clearTimeout(saveTimer); saveTimer = null; }
    return saveNow();
  }

  /* ---------------- UI: form ---------------- */
  function resetForm() {
    ['clErrEmail', 'clErrCode'].forEach(function (id) { setErr(id, ''); });
    msg('');
    const code = $('clCodeRow');
    if (code) code.style.display = 'none';
    const sub = $('clVerify');
    if (sub) sub.style.display = 'none';
    const send = $('clSend');
    if (send) { send.textContent = 'Send code'; send.disabled = false; }
    stopCountdown();
  }
  function stopCountdown() {
    if (countdownTimer) { clearInterval(countdownTimer); countdownTimer = null; }
    const r = $('clResend');
    if (r) r.textContent = '';
  }
  function startCountdown(sec) {
    stopCountdown();
    let left = sec;
    const r = $('clResend');
    const tick = function () {
      if (!r) return;
      r.textContent = left > 0 ? ('Resend in ' + left + ' s') : 'Resend code';
      if (left <= 0) { clearInterval(countdownTimer); countdownTimer = null; }
      left--;
    };
    tick();
    countdownTimer = setInterval(tick, 1000);
  }
  function checkEmail(v) {
    if (!v) return 'Enter your email';
    if (v.length > 120) return 'Email is too long';
    if (!/^[^\s@]+@[^\s@]+\.[A-Za-z]{2,}$/.test(v)) return 'Invalid email format (e.g. you@example.com)';
    return '';
  }

  async function sendCode() {
    if (busy) return;
    const email = ($('clEmail').value || '').trim();
    const bad = checkEmail(email);
    setErr('clErrEmail', bad);
    if (bad) { $('clEmail').focus(); return; }
    if (!sdk) { msg('Cloud service failed to load. Check your connection and refresh.', 'err'); return; }

    busy = true;
    const btn = $('clSend');
    if (btn) { btn.disabled = true; btn.textContent = 'Sending…'; }
    msg('');
    try {
      const { data, error } = await sdk.auth.sendOtp({ email: email });
      if (error) {
        msg(errText(error, 'Failed to send code'), 'err');
        if (btn) { btn.disabled = false; btn.textContent = 'Send code'; }
        return;
      }
      pending = {
        email: email,
        verificationId: data.verificationId,
        isExistingUser: !!data.isExistingUser
      };
      $('clCodeRow').style.display = '';
      $('clVerify').style.display = '';
      // 唔揭露該電郵是否已註冊（避免帳號探測）
      msg('Code sent to ' + email + ' — check your inbox (including spam).', 'ok');
      $('clCode').value = '';
      $('clCode').focus();
      startCountdown(60);
      if (btn) { btn.disabled = false; btn.textContent = 'Resend'; }
    } catch (e) {
      msg('Failed to send code. Please try again later.', 'err');
      if (btn) { btn.disabled = false; btn.textContent = 'Send code'; }
    } finally {
      busy = false;
    }
  }

  async function submitCode() {
    if (busy) return;
    const email = ($('clEmail').value || '').trim();
    const token = ($('clCode').value || '').trim();
    setErr('clErrCode', '');

    if (!pending || pending.email !== email) {
      setErr('clErrCode', 'Request a code for this email first');
      return;
    }
    if (!/^\d{6}$/.test(token)) {
      setErr('clErrCode', 'Enter the 6-digit code');
      return;
    }
    if (!sdk) { msg('Cloud service failed to load.', 'err'); return; }

    busy = true;
    const btn = $('clVerify');
    if (btn) { btn.disabled = true; btn.textContent = 'Verifying…'; }
    try {
      const { data, error } = await sdk.auth.verifyOtp({
        email: pending.email,
        verificationId: pending.verificationId,
        isExistingUser: pending.isExistingUser,
        token: token
      });
      if (error) {
        setErr('clErrCode', errText(error, 'The code is incorrect or expired'));
        return;
      }
      setSession(data && data.session ? data.session : data);
      pending = null;
      resetForm();
      await afterSignIn();
    } catch (e) {
      setErr('clErrCode', 'Verification failed. Please try again.');
    } finally {
      busy = false;
      if (btn) { btn.disabled = false; btn.textContent = 'Sign in / Register'; }
    }
  }

  /* Google sign-in goes through the WorkBuddy OAuth relay: the SDK hands back a
     URL, we navigate to it, Google returns to this same page with ?code&state,
     and init() exchanges it. Nothing about the user's Google password ever
     touches this page. */
  async function startGoogle() {
    if (!onPublishedOrigin()) {
      msg('Google sign-in only works on the published site (' + CFG.endpoint + '). Open the live link to use it.', 'err');
      return;
    }
    if (!sdk) { msg('Cloud service failed to load. Check your connection and refresh.', 'err'); return; }
    if (busy) return;
    busy = true;
    const btn = $('clGoogle');
    if (btn) btn.disabled = true;
    msg('Opening Google\u2026', 'ok');
    try {
      const { data, error } = await sdk.auth.signInWithOAuth({
        provider: 'google',
        redirectTo: location.origin + location.pathname
      });
      if (error || !data || !data.url) {
        msg(errText(error, 'Google sign-in is unavailable right now. Use the email code instead.'), 'err');
        return;
      }
      location.href = data.url;
    } catch (e) {
      msg('Google sign-in failed. Use the email code instead.', 'err');
    } finally {
      busy = false;
      if (btn) btn.disabled = false;
    }
  }

  /* Is this page load the return leg of an OAuth round trip? */
  function oauthReturn() {
    try {
      const q = new URLSearchParams(location.search);
      return q.has('code') && q.has('state');
    } catch (e) { return false; }
  }
  function clearOauthQuery() {
    try {
      const url = location.origin + location.pathname;
      history.replaceState(null, '', url);
    } catch (e) { }
  }

  async function afterSignIn() {
    const guest = (function () {
      try { return JSON.parse(localStorage.getItem(GUEST_KEY) || 'null'); } catch (e) { return null; }
    })();
    let payload = await loadProgress();
    if (payload && payload.__error) payload = null;

    if (!payload && guest && (guest.done || []).length) {
      const yes = await importPrompt(guest);
      if (yes && hook) { hook.apply(guest); await flush(); payload = guest; }
    }
    if (payload && hook) hook.apply(payload);

    close();
    render();
    const me = userOf(session);
    toast('Signed in as ' + (me ? me.name : 'Player') + ' — your progress will sync to the cloud.');
    document.dispatchEvent(new CustomEvent('bq:auth', { detail: { user: me } }));
  }

  function importPrompt(guest) {
    return new Promise(function (resolve) {
      const alt = $('clAlt');
      if (!alt) return resolve(false);
      const n = (guest.done || []).length;
      alt.innerHTML =
        '<div class="authImport"><b>This device has guest progress (' + n + ' quests completed)</b>' +
        '<span>Upload it to your account? Uploading will overwrite your existing cloud progress.</span>' +
        '<div class="authImportBtns">' +
        '<button type="button" class="primary" id="clImportYes">Upload</button>' +
        '<button type="button" class="ghost" id="clImportNo">No thanks</button></div></div>';
      $('clImportYes').onclick = function () { alt.innerHTML = ''; resolve(true); };
      $('clImportNo').onclick = function () { alt.innerHTML = ''; resolve(false); };
    });
  }

  async function updateStats() {
    const box = $('clStats');
    if (!box || !session) return;
    const p = await loadProgress();
    if (p && p.__error) {
      box.innerHTML = '<div class="clStatNote">' + p.__error + '</div>';
      return;
    }
    const done = (p && p.done) ? p.done.length : 0;
    const correct = (p && p.correct) ? p.correct : 0;
    const wp = (p && p.wp) ? p.wp.length : 0;
    const when = lastSavedAt || (p && p.savedAt) || 0;
    const saved = when ? new Date(when).toLocaleString() : 'No saved progress';
    box.innerHTML =
      '<div class="authStat"><b>' + done + '</b><span>Quests done</span></div>' +
      '<div class="authStat"><b>' + correct + '</b><span>Correct answers</span></div>' +
      '<div class="authStat"><b>' + wp + '</b><span>Waypoints</span></div>' +
      '<div class="authStat wide"><b>' + saved + '</b><span>Last sync</span></div>' +
      (lastSaveError ? '<div class="clStatNote">⚠ ' + lastSaveError + '</div>' : '');
  }

  /* ---------------- open / close ---------------- */
  function open() {
    const m = $('clModal');
    if (!m) return;
    resetForm();
    render();
    m.classList.add('show');
    document.dispatchEvent(new CustomEvent('bq:auth-open'));

    if (!onPublishedOrigin()) {
      msg('Cloud sign-in only works on the published site (' + CFG.endpoint + ') because the account server only accepts requests from that address. You are playing as a guest: progress stays in this browser.', 'err');
    } else if (sdk && !session && pending) {
      // 已經寄出驗證碼：回復輸入框，唔需要玩家重新發送
      if ($('clEmail')) $('clEmail').value = pending.email;
      $('clCodeRow').style.display = '';
      $('clVerify').style.display = '';
      if ($('clSend')) $('clSend').textContent = 'Resend';
      msg('Code sent to ' + pending.email + ' — enter the 6-digit code.', 'ok');
      setTimeout(function () { const c = $('clCode'); if (c) c.focus(); }, 60);
    } else if (!sdk) {
      msg('Cloud SDK not loaded. Check your connection and refresh.', 'err');
    } else if (!session) {
      setTimeout(function () { const e = $('clEmail'); if (e) e.focus(); }, 60);
    }
  }
  function close() {
    const m = $('clModal');
    if (!m || !m.classList.contains('show')) return;
    m.classList.remove('show');
    stopCountdown();
    document.dispatchEvent(new CustomEvent('bq:auth-close'));
  }
  function isOpen() {
    const m = $('clModal');
    return !!(m && m.classList.contains('show'));
  }

  /* ---------------- sign out ---------------- */
  async function signOut() {
    if (!session) return;
    await flush();                       // 先將最後進度寫上雲端
    try { await sdk.auth.signOut(); } catch (e) { }
    setSession(null);
    pending = null;
    close();
    toast('Signed out');
    document.dispatchEvent(new CustomEvent('bq:auth', { detail: { user: null } }));
    setTimeout(function () { location.reload(); }, 350);
  }

  /* ---------------- wire ---------------- */
  function wire() {
    const form = $('clForm');
    if (!form || form.dataset.wired) return;
    form.dataset.wired = '1';
    form.addEventListener('submit', function (e) { e.preventDefault(); });

    const bind = function (id, fn) { const el = $(id); if (el) el.addEventListener('click', fn); };
    bind('clGoogle', startGoogle);
    bind('clSend', sendCode);
    bind('clVerify', submitCode);
    bind('clClose', close);
    bind('clSignOut', function () {
      if (!confirm("You'll return to guest progress (cloud progress is saved). Sign out?")) return;
      signOut();
    });
    bind('clExport', async function () {
      const p = await loadProgress();
      const blob = new Blob([JSON.stringify({ progress: p }, null, 2)], { type: 'application/json' });
      const a = document.createElement('a');
      a.href = URL.createObjectURL(blob);
      a.download = 'bond-quest-progress.json';
      a.click();
      setTimeout(function () { URL.revokeObjectURL(a.href); }, 2000);
    });

    // 輸入時即時清除該欄錯誤
    const email = $('clEmail');
    if (email) email.addEventListener('input', function () { setErr('clErrEmail', ''); });
    const code = $('clCode');
    if (code) {
      code.addEventListener('input', function () {
        code.value = code.value.replace(/\D/g, '').slice(0, 6);
        setErr('clErrCode', '');
      });
      code.addEventListener('keydown', function (e) { if (e.key === 'Enter') submitCode(); });
    }
  }

  /* ---------------- init ---------------- */
  async function init(gameHook) {
    hook = gameHook || hook;
    wire();
    if (ready) return ready;

    ready = (async function () {
      // 非雲端網域／SDK 未載入：帳號停用，但訪客進度仍然要還原
      if (!onPublishedOrigin()) {
        return { user: null, payload: readGuest(), blocked: 'origin' };
      }
      const lib = (typeof WorkBuddyCloud !== 'undefined') ? WorkBuddyCloud : null;
      if (!lib || typeof lib.createWorkBuddyCloud !== 'function') {
        return { user: null, payload: readGuest(), blocked: 'sdk' };
      }
      try {
        sdk = lib.createWorkBuddyCloud({
          endpoint: CFG.endpoint,
          oauthRelayBaseUrl: CFG.oauthRelayBaseUrl,
          publishableKey: CFG.publishableKey
        });
      } catch (e) {
        return { user: null, payload: readGuest(), blocked: 'init' };
      }

      /* Returning from Google: swap the one-time code for a session before we
         ask the SDK who we are, otherwise we would land as a guest again. */
      if (oauthReturn()) {
        try {
          const back = await sdk.auth.handleOAuthCallback();
          if (back && back.error) {
            clearOauthQuery();
            return { user: null, payload: readGuest(), blocked: 'oauth' };
          }
          clearOauthQuery();
          if (back && back.data) {
            setSession(back.data.session || back.data);
            sdk.auth.onAuthStateChange(function (event, sess) {
              if (event === 'SIGNED_OUT') setSession(null);
              else if (sess) setSession(sess);
            });
            let p2 = await loadProgress();
            if (p2 && p2.__error) p2 = null;
            render();
            toast('Signed in with Google \u2014 your progress will sync to the cloud.');
            document.dispatchEvent(new CustomEvent('bq:auth', { detail: { user: userOf(session) } }));
            return { user: userOf(session), payload: p2 };
          }
        } catch (e) {
          clearOauthQuery();
          return { user: null, payload: readGuest(), blocked: 'oauth' };
        }
        clearOauthQuery();
      }

      const { data, error } = await sdk.auth.getSession();
      if (error) return { user: null, payload: readGuest(), blocked: 'session' };

      if (data) {
        setSession(data);
        sdk.auth.onAuthStateChange(function (event, s) {
          if (event === 'SIGNED_OUT') setSession(null);
          else if (s) setSession(s);
        });
        let payload = await loadProgress();
        if (payload && payload.__error) payload = null;
        return { user: userOf(data), payload: payload };
      }

      // 訪客：載入本機進度
      return { user: null, payload: readGuest() };
    })();

    const r = await ready;
    if (hook && r && r.payload) hook.apply(r.payload);
    render();
    return r;
  }

  return {
    init: init,
    google: startGoogle,
    bind: function (h) { hook = h; },
    open: open,
    close: close,
    isOpen: isOpen,
    user: function () { return userOf(session); },
    save: save,
    saveNow: flush,
    load: loadProgress,
    toast: toast,
    status: function () {
      return { onPublishedOrigin: onPublishedOrigin(), hasSdk: !!sdk, signedIn: !!session };
    },
    // 診斷用：確認未登入時資料庫是否真的攔截（應為 permission denied）
    probe: async function () {
      if (!sdk) return { ok: false, reason: 'no-sdk' };
      const { data, error } = await sdk.database.from(TABLE).select('id').limit(1);
      return {
        ok: !error,
        rows: Array.isArray(data) ? data.length : 0,
        code: error ? (error.code || error.kind || null) : null
      };
    }
  };
})();
