/*
 * The game's light: a low evening sun, the sky it makes (drawn once into
 * a cube map, which the dome, the water and every surface's reflections use),
 * the shadow of everything that stands still (drawn once too), and the haze.
 */
import * as THREE from 'three';
import { cloudy, heapsGlsl, heapsPicture } from './clouds';
import { vec, type Place } from './place';

/** The sky's colour in a direction, without clouds: also what the haze takes on. */
const skyGlsl = ({ sky, sun }: Place) => /* glsl */ `
  const vec3 v2Sun = ${vec(new THREE.Vector3(...sun.direction).normalize().toArray())};
  vec3 v2Air(vec3 d) {
    float up = max(d.y, 0.0);
    float toSun = max(dot(d, v2Sun), 0.0);
    float level = 1.0 - exp(-up * 3.4);
    vec3 zenith = ${vec(sky.zenith)};
    vec3 middle = mix(${vec(sky.middle[0])}, ${vec(sky.middle[1])}, pow(toSun, 1.5));
    float side = clamp(dot(normalize(d.xz + 1e-4), normalize(v2Sun.xz)) * 0.5 + 0.5, 0.0, 1.0);
    vec3 horizon = mix(${vec(sky.horizon[0])}, ${vec(sky.horizon[1])}, pow(side, 1.5));
    vec3 c = mix(mix(horizon, middle, smoothstep(0.0, 0.58, level)), zenith, smoothstep(0.35, 1.0, level));
    /* light scattered forward around the sun */
    c += ${vec(sky.glow[0])} * pow(toSun, 9.0);
    c += ${vec(sky.glow[1])} * pow(toSun, 90.0);
    return c;
  }
`;

/* streaks high above, and the heaped clouds before them */
const skyWithClouds = ({ sky }: Place) => /* glsl */ `
    if (d.y > 0.004) {
      vec2 q = d.xz / (d.y + 0.22);
      vec2 bend = vec2(layers(q * 0.8 + 3.0, 4), layers(q * 0.8 + 21.0, 4)) - 0.5;
      q = mat2(0.9, 0.43, -0.43, 0.9) * q + bend * 0.9;
      float wisps = smoothstep(0.50, 0.86, layers(q * vec2(0.9, 2.3) + 9.0, 7)) * smoothstep(0.34, 0.62, layers(q * 0.55 + 31.0, 3));
      c = mix(c, mix(${vec(sky.cloud.wisps[0])}, ${vec(sky.cloud.wisps[1])}, pow(toSun, 2.0)), wisps * 0.40 * smoothstep(0.03, 0.4, d.y));
      vec4 heaps = v2Heaps(d);
      c = c * (1.0 - heaps.a) + heaps.rgb;
      there = heaps.a;
    }
`;

const skyFragment = (place: Place) => /* glsl */ `
  varying vec3 vWay;
  ${skyGlsl(place)}
  float hash(vec2 p) { vec3 q = fract(vec3(p.xyx) * 0.1031); q += dot(q, q.yzx + 33.33); return fract((q.x + q.y) * q.z); }
  float smoothNoise(vec2 p) {
    vec2 i = floor(p), f = fract(p);
    f = f * f * f * (f * (f * 6.0 - 15.0) + 10.0);
    return mix(mix(hash(i), hash(i + vec2(1, 0)), f.x), mix(hash(i + vec2(0, 1)), hash(i + vec2(1, 1)), f.x), f.y);
  }
  float layers(vec2 p, int n) {
    float sum = 0.0, w = 0.5;
    for (int i = 0; i < 8; i++) {
      if (i >= n) break;
      sum += smoothNoise(p) * w;
      p = mat2(1.6, 1.2, -1.2, 1.6) * p + 3.7;
      w *= 0.5;
    }
    return sum;
  }
  ${cloudy(place) ? heapsGlsl(place) : ''}
  void main() {
    vec3 d = normalize(vWay);
    vec3 c = v2Air(d);
    float there = 0.0;
    float toSun = max(dot(d, v2Sun), 0.0);
    ${cloudy(place) ? skyWithClouds(place) : ''}
    ${place.sky.extra ?? ''}
    /* below the horizon: the valley's own dusk, for what reflects it */
    c = mix(c, ${vec(place.sky.below)} + v2Air(vec3(d.x, 0.02, d.z)) * 0.10, 1.0 - smoothstep(-0.10, 0.0, d.y));
    /* how clear it is: the sun's disk (the dome's) is behind the clouds */
    gl_FragColor = vec4(c, 1.0 - there);
  }
`;

