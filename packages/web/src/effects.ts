/*
 * What the tyres leave behind: skid marks on the ground and smoke or dust in
 * the air, while a wheel touching the ground slips (the physics' per-wheel
 * contact, surface and slip flags, tmuf_web_get_audio). Each is one draw:
 * the marks a ring of quads whose oldest fade out before they are reused,
 * the puffs a pool of camera-facing sprites. Both are tinted by the surface
 * (rubber on the road, earth on dirt, ...) and by the mood's light, so the
 * smoke does not glow at night.
 */
import * as THREE from 'three';

/* EPlugSurfaceMaterialId (tmuf_physics state.h has the ones the car treats
   specially; the rest in the game's order) grouped by what a slipping tyre
   leaves on them */
type Surface = 'road' | 'dirt' | 'sand' | 'grass' | 'snow' | 'ice' | 'none';
const SURFACES: Record<number, Surface> = {
  2: 'grass',
  3: 'ice',
  5: 'sand',
  6: 'dirt',
  8: 'dirt',
  12: 'dirt',
  13: 'none', // water
  17: 'dirt',
  20: 'grass',
  21: 'snow',
};
const surfaceOf = (material: number): Surface => SURFACES[material] ?? 'road';

interface Look {
  mark: [number, number, number, number]; // rgb, alpha
  puff: [number, number, number, number] | null; // rgb, alpha (null: none)
  puffRate: number; // per second per wheel at full slip
  puffSize: number; // m at the end of its life
}
const LOOKS: Record<Surface, Look> = {
  road: { mark: [0.035, 0.035, 0.04, 0.55], puff: [0.86, 0.86, 0.88, 0.22], puffRate: 26, puffSize: 2.6 },
  dirt: { mark: [0.08, 0.055, 0.035, 0.45], puff: [0.66, 0.56, 0.45, 0.38], puffRate: 34, puffSize: 3.2 },
  sand: { mark: [0.42, 0.33, 0.2, 0.45], puff: [0.82, 0.7, 0.52, 0.4], puffRate: 34, puffSize: 3.2 },
  grass: { mark: [0.06, 0.07, 0.03, 0.5], puff: [0.45, 0.42, 0.3, 0.2], puffRate: 12, puffSize: 1.8 },
  snow: { mark: [0.55, 0.58, 0.62, 0.45], puff: [0.95, 0.97, 1.0, 0.45], puffRate: 30, puffSize: 2.6 },
  ice: { mark: [0.7, 0.75, 0.8, 0.25], puff: [0.92, 0.95, 1.0, 0.18], puffRate: 10, puffSize: 1.6 },
  none: { mark: [0, 0, 0, 0], puff: null, puffRate: 0, puffSize: 0 },
};

export interface WheelContact {
  /** the wheel's ground point (world) and the ground's normal */
  ground: THREE.Vector3;
  normal: THREE.Vector3;
  /** across the tyre (world, unit) */
  across: THREE.Vector3;
  touching: boolean;
  slipping: boolean;
  material: number;
}

/* ---- skid marks ---- */

const MARK_SEGMENTS = 3000;
const MARK_STEP = 0.3; // m between a mark's points
const MARK_HALF_WIDTH = 0.16;

const markVertex = /* glsl */ `
  attribute vec4 tint;
  attribute float segment;
  uniform float head;
  uniform float capacity;
  varying vec4 vTint;
  varying float vSide;
  void main() {
    /* the oldest tenth of the ring fades out before it is written over */
    float age = mod(head - segment + capacity, capacity) / capacity;
    vTint = vec4(tint.rgb, tint.a * (1.0 - smoothstep(0.85, 1.0, age)));
    vSide = float(gl_VertexID % 2) * 2.0 - 1.0;
    gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
  }
`;

const markFragment = /* glsl */ `
  uniform vec3 light;
  varying vec4 vTint;
  varying float vSide;
  void main() {
    /* soft edges across the tyre */
    float edge = 1.0 - smoothstep(0.55, 1.0, abs(vSide));
    float a = vTint.a * edge;
    if (a < 0.004) discard;
    gl_FragColor = vec4(vTint.rgb * light, a);
    #include <colorspace_fragment>
  }
`;

class SkidMarks {
  readonly mesh: THREE.Mesh;
  private readonly positions: THREE.BufferAttribute;
  private readonly tints: THREE.BufferAttribute;
  private readonly material: THREE.ShaderMaterial;
  private head = 0;
  /* per wheel: the last point's two edges, or null when the mark broke off */
  private readonly last: ({ left: THREE.Vector3; right: THREE.Vector3; centre: THREE.Vector3 } | null)[] = [];
  private dirtyFrom = Infinity;
  private dirtyTo = -1;

