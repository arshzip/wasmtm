/*
 * The car between two ticks. The physics moves in steps of 10 ms and the
 * screen does not: at 60 Hz a frame holds one step or two, at 144 Hz one or
 * none, and drawing the last step moved the world by uneven jumps (1.1 m or
 * 2.2 m at 400 km/h). Drawn instead is a blend of the last two steps, by how
 * far the clock is into the next one: up to a step late, but even. Only what
 * is drawn: the race, the sounds and the records use the steps themselves.
 */
import * as THREE from 'three';

/* the wheels' spin angle comes back to 0 after 256 turns (the library's WHEEL_SPIN_PERIOD) */
const SPIN_PERIOD = 512 * Math.PI;
const WHEEL_FLOATS = 4;
const SPIN = 1;

class Sample {
  readonly pos = new THREE.Vector3();
  readonly rotation = new THREE.Quaternion();
  readonly velocity = new THREE.Vector3();
  wheels = new Float32Array(0);

  copy(o: Sample): void {
    this.pos.copy(o.pos);
    this.rotation.copy(o.rotation);
    this.velocity.copy(o.velocity);
    if (this.wheels.length !== o.wheels.length) this.wheels = new Float32Array(o.wheels.length);
    this.wheels.set(o.wheels);
  }
}

const right = new THREE.Vector3();
const up = new THREE.Vector3();
const forward = new THREE.Vector3();
const basis = new THREE.Matrix4();

export class Motion {
  private before = new Sample();
  private last = new Sample();
  /* what is drawn */
  readonly pos = new THREE.Vector3();
  readonly rotation = new THREE.Quaternion();
  readonly forward = new THREE.Vector3(0, 0, 1);
  readonly up = new THREE.Vector3(0, 1, 0);
  readonly right = new THREE.Vector3(1, 0, 0);
  readonly velocity = new THREE.Vector3();
  /** The wheels as tmuf_web_get_wheels gives them (the count, then four floats each). */
  wheels = new Float32Array(0);

  /**
   * The state after a tick (tmuf_web_get_state, tmuf_web_get_wheels). With
   * `jump` the car was put there (a restart, a respawn): nothing in between.
   * So it is taken when the car moved further than it can drive in a tick.
   */
  push(state: Float32Array, wheels: Float32Array, jump = false): void {
    [this.before, this.last] = [this.last, this.before];
    const s = this.last;
    s.pos.set(state[0], state[1], state[2]);
    forward.set(state[3], state[4], state[5]);
    up.set(state[6], state[7], state[8]);
    right.crossVectors(up, forward).normalize();
    s.rotation.setFromRotationMatrix(basis.makeBasis(right, up, forward));
    s.velocity.set(state[9], state[10], state[11]);
    if (s.wheels.length !== wheels.length) s.wheels = new Float32Array(wheels.length);
    s.wheels.set(wheels);
    const reach = 1 + 0.03 * Math.max(s.velocity.length(), this.before.velocity.length());
    if (jump || s.pos.distanceTo(this.before.pos) > reach) this.before.copy(s);
  }

  /** Sets what is drawn: `t` of the way (0..1) from the tick before to the last. */
  show(t: number): void {
    const a = this.before;
    const b = this.last;
    const k = Math.min(1, Math.max(0, t));
    this.pos.lerpVectors(a.pos, b.pos, k);
    this.rotation.slerpQuaternions(a.rotation, b.rotation, k);
    this.velocity.lerpVectors(a.velocity, b.velocity, k);
    this.right.set(1, 0, 0).applyQuaternion(this.rotation);
    this.up.set(0, 1, 0).applyQuaternion(this.rotation);
    this.forward.set(0, 0, 1).applyQuaternion(this.rotation);
    if (this.wheels.length !== b.wheels.length) this.wheels = new Float32Array(b.wheels.length);
    if (b.wheels.length) this.wheels[0] = b.wheels[0];
    for (let i = 1; i < b.wheels.length; i++) {
      let from = a.wheels[i] ?? b.wheels[i];
      if ((i - 1) % WHEEL_FLOATS === SPIN) {
        const d = b.wheels[i] - from;
        if (d > SPIN_PERIOD / 2) from += SPIN_PERIOD;
        else if (d < -SPIN_PERIOD / 2) from -= SPIN_PERIOD;
      }
      this.wheels[i] = from + (b.wheels[i] - from) * k;
    }
  }
}
