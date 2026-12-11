// Drive the built game in headless Chrome with an arbitrary probe file, and
// optionally save a screenshot of one element.
//
// Several QA probes in scripts/ are written as browser-side IIFEs (they read
// `window`, so running them with plain node throws "window is not defined").
// This runner is the missing half: it opens index.html, waits for the game to
// report READY, evaluates the probe inside the page, prints whatever the probe
// returns, and exits non-zero when the probe reports a failure.
//
// usage:
//   node scripts/qa-drive.mjs <probe.js> [width] [height]
//   node scripts/qa-drive.mjs <probe.js> --hash=nacl --shot=qa/dc.png --clip=#dcStage
//
// A probe "fails" when it returns { ok:false }, or { problems:[...] } with a
// non-empty list, or { err: ... }. Probes that return none of those keys are
// treated as informational and exit 0, so a probe must say what it means.
import { spawn, spawnSync } from 'node:child_process';
import { readFileSync, writeFileSync, mkdirSync, rmSync, readdirSync, statSync } from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import { ROOT } from './lib.mjs';

const CHROME = 'C:/Program Files/Google/Chrome/Application/chrome.exe';

const argv = process.argv.slice(2);
const flags = {};
const positional = [];
for (const a of argv) {
  const m = a.match(/^--([^=]+)=(.*)$/s);
  if (m) flags[m[1]] = m[2];
  else positional.push(a);
}

const probeFile = positional[0];
if (!probeFile) {
  console.error('usage: node scripts/qa-drive.mjs <probe.js> [width] [height] [--hash=id] [--shot=out.png] [--clip=selector]');
  process.exit(2);
}

const W = Number(positional[1] || 1440);
const H = Number(positional[2] || 900);
const hash = flags.hash ? '#' + flags.hash : '';
/* --page lets a run target a different build, e.g. the untouched pre-change
   snapshot in QA/backup/index.html.orig, so before/after crops come from the
   same driver, viewport and probe instead of two different harnesses. */
const PAGE = flags.page ? path.resolve(ROOT, flags.page) : path.join(ROOT, 'index.html');
/* --query lets a run reach the game's own feature overrides, and the one that
   matters for layout QA is ?touch=1. Without it every "phone" measurement was
   taken with body.is-touch ABSENT, so #touchUI stayed display:none and the
   probes reported a clean phone HUD that no phone ever sees. */
const query = flags.query ? '?' + flags.query : '';
const URL = 'file:///' + PAGE.replace(/\\/g, '/') + query + hash;
const PORT = 9700 + Math.floor(Math.random() * 280);
const PROFILE = path.join(os.tmpdir(), 'bq-drive-' + Date.now() + '-' + PORT);

/* Sweep profiles left behind by EARLIER runs. The cleanup below only removes
   this run's own directory, and it can still lose the race with Windows file
   handles - 102 directories (1.9 GB) had accumulated before this sweep existed,
   and the extra disk churn is what made the heavier probes time out
   intermittently (a failing test varied from run to run). Only touch
   directories older than an hour, so a concurrently running probe is never
   robbed of its profile. */
try {
  const cutoff = Date.now() - 3600 * 1000;
  for (const name of readdirSync(os.tmpdir())) {
    if (!name.startsWith('bq-drive-')) continue;
    const full = path.join(os.tmpdir(), name);
    try {
      if (statSync(full).mtimeMs < cutoff) rmSync(full, { recursive: true, force: true });
    } catch { /* in use or already gone */ }
  }
} catch { /* temp dir unreadable; not fatal */ }

