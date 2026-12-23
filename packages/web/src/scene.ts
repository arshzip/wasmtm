/*
 * Turns a map's parsed visuals, its textures and its mood's light into
 * three.js objects: the track, the car (with wheels that steer and spin),
 * the sky, the fog and the lights.
 *
 * Lighting follows the game's two cases:
 *  - surfaces with baked light (a block's "Lighting" picture, or the map's
 *    lightmap atlas "PreLightGen") show base colour x baked light and ignore
 *    the scene lights, as the game's lightmapped shaders do;
 *  - everything else (the car, unlit props) is lit by the mood's directional
 *    light and ambient colour.
 */
import * as THREE from 'three';

import type { Lighting } from './engine';
import type { TextureCache } from './textures';
import { SIGN } from './signs';
import { buildGeometries, materialTextures, type MaterialTextures } from './visual-geometry';
import {
  DRAW_ALPHA_TEST,
  DRAW_BLENDED,
  DRAW_DOUBLE_SIDED,
  NONE,
  VISIBLE_BACKGROUND,
  WHEEL_ROLE_ROLLING,
  WHEEL_ROLE_STEERING,
  type VisualBlob,
  type VisualMaterial,
  type VisualSet,
} from './visuals';

/* Brightness of the baked light: the map's lightmap atlas, and the blocks'
   "Lighting" pictures added to the mood's light. Tuned by eye. */
export const ATLAS_SCALE = 2;
export const BLOCK_LIGHT_SCALE = 1;
export const DAY_ATLAS_SCALE = 1;

export interface WheelRig {
  simWheel: number;
  steers: boolean;
  rolling: THREE.Group | null;
  steering: THREE.Group | null;
  rollingPivot: THREE.Vector3;
  steeringPivot: THREE.Vector3;
}

export interface MapScene {
  track: THREE.Group;
  car: THREE.Group;
  wheels: WheelRig[];
  /* the car's painted body (its skin texture can be swapped) and the reflective materials */
  skinMaterials: THREE.MeshStandardMaterial[];
  reflective: THREE.MeshStandardMaterial[];
  /* the baked blocks' soft reflection ("ReflectSoft"): give them a cube map */
  softReflective: (THREE.MeshBasicMaterial | THREE.MeshLambertMaterial)[];
  /* the car's lights (their brightness, set by lightCar) */
  carLights: CarLights;
  night: boolean;
  /* the environments' seas, which reflect the sky far out (setHorizon), and the sky's meshes */
  seas: THREE.MeshStandardMaterial[];
  skyMeshes: THREE.Mesh[];
  /* the water's wave maps, scrolled each frame */
  waterTextures: THREE.Texture[];
  sky: THREE.Mesh;
  /* the sun's (or moon's) glow in the sky; place it with placeSunGlow */
  sunGlow: THREE.Group | null;
  /* the grass cells, drawn near the camera only */
  grass: THREE.Mesh[];
  sun: THREE.DirectionalLight;
  ambient: THREE.AmbientLight;
  fog: THREE.Fog;
  background: THREE.Color;
  dispose(): void;
}

/** Every texture path the map's materials use (base and baked light);
    without the sky dome's own pictures when the mood replaces them. */
export function texturePaths(visuals: VisualBlob, hasAtlas: boolean, moodSky = false, glows = false): string[] {
  const out = new Set<string>();
  for (const set of [visuals.track, visuals.vehicle]) {
    if (!set) continue;
    for (const material of set.materials) {
      if (material.hidden) continue;
      const t = materialTextures(material, hasAtlas);
      if (t.sky && moodSky) continue;
      if (t.base) out.add(t.base);
      if (t.light && t.light !== 'atlas') out.add(t.light);
      if ((set === visuals.vehicle || glows) && t.glow) out.add(t.glow);
    }
  }
  return [...out];
}

function srgb(c: [number, number, number]): THREE.Color {
  return new THREE.Color().setRGB(c[0], c[1], c[2], THREE.SRGBColorSpace);
}

/*
 * A day map's atlas holds factors, not colour: red is how much of the sun
 * reaches the surface (its shadows), green how much of the sky (occlusion);
 * blue is unused. Lambert shading with the sun scaled by red and the ambient
 * light by green. Night maps (Stadium's Sunset counts as night) bake
 * coloured light instead and use the plain light map.
 */
const SHADOWED_LAMBERT_KEY = 'wasmtm-day-atlas';
const lightMapNoIrradiance = THREE.ShaderChunk.lights_fragment_maps.replace(
  /#ifdef USE_LIGHTMAP[\s\S]*?#endif/,
  '',
);

const DAY_AMBIENT_FLOOR = '0.35';

function dayAtlasMaterial(params: THREE.MeshLambertMaterialParameters): THREE.MeshLambertMaterial {
  const material = new THREE.MeshLambertMaterial(params);
  material.onBeforeCompile = (shader) => {
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <lights_fragment_maps>', lightMapNoIrradiance)
      .replace(
        '#include <lights_fragment_end>',
        `#define DAY_AMBIENT_FLOOR ${DAY_AMBIENT_FLOOR}
        #include <lights_fragment_end>
        #ifdef USE_LIGHTMAP
          vec4 bake = texture2D( lightMap, vLightMapUv );
          reflectedLight.directDiffuse *= bake.r * lightMapIntensity;
          /* fully occluded texels (under the stands' roofs) still get some sky:
             the game's surfaces there are dim, not black (tuned by eye) */
          reflectedLight.indirectDiffuse *= max(bake.g, DAY_AMBIENT_FLOOR) * lightMapIntensity;
        #endif`,
      );
  };
  material.customProgramCacheKey = () => SHADOWED_LAMBERT_KEY;
  return material;
}

/*
 * A night map's (and Stadium's Sunset's) lightmapped surfaces: the atlas's
 * coloured light, but never less than a share of the mood's ambient light.
 * The bake leaves walls and undersides facing away from every light at
 * zero (A01-Race's sides of the raised road are 23% of its atlas), where
 * the game shows them dim, not black: the sky still reaches them. A real
 * night's ambient is dark, so the floor stays dark there (tuned by eye,
 * as DAY_AMBIENT_FLOOR).
 */
const NIGHT_AMBIENT_FLOOR = 2;
/*
 * The night bake's colour, kept at this share (0 grey, 1 as baked). A13's
 * night atlas is teal-green throughout (up to 181,243,231 by the lamps),
 * which tinted every road; the game's night roads read as white floodlight.
 * Sunset keeps its warm bake (1).
 */
export const NIGHT_LIGHT_SATURATION = 0.35;
/*
 * The night bake's response: light ^ this. A covered road (A13 under the
 * blocks) is baked dim, not dark (57/255), and the game shows it dim grey;
 * through the tone curve it came out black beside the floodlit floor, a hard
 * cut. 0.55 lifts that 3.9 times and the brightest light by 1.3 at most
 * (A07's covered end read near black at 0.7).
 */
