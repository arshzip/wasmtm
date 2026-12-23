/*
 * The story a map tells: its MediaTracker scenes, read from its file
 * (.Challenge.Gbx). The engine reads a map's blocks and leaves these out.
 * Layouts as vendor/tmuf_physics/src/common/media.c has them; that one keeps
 * the cameras, this one what is drawn and heard: pictures, texts, shapes,
 * fades, sounds and the cars recorded for it (CGameCtnGhost).
 */

export interface EffectKey {
  time: number;
  x: number;
  y: number;
  rotation: number;
  scaleX: number;
  scaleY: number;
  opacity: number;
  depth: number;
}

type Vector = [number, number, number];

/** A key of a scene's own camera (CGameCtnMediaBlockCameraCustom). */
export interface CameraKey {
  time: number;
  /* 0 none, 1 hermite, 2 linear, 3 fixed tangents */
  interpolation: number;
  position: Vector;
  pitch: number;
  yaw: number;
  roll: number;
  fov: number;
  /* what it is fixed to: -1 nothing, 0 the player's car; whether it turns with it, and shows it */
  anchor: number;
  turns: boolean;
  anchorVisible: boolean;
  /* what it looks at: -1 along its angles, 0 the player's car */
  target: number;
  targetPosition: Vector;
  left: Vector;
  right: Vector;
}

interface Timed {
  start: number;
  end: number;
}

export type StoryBlock =
  | (Timed & { kind: 'image'; file: string; keys: EffectKey[]; centered: boolean; blend: number })
  | (Timed & { kind: 'text'; text: string; color: [number, number, number]; keys: EffectKey[]; centered: boolean; blend: number })
  | (Timed & { kind: 'shapes'; flat: boolean; times: number[]; positions: Float32Array[]; colors: Float32Array; triangles: Uint32Array })
  | (Timed & { kind: 'fade'; keys: { time: number; opacity: number }[]; color: [number, number, number] })
  | (Timed & { kind: 'sound'; file: string; keys: { time: number; volume: number; pan: number }[]; loop: boolean; plays: number; music: boolean; stops: boolean })
  /* a recorded car: its skin's file, where in its run it starts (s), and the run, packed */
  | (Timed & { kind: 'car'; model: string; offset: number; run: Uint8Array })
  | (Timed & { kind: 'camera'; keys: CameraKey[] })
  | (Timed & { kind: 'shake'; keys: { time: number; intensity: number; speed: number }[] })
  | (Timed & { kind: 'volume'; keys: { time: number; music: number; sound: number }[] })
  | (Timed & { kind: 'other'; classId: number });

export interface StoryTrack {
  name: string;
  blocks: StoryBlock[];
  /* its last block goes on after its end */
  keep: boolean;
}

export interface StoryClip {
  name: string;
  tracks: StoryTrack[];
  end: number;
  keep: boolean;
}

export interface StoryTrigger {
  cells: [number, number, number][];
  /* 0 none, 1 race time (s) <, 2 >, 3 clip already triggered, 4 speed (km/h) <, 5 >, 6 not yet triggered */
  condition: number;
  value: number;
}

export interface Story {
  intro: StoryClip | null;
  race: { clip: StoryClip; trigger: StoryTrigger }[];
  finish: { clip: StoryClip; trigger: StoryTrigger }[];
}

/** A block with a picture of its map's choosing: its cell, and the picture's file. */
export interface Sign {
  x: number;
  y: number;
  z: number;
  skin: string;
}

/* the ids these classes had when the file was written */
const OLD_IDS = new Map<number, number>([
  [0x0307b000, 0x03078000],
  [0x24003000, 0x03043000],
  [0x2400c000, 0x0305b000],
  [0x2401b000, 0x03092000],
  [0x2403a000, 0x03059000],
  [0x2405a000, 0x03080000],
  [0x2405f000, 0x03081000],
  [0x24061000, 0x03078000],
  [0x24062000, 0x03078000],
  [0x24066000, 0x03085000],
  [0x24067000, 0x030a2000],
  [0x24068000, 0x030a8000],
  [0x2406b000, 0x03082000],
  [0x2406d000, 0x03084000],
  [0x2406f000, 0x030a7000],
  [0x24070000, 0x030a0000],
  [0x24075000, 0x030a9000],
  [0x24076000, 0x03079000],
  [0x24077000, 0x0307a000],
  [0x2407a000, 0x030a1000],
  [0x24081000, 0x030a5000],
  [0x24083000, 0x030ab000],
  [0x24088000, 0x030a4000],
  [0x24089000, 0x030a6000],
  [0x24091000, 0x0307d000],
  [0x240cf000, 0x03083000]
]);
const wrap = (id: number) => ((OLD_IDS.get((id & 0xfffff000) >>> 0) ?? (id & 0xfffff000) >>> 0) | (id & 0xfff)) >>> 0;

