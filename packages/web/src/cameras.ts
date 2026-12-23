/*
 * The cameras: the chase camera of the race, the game's trackside cameras
 * (the end screen's replay and the title), the one that waits at the finish,
 * the flight over a map before its first race, and a turn around the car.
 */
import * as THREE from 'three';

import type { TmufModule } from './engine';
import type { Motion } from './motion';

/* Chase camera, in metres (1 map unit = 1 m). "behind" is measured from the
   car's centre: 4.5 m behind the ~4.5 m long car body plus half its length. */
const CHASE = {
  behind: 6.75,
  above: 2.2,
  lookAhead: 3,
  lookAbove: 1,
  /* the camera keeps its distance and turns after the car: time constants
     (ms) of its heading and of its up direction */
  headingLagMs: 110,
  upLagMs: 260,
  /* closest the camera gets to the car when the ground probe pulls it in */
  minBehind: 2.5,
};

/** How much of a segment is free (1: all of it), from the map's collision. */
export function segmentCast(module: TmufModule, track: number, from: THREE.Vector3, by: THREE.Vector3): number {
  return module.ccall(
    'tmuf_web_segment_cast',
    'number',
    ['number', 'number', 'number', 'number', 'number', 'number', 'number'],
    [track, from.x, from.y, from.z, by.x, by.y, by.z],
  );
}

const ease = (t: number) => t * t * (3 - 2 * t);
const Y = new THREE.Vector3(0, 1, 0);

/*
 * The flight: where the race goes (from a run driven ahead of time), seen
 * from high above, then flown along to the finish, then down behind the car.
 */
export interface Flight {
  /* the run's way, a point every FLIGHT_STEP ticks; just the start without one */
  path: THREE.Vector3[];
  centre: THREE.Vector3;
  radius: number;
}
export const FLIGHT_STEP = 25;
/* alone: the last shot by itself, where no run shows the way */
const SHOTS = { over: 2600, along: 2800, down: 1700, alone: 3200 };

export function planFlight(path: THREE.Vector3[]): Flight {
  const box = new THREE.Box3().setFromPoints(path);
  const size = box.getSize(new THREE.Vector3());
  return { path, centre: box.getCenter(new THREE.Vector3()), radius: Math.max(40, Math.hypot(size.x, size.z) / 2) };
}

export class Cameras {
  private readonly goal = new THREE.Vector3();
  private readonly look = new THREE.Vector3();
  private readonly tmp = new THREE.Vector3();
  private readonly side = new THREE.Vector3();
  private readonly headingGoal = new THREE.Vector3();
  private readonly heading = new THREE.Vector3(0, 0, 1);
  private readonly up = new THREE.Vector3(0, 1, 0);
  private readonly trackside = new THREE.Vector3();
  private placed = false;

  constructor(private readonly module: TmufModule, private readonly camera: THREE.PerspectiveCamera, private readonly car: Motion) {}

  /** The camera stays where it is and watches the car roll on, as the game's at the finish. */
  watch(): void {
    this.camera.up.copy(Y);
    this.camera.lookAt(this.look.copy(this.car.pos).addScaledVector(this.car.up, 0.6));
  }

  /**
   * The race's camera: a fixed distance behind the car along a heading that
   * turns after the car's (so it swings in turns and never falls behind at
   * speed), its up direction following the car's more slowly.
   */
  chase(track: number, speed: number, snap: boolean, dtMs: number): void {
    const { car, camera, heading, up, headingGoal } = this;
    headingGoal.copy(car.forward);
    /* going fast, look where the car goes rather than where it points (slides) */
    if (speed > 15) {
      const v = this.tmp.copy(car.velocity).normalize();
      if (v.dot(car.forward) > 0.3) headingGoal.lerp(v, 0.35).normalize();
    }
    if (snap) {
      heading.copy(headingGoal);
      up.copy(car.up);
    } else {
      heading.lerp(headingGoal, 1 - Math.exp(-dtMs / CHASE.headingLagMs)).normalize();
      up.lerp(car.up, 1 - Math.exp(-dtMs / CHASE.upLagMs)).normalize();
    }
    this.look.copy(car.pos).addScaledVector(heading, CHASE.lookAhead).addScaledVector(up, CHASE.lookAbove);
    /* the ground probe: keep the camera in front of walls and the ground
       between it and the car */
    const pivot = this.tmp.copy(car.pos).addScaledVector(up, CHASE.above);
    const back = this.side.copy(heading).multiplyScalar(-CHASE.behind);
    const free = segmentCast(this.module, track, pivot, back);
    this.goal.copy(pivot).addScaledVector(back, free < 1 ? Math.max(CHASE.minBehind / CHASE.behind, free * 0.9) : 1);
    camera.position.copy(this.goal);
    camera.up.copy(up);
    camera.lookAt(this.look);
  }

