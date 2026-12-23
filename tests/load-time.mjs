// Time to ready for a page, on a throttled network, with the longest
// main-thread blocks while loading. Loads the page twice in the same
// browser profile (cold, then with the browser's caches warm).
//
//   node tests/load-time.mjs URL [--mbps 50] [--latency 20]
//
// "Ready" is when the loading screen is hidden. Chrome's network emulation
// throttles every request the page makes, including the game files.
import { launchChrome } from './lib/chrome.mjs';

const args = process.argv.slice(2);
const url = args.find((a) => !a.startsWith('--') && !/^\d+$/.test(a));
const opt = (name, fallback) => {
  const i = args.indexOf(`--${name}`);
  return i >= 0 ? Number(args[i + 1]) : fallback;
};
const mbps = opt('mbps', 50);
const latency = opt('latency', 20);
if (!url) {
  console.error('usage: node tests/load-time.mjs URL [--mbps 50] [--latency 20]');
  process.exit(2);
}

const page = await launchChrome({ headless: !args.includes('--headed') });
await page.send('Network.enable');
await page.send('Network.setCacheDisabled', { cacheDisabled: false });
await page.send('Network.emulateNetworkConditions', {
  offline: false,
  latency,
  downloadThroughput: (mbps * 1e6) / 8,
  uploadThroughput: (mbps * 1e6) / 8,
});
let bytes = 0;
const listener = (msg) => {
  if (msg.method === 'Network.loadingFinished') bytes += msg.params.encodedDataLength;
};
page.onEvent(listener);
await page.send('Page.addScriptToEvaluateOnNewDocument', {
  source: `window.__longTasks = []; try { new PerformanceObserver((l) => { for (const e of l.getEntries()) window.__longTasks.push(Math.round(e.duration)); }).observe({ type: 'longtask', buffered: true }); } catch {}`,
});

for (const run of ['cold', 'warm']) {
  bytes = 0;
  const t0 = Date.now();
  /* without ?map= the page opens on the map picker: time a map load */
  await page.goto(url.includes('map=') ? url : url + (url.includes('?') ? '&' : '?') + 'map=A01-Race');
  await page.waitFor(
    "(document.readyState !== 'loading' && document.getElementById('loading')?.hidden === true) || (document.getElementById('error') && !document.getElementById('error').hidden)",
    600000,
    50,
  );
  const ms = Date.now() - t0;
  const tasks = await page.eval('window.__longTasks.slice().sort((a, b) => b - a)');
  const phases = await page.eval('window.__wasmtm?.map?.metrics ?? null').catch(() => null);
  const over = (n) => tasks.filter((t) => t >= n).length;
  console.log(
    `${run}: ready in ${(ms / 1000).toFixed(1)} s, ${(bytes / 1048576).toFixed(1)} MB over the network; ` +
      `longest main-thread blocks ${tasks.slice(0, 5).join(', ')} ms; ${over(200)} blocks >= 200 ms, ${over(500)} >= 500 ms`,
  );
  if (phases) {
    console.log(`  map phases (ms): ${Object.entries(phases).map(([k, v]) => `${k} ${Math.round(v)}`).join(', ')}`);
  }
}
await page.close();