/** LZO1X, as a map's body is packed. */
export function unpackLzo(input: Uint8Array, size: number): Uint8Array {
  const out = new Uint8Array(size);
  let ip = 0;
  let op = 0;
  const long = (base: number): number => {
    let t = 0;
    while (input[ip] === 0) {
      t += 255;
      if (++ip >= input.length) throw new Error('LZO: cut short');
    }
    return t + base + input[ip++];
  };
  const literals = (n: number) => {
    if (ip + n > input.length || op + n > size) throw new Error('LZO: cut short');
    out.set(input.subarray(ip, ip + n), op);
    ip += n;
    op += n;
  };
  const copy = (from: number, n: number) => {
    if (from < 0 || from >= op || op + n > size) throw new Error('LZO: bad match');
    for (let i = 0; i < n; i++) out[op++] = out[from++];
  };
  /* after literals: 0 none, 1-3 as many, 4 a run of them */
  let state = 0;
  if (input[0] > 17) {
    const n = input[ip++] - 17;
    literals(n);
    state = n < 4 ? n : 4;
  }
  for (;;) {
    if (ip >= input.length) throw new Error('LZO: cut short');
    const t = input[ip++];
    let from: number;
    let n: number;
    let tail: number;
    if (t < 16) {
      if (state === 0) {
        literals((t === 0 ? long(15) : t) + 3);
        state = 4;
        continue;
      }
      tail = t & 3;
      from = op - 1 - (t >> 2) - (input[ip++] << 2);
      if (state === 4) {
        from -= 0x800;
        n = 3;
      } else n = 2;
    } else if (t >= 64) {
      tail = t & 3;
      from = op - 1 - ((t >> 2) & 7) - (input[ip++] << 3);
      n = (t >> 5) + 1;
    } else {
      const bits = t >= 32 ? 31 : 7;
      n = (t & bits) === 0 ? long(bits) : t & bits;
      n += 2;
      tail = input[ip] & 3;
      const back = (input[ip] >> 2) + (input[ip + 1] << 6);
      ip += 2;
      if (t >= 32) from = op - 1 - back;
      else {
        from = op - ((t & 8) << 11) - back;
        if (from === op) break;
        from -= 0x4000;
      }
    }
    copy(from, n);
    literals(tail);
    state = tail;
  }
  if (op !== size) throw new Error('LZO: wrong size');
  return out;
}

const SKIP = 0x534b4950;
const END = 0xfacade01;
const MAX = 0x10000;

type Node = Record<string, unknown> & { classId: number };

class Reader {
  at = 0;
  private readonly view: DataView;
  private readonly nodes = new Map<number, Node>();
  private readonly ids: string[] = [];
  private idVersion = false;
  /* set once what is wanted was read */
  stop = false;
  signsOnly = false;

  constructor(
    private readonly bytes: Uint8Array,
    root: Node,
  ) {
    this.view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
    this.nodes.set(0, root);
  }

