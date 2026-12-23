/*
 * The page's elements, the line of notice, the loading screen with its
 * errors, the curtain between screens, and the names of keys and buttons
 * wherever the page shows them.
 */
import type { LoadProgress } from './engine';
import { MEDAL_NAMES, PLAY_MODE_NAMES, PLAY_RACE, formatRun, medalFor, medalTargets, type MapHeader, type Medal, type Run } from './race';
import { padBrand, padName } from './pad';
import { keyName, type Action, type PadAction, type Settings } from './settings';

export function byId<T extends HTMLElement = HTMLElement>(id: string): T {
  const el = document.getElementById(id);
  if (!el) throw new Error(`the page has no #${id}`);
  return el as T;
}

export function element<K extends keyof HTMLElementTagNameMap>(tag: K, className = '', text = ''): HTMLElementTagNameMap[K] {
  const el = document.createElement(tag);
  if (className) el.className = className;
  if (text) el.textContent = text;
  return el;
}

export function button(className: string, text = ''): HTMLButtonElement {
  const el = element('button', className, text);
  el.type = 'button';
  return el;
}

/* Text and styles written each frame only when they change (a write costs a
   style recalculation even when the value is the same). */
const written = new WeakMap<object, string>();
export function setText(el: HTMLElement, text: string): void {
  if (written.get(el) === text) return;
  written.set(el, text);
  el.textContent = text;
}
export function setHidden(el: HTMLElement, hidden: boolean): void {
  if (el.hidden !== hidden) el.hidden = hidden;
}

/* ---- a line at the bottom for a few seconds ---- */

const noticeLine = byId('notice');
let noticeTimer = 0;
export function notice(text: string, bad = false): void {
  noticeLine.textContent = text;
  noticeLine.classList.toggle('bad', bad);
  noticeLine.hidden = false;
  clearTimeout(noticeTimer);
  noticeTimer = window.setTimeout(() => (noticeLine.hidden = true), bad ? 7000 : 3000);
}
export function clearNotice(): void {
  noticeLine.hidden = true;
}

/* ---- medals ---- */

export function medalRow(kind: string, label: string, value: string, won: boolean): string {
  return `<tr class="${won ? 'won' : ''}"><td><span class="medal medal-${kind}"></span>${label}</td><td>${value}</td></tr>`;
}

/** A map's medal times and the player's best, as a table's rows. */
export function medalTable(header: MapHeader | null, run: Run | null): string {
  const rank = ['bronze', 'silver', 'gold', 'author'];
  const won = run ? medalFor(header, run.time, run.respawns ?? 0) : null;
  const rows = header ? medalTargets(header).map(([medal, text]) => medalRow(medal, MEDAL_NAMES[medal], text, won !== null && rank.indexOf(won) >= rank.indexOf(medal))) : [];
  rows.push(medalRow('pb', 'Best', run ? formatRun(header, run.time, run.respawns ?? 0) : '–', false));
  return rows.join('');
}

/* the campaigns' own author name, never shown */
const CAMPAIGN_AUTHOR = '\x4e\x61\x64\x65\x6f';

/** The map's author as shown: none for the campaigns. */
export function shownAuthor(header: MapHeader | null): string {
  if (!header?.author) return '';
  return header.author === CAMPAIGN_AUTHOR ? '' : header.author;
}

export function mapCredit(header: MapHeader | null): string {
  if (!header) return '';
  const mode = header.playMode !== PLAY_RACE ? (PLAY_MODE_NAMES[header.playMode] ?? `mode ${header.playMode}`) : '';
  return [shownAuthor(header) && `by ${shownAuthor(header)}`, mode].filter(Boolean).join(' · ');
}

export function coin(kind: Exclude<Medal, null>, lit: boolean): string {
  return `<div class="coin coin-${kind}${lit ? '' : ' dim'}" title="${MEDAL_NAMES[kind]}"><span>TM</span></div>`;
}

/* ---- loading ---- */

const loading = byId('loading');
const title = byId('loading-title');
const bar = byId('loading-bar');
const label = byId('loading-label');
const errorText = byId('error');
const errorActions = byId('error-actions');
export const errorRetry = byId<HTMLButtonElement>('error-retry');
export const errorMaps = byId<HTMLButtonElement>('error-maps');

const MB = (n: number) => `${(n / 1048576).toFixed(1)} MB`;

/* one bar over everything: where each step of a load begins (of the whole) */
const STEPS = [0, 0.4, 0.55, 0.58, 0.62, 0.86, 0.94, 1];
let step = 0;
let shownShare = 0;

function showShare(share: number): void {
  shownShare = Math.max(shownShare, Math.min(1, share));
  bar.style.transform = `scaleX(${shownShare.toFixed(3)})`;
}