  constructor(light: THREE.Color) {
    const geometry = new THREE.BufferGeometry();
    this.positions = new THREE.BufferAttribute(new Float32Array(MARK_SEGMENTS * 4 * 3), 3);
    this.positions.setUsage(THREE.DynamicDrawUsage);
    this.tints = new THREE.BufferAttribute(new Float32Array(MARK_SEGMENTS * 4 * 4), 4);
    this.tints.setUsage(THREE.DynamicDrawUsage);
    const segment = new Float32Array(MARK_SEGMENTS * 4);
    const index = new Uint32Array(MARK_SEGMENTS * 6);
    for (let i = 0; i < MARK_SEGMENTS; i++) {
      segment.fill(i, i * 4, i * 4 + 4);
      const v = i * 4;
      /* vertices: 0 previous left, 1 previous right, 2 left, 3 right */
      index.set([v, v + 1, v + 2, v + 2, v + 1, v + 3], i * 6);
    }
    geometry.setAttribute('position', this.positions);
    geometry.setAttribute('tint', this.tints);
    geometry.setAttribute('segment', new THREE.BufferAttribute(segment, 1));
    geometry.setIndex(new THREE.BufferAttribute(index, 1));
    this.material = new THREE.ShaderMaterial({
      uniforms: { head: { value: 0 }, capacity: { value: MARK_SEGMENTS }, light: { value: light } },
      vertexShader: markVertex,
      fragmentShader: markFragment,
      transparent: true,
      depthWrite: false,
      polygonOffset: true,
      polygonOffsetFactor: -2,
      polygonOffsetUnits: -2,
    });
    this.mesh = new THREE.Mesh(geometry, this.material);
    this.mesh.frustumCulled = false;
    this.mesh.renderOrder = 0.5;
    this.mesh.name = 'skid-marks';
  }

  update(wheel: number, contact: WheelContact): void {
    const look = LOOKS[surfaceOf(contact.material)];
    if (!contact.touching || !contact.slipping || look.mark[3] === 0) {
      this.last[wheel] = null;
      return;
    }
    const centre = contact.ground;
    const previous = this.last[wheel];
    if (previous && previous.centre.distanceToSquared(centre) < MARK_STEP * MARK_STEP) return;
    const lift = 0.015;
    const left = centre.clone().addScaledVector(contact.across, -MARK_HALF_WIDTH).addScaledVector(contact.normal, lift);
    const right = centre.clone().addScaledVector(contact.across, MARK_HALF_WIDTH).addScaledVector(contact.normal, lift);
    /* a jump of more than a few steps (respawn, a gap) starts a new mark */
    if (previous && previous.centre.distanceToSquared(centre) < 9) {
      const i = this.head;
      const p = this.positions.array as Float32Array;
      p.set([previous.left.x, previous.left.y, previous.left.z, previous.right.x, previous.right.y, previous.right.z,
        left.x, left.y, left.z, right.x, right.y, right.z], i * 12);
      const t = this.tints.array as Float32Array;
      for (let k = 0; k < 4; k++) t.set(look.mark, i * 16 + k * 4);
      this.dirtyFrom = Math.min(this.dirtyFrom, i);
      this.dirtyTo = Math.max(this.dirtyTo, i);
      this.head = (i + 1) % MARK_SEGMENTS;
      /* wrapped: upload what was written before the wrap now */
      if (this.head === 0) this.flush();
    }
    this.last[wheel] = { left, right, centre: centre.clone() };
  }

  /** uploads the segments written this frame (only those) */
  flush(): void {
    this.material.uniforms.head.value = this.head;
    if (this.dirtyTo < 0) return;
    const n = this.dirtyTo - this.dirtyFrom + 1;
    this.positions.clearUpdateRanges();
    this.positions.addUpdateRange(this.dirtyFrom * 12, n * 12);
    this.positions.needsUpdate = true;
    this.tints.clearUpdateRanges();
    this.tints.addUpdateRange(this.dirtyFrom * 16, n * 16);
    this.tints.needsUpdate = true;
    this.dirtyFrom = Infinity;
    this.dirtyTo = -1;
  }

  clear(): void {
    (this.tints.array as Float32Array).fill(0);
    this.tints.clearUpdateRanges();
    this.tints.needsUpdate = true;
    this.last.length = 0;
    this.head = 0;
    this.dirtyFrom = Infinity;
    this.dirtyTo = -1;
  }

  dispose(): void {
    this.mesh.geometry.dispose();
    this.material.dispose();
  }
}

/* ---- smoke and dust ---- */

const PUFFS = 320;

const puffVertex = /* glsl */ `
  attribute vec4 place; // xyz, size
  attribute vec4 tint;  // rgb, alpha
  attribute float spin;
  varying vec2 vUv;
  varying vec4 vTint;
  void main() {
    vUv = position.xy + 0.5;
    vTint = tint;
    vec4 view = viewMatrix * vec4(place.xyz, 1.0);
    float c = cos(spin), s = sin(spin);
    view.xy += mat2(c, s, -s, c) * position.xy * place.w;
    gl_Position = projectionMatrix * view;
  }
`;

