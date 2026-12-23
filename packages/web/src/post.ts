/*
 * The game's look after the scene is drawn: its pictures are brighter than
 * the plain light gives and bright things glow (sky, lamps, the white
 * road), a soft white haze over the frame. Here: the scene is drawn into a
 * multisampled sRGB target, its bright parts are taken at quarter size and
 * blurred over ever smaller pictures, corners are darkened from the depth, and
 * all of it is put on the screen with an exposure lift. Measured on
 * the video's Day frames (mean brightness 137-151 of 255; ours 92-105
 * without this pass).
 */
import * as THREE from 'three';

/* how far away the occlusion ends (m) */
const OCCLUSION_FAR = 260;

const quadVertex = /* glsl */ `
  varying vec2 vUv;
  void main() {
    vUv = uv;
    gl_Position = vec4(position.xy, 0.0, 1.0);
  }
`;

/* the parts above the threshold, from the full frame (4 taps: a box filter to quarter size),
   and in alpha how bright the place is, threshold or not: blurred wide, the surroundings of a
   pixel, which the composite's local exposure goes by */
const brightFragment = /* glsl */ `
  uniform sampler2D source;
  uniform vec2 texel;
  uniform float threshold;
  varying vec2 vUv;
  void main() {
    vec3 c = texture2D(source, vUv + texel * vec2(-1.0, -1.0)).rgb
      + texture2D(source, vUv + texel * vec2(1.0, -1.0)).rgb
      + texture2D(source, vUv + texel * vec2(-1.0, 1.0)).rgb
      + texture2D(source, vUv + texel * vec2(1.0, 1.0)).rgb;
    c *= 0.25;
    float l = max(c.r, max(c.g, c.b));
    /* the sun and lamps are not the surroundings */
    float around = min(dot(c, vec3(0.2126, 0.7152, 0.0722)), 2.5);
    gl_FragColor = vec4(c * max(l - threshold, 0.0) / max(l, 1e-4), around);
  }
`;

/* half as large: the middle and four corners between texels (Bjorge's dual filter) */
const downFragment = /* glsl */ `
  uniform sampler2D source;
  uniform vec2 texel;
  varying vec2 vUv;
  void main() {
    gl_FragColor = texture2D(source, vUv) * 0.5
      + (texture2D(source, vUv + texel * vec2(-1.0, -1.0)) + texture2D(source, vUv + texel * vec2(1.0, -1.0))
      + texture2D(source, vUv + texel * vec2(-1.0, 1.0)) + texture2D(source, vUv + texel * vec2(1.0, 1.0))) * 0.125;
  }
`;

/* and twice as large again, the wider glow spread over the sharper one's: a bright
   core with a long soft skirt. The surroundings (alpha) are the widest level's alone */
const upFragment = /* glsl */ `
  uniform sampler2D source;
  uniform sampler2D wide;
  uniform vec2 texel;
  uniform float share;
  varying vec2 vUv;
  void main() {
    vec4 sum = texture2D(wide, vUv) * 0.25
      + (texture2D(wide, vUv + texel * vec2(-1.0, 0.0)) + texture2D(wide, vUv + texel * vec2(1.0, 0.0))
      + texture2D(wide, vUv + texel * vec2(0.0, -1.0)) + texture2D(wide, vUv + texel * vec2(0.0, 1.0))) * 0.125
      + (texture2D(wide, vUv + texel * vec2(-1.0, -1.0)) + texture2D(wide, vUv + texel * vec2(1.0, -1.0))
      + texture2D(wide, vUv + texel * vec2(-1.0, 1.0)) + texture2D(wide, vUv + texel * vec2(1.0, 1.0))) * 0.0625;
    gl_FragColor = vec4(mix(texture2D(source, vUv).rgb, sum.rgb, share), sum.a);
  }
`;

/*
 * Ambient occlusion at half size, from the depth: the corner between a wall
 * and the road, under a barrier, round the wheels, where little of the sky
 * comes in. Eight looks round each pixel (McGuire's estimator), turned by one
 * of nine angles, which the blur after it takes out again exactly. It keeps
 * the depth beside it (green, blue), so the blur does not cross an edge.
 */
