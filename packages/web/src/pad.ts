/*
 * Gamepads: their buttons as presses for the menus and the race's actions
 * (edge detected, polled once a frame), driving, the names of the buttons on
 * the pad in hand, and rumble. Standard mapping
 * (https://w3c.github.io/gamepad/#remapping), by place: A is the bottom
 * button whatever is printed on it.
 */
import type { Press } from './nav';
import type { PadAction, PadStyle, Settings } from './settings';

export const PAD = {
  A: 0,
  B: 1,
  X: 2,
  Y: 3,
  LB: 4,
  RB: 5,
  LT: 6,
  RT: 7,
  VIEW: 8,
  START: 9,
  UP: 12,
  DOWN: 13,
  LEFT: 14,
  RIGHT: 15,
} as const;

/* ---- what the buttons are called ---- */

type Brand = Exclude<PadStyle, 'auto'>;

const NAMES: Record<Brand, string[]> = {
  xbox: ['A', 'B', 'X', 'Y', 'LB', 'RB', 'LT', 'RT', 'View', '☰', 'LS', 'RS', '↑', '↓', '←', '→', 'Home'],
  playstation: ['✕', '○', '□', '△', 'L1', 'R1', 'L2', 'R2', 'Create', 'Options', 'L3', 'R3', '↑', '↓', '←', '→', 'PS'],
  nintendo: ['B', 'A', 'Y', 'X', 'L', 'R', 'ZL', 'ZR', '−', '+', 'LS', 'RS', '↑', '↓', '←', '→', 'Home'],
};

/** The maker of a pad, from the id the browser gives it. */
export function padBrand(id: string): Brand {
  if (/054c|sony|playstation|dualshock|dualsense|^wireless controller/i.test(id)) return 'playstation';
  if (/057e|nintendo|joy-?con|switch|^pro controller/i.test(id)) return 'nintendo';
  return 'xbox';
}

export function padName(button: number, brand: Brand): string {
  return NAMES[brand][button] ?? `Button ${button + 1}`;
}

/* ---- presses ---- */

/* the left stick pushed past this counts as a d-pad press (menus) */
const STICK_PRESS = 0.6;
const DIRECTIONS: number[] = [PAD.UP, PAD.DOWN, PAD.LEFT, PAD.RIGHT];
/* a direction held repeats: after this long, then this often */
const REPEAT_AFTER_MS = 380;
const REPEAT_EVERY_MS = 95;

const pads = (): Gamepad[] => [...(navigator.getGamepads?.() ?? [])].filter((p): p is Gamepad => !!p && p.connected);

export class PadButtons {
  private readonly held = new Map<number, number>(); // button of a pad -> when it next repeats
  /** the pad last used, null without one */
  current: Gamepad | null = null;

  /** The buttons pressed since the last poll, of any pad (the stick as the d-pad). */
  poll(now = performance.now()): Set<number> {
    const list = pads();
    const pressed = new Set<number>();
    const down = new Set<number>();
    for (const pad of list) {
      const buttons = new Set<number>();
      pad.buttons.forEach((b, i) => {
        if (b.pressed) buttons.add(i);
      });
      const [x = 0, y = 0] = pad.axes;
      if (x < -STICK_PRESS) buttons.add(PAD.LEFT);
      if (x > STICK_PRESS) buttons.add(PAD.RIGHT);
      if (y < -STICK_PRESS) buttons.add(PAD.UP);
      if (y > STICK_PRESS) buttons.add(PAD.DOWN);
      for (const b of buttons) {
        const key = pad.index * 100 + b;
        down.add(key);
        const next = this.held.get(key);
        if (next === undefined) {
          pressed.add(b);
          this.current = pad;
          this.held.set(key, now + REPEAT_AFTER_MS);
        } else if (now >= next && DIRECTIONS.includes(b)) {
          pressed.add(b);
          this.held.set(key, now + REPEAT_EVERY_MS);
        }
      }
    }
    for (const key of this.held.keys()) if (!down.has(key)) this.held.delete(key);
    this.current = list.find((p) => p.index === this.current?.index) ?? list[0] ?? null;
    return pressed;
  }
}

const MENU: [number, Press][] = [
  [PAD.UP, 'up'], [PAD.DOWN, 'down'], [PAD.LEFT, 'left'], [PAD.RIGHT, 'right'],
  [PAD.LB, 'prev'], [PAD.RB, 'next'], [PAD.A, 'accept'], [PAD.B, 'back'], [PAD.X, 'other'], [PAD.START, 'start'], [PAD.VIEW, 'view'],
];