  u8(): number {
    return this.view.getUint8(this.at++);
  }
  u32(): number {
    this.at += 4;
    return this.view.getUint32(this.at - 4, true);
  }
  i32(): number {
    return this.u32() | 0;
  }
  f32(): number {
    this.at += 4;
    return this.view.getFloat32(this.at - 4, true);
  }
  skip(n: number): void {
    this.at += n;
    if (this.at > this.bytes.length) throw new Error('map: cut short');
  }
  take(n: number): Uint8Array {
    this.skip(n);
    return this.bytes.subarray(this.at - n, this.at);
  }
  count(): number {
    const n = this.u32();
    if (n > MAX) throw new Error(`map: a list of ${n}`);
    return n;
  }
  string(): string {
    const n = this.u32();
    if (n > this.bytes.length - this.at) throw new Error('map: a string too long');
    this.at += n;
    return new TextDecoder().decode(this.bytes.subarray(this.at - n, this.at));
  }
  id(): string {
    if (!this.idVersion) {
      if (this.u32() !== 3) throw new Error('map: unknown names');
      this.idVersion = true;
    }
    const v = this.u32();
    const flag = v >>> 30;
    if (v === 0xffffffff || (flag !== 1 && flag !== 2)) return '';
    const index = v & 0x0fffffff;
    if (index === 0) {
      const s = this.string();
      this.ids.push(s);
      return s;
    }
    return this.ids[index - 1] ?? '';
  }
  /* CSystemPackDesc: a file by its path */
  file(always = true): string {
    const version = this.u8();
    if (version >= 3) this.skip(32);
    const path = this.string();
    if ((path && version >= 1) || (always && version >= 3)) this.string();
    return path;
  }
  node(): Node | null {
    const index = this.u32();
    if (index >= 0xfffffffe) return null;
    const known = this.nodes.get(index);
    if (known) return known;
    const node: Node = { classId: wrap(this.u32()) };
    this.nodes.set(index, node);
    this.chunks(node);
    return node;
  }
  list(): (Node | null)[] {
    if (this.u32() !== 10) throw new Error('map: unknown list');
    return Array.from({ length: this.count() }, () => (this.stop ? null : this.node()));
  }

  chunks(node: Node): void {
    while (!this.stop) {
      const raw = this.u32();
      if (raw === END) return;
      const id = wrap(raw);
      const read = CHUNKS[id];
      let end = -1;
      if (this.view.getUint32(this.at, true) === SKIP) {
        this.at += 4;
        const size = this.u32();
        end = this.at + size;
        if (end > this.bytes.length) throw new Error('map: cut short');
      }
      if (read) read(this, node);
      else if (end < 0) throw new Error(`map: unknown part ${id.toString(16)} of ${node.classId.toString(16)}`);
      if (end >= 0) this.at = end;
    }
  }
}

const span = (n: Node, start: number, end: number) => {
  n.start = start;
  n.end = end;
};
const startEnd = (r: Reader, n: Node) => span(n, r.f32(), r.f32());
/* keys of `size` bytes, each its time first; `read` gets what follows the time */
function keys<T>(r: Reader, n: Node, size: number, read: (time: number) => T): T[] {
  const out: T[] = [];
  const count = r.count();
  for (let i = 0; i < count; i++) {
    const next = r.at + size;
    const time = r.f32();
    if (i === 0) n.start = time;
    n.end = time;
    out.push(read(time));
    r.at = next;
  }
  if (count === 0) span(n, 0, 0);
  return out;
}
const timed = (size: number) => (r: Reader, n: Node) => void keys(r, n, size, () => 0);
const skip = (size: number) => (r: Reader) => r.skip(size);

/* CControlEffectSimi, the motion of a picture or a text */
const effect = (size: number) => (r: Reader, n: Node) => {
  n.keys = keys(r, n, size, (time): EffectKey => ({
    time,
    x: r.f32(),
    y: r.f32(),
    rotation: r.f32(),
    scaleX: r.f32(),
    scaleY: r.f32(),
    opacity: size >= 32 ? r.f32() : 1,
    depth: size >= 48 ? r.f32() : 0,
  }));
  n.centered = r.u32() !== 0;
  n.blend = 0;
  if (size >= 48) {
    n.blend = r.u32();
    r.skip(4); // continuous
  }
};
function withEffect(r: Reader, n: Node): void {
  const e = r.node();
  if (!e) return;
  span(n, e.start as number, e.end as number);
  n.keys = e.keys;
  n.centered = e.centered;
  n.blend = e.blend;
}

const soundKeys = (size: number) => (r: Reader, n: Node) => {
  n.keys = keys(r, n, size, (time) => ({ time, volume: r.f32(), pan: r.f32() }));
};

