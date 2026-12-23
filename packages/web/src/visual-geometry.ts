/*
 * Builds merged, transformed THREE.BufferGeometry from the parsed visual
 * blob: one geometry per draw key (by default the material), with every
 * instance expanded on the CPU, so a map costs one draw per material.
 *
 * Each geometry gets position, normal, uv (the base texture's coordinates)
 * and, when the material has baked light, uv1 (the light map's).
 */
import * as THREE from 'three';

import { NONE, TEXCOORD_GENERATED, type VisualInstance, type VisualMaterial, type VisualSet } from './visuals';

/* How a material's base and light textures find their coordinates. */
export type UvSource =
  | { kind: 'set'; set: number; transform: Float32Array | null }
  /* coordinates generated from the world position on the XZ plane */
  | { kind: 'planar'; transform: Float32Array | null }
  /* the lightmap atlas: the instance's placement applied to a uv set */
  | { kind: 'atlas'; set: number }
  | { kind: 'none' };

export interface MaterialUvs {
  base: UvSource;
  light: UvSource;
}

export interface MaterialGeometry {
  key: string;
  material: number;
  geometry: THREE.BufferGeometry;
}

export interface BuildOptions {
  /* the coordinates each material uses */
  uvs: (material: number) => MaterialUvs;
  /* groups instances: one geometry per key (default: the material) */
  key?: (instance: VisualInstance) => string;
  /* moves an instance's vertices after its transform (e.g. into a wheel's frame) */
  offset?: (instance: VisualInstance) => [number, number, number] | null;
}

interface Buffers {
  material: number;
  positions: Float32Array;
  normals: Float32Array;
  uvs: Float32Array;
  uv1s: Float32Array | null;
  indices: Uint32Array;
  vertexOffset: number;
  indexOffset: number;
}

function drawable(set: VisualSet, instance: VisualInstance): boolean {
  if (!instance.draw || instance.material === NONE) return false;
  const material = set.materials[instance.material];
  const mesh = set.meshes[instance.mesh];
  return !!material && !material.hidden && !!mesh && mesh.vertexCount > 0 && mesh.indexCount > 0;
}

/* u' = m0 u + m2 v + m4, v' = m1 u + m3 v + m5 (the stored 2x3 texcoord transform) */
function applyTransform(t: Float32Array | null, u: number, v: number): [number, number] {
  if (!t) return [u, v];
  return [t[0] * u + t[2] * v + t[4], t[1] * u + t[3] * v + t[5]];
}

