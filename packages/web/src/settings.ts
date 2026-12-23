/*
 * The player's settings, one object kept in localStorage, and the keys'
 * bindings: an action's key codes (KeyboardEvent.code: the key's place, so
 * the same keys drive on any keyboard layout).
 */

export type Action =
  | 'accelerate' | 'brake' | 'left' | 'right' | 'respawn' | 'restart'
  | 'ghost' | 'replay' | 'mouse' | 'mute' | 'horn' | 'engine' | 'fps' | 'collision';

export type Quality = 'auto' | 'high' | 'medium' | 'low';
export type GhostMode = 'off' | 'best' | 'replay';
/* how the pad's buttons are drawn */
export type PadStyle = 'auto' | 'xbox' | 'playstation' | 'nintendo';
export type PadAction = 'accelerate' | 'brake' | 'respawn' | 'restart' | 'ghost' | 'horn';

export const ACTIONS: { action: Action; label: string; keys: string[] }[] = [
  { action: 'accelerate', label: 'Accelerate', keys: ['ArrowUp', 'KeyW'] },
  { action: 'brake', label: 'Brake / reverse', keys: ['ArrowDown', 'KeyS'] },
  { action: 'left', label: 'Steer left', keys: ['ArrowLeft', 'KeyA'] },
  { action: 'right', label: 'Steer right', keys: ['ArrowRight', 'KeyD'] },
  { action: 'respawn', label: 'Back to the checkpoint', keys: ['Backspace'] },
  { action: 'restart', label: 'Restart', keys: ['Enter', 'KeyR'] },
  { action: 'ghost', label: 'Ghost', keys: ['KeyG'] },
  { action: 'replay', label: "Watch the author's run", keys: ['KeyP'] },
  { action: 'mouse', label: 'Mouse steering', keys: ['KeyM'] },
  { action: 'mute', label: 'Sound on / off', keys: ['KeyN'] },
  { action: 'horn', label: 'Horn', keys: ['KeyH'] },
  { action: 'engine', label: 'Engine sound', keys: ['KeyE'] },
  { action: 'fps', label: 'Frame rate', keys: ['KeyF'] },
  { action: 'collision', label: 'Collision view', keys: ['KeyC'] },
];

/* buttons by their standard index (pad.ts); steering is the stick and the d-pad */
export const PAD_ACTIONS: { action: PadAction; label: string; buttons: number[] }[] = [
  { action: 'accelerate', label: 'Accelerate', buttons: [7, 0] },
  { action: 'brake', label: 'Brake / reverse', buttons: [6, 2] },
  { action: 'respawn', label: 'Back to the checkpoint', buttons: [3] },
  { action: 'restart', label: 'Restart', buttons: [1] },
  { action: 'ghost', label: 'Ghost', buttons: [5] },
  { action: 'horn', label: 'Horn', buttons: [4] },
];
/* pausing and the maps, steering with the d-pad, and the system's own button */
const PAD_RESERVED = [8, 9, 14, 15, 16];

/* the menus' own keys, and what the browser needs */
const RESERVED = /^(Escape|Tab|F\d+|Meta(Left|Right)|ContextMenu|CapsLock|Control(Left|Right)|Alt(Left|Right))$/;
export const MAX_KEYS = 2;

export interface Settings {
  volume: number; // 0..1
  muted: boolean;
  music: number; // 0..1
  raceMusic: boolean;
  /* the scenes a map's author put in it (story.ts) */
  stories: boolean;
  quality: Quality;
  motionBlur: number; // 0..1, the share of the full effect
  fov: number; // degrees
  ghost: GhostMode;
  intro: boolean; // a flight over a map once it is loaded
  unlock: boolean; // a campaign's levels open one after the other
  keys: Record<Action, string[]>;
  padStyle: PadStyle;
  deadzone: number; // of the stick, 0..1
  rumble: boolean;
  padButtons: Record<PadAction, number[]>;
}

export const MUSIC = 0.65;
/* the defaults there were before: kept settings with one follow the new one */
const OLD_MUSIC: unknown[] = [0.35, 0.9];
export const FOV = { min: 50, max: 100, default: 65 };
export const DEADZONE = { min: 0, max: 0.5, default: 0.12 };

const defaultKeys = () => Object.fromEntries(ACTIONS.map((a) => [a.action, [...a.keys]])) as Record<Action, string[]>;

const defaultButtons = () => Object.fromEntries(PAD_ACTIONS.map((a) => [a.action, [...a.buttons]])) as Record<PadAction, number[]>;

export function defaults(): Settings {
  return {
    volume: 0.7, muted: false, music: MUSIC, raceMusic: true, stories: true,
    quality: 'auto', motionBlur: 1, fov: FOV.default,
    ghost: 'best', intro: true, unlock: false,
    keys: defaultKeys(),
    padStyle: 'auto', deadzone: DEADZONE.default, rumble: true, padButtons: defaultButtons(),
  };
}

const number = (v: unknown, min: number, max: number, fallback: number) =>
  typeof v === 'number' && Number.isFinite(v) ? Math.min(max, Math.max(min, v)) : fallback;
const oneOf = <T extends string>(v: unknown, list: readonly T[], fallback: T): T => (list.includes(v as T) ? (v as T) : fallback);