export interface Sky {
  /* the whole sky, sharp */
  cube: THREE.CubeTexture;
  /* as surfaces reflect it */
  environment: THREE.Texture;
  dome: THREE.Mesh;
  /* again, after a lost graphics context */
  draw(): void;
  dispose(): void;
}

export function makeSky(renderer: THREE.WebGLRenderer, size: number, place: Place): Sky {
  const paint = () =>
    new THREE.ShaderMaterial({
      side: THREE.BackSide,
      depthWrite: false,
      uniforms: { v2HeapNoise: { value: cloudy(place) ? heapsPicture() : null } },
      vertexShader: 'varying vec3 vWay; void main() { vWay = position; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }',
      fragmentShader: skyFragment(place),
    });
  const target = new THREE.WebGLCubeRenderTarget(size, { type: THREE.HalfFloatType, generateMipmaps: true, minFilter: THREE.LinearMipmapLinearFilter });
  let environment: ReturnType<THREE.PMREMGenerator['fromCubemap']> | null = null;
  const draw = () => {
    const inside = new THREE.Scene();
    const ball = new THREE.Mesh(new THREE.BoxGeometry(2, 2, 2), paint());
    inside.add(ball);
    const before = renderer.getRenderTarget();
    new THREE.CubeCamera(0.1, 10, target).update(renderer, inside);
    const pmrem = new THREE.PMREMGenerator(renderer);
    environment = pmrem.fromCubemap(target.texture, environment);
    pmrem.dispose();
    renderer.setRenderTarget(before);
    ball.geometry.dispose();
    ball.material.dispose();
    return environment;
  };
  const surroundings = draw();

  const dome = new THREE.Mesh(
    new THREE.SphereGeometry(1, 48, 32),
    new THREE.ShaderMaterial({
      side: THREE.BackSide,
      depthWrite: false,
      uniforms: { sky: { value: target.texture } },
      vertexShader: /* glsl */ `
        varying vec3 vWay;
        void main() {
          vWay = position;
          vec4 p = projectionMatrix * vec4(mat3(viewMatrix) * position * 100.0, 1.0);
          gl_Position = p.xyww;
        }`,
      fragmentShader: /* glsl */ `
        uniform samplerCube sky;
        varying vec3 vWay;
        ${skyGlsl(place)}
        void main() {
          vec3 d = normalize(vWay);
          vec4 there = textureCube(sky, d);
          vec3 c = there.rgb;
          float s = dot(d, v2Sun);
          float seen = there.a * there.a;
          c += ${vec(place.sky.disk)} * smoothstep(0.99985, 0.99991, s) * seen;
          c += ${vec(place.sky.disk.map((v, i) => v * [0.0833, 0.0706, 0.0615][i]))} * pow(max(s, 0.0), 2600.0) * (0.25 + 0.75 * seen);
          gl_FragColor = vec4(c, 1.0);
        }`,
    }),
  );
  dome.frustumCulled = false;
  /* last of what is solid: only where nothing else is */
  dome.renderOrder = 10;
  return {
    cube: target.texture,
    environment: surroundings.texture,
    dome,
    draw,
    dispose() {
      target.dispose();
      surroundings.dispose();
      dome.geometry.dispose();
      dome.material.dispose();
    },
  };
}