export function buildGeometries(set: VisualSet, options: BuildOptions): MaterialGeometry[] {
  const keyOf = options.key ?? ((instance: VisualInstance) => String(instance.material));
  const totals = new Map<string, { material: number; vertices: number; indices: number }>();

  for (const instance of set.instances) {
    if (!drawable(set, instance)) continue;
    const mesh = set.meshes[instance.mesh];
    const key = keyOf(instance);
    let total = totals.get(key);
    if (!total) {
      total = { material: instance.material, vertices: 0, indices: 0 };
      totals.set(key, total);
    }
    total.vertices += mesh.vertexCount;
    total.indices += mesh.indexCount;
  }

  const buffers = new Map<string, Buffers>();
  for (const [key, total] of totals) {
    const uvs = options.uvs(total.material);
    buffers.set(key, {
      material: total.material,
      positions: new Float32Array(total.vertices * 3),
      normals: new Float32Array(total.vertices * 3),
      uvs: new Float32Array(total.vertices * 2),
      uv1s: uvs.light.kind === 'none' ? null : new Float32Array(total.vertices * 2),
      indices: new Uint32Array(total.indices),
      vertexOffset: 0,
      indexOffset: 0,
    });
  }

  const uvCache = new Map<number, MaterialUvs>();
  for (const instance of set.instances) {
    if (!drawable(set, instance)) continue;
    const mesh = set.meshes[instance.mesh];
    const out = buffers.get(keyOf(instance))!;
    let uvs = uvCache.get(instance.material);
    if (!uvs) {
      uvs = options.uvs(instance.material);
      uvCache.set(instance.material, uvs);
    }

    const r = instance.r;
    const offset = options.offset?.(instance) ?? null;
    const tx = instance.t[0] - (offset ? offset[0] : 0);
    const ty = instance.t[1] - (offset ? offset[1] : 0);
    const tz = instance.t[2] - (offset ? offset[2] : 0);
    const baseVertex = out.vertexOffset;

    const coords = (source: UvSource, target: Float32Array, o: number, v: number, wx: number, wz: number) => {
      let u = 0;
      let w = 0;
      if (source.kind === 'set' || source.kind === 'atlas') {
        const dims = mesh.uvDims[source.set] ?? 0;
        if (dims >= 1) u = mesh.uvSets[source.set][v * dims];
        if (dims >= 2) w = mesh.uvSets[source.set][v * dims + 1];
        if (source.kind === 'set') {
          [u, w] = applyTransform(source.transform, u, w);
        } else if (instance.lightmap) {
          u = instance.lightmap.scale[0] * u + instance.lightmap.offset[0];
          w = instance.lightmap.scale[1] * w + instance.lightmap.offset[1];
        }
      } else if (source.kind === 'planar') {
        [u, w] = applyTransform(source.transform, wx, wz);
      }
      target[o * 2] = u;
      target[o * 2 + 1] = w;
    };

    for (let v = 0; v < mesh.vertexCount; v++) {
      const x = mesh.positions[v * 3 + 0];
      const y = mesh.positions[v * 3 + 1];
      const z = mesh.positions[v * 3 + 2];
      const o = out.vertexOffset + v;
      const wx = r[0] * x + r[1] * y + r[2] * z + instance.t[0];
      const wz = r[6] * x + r[7] * y + r[8] * z + instance.t[2];
      out.positions[o * 3 + 0] = r[0] * x + r[1] * y + r[2] * z + tx;
      out.positions[o * 3 + 1] = r[3] * x + r[4] * y + r[5] * z + ty;
      out.positions[o * 3 + 2] = r[6] * x + r[7] * y + r[8] * z + tz;

      const nx = mesh.normals[v * 3 + 0];
      const ny = mesh.normals[v * 3 + 1];
      const nz = mesh.normals[v * 3 + 2];
      let mx = r[0] * nx + r[1] * ny + r[2] * nz;
      let my = r[3] * nx + r[4] * ny + r[5] * nz;
      let mz = r[6] * nx + r[7] * ny + r[8] * nz;
      const len = Math.hypot(mx, my, mz);
      if (len > 1e-8) {
        mx /= len;
        my /= len;
        mz /= len;
      } else {
        mx = 0;
        my = 0;
        mz = 1;
      }
      out.normals[o * 3 + 0] = mx;
      out.normals[o * 3 + 1] = my;
      out.normals[o * 3 + 2] = mz;

      coords(uvs.base, out.uvs, o, v, wx, wz);
      if (out.uv1s) coords(uvs.light, out.uv1s, o, v, wx, wz);
    }

    for (let i = 0; i < mesh.indexCount; i++) {
      out.indices[out.indexOffset + i] = baseVertex + mesh.indices[i];
    }
    out.vertexOffset += mesh.vertexCount;
    out.indexOffset += mesh.indexCount;
  }

  const result: MaterialGeometry[] = [];
  for (const [key, out] of buffers) {
    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute('position', new THREE.BufferAttribute(out.positions, 3));
    geometry.setAttribute('normal', new THREE.BufferAttribute(out.normals, 3));
    geometry.setAttribute('uv', new THREE.BufferAttribute(out.uvs, 2));
    if (out.uv1s) geometry.setAttribute('uv1', new THREE.BufferAttribute(out.uv1s, 2));
    geometry.setIndex(new THREE.BufferAttribute(out.indices, 1));
    geometry.computeBoundingSphere();
    result.push({ key, material: out.material, geometry });
  }
  return result;
}

/* ---- which textures and coordinates a material uses ---- */

export interface MaterialTextures {
  /* base colour */
  base: string | null;
  /* the sampler the base colour comes from (lower case; "glow" is additive) */
  baseSampler: string;
  /* Stadium's water: the base is its height map (wave bumps), on world XZ */
  water: boolean;
  /* the environment's sky dome: the base is its "Panorama", the light slot
     (uv1) its "Clouds" ceiling; the mood's skin replaces both pictures */
  sky: boolean;
  /* baked light: a block's "Lighting" picture, or the map's lightmap atlas */
  light: string | 'atlas' | null;
  /* an LED advert screen (base is the advert, light its LED "Mask" on the
     mask's uv set): how many rows of advert it shows; null for anything else */
  screen: { rows: number } | null;
  /* what glows of it by itself ("SelfIllum"), on the base's coordinates */
  glow?: string | null;
  uvs: MaterialUvs;
}

/* in order of preference; "soil" is the dirt road's, "" a few props' unnamed
   one. The cars have their paint as "Diffuse_Gloss" and their glass as
   "Translucent"; all but Island's have it as "Diffuse" too. */