export const NIGHT_LIGHT_RESPONSE = 0.55;

function nightAtlasMaterial(params: THREE.MeshBasicMaterialParameters, floor: THREE.Color, saturation: number, response: number): THREE.MeshBasicMaterial {
  const material = new THREE.MeshBasicMaterial(params);
  material.onBeforeCompile = (shader) => {
    shader.uniforms.ambientFloor = { value: floor };
    shader.uniforms.lightSaturation = { value: saturation };
    shader.uniforms.lightResponse = { value: response };
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', 'uniform vec3 ambientFloor;\nuniform float lightSaturation;\nuniform float lightResponse;\n#include <common>')
      .replace(
        'reflectedLight.indirectDiffuse += lightMapTexel.rgb * lightMapIntensity * RECIPROCAL_PI;',
        `vec3 bake = lightMapTexel.rgb * lightMapIntensity * RECIPROCAL_PI;
        bake = mix( vec3( dot( bake, vec3( 0.2126, 0.7152, 0.0722 ) ) ), bake, lightSaturation );
        bake = pow( max( bake, vec3( 0.0 ) ), vec3( lightResponse ) );
        reflectedLight.indirectDiffuse += max( bake, ambientFloor );`,
      );
  };
  material.customProgramCacheKey = () => 'wasmtm-night-atlas';
  return material;
}

/*
 * An LED advert screen: the advert through the screen's LED mask, lit by
 * itself (the game's screens glow in the dark).
 */
/* the LED cells' brightness over the mask's (tuned by eye) */
const SCREEN_GLOW = 1.7;
/* the dark gaps between the cells are not quite black */
const SCREEN_FLOOR = '0.03';

function screenMaterial(params: THREE.MeshBasicMaterialParameters, rows: number): THREE.MeshBasicMaterial {
  const material = new THREE.MeshBasicMaterial(params);
  material.onBeforeCompile = (shader) => {
    shader.uniforms.adRows = { value: rows };
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', 'uniform float adRows;\n#include <common>')
      .replace(
        '#include <map_fragment>',
        `#ifdef USE_MAP
          /* each row of the screen shows the whole advert; the gradients of
             the unwrapped coordinates keep the row seam out of the mip choice */
          vec2 adUv = vMapUv * vec2( 1.0, adRows );
          vec2 adDx = dFdx( adUv );
          vec2 adDy = dFdy( adUv );
          adUv.y = fract( adUv.y );
          diffuseColor.rgb *= textureGrad( map, adUv, adDx, adDy ).rgb;
        #endif`,
      )
      .replace(
        'reflectedLight.indirectDiffuse += lightMapTexel.rgb * lightMapIntensity * RECIPROCAL_PI;',
        `reflectedLight.indirectDiffuse += lightMapTexel.rgb * lightMapIntensity * RECIPROCAL_PI + ${SCREEN_FLOOR};`,
      );
  };
  material.customProgramCacheKey = () => 'wasmtm-screen';
  return material;
}

/*
 * "ReflectSoft": a blurred reflection added to a baked block, its strength
 * (tuned by eye) faint, a little more at grazing angles. The cube map is
 * tiny (16 px a face): its texels are the blur.
 * Its bright sky is clamped and the grazing gain kept small: a road seen
 * from the car is all grazing angles, and a stronger, unclamped reflection
 * made A01's ground glossy and let it swing with every turn of the camera.
 */
const SOFT_REFLECTIVITY = 0.05;

function softReflection(material: THREE.MeshBasicMaterial | THREE.MeshLambertMaterial): void {
  material.combine = THREE.AddOperation;
  material.reflectivity = SOFT_REFLECTIVITY;
  const before = material.onBeforeCompile.bind(material);
  material.onBeforeCompile = (shader, renderer) => {
    before(shader, renderer);
    /* the unlit (Basic) shading reflects per vertex: across a platform's
       large triangles that direction swings with every move of the camera.
       Per pixel instead, from the triangle's own plane. */
    shader.vertexShader = `varying vec3 vSoftWorld;\n${shader.vertexShader}`.replace(
      '#include <worldpos_vertex>',
      '#include <worldpos_vertex>\n  vSoftWorld = worldPosition.xyz;',
    );
    shader.fragmentShader = `varying vec3 vSoftWorld;\n${shader.fragmentShader}`.replace(
      '#include <envmap_fragment>',
      THREE.ShaderChunk.envmap_fragment
        .replace(
          'vec3 reflectVec = vReflect;',
          `vec3 softV = normalize( vSoftWorld - cameraPosition );
          vec3 softN = normalize( cross( dFdx( vSoftWorld ), dFdy( vSoftWorld ) ) );
          if ( dot( softN, softV ) > 0.0 ) softN = -softN;
          vec3 reflectVec = reflect( softV, softN );`,
        )
        .replace(
          'vec4 envColor = textureCube( envMap, envMapRotation * reflectVec );',
          `#ifdef ENV_WORLDPOS
            vec3 softV = cameraToFrag;
            vec3 softN = worldNormal;
          #endif
          /* half towards the normal: at the grazing angles of a road the
             mirror direction sits on the cube's horizon, where a bump of the
             camera swaps sky for stands across the whole surface */
          reflectVec = normalize( mix( reflectVec, softN, 0.5 ) );
          vec4 envColor = min( textureLod( envMap, envMapRotation * reflectVec, 0.0 ), vec4( 1.0 ) );
          envColor.rgb *= 0.6 + 0.4 * pow( 1.0 - abs( dot( softV, softN ) ), 4.0 );`,
        ),
    );
  };
  const key = material.customProgramCacheKey.bind(material);
  material.customProgramCacheKey = () => `${key()}-soft`;
}

/** Gives the baked blocks' soft reflection its cube map (null: none). */
export function setSoftReflections(map: MapScene, cube: THREE.CubeTexture | null): void {
  for (const m of map.softReflective) {
    m.envMap = cube;
    m.needsUpdate = true;
  }
}

/*
 * The car's lights: the picture of what glows on it ("SelfIllum"), white
 * lamps and red tail lights. The lamps burn at night, the red ones a little
 * then too, and fully while the car brakes. (The Stadium and Island cars'
 * pictures are black: the game gives those two no lights.)
 */
export interface CarLights {
  lamps: { value: number };
  tail: { value: number };
}
const LIGHTS = { lampsNight: 1.5, lampsDay: 0.35, tailNight: 0.35, tailDay: 0.06, brake: 1.3, fadeMs: 45 };

/** The car's lights this frame. */
export function lightCar(map: MapScene, braking: boolean, dtMs: number): void {
  const { carLights: lights, night } = map;
  lights.lamps.value = night ? LIGHTS.lampsNight : LIGHTS.lampsDay;
  const goal = braking ? LIGHTS.brake : night ? LIGHTS.tailNight : LIGHTS.tailDay;
  lights.tail.value += (goal - lights.tail.value) * (1 - Math.exp(-dtMs / LIGHTS.fadeMs));
}