function triggers(version: number) {
  return (r: Reader, n: Node) => {
    n.clips = r.list();
    n.triggers = Array.from({ length: r.count() }, (): StoryTrigger => {
      const t: StoryTrigger = { cells: [], condition: 0, value: 0 };
      if (version === 3) {
        r.skip(16);
        t.condition = r.u32();
        t.value = r.f32();
      }
      const cells = version === 0 ? 1 : r.count();
      for (let i = 0; i < cells; i++) t.cells.push([r.u32(), r.u32(), r.u32()]);
      if (version === 2) r.skip(16);
      return t;
    });
  };
}

function cameraCustom(version: number) {
  return (r: Reader, n: Node) => {
    const entity = () => (version === 4 ? (r.id() ? 0 : -1) : r.i32());
    const three = (): Vector => [r.f32(), r.f32(), r.f32()];
    const count = r.count();
    const out: CameraKey[] = [];
    for (let i = 0; i < count; i++) {
      const time = r.f32();
      const interpolation = r.u32();
      r.skip(8);
      const key: CameraKey = {
        time,
        interpolation,
        position: three(),
        pitch: r.f32(),
        yaw: r.f32(),
        roll: r.f32(),
        fov: r.f32(),
        turns: r.u32() !== 0,
        anchor: entity(),
        anchorVisible: r.u32() !== 0,
        target: entity(),
        targetPosition: three(),
        left: [0, 0, 0],
        right: [0, 0, 0],
      };
      if (version === 1) r.skip(8);
      else if (version > 1) {
        key.left = three();
        key.right = three();
      }
      if (version === 3) r.skip(20);
      out.push(key);
    }
    if (version === 3) r.skip(4);
    n.camera = out;
    span(n, out[0]?.time ?? 0, out.at(-1)?.time ?? 0);
  };
}

function ghostSamples(r: Reader, n: Node): void {
  r.skip(4);
  n.run = r.take(r.u32());
}
function ghostInputs(seed: boolean) {
  return (r: Reader) => {
    if (r.u32() === 0) return;
    r.u32();
    const actions = r.count();
    for (let i = 0; i < actions; i++) r.id();
    const events = r.u32();
    r.skip(4 + events * 9);
    r.string();
    r.skip(12);
    r.string();
    if (seed) r.skip(4);
  };
}
const threeIds = (r: Reader) => {
  r.id();
  r.id();
  r.id();
};
const oneId = (r: Reader) => void r.id();

type Read = (r: Reader, n: Node) => void;

const clipTracks = (old: boolean): Read => (r, n) => {
  n.tracks = r.list();
  n.name = r.string();
  if (old) r.skip(4);
};
const keep = (more: number): Read => (r, n) => {
  n.keep = r.u32() !== 0;
  r.skip(more);
};
const scenes = (old: boolean): Read => (r, n) => {
  n.intro = r.node();
  if (old) {
    r.node();
    r.node();
  }
  n.race = r.node();
  n.finish = r.node();
  r.stop = true;
};
const thumbnail = (comments: boolean): Read => (r) => {
  if (r.u32() !== 0) r.skip(1 + 36 + 12 + 12);
  if (comments) r.string();
};