  /** The next trackside camera is a new one. */
  cut(): void {
    this.placed = false;
  }

  /**
   * The replay's cameras: like the game's, fixed points beside the track
   * ahead of the car that it drives past; a new one when it is far past or
   * out of sight.
   */
  beside(track: number, speed: number, snap: boolean): void {
    const { car, camera, trackside } = this;
    const toCar = this.tmp.copy(car.pos).sub(trackside);
    const far = toCar.length() > 60;
    const past = toCar.dot(car.velocity) > 0 && toCar.length() > 25;
    if (snap || !this.placed || far || past) {
      const ahead = speed > 3 ? this.goal.copy(car.velocity).normalize() : this.goal.copy(car.forward);
      const side = this.side.crossVectors(ahead, car.up).normalize();
      const sign = Math.random() < 0.5 ? -1 : 1;
      const offset = new THREE.Vector3()
        .addScaledVector(ahead, THREE.MathUtils.clamp(speed * 1.4, 12, 45))
        .addScaledVector(side, sign * (6 + Math.random() * 8))
        .addScaledVector(car.up, 1.5 + Math.random() * 3);
      /* not inside a wall: stop short of whatever is between the car and the spot */
      const from = this.tmp.copy(car.pos);
      from.y += 1;
      const free = segmentCast(this.module, track, from, offset);
      trackside.copy(car.pos).add(offset.multiplyScalar(free < 1 ? Math.max(0.3, free * 0.85) : 1));
      trackside.y += free < 1 ? 1 : 0;
      this.placed = true;
    }
    camera.position.copy(trackside);
    camera.up.copy(Y);
    camera.lookAt(this.look.copy(car.pos).addScaledVector(car.up, 0.5));
  }

  /* how the turn around the car goes: how high, and over which angles where not all are free */
  private orbit = { track: -1, at: new THREE.Vector3(), above: 0.9, from: 0, over: Infinity };

  /*
   * Always the same distance away, and never behind a wall: above the start's
   * boards and lamps if the whole circle is free there, else lower. Where no
   * height is, back and forth over the widest free part.
   */
  private planOrbit(track: number): void {
    const { car } = this;
    const from = new THREE.Vector3().copy(car.pos).addScaledVector(car.up, 0.8);
    const by = new THREE.Vector3();
    const steps = 48;
    let best = { above: 0.9, from: 0, over: 0 };
    for (const above of [2.5, 3.1, 1.7, 0.9]) {
      const free = Array.from({ length: steps }, (_, i) => segmentCast(this.module, track, from, this.place((i / steps) * Math.PI * 2, above, by).multiplyScalar(1.12)) >= 1);
      let run = 0;
      let widest = [0, 0];
      for (let i = 0; i < steps * 2; i++) {
        run = free[i % steps] ? run + 1 : 0;
        if (run > widest[1]) widest = [i - run + 1, run];
        if (run >= steps) break;
      }
      if (widest[1] >= steps) {
        best = { above, from: 0, over: Infinity };
        break;
      }
      if (widest[1] > best.over) best = { above, from: widest[0], over: widest[1] };
    }
    if (best.over !== Infinity) best = { above: best.above, from: (best.from / steps) * Math.PI * 2, over: (Math.max(0, best.over - 1) / steps) * Math.PI * 2 };
    this.orbit = { track, at: car.pos.clone(), ...best };
  }

  /* from the car to the camera */
  private place(angle: number, above: number, out: THREE.Vector3): THREE.Vector3 {
    const { car } = this;
    const flat = Math.sqrt(5.7 ** 2 - above ** 2);
    return out.copy(car.right).multiplyScalar(Math.cos(angle) * flat).addScaledVector(car.forward, Math.sin(angle) * flat).addScaledVector(car.up, above);
  }

  /** Slowly around the standing car (the cars' screen), which sits left of the list. */
  around(track: number, now: number): void {
    const { car, camera } = this;
    if (this.orbit.track !== track || this.orbit.at.distanceToSquared(car.pos) > 1) this.planOrbit(track);
    const { above, from, over } = this.orbit;
    const t = now / 5200;
    const a = over === Infinity ? t : from + over * (0.5 - 0.5 * Math.cos(t / Math.max(0.3, over / Math.PI)));
    camera.position.copy(car.pos).addScaledVector(car.up, 0.8).add(this.place(a, above, this.side));
    camera.up.copy(car.up);
    camera.lookAt(this.look.copy(car.pos).addScaledVector(car.up, 0.45));
    /* a little to the side: the list covers the right of the picture */
    camera.lookAt(this.look.add(this.tmp.set(1, 0, 0).applyQuaternion(camera.quaternion).multiplyScalar(0.95)));
  }

