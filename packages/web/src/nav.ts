/*
 * The menus: a stack of screens, the top one shown, and one way to move
 * through any of them. Keys, gamepads and the mouse all come down to the same
 * few presses (Press) and the same focused control, so a screen only says
 * what is special about it.
 *
 * A screen holds the race still behind it unless it is `live` (the title, the
 * home menu and the cars show the map).
 */

export type Press = 'up' | 'down' | 'left' | 'right' | 'accept' | 'back' | 'prev' | 'next' | 'start' | 'view' | 'other';

export interface Screen {
  readonly el: HTMLElement;
  /* the map goes on behind it */
  readonly live?: boolean;
  /* from the last control to the first and back (lists, not grids) */
  readonly wrap?: boolean;
  /* where the focus starts when nothing was focused before */
  first?(): HTMLElement | null;
  /* what is special about it; true when the press is used up */
  press?(press: Press): boolean;
  /* leaving with "back"; without it the screen below comes back */
  back?(): void;
  opened?(): void;
  closed?(): void;
}

export type MenuSound = 'move' | 'accept' | 'back';

const CONTROLS = 'button, select, input:not([type="file"]):not([hidden])';

export class Menus {
  private readonly stack: Screen[] = [];
  /* the control each screen was left at */
  private readonly left = new WeakMap<Screen, HTMLElement>();
  onSound: (sound: MenuSound) => void = () => undefined;
  onChange: () => void = () => undefined;

  constructor() {
    /* the mouse moves the same focus: one highlight, whatever moves it */
    window.addEventListener('pointermove', (event) => {
      const el = (event.target as Element | null)?.closest?.<HTMLElement>(CONTROLS);
      /* not what the keys pass over (the campaigns' rail): that is only clicked */
      if (!el || el.tabIndex < 0 || el === document.activeElement || !this.top?.el.contains(el)) return;
      if (document.activeElement instanceof HTMLInputElement && document.activeElement.type === 'text') return;
      el.focus({ preventScroll: true });
    });
  }

  get top(): Screen | null {
    return this.stack[this.stack.length - 1] ?? null;
  }

  get open(): boolean {
    return this.stack.length > 0;
  }

  /** Whether the race holds still behind the menus. */
  get holds(): boolean {
    return this.top !== null && !this.top.live;
  }

  has(screen: Screen): boolean {
    return this.stack.includes(screen);
  }

  /** Shows a screen over the others. */
  show(screen: Screen): void {
    if (this.has(screen)) return;
    this.hideTop();
    this.stack.push(screen);
    this.showTop();
  }

  /** Shows only these screens, the last on top. */
  reset(...screens: Screen[]): void {
    this.hideTop();
    for (const s of this.stack.splice(0).reverse()) {
      this.left.delete(s);
      if (!screens.includes(s)) s.closed?.();
    }
    this.stack.push(...screens);
    this.showTop();
  }

  /** Closes the top screen. */
  close(): void {
    const screen = this.top;
    if (!screen) return;
    this.hideTop();
    this.left.delete(screen);
    this.stack.pop();
    screen.closed?.();
    this.showTop();
  }

  private hideTop(): void {
    const screen = this.top;
    if (!screen) return;
    const el = document.activeElement as HTMLElement | null;
    if (el && screen.el.contains(el)) {
      this.left.set(screen, el);
      el.blur();
    }
    screen.el.hidden = true;
  }

  private showTop(): void {
    const screen = this.top;
    if (screen) {
      screen.el.hidden = false;
      screen.opened?.();
      this.focusTop();
    }
    this.onChange();
  }

  /** Focuses the top screen's control (the one it was left at, or its first). */
  focusTop(): void {
    const screen = this.top;
    if (!screen) return;
    const left = this.left.get(screen);
    const el = left && shown(left) && screen.el.contains(left) ? left : (screen.first?.() ?? this.controls()[0]);
    el?.focus({ preventScroll: true });
    el?.scrollIntoView({ block: 'nearest', inline: 'nearest' });
  }

  private controls(): HTMLElement[] {
    const screen = this.top;
    return screen ? [...screen.el.querySelectorAll<HTMLElement>(CONTROLS)].filter(shown) : [];
  }

