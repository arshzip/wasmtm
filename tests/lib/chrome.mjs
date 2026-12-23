// A tiny Chrome DevTools Protocol client for the browser tests: launches
// Chrome (headless by default) and drives one page. No dependencies: Node's
// built-in WebSocket and fetch.
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const CANDIDATES = [
  process.env.CHROME,
  '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
  '/Applications/Chromium.app/Contents/MacOS/Chromium',
  '/usr/bin/google-chrome',
  '/usr/bin/chromium',
  '/usr/bin/chromium-browser',
].filter(Boolean);

export function findChrome() {
  return CANDIDATES.find((p) => fs.existsSync(p)) ?? null;
}

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

export async function launchChrome({ headless = true, width = 1280, height = 720 } = {}) {
  const binary = findChrome();
  if (!binary) throw new Error('Chrome not found (set CHROME)');
  const profile = fs.mkdtempSync(path.join(os.tmpdir(), 'wasmtm-chrome-'));
  const port = 9300 + Math.floor(Math.random() * 500);
  const args = [
    `--remote-debugging-port=${port}`,
    `--user-data-dir=${profile}`,
    `--window-size=${width},${height}`,
    '--no-first-run',
    '--no-default-browser-check',
    '--disable-background-timer-throttling',
    '--disable-renderer-backgrounding',
    '--disable-backgrounding-occluded-windows',
    '--enable-unsafe-swiftshader',
    /* no calls home: sign-in, component updates (redirector.gvt1.com), sync, field trials */
    '--disable-background-networking',
    '--disable-component-update',
    '--disable-sync',
    '--disable-default-apps',
    '--disable-domain-reliability',
    '--disable-client-side-phishing-detection',
    '--disable-features=OptimizationHints,MediaRouter,Translate,AutofillServerCommunication',
    '--metrics-recording-only',
    '--no-pings',
    '--safebrowsing-disable-auto-update',
    '--disable-field-trial-config',
    /* what is left of them (the accounts check, updates) goes nowhere: no test needs Google */
    '--host-resolver-rules=MAP accounts.google.com ~NOTFOUND, MAP *.gvt1.com ~NOTFOUND, MAP clients*.google.com ~NOTFOUND, MAP update.googleapis.com ~NOTFOUND, MAP optimizationguide-pa.googleapis.com ~NOTFOUND',
    'about:blank',
  ];
  /* behind a proxy, Chrome does not look the names up itself: its calls home
     are sent to nowhere by a proxy script, the rest as the proxy (or none) says */
  const upstream = process.env.HTTPS_PROXY ?? process.env.https_proxy ?? '';
  const via = upstream ? `PROXY ${new URL(upstream).host}` : 'DIRECT';
  const pac = `function FindProxyForURL(url, host) {
    if (/(^|\\.)(google\\.com|gvt1\\.com|googleapis\\.com|gstatic\\.com)$/.test(host)) return 'PROXY 127.0.0.1:9';
    if (host === 'localhost' || host === '127.0.0.1') return 'DIRECT';
    return '${via}';
  }`;
  args.unshift(`--proxy-pac-url=data:application/x-ns-proxy-autoconfig;base64,${Buffer.from(pac).toString('base64')}`);
  if (headless) args.unshift('--headless=new');
  const proc = spawn(binary, args, { stdio: 'ignore' });

  let target = null;
  for (let i = 0; i < 100 && !target; i++) {
    await sleep(100);
    try {
      const list = await (await fetch(`http://127.0.0.1:${port}/json`)).json();
      target = list.find((t) => t.type === 'page');
    } catch {
      /* not up yet */
    }
  }
  if (!target) {
    proc.kill();
    throw new Error('Chrome did not start');
  }

  const ws = new WebSocket(target.webSocketDebuggerUrl);
  await new Promise((resolve, reject) => {
    ws.onopen = resolve;
    ws.onerror = reject;
  });
  let nextId = 1;
  const pending = new Map();
  const listeners = [];
  ws.onmessage = (event) => {
    const msg = JSON.parse(event.data);
    if (msg.id && pending.has(msg.id)) {
      const { resolve, reject } = pending.get(msg.id);
      pending.delete(msg.id);
      if (msg.error) reject(new Error(`${msg.error.message}`));
      else resolve(msg.result);
    } else if (msg.method) {
      for (const l of listeners) l(msg);
    }
  };
  const send = (method, params = {}) =>
    new Promise((resolve, reject) => {
      const id = nextId++;
      pending.set(id, { resolve, reject });
      ws.send(JSON.stringify({ id, method, params }));
    });

  await send('Page.enable');
  await send('Runtime.enable');
  await send('Emulation.setDeviceMetricsOverride', { width, height, deviceScaleFactor: 1, mobile: false });

  const page = {
    send,
    onEvent(fn) {
      listeners.push(fn);
    },
    console: [],
    async goto(url) {
      await send('Page.navigate', { url });
    },
    async eval(expression) {
      const r = await send('Runtime.evaluate', { expression, awaitPromise: true, returnByValue: true });
      if (r.exceptionDetails) throw new Error(r.exceptionDetails.exception?.description ?? r.exceptionDetails.text);
      return r.result.value;
    },
    async waitFor(expression, timeoutMs = 60000, intervalMs = 200) {
      const end = Date.now() + timeoutMs;
      for (;;) {
        const value = await page.eval(expression).catch(() => undefined);
        if (value) return value;
        if (Date.now() > end) throw new Error(`timed out waiting for ${expression}`);
        await sleep(intervalMs);
      }
    },
    async screenshot(file) {
      const r = await send('Page.captureScreenshot', { format: 'png' });
      fs.writeFileSync(file, Buffer.from(r.data, 'base64'));
    },
    async key(type, code, key = code) {
      const keyCodes = { Enter: 13, Backspace: 8, ArrowUp: 38, ArrowDown: 40, ArrowLeft: 37, ArrowRight: 39 };
      await send('Input.dispatchKeyEvent', {
        type,
        code,
        key,
        windowsVirtualKeyCode: keyCodes[code] ?? key.toUpperCase().charCodeAt(0),
      });
    },
    async press(code, key = code, holdMs = 50) {
      await page.key('keyDown', code, key);
      await sleep(holdMs);
      await page.key('keyUp', code, key);
    },
    async close() {
      try {
        /* some Chromes go without an answer */
        await Promise.race([send('Browser.close'), sleep(2000)]);
      } catch {
        /* already gone */
      }
      ws.close();
      const exited = new Promise((resolve) => proc.once('exit', resolve));
      proc.kill();
      await Promise.race([exited, sleep(3000)]);
      try {
        fs.rmSync(profile, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 });
      } catch {
        /* Chrome still writing its profile: leave it to the OS temp cleanup */
      }
    },
  };
  listeners.push((msg) => {
    if (msg.method === 'Runtime.consoleAPICalled') {
      page.console.push(`${msg.params.type}: ${msg.params.args.map((a) => a.value ?? a.description).join(' ')}`);
    } else if (msg.method === 'Runtime.exceptionThrown') {
      page.console.push(`exception: ${msg.params.exceptionDetails.exception?.description ?? msg.params.exceptionDetails.text}`);
    }
  });
  return page;
}