function carGlow(material: THREE.MeshStandardMaterial, picture: THREE.Texture, lights: CarLights): void {
  material.emissive.set(0xffffff);
  material.emissiveMap = picture;
  const before = material.onBeforeCompile.bind(material);
  material.onBeforeCompile = (shader, renderer) => {
    before(shader, renderer);
    shader.uniforms.carLamps = lights.lamps;
    shader.uniforms.carTail = lights.tail;
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', 'uniform float carLamps;\nuniform float carTail;\n#include <common>')
      .replace(
        '#include <emissivemap_fragment>',
        `#ifdef USE_EMISSIVEMAP
          vec3 glow = texture2D( emissiveMap, vEmissiveMapUv ).rgb;
          float red = 1.0 - smoothstep( 0.2, 0.4, max( glow.g, glow.b ) / max( glow.r, 0.001 ) );
          float power = mix( carLamps, carTail, red );
          /* a lit light is its own colour, not its paint's as well (that washed the red out to pink) */
          diffuseColor.rgb *= 1.0 - 0.85 * glow.r * min( 1.0, power );
          totalEmissiveRadiance = glow * power;
        #endif`,
      );
  };
  const key = material.customProgramCacheKey.bind(material);
  material.customProgramCacheKey = () => `${key()}-glow`;
}

/*
 * The seas reach the horizon, where water mirrors the sky just above it. The
 * map's fog is darker than its sky and drew a hard line there, and the sea
 * let the empty space past its floor show through. So with the distance the
 * sea takes the sky's own colour in that direction, and lets nothing through.
 */
const SEA = { from: 250, to: 7000, share: 0.94, solidFrom: 150, solidTo: 1200 };

function seaHorizon(material: THREE.MeshStandardMaterial): void {
  const horizon: { value: THREE.CubeTexture | null } = { value: null };
  material.userData.horizon = horizon;
  material.onBeforeCompile = (shader) => {
    shader.uniforms.horizon = horizon;
    shader.vertexShader = `varying vec3 vSeaWorld;\n${shader.vertexShader}`.replace(
      '#include <project_vertex>',
      '#include <project_vertex>\n  vSeaWorld = ( modelMatrix * vec4( transformed, 1.0 ) ).xyz;',
    );
    shader.fragmentShader = `varying vec3 vSeaWorld;\nuniform samplerCube horizon;\n${shader.fragmentShader}`.replace(
      '#include <fog_fragment>',
      `#ifdef SEA_HORIZON
        vec3 seaRay = vSeaWorld - cameraPosition;
        float seaFar = length( seaRay );
        vec3 seaSky = textureCube( horizon, vec3( seaRay.x, seaFar * 0.03, seaRay.z ) ).rgb;
        gl_FragColor.rgb = mix( gl_FragColor.rgb, linearToOutputTexel( vec4( seaSky, 1.0 ) ).rgb, smoothstep( ${SEA.from}.0, ${SEA.to}.0, seaFar ) * ${SEA.share} );
        gl_FragColor.a = mix( gl_FragColor.a, 1.0, smoothstep( ${SEA.solidFrom}.0, ${SEA.solidTo}.0, seaFar ) );
      #else
        #include <fog_fragment>
      #endif`,
    );
  };
  material.customProgramCacheKey = () => 'wasmtm-sea';
}

/** Gives the seas the sky they reflect far out. */
export function setHorizon(map: MapScene, sky: THREE.CubeTexture): void {
  for (const m of map.seas) {
    (m.userData.horizon as { value: THREE.CubeTexture | null }).value = sky;
    m.defines = { ...m.defines, SEA_HORIZON: '' };
    m.needsUpdate = true;
  }
}

/* Bay's and Island's lamps: the picture of their light's beam, black around
   it. Drawn as a surface it hung black shapes under every lamp. */
const LIGHT_BEAM = /LightVolume\.dds$/i;

/*
 * A night map without a lightmap (a player's own: the install only has its
 * campaigns') has the car's ambient alone, as bright as day from every side.
 * Measured on a recording of the game: flat ground is lit, slopes and walls
 * are dark, and what faces down is black (a road's underside nobody is to see).
 */
const NIGHT_LIT = { ground: 0.62, side: 0.13, under: 0.015, falloff: 9, glow: 0.8 };
function nightLight(material: THREE.MeshLambertMaterial, glow: THREE.Texture | undefined): void {
  if (glow) {
    material.emissiveMap = glow;
    material.emissive.setScalar(NIGHT_LIT.glow);
  }
  const n = (v: number) => v.toFixed(3);
  material.onBeforeCompile = (shader) => {
    shader.fragmentShader = shader.fragmentShader.replace(
      '#include <normal_fragment_maps>',
      `#include <normal_fragment_maps>
      {
        float facing = dot(normal, normalize((viewMatrix * vec4(0.0, 1.0, 0.0, 0.0)).xyz));
        diffuseColor.rgb *= facing < 0.0
          ? mix(${n(NIGHT_LIT.side)}, ${n(NIGHT_LIT.under)}, min(1.0, -facing * 2.0))
          : ${n(NIGHT_LIT.side)} + ${n(NIGHT_LIT.ground - NIGHT_LIT.side)} * pow(facing, ${n(NIGHT_LIT.falloff)});
      }`,
    );
  };
  material.customProgramCacheKey = () => 'wasmtm-unbaked-night';
}
const SIGN_BRIGHTNESS = 0.9;

class MaterialFactory {
  private readonly lightMaps = new Map<THREE.Texture, THREE.Texture>();
  readonly created: THREE.Material[] = [];
  private readonly textures: TextureCache;
  private readonly atlas: THREE.Texture | null;
  private readonly atlasIsFactors: boolean;

  /* the mood's sky pictures (they replace the sky dome's own) */
  skyPictures: { panorama?: THREE.Texture; ceiling?: THREE.Texture } = {};

  constructor(textures: TextureCache, atlas: THREE.Texture | null, atlasIsFactors: boolean) {
    this.textures = textures;
    this.atlas = atlas;
    this.atlasIsFactors = atlasIsFactors;
  }

  /* the least light a night atlas gives (linear), from the mood's ambient */
  nightFloor = new THREE.Color(0, 0, 0);
  nightSaturation = 1;
  nightResponse = 1;
  /* a night map without a bake: lit by nightLight, its lamps and lit signs by themselves */
  unbakedNight = false;

  /* a light map samples uv1: a copy of the texture that reads that channel */
  private lightMap(texture: THREE.Texture): THREE.Texture {
    let copy = this.lightMaps.get(texture);
    if (!copy) {
      copy = texture.clone();
      copy.channel = 1;
      copy.needsUpdate = true;
      this.lightMaps.set(texture, copy);
    }
    return copy;
  }