/** The shadow of what stands still, from the sun and (soft, for how much sky a place sees) from above. */
export class StillShadow {
  readonly uniforms = {
    v2ShadowMap: { value: null as THREE.Texture | null },
    v2ShadowMatrix: { value: new THREE.Matrix4() },
    v2ShadowTexel: { value: 0 },
    v2RoofMap: { value: null as THREE.Texture | null },
    v2RoofPlace: { value: new THREE.Vector4() },
    /* from the world to the car: the dark under it */
    v2Car: { value: new THREE.Matrix4().makeTranslation(0, 1e6, 0) },
    /* the clouds' shadows: broad noise, and how far the wind has taken it (m) */
    v2DriftNoise: { value: null as THREE.Texture | null },
    v2Drift: { value: new THREE.Vector2() },
    /* seconds, for what the wind moves */
    v2Time: { value: 0 },
  };
  readonly sun: THREE.Vector3;
  /* what the shadow is drawn for: all that stands still */
  readonly box = new THREE.Box3();
  private readonly targets: THREE.WebGLRenderTarget[] = [];

  constructor(readonly place: Place) {
    this.sun = new THREE.Vector3(...place.sun.direction).normalize();
    if (place.box) this.box.set(new THREE.Vector3(...place.box.from), new THREE.Vector3(...place.box.to));
  }

  draw(renderer: THREE.WebGLRenderer, casters: THREE.Object3D, size: number): void {
    this.dispose();
    /* cards that blades are cut out of throw no shadow: theirs would be a wall's */
    const cards: THREE.Object3D[] = [];
    casters.traverse((o) => {
      if (o.visible && o.name === 'v2-tallgrass') cards.push(o);
    });
    for (const o of cards) o.visible = false;
    const before = renderer.getRenderTarget();
    const { box } = this;
    this.shadow(renderer, casters, this.sun, box, size, this.uniforms.v2ShadowMap, this.uniforms.v2ShadowMatrix);
    this.uniforms.v2ShadowTexel.value = 1 / size;
    this.roofs(renderer, casters, box);
    for (const o of cards) o.visible = true;
    renderer.setRenderTarget(before);
  }

  /* how high things reach over each place, and that squared, both blurred:
     enough to tell softly how much is overhead */
  private roofs(renderer: THREE.WebGLRenderer, casters: THREE.Object3D, box: THREE.Box3): void {
    const size = 1024;
    const wide = box.max.x - box.min.x;
    const deep = box.max.z - box.min.z;
    const make = () => new THREE.WebGLRenderTarget(size, size, { type: THREE.HalfFloatType, minFilter: THREE.LinearFilter, magFilter: THREE.LinearFilter });
    const a = make();
    const b = make();
    this.targets.push(a, b);
    const camera = new THREE.OrthographicCamera(-wide / 2, wide / 2, deep / 2, -deep / 2, 1, 400);
    camera.position.set((box.min.x + box.max.x) / 2, 300, (box.min.z + box.max.z) / 2);
    camera.up.set(0, 0, -1);
    camera.lookAt(camera.position.x, 0, camera.position.z);
    const scene = new THREE.Scene();
    const parent = casters.parent;
    const heights = new THREE.ShaderMaterial({
      side: THREE.DoubleSide,
      vertexShader: /* glsl */ `
        varying float h;
        void main() {
          vec4 p = vec4(position, 1.0);
          #ifdef USE_INSTANCING
            p = instanceMatrix * p;
          #endif
          p = modelMatrix * p;
          h = p.y / 200.0;
          gl_Position = projectionMatrix * viewMatrix * p;
        }`,
      fragmentShader: 'varying float h; void main() { gl_FragColor = vec4(h, h * h, 0.0, 1.0); }',
    });
    scene.overrideMaterial = heights;
    scene.add(casters);
    const color = renderer.getClearColor(new THREE.Color());
    const alpha = renderer.getClearAlpha();
    renderer.setClearColor(0x000000, 1);
    renderer.setRenderTarget(a);
    renderer.clear();
    renderer.render(scene, camera);
    if (parent) parent.add(casters);
    else scene.remove(casters);
    const quad = new THREE.Mesh(
      new THREE.PlaneGeometry(2, 2),
      new THREE.ShaderMaterial({
        depthTest: false,
        uniforms: { source: { value: null }, way: { value: new THREE.Vector2() } },
        vertexShader: 'varying vec2 at; void main() { at = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }',
        fragmentShader: /* glsl */ `
          uniform sampler2D source; uniform vec2 way; varying vec2 at;
          void main() {
            vec4 sum = vec4(0.0); float total = 0.0;
            for (int i = -12; i <= 12; i++) { float w = exp(-float(i * i) / 50.0); sum += texture2D(source, at + way * float(i)) * w; total += w; }
            gl_FragColor = sum / total;
          }`,
      }),
    );
    quad.frustumCulled = false;
    const flat = new THREE.Camera();
    for (const [from, to, x, y] of [
      [a, b, 1 / size, 0],
      [b, a, 0, 1 / size],
    ] as const) {
      quad.material.uniforms.source.value = from.texture;
      quad.material.uniforms.way.value.set(x, y);
      renderer.setRenderTarget(to);
      renderer.render(quad, flat);
    }
    renderer.setClearColor(color, alpha);
    quad.geometry.dispose();
    quad.material.dispose();
    heights.dispose();
    this.uniforms.v2RoofMap.value = a.texture;
    this.uniforms.v2RoofPlace.value.set(box.min.x, box.max.z, 1 / wide, -1 / deep);
  }

