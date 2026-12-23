/*
 * Driving on a touch screen: a steering pad on the left (a finger on its left
 * or right half; sliding across changes side), the pedals on the right (brake,
 * gas; both at once with two fingers) and a button back to the checkpoint.
 * Shown only while the player's last input was a touch: a key or a pad's
 * button puts them away (body.touch, ui.ts).
 */

export interface TouchDrive {
  accelerate: boolean;
  brake: boolean;
  steer: number; // -1, 0, 1
}

/** Fingers on one zone, each on the side it is now: -1 the left half, 1 the right. */
class Zone {
  private readonly fingers = new Map<number, number>();

  constructor(readonly el: HTMLElement, onChange: () => void) {
    const side = (event: PointerEvent) => {
      const box = el.getBoundingClientRect();
      return event.clientX < box.left + box.width / 2 ? -1 : 1;
    };
    el.addEventListener('pointerdown', (event) => {
      event.preventDefault();
      el.setPointerCapture(event.pointerId);
      this.fingers.set(event.pointerId, side(event));
      onChange();
    });
    el.addEventListener('pointermove', (event) => {
      if (!this.fingers.has(event.pointerId)) return;
      const now = side(event);
      if (now === this.fingers.get(event.pointerId)) return;
      this.fingers.set(event.pointerId, now);
      onChange();
    });
    for (const type of ['pointerup', 'pointercancel', 'lostpointercapture'] as const) {
      el.addEventListener(type, (event) => {
        if (this.fingers.delete(event.pointerId)) onChange();
      });
    }
    /* no long-press menu, no text picked */
    el.addEventListener('contextmenu', (event) => event.preventDefault());
  }

  has(side: number): boolean {
    for (const s of this.fingers.values()) if (s === side) return true;
    return false;
  }

  release(): void {
    this.fingers.clear();
  }
}

export class TouchControls {
  readonly el = document.getElementById('touch') as HTMLDivElement;
  private readonly steerZone: Zone;
  private readonly pedalZone: Zone;
  private shown = false;

  constructor(onRespawn: () => void) {
    const draw = () => this.draw();
    this.steerZone = new Zone(document.getElementById('touch-steer') as HTMLElement, draw);
    this.pedalZone = new Zone(document.getElementById('touch-pedals') as HTMLElement, draw);
    const respawn = document.getElementById('touch-respawn') as HTMLButtonElement;
    respawn.addEventListener('pointerdown', (event) => {
      event.preventDefault();
      onRespawn();
    });
  }

  /** What the fingers hold now (nothing while put away). */
  read(): TouchDrive {
    if (!this.shown) return { accelerate: false, brake: false, steer: 0 };
    const left = this.steerZone.has(-1);
    const right = this.steerZone.has(1);
    return { accelerate: this.pedalZone.has(1), brake: this.pedalZone.has(-1), steer: left === right ? 0 : left ? -1 : 1 };
  }

  /** Shown in a race when the last input was a touch; put away, every finger lets go. */
  show(on: boolean): void {
    if (on === this.shown) return;
    this.shown = on;
    this.el.hidden = !on;
    if (!on) {
      this.steerZone.release();
      this.pedalZone.release();
      this.draw();
    }
  }

  private draw(): void {
    const d = this.read();
    this.el.querySelector('[data-side="left"]')?.classList.toggle('on', d.steer < 0);
    this.el.querySelector('[data-side="right"]')?.classList.toggle('on', d.steer > 0);
    document.getElementById('touch-gas')?.classList.toggle('on', d.accelerate);
    document.getElementById('touch-brake')?.classList.toggle('on', d.brake);
  }
}

/** A phone or a small tablet: a finger for a pointer, a small screen. */
export const isPhone = (): boolean => matchMedia('(pointer: coarse)').matches && Math.min(screen.width, screen.height) <= 600;