  readonly skinMaterials: THREE.MeshStandardMaterial[] = [];
  readonly waterTextures: THREE.Texture[] = [];
  readonly seas: THREE.MeshStandardMaterial[] = [];
  readonly carLights: CarLights = { lamps: { value: LIGHTS.lampsDay }, tail: { value: LIGHTS.tailDay } };
  readonly reflective: THREE.MeshStandardMaterial[] = [];
  readonly softReflective: (THREE.MeshBasicMaterial | THREE.MeshLambertMaterial)[] = [];

  make(material: VisualMaterial, t: MaterialTextures, vehicle = false): THREE.Material {
    const blended = (material.drawFlags & DRAW_BLENDED) !== 0;
    const alphaTested = (material.drawFlags & DRAW_ALPHA_TEST) !== 0;
    const doubleSided = (material.drawFlags & DRAW_DOUBLE_SIDED) !== 0;
    const base = t.base ? this.textures.get(t.base) : undefined;
    let light: THREE.Texture | undefined;
    if (t.light === 'atlas') light = this.atlas ?? undefined;
    else if (t.light) light = this.textures.get(t.light);

    const common = {
      ...(base ? { map: base } : { color: 0xb8b8b8 }),
      side: doubleSided ? THREE.DoubleSide : THREE.FrontSide,
      transparent: blended,
      alphaTest: blended || alphaTested ? 0.5 : 0,
      /* cut-out leaves, grass blades and fences: their edges as multisample
         coverage (the scene is drawn 4x multisampled, post.ts), not a hard
         alpha test that shimmers into noise at a distance */
      alphaToCoverage: alphaTested && !blended,
      depthWrite: !blended,
    };
    let result: THREE.Material;
    if (t.sky) {
      const panorama = this.skyPictures.panorama ?? base;
      const ceiling = this.skyPictures.ceiling ?? (t.light && t.light !== 'atlas' ? this.textures.get(t.light) : undefined);
      result = skyDomeMaterial(panorama, ceiling);
      this.created.push(result);
      return result;
    }
    if (t.water) {
      /* Stadium's pools: a dark, glossy surface reflecting the map, its
         height map as moving bumps */
      const bump = base ? base.clone() : undefined;
      if (bump) {
        bump.colorSpace = THREE.NoColorSpace;
        bump.wrapS = THREE.RepeatWrapping;
        bump.wrapT = THREE.RepeatWrapping;
        bump.needsUpdate = true;
        this.waterTextures.push(bump);
      }
      const water = new THREE.MeshStandardMaterial({
        color: this.unbakedNight ? 0x09191f : 0x1f5468,
        roughness: 0.08,
        metalness: 0.1,
        transparent: true,
        opacity: 0.86,
        ...(bump ? { bumpMap: bump, bumpScale: 0.6 } : {}),
        envMapIntensity: this.unbakedNight ? 0.45 : 1.2,
      });
      seaHorizon(water);
      this.seas.push(water);
      this.reflective.push(water);
      result = water;
    } else if (t.screen && base) {
      const mask = light ? this.lightMap(light) : undefined;
      result = screenMaterial(
        {
          map: base,
          side: common.side,
          ...(mask ? { lightMap: mask, lightMapIntensity: Math.PI * SCREEN_GLOW } : {}),
        },
        t.screen.rows,
      );
    } else if (t.baseSampler === 'glow' || LIGHT_BEAM.test(t.base ?? '')) {
      /* lamps' and signs' glow and the lamps' beams, added to what is behind */
      result = new THREE.MeshBasicMaterial({
        ...(base ? { map: base } : { color: 0xffffff }),
        transparent: true,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
        side: doubleSided ? THREE.DoubleSide : THREE.FrontSide,
        fog: false,
      });
    } else if (t.base?.startsWith(SIGN) && base) {
      /* a sign with the map's picture: lit from within */
      result = new THREE.MeshBasicMaterial({ ...common, color: new THREE.Color().setScalar(SIGN_BRIGHTNESS) });
    } else if (material.visibleId & VISIBLE_BACKGROUND) {
      /* the decoration's sky (horizon clouds): over the sky dome, no fog, no light */
      result = new THREE.MeshBasicMaterial({
        ...(base ? { map: base } : { color: 0xffffff }),
        side: THREE.DoubleSide,
        transparent: true,
        depthWrite: false,
        fog: false,
        visible: !!base,
      });
    } else if (vehicle && !blended) {
      /* the car: glossy paint that reflects the map (its EnvCubic layer),
         plainer metal and rubber elsewhere */
      const samplers = new Set(material.textures.map((x) => x.sampler.toLowerCase()));
      const paint = samplers.has('envcubic');
      /* the paint under a clear coat: its colour full, the map's light
         sharp on top (the game's car shines; plain rough paint read dull) */
      const standard = paint
        ? new THREE.MeshPhysicalMaterial({
            ...common,
            roughness: 0.22,
            metalness: 0.05,
            clearcoat: 1,
            clearcoatRoughness: 0.04,
            envMapIntensity: 1.5,
          })
        : new THREE.MeshStandardMaterial({ ...common, roughness: 0.55, metalness: 0.2, envMapIntensity: 0.7 });
      carGroundOcclusion(standard);
      const glow = t.glow ? this.textures.get(t.glow) : undefined;
      if (glow) carGlow(standard, glow, this.carLights);
      this.reflective.push(standard);
      if (paint && !/Detail/i.test(t.base ?? '')) this.skinMaterials.push(standard);
      result = standard;
    } else if (light && t.light === 'atlas' && this.atlasIsFactors) {
      result = this.soft(material, dayAtlasMaterial({ ...common, lightMap: this.lightMap(light), lightMapIntensity: DAY_ATLAS_SCALE }));
    } else if (light && t.light === 'atlas') {
      /* the map's bake is the whole light: ignore the scene lights */
      const params = { ...common, lightMap: this.lightMap(light), lightMapIntensity: Math.PI * ATLAS_SCALE };
      result = this.soft(material, nightAtlasMaterial(params, this.nightFloor, this.nightSaturation, this.nightResponse));
    } else {
      /* the mood's sun and ambient, plus a block's baked light when it has one */
      result = new THREE.MeshLambertMaterial({
        ...common,
        ...(light ? { lightMap: this.lightMap(light), lightMapIntensity: Math.PI * BLOCK_LIGHT_SCALE } : {}),
      });
      if (!vehicle && this.unbakedNight) {
        const glow = t.glow ? this.textures.get(t.glow) : undefined;
        nightLight(result as THREE.MeshLambertMaterial, glow);
      }
    }
    this.created.push(result);
    return result;
  }