  private shadow(renderer: THREE.WebGLRenderer, casters: THREE.Object3D, towards: THREE.Vector3, box: THREE.Box3, size: number, map: THREE.IUniform, matrix: THREE.IUniform): void {
    const middle = box.getCenter(new THREE.Vector3());
    const camera = new THREE.OrthographicCamera();
    camera.position.copy(middle).addScaledVector(towards, 1500);
    camera.up.set(0, Math.abs(towards.y) > 0.9 ? 0 : 1, Math.abs(towards.y) > 0.9 ? 1 : 0);
    camera.lookAt(middle);
    camera.updateMatrixWorld();
    const seen = new THREE.Box3();
    const corner = new THREE.Vector3();
    for (let i = 0; i < 8; i++) {
      corner.set(i & 1 ? box.max.x : box.min.x, i & 2 ? box.max.y : box.min.y, i & 4 ? box.max.z : box.min.z);
      seen.expandByPoint(corner.applyMatrix4(camera.matrixWorldInverse));
    }
    camera.left = seen.min.x;
    camera.right = seen.max.x;
    camera.bottom = seen.min.y;
    camera.top = seen.max.y;
    camera.near = -seen.max.z - 10;
    camera.far = -seen.min.z + 10;
    camera.updateProjectionMatrix();
    const depth = new THREE.DepthTexture(size, size, THREE.UnsignedIntType);
    depth.compareFunction = THREE.LessEqualCompare;
    depth.minFilter = depth.magFilter = THREE.LinearFilter;
    const target = new THREE.WebGLRenderTarget(size, size, { depthTexture: depth });
    this.targets.push(target);
    const scene = new THREE.Scene();
    const parent = casters.parent;
    scene.overrideMaterial = new THREE.MeshBasicMaterial({ side: THREE.DoubleSide, colorWrite: false });
    scene.add(casters);
    renderer.setRenderTarget(target);
    renderer.clear();
    renderer.render(scene, camera);
    if (parent) parent.add(casters);
    else scene.remove(casters);
    (scene.overrideMaterial as THREE.Material).dispose();
    matrix.value = new THREE.Matrix4()
      .set(0.5, 0, 0, 0.5, 0, 0.5, 0, 0.5, 0, 0, 0.5, 0.5, 0, 0, 0, 1)
      .multiply(camera.projectionMatrix)
      .multiply(camera.matrixWorldInverse);
    map.value = depth;
  }

  dispose(): void {
    for (const t of this.targets.splice(0)) {
      t.depthTexture?.dispose();
      t.dispose();
    }
  }
}

/* how much of the sun a cloud takes */
const CLOUD_SHADE = 0.55;
/** Whether a map's clouds throw shadows: by day, under a sky with gaps in it. */
const drifting = ({ sky, fill, lamps }: Place) => sky.cloud.from >= 0.4 && sky.cloud.from < 1 && !fill && !lamps;

