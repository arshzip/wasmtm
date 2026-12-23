// Two visits to a live page, measuring what the second one still fetches:
// the pack ranges requested, whether the device cache had them before the
// visit, and whether the first visit ever fetched them.
//
//   node tests/live-cache.mjs [URL]
//
// The default URL is https://arsh.zip/tm/?map=A01-Race. The first visit is
// slow (a cold game-data cache); the second should mostly hit the device.
import { launchChrome } from './lib/chrome.mjs';

const url = process.argv[2] ?? 'https://arsh.zip/tm/?map=A01-Race';
const page = await launchChrome({ headless: true });
await page.send('Network.enable');

const pathOf = (link) => decodeURIComponent(link.split('/game/')[1]?.split('?')[0] ?? '');
const spans = (range) => {
  const m = /^bytes=(.*)$/.exec(range ?? '');
  if (!m) return [];
  return m[1].split(',').map((part) => part.split('-').map(Number));
};

const requests = new Map();
let seen = [];
page.onEvent((msg) => {
  if (msg.method === 'Network.requestWillBeSent') {
    const { requestId, request } = msg.params;
    if (!request.url.includes('/game/')) return;
    requests.set(requestId, { url: request.url, range: request.headers.Range ?? request.headers.range ?? null, at: Date.now() });
  } else if (msg.method === 'Network.responseReceived') {
    const r = requests.get(msg.params.requestId);
    if (r) r.status = msg.params.response.status;
  } else if (msg.method === 'Network.loadingFinished') {
    const r = requests.get(msg.params.requestId);
    if (r) {
      r.bytes = msg.params.encodedDataLength;
      r.ms = Date.now() - r.at;
      seen.push(r);
      requests.delete(msg.params.requestId);
    }
  }
});

async function ready(label) {
  const start = Date.now();
  await page.waitFor('window.__wasmtm && window.__wasmtm.map && !window.__wasmtm.loading', 240000, 500);
  console.log(`${label} ready in ${Date.now() - start} ms`);
}

await page.goto(url);
await ready('first visit');
await new Promise((r) => setTimeout(r, 2000));
const first = seen.filter((r) => r.url.includes('.pak'));
console.log(`first visit: ${seen.length} game requests, ${first.length} pack requests`);
const byPack = {};
for (const r of first) {
  const p = pathOf(r.url);
  (byPack[p] ??= []).push(...spans(r.range));
}
for (const [p, list] of Object.entries(byPack)) {
  const bytes = list.reduce((s, [a, b]) => s + (b - a + 1), 0);
  console.log(`first ${p}: ${list.length} spans, ${bytes} bytes, ${Math.min(...list.map(([a]) => a))}..${Math.max(...list.map(([, b]) => b))}`);
  console.log(`  ${list.slice(0, 8).map(([a, b]) => `${a}-${b}`).join(', ')}${list.length > 8 ? ', ...' : ''}`);
}
const snapshot = await page.eval(`new Promise((resolve) => {
  const req = indexedDB.open('wasmtm-game');
  req.onsuccess = () => {
    const db = req.result;
    if (!db.objectStoreNames.contains('ranges')) { resolve({}); return; }
    const tx = db.transaction('ranges', 'readonly');
    const out = {};
    const cursor = tx.objectStore('ranges').openCursor();
    cursor.onsuccess = () => {
      const c = cursor.result;
      if (!c) { resolve(out); return; }
      const [path, start] = c.key;
      (out[path] ??= []).push([start, c.value.end]);
      c.continue();
    };
    cursor.onerror = () => resolve({ error: 'cursor' });
  };
  req.onerror = () => resolve({ error: 'open' });
})`);
const covered = (path, start, end) => {
  const list = snapshot[path] ?? [];
  return list.some(([a, b]) => a <= start && b >= end);
};
console.log(`cache: ${Object.keys(snapshot).length} paths, ${Object.values(snapshot).reduce((s, l) => s + l.length, 0)} ranges`);
seen = [];
await page.goto(url);
await ready('second visit');
await new Promise((r) => setTimeout(r, 2000));
const second = seen.filter((r) => r.url.includes('.pak'));
console.log(`second visit: ${seen.length} game requests, ${Object.values(second).reduce((s, r) => s + (r.bytes ?? 0), 0)} bytes`);
for (const r of second) {
  const path = pathOf(r.url);
  for (const [start, end] of spans(r.range)) {
    const near = (byPack[path] ?? []).filter(([a, b]) => a < end && b > start);
    if (near.length) console.log(`OVERLAP ${path} ${start}-${end}: ${near.map(([a, b]) => `${a}-${b}`).join(', ')}`);
  }
}
for (const r of second) {
  const path = pathOf(r.url);
  for (const [start, end] of spans(r.range)) {
    const covers = covered(path, start, end + 1);
    const firstHit = first.some((f) => pathOf(f.url) === path &&
      spans(f.range).some(([a, b]) => a <= start && b >= end));
    console.log(`${path} ${start}-${end} kept=${covers} inFirst=${firstHit} status=${r.status}`);
  }
}
await page.close();