  /* a baked block with the game's soft reflection: the sky and the stadium
     faintly on its surface (what keeps the stands' near-black walls from
     reading as holes); the cube map comes later (setSoftReflections) */
  private soft<M extends THREE.MeshBasicMaterial | THREE.MeshLambertMaterial>(visual: VisualMaterial, material: M): M {
    if (!visual.textures.some((t) => t.sampler.toLowerCase() === 'reflectsoft')) return material;
    softReflection(material);
    this.softReflective.push(material);
    return material;
  }

  dispose(): void {
    for (const m of this.created) m.dispose();
    for (const t of this.waterTextures) t.dispose();
    /* the copies share their image with the cached texture: dispose only the copies */
    for (const copy of this.lightMaps.values()) copy.dispose();
  }
}

function addSet(
  target: THREE.Object3D,
  set: VisualSet,
  factory: MaterialFactory,
  hasAtlas: boolean,
  geometries: THREE.BufferGeometry[],
  groupFor?: (key: string) => THREE.Object3D,
  rig?: { key: (i: VisualSet['instances'][number]) => string; offset: (i: VisualSet['instances'][number]) => [number, number, number] | null },
  vehicle = false,
): void {
  const textures = set.materials.map((m) => materialTextures(m, hasAtlas));
  /* the Rally car's lenses are a part of their own, with the details' picture
     but without naming what glows on it: the same as on the others */
  if (vehicle) for (const t of textures) t.glow ??= textures.find((o) => o.glow && o.base === t.base)?.glow;
  const materials = new Map<number, THREE.Material>();
  for (const { key, material, geometry } of buildGeometries(set, {
    uvs: (m) => textures[m].uvs,
    key: rig?.key,
    offset: rig?.offset,
  })) {
    let mat = materials.get(material);
    if (!mat) {
      mat = factory.make(set.materials[material], textures[material], vehicle);
      materials.set(material, mat);
    }
    geometries.push(geometry);
    const mesh = new THREE.Mesh(geometry, mat);
    mesh.userData.material = material;
    /* for the tests' pick(): which of the game's materials this is */
    mesh.userData.visual = set.materials[material];
    mesh.userData.textures = textures[material];
    if (set.materials[material].visibleId & VISIBLE_BACKGROUND) mesh.renderOrder = -0.5;
    if (textures[material].sky) {
      mesh.renderOrder = -0.9;
      mesh.frustumCulled = false;
    }
    (groupFor?.(key) ?? target).add(mesh);
  }
}

/* A dome coloured from the sky picture: v = 0 below the horizon, about
   1/8 at the horizon, up to the zenith. */
/*
 * The sun's glow, in the light's colour: a small bright disc, hidden by
 * whatever stands in front of it, bright past the bloom threshold
 * (post.ts) so it blooms over their edges; and a wide halo over everything,
 * as glare washes over the stands in the game's low sunsets. Far out along
 * the light. The moon's is smaller and fainter. Two sprites.
 */
const SUN_GLOW_DISTANCE = 20000;
const SUN_GLOW_SIZE = 12000; // the halo's width at that distance
const SUN_CORE_INTENSITY = 4;
const SUN_HALO_INTENSITY = 0.55;
const MOON_SCALE = 0.25;

const glowPictures = new Map<string, THREE.DataTexture>();
export function glowPicture(kind: 'core' | 'halo'): THREE.DataTexture {
  let picture = glowPictures.get(kind);
  if (picture) return picture;
  const n = 128;
  const data = new Uint8Array(n * n * 4);
  for (let y = 0; y < n; y++) {
    for (let x = 0; x < n; x++) {
      const dx = (x + 0.5) / n - 0.5;
      const dy = (y + 0.5) / n - 0.5;
      const r = Math.sqrt(dx * dx + dy * dy) * 2; // 0 centre .. 1 edge
      const fade = Math.max(0, 1 - r) ** 2; // nothing at the quad's edge
      const v = kind === 'core' ? Math.exp(-(r * r) / 0.004) : (Math.exp(-r * 7) * 0.6 + Math.exp(-r * 2.2) * 0.4) * fade;
      const i = (y * n + x) * 4;
      data[i] = data[i + 1] = data[i + 2] = Math.round(Math.min(1, v) * 255);
      data[i + 3] = 255;
    }
  }
  picture = new THREE.DataTexture(data, n, n, THREE.RGBAFormat);
  picture.colorSpace = THREE.NoColorSpace;
  picture.magFilter = THREE.LinearFilter;
  picture.minFilter = THREE.LinearMipmapLinearFilter;
  picture.generateMipmaps = true;
  picture.needsUpdate = true;
  glowPictures.set(kind, picture);
  return picture;
}

function makeSunGlow(lighting: Lighting | null): THREE.Group | null {
  if (!lighting) return null;
  const scale = lighting.isMoon ? MOON_SCALE : 1;
  const sprite = (kind: 'core' | 'halo', intensity: number, size: number) => {
    const material = new THREE.SpriteMaterial({
      map: glowPicture(kind),
      color: srgb(lighting.light).multiplyScalar(intensity * scale),
      blending: THREE.AdditiveBlending,
      transparent: true,
      depthWrite: false,
      depthTest: kind === 'core',
      fog: false,
    });
    const glow = new THREE.Sprite(material);
    glow.scale.setScalar(size);
    glow.renderOrder = kind === 'core' ? 1 : 2;
    glow.frustumCulled = false;
    return glow;
  };
  const group = new THREE.Group();
  group.name = 'sun glow';
  group.add(sprite('halo', SUN_HALO_INTENSITY, SUN_GLOW_SIZE * (lighting.isMoon ? 0.5 : 1)), sprite('core', SUN_CORE_INTENSITY, SUN_GLOW_SIZE * 0.12));
  /* towards the light: against the direction it travels */
  group.userData.toSun = new THREE.Vector3(...lighting.direction).normalize().negate();
  return group;
}

/** Keeps the sun's glow far out along the light from the camera. */
export function placeSunGlow(glow: THREE.Group, camera: THREE.Camera): void {
  const toSun = glow.userData.toSun as THREE.Vector3;
  glow.position.copy(camera.position).addScaledVector(toSun, SUN_GLOW_DISTANCE);
  /* below the horizon: none */
  glow.visible = toSun.y > -0.05;
}

function disposeSunGlow(glow: THREE.Group | null): void {
  for (const child of glow?.children ?? []) (child as THREE.Sprite).material.dispose();
}

/* a colour pulled towards its own grey (saturation 0..1) */
function grey(color: THREE.Color, saturation: number): THREE.Color {
  const l = 0.2126 * color.r + 0.7152 * color.g + 0.0722 * color.b;
  return color.setRGB(l + (color.r - l) * saturation, l + (color.g - l) * saturation, l + (color.b - l) * saturation);
}

const NIGHT_AMBIENT_BOOST = 2.2;
/* the night sky's gradient, darker and greyer: the mood's is a lit navy,
   the game's night sky nearly black behind the floodlit stadium */