const shadowGlsl = (drift: boolean) => /* glsl */ `
  ${drift ? 'uniform sampler2D v2DriftNoise;\n  uniform vec2 v2Drift;' : ''}
  uniform highp sampler2DShadow v2ShadowMap;
  uniform mat4 v2ShadowMatrix;
  uniform float v2ShadowTexel;
  uniform sampler2D v2RoofMap;
  uniform vec4 v2RoofPlace;
  uniform mat4 v2Car;
  float v2UnderCar(vec3 at) {
    vec3 q = (v2Car * vec4(at, 1.0)).xyz;
    if (dot(q, q) > 25.0) return 1.0;
    float out2 = length(max(abs(q.xz) - vec2(0.52, 1.25), 0.0));
    float below = 1.0 - smoothstep(0.15, 1.7, -q.y);
    return 1.0 - 0.88 * (1.0 - smoothstep(0.0, 0.95, out2)) * below * (1.0 - smoothstep(-0.02, 0.16, q.y));
  }
  /* the shadow's edge, over three texels: a tent of nine looks, taken as four between texels
     (the card blends each from four). No noise, and no more than the four that a dithered disk needed */
  float v2Edge4(vec3 p) {
    vec2 at = p.xy / v2ShadowTexel;
    vec2 base = floor(at + 0.5);
    vec2 s = at + 0.5 - base;
    base = (base - 0.5) * v2ShadowTexel;
    vec2 w0 = 3.0 - 2.0 * s, w1 = 1.0 + 2.0 * s;
    vec2 o0 = ((2.0 - s) / w0 - 1.0) * v2ShadowTexel, o1 = (s / w1 + 1.0) * v2ShadowTexel;
    return (w0.x * w0.y * texture(v2ShadowMap, vec3(base + o0, p.z))
      + w1.x * w0.y * texture(v2ShadowMap, vec3(base + vec2(o1.x, o0.y), p.z))
      + w0.x * w1.y * texture(v2ShadowMap, vec3(base + vec2(o0.x, o1.y), p.z))
      + w1.x * w1.y * texture(v2ShadowMap, vec3(base + o1, p.z))) / 16.0;
  }
  /* 0 in the shade, 1 in the sun */
  float v2SunLight(vec3 at, vec3 normal) {
    ${drift ? `/* the clouds' own shadows, wide and soft, going slowly over the land */
    vec2 under = (at.xz - v2Sun.xz / max(v2Sun.y, 0.25) * at.y + v2Drift) / 3400.0;
    float cloud = 1.0 - ${CLOUD_SHADE.toFixed(2)} * smoothstep(0.50, 0.66, texture2D(v2DriftNoise, under).r);` : 'float cloud = 1.0;'}
    vec3 p = (v2ShadowMatrix * vec4(at + normal * (0.30 + 0.75 * (1.0 - abs(dot(normal, v2Sun)))), 1.0)).xyz;
    if (any(lessThan(p.xy, vec2(0.0))) || any(greaterThan(p.xy, vec2(1.0))) || p.z > 1.0) return cloud;
    return cloud * v2Edge4(vec3(p.xy, p.z - 0.00025));
  }
  /* how much of the sky a place sees: little under a deck */
  float v2SkyLight(vec3 at, vec3 normal) {
    vec3 p = at + normal * 1.5;
    vec2 uv = (p.xz - v2RoofPlace.xy) * v2RoofPlace.zw;
    vec2 in01 = smoothstep(0.0, 0.03, uv) * (1.0 - smoothstep(0.97, 1.0, uv));
    vec2 roof = texture2D(v2RoofMap, uv).rg;
    float h = (p.y + 1.2) / 200.0;
    float over = max(roof.x - h, 0.0);
    float spread = max(roof.y - roof.x * roof.x, 0.00006);
    /* the share of what is around that is not overhead */
    float open = over > 0.0 ? spread / (spread + over * over) : 1.0;
    return mix(1.0, 0.22 + 0.78 * open, in01.x * in01.y);
  }
`;

