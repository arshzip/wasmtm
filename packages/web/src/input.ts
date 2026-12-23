/*
 * Driving: the keyboard (and the mouse as a wheel) or a gamepad, as one
 * tick's input; and the window's own manners: fullscreen with the first input,
 * a resting cursor that hides.
 */
import { padDrive } from './pad';
import type { Action, SettingsStore } from './settings';
import type { TouchDrive } from './touch';

const CURSOR_HIDE_MS = 1500;

export interface DriveInput {
  accelerate: boolean;
  brake: boolean;
  steer: number; // -65536 .. 65536
  source: string;
}

export const NO_INPUT: DriveInput = { accelerate: false, brake: false, steer: 0, source: 'menu' };

export class Driver {
  private readonly down = new Set<string>();
  mouseSteering = false;
  /** the fingers on the touch controls, where there are some */
  touch: (() => TouchDrive) | null = null;
  private mouseX = 0; // -1 .. 1 across the window

  constructor(private readonly settings: SettingsStore) {
    window.addEventListener('keyup', (event) => this.down.delete(event.code));
    window.addEventListener('blur', () => this.release());
    window.addEventListener('mousemove', (event) => {
      this.mouseX = (event.clientX / Math.max(1, window.innerWidth)) * 2 - 1;
    });
  }

  press(code: string): void {
    this.down.add(code);
  }

  /** No key counts as held any more (a menu opened, the window lost the focus). */
  release(): void {
    this.down.clear();
  }

  private held(action: Action): boolean {
    return this.settings.values.keys[action].some((code) => this.down.has(code));
  }

  read(): DriveInput {
    const pad = padDrive(this.settings.values);
    if (pad) return { ...pad, source: `gamepad ${pad.id.slice(0, 24)}` };
    const left = this.held('left');
    const right = this.held('right');
    let steer = left === right ? 0 : left ? -65536 : 65536;
    let source = 'keyboard';
    if (this.mouseSteering && !left && !right) {
      const dead = 0.04;
      const m = Math.abs(this.mouseX) < dead ? 0 : (this.mouseX - Math.sign(this.mouseX) * dead) / (1 - dead);
      steer = Math.round(Math.max(-1, Math.min(1, m)) * 65536);
      source = 'keyboard + mouse steering';
    }
    const finger = this.touch?.();
    if (finger && (finger.accelerate || finger.brake || finger.steer !== 0)) {
      if (steer === 0) steer = finger.steer * 65536;
      return { accelerate: this.held('accelerate') || finger.accelerate, brake: this.held('brake') || finger.brake, steer, source: 'touch' };
    }
    return { accelerate: this.held('accelerate'), brake: this.held('brake'), steer, source };
  }
}

/**
 * Fullscreen, with Esc the game's own key: the browser would leave fullscreen
 * with it, where the menus go back. Chrome and Edge give it up (it then leaves
 * fullscreen when held); elsewhere Backspace goes back.
 */
export async function enterFullscreen(): Promise<void> {
  try {
    await document.documentElement.requestFullscreen({ navigationUI: 'hide' });
    await (navigator as Navigator & { keyboard?: { lock?(keys: string[]): Promise<void> } }).keyboard?.lock?.(['Escape']);
  } catch {
    /* not allowed now, or not to be had here */
  }
  /* a phone turned sideways stays so (Android; iOS has no lock) */
  try {
    if (matchMedia('(pointer: coarse)').matches) await (screen.orientation as ScreenOrientation & { lock?(o: string): Promise<void> }).lock?.('landscape');
  } catch {
    /* not allowed now, or not to be had here */
  }
}

/** Fullscreen with the first input (browsers allow it only from one), and the cursor. */
export function windowManners(): void {
  /* once, so leaving it with Esc sticks; not from what a click is for */
  let asked = false;
  const goFullscreen = (event: Event) => {
    if (asked || document.fullscreenElement || !document.documentElement.requestFullscreen) return;
    if (event instanceof KeyboardEvent && event.code === 'Escape') return;
    if (event.target instanceof Element && event.target.closest('select, a, input, label, #home-fullscreen, #loading')) return;
    asked = true;
    void enterFullscreen();
  };
  window.addEventListener('keydown', goFullscreen);
  window.addEventListener('pointerdown', goFullscreen);

  let timer = 0;
  const showCursor = () => {
    document.body.classList.remove('cursor-hidden');
    clearTimeout(timer);
    timer = window.setTimeout(() => document.body.classList.add('cursor-hidden'), CURSOR_HIDE_MS);
  };
  window.addEventListener('pointermove', showCursor);
  window.addEventListener('pointerdown', showCursor);
  document.body.classList.add('cursor-hidden');
}