/** What pressed buttons do in a menu. */
export function menuPresses(pressed: Set<number>): Press[] {
  return MENU.filter(([button]) => pressed.has(button)).map(([, press]) => press);
}

/* ---- driving ---- */

/*
 * The game's physics has no partial throttle: it reads an analog gas axis as
 * "accelerate" from 30% of its travel (19661 of 65536, tmuf_physics's
 * controls.c), so a trigger does the same.
 */
const GAS_THRESHOLD = 19661 / 65536;

/* a trigger's travel 0..1: "standard" pads report it as a button value;
   others (some browsers, some pads) as an axis from -1 (released) to 1 */
function travel(pad: Gamepad, button: number): number {
  const value = pad.buttons[button]?.value ?? 0;
  if (pad.mapping === 'standard' || value > 0 || (button !== PAD.LT && button !== PAD.RT)) return value;
  const a = pad.axes[button === PAD.RT ? 5 : 2];
  return a === undefined || a === 0 ? 0 : (a + 1) / 2;
}

/** A stick's deflection with the player's dead zone taken out. */
export function steering(axis: number, deadzone: number): number {
  const a = Math.min(1, Math.abs(axis));
  return a <= deadzone ? 0 : (Math.sign(axis) * (a - deadzone)) / (1 - deadzone);
}

/** The first pad that drives now: the stick or the d-pad steers, the bound buttons do the rest. */
export function padDrive(settings: Settings): { accelerate: boolean; brake: boolean; steer: number; id: string } | null {
  const bound = new Set(Object.values(settings.padButtons).flat());
  for (const pad of pads()) {
    const on = (action: PadAction, spare: number) =>
      settings.padButtons[action].some((b) => travel(pad, b) >= GAS_THRESHOLD || !!pad.buttons[b]?.pressed) || (!bound.has(spare) && !!pad.buttons[spare]?.pressed);
    let steer = steering(pad.axes[0] ?? 0, settings.deadzone);
    if (pad.buttons[PAD.LEFT]?.pressed) steer = -1;
    if (pad.buttons[PAD.RIGHT]?.pressed) steer = 1;
    /* the d-pad's up and down drive too, unless they do something else */
    const accelerate = on('accelerate', PAD.UP);
    const brake = on('brake', PAD.DOWN);
    if (steer !== 0 || accelerate || brake) return { accelerate, brake, steer: Math.round(steer * 65536), id: pad.id };
  }
  return null;
}

/* ---- rumble ---- */

/*
 * Rumble (the pad's dual-rumble actuator, where the browser has one): a hit
 * of the car's body or a hard landing, scaled by the physics' impact level
 * (1 small, 2 big). The physics reports one nearly every tick while the car
 * scrapes a wall, so a pad rumbles at most once per gap, a big hit sooner.
 */
const RUMBLE_GAP_MS = 180;
const RUMBLE_BIG_GAP_MS = 60;

interface Rumble {
  strong: number;
  weak: number;
  ms: number;
}

const RUMBLES = {
  bodySmall: { strong: 0.2, weak: 0.35, ms: 70 },
  bodyBig: { strong: 0.85, weak: 0.6, ms: 200 },
  landingSmall: { strong: 0.1, weak: 0.25, ms: 50 },
  landingBig: { strong: 0.5, weak: 0.4, ms: 130 },
} satisfies Record<string, Rumble>;

export class PadRumble {
  private last = -Infinity;
  private lastBig = false;

  /** The car's impacts this frame (levels as the physics gives them), on the pad in hand. */
  impacts(pad: Gamepad | null, body: number, front: number, rear: number): void {
    const wheels = Math.max(front, rear);
    let r: Rumble | null = null;
    if (body >= 2) r = RUMBLES.bodyBig;
    else if (wheels >= 2) r = RUMBLES.landingBig;
    else if (body > 0) r = RUMBLES.bodySmall;
    else if (wheels > 0) r = RUMBLES.landingSmall;
    if (!r || !pad) return;
    const big = r === RUMBLES.bodyBig || r === RUMBLES.landingBig;
    const now = performance.now();
    if (now - this.last < (big && !this.lastBig ? RUMBLE_BIG_GAP_MS : RUMBLE_GAP_MS)) return;
    this.last = now;
    this.lastBig = big;
    const actuator = (pad as Gamepad & { vibrationActuator?: { playEffect?: (type: string, params: object) => Promise<unknown> } }).vibrationActuator;
    actuator?.playEffect?.('dual-rumble', { startDelay: 0, duration: r.ms, strongMagnitude: r.strong, weakMagnitude: r.weak })?.catch(() => undefined);
  }
}
