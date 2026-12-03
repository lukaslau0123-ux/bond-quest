// Driven Chinese-language parity probe.  Unlike the old version this file is a
// real Node program: it starts headless Chrome, switches the game into Chinese,
// opens EVERY panel named in the brief, reads the rendered text of each and
// fails if untranslated English survives.  Usage:
//   node scripts/probe-zh-parity.mjs [width] [height]
import { spawn } from 'node:child_process';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import { ROOT } from './lib.mjs';

const CHROME = 'C:/Program Files/Google/Chrome/Application/chrome.exe';
const W = Number(process.argv[2] || 1440);
const H = Number(process.argv[3] || 900);
const URL = 'file:///' + path.join(ROOT, 'index.html').replace(/\\/g, '/');
const PORT = 9600 + Math.floor(Math.random() * 300);
const PROFILE = path.join(os.tmpdir(), 'bq-zh-' + Date.now());
const chrome = spawn(CHROME, [
  `--user-data-dir=${PROFILE}`, '--headless=new', '--disable-gpu', '--hide-scrollbars',
  '--no-first-run', '--no-default-browser-check', '--force-device-scale-factor=1',
  '--enable-unsafe-swiftshader',
  `--remote-debugging-port=${PORT}`, `--window-size=${W},${H}`, 'about:blank',
], { stdio: 'ignore' });

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
async function target() {
  for (let i = 0; i < 80; i++) {
    try {
      const r = await fetch(`http://127.0.0.1:${PORT}/json/list`);
      const page = (await r.json()).find((t) => t.type === 'page');
      if (page) return page;
    } catch { /* still starting */ }
    await sleep(200);
  }
  throw new Error('Chrome debug port never came up');
}

let exitCode = 0;
try {
  const page = await target();
  const ws = new WebSocket(page.webSocketDebuggerUrl);
  await new Promise((res, rej) => { ws.onopen = res; ws.onerror = rej; });
  let id = 0;
  const pending = new Map();
  ws.onmessage = (ev) => {
    const msg = JSON.parse(ev.data);
    if (msg.id && pending.has(msg.id)) {
      const { res, rej } = pending.get(msg.id);
      pending.delete(msg.id);
      msg.error ? rej(new Error(msg.error.message)) : res(msg.result);
    }
  };
  function send(method, params = {}) {
    const mid = ++id;
    return new Promise((res, rej) => { pending.set(mid, { res, rej }); ws.send(JSON.stringify({ id: mid, method, params })); });
  }
  await send('Page.enable');
  await send('Runtime.enable');
  await send('Emulation.setDeviceMetricsOverride', { width: W, height: H, deviceScaleFactor: 1, mobile: false });
  await send('Page.navigate', { url: URL });
  const t0 = Date.now();
  let ready = false;
  while (Date.now() - t0 < 40000) {
    await sleep(250);
    const r = await send('Runtime.evaluate', { expression: 'document.title', returnByValue: true });
    if (/READY|Bond Quest/.test(r.result.value || '')) { ready = true; break; }
  }
  if (!ready) throw new Error('game never became READY');

  // The page-side audit is a plain IIFE; the driver supplies the panel list.
  const expr = readFileSync(path.join(ROOT, 'scripts', 'zh-audit.js'), 'utf8');
  const r = await send('Runtime.evaluate', { expression: expr, returnByValue: true, awaitPromise: true });
  if (r.exceptionDetails) throw new Error((r.exceptionDetails.exception || {}).description || r.exceptionDetails.text);
  const out = r.result.value || {};
  console.log(JSON.stringify({ viewport: W + 'x' + H, ...out }, null, 2));
  if (!out.ok) exitCode = 1;
  ws.close();
} catch (e) {
  console.error('probe error:', e.message);
  exitCode = 1;
} finally {
  chrome.kill();
}
process.exit(exitCode);
