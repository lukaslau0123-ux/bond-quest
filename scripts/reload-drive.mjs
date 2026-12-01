// 同一個瀏覽器設定檔內做一次真正的重新載入。
//
// 為何需要這支：qa-shot.mjs 每次都開一個全新的 --user-data-dir，所以所有探針
// 都只見過「空白存檔」。玩家真正會做的事是「玩一陣 → F5 → 繼續玩」，而存檔
// 還原路徑（CLOUD.init → hook.apply(applyProgress)）從來冇被任何探針走過。
//
// 用法：
//   node scripts/reload-drive.mjs <url> <out.png> [w] [h] --jsfile=scripts/x.mjs
// jsfile 內的腳本會收到兩個全域鉤子：
//   window.__phase === 'before'  第一次載入（做進度）
//   window.__phase === 'after'   重新載入之後（驗進度仲喺唔喺度）
// 腳本自己按 window.__phase 分支即可。
import { spawn } from 'node:child_process';
import { writeFileSync, readFileSync, mkdtempSync } from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import { ROOT } from './lib.mjs';

const CHROME = 'C:/Program Files/Google/Chrome/Application/chrome.exe';
const args = process.argv.slice(2);
const flags = {};
const pos = [];
for (const a of args) {
  const m = /^--([\w-]+)=(.*)$/.exec(a);
  if (m) flags[m[1]] = m[2]; else pos.push(a);
}
const [url, out = 'reload.png', w = '1440', h = '900'] = pos;
const PROFILE = mkdtempSync(path.join(os.tmpdir(), 'bq-reload-'));
const PORT = 9800 + Math.floor(Math.random() * 200);

const chrome = spawn(CHROME, [
  `--user-data-dir=${PROFILE}`, '--headless=new', '--disable-gpu', '--hide-scrollbars',
  '--no-first-run', '--no-default-browser-check', '--force-device-scale-factor=1',
  '--enable-unsafe-swiftshader',
  `--remote-debugging-port=${PORT}`, `--window-size=${w},${h}`, 'about:blank',
], { stdio: 'ignore' });

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function target() {
  for (let i = 0; i < 60; i++) {
    try {
      const r = await fetch(`http://127.0.0.1:${PORT}/json/list`);
      const page = (await r.json()).find((t) => t.type === 'page');
      if (page) return page;
    } catch { /* not up yet */ }
    await sleep(200);
  }
  throw new Error('Chrome debug port never came up');
}

const page = await target();
const ws = new WebSocket(page.webSocketDebuggerUrl);
await new Promise((res, rej) => { ws.onopen = res; ws.onerror = rej; });
let id = 0;
const pending = new Map();
const errors = [];
ws.onmessage = (ev) => {
  const msg = JSON.parse(ev.data);
  if (msg.id && pending.has(msg.id)) {
    const { res, rej } = pending.get(msg.id);
    pending.delete(msg.id);
    msg.error ? rej(new Error(msg.error.message)) : res(msg.result);
    return;
  }
  if (msg.method === 'Runtime.exceptionThrown') {
    const d = msg.params.exceptionDetails || {};
    errors.push((d.exception && (d.exception.description || d.exception.value)) || d.text || 'exception');
  }
  if (msg.method === 'Runtime.consoleAPICalled' && msg.params.type === 'error') {
    errors.push((msg.params.args || []).map((a) => a.value || a.description || '').join(' '));
  }
};
function send(method, params = {}) {
  const mid = ++id;
  return new Promise((res, rej) => { pending.set(mid, { res, rej }); ws.send(JSON.stringify({ id: mid, method, params })); });
}

// 等頁面 boot 完：標題變 READY，而且 __bq 已經掛上
async function waitReady(label) {
  const t0 = Date.now();
  while (Date.now() - t0 < 40000) {
    await sleep(250);
    const r = await send('Runtime.evaluate', {
      expression: "JSON.stringify({t:document.title,bq:!!(window.__bq&&window.__bq.tut)})",
      returnByValue: true,
    });
    const st = JSON.parse(r.result.value || '{}');
    if (st.bq && (st.t === 'READY' || String(st.t).indexOf('Bond Quest') >= 0)) return true;
  }
  throw new Error(label + ': page never booted');
}

const body = flags.jsfile ? readFileSync(path.join(ROOT, flags.jsfile), 'utf8') : '';

try {
  await send('Page.enable');
  await send('Runtime.enable');
  await send('Emulation.setDeviceMetricsOverride', { width: Number(w), height: Number(h), deviceScaleFactor: 1, mobile: false });

  await send('Page.navigate', { url });
  await waitReady('before');
  await send('Runtime.evaluate', { expression: "window.__phase = 'before';" });
  const before = await send('Runtime.evaluate', { expression: body, returnByValue: true, awaitPromise: true });
  console.log('before:', JSON.stringify(before.result && before.result.value));

  const snap = await send('Runtime.evaluate', {
    expression: "JSON.stringify(window.__bq ? window.__bq.snapshotProgress() : null)",
    returnByValue: true,
  });
  const snapObj = JSON.parse(snap.result.value || 'null');
  console.log('snapshot-keys:', JSON.stringify(snapObj ? Object.keys(snapObj) : null));

  // 真正的重新載入 —— 快取會保留，所以 localStorage 同 sessionStorage 都活著
  await send('Page.reload', { ignoreCache: false });
  await waitReady('after');
  await sleep(1200); // 等 CLOUD.init 還原存檔

  await send('Runtime.evaluate', { expression: "window.__phase = 'after';" });
  const after = await send('Runtime.evaluate', { expression: body, returnByValue: true, awaitPromise: true });
  console.log('after:', JSON.stringify(after.result && after.result.value));

  const { data } = await send('Page.captureScreenshot', { format: 'png', captureBeyondViewport: false });
  writeFileSync(path.join(ROOT, out), Buffer.from(data, 'base64'));
  console.log('shot ' + out);
  console.log('errors:', JSON.stringify(errors));
} finally {
  ws.close();
  chrome.kill();
}