const CHUNKS: Record<number, Read> = {
  /* the map, up to its scenes */
  0x0304300d: threeIds,
  0x03043011: (r) => {
    r.node();
    r.node();
    r.u32();
  },
  0x0304301f: (r, n) => {
    threeIds(r);
    r.string();
    threeIds(r);
    r.skip(12 + 4 + 4);
    const blocks = r.count();
    const signs: Sign[] = [];
    for (let i = 0; i < blocks; i++) {
      r.id();
      r.skip(1); // which way it faces
      const [x, y, z] = [r.u8(), r.u8(), r.u8()];
      if (r.u32() & 0x8000) {
        r.id();
        const skin = r.node()?.skin;
        if (typeof skin === 'string' && skin) signs.push({ x, y, z, skin });
      }
    }
    n.signs = signs;
    if (r.signsOnly) r.stop = true;
  },
  0x03043020: scenes(true),
  0x03043021: scenes(false),
  0x03043022: skip(4),
  0x03043023: skip(8),
  0x03043024: (r) => void r.file(false),
  0x03043025: skip(16),
  0x03043026: (r) => void r.node(),
  0x03043027: thumbnail(false),
  0x03043028: thumbnail(true),
  0x0304302a: skip(4),
  /* its blocks in stock, its medal times, its blocks' skins */
  0x0301b000: (r) => {
    const blocks = r.count();
    for (let i = 0; i < blocks; i++) {
      threeIds(r);
      r.skip(4);
    }
  },
  0x0305b001: (r) => {
    for (let i = 0; i < 4; i++) r.string();
  },
  0x0305b004: skip(20),
  0x0305b005: skip(12),
  0x0305b006: (r) => r.skip(r.u32() * 4),
  0x0305b007: skip(4),
  0x0305b008: skip(8),
  0x0305b00d: skip(4),
  0x03059000: (r) => {
    r.string();
    r.string();
  },
  0x03059001: (r, n) => {
    r.string();
    n.skin = r.file(false);
  },
  0x03059002: (r, n) => {
    r.string();
    n.skin = r.file(false);
    r.file(false);
  },
  /* groups of clips, clips, tracks */
  0x0307a000: triggers(0),
  0x0307a001: triggers(1),
  0x0307a002: triggers(2),
  0x0307a003: triggers(3),
  0x03079002: clipTracks(true),
  0x03079003: clipTracks(false),
  0x03079004: (r) => void r.node(),
  0x03079005: clipTracks(false),
  0x03079007: skip(4),
  0x03078001: (r, n) => {
    n.name = r.string();
    n.blocks = r.list();
    r.skip(4);
  },
  0x03078002: keep(0),
  0x03078003: skip(4),
  0x03078004: keep(4),
  /* the blocks */
  0x07010001: effect(28),
  0x07010002: effect(32),
  0x07010004: effect(48),
  0x07010005: (r, n) => {
    effect(48)(r, n);
    r.skip(4);
  },
  0x030a5000: (r, n) => {
    withEffect(r, n);
    n.file = r.file();
  },
  0x030a5001: skip(4),
  0x030a7001: (r, n) => {
    n.file = r.file();
    soundKeys(12)(r, n);
  },
  0x030a7002: skip(8),
  0x030a7003: (r, n) => {
    const version = r.u32();
    n.plays = r.u32();
    n.loop = r.u32() !== 0;
    n.music = r.u32() !== 0;
    if (version >= 1) n.stops = r.u32() !== 0;
    if (version >= 2) r.skip(8);
  },
  0x030a7004: (r, n) => {
    n.file = r.file();
    soundKeys(r.u32() >= 1 ? 24 : 12)(r, n);
  },
  0x030a8001: (r, n) => {
    n.text = r.string();
    withEffect(r, n);
  },
  0x030a8002: (r, n) => {
    n.color = [r.f32(), r.f32(), r.f32()];
  },
  0x030a8003: skip(4),
  0x030ab000: (r, n) => {
    n.keys = keys(r, n, 8, (time) => ({ time, opacity: r.f32() }));
    n.color = [r.f32(), r.f32(), r.f32()];
    r.skip(4);
  },
  0x03029001: (r, n) => {
    n.times = keys(r, n, 4, (time) => time);
    const count = r.count();
    const vertices = r.count();
    n.positions = Array.from({ length: count }, () => Float32Array.from({ length: vertices * 3 }, () => r.f32()));
    n.colors = Float32Array.from({ length: r.count() * 4 }, () => r.f32());
    n.triangles = Uint32Array.from({ length: r.count() * 3 }, () => r.u32());
    r.skip(28);
  },
  0x03084000: (r, n) => {
    startEnd(r, n);
    r.skip(4);
  },
  0x03084001: (r, n) => {
    startEnd(r, n);
    r.skip(8);
  },
  0x03084003: (r, n) => {
    startEnd(r, n);
    r.id();
    r.skip(4);
  },
  0x030a2000: cameraCustom(0),
  0x030a2001: cameraCustom(1),
  0x030a2002: cameraCustom(2),
  0x030a2003: cameraCustom(3),
  0x030a2004: cameraCustom(4),
  0x030a2005: cameraCustom(5),
  0x030a1000: timed(80),
  0x030a1001: timed(80),
  0x030a1002: timed(80),
  0x030a0000: timed(41),
  0x030a4000: (r, n) => {
    n.keys = keys(r, n, 12, (time) => ({ time, intensity: r.f32(), speed: r.f32() }));
  },
  0x03080000: timed(116),
  0x03080001: timed(116),
  0x03080002: timed(116),
  0x03080003: timed(116),
  0x03081001: timed(16),
  0x03082000: startEnd,
  0x03083001: timed(12),
  0x03085000: timed(12),
  0x030a6000: (r, n) => {
    n.keys = keys(r, n, 8, (time) => ({ time, music: r.f32(), sound: 1 }));
  },
  0x030a6001: (r, n) => {
    n.keys = keys(r, n, 12, (time) => ({ time, music: r.f32(), sound: r.f32() }));
  },
  0x030a9000: startEnd,
  0x03024000: timed(12),
  0x030e5001: (r, n) => {
    startEnd(r, n);
    n.car = r.node();
    n.offset = r.f32();
  },
  0x0307d001: startEnd,
  0x24092000: skip(4),
  0x24092001: skip(20),
  0x24092002: skip(4),
  0x2407f000: (r, n) => {
    startEnd(r, n);
    r.skip(4);
    r.skip(r.count() * 44);
  },
  /* the recorded cars in the scenes */
  0x0303f005: ghostSamples,
  0x0303f006: (r, n) => {
    r.skip(4);
    ghostSamples(r, n);
  },
  0x0309200c: skip(4),
  0x0309200d: (r) => {
    threeIds(r);
    r.string();
    r.skip(16);
    r.string();
  },
  0x03092017: (r, n) => {
    const skins = r.count();
    for (let i = 0; i < skins; i++) {
      const path = r.file(false);
      if (i === 0) n.model = path;
    }
    r.string();
    r.string();
  },
  0x0309200e: oneId,
  0x0309200f: (r) => void r.string(),
  0x03092010: oneId,
  0x03092011: ghostInputs(false),
  0x03092012: skip(20),
  0x03092015: oneId,
  0x03092018: threeIds,
  0x03092019: ghostInputs(true),
};