/** Stored settings made whole: what is missing or wrong is the default. */
export function readSettings(value: unknown): Settings {
  const d = defaults();
  const v = (value && typeof value === 'object' ? value : {}) as Partial<Record<keyof Settings, unknown>>;
  const keys = (v.keys && typeof v.keys === 'object' ? v.keys : {}) as Record<string, unknown>;
  const taken = new Set<string>();
  for (const { action } of ACTIONS) {
    const list = keys[action];
    if (!Array.isArray(list)) continue;
    d.keys[action] = list.filter((k): k is string => typeof k === 'string' && !RESERVED.test(k) && !taken.has(k)).slice(0, MAX_KEYS + 1);
    for (const k of d.keys[action]) taken.add(k);
  }
  const buttons = (v.padButtons && typeof v.padButtons === 'object' ? v.padButtons : {}) as Record<string, unknown>;
  const used = new Set<number>();
  for (const { action } of PAD_ACTIONS) {
    const list = buttons[action];
    if (!Array.isArray(list)) continue;
    d.padButtons[action] = list.filter((b): b is number => Number.isInteger(b) && b >= 0 && b < 32 && !PAD_RESERVED.includes(b) && !used.has(b)).slice(0, MAX_KEYS);
    for (const b of d.padButtons[action]) used.add(b);
  }
  const yes = (value: unknown, fallback: boolean) => (typeof value === 'boolean' ? value : fallback);
  return {
    volume: number(v.volume, 0, 1, d.volume),
    muted: v.muted === true,
    music: OLD_MUSIC.includes(v.music) ? d.music : number(v.music, 0, 1, d.music),
    raceMusic: yes(v.raceMusic, d.raceMusic),
    stories: yes(v.stories, d.stories),
    quality: oneOf(v.quality, ['auto', 'high', 'medium', 'low'] as const, d.quality),
    motionBlur: number(v.motionBlur, 0, 1, d.motionBlur),
    fov: number(v.fov, FOV.min, FOV.max, d.fov),
    ghost: oneOf(v.ghost, ['off', 'best', 'replay'] as const, d.ghost),
    intro: yes(v.intro, d.intro),
    unlock: yes(v.unlock, d.unlock),
    keys: d.keys,
    padStyle: oneOf(v.padStyle, ['auto', 'xbox', 'playstation', 'nintendo'] as const, d.padStyle),
    deadzone: number(v.deadzone, DEADZONE.min, DEADZONE.max, d.deadzone),
    rumble: yes(v.rumble, d.rumble),
    padButtons: d.padButtons,
  };
}

const KEY = 'wasmtm:settings:v1';

export class SettingsStore {
  readonly values: Settings;
  private readonly listeners: ((s: Settings) => void)[] = [];

  constructor() {
    let stored: string | null = null;
    try {
      stored = localStorage.getItem(KEY);
    } catch {
      /* storage disabled */
    }
    let value: unknown = null;
    try {
      value = JSON.parse(stored ?? 'null');
    } catch {
      /* the defaults */
    }
    this.values = readSettings(value);
    if (stored === null) this.adoptOld();
  }

  /* the two settings there were before */
  private adoptOld(): void {
    try {
      if (localStorage.getItem('wasmtm:ghost') === '0') this.values.ghost = 'off';
      if (localStorage.getItem('wasmtm-space-brake') === '1') this.values.keys.brake.push('Space');
    } catch {
      /* the defaults */
    }
  }

  /** Calls fn now and after every change. */
  watch(fn: (s: Settings) => void): void {
    this.listeners.push(fn);
    fn(this.values);
  }

  set(change: Partial<Settings>): void {
    Object.assign(this.values, change);
    try {
      localStorage.setItem(KEY, JSON.stringify(this.values));
    } catch {
      /* kept until the page closes */
    }
    for (const fn of this.listeners) fn(this.values);
  }

  /** The action a key does, if any. */
  actionOf(code: string): Action | null {
    for (const { action } of ACTIONS) if (this.values.keys[action].includes(code)) return action;
    return null;
  }

  /**
   * Gives a key to an action (and takes it from another that had it): the
   * newest keys stay, MAX_KEYS of them. False for a key that is not to be had.
   */
  bind(action: Action, code: string): boolean {
    if (!code || RESERVED.test(code)) return false;
    const keys = {} as Record<Action, string[]>;
    for (const a of ACTIONS) keys[a.action] = this.values.keys[a.action].filter((k) => k !== code);
    keys[action] = [code, ...keys[action]].slice(0, MAX_KEYS);
    this.set({ keys });
    return true;
  }

  resetKeys(): void {
    this.set({ keys: defaultKeys() });
  }

  /** Gives a pad's button to an action, as bind() does a key. */
  bindButton(action: PadAction, button: number): boolean {
    if (PAD_RESERVED.includes(button)) return false;
    const padButtons = {} as Record<PadAction, number[]>;
    for (const a of PAD_ACTIONS) padButtons[a.action] = this.values.padButtons[a.action].filter((b) => b !== button);
    padButtons[action] = [button, ...padButtons[action]].slice(0, MAX_KEYS);
    this.set({ padButtons });
    return true;
  }

  resetButtons(): void {
    this.set({ padButtons: defaultButtons() });
  }
}

const KEY_NAMES: Record<string, string> = {
  ArrowUp: '↑', ArrowDown: '↓', ArrowLeft: '←', ArrowRight: '→', Space: 'Space', Backspace: 'Backspace', Enter: 'Enter',
  ShiftLeft: 'Left Shift', ShiftRight: 'Right Shift', Minus: '-', Equal: '=', BracketLeft: '[', BracketRight: ']',
  Semicolon: ';', Quote: "'", Backquote: '`', Backslash: '\\', Comma: ',', Period: '.', Slash: '/',
};

/** A key as the help shows it. */
export function keyName(code: string): string {
  return KEY_NAMES[code] ?? code.replace(/^Key|^Digit/, '').replace(/^Numpad/, 'Num ');
}
