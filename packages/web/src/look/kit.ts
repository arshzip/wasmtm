/*
 * A map as one file, its kit: the physics (tmuf_web_kit.c), the
 * track's shape as the game's own pieces, the car's wheels and the
 * author's run. With it the game needs no file of the game.
 *
 * The file: "RKIT", a version, the size of the head, the head (JSON), then
 * its arrays one after another, each from a multiple of four. It travels
 * packed with Brotli, so shapes are kept as whole numbers and differences,
 * which pack well.
 *
 * Version 2 (tools/maps/kits.mjs) leaves out of the physics its surfaces'
 * arrays, nearly all of its bytes and the same blocks' in many maps: they are
 * in chunks the kits share (data/shapes/<hash>, each kit's chunk holding the
 * arrays no kit before it had), and the kit says where (`chunks`, and per
 * array: place in the physics, chunk, place there, size). withShapes puts
 * them back, giving the physics as written.
 */
import type { Story } from '../story-file';
import type { MapClips } from '../map-cameras';
import * as THREE from 'three';
import type { TrackInfo } from '../engine';
import type { MapHeader } from '../race';
import type { Part, Role } from './roles';

const MAGIC = 0x54494b52;
const VERSION = 1;
/* version 2: the surfaces' arrays in shared chunks */
const SPLIT = 2;
/* how fine: positions half a millimetre, uvs a four-thousandth */
const POSITION = 1024;
const NORMAL = 32767;
const UV = 4096;

export interface KitHead {
  header: MapHeader;
  info: TrackInfo;
  /* each wheel's centre in the car's frame, and its radius */
  wheels: [number, number, number, number][];
  /* the author's run: its time (ms) and ticks (five numbers each) */
  time: number;
  ticks: number;
  physics: number;
  parts: { role: Role; word?: number; vertices: number; indices: number }[];
  /* the map's in-game clips, for the cameras they change to (map-cameras.ts; an older kit has none) */
  clips?: MapClips;
  /* its in-race clips' texts, fades and shakes (story.ts plainScenes; an older kit has none) */
  scenes?: Story['race'];
  /* version 2: how many of the physics' arrays are in chunks, and the chunks' names */
  shapes?: number;
  chunks?: string[];
}

export interface Kit extends KitHead {
  /* the physics: as written, or (version 2) without its arrays in chunks, until withShapes */
  physicsBytes: Uint8Array;
  /* version 2: per array, its place in the physics, its chunk (in `chunks`), its place there, its size */
  shapeSpans?: Uint32Array;
  inputs: Int32Array;
  pieces: Part[];
}

/* each number as its difference from the one `stride` before */
function differences(values: Int32Array, stride: number): Int32Array {
  const out = new Int32Array(values.length);
  for (let i = 0; i < values.length; i++) out[i] = values[i] - (i >= stride ? values[i - stride] : 0);
  return out;
}
function sums(values: Int32Array, stride: number): Int32Array {
  for (let i = stride; i < values.length; i++) values[i] += values[i - stride];
  return values;
}

/* items of `stride` numbers: all the first ones, then all the second ones... */
function apart(values: Int32Array, stride: number): Int32Array {
  const n = values.length / stride;
  const out = new Int32Array(values.length);
  for (let i = 0; i < n; i++) for (let k = 0; k < stride; k++) out[k * n + i] = values[i * stride + k];
  return out;
}
function together(values: Int32Array, stride: number): Int32Array {
  const n = values.length / stride;
  const out = new Int32Array(values.length);
  for (let i = 0; i < n; i++) for (let k = 0; k < stride; k++) out[i * stride + k] = values[k * n + i];
  return out;
}

const pack = (values: Int32Array, stride: number) => apart(differences(values, stride), stride);
const unpack = (values: Int32Array, stride: number) => sums(together(values, stride), stride);