/* the body of a map's file, unpacked */
function body(bytes: Uint8Array): Uint8Array {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  if (String.fromCharCode(...bytes.subarray(0, 3)) !== 'GBX' || view.getUint16(3, true) !== 6 || bytes[5] !== 0x42) throw new Error('map: not a file of Forever');
  let at = 9;
  if (wrap(view.getUint32(at, true)) !== 0x03043000) throw new Error('map: not a map');
  at += 4;
  at += 4 + view.getUint32(at, true); // the header's parts
  at += 4; // how many nodes
  if (view.getUint32(at, true) !== 0) throw new Error('map: refers to other files');
  at += 4;
  if (bytes[7] !== 0x43) return bytes.subarray(at);
  const size = view.getUint32(at, true);
  const packed = view.getUint32(at + 4, true);
  if (size > 256 << 20) throw new Error('map: too large');
  return unpackLzo(bytes.subarray(at + 8, at + 8 + packed), size);
}

function block(n: Node): StoryBlock {
  const time = { start: (n.start as number) ?? 0, end: (n.end as number) ?? 0 };
  const picture = { keys: (n.keys as EffectKey[]) ?? [], centered: !!n.centered, blend: (n.blend as number) ?? 0 };
  switch (n.classId) {
    case 0x030a5000:
      return { kind: 'image', ...time, file: (n.file as string) ?? '', ...picture };
    case 0x030a8000:
      return { kind: 'text', ...time, text: (n.text as string) ?? '', color: (n.color as [number, number, number]) ?? [1, 1, 1], ...picture };
    case 0x030a7000:
      return {
        kind: 'sound',
        ...time,
        file: (n.file as string) ?? '',
        keys: (n.keys as { time: number; volume: number; pan: number }[]) ?? [],
        loop: !!n.loop,
        plays: (n.plays as number) ?? 1,
        music: !!n.music,
        stops: n.stops !== false,
      };
    case 0x030ab000:
      return { kind: 'fade', ...time, keys: (n.keys as { time: number; opacity: number }[]) ?? [], color: n.color as [number, number, number] };
    case 0x030e5000: {
      const car = n.car as Node | null;
      if (!car?.run) return { kind: 'other', ...time, classId: n.classId };
      return { kind: 'car', ...time, model: (car.model as string) ?? '', offset: (n.offset as number) ?? 0, run: car.run as Uint8Array };
    }
    case 0x030a2000:
      return { kind: 'camera', ...time, keys: (n.camera as CameraKey[]) ?? [] };
    case 0x030a4000:
      return { kind: 'shake', ...time, keys: (n.keys as { time: number; intensity: number; speed: number }[]) ?? [] };
    case 0x030a6000:
      return { kind: 'volume', ...time, keys: (n.keys as { time: number; music: number; sound: number }[]) ?? [] };
    default:
      if (n.positions) {
        return {
          kind: 'shapes',
          ...time,
          flat: n.classId !== 0x0304c000,
          times: n.times as number[],
          positions: n.positions as Float32Array[],
          colors: n.colors as Float32Array,
          triangles: n.triangles as Uint32Array,
        };
      }
      return { kind: 'other', ...time, classId: n.classId };
  }
}