/** Haze: the air between here and there, gold towards the sun, thicker in the valley. */
const hazeGlsl = ({ haze }: Place) => /* glsl */ `
  /* the air's own colour, looking along d (a unit's length): the haze's, and the sky's on a road at a flat angle */
  vec3 v2FarAir(vec3 d) { return v2Air(normalize(vec3(d.x, max(d.y, 0.0) * 0.5 + 0.025, d.z))); }
  vec3 v2Haze(vec3 color, vec3 at, vec3 eye, vec3 air) {
    vec3 way = at - eye;
    float far = length(way);
    float rise = way.y;
    float low = exp(-max(eye.y, 0.0) / 260.0);
    float through = abs(rise) > 0.5 ? (1.0 - exp(-rise / 260.0)) / (rise / 260.0) : 1.0;
    float amount = 1.0 - exp(-far * ${haze.toFixed(7)} * low * clamp(through, 0.0, 4.0));
    air = mix(air, vec3(dot(air, vec3(0.333))), 0.15) * 0.82;
    return mix(color, air, amount);
  }
`;

const domeGlsl = ({ sky }: Place) => /* glsl */ `
  /* the sky's light on a rough surface, without looking it up */
  vec3 v2Dome(vec3 n) {
    vec3 c = mix(${vec(sky.dome[0])}, ${vec(sky.dome[1])}, n.y * 0.5 + 0.5);
    return c + ${vec(sky.dome[2])} * max(dot(n.xz, normalize(v2Sun.xz)), 0.0);
  }
`;

/** The car's lamps on what is before it, and a little light from everywhere. */
const nightGlsl = ({ fill, lamps }: Place) =>
  fill || lamps
    ? /* glsl */ `
  vec3 v2Night(vec3 at, vec3 n, float sky) {
    vec3 q = (v2Car * vec4(at, 1.0)).xyz;
    vec3 c = ${vec(fill ?? [0, 0, 0])} * (0.6 + 0.4 * sky);
    if (q.z > 1.8 && q.z < 170.0) {
      vec2 off = vec2(q.x, q.y - 0.4 + q.z * 0.02) / q.z;
      float beam = (1.0 - smoothstep(0.12, 0.62, abs(off.x))) * (1.0 - smoothstep(0.07, 0.34, abs(off.y)));
      vec3 to = normalize((v2Car * vec4(at + n, 1.0)).xyz - q);
      float face = 0.40 + 0.60 * max(dot(to, normalize(vec3(0.0, 0.6, 1.6) - q)), 0.0);
      c += vec3(1.0, 0.95, 0.86) * beam * face * smoothstep(1.8, 5.0, q.z) / (1.0 + pow(q.z / 26.0, 2.0)) * (1.0 - smoothstep(110.0, 170.0, q.z)) * ${(lamps ?? 0).toFixed(3)};
    }
    return c;
  }`
    : '';

/** For trees a metre high, drawn larger as instances: the wind moves their tops, each in its own time. Before inTheLight. */
export function swaying<M extends THREE.Material>(material: M): M {
  material.onBeforeCompile = (shader) => {
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nuniform float v2Time;')
      .replace(
        '#include <begin_vertex>',
        `#include <begin_vertex>
        {
          float own = dot(instanceMatrix[3].xz, vec2(0.13, 0.17));
          float high = position.y * position.y;
          transformed.xz += (vec2(sin(v2Time * 0.9 + own), cos(v2Time * 0.7 + own * 1.7)) * 0.012
            + vec2(sin(v2Time * 3.1 + own * 5.0 + position.x * 9.0), cos(v2Time * 2.7 + own * 3.0 + position.z * 9.0)) * 0.004) * high;
        }`,
      );
  };
  return material;
}