const NIGHT_SKY_LEVEL = 0.4;

/*
 * A day sky's look: the mood's column (A01's Sunset: grey-blue above a brown
 * horizon) more saturated and brighter, blending to a clear blue above the
 * horizon, as the game's shots show it (tuned by eye). Night skies keep
 * their own darkened column.
 */
const DAY_SKY_SATURATION = 1.4;
const DAY_SKY_GAIN = 1.3;
const DAY_SKY_BLUE = new THREE.Color(0.16, 0.36, 0.85);
const DAY_SKY_BLUE_SHARE = 0.8;
/* the day's clouds: thinner and whiter, the blue through them (night as is) */
export const DAY_CLOUD_OPACITY = 0.6;
export const DAY_CLOUD_SATURATION = 0.3;

/*
 * A dark night: the moods whose light is the moon, or whose sky is dark.
 * Stadium's Sunset is a "night" mood to the game (its bake is the whole
 * light, as a night's), but a lit evening: its sky, ambient and bake keep
 * their colour, where a dark night's are greyed and its ambient raised.
 */
export function isDarkNight(lighting: Lighting | null): boolean {
  if (!lighting?.isNight) return false;
  if (lighting.isMoon) return true;
  const sky = lighting.sky.map(srgb);
  const mean = sky.reduce((s, c) => s + 0.2126 * c.r + 0.7152 * c.g + 0.0722 * c.b, 0) / Math.max(1, sky.length);
  return sky.length === 0 || mean < 0.08;
}

function makeSky(lighting: Lighting | null): THREE.Mesh {
  const geometry = new THREE.SphereGeometry(30000, 32, 24);
  const position = geometry.getAttribute('position');
  const colors = new Float32Array(position.count * 3);
  const samples = lighting?.sky.length ? lighting.sky.map(srgb) : [new THREE.Color(0x87ceeb)];
  const day = !isDarkNight(lighting);
  if (!day) for (const c of samples) grey(c, 0.5).multiplyScalar(NIGHT_SKY_LEVEL);
  if (day) for (const c of samples) grey(c, DAY_SKY_SATURATION);
  const color = new THREE.Color();
  for (let i = 0; i < position.count; i++) {
    const elevation = position.getY(i) / 30000; // sin of the elevation
    const v = elevation < 0 ? 0.125 * (1 + Math.max(-1, elevation * 4)) : 0.125 + 0.875 * elevation;
    const f = Math.max(0, Math.min(samples.length - 1, v * samples.length - 0.5));
    const a = Math.floor(f);
    const b = Math.min(samples.length - 1, a + 1);
    color.copy(samples[a]).lerp(samples[b], f - a);
    if (day) color.lerp(DAY_SKY_BLUE, Math.min(1, Math.max(0, elevation * 1.6)) * DAY_SKY_BLUE_SHARE).multiplyScalar(DAY_SKY_GAIN);
    colors[i * 3] = color.r;
    colors[i * 3 + 1] = color.g;
    colors[i * 3 + 2] = color.b;
  }
  geometry.setAttribute('color', new THREE.BufferAttribute(colors, 3));
  const sky = new THREE.Mesh(
    geometry,
    new THREE.MeshBasicMaterial({ vertexColors: true, side: THREE.BackSide, fog: false, depthWrite: false }),
  );
  sky.renderOrder = -1;
  sky.frustumCulled = false;
  return sky;
}

/*
 * The other environments' sky dome (all but Stadium): a mesh of the
 * decoration whose "Panorama" (uv set 1) is opaque at the horizon and fades
 * out towards the zenith, where its tiled "Clouds" ceiling (uv set 0) shows
 * through. The mood's skin swaps in its SkyPanoramic and SkyCeiling. Not lit
 * and not fogged; drawn first, behind everything.
 */
function skyDomeMaterial(panorama: THREE.Texture | undefined, ceiling: THREE.Texture | undefined): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    uniforms: {
      panorama: { value: panorama ?? null },
      ceiling: { value: ceiling ?? null },
      hasPanorama: { value: panorama ? 1 : 0 },
      hasCeiling: { value: ceiling ? 1 : 0 },
    },
    vertexShader: /* glsl */ `
      attribute vec2 uv1;
      varying vec2 vPanorama;
      varying vec2 vCeiling;
      void main() {
        vPanorama = uv;
        vCeiling = uv1;
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
      }`,
    fragmentShader: /* glsl */ `
      uniform sampler2D panorama;
      uniform sampler2D ceiling;
      uniform float hasPanorama;
      uniform float hasCeiling;
      varying vec2 vPanorama;
      varying vec2 vCeiling;
      void main() {
        vec4 p = hasPanorama > 0.5 ? texture2D(panorama, vPanorama) : vec4(0.53, 0.81, 0.92, 1.0);
        vec3 c = hasCeiling > 0.5 ? texture2D(ceiling, vCeiling).rgb : p.rgb;
        gl_FragColor = vec4(mix(c, p.rgb, p.a), 1.0);
        #include <colorspace_fragment>
      }`,
    side: THREE.DoubleSide,
    depthWrite: false,
    fog: false,
  });
}

const CELL_SIZE = 192;
/* Stadium's grass ("FenceA" layers over the grass blocks): over a million
   triangles on a map; the game fades it out with distance (its FadeXZ), so it
   is cut finer and drawn only near the camera (GRASS_DISTANCE, main.ts) */
const GRASS_CELL_SIZE = 64;
export const GRASS_DISTANCE = 160;

/* An instance's grid cell (from its mesh's centre in the world), per material. */
function cellKey(set: VisualSet, cellSize: (material: number) => number): (i: VisualSet['instances'][number]) => string {
  const centres = new Map<number, [number, number, number]>();
  const centre = (m: number): [number, number, number] => {
    let c = centres.get(m);
    if (!c) {
      const p = set.meshes[m].positions;
      const lo = [Infinity, Infinity, Infinity];
      const hi = [-Infinity, -Infinity, -Infinity];
      for (let i = 0; i < p.length; i += 3) {
        for (let a = 0; a < 3; a++) {
          lo[a] = Math.min(lo[a], p[i + a]);
          hi[a] = Math.max(hi[a], p[i + a]);
        }
      }
      c = p.length ? [(lo[0] + hi[0]) / 2, (lo[1] + hi[1]) / 2, (lo[2] + hi[2]) / 2] : [0, 0, 0];
      centres.set(m, c);
    }
    return c;
  };
  return (i) => {
    const [x, y, z] = centre(i.mesh);
    const r = i.r;
    const wx = r[0] * x + r[1] * y + r[2] * z + i.t[0];
    const wz = r[6] * x + r[7] * y + r[8] * z + i.t[2];
    const size = cellSize(i.material);
    return `${i.material}:${Math.floor(wx / size)}:${Math.floor(wz / size)}`;
  };
}