const BASE_SAMPLERS = ['diffuse', 'diffuse_gloss', 'advert', 'blend1', 'fencea', 'layer 0', 'horizonclouds', 'soil', 'glow', '', 'translucent'];
/* the coordinates the game generates from the world position on XZ */
const GENERATE_PLANAR_XZ = 4;

/*
 * Stadium's circuit screens carry a black placeholder as their "Advert": the
 * game paints the race adverts from Interface/Advertising onto them while it
 * runs. The placeholder is 4:1 and the adverts 8:1, so a screen shows two
 * rows of advert (the long walls only use the top row).
 */
const SCREEN_PLACEHOLDER = /Stadium\/Media\/Texture\/Image\/StadiumCircuitScreen\.dds$/i;
const CIRCUIT_AD = 'Interface/Advertising/RaceAd8x1A.dds';

function sourceFor(texcoord: number, generate: number, transform: Float32Array | null): UvSource {
  if (texcoord === TEXCOORD_GENERATED) {
    return generate === GENERATE_PLANAR_XZ ? { kind: 'planar', transform } : { kind: 'none' };
  }
  return { kind: 'set', set: texcoord, transform };
}

export function materialTextures(material: VisualMaterial, hasAtlas: boolean): MaterialTextures {
  const bySampler = new Map(material.textures.map((t) => [t.sampler.toLowerCase(), t]));
  const panorama = bySampler.get('panorama');
  const ceiling = bySampler.get('clouds');
  if (panorama?.file && ceiling?.file && panorama.texcoord !== TEXCOORD_GENERATED && ceiling.texcoord !== TEXCOORD_GENERATED) {
    return {
      base: panorama.file,
      baseSampler: 'panorama',
      water: false,
      sky: true,
      light: ceiling.file,
      screen: null,
      uvs: {
        base: { kind: 'set', set: panorama.texcoord, transform: panorama.transform },
        light: { kind: 'set', set: ceiling.texcoord, transform: ceiling.transform },
      },
    };
  }
  let base: MaterialTextures['base'] = null;
  let baseUv: UvSource = { kind: 'none' };
  let baseSampler = '';
  for (const name of BASE_SAMPLERS) {
    const t = bySampler.get(name);
    if (!t || !t.file) continue;
    const source = sourceFor(t.texcoord, t.generate, t.transform);
    if (source.kind === 'none') continue;
    base = t.file;
    baseUv = source;
    baseSampler = name;
    break;
  }
  /* an LED screen: its advert through its LED mask */
  const mask = bySampler.get('mask');
  if (baseSampler === 'advert' && base && mask?.file && mask.texcoord !== TEXCOORD_GENERATED) {
    const placeholder = SCREEN_PLACEHOLDER.test(base);
    return {
      base: placeholder ? base.slice(0, base.search(SCREEN_PLACEHOLDER)) + CIRCUIT_AD : base,
      baseSampler,
      water: false,
      sky: false,
      light: mask.file,
      screen: { rows: placeholder ? 2 : 1 },
      uvs: { base: baseUv, light: { kind: 'set', set: mask.texcoord, transform: mask.transform } },
    };
  }

  /* water: a height map on world XZ ("Normal", generated planar), a
     reflection and a refraction the game renders each frame */
  let water = false;
  const normal = bySampler.get('normal');
  if (!base && normal?.file && bySampler.has('refrac') && normal.texcoord === TEXCOORD_GENERATED && normal.generate === GENERATE_PLANAR_XZ) {
    water = true;
    base = normal.file;
    baseUv = { kind: 'planar', transform: normal.transform };
    baseSampler = 'normal';
  }

  let light: MaterialTextures['light'] = null;
  let lightUv: UvSource = { kind: 'none' };
  const lighting = bySampler.get('lighting');
  if (hasAtlas && material.lightmapUv !== NONE) {
    /* the map's own bake: light, shadows and occlusion at the map's mood */
    light = 'atlas';
    lightUv = { kind: 'atlas', set: material.lightmapUv };
  } else if (lighting?.file) {
    /* a block's baked light, sampled by name on the uv set of its "Occlusion" */
    const occlusion = bySampler.get('occlusion');
    const set = lighting.unbound ? (occlusion && !occlusion.unbound ? occlusion.texcoord : 1) : lighting.texcoord;
    if (set !== TEXCOORD_GENERATED) {
      light = lighting.file;
      lightUv = { kind: 'set', set, transform: lighting.unbound ? null : lighting.transform };
    }
  }
  const illum = bySampler.get('selfillum');
  const glow = illum?.file && baseUv.kind === 'set' && illum.texcoord === baseUv.set ? illum.file : null;
  return { base, baseSampler, water, sky: false, light, screen: null, glow, uvs: { base: baseUv, light: lightUv } };
}