const occlusionFragment = /* glsl */ `
  uniform sampler2D depth;
  uniform vec2 lens; /* half the view's width and height, at a metre */
  uniform vec2 range; /* near, far */
  uniform vec2 texel;
  varying vec2 vUv;
  float away(vec2 uv) { float d = texture2D(depth, uv).x; return range.x * range.y / (range.y - d * (range.y - range.x)); }
  vec3 place(vec2 uv) { float z = away(uv); return vec3((uv * 2.0 - 1.0) * lens * z, -z); }
  void main() {
    vec3 at = place(vUv);
    float z = -at.z;
    if (z > ${OCCLUSION_FAR.toFixed(1)}) { gl_FragColor = vec4(1.0); return; }
    /* the surface's own direction, from the nearer neighbour on each axis */
    vec3 l = at - place(vUv - vec2(texel.x, 0.0)), r = place(vUv + vec2(texel.x, 0.0)) - at;
    vec3 b = at - place(vUv - vec2(0.0, texel.y)), t = place(vUv + vec2(0.0, texel.y)) - at;
    vec3 n = normalize(cross(abs(l.z) < abs(r.z) ? l : r, abs(b.z) < abs(t.z) ? b : t));
    vec2 cell = mod(floor(gl_FragCoord.xy), 3.0);
    float turn = (cell.x + cell.y * 3.0) * 0.6981317;
    /* a metre and a bit, more far away, where less would be under a pixel */
    float reach = 1.15 + z * 0.018;
    vec2 span = min(vec2(reach / z) / lens * 0.5, vec2(0.16));
    float sum = 0.0;
    for (int i = 0; i < 8; i++) {
      float f = (float(i) + 0.5) / 8.0;
      float a = float(i) * 2.3999632 + turn;
      vec3 v = place(vUv + vec2(cos(a), sin(a)) * span * f) - at;
      float vv = dot(v, v);
      float near = max(reach * reach - vv, 0.0) / (reach * reach);
      sum += near * near * max(dot(v, n) - 0.012 * z * 0.25 - 0.02, 0.0) / (sqrt(vv) + 0.05);
    }
    float open = clamp(1.0 - sum / 8.0 * 2.6, 0.0, 1.0);
    open = mix(open, 1.0, smoothstep(${(OCCLUSION_FAR * 0.45).toFixed(1)}, ${OCCLUSION_FAR.toFixed(1)}, z));
    float packed2 = z / ${OCCLUSION_FAR.toFixed(1)} * 255.0;
    gl_FragColor = vec4(open, floor(packed2) / 255.0, fract(packed2), 1.0);
  }
`;
const smoothFragment = /* glsl */ `
  uniform sampler2D source;
  uniform vec2 texel;
  varying vec2 vUv;
  void main() {
    vec4 own = texture2D(source, vUv);
    float z = own.g * 255.0 + own.b;
    float sum = 0.0, total = 0.0;
    for (int y = -1; y <= 1; y++)
      for (int x = -1; x <= 1; x++) {
        vec4 s = texture2D(source, vUv + vec2(float(x), float(y)) * texel);
        float w = max(0.02, 1.0 - abs(s.g * 255.0 + s.b - z) / (0.35 + z * 0.06));
        sum += s.r * w;
        total += w;
      }
    gl_FragColor = vec4(vec3(sum / total), 1.0);
  }
`;

/*
 * The sun's light in the air: from each pixel towards the sun on the screen,
 * how much of the way is open sky. At an eighth of the size, in two passes of
 * eight looks each, the second between the first's: sixty-four in effect.
 */
const shaftsFragment = /* glsl */ `
  uniform sampler2D source;
  uniform vec2 sun;
  uniform float reach;
  uniform float first;
  uniform float aspect;
  varying vec2 vUv;
  void main() {
    vec2 step2 = (sun - vUv) * reach / 8.0;
    float sum = 0.0;
    for (int i = 0; i < 8; i++) {
      vec2 at = vUv + step2 * float(i);
      vec4 s = texture2D(source, at);
      /* first the depth: sky or not, and only round the sun */
      sum += first > 0.5 ? step(0.99999, s.x) * (1.0 - smoothstep(0.0, 0.55, length((at - sun) * vec2(aspect, 1.0)))) : s.r;
    }
    gl_FragColor = vec4(vec3(sum / 8.0), 1.0);
  }
`;

