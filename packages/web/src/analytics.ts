/*
 * Google Analytics (GA4): how the site is used. It
 * comes from arsh.zip's own /analytics.js (the arshdotzip repo), the one place
 * the measurement ID lives, as for arsh.zip's other pages. Off in tests (a
 * driven browser), on a machine of one's own (localhost, a plain static
 * build) and where the browser asks not to be tracked.
 *
 * The events, besides GA's own page views:
 *   map_load       map, series, designed, own (an upload), ms (to the start line)
 *   map_error      map, reason
 *   race_start     map, input (keyboard, gamepad, touch, mouse): once a map, at the first press
 *   race_finish    map, time_ms, medal, record, respawns, input
 *   replay_watch   map, kind (author, file)
 *   replay_save    map
 *   race_against   map, kind (author, file): a watched run raced as a ghost
 *   video_export   map, height, ms (to make), outcome (saved, cancelled, failed)
 *   upload         kind (map, replay), count
 *   performance    map, fps (median over the last frames), slow (share of frames over 33 ms), quality, pixel_ratio: as a map is left
 *   graphics_lost  (the browser took WebGL away for good)
 *   fullscreen     where (home, pause)
 *   music          on
 *   about          (the main menu's About, out to arsh.zip/tm/about)
 *   app_installed  (the site added as an app)
 * and as user properties: mode, standalone (run as an installed app), touch, phone.
 */

type Params = Record<string, string | number | boolean | null | undefined>;

declare global {
  interface Window {
    dataLayer?: unknown[];
    gtag?: (...args: unknown[]) => void;
  }
}

/* where arsh.zip's pages take it from */
const SCRIPT = '/analytics.js';

let on = false;
/* what came before the script: sent once it has set GA up */
let waiting: [string, Params][] | null = [];
let properties: Params = {};

function allowed(): boolean {
  if (typeof window === 'undefined' || navigator.webdriver) return false;
  if (location.hostname !== 'arsh.zip') return false;
  if (navigator.doNotTrack === '1' || (window as { doNotTrack?: string }).doNotTrack === '1') return false;
  return true;
}

/** Starts GA (once), with what holds for the whole visit. */
export function startAnalytics(given: Params): void {
  if (on || !allowed()) return;
  on = true;
  properties = given;
  const script = document.createElement('script');
  script.async = true;
  script.src = SCRIPT;
  script.onload = () => {
    if (!window.gtag) return;
    window.gtag('set', 'user_properties', clean(properties));
    for (const [name, params] of waiting ?? []) window.gtag('event', name, clean(params));
    waiting = null;
  };
  script.onerror = () => {
    on = false;
    waiting = null;
  };
  document.head.append(script);
  window.addEventListener('appinstalled', () => track('app_installed'));
}

/** One event; nothing when analytics is off. */
export function track(name: string, params: Params = {}): void {
  if (!on) return;
  if (waiting) {
    if (waiting.length < 50) waiting.push([name, params]);
    return;
  }
  try {
    window.gtag?.('event', name, clean(params));
  } catch {
    /* never in the way of the game */
  }
}

/* GA keeps text values to 100 characters; undefined and null are left out */
function clean(params: Params): Record<string, string | number | boolean> {
  const out: Record<string, string | number | boolean> = {};
  for (const [k, v] of Object.entries(params)) {
    if (v === undefined || v === null) continue;
    out[k] = typeof v === 'string' ? v.slice(0, 100) : typeof v === 'number' ? Math.round(v * 100) / 100 : v;
  }
  return out;
}
