#!/usr/bin/env node
// Headless Chrome screenshot helper driven over the DevTools protocol.
// Waits for window.__renderDone, checks the canvas is not blank, and captures PNGs.
// Usage: node scripts/cdp_shot.mjs <out-dir> <name> <url> [<name> <url> ...]
import { spawn } from 'node:child_process';
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const [outDir, ...rest] = process.argv.slice(2);
if (!outDir || rest.length === 0 || rest.length % 2 !== 0) {
  console.error('usage: cdp_shot.mjs <out-dir> <name> <url> [<name> <url> ...]');
  process.exit(2);
}
const shots = [];
for (let i = 0; i < rest.length; i += 2) shots.push({ name: rest[i], url: rest[i + 1] });

const CHROME_CANDIDATES = [
  process.env.CHROME_PATH,
  '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
  '/usr/bin/google-chrome',
  '/usr/bin/chromium',
  '/usr/bin/chromium-browser',
].filter(Boolean);
const chrome = CHROME_CANDIDATES.find((p) => existsSync(p));
if (!chrome) {
  console.error('cdp_shot: no Chrome/Chromium found; set CHROME_PATH');
  process.exit(2);
}

const profile = mkdtempSync(join(tmpdir(), 'nc-cdp-'));
const child = spawn(chrome, [
  '--headless=new', '--remote-debugging-port=0', `--user-data-dir=${profile}`,
  '--no-first-run', '--no-default-browser-check',
  '--disable-gpu-sandbox', '--enable-gpu', '--use-angle=metal',
  '--ignore-gpu-blocklist', '--enable-unsafe-swiftshader', '--hide-scrollbars',
  '--window-size=1280,800', 'about:blank',
], { stdio: 'ignore' });

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
async function waitForPort() {
  const file = join(profile, 'DevToolsActivePort');
  for (let i = 0; i < 150; i++) {
    if (existsSync(file)) {
      const lines = readFileSync(file, 'utf8').trim().split('\n');
      if (lines[0]) return lines[0];
    }
    await sleep(100);
  }
  throw new Error('Chrome DevTools port did not appear');
}

class CDP {
  constructor(url) {
    this.ws = new WebSocket(url);
    this.id = 0;
    this.pending = new Map();
    this.ready = new Promise((resolve, reject) => {
      this.ws.onopen = resolve;
      this.ws.onerror = (e) => reject(new Error('CDP websocket error ' + (e?.message || '')));
    });
    this.ws.onmessage = (ev) => {
      const msg = JSON.parse(ev.data);
      if (msg.id && this.pending.has(msg.id)) {
        const { resolve, reject } = this.pending.get(msg.id);
        this.pending.delete(msg.id);
        if (msg.error) reject(new Error(msg.error.message));
        else resolve(msg.result);
      }
    };
  }
  async send(method, params = {}) {
    await this.ready;
    const id = ++this.id;
    return new Promise((resolve, reject) => {
      this.pending.set(id, { resolve, reject });
      this.ws.send(JSON.stringify({ id, method, params }));
    });
  }
  close() { try { this.ws.close(); } catch {} }
}

const PROBE = `JSON.stringify((() => {
  const c = document.getElementById('c');
  let blank = true, spread = 0;
  if (c && c.width > 0 && c.height > 0) {
    try {
      const s = document.createElement('canvas'); s.width = 64; s.height = 40;
      const x = s.getContext('2d'); x.drawImage(c, 0, 0, 64, 40);
      const d = x.getImageData(0, 0, 64, 40).data;
      let min = 1e9, max = -1e9;
      for (let i = 0; i < d.length; i += 4) {
        const v = d[i] + d[i + 1] * 3 + d[i + 2] * 7 + d[i + 3] * 11;
        if (v < min) min = v; if (v > max) max = v;
      }
      spread = max - min;
      blank = spread < 24;
    } catch (e) { blank = true; }
  }
  return { done: window.__renderDone === true, err: window.__renderError || '', stats: window.__stats || null, blank, spread };
})())`;

let failed = 0;
let client = null;
try {
  const port = await waitForPort();
  let targets = [];
  for (let i = 0; i < 50; i++) {
    targets = await (await fetch(`http://127.0.0.1:${port}/json/list`)).json();
    if (targets.some((t) => t.type === 'page' && t.webSocketDebuggerUrl)) break;
    await sleep(100);
  }
  const page = targets.find((t) => t.type === 'page' && t.webSocketDebuggerUrl);
  if (!page) throw new Error('no page target');
  client = new CDP(page.webSocketDebuggerUrl);
  await client.send('Page.enable');
  await client.send('Runtime.enable');

  for (const shot of shots) {
    await client.send('Page.navigate', { url: shot.url });
    const deadline = Date.now() + 25000;
    let probe = { done: false, err: '', stats: null, blank: true, spread: 0 };
    while (Date.now() < deadline) {
      await sleep(120);
      try {
        const r = await client.send('Runtime.evaluate', { expression: PROBE, returnByValue: true });
        if (r?.result?.value) {
          probe = JSON.parse(r.result.value);
          if (probe.done || probe.err) break;
        }
      } catch { /* navigation replaced the execution context */ }
    }
    const shotRes = await client.send('Page.captureScreenshot', { format: 'png', fromSurface: true });
    writeFileSync(join(outDir, shot.name), Buffer.from(shotRes.data, 'base64'));
    const ok = probe.done && !probe.err && !probe.blank;
    if (!ok) failed++;
    const stats = JSON.stringify(probe.stats ?? null);
    console.log(`${ok ? 'ok' : 'FAIL'} ${shot.name} blank=${probe.blank} spread=${probe.spread} done=${probe.done} stats=${stats}${probe.err ? ' err=' + String(probe.err).slice(0, 300) : ''}`);
  }
} catch (e) {
  console.error('cdp_shot: ' + (e?.stack || e));
  failed++;
} finally {
  client?.close();
  try { child.kill('SIGKILL'); } catch {}
  try { rmSync(profile, { recursive: true, force: true }); } catch {}
}
process.exit(failed ? 1 : 0);