export const loadingScreen = {
  el: loading,
  /** A new load: its name, and the map's picture and times once they are known. */
  begin(name: string): void {
    title.textContent = name;
    byId('loading-medals').innerHTML = '';
    byId('loading-author').textContent = '';
    byId('loading-thumb').hidden = byId('loading-back').hidden = true;
    step = 0;
    shownShare = 0;
    showShare(0);
    label.textContent = '';
  },
  say(text: string): void {
    title.textContent = text;
  },
  card(header: MapHeader | null, run: Run | null, picture: string | null, upright = false): void {
    if (header) {
      title.textContent = header.name;
      byId('loading-author').textContent = mapCredit(header);
      byId('loading-medals').innerHTML = medalTable(header, run);
    }
    for (const id of picture ? ['loading-thumb', 'loading-back'] : []) {
      const img = byId<HTMLImageElement>(id);
      img.src = picture!;
      img.classList.toggle('upright', upright);
      img.hidden = false;
    }
  },
  download(p: LoadProgress): void {
    const share = p.needed > 0 ? Math.min(1, p.downloaded / p.needed) : 0;
    showShare(STEPS[step] + (STEPS[step + 1] - STEPS[step]) * share);
    if (p.needed > 0) label.textContent = `Downloading ${MB(p.downloaded)} of ${MB(p.needed)}`;
  },
  /** A step of the load (0..7, with a share of it). */
  prepare(at: number, text: string): void {
    step = Math.min(STEPS.length - 2, Math.floor(at));
    showShare(at >= STEPS.length - 1 ? 1 : STEPS[step] + (STEPS[step + 1] - STEPS[step]) * (at - step));
    label.textContent = text;
  },
};

/*
 * The error screen: what went wrong, and the ways on: trying again (by
 * default the whole page) and, where there is a picker to go to, another map.
 */
let errorWays: { retry: () => void; maps: (() => void) | null } | null = null;
export const hasError = (): boolean => errorWays !== null;

export function showError(error: unknown, retry: () => void = () => location.reload(), maps: (() => void) | null = null): void {
  const message = error instanceof Error ? error.message : String(error);
  errorWays = { retry, maps };
  loading.hidden = false;
  loading.classList.add('failed');
  title.textContent = 'Failed to load';
  errorText.hidden = false;
  errorText.textContent = message;
  errorActions.hidden = false;
  errorMaps.hidden = maps === null;
  errorRetry.focus();
  console.error(error);
}

export function clearError(): void {
  errorWays = null;
  loading.classList.remove('failed');
  errorText.hidden = true;
  errorActions.hidden = true;
}

export function leaveError(way: 'retry' | 'maps'): void {
  const go = errorWays?.[way];
  if (!go) return;
  clearError();
  go();
}
errorRetry.addEventListener('click', () => leaveError('retry'));
errorMaps.addEventListener('click', () => leaveError('maps'));

/* ---- the curtain between screens ---- */

const curtain = byId('curtain');
const CURTAIN_MS = 240;

/** Closes the curtain, changes what is behind it, and opens it again. */
export async function behindCurtain(change: () => void): Promise<void> {
  curtain.classList.add('closed');
  await new Promise((resolve) => setTimeout(resolve, CURTAIN_MS));
  try {
    change();
  } finally {
    setTimeout(() => curtain.classList.remove('closed'), 60);
  }
}

/* ---- the names of keys and buttons ---- */

let padId = '';
let lastSettings: Settings | null = null;

/** Names every key ([data-keys]) and button ([data-pad], [data-pad-action]) as it is now. */
export function nameControls(settings: Settings, pad = padId): void {
  padId = pad;
  lastSettings = settings;
  const brand = settings.padStyle === 'auto' ? padBrand(pad) : settings.padStyle;
  document.body.dataset.padBrand = brand;
  for (const el of document.querySelectorAll<HTMLElement>('[data-keys]')) {
    const codes = el.dataset.keys!.split(' ').flatMap((action) => settings.keys[action as Action]);
    el.replaceChildren(...codes.map((code) => element('kbd', '', keyName(code))));
  }
  for (const el of document.querySelectorAll<HTMLElement>('[data-pad]')) {
    el.replaceChildren(...el.dataset.pad!.split(' ').map((b) => padKey(Number(b), brand)));
  }
  for (const el of document.querySelectorAll<HTMLElement>('[data-pad-action]')) {
    el.replaceChildren(...settings.padButtons[el.dataset.padAction as PadAction].map((b) => padKey(b, brand)));
  }
}

/** A button of the pad in hand as a key cap. */
export function padKey(index: number, brand = document.body.dataset.padBrand as 'xbox' | 'playstation' | 'nintendo'): HTMLElement {
  const el = element('b', 'pad-key', padName(index, brand));
  if (index < 4) el.dataset.face = String(index);
  return el;
}

/** The last input was a finger (the touch controls and hints) or not. */
export function showTouch(on: boolean): void {
  if (document.body.classList.contains('touch') !== on) document.body.classList.toggle('touch', on);
}

/** The pad in hand changed, or the player went from keys to pad or back. */
export function showPad(inHand: boolean, id: string): void {
  if (document.body.classList.contains('pad') !== inHand) document.body.classList.toggle('pad', inHand);
  if (inHand) showTouch(false);
  if (inHand && id !== padId && lastSettings) nameControls(lastSettings, id);
}
