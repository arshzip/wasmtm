/*
 * Parser for the renderable visual blob written by tmuf_web_write_visuals.
 * Layout: as native/shim/tmuf_web.c writes it. Everything is typed arrays; no per-vertex objects.
 */

export const VISUAL_NORMAL = 1;
export const VISUAL_COLOR = 2;
export const VISUAL_SPRITES = 4;

export const DRAW_BLENDED = 0x100;
export const DRAW_ALPHA_TEST = 0x80;
export const DRAW_DOUBLE_SIDED = 0x400;

export const TEXCOORD_GENERATED = 31;

/* VisibleId bits (tmuf_visual_material.visible_id) */
export const VISIBLE_BACKGROUND = 1 << 10;
export const NONE = 0xffffffff;

export const WHEEL_ROLE_NONE = 0;
export const WHEEL_ROLE_ROLLING = 1;
export const WHEEL_ROLE_STEERING = 2;

export interface VisualMesh {
  vertexCount: number;
  indexCount: number;
  flags: number;
  positions: Float32Array; // vertexCount * 3
  normals: Float32Array; // vertexCount * 3
  uvDims: number[]; // per uv set (0: the set is empty)
  uvSets: Float32Array[]; // per uv set: vertexCount * uvDims[set]
  indices: Uint32Array; // indexCount
}

export interface VisualTexture {
  file: string;
  sampler: string;
  texcoord: number; // uv set, or TEXCOORD_GENERATED
  generate: number; // EGxUVGenerate (0: none)
  unbound: boolean; // sampled by name; uses the uv set of the "Occlusion" texture
  transform: Float32Array | null; // 2x3 as stored
}

export interface VisualMaterial {
  name: string;
  textures: VisualTexture[];
  drawFlags: number;
  hidden: boolean;
  lightmapUv: number; // uv set of the lightmap atlas ("PreLightGen"), NONE when it samples none
  visibleId: number; // the shader's VisibleId bits (VISIBLE_*)
}

export interface VisualInstance {
  mesh: number;
  material: number; // NONE for none
  r: Float32Array; // 9, row-major
  t: Float32Array; // 3
  draw: boolean;
  /* placement in the lightmap atlas: atlas uv = scale * uv + offset */
  lightmap: { scale: [number, number]; offset: [number, number] } | null;
  wheel: number; // vehicle: index into VisualBlob.wheels, NONE for none
  wheelRole: number; // WHEEL_ROLE_*
}

export interface VisualSet {
  meshes: VisualMesh[];
  materials: VisualMaterial[];
  instances: VisualInstance[];
}

export interface VisualWheel {
  simWheel: number; // index into the car's simulation wheels
  steers: boolean;
  /* pivots (car frame) of its rolling and steering parts, null when absent */
  rollingPivot: Float32Array | null;
  steeringPivot: Float32Array | null;
}

export interface VisualBlob {
  version: number;
  lightmapSize: number; // atlas size in texels the placements are for, 0 without a lightmap
  track: VisualSet;
  vehicle: VisualSet | null;
  wheels: VisualWheel[];
}

class Reader {
  private readonly view: DataView;
  readonly bytes: Uint8Array;
  offset = 0;

  constructor(bytes: Uint8Array) {
    this.bytes = bytes;
    this.view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  }

  private need(n: number): void {
    if (this.offset + n > this.bytes.byteLength) {
      throw new Error(`visuals: truncated blob at byte ${this.offset} (need ${n})`);
    }
  }

  u32(): number {
    this.need(4);
    const v = this.view.getUint32(this.offset, true);
    this.offset += 4;
    return v;
  }

  f32(): number {
    this.need(4);
    const v = this.view.getFloat32(this.offset, true);
    this.offset += 4;
    return v;
  }

  string(): string {
    const n = this.u32();
    this.need(n);
    const text = new TextDecoder().decode(this.bytes.subarray(this.offset, this.offset + n));
    this.offset += n;
    this.offset += (4 - (n & 3)) & 3; // zero padding
    return text;
  }

  floats(count: number): Float32Array {
    this.need(count * 4);
    const out = new Float32Array(count);
    if ((this.bytes.byteOffset + this.offset) % 4 === 0) {
      out.set(new Float32Array(this.bytes.buffer, this.bytes.byteOffset + this.offset, count));
    } else {
      for (let i = 0; i < count; i++) out[i] = this.view.getFloat32(this.offset + i * 4, true);
    }
    this.offset += count * 4;
    return out;
  }

  u32s(count: number): Uint32Array {
    this.need(count * 4);
    const out = new Uint32Array(count);
    if ((this.bytes.byteOffset + this.offset) % 4 === 0) {
      out.set(new Uint32Array(this.bytes.buffer, this.bytes.byteOffset + this.offset, count));
    } else {
      for (let i = 0; i < count; i++) out[i] = this.view.getUint32(this.offset + i * 4, true);
    }
    this.offset += count * 4;
    return out;
  }
}