const compositeFragment = /* glsl */ `
  uniform sampler2D scene;
  uniform sampler2D glow;
  uniform float exposure;
  uniform float strength;
  uniform float gamma;
  uniform float saturation;
  uniform float contrast;
  uniform float vignette;
  uniform float aspect;
  /* the game's speed blur: the frame smeared towards a point ahead of the
     car, more at the edges than in the middle (0: off) */
  uniform float speedBlur;
  uniform vec2 blurCenter;
  /* motion blur: each pixel smeared along its own move on the screen since
     the last frame, from the depth and the last frame's camera (the world
     held still); the car, which moves with the camera, stays sharp */
  uniform sampler2D depth;
  uniform float motionBlur;
  uniform sampler2D occlusion;
  uniform float occluded;
  uniform float local;
  uniform sampler2D shafts;
  uniform vec3 shaftLight;
  uniform vec2 range;
  uniform mat4 inverseViewProjection;
  uniform mat4 previousViewProjection;
  uniform vec3 carPosition;
  uniform float carRadius;
  varying vec2 vUv;

  /* interleaved gradient noise (Jimenez): per-pixel jitter for the blur's
     taps and the output's dither, without a texture */
  float ign(vec2 p) {
    return fract(52.9829189 * fract(dot(p, vec2(0.06711056, 0.00583715))));
  }

  void main() {
    vec3 s = texture2D(scene, vUv).rgb;
    float noise = ign(gl_FragCoord.xy);
    if (motionBlur > 0.001) {
      vec4 world = inverseViewProjection * vec4(vUv * 2.0 - 1.0, texture2D(depth, vUv).x * 2.0 - 1.0, 1.0);
      world /= world.w;
      vec4 before = previousViewProjection * vec4(world.xyz, 1.0);
      vec2 velocity = (vUv - (before.xy / before.w * 0.5 + 0.5)) * motionBlur;
      velocity *= smoothstep(carRadius, carRadius * 1.5, distance(world.xyz, carPosition));
      /* at most 6% of the screen's height: a cut or a spin is not a smear */
      float span = length(velocity * vec2(aspect, 1.0));
      if (span > 0.06) velocity *= 0.06 / span;
      if (span > 0.0015) {
        vec3 sum = s;
        for (int i = 1; i <= 8; i++) {
          sum += texture2D(scene, vUv - velocity * ((float(i) - noise) / 8.0 - 0.5)).rgb;
        }
        s = sum / 9.0;
      }
    }
    if (speedBlur > 0.001) {
      vec2 d = vUv - blurCenter;
      float r = length(d * vec2(aspect, 1.0));
      float amount = speedBlur * smoothstep(0.12, 0.75, r) * 0.075;
      if (amount > 0.0005) {
        vec3 sum = s;
        for (int i = 1; i <= 6; i++) {
          sum += texture2D(scene, vUv - d * amount * ((float(i) - noise) / 6.0)).rgb;
        }
        s = sum / 7.0;
      }
    }
    vec4 g = texture2D(glow, vUv);
    s *= exposure;
    /* corners are dark in the sky's light, not in the sun's or a lamp's */
    if (occluded > 0.0) s *= 1.0 - occluded * (1.0 - texture2D(occlusion, vUv).r) * (1.0 - 0.75 * smoothstep(0.35, 1.6, dot(s, vec3(0.2126, 0.7152, 0.0722))));
    /* the exposure leans on what is round the pixel, as an eye does: snow and
       bright walls keep their drawing, and a tunnel its floor */
    if (local > 0.0) s *= clamp(pow(0.38 / max(g.a * exposure, 0.01), local), 0.62, 1.28);
    vec3 c = s + g.rgb * strength;
    if (shaftLight.r > 0.0) {
      /* light in the air there is before a pixel: little before the car, much before the hills */
      float away = range.x * range.y / (range.y - texture2D(depth, vUv).x * (range.y - range.x));
      c += shaftLight * texture2D(shafts, vUv).r * (1.0 - exp(-away / 70.0)) * (1.0 - 0.6 * smoothstep(0.5, 1.6, max(s.r, s.g)));
    }
    /* filmic curve (ACES, Narkowicz's fit): bright paint and sky keep their
       gradients instead of clipping to a flat white */
    float peak = max(c.r, max(c.g, c.b));
    vec4 v4 = vec4(c, peak);
    v4 = clamp((v4 * (2.51 * v4 + 0.03)) / (v4 * (2.43 * v4 + 0.59) + 0.14), 0.0, 1.0);
    /* channel by channel, a bright colour runs to yellow or white: partly the
       curve of its brightest channel alone, which keeps its hue */
    c = local > 0.0 ? mix(v4.rgb, c / max(peak, 1e-4) * v4.a, 0.35) : v4.rgb;
    /* gamma above 1 lifts the midtones and shadows, leaving black and white */
    c = pow(c, vec3(1.0 / gamma));
    /* grading, on the display values: the game's colours are rich but not
       neon (its grass and paint next to ours in the reference footage), with
       a touch more punch in the midtones */
    /* (c is still linear here: the output's sRGB encoding comes last. The
       contrast pivots on mid-grey of the display, so it is applied there; on
       the linear values its 0.5 pivot is a light grey, and everything below
       about 48/255 on screen was pushed under zero and clipped to black.) */
    c = pow(c, vec3(1.0 / 2.2));
    float luma = dot(c, vec3(0.2126, 0.7152, 0.0722));
    c = mix(vec3(luma), c, saturation);
    c = clamp((c - 0.5) * contrast + 0.5, 0.0, 1.0);
    c = pow(c, vec3(2.2));
    /* a soft vignette frames the car */
    vec2 v = (vUv - 0.5) * vec2(aspect, 1.0);
    c *= 1.0 - vignette * smoothstep(0.35, 1.15, length(v));
    /* half a code value of dither: no banding in the sky's gradients */
    c += (noise - 0.5) / 255.0;
    gl_FragColor = vec4(c, 1.0);
    #include <colorspace_fragment>
  }
`;