/** The file's bytes (not packed yet). `parts` become one piece for each role and word. */
export function writeKit(head: Omit<KitHead, 'physics' | 'parts' | 'ticks'>, physics: Uint8Array, inputs: Int32Array, parts: Part[]): Uint8Array {
  const groups = new Map<string, Part[]>();
  for (const p of parts) {
    const key = `${p.role} ${p.word ?? ''}`;
    groups.set(key, [...(groups.get(key) ?? []), p]);
  }
  const arrays: Uint8Array[] = [];
  const put = (a: Uint8Array | Int32Array) => {
    const bytes = new Uint8Array(a.buffer, a.byteOffset, a.byteLength);
    arrays.push(bytes, new Uint8Array(-bytes.length & 3));
  };
  put(physics);
  put(pack(inputs, 5));
  const v = new THREE.Vector3();
  const pieces: KitHead['parts'] = [];
  for (const list of groups.values()) {
    const position: number[] = [];
    const normal: number[] = [];
    const uv: number[] = [];
    const index: number[] = [];
    const known = new Map<string, number>();
    for (const { geometry, matrix } of list) {
      const p = geometry.getAttribute('position');
      const n = geometry.getAttribute('normal');
      const t = geometry.getAttribute('uv');
      const turn = new THREE.Matrix3().getNormalMatrix(matrix);
      const ids = new Uint32Array(p.count);
      for (let i = 0; i < p.count; i++) {
        v.fromBufferAttribute(p, i).applyMatrix4(matrix);
        const a = [v.x, v.y, v.z].map((x) => Math.round(x * POSITION));
        v.fromBufferAttribute(n, i).applyMatrix3(turn).normalize();
        const b = [v.x, v.y, v.z].map((x) => Math.round(x * NORMAL));
        const c = t ? [t.getX(i), t.getY(i)].map((x) => Math.round(x * UV)) : [0, 0];
        const key = [...a, ...b, ...c].join();
        let id = known.get(key);
        if (id === undefined) {
          id = known.size;
          known.set(key, id);
          position.push(...a);
          normal.push(...b);
          uv.push(...c);
        }
        ids[i] = id;
      }
      const at = geometry.index;
      const count = at ? at.count : p.count;
      for (let i = 0; i < count; i += 3) {
        const [a, b, c] = [0, 1, 2].map((k) => ids[at ? at.getX(i + k) : i + k]);
        if (a !== b && b !== c && c !== a) index.push(a, b, c);
      }
    }
    pieces.push({ role: list[0].role, ...(list[0].word === undefined ? {} : { word: list[0].word }), vertices: known.size, indices: index.length });
    put(pack(Int32Array.from(position), 3));
    put(pack(Int32Array.from(normal), 3));
    put(pack(Int32Array.from(uv), 2));
    put(differences(Int32Array.from(index), 1));
  }
  /* the clips and scenes last, as the kits had them added */
  const { clips, scenes, ...rest } = head as KitHead;
  const full: KitHead = { ...rest, ticks: inputs.length / 5, physics: physics.length, parts: pieces, ...(clips ? { clips } : {}), ...(scenes ? { scenes } : {}) };
  let text = JSON.stringify(full);
  while (new TextEncoder().encode(text).length & 3) text += ' ';
  const json = new TextEncoder().encode(text);
  const out = new Uint8Array(12 + json.length + arrays.reduce((n, a) => n + a.length, 0));
  new DataView(out.buffer).setUint32(0, MAGIC, true);
  new DataView(out.buffer).setUint32(4, VERSION, true);
  new DataView(out.buffer).setUint32(8, json.length, true);
  out.set(json, 12);
  let at = 12 + json.length;
  for (const a of arrays) {
    out.set(a, at);
    at += a.length;
  }
  return out;
}

export function readKit(file: Uint8Array): Kit {
  /* at a multiple of four */
  const bytes = file.byteOffset & 3 ? file.slice() : file;
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const version = bytes.length < 12 ? 0 : view.getUint32(4, true);
  if (bytes.length < 12 || view.getUint32(0, true) !== MAGIC || (version !== VERSION && version !== SPLIT)) throw new Error('not a kit of this version');
  const size = view.getUint32(8, true);
  const head = JSON.parse(new TextDecoder().decode(bytes.subarray(12, 12 + size))) as KitHead;
  let at = 12 + size;
  const take = (n: number) => {
    if (at + n > bytes.length) throw new Error('the kit ends early');
    const from = at;
    at += (n + 3) & ~3;
    return from;
  };
  const numbers = (n: number) => new Int32Array(bytes.buffer, bytes.byteOffset + take(n * 4), n);
  const physicsAt = take(head.physics);
  const physicsBytes = bytes.subarray(physicsAt, physicsAt + head.physics);
  const shapeSpans = version === SPLIT ? new Uint32Array(numbers((head.shapes ?? 0) * 4)) : undefined;
  const inputs = unpack(numbers(head.ticks * 5), 5);
  const pieces = head.parts.map(({ role, word, vertices, indices }): Part => {
    const scaled = (n: number, stride: number, scale: number) => Float32Array.from(unpack(numbers(n * stride), stride), (x) => x / scale);
    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute('position', new THREE.BufferAttribute(scaled(vertices, 3, POSITION), 3));
    geometry.setAttribute('normal', new THREE.BufferAttribute(scaled(vertices, 3, NORMAL), 3));
    geometry.setAttribute('uv', new THREE.BufferAttribute(scaled(vertices, 2, UV), 2));
    geometry.setIndex(new THREE.BufferAttribute(Uint32Array.from(sums(numbers(indices).slice(), 1)), 1));
    return { role, word, geometry, matrix: new THREE.Matrix4() };
  });
  return { ...head, physicsBytes, ...(shapeSpans ? { shapeSpans } : {}), inputs, pieces };
}

/** The kit's physics as written: its arrays put back from their chunks (version 2), which
    `chunk` gives by name. A version 1 kit's is already whole. */
export async function withShapes(kit: Kit, chunk: (name: string) => Promise<Uint8Array>): Promise<Uint8Array> {
  const spans = kit.shapeSpans;
  if (!spans?.length) return kit.physicsBytes;
  const chunks = await Promise.all((kit.chunks ?? []).map(chunk));
  const count = spans.length / 4;
  let size = kit.physicsBytes.length;
  for (let i = 0; i < count; i++) size += spans[i * 4 + 3];
  const out = new Uint8Array(size);
  let from = 0;
  let to = 0;
  for (let i = 0; i < count; i++) {
    const [at, which, offset, length] = [spans[i * 4], spans[i * 4 + 1], spans[i * 4 + 2], spans[i * 4 + 3]];
    const bytes = chunks[which];
    if (!bytes || offset + length > bytes.length || at < to) throw new Error('the map\'s shapes are not in its chunks');
    out.set(kit.physicsBytes.subarray(from, from + (at - to)), to);
    from += at - to;
    out.set(bytes.subarray(offset, offset + length), at);
    to = at + length;
  }
  out.set(kit.physicsBytes.subarray(from), to);
  return out;
}
