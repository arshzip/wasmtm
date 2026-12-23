// Samples a live page's loading state and in-flight network requests, and
// prints the game files it asks for. Useful when a deployment is slow or
// fails in the browser.
//
//   node tests/live-diagnose.mjs [URL]
//
// The default URL is https://arsh.zip/tm/?map=A01-Race.
import { launchChrome } from './lib/chrome.mjs';

const url = process.argv[2] ?? 'https://arsh.zip/tm/?map=A01-Race';
const page = await launchChrome({ headless: true });
await page.send('Network.enable');

const active = new Map();
const done = [];
const failed = [];
page.onEvent((msg) => {
  if (msg.method === 'Network.requestWillBeSent') {
    const { requestId, request } = msg.params;
    if (request.url.includes('/game') || request.url.includes('/tm/assets/') || request.url.endsWith('/tm/')) {
      active.set(requestId, { url: request.url, at: Date.now() });
    }
  } else if (msg.method === 'Network.loadingFinished') {
    const a = active.get(msg.params.requestId);
    if (a) {
      active.delete(msg.params.requestId);
      done.push({ ...a, ms: Date.now() - a.at });
    }
  } else if (msg.method === 'Network.loadingFailed') {
    const a = active.get(msg.params.requestId);
    if (a) {
      active.delete(msg.params.requestId);
      failed.push({ ...a, error: msg.params.errorText });
    }
  }
});

const started = Date.now();
await page.goto(url);
for (let i = 0; i < 36; i++) {
  await new Promise((r) => setTimeout(r, 5000));
  const s = await page.eval(`(() => {
    const w = window.__wasmtm;
    const loading = document.getElementById('loading');
    return {
      ready: !!(w && w.map && !w.loading),
      loading: w ? w.loading : null,
      map: w && w.map ? w.map.name : null,
      title: w ? document.getElementById('loading-title').textContent : null,
      rows: loading && !loading.hidden ? [...document.querySelectorAll('#loading .progress-row')].map((r) => r.textContent.trim()).slice(-6) : [],
      error: document.getElementById('error').hidden ? null : document.getElementById('error').textContent,
      resources: performance.getEntriesByType('resource').filter((e) => e.name.includes('/game/')).length,
      bytes: performance.getEntriesByType('resource').filter((e) => e.name.includes('/game/')).reduce((s, e) => s + (e.transferSize || 0), 0),
    };
  })()`).catch((e) => ({ evalError: String(e) }));
  const gameDone = done.filter((d) => d.url.includes('/game'));
  console.log(
    `t=${Math.round((Date.now() - started) / 1000)}s ready=${s.ready} loading=${s.loading} map=${s.map} title=${JSON.stringify(s.title)} ` +
      `game=${s.resources}req/${((s.bytes ?? 0) / 1048576).toFixed(1)}MiB done=${gameDone.length} active=${[...active.values()].filter((a) => a.url.includes('/game')).length}` +
      (s.error ? ` ERROR ${s.error}` : ''),
  );
  if (s.rows?.length) console.log('   ' + s.rows.join(' | '));
  const slow = active.size ? [...active.values()].filter((a) => Date.now() - a.at > 5000) : [];
  if (slow.length) console.log('   stalled: ' + slow.map((a) => `${Math.round((Date.now() - a.at) / 1000)}s ${a.url.split('/game/')[1] ?? a.url}`).join(', '));
  if (s.ready || s.error) break;
  if (i === 12) console.log('--- largest completed requests so far: ' + gameDone.sort((a, b) => b.ms - a.ms).slice(0, 5).map((d) => `${d.ms}ms ${d.url.split('/game/')[1]}`).join(', '));
}
console.log(`done ${done.length} requests, failed ${failed.length}`);
for (const f of failed) console.log(`FAILED ${f.error} ${f.url}`);
if (page.console.length) console.log('--- console:\n' + page.console.join('\n'));
await page.close();