  /** A press on the top screen; false when no menu is open. */
  press(press: Press): boolean {
    const screen = this.top;
    if (!screen) return false;
    if (screen.press?.(press)) return true;
    if (press === 'up') this.move(0, -1);
    else if (press === 'down') this.move(0, 1);
    else if (press === 'left' || press === 'right') {
      const step = press === 'left' ? -1 : 1;
      if (!this.change(step)) this.move(step, 0);
    } else if (press === 'accept') this.accept();
    else if (press === 'back') {
      this.onSound('back');
      if (screen.back) screen.back();
      else this.close();
    }
    return true;
  }

  private accept(): void {
    const el = document.activeElement;
    if (!(el instanceof HTMLElement) || !this.top?.el.contains(el)) return this.focusTop();
    if (this.change(1, true)) return;
    if (el instanceof HTMLInputElement && el.type !== 'checkbox') return this.move(0, 1);
    this.onSound('accept');
    el.click();
  }

  /** Changes the focused control's value (-1 less, 1 more); false when it has none. */
  private change(step: number, pressed = false): boolean {
    const el = document.activeElement;
    if (el instanceof HTMLSelectElement) {
      el.selectedIndex = (el.selectedIndex + step + el.options.length) % el.options.length;
      el.dispatchEvent(new Event('change'));
    } else if (el instanceof HTMLInputElement && el.type === 'range' && !pressed) {
      if (step > 0) el.stepUp();
      else el.stepDown();
      el.dispatchEvent(new Event('input'));
    } else if (el instanceof HTMLInputElement && el.type === 'checkbox' && !pressed) {
      el.click();
    } else return false;
    this.onSound('move');
    return true;
  }

  /* to the nearest control that way, by where they are on the screen */
  private move(dx: number, dy: number): void {
    const list = this.controls();
    const from = document.activeElement as HTMLElement | null;
    if (!from || !list.includes(from)) return this.focusTop();
    const next = nearest(from, list, dx, dy) ?? (this.top?.wrap && dy ? list[dy > 0 ? 0 : list.length - 1] : null);
    if (!next || next === from) return;
    next.focus({ preventScroll: true });
    next.scrollIntoView({ block: 'nearest', inline: 'nearest' });
    this.onSound('move');
  }
}

function shown(el: HTMLElement): boolean {
  return !(el as HTMLButtonElement).disabled && el.tabIndex >= 0 && el.getClientRects().length > 0;
}

/** The nearest of the elements in a direction; one to the side of it counts as further away. */
export function nearest(from: HTMLElement, list: HTMLElement[], dx: number, dy: number): HTMLElement | null {
  const a = from.getBoundingClientRect();
  let best: HTMLElement | null = null;
  let bestScore = Infinity;
  for (const el of list) {
    if (el === from) continue;
    const b = el.getBoundingClientRect();
    /* along: from edge to edge; across: nothing while the two overlap */
    const along = dx ? (dx > 0 ? b.left - a.left : a.right - b.right) : dy > 0 ? b.top - a.top : a.bottom - b.bottom;
    const past = dx ? (dx > 0 ? b.left >= a.right - 4 : b.right <= a.left + 4) : dy > 0 ? b.top >= a.bottom - 4 : b.bottom <= a.top + 4;
    if (!past || along <= 0) continue;
    const gap = dx ? Math.max(0, b.top - a.bottom, a.top - b.bottom) : Math.max(0, b.left - a.right, a.left - b.right);
    const centre = dx ? Math.abs((b.top + b.bottom - a.top - a.bottom) / 2) : Math.abs((b.left + b.right - a.left - a.right) / 2);
    const score = along + gap * 4 + centre * 0.05;
    if (score < bestScore) {
      bestScore = score;
      best = el;
    }
  }
  return best;
}

const KEYS: Record<string, Press> = {
  ArrowUp: 'up', ArrowDown: 'down', ArrowLeft: 'left', ArrowRight: 'right', Enter: 'accept', NumpadEnter: 'accept', Space: 'accept',
  Escape: 'back', Backspace: 'back', KeyQ: 'prev', PageUp: 'prev', KeyE: 'next', PageDown: 'next', Tab: 'view', Delete: 'other',
};

/** What a key does in a menu (null: nothing). While a name is typed, only moving on and leaving. */
export function keyPress(event: KeyboardEvent): Press | null {
  const press = KEYS[event.code] ?? null;
  const typing = event.target instanceof HTMLInputElement && event.target.type === 'text';
  return typing && !['ArrowUp', 'ArrowDown', 'Enter', 'NumpadEnter', 'Escape', 'Tab'].includes(event.code) ? null : press;
}