/* the frame's brightness, for the exposure: luminance (linear) stored as
   its square root so dark frames keep their precision in 8 bits */
const meterFragment = /* glsl */ `
  uniform sampler2D source;
  varying vec2 vUv;
  void main() {
    vec3 c = texture2D(source, vUv).rgb;
    gl_FragColor = vec4(vec3(sqrt(dot(c, vec3(0.2126, 0.7152, 0.0722)))), 1.0);
  }
`;
/* the glow's levels, and how much of each is the wider ones' */
const GLOW_LEVELS = 5;
const GLOW_WIDE = 0.55;
const METER_W = 32;
const METER_H = 18;

export interface PostSettings {
  /* the exposure goes as (key / the frame's mean luminance)^adapt, within min..max */
  key: number;
  adapt: number;
  minExposure: number;
  maxExposure: number;
  /* seconds to adapt by about two thirds */
  adaptSeconds: number;
  /* after a map's first measure the exposure stays within this factor of
     it: driving under a block must not relight the whole scene (the game
     has no adaptation at all) */
  drift: number;
  /* how far it may rise in a dark stretch (a covered road at night): more
     than it may fall, as an eye opens up in the dark */
  driftUp: number;
  exposure: number;
  gamma: number;
  strength: number;
  threshold: number;
  saturation: number;
  contrast: number;
  vignette: number;
  /* motion blur: the share of a frame's move each pixel is smeared over (the
     shutter, at 60 frames a second; 0: off) */
  motionBlur: number;
  /* how dark corners are (0: none), and how far the exposure goes by a pixel's surroundings (0: not at all) */
  occlusion: number;
  local: number;
  /* the sun's light in the air (0: none); needs `sun` */
  shafts: number;
}

export const POST_DEFAULTS: PostSettings = {
  key: 0.17,
  adapt: 0.8,
  minExposure: 1.2,
  maxExposure: 6,
  adaptSeconds: 2,
  drift: 1.15,
  driftUp: 1.35,
  exposure: 1.45,
  gamma: 1.15,
  strength: 0.3,
  threshold: 0.9,
  saturation: 1.08,
  contrast: 1.19,
  vignette: 0.22,
  motionBlur: 0.6,
  occlusion: 0,
  local: 0,
  shafts: 0,
};