const chrome = spawn(CHROME, [
  `--user-data-dir=${PROFILE}`, '--headless=new', '--hide-scrollbars',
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
  /* The page reports (pointer:coarse) from the emulated metrics, so touch mode
     has to be emulated too - otherwise a 390x844 run is a 390x844 DESKTOP and
     the probe measures a HUD the phone build never draws. */
  const touchRun = String(flags.touch || '').trim() === '1' || /(^|&)touch=1(&|$)/.test(query.slice(1));
  if (touchRun) await send('Emulation.setTouchEmulationEnabled', { enabled: true, maxTouchPoints: 5 });
  await send('Page.navigate', { url: URL });

  const t0 = Date.now();
  let ready = false;
  while (Date.now() - t0 < 40000) {
    await sleep(250);
    const r = await send('Runtime.evaluate', { expression: 'document.title', returnByValue: true });
    if (/READY|Bond Quest/.test(r.result.value || '')) { ready = true; break; }
  }
  if (!ready) throw new Error('game never became READY');

  /* The <title> is static markup, so matching it only proves the HTML parsed -
     not that game.js has run. A probe that reads window.__bq on its first line
     (B.tut.skip, B.openDialog, ...) then raced the script and died with
     "Cannot read properties of undefined". Wait for the hook itself. */
  while (Date.now() - t0 < 40000) {
    const r = await send('Runtime.evaluate', { expression: '!!window.__bq', returnByValue: true });
    if (r.result.value === true) break;
    await sleep(150);
  }

  const expr = readFileSync(path.resolve(ROOT, probeFile), 'utf8');
  const r = await send('Runtime.evaluate', { expression: expr, returnByValue: true, awaitPromise: true });
  if (r.exceptionDetails) {
    throw new Error((r.exceptionDetails.exception || {}).description || r.exceptionDetails.text);
  }
  const out = r.result.value;
  console.log(JSON.stringify({ viewport: W + 'x' + H, probe: probeFile, result: out }, null, 2));

  if (out && typeof out === 'object') {
    if (out.err) exitCode = 1;
    else if (out.ok === false) exitCode = 1;
    else if (Array.isArray(out.problems) && out.problems.length) exitCode = 1;
  }

  if (flags.shot) {
    let clip;
    if (flags.clip) {
      const box = await send('Runtime.evaluate', {
        expression: `(() => { const el = document.querySelector(${JSON.stringify(flags.clip)}); if (!el) return null; const r = el.getBoundingClientRect(); return { x: r.left, y: r.top, width: r.width, height: r.height }; })()`,
        returnByValue: true,
      });
      const b = box.result.value;
      if (!b || b.width < 2 || b.height < 2) throw new Error('clip selector matched nothing measurable: ' + flags.clip);
      clip = { x: Math.max(0, b.x), y: Math.max(0, b.y), width: b.width, height: b.height, scale: 2 };
    }
    const shot = await send('Page.captureScreenshot', { format: 'png', ...(clip ? { clip } : {}) });
    const outPath = path.join(ROOT, flags.shot);
    mkdirSync(path.dirname(outPath), { recursive: true });
    writeFileSync(outPath, Buffer.from(shot.data, 'base64'));
    console.log('shot -> ' + flags.shot);
  }

  ws.close();
} catch (e) {
  console.error('qa-drive error:', e.message);
  exitCode = 1;
} finally {
  /* `chrome.kill()` only signals the launcher. On Windows the headless browser
     is a tree of processes and the profile directory is left behind, so a
     verify run that drives several probes used to leave dozens of orphaned
     browsers and temp profiles behind - and the next probe then competed with
     them for CPU until the 300 s compound probe timed out. Kill the tree, then
     remove the profile this run created. */
  try {
    if (process.platform === 'win32') {
      spawnSync('taskkill', ['/pid', String(chrome.pid), '/T', '/F'], { stdio: 'ignore' });
    } else {
      chrome.kill('SIGKILL');
    }
  } catch (e) { try { chrome.kill(); } catch (e2) { } }
  /* The profile is not removable the instant the browser dies: Windows keeps the
     file handles for a moment after taskkill returns, and rmSync then throws
     EBUSY/EPERM. Retry briefly rather than leaving the directory behind - 278
     files per run adds up to gigabytes over a session. */
  for (let i = 0; i < 12; i++) {
    try { rmSync(PROFILE, { recursive: true, force: true }); break; } catch (e) { Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 250); }
  }
}
process.exit(exitCode);