function clip(n: Node | null): StoryClip | null {
  if (!n?.tracks) return null;
  const tracks = (n.tracks as (Node | null)[]).filter((t): t is Node => !!t?.blocks).map((t) => ({
    name: (t.name as string) ?? '',
    keep: !!t.keep,
    blocks: (t.blocks as (Node | null)[]).filter((b): b is Node => b !== null).map(block),
  }));
  return {
    name: (n.name as string) ?? '',
    tracks,
    end: Math.max(0, ...tracks.map((t) => t.blocks.at(-1)?.end ?? 0)),
    keep: tracks.some((t) => t.keep),
  };
}

function group(n: Node | null): Story['race'] {
  if (!n?.clips) return [];
  const all = n.triggers as StoryTrigger[];
  return (n.clips as (Node | null)[]).map((c, i) => ({
    clip: clip(c) ?? { name: '', tracks: [], end: 0, keep: false },
    trigger: all[i] ?? { cells: [], condition: 0, value: 0 },
  }));
}

/** A map's scenes; throws on what this does not know how to read. */
export function readStory(map: Uint8Array): Story {
  const root: Node = { classId: 0x03043000 };
  const reader = new Reader(body(map), root);
  reader.chunks(root);
  return { intro: clip(root.intro as Node | null), race: group(root.race as Node | null), finish: group(root.finish as Node | null) };
}

/** The signs a map chose pictures for; throws on a map this does not know how to read. */
export function readSigns(map: Uint8Array): Sign[] {
  const root: Node = { classId: 0x03043000 };
  const reader = new Reader(body(map), root);
  reader.signsOnly = true;
  reader.chunks(root);
  return (root.signs as Sign[]) ?? [];
}

/** A recorded car's way: where it is every `period` seconds, and how it is turned (x, y, z, w). */
export interface Recording {
  period: number;
  positions: Float32Array;
  turns: Float32Array;
}

/* CGameGhost's samples of a vehicle (CSceneVehicleCar): the position, then
   its turn as an angle about an axis of a heading and a pitch */
export function readRecording(data: Uint8Array): Recording {
  const v = new DataView(data.buffer, data.byteOffset, data.byteLength);
  if (v.getUint32(0, true) !== 0x0a02b000 || v.getInt32(4, true) !== 1) throw new Error('recording: not a car\'s');
  const period = v.getInt32(12, true) / 1000;
  const size = v.getInt32(20, true);
  const states = 24;
  const at = states + size;
  const count = v.getInt32(at, true);
  if (!(period > 0) || count < 2 || count > MAX) throw new Error('recording: empty');
  const first = v.getInt32(at + 4, true);
  const each = v.getInt32(at + 8, true);
  if (each < 18 || first + count * each > size) throw new Error('recording: unknown layout');
  const out = { period, positions: new Float32Array(count * 3), turns: new Float32Array(count * 4) };
  for (let i = 0; i < count; i++) {
    const p = states + first + i * each;
    for (let k = 0; k < 3; k++) out.positions[i * 3 + k] = v.getFloat32(p + k * 4, true);
    const angle = (v.getUint16(p + 12, true) / 0xffff) * Math.PI;
    const heading = (v.getInt16(p + 14, true) / 0x7fff) * Math.PI;
    const pitch = ((v.getInt16(p + 16, true) / 0x7fff) * Math.PI) / 2;
    const s = Math.sin(angle);
    out.turns.set([s * Math.cos(pitch) * Math.cos(heading), s * Math.cos(pitch) * Math.sin(heading), s * Math.sin(pitch), Math.cos(angle)], i * 4);
  }
  return out;
}