  /**
   * A film's opening (main.ts filmRun): from high behind the standing car down
   * to the chase camera's place, t from 0 to 1.
   */
  swoop(track: number, t: number): void {
    const { camera, car } = this;
    this.chase(track, 0, true, 0);
    const k = ease(Math.min(1, Math.max(0, t)));
    const high = this.goal.copy(camera.position).addScaledVector(car.forward, -14).addScaledVector(car.right, 6).addScaledVector(Y, 16);
    const by = high.sub(camera.position).multiplyScalar(1 - k);
    const free = segmentCast(this.module, track, this.tmp.copy(camera.position), by);
    camera.position.addScaledVector(by, free < 1 ? free * 0.85 : 1);
    camera.up.copy(Y).lerp(car.up, k).normalize();
    camera.lookAt(this.look);
  }

  /** The flight over a map, `ms` into it; false once it is over. */
  fly(track: number, flight: Flight, ms: number): boolean {
    const { camera } = this;
    const { path, centre, radius } = flight;
    const short = path.length < 8;
    camera.up.copy(Y);
    if (!short && ms < SHOTS.over) {
      const t = ms / SHOTS.over;
      const a = Math.atan2(path[0].x - centre.x, path[0].z - centre.z) + 0.5 - t * 0.7;
      const far = radius * (1.5 - 0.25 * ease(t));
      camera.position.set(centre.x + Math.sin(a) * far, centre.y + 25 + radius * (0.85 - 0.15 * t), centre.z + Math.cos(a) * far);
      camera.lookAt(centre);
      return true;
    }
    if (!short && ms < SHOTS.over + SHOTS.along) {
      /* along the last stretch, a little above the cars' way, ending at the line */
      const t = ease((ms - SHOTS.over) / SHOTS.along);
      const length = Math.min(path.length - 1, 18);
      const at = path.length - 1 - length + t * (length - 2);
      along(path, at, this.goal);
      along(path, at + 4, this.look);
      const lift = this.side.set(0, 9 - 4 * t, 0);
      const free = segmentCast(this.module, track, this.tmp.copy(this.goal).addScaledVector(Y, 1), lift);
      camera.position.copy(this.goal).addScaledVector(lift, free < 1 ? Math.max(0.2, free * 0.8) : 1);
      camera.position.y += 1;
      camera.lookAt(this.look.addScaledVector(Y, 1));
      return true;
    }
    const down = ms - (short ? 0 : SHOTS.over + SHOTS.along);
    const lasts = short ? SHOTS.alone : SHOTS.down;
    if (down >= lasts) return false;
    /* down to where the race's camera stands */
    this.chase(track, 0, true, 0);
    const t = ease(Math.min(1, down / lasts));
    const { car } = this;
    const high = this.goal.copy(camera.position).addScaledVector(car.forward, -7).addScaledVector(car.right, 5).addScaledVector(Y, 6);
    const by = high.sub(camera.position).multiplyScalar(1 - t);
    const free = segmentCast(this.module, track, this.tmp.copy(camera.position), by);
    camera.position.addScaledVector(by, free < 1 ? free * 0.85 : 1);
    camera.up.copy(Y).lerp(car.up, t).normalize();
    camera.lookAt(this.look);
    return true;
  }
}

/* a point of the path between its points, rounded */
function along(path: THREE.Vector3[], at: number, out: THREE.Vector3): THREE.Vector3 {
  const i = Math.max(0, Math.min(path.length - 1, Math.floor(at)));
  const p = (k: number) => path[Math.max(0, Math.min(path.length - 1, k))];
  const t = Math.min(1, Math.max(0, at - i));
  const [a, b, c, d] = [p(i - 1), p(i), p(i + 1), p(i + 2)];
  const f = (k: 'x' | 'y' | 'z') =>
    0.5 * (2 * b[k] + (c[k] - a[k]) * t + (2 * a[k] - 5 * b[k] + 4 * c[k] - d[k]) * t * t + (3 * b[k] - a[k] - 3 * c[k] + d[k]) * t * t * t);
  return out.set(f('x'), f('y'), f('z'));
}