export class PostProcess {
  readonly settings: PostSettings = { ...POST_DEFAULTS };
  enabled = true;
  /** false: no occlusion, whatever the settings ask (the low quality) */
  occlusion = true;
  /** where the sun is (a direction) and its colour, for its light in the air; null: none */
  sun: { direction: THREE.Vector3; color: THREE.Color } | null = null;
  private readonly toSun = new THREE.Vector3();
  private readonly sceneTarget: THREE.WebGLRenderTarget;
  /* the glow, each level half the last: a quarter, an eighth, ... of the frame; and on the way back up */
  private readonly down: THREE.WebGLRenderTarget[] = [];
  private readonly up: THREE.WebGLRenderTarget[] = [];
  private readonly occlusionA: THREE.WebGLRenderTarget;
  private readonly occlusionB: THREE.WebGLRenderTarget;
  private readonly quad: THREE.Mesh;
  private readonly quadScene = new THREE.Scene();
  private readonly quadCamera = new THREE.Camera();
  private readonly bright: THREE.ShaderMaterial;
  private readonly halve: THREE.ShaderMaterial;
  private readonly widen: THREE.ShaderMaterial;
  private readonly shaft: THREE.ShaderMaterial;
  private readonly shaftsA: THREE.WebGLRenderTarget;
  private readonly shaftsB: THREE.WebGLRenderTarget;
  private readonly occlude: THREE.ShaderMaterial;
  private readonly soften: THREE.ShaderMaterial;
  private readonly composite: THREE.ShaderMaterial;
  private readonly size = new THREE.Vector2();
  private readonly meterTarget = new THREE.WebGLRenderTarget(METER_W, METER_H, { depthBuffer: false });
  private readonly meter: THREE.ShaderMaterial;
  private readonly meterPixels = new Uint8Array(METER_W * METER_H * 4);
  private metering = false;
  private meterFrame = 0;
  private lastTime = 0;
  /** the last measured mean luminance (linear, before the exposure) */
  measured = -1;
  /** false: the exposure stays at settings.exposure */
  autoExposure = true;
  /* the map's exposure, from its first measure */
  private baseExposure = 0;
  /** speed blur this frame (0..1) and the screen point (uv) it streaks away from */
  speedBlur = 0;
  readonly blurCenter = new THREE.Vector2(0.5, 0.55);
  /** where the car is (world): its pixels are not motion blurred */
  readonly carPosition = new THREE.Vector3();
  private readonly viewProjection = new THREE.Matrix4();
  private readonly previousViewProjection = new THREE.Matrix4();
  private readonly previousCamera = new THREE.Vector3(Infinity, 0, 0);
  private readonly cameraPosition = new THREE.Vector3();
  private previousFrame = 0;