const puffFragment = /* glsl */ `
  uniform sampler2D map;
  uniform vec3 light;
  varying vec2 vUv;
  varying vec4 vTint;
  void main() {
    float a = texture2D(map, vUv).r * vTint.a;
    if (a < 0.003) discard;
    gl_FragColor = vec4(vTint.rgb * light, a);
    #include <colorspace_fragment>
  }
`;

/* a soft, lumpy puff: a few gaussian blobs (made once, 64x64) */
function puffTexture(): THREE.DataTexture {
  const size = 64;
  const data = new Uint8Array(size * size * 4);
  let seed = 7;
  const random = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
  const blobs = Array.from({ length: 7 }, () => ({
    x: 0.5 + (random() - 0.5) * 0.35,
    y: 0.5 + (random() - 0.5) * 0.35,
    r: 0.14 + random() * 0.12,
    w: 0.5 + random() * 0.5,
  }));
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const u = (x + 0.5) / size;
      const v = (y + 0.5) / size;
      let d = 0;
      for (const b of blobs) d += b.w * Math.exp(-((u - b.x) ** 2 + (v - b.y) ** 2) / (2 * b.r * b.r));
      /* round: the lumps fade out well inside the quad's edge */
      const r = Math.hypot(u - 0.5, v - 0.5) * 2;
      const fade = r >= 1 ? 0 : (1 - r * r) ** 2;
      const value = Math.min(1, d * 0.6) * fade;
      const i = (y * size + x) * 4;
      data[i] = data[i + 1] = data[i + 2] = Math.round(value * 255);
      data[i + 3] = 255;
    }
  }
  const texture = new THREE.DataTexture(data, size, size, THREE.RGBAFormat);
  texture.magFilter = THREE.LinearFilter;
  texture.minFilter = THREE.LinearMipmapLinearFilter;
  texture.generateMipmaps = true;
  texture.needsUpdate = true;
  return texture;
}

interface Puff {
  alive: boolean;
  age: number;
  life: number;
  position: THREE.Vector3;
  velocity: THREE.Vector3;
  size0: number;
  size1: number;
  color: [number, number, number, number];
  spin: number;
  spinSpeed: number;
}

class TyreSmoke {
  readonly mesh: THREE.Mesh;
  private readonly geometry: THREE.InstancedBufferGeometry;
  private readonly place: THREE.InstancedBufferAttribute;
  private readonly tint: THREE.InstancedBufferAttribute;
  private readonly spin: THREE.InstancedBufferAttribute;
  private readonly material: THREE.ShaderMaterial;
  private readonly texture = puffTexture();
  private readonly puffs: Puff[] = [];
  private next = 0;
  private readonly owed: number[] = [];

  constructor(light: THREE.Color) {
    const quad = new THREE.PlaneGeometry(1, 1);
    this.geometry = new THREE.InstancedBufferGeometry();
    this.geometry.index = quad.index;
    this.geometry.setAttribute('position', quad.getAttribute('position'));
    this.place = new THREE.InstancedBufferAttribute(new Float32Array(PUFFS * 4), 4);
    this.tint = new THREE.InstancedBufferAttribute(new Float32Array(PUFFS * 4), 4);
    this.spin = new THREE.InstancedBufferAttribute(new Float32Array(PUFFS), 1);
    for (const a of [this.place, this.tint, this.spin]) a.setUsage(THREE.DynamicDrawUsage);
    this.geometry.setAttribute('place', this.place);
    this.geometry.setAttribute('tint', this.tint);
    this.geometry.setAttribute('spin', this.spin);
    this.geometry.instanceCount = 0;
    this.material = new THREE.ShaderMaterial({
      uniforms: { map: { value: this.texture }, light: { value: light } },
      vertexShader: puffVertex,
      fragmentShader: puffFragment,
      transparent: true,
      depthWrite: false,
    });
    this.mesh = new THREE.Mesh(this.geometry, this.material);
    this.mesh.frustumCulled = false;
    this.mesh.renderOrder = 1.5;
    this.mesh.name = 'tyre-smoke';
    for (let i = 0; i < PUFFS; i++) {
      this.puffs.push({
        alive: false, age: 0, life: 1, position: new THREE.Vector3(), velocity: new THREE.Vector3(),
        size0: 0, size1: 0, color: [0, 0, 0, 0], spin: 0, spinSpeed: 0,
      });
    }
  }