function parseSet(r: Reader): VisualSet {
  const meshCount = r.u32();
  const meshes: VisualMesh[] = [];
  for (let i = 0; i < meshCount; i++) {
    const vertexCount = r.u32();
    const indexCount = r.u32();
    const setCount = r.u32();
    const flags = r.u32();
    if (setCount > 8) throw new Error(`visuals: mesh ${i} has ${setCount} uv sets`);
    const uvDims: number[] = [];
    for (let k = 0; k < setCount; k++) {
      const dims = r.u32();
      if (dims > 8) throw new Error(`visuals: mesh ${i} uv set ${k} has ${dims} dimensions`);
      uvDims.push(dims);
    }
    const stride = 6 + uvDims.reduce((sum, d) => sum + d, 0);
    const raw = r.floats(vertexCount * stride);
    const positions = new Float32Array(vertexCount * 3);
    const normals = new Float32Array(vertexCount * 3);
    const uvSets = uvDims.map((d) => new Float32Array(vertexCount * d));
    for (let v = 0, o = 0; v < vertexCount; v++) {
      positions[v * 3 + 0] = raw[o++];
      positions[v * 3 + 1] = raw[o++];
      positions[v * 3 + 2] = raw[o++];
      normals[v * 3 + 0] = raw[o++];
      normals[v * 3 + 1] = raw[o++];
      normals[v * 3 + 2] = raw[o++];
      for (let k = 0; k < uvDims.length; k++) {
        const d = uvDims[k];
        for (let c = 0; c < d; c++) uvSets[k][v * d + c] = raw[o++];
      }
    }
    const indices = r.u32s(indexCount);
    meshes.push({ vertexCount, indexCount, flags, positions, normals, uvDims, uvSets, indices });
  }

  const materialCount = r.u32();
  const materials: VisualMaterial[] = [];
  for (let i = 0; i < materialCount; i++) {
    const name = r.string();
    const textureCount = r.u32();
    const textures: VisualTexture[] = [];
    for (let k = 0; k < textureCount; k++) {
      const file = r.string();
      const sampler = r.string();
      const texcoord = r.u32();
      const generate = r.u32();
      const unbound = r.u32() !== 0;
      const hasTransform = r.u32() !== 0;
      const transform = r.floats(6);
      textures.push({ file, sampler, texcoord, generate, unbound, transform: hasTransform ? transform : null });
    }
    const drawFlags = r.u32();
    const hidden = r.u32() !== 0;
    const lightmapUv = r.u32();
    const visibleId = r.u32();
    materials.push({ name, textures, drawFlags, hidden, lightmapUv, visibleId });
  }

  const instanceCount = r.u32();
  const instances: VisualInstance[] = [];
  for (let i = 0; i < instanceCount; i++) {
    const mesh = r.u32();
    const material = r.u32();
    const m = r.floats(9);
    const t = r.floats(3);
    const draw = r.u32() !== 0;
    const hasLightmap = r.u32() !== 0;
    const lm = r.floats(4);
    const wheel = r.u32();
    const wheelRole = r.u32();
    if (mesh >= meshCount) throw new Error(`visuals: instance ${i} uses mesh ${mesh} of ${meshCount}`);
    instances.push({
      mesh,
      material,
      r: m,
      t,
      draw,
      lightmap: hasLightmap ? { scale: [lm[0], lm[1]], offset: [lm[2], lm[3]] } : null,
      wheel,
      wheelRole,
    });
  }

  return { meshes, materials, instances };
}

function parseWheels(r: Reader): VisualWheel[] {
  const count = r.u32();
  const wheels: VisualWheel[] = [];
  for (let i = 0; i < count; i++) {
    const simWheel = r.u32();
    const steers = r.u32() !== 0;
    const hasRolling = r.u32() !== 0;
    const rolling = r.floats(3);
    const hasSteering = r.u32() !== 0;
    const steering = r.floats(3);
    wheels.push({
      simWheel,
      steers,
      rollingPivot: hasRolling ? rolling : null,
      steeringPivot: hasSteering ? steering : null,
    });
  }
  return wheels;
}

export function parseVisuals(bytes: Uint8Array): VisualBlob {
  const r = new Reader(bytes);
  const magic = r.u32();
  if (magic !== 0x56494d54) throw new Error(`visuals: bad magic 0x${magic.toString(16)}`);
  const version = r.u32();
  if (version !== 2) throw new Error(`visuals: unsupported version ${version}`);
  const lightmapSize = r.u32();
  const track = parseSet(r);
  const hasVehicle = r.u32() !== 0;
  const vehicle = hasVehicle ? parseSet(r) : null;
  const wheels = hasVehicle ? parseWheels(r) : [];
  if (r.offset !== bytes.byteLength) {
    throw new Error(`visuals: ${bytes.byteLength - r.offset} trailing bytes`);
  }
  return { version, lightmapSize, track, vehicle, wheels };
}

/** The texture the material samples for its base colour, if any. */
export function diffuseTexture(material: VisualMaterial): VisualTexture | null {
  for (const texture of material.textures) {
    if (texture.sampler.toLowerCase() === 'diffuse' && texture.file.length > 0) return texture;
  }
  return null;
}