  constructor(private readonly renderer: THREE.WebGLRenderer) {
    const linear = { type: THREE.HalfFloatType, minFilter: THREE.LinearFilter, magFilter: THREE.LinearFilter, depthBuffer: false };
    /* 8-bit sRGB storage: the GPU encodes on write and blends in linear (the
       half-float target blended transparent things wrongly: the car's shadow
       barely showed) */
    this.sceneTarget = new THREE.WebGLRenderTarget(1, 1, { samples: 4, colorSpace: THREE.SRGBColorSpace });
    /* the depth, resolved from the multisampled target, for the motion blur */
    this.sceneTarget.depthTexture = new THREE.DepthTexture(1, 1, THREE.UnsignedIntType);
    for (let i = 0; i < GLOW_LEVELS; i++) {
      this.down.push(new THREE.WebGLRenderTarget(1, 1, linear));
      if (i < GLOW_LEVELS - 1) this.up.push(new THREE.WebGLRenderTarget(1, 1, linear));
    }
    this.occlusionA = new THREE.WebGLRenderTarget(1, 1, { depthBuffer: false, minFilter: THREE.NearestFilter, magFilter: THREE.NearestFilter });
    this.occlusionB = new THREE.WebGLRenderTarget(1, 1, { depthBuffer: false });
    const make = (fragmentShader: string, uniforms: Record<string, THREE.IUniform>) =>
      new THREE.ShaderMaterial({ vertexShader: quadVertex, fragmentShader, uniforms, depthTest: false, depthWrite: false });
    this.bright = make(brightFragment, { source: { value: null }, texel: { value: new THREE.Vector2() }, threshold: { value: 0 } });
    this.halve = make(downFragment, { source: { value: null }, texel: { value: new THREE.Vector2() } });
    this.widen = make(upFragment, { source: { value: null }, wide: { value: null }, texel: { value: new THREE.Vector2() }, share: { value: 0 } });
    const eighth = { depthBuffer: false, minFilter: THREE.LinearFilter, magFilter: THREE.LinearFilter };
    this.shaftsA = new THREE.WebGLRenderTarget(1, 1, eighth);
    this.shaftsB = new THREE.WebGLRenderTarget(1, 1, eighth);
    this.shaft = make(shaftsFragment, { source: { value: null }, sun: { value: new THREE.Vector2() }, reach: { value: 1 }, first: { value: 1 }, aspect: { value: 1 } });
    this.occlude = make(occlusionFragment, { depth: { value: this.sceneTarget.depthTexture }, lens: { value: new THREE.Vector2() }, range: { value: new THREE.Vector2() }, texel: { value: new THREE.Vector2() } });
    this.soften = make(smoothFragment, { source: { value: this.occlusionA.texture }, texel: { value: new THREE.Vector2() } });
    this.composite = make(compositeFragment, {
      scene: { value: this.sceneTarget.texture },
      glow: { value: this.up[0].texture },
      occlusion: { value: this.occlusionB.texture },
      occluded: { value: 0 },
      local: { value: 0 },
      shafts: { value: this.shaftsB.texture },
      shaftLight: { value: new THREE.Vector3() },
      range: { value: new THREE.Vector2(0.1, 50000) },
      exposure: { value: 1 },
      strength: { value: 0 },
      gamma: { value: 1 },
      saturation: { value: 1 },
      contrast: { value: 1 },
      vignette: { value: 0 },
      aspect: { value: 1 },
      speedBlur: { value: 0 },
      blurCenter: { value: this.blurCenter },
      depth: { value: this.sceneTarget.depthTexture },
      motionBlur: { value: 0 },
      inverseViewProjection: { value: new THREE.Matrix4() },
      previousViewProjection: { value: this.previousViewProjection },
      carPosition: { value: this.carPosition },
      carRadius: { value: 3.2 },
    });
    this.meter = make(meterFragment, { source: { value: this.sceneTarget.texture } });
    this.quad = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), this.bright);
    this.quad.frustumCulled = false;
    this.quadScene.add(this.quad);
  }

  private fit(): void {
    this.renderer.getDrawingBufferSize(this.size);
    const w = Math.max(1, this.size.x);
    const h = Math.max(1, this.size.y);
    if (this.sceneTarget.width !== w || this.sceneTarget.height !== h) {
      this.sceneTarget.setSize(w, h);
      let [gw, gh] = [w / 2, h / 2];
      this.down.forEach((level, i) => {
        gw = Math.max(1, Math.round(gw / 2));
        gh = Math.max(1, Math.round(gh / 2));
        level.setSize(gw, gh);
        this.up[i]?.setSize(gw, gh);
      });
      for (const part of [this.shaftsA, this.shaftsB]) part.setSize(Math.max(1, Math.ceil(w / 8)), Math.max(1, Math.ceil(h / 8)));
      for (const half of [this.occlusionA, this.occlusionB]) half.setSize(Math.max(1, Math.ceil(w / 2)), Math.max(1, Math.ceil(h / 2)));
    }
  }

  /* this frame's motion blur: the camera's move since the last frame drawn,
     scaled to a 60 fps frame. None after a cut (the camera far from where
     it was) or a long gap (a pause, a menu) */
  private motion(camera: THREE.Camera): void {
    const now = performance.now();
    const dt = now - this.previousFrame;
    this.previousFrame = now;
    this.viewProjection.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse);
    const position = this.cameraPosition.setFromMatrixPosition(camera.matrixWorld);
    const jump = position.distanceTo(this.previousCamera);
    this.previousCamera.copy(position);
    const fresh = dt > 0 && dt < 100 && jump < 25;
    if (!fresh) this.previousViewProjection.copy(this.viewProjection);
    const u = this.composite.uniforms;
    u.motionBlur.value = fresh ? this.settings.motionBlur * Math.min(2, 16.7 / dt) : 0;
    u.inverseViewProjection.value.copy(this.viewProjection).invert();
  }

  private pass(material: THREE.ShaderMaterial, target: THREE.WebGLRenderTarget | null): void {
    this.quad.material = material;
    this.renderer.setRenderTarget(target);
    this.renderer.render(this.quadScene, this.quadCamera);
  }

  render(scene: THREE.Scene, camera: THREE.Camera): void {
    if (!this.enabled) {
      this.renderer.setRenderTarget(null);
      this.renderer.render(scene, camera);
      return;
    }
    this.fit();
    const s = this.settings;
    this.renderer.setRenderTarget(this.sceneTarget);
    this.renderer.render(scene, camera);

    this.bright.uniforms.source.value = this.sceneTarget.texture;
    this.bright.uniforms.texel.value.set(1 / this.sceneTarget.width, 1 / this.sceneTarget.height);
    this.bright.uniforms.threshold.value = s.threshold;
    this.pass(this.bright, this.down[0]);
    for (let i = 1; i < GLOW_LEVELS; i++) {
      const from = this.down[i - 1];
      this.halve.uniforms.source.value = from.texture;
      this.halve.uniforms.texel.value.set(1 / from.width, 1 / from.height);
      this.pass(this.halve, this.down[i]);
    }
    for (let i = GLOW_LEVELS - 2; i >= 0; i--) {
      const wide = this.up[i + 1] ?? this.down[i + 1];
      this.widen.uniforms.source.value = this.down[i].texture;
      this.widen.uniforms.wide.value = wide.texture;
      this.widen.uniforms.texel.value.set(1 / wide.width, 1 / wide.height);
      this.widen.uniforms.share.value = GLOW_WIDE;
      this.pass(this.widen, this.up[i]);
    }

    const corners = this.occlusion && s.occlusion > 0 && camera instanceof THREE.PerspectiveCamera;
    if (corners) {
      const p = camera.projectionMatrix.elements;
      const { width, height } = this.occlusionA;
      this.occlude.uniforms.lens.value.set(1 / p[0], 1 / p[5]);
      this.occlude.uniforms.range.value.set(camera.near, camera.far);
      this.occlude.uniforms.texel.value.set(1 / width, 1 / height);
      this.soften.uniforms.texel.value.set(1 / width, 1 / height);
      this.pass(this.occlude, this.occlusionA);
      this.pass(this.soften, this.occlusionB);
    }
    this.composite.uniforms.occluded.value = corners ? s.occlusion : 0;
    this.composite.uniforms.local.value = s.local;
    this.air(camera);

    this.measure();
    this.composite.uniforms.exposure.value = s.exposure;
    this.composite.uniforms.strength.value = s.strength;
    this.composite.uniforms.gamma.value = s.gamma;
    this.composite.uniforms.saturation.value = s.saturation;
    this.composite.uniforms.contrast.value = s.contrast;
    this.composite.uniforms.vignette.value = s.vignette;
    this.composite.uniforms.aspect.value = this.sceneTarget.width / Math.max(1, this.sceneTarget.height);
    this.composite.uniforms.speedBlur.value = this.speedBlur;
    this.motion(camera);
    this.pass(this.composite, null);
    this.previousViewProjection.copy(this.viewProjection);
  }

  /* the sun's light in the air, if the sun is in the picture or just out of it */
  private air(camera: THREE.Camera): void {
    const light = this.composite.uniforms.shaftLight.value as THREE.Vector3;
    light.setScalar(0);
    const { sun, settings: s } = this;
    if (!sun || s.shafts <= 0 || !this.occlusion) return;
    const at = this.toSun.copy(sun.direction).transformDirection(camera.matrixWorldInverse);
    if (at.z > -0.15) return;
    const p = camera.projectionMatrix.elements;
    const [x, y] = [(at.x / -at.z) * p[0], (at.y / -at.z) * p[5]];
    const out = Math.max(Math.abs(x), Math.abs(y));
    const share = 1 - THREE.MathUtils.smoothstep(out, 1, 1.5);
    if (share <= 0) return;
    const u = this.shaft.uniforms;
    u.sun.value.set(x * 0.5 + 0.5, y * 0.5 + 0.5);
    u.aspect.value = this.sceneTarget.width / Math.max(1, this.sceneTarget.height);
    u.source.value = this.sceneTarget.depthTexture;
    u.first.value = 1;
    u.reach.value = 0.9;
    this.pass(this.shaft, this.shaftsA);
    u.source.value = this.shaftsA.texture;
    u.first.value = 0;
    u.reach.value = 0.9 / 8;
    this.pass(this.shaft, this.shaftsB);
    if (camera instanceof THREE.PerspectiveCamera) this.composite.uniforms.range.value.set(camera.near, camera.far);
    /* paler than the sun: the air is not a filter */
    light.set(sun.color.r, sun.color.g, sun.color.b).multiplyScalar(0.65).addScalar(0.35).multiplyScalar(s.shafts * share);
  }

  /* every few frames: the frame's brightness, read back without waiting;
     the exposure moves towards what it asks for */
  private measure(): void {
    const s = this.settings;
    const now = performance.now();
    const dt = this.lastTime ? Math.min(0.25, (now - this.lastTime) / 1000) : 0;
    this.lastTime = now;
    if (this.autoExposure && this.measured >= 0) {
      const want = THREE.MathUtils.clamp(this.wanted(), this.baseExposure / s.drift, this.baseExposure * s.driftUp);
      s.exposure += (want - s.exposure) * (1 - Math.exp(-dt / s.adaptSeconds));
    }
    /* a map with an exposure of its own needs no measure: no reading back */
    if (!this.autoExposure || this.metering || ++this.meterFrame % 6 !== 0) return;
    this.pass(this.meter, this.meterTarget);
    this.metering = true;
    this.renderer
      .readRenderTargetPixelsAsync(this.meterTarget, 0, 0, METER_W, METER_H, this.meterPixels)
      .then(() => {
        let sum = 0;
        for (let i = 0; i < METER_W * METER_H; i++) {
          const v = this.meterPixels[i * 4] / 255;
          sum += v * v;
        }
        const first = this.measured < 0;
        this.measured = sum / (METER_W * METER_H);
        /* the first measure of a map: no fade in from the last one */
        if (first && this.autoExposure) {
          s.exposure = this.baseExposure = this.wanted();
        }
      })
      .catch(() => undefined)
      .finally(() => {
        this.metering = false;
      });
  }

  /* the exposure the last measure asks for */
  private wanted(): number {
    const s = this.settings;
    return THREE.MathUtils.clamp(Math.pow(s.key / Math.max(this.measured, 1e-4), s.adapt), s.minExposure, s.maxExposure);
  }

  /** Samples per pixel of the scene's target. */
  setSamples(samples: number): void {
    if (this.sceneTarget.samples === samples) return;
    this.sceneTarget.samples = samples;
    this.sceneTarget.dispose(); // made again with the next frame
  }

  /** Keeps light brighter than white (half floats), for what is drawn with it; the game's own look is made for 8 bits. */
  setHdr(on: boolean): void {
    const texture = this.sceneTarget.texture;
    const type = on ? THREE.HalfFloatType : THREE.UnsignedByteType;
    if (texture.type === type) return;
    texture.type = type;
    texture.colorSpace = on ? THREE.NoColorSpace : THREE.SRGBColorSpace;
    this.sceneTarget.dispose(); // made again with the next frame
  }

  /** The GPU's memory was lost: a read under way never ends, and the exposure is measured afresh. */
  contextRestored(): void {
    this.metering = false;
    this.measured = -1;
  }

  /** a new map: measure afresh (no slow fade from the last map's exposure) */
  resetExposure(): void {
    this.measured = -1;
  }

  dispose(): void {
    this.meterTarget.dispose();
    this.meter.dispose();
    this.sceneTarget.dispose();
    for (const thing of [...this.down, ...this.up, this.occlusionA, this.occlusionB, this.shaftsA, this.shaftsB, this.shaft, this.bright, this.halve, this.widen, this.occlude, this.soften]) thing.dispose();
    this.composite.dispose();
  }
}