/** Puts the still shadow, the sky's share and the haze into a lit material; `extra` adds to its shader. */
export function inTheLight<M extends THREE.MeshStandardMaterial>(
  material: M,
  shadow: StillShadow,
  key: string,
  extra: {
    /* for what is rough and everywhere: the sky's light roughly, the shadow with fewer looks (and no envMap) */
    cheap?: boolean;
    uniforms?: Record<string, THREE.IUniform>;
    vertexHead?: string;
    vertex?: string;
    head?: string;
    /* after the colour and roughness are known: may change `diffuseColor`, `roughnessFactor`,
       `metalnessFactor`, `normal`, `v2Glow` (light of its own), `v2Direct` and `v2Sky` (how much of the sun and the sky), `v2Tint` (the sun's colour on it) */
    surface?: string;
  } = {},
): M {
  const before = material.onBeforeCompile;
  material.onBeforeCompile = (shader, renderer) => {
    before.call(material, shader, renderer);
    Object.assign(shader.uniforms, shadow.uniforms, extra.uniforms);
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', `#include <common>\nvarying vec3 v2World;\n${extra.vertexHead ?? ''}`)
      .replace(
        '#include <fog_vertex>',
        `#include <fog_vertex>
        {
          vec4 v2At = vec4(transformed, 1.0);
          #ifdef USE_INSTANCING
            v2At = instanceMatrix * v2At;
          #endif
          v2World = (modelMatrix * v2At).xyz;
        }
        ${extra.vertex ?? ''}`,
      );
    const lights = THREE.ShaderChunk.lights_fragment_begin.replace(
      'getDirectionalLightInfo( directionalLight, directLight );',
      'getDirectionalLightInfo( directionalLight, directLight );\n\t\tdirectLight.color *= v2Direct * v2Tint;',
    );
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', `#include <common>\nvarying vec3 v2World;\n${skyGlsl(shadow.place)}${domeGlsl(shadow.place)}\n${shadowGlsl(drifting(shadow.place))}\n${hazeGlsl(shadow.place)}\n${nightGlsl(shadow.place)}\n${extra.head ?? ''}`)
      .replace(
        '#include <lights_physical_fragment>',
        `vec3 v2Glow = vec3(0.0);
        vec3 v2Ray = normalize(v2World - cameraPosition);
        vec3 v2There = v2FarAir(v2Ray);
        vec3 v2Tint = vec3(1.0);
        vec3 v2Up = inverseTransformDirection(normal, viewMatrix);
        float v2Direct = v2SunLight(v2World, v2Up);
        float v2Sky = v2SkyLight(v2World, v2Up) * v2UnderCar(v2World);
        ${extra.surface ?? ''}
        ${extra.cheap ? `
        /* without an envMap: the sky on it from above, and what is smoother than earth (asphalt) shines a little at a flat angle */
        float v2Smooth = clamp((0.87 - roughnessFactor) * 3.5, 0.0, 1.0);
        vec3 v2Lies = inverseTransformDirection(normal, viewMatrix);
        v2Glow += diffuseColor.rgb * v2Dome(v2Lies) * v2Sky;
        if (v2Smooth > 0.0) {
          float v2Flatly = 1.0 - clamp(abs(dot(v2Ray, v2Up)), 0.0, 1.0);
          v2Glow += v2There * pow(v2Flatly, 5.0) * 0.17 * v2Smooth * v2Sky * v2Sky;
        }` : ''}
        ${shadow.place.fill || shadow.place.lamps ? 'v2Glow += diffuseColor.rgb * v2Night(v2World, inverseTransformDirection(normal, viewMatrix), v2Sky);' : ''}
        #include <lights_physical_fragment>`,
      )
      .replace('#include <lights_fragment_begin>', lights)
      .replace('#include <aomap_fragment>', `#include <aomap_fragment>\nreflectedLight.indirectDiffuse *= v2Sky;\nreflectedLight.indirectSpecular *= v2Sky;${extra.cheap ? '\nreflectedLight.directSpecular *= 0.12 + 0.38 * v2Smooth;' : ''}`)
      .replace(
        '#include <opaque_fragment>',
        'outgoingLight += v2Glow;\n#include <opaque_fragment>',
      )
      .replace('#include <fog_fragment>', /* no pixel may be without a number: the glow would spread it */
        '{ vec3 c = v2Haze(gl_FragColor.rgb, v2World, cameraPosition, v2There); gl_FragColor.rgb = vec3(c.r >= 0.0 ? min(c.r, 64.0) : 0.0, c.g >= 0.0 ? min(c.g, 64.0) : 0.0, c.b >= 0.0 ? min(c.b, 64.0) : 0.0); }');
  };
  material.customProgramCacheKey = () => `v2-${shadow.place.id}-${key}`;
  return material;
}