export function buildScene(
  visuals: VisualBlob,
  textures: TextureCache,
  atlas: THREE.Texture | null,
  lighting: Lighting | null,
): MapScene {
  const factory = new MaterialFactory(textures, atlas, lighting !== null && !lighting.isNight);
  const dark = isDarkNight(lighting);
  if (lighting) factory.nightFloor = grey(srgb(lighting.ambient), dark ? NIGHT_LIGHT_SATURATION : 1).multiplyScalar(NIGHT_AMBIENT_FLOOR);
  if (dark) {
    factory.nightSaturation = NIGHT_LIGHT_SATURATION;
    factory.nightResponse = NIGHT_LIGHT_RESPONSE;
    factory.unbakedNight = !atlas;
  }
  factory.skyPictures = {
    panorama: lighting?.panorama ? textures.get(lighting.panorama) : undefined,
    ceiling: lighting?.ceiling ? textures.get(lighting.ceiling) : undefined,
  };
  const geometries: THREE.BufferGeometry[] = [];
  const hasAtlas = atlas !== null;

  const track = new THREE.Group();
  track.name = 'track';
  /* the track in grid cells per material, so that the parts out of view
     are culled (one mesh per material drew the whole map every frame) */
  const trackTextures = visuals.track.materials.map((m) => materialTextures(m, hasAtlas));
  const isGrass = (m: number) => trackTextures[m]?.baseSampler === 'fencea';
  addSet(track, visuals.track, factory, hasAtlas, geometries, undefined, {
    key: cellKey(visuals.track, (m) => (isGrass(m) ? GRASS_CELL_SIZE : CELL_SIZE)),
    offset: () => null,
  });
  const grass: THREE.Mesh[] = [];
  const skyMeshes: THREE.Mesh[] = [];
  track.traverse((o) => {
    const mesh = o as THREE.Mesh;
    if (mesh.isMesh && ((mesh.userData.textures as MaterialTextures | undefined)?.sky || (mesh.userData.visual as VisualMaterial | undefined)?.visibleId! & VISIBLE_BACKGROUND)) skyMeshes.push(mesh);
    if (mesh.isMesh && mesh.userData.material !== undefined && isGrass(mesh.userData.material as number)) grass.push(mesh);
  });

  const car = new THREE.Group();
  car.name = 'car';
  const wheels: WheelRig[] = visuals.wheels.map((w) => ({
    simWheel: w.simWheel,
    steers: w.steers,
    rolling: w.rollingPivot ? new THREE.Group() : null,
    steering: w.steeringPivot ? new THREE.Group() : null,
    rollingPivot: w.rollingPivot ? new THREE.Vector3(...w.rollingPivot) : new THREE.Vector3(),
    steeringPivot: w.steeringPivot ? new THREE.Vector3(...w.steeringPivot) : new THREE.Vector3(),
  }));
  wheels.forEach((w, i) => {
    if (w.rolling) w.rolling.name = `wheel-rolling-${i}`;
    if (w.steering) w.steering.name = `wheel-steering-${i}`;
  });
  for (const w of wheels) {
    if (w.rolling) {
      w.rolling.position.copy(w.rollingPivot);
      car.add(w.rolling);
    }
    if (w.steering) {
      w.steering.position.copy(w.steeringPivot);
      car.add(w.steering);
    }
  }
  if (visuals.vehicle) {
    const wheelGroup = (wheel: number, role: number): THREE.Group | null => {
      const rig = wheels[wheel];
      if (!rig) return null;
      return role === WHEEL_ROLE_ROLLING ? rig.rolling : role === WHEEL_ROLE_STEERING ? rig.steering : null;
    };
    addSet(car, visuals.vehicle, factory, false, geometries, (key) => {
      const [, wheel, role] = key.split('|').map(Number);
      return wheelGroup(wheel, role) ?? car;
    }, {
      key: (i) => `${i.material}|${i.wheel === NONE ? -1 : i.wheel}|${i.wheelRole}`,
      offset: (i) => {
        const g = i.wheel === NONE ? null : wheelGroup(i.wheel, i.wheelRole);
        return g ? [g.position.x, g.position.y, g.position.z] : null;
      },
    }, true);
  }

  const sun = new THREE.DirectionalLight(lighting ? srgb(lighting.light) : 0xffffff, Math.PI);
  const direction = lighting ? new THREE.Vector3(...lighting.direction) : new THREE.Vector3(-0.4, -1, -0.3);
  direction.normalize();
  sun.position.copy(direction).multiplyScalar(-1000);
  sun.target.position.set(0, 0, 0);
  /* a shadow map for the car alone (main.ts keeps the sun over the car):
     the wheels and body shade its underside */
  sun.castShadow = true;
  sun.shadow.mapSize.set(1024, 1024);
  sun.shadow.camera.left = -3.5;
  sun.shadow.camera.right = 3.5;
  sun.shadow.camera.top = 3.5;
  sun.shadow.camera.bottom = -3.5;
  sun.shadow.camera.near = 20;
  sun.shadow.camera.far = 60;
  sun.shadow.bias = -0.0004;
  sun.shadow.normalBias = 0.03;
  sun.shadow.radius = 3;
  car.traverse((o) => {
    if ((o as THREE.Mesh).isMesh) {
      o.castShadow = true;
      o.receiveShadow = true;
    }
  });
  /* at night the lit (not baked) things, the car above all, get a neutral,
     stronger ambient: the mood's is dark and tinted, and the car drove as a
     black shape under the floodlights */
  const ambient = new THREE.AmbientLight(
    lighting ? grey(srgb(lighting.ambient), dark ? NIGHT_LIGHT_SATURATION : 1) : 0x808080,
    Math.PI * (dark ? NIGHT_AMBIENT_BOOST : 1),
  );

  const fogColor = lighting ? srgb(lighting.fog.color) : new THREE.Color(0x87ceeb);
  const fog = new THREE.Fog(fogColor, lighting?.fog.start ?? 100, lighting?.fog.end || 4000);
  const background = lighting?.sky.length ? srgb(lighting.sky[1]) : fogColor.clone();
  if (dark) grey(background, 0.5).multiplyScalar(NIGHT_SKY_LEVEL);

  const sky = makeSky(lighting);
  geometries.push(sky.geometry);
  const sunGlow = makeSunGlow(lighting);

  return {
    track,
    car,
    wheels,
    grass,
    skinMaterials: factory.skinMaterials,
    waterTextures: factory.waterTextures,
    carLights: factory.carLights,
    night: lighting?.isNight ?? false,
    /* only a sea under a sky dome reaches a horizon (Stadium's pools do not) */
    seas: skyMeshes.length ? factory.seas : [],
    skyMeshes,
    reflective: factory.reflective,
    softReflective: factory.softReflective,
    sky,
    sunGlow,
    sun,
    ambient,
    fog,
    background,
    dispose() {
      for (const g of geometries) g.dispose();
      factory.dispose();
      (sky.material as THREE.Material).dispose();
      disposeSunGlow(sunGlow);
    },
  };
}