  emit(wheel: number, contact: WheelContact, carVelocity: THREE.Vector3, slip: number, dt: number): void {
    const look = LOOKS[surfaceOf(contact.material)];
    if (!contact.touching || !contact.slipping || !look.puff) {
      this.owed[wheel] = 0;
      return;
    }
    let owed = (this.owed[wheel] ?? Math.random()) + look.puffRate * slip * dt;
    while (owed >= 1) {
      owed -= 1;
      const p = this.puffs[this.next];
      this.next = (this.next + 1) % PUFFS;
      p.alive = true;
      p.age = 0;
      p.life = 1.1 + Math.random() * 0.9;
      p.position.copy(contact.ground).addScaledVector(contact.normal, 0.25).addScaledVector(contact.across, (Math.random() - 0.5) * 0.3);
      /* the puff keeps a little of the car's speed, and rises and spreads */
      p.velocity
        .copy(carVelocity)
        .multiplyScalar(0.12)
        .addScaledVector(contact.normal, 0.8 + Math.random() * 0.7)
        .add(new THREE.Vector3(Math.random() - 0.5, 0, Math.random() - 0.5).multiplyScalar(1.6));
      p.size0 = 0.45 + Math.random() * 0.25;
      p.size1 = look.puffSize * (0.75 + Math.random() * 0.5);
      p.color = look.puff;
      p.spin = Math.random() * Math.PI * 2;
      p.spinSpeed = (Math.random() - 0.5) * 1.2;
    }
    this.owed[wheel] = owed;
  }

  step(dt: number): void {
    const place = this.place.array as Float32Array;
    const tint = this.tint.array as Float32Array;
    const spin = this.spin.array as Float32Array;
    const drag = Math.exp(-dt * 2.2);
    let n = 0;
    for (const p of this.puffs) {
      if (!p.alive) continue;
      p.age += dt;
      if (p.age >= p.life) {
        p.alive = false;
        continue;
      }
      p.velocity.multiplyScalar(drag);
      p.position.addScaledVector(p.velocity, dt);
      p.spin += p.spinSpeed * dt;
      const t = p.age / p.life;
      /* grows fast then slowly; fades in quickly and out over its life */
      const size = p.size0 + (p.size1 - p.size0) * (1 - (1 - t) * (1 - t));
      const alpha = p.color[3] * Math.min(1, t * 8) * (1 - t) * (1 - t);
      place.set([p.position.x, p.position.y, p.position.z, size], n * 4);
      tint.set([p.color[0], p.color[1], p.color[2], alpha], n * 4);
      spin[n] = p.spin;
      n++;
    }
    this.geometry.instanceCount = n;
    if (n > 0) {
      for (const a of [this.place, this.tint, this.spin]) {
        a.clearUpdateRanges();
        a.addUpdateRange(0, n * a.itemSize);
        a.needsUpdate = true;
      }
    }
  }

  clear(): void {
    for (const p of this.puffs) p.alive = false;
    this.geometry.instanceCount = 0;
    this.owed.length = 0;
  }

  dispose(): void {
    this.geometry.dispose();
    this.material.dispose();
    this.texture.dispose();
  }
}

/** The marks and the puffs of one map; add `group` to the scene. */
export class TyreEffects {
  readonly group = new THREE.Group();
  private readonly marks: SkidMarks;
  private readonly smoke: TyreSmoke;
  /* how much of the mood's light the marks and puffs get (their colours are
     as in daylight) */
  private readonly light: THREE.Color;

  constructor(sun: THREE.Color, ambient: THREE.Color) {
    /* a surface lit by the sky and half the sun, never more than white */
    this.light = ambient.clone().add(sun.clone().multiplyScalar(0.5));
    const max = Math.max(this.light.r, this.light.g, this.light.b);
    if (max > 1) this.light.multiplyScalar(1 / max);
    this.marks = new SkidMarks(this.light);
    this.smoke = new TyreSmoke(this.light);
    this.group.add(this.marks.mesh, this.smoke.mesh);
    this.group.name = 'tyre-effects';
  }

  /** one frame: each wheel's contact, the car's velocity (m/s), dt in s */
  update(wheels: WheelContact[], carVelocity: THREE.Vector3, dt: number): void {
    const speed = carVelocity.length();
    /* smoke builds with speed; a burnout on the spot still smokes */
    const slip = Math.min(1, 0.35 + speed / 25);
    wheels.forEach((w, i) => {
      this.marks.update(i, w);
      this.smoke.emit(i, w, carVelocity, slip, dt);
    });
    this.marks.flush();
    this.smoke.step(dt);
  }

  /** only the puffs move (the end screen's pause still lets them settle) */
  settle(dt: number): void {
    this.smoke.step(dt);
  }

  clear(): void {
    this.marks.clear();
    this.smoke.clear();
  }

  dispose(): void {
    this.marks.dispose();
    this.smoke.dispose();
  }
}