const steerQ = new THREE.Quaternion();
const spinQ = new THREE.Quaternion();
const Y = new THREE.Vector3(0, 1, 0);
const X = new THREE.Vector3(1, 0, 0);

/** Per-frame wheel state: 4 floats per simulation wheel (see tmuf_web_get_wheels). */
export function poseWheels(rigs: WheelRig[], wheels: Float32Array, count: number, steerSign: number): void {
  for (const rig of rigs) {
    if (rig.simWheel >= count) continue;
    const o = 1 + rig.simWheel * 4;
    const steer = rig.steers ? wheels[o] * steerSign : 0;
    const spin = wheels[o + 1];
    const suspension = wheels[o + 2];
    steerQ.setFromAxisAngle(Y, steer);
    if (rig.rolling) {
      spinQ.setFromAxisAngle(X, spin);
      rig.rolling.quaternion.copy(steerQ).multiply(spinQ);
      rig.rolling.position.copy(rig.rollingPivot);
      rig.rolling.position.y += suspension;
    }
    if (rig.steering) {
      rig.steering.quaternion.copy(steerQ);
      rig.steering.position.copy(rig.steeringPivot);
      rig.steering.position.y += suspension;
    }
  }
}

/** A see-through copy of the car for a ghost, with its own wheel rigs. */
export function ghostCar(map: MapScene): { car: THREE.Group; wheels: WheelRig[]; dispose(): void } {
  const car = map.car.clone(true);
  const materials = new Map<THREE.Material, THREE.Material>();
  car.traverse((object) => {
    const mesh = object as THREE.Mesh;
    if (!mesh.isMesh) return;
    const original = mesh.material as THREE.Material;
    let ghost = materials.get(original);
    if (!ghost) {
      ghost = original.clone();
      ghost.transparent = true;
      ghost.opacity = 0.35;
      ghost.depthWrite = false;
      materials.set(original, ghost);
    }
    mesh.material = ghost;
    mesh.renderOrder = 2;
  });
  const wheels = map.wheels.map((rig, i) => ({
    ...rig,
    rolling: rig.rolling ? (car.getObjectByName(`wheel-rolling-${i}`) as THREE.Group) : null,
    steering: rig.steering ? (car.getObjectByName(`wheel-steering-${i}`) as THREE.Group) : null,
  }));
  car.name = 'ghost';
  car.traverse((o) => {
    o.castShadow = false;
    o.receiveShadow = false;
  });
  return {
    car,
    wheels,
    dispose() {
      for (const m of materials.values()) m.dispose();
    },
  };
}

/*
 * The car's undersides see the road, not the sky: its ambient and reflected
 * light fall off as a surface faces down (to 35% facing straight down), so
 * the body is lit on top and dark underneath, as in the game.
 */
/*
 * The car's light: less of the mood's ambient, more of its sun. The maps'
 * ambient is strong (A01: 6.9 against the sun's 3.1) to light the blocks'
 * shadows, and on the car it lit every side alike: flat, dull paint. The
 * game's car is shaded, lit side and shadowed side apart (tuned by eye).
 */
export const CAR_AMBIENT = 0.5;
export const CAR_SUN = 1.4;

function carGroundOcclusion(material: THREE.MeshStandardMaterial): void {
  material.onBeforeCompile = (shader) => {
    shader.fragmentShader = shader.fragmentShader.replace(
      '#include <lights_fragment_end>',
      `#include <lights_fragment_end>
        {
          float facingUp = inverseTransformDirection(normal, viewMatrix).y;
          float sky = mix(0.35, 1.0, smoothstep(-0.8, 0.6, facingUp));
          reflectedLight.indirectDiffuse *= sky * ${CAR_AMBIENT.toFixed(2)};
          reflectedLight.indirectSpecular *= sky;
          reflectedLight.directDiffuse *= ${CAR_SUN.toFixed(2)};
          reflectedLight.directSpecular *= ${CAR_SUN.toFixed(2)};
        }`,
    );
  };
  material.customProgramCacheKey = () => 'wasmtm-car-occlusion';
}

/*
 * The car's shadow as the game draws it: a top-down picture of the car
 * (StadiumCarShadowProj) projected on the ground under it, darker the closer
 * the car is. The picture is white where there is no shadow: drawn as black
 * at opacity (1 - picture).
 */
const MARKS_SIGN = -1;

export class CarShadow {
  readonly mesh: THREE.Mesh;
  private readonly material: THREE.ShaderMaterial;

  /**
   * width/length: the picture's size on the ground; wheelCentre: the wheels'
   * centre in the car's frame; marksForward: how far the picture's wheel
   * marks sit ahead of its centre.
   */
  constructor(texture: THREE.Texture, width: number, length: number, wheelCentre = new THREE.Vector3(), marksForward = 0) {
    this.material = new THREE.ShaderMaterial({
      uniforms: { map: { value: texture }, strength: { value: 1 } },
      vertexShader: `varying vec2 vUv; void main() { vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }`,
      fragmentShader: `uniform sampler2D map; uniform float strength; varying vec2 vUv;
        void main() { float c = texture2D(map, vUv).g; gl_FragColor = vec4(0.0, 0.0, 0.0, (1.0 - c) * strength); }`,
      transparent: true,
      depthWrite: false,
      polygonOffset: true,
      polygonOffsetFactor: -4,
      polygonOffsetUnits: -4,
    });
    /* the plane lies in the car's x/z: x across, z forward (the picture's top is the car's front) */
    const geometry = new THREE.PlaneGeometry(width, length);
    geometry.rotateX(-Math.PI / 2);
    geometry.rotateY(Math.PI);
    geometry.translate(wheelCentre.x, 0, wheelCentre.z - MARKS_SIGN * marksForward);
    this.mesh = new THREE.Mesh(geometry, this.material);
    this.mesh.renderOrder = 1;
    this.mesh.frustumCulled = false;
  }

  /** Places the shadow at the ground point below the car (distance along -up), or hides it. */
  update(
    position: THREE.Vector3,
    quaternion: THREE.Quaternion,
    up: THREE.Vector3,
    groundDistance: number | null,
  ): void {
    if (groundDistance === null || groundDistance > 6) {
      this.mesh.visible = false;
      return;
    }
    this.mesh.visible = true;
    this.mesh.position.copy(position).addScaledVector(up, -groundDistance + 0.02);
    this.mesh.quaternion.copy(quaternion);
    /* soft, as the game's: a darkening under the car, not black shapes */
    this.material.uniforms.strength.value = Math.max(0, 1 - groundDistance / 6) * 0.7;
  }

  dispose(): void {
    this.mesh.geometry.dispose();
    (this.material.uniforms.map.value as THREE.Texture).dispose();
    this.material.dispose();
  }
}
