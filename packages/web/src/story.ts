/*
 * Plays a map's scenes during its race: those its author set off at places
 * on the track (story-file.ts reads them), as far as they show texts, fades
 * and shakes.
 *
 * The screen is 2 wide and 2 high, its middle (0, 0), x to the left and y
 * up; a picture of scale 1 is half as wide and high as that unit square's
 * side. Measured on a recording of the game.
 */
import * as THREE from 'three';

import { CELLS } from './signs';
import type { CameraKey, EffectKey, Recording, Story, StoryBlock, StoryClip } from './story-file';

const MET = [
  () => true,
  (value: number, time: number) => time < value,
  (value: number, time: number) => time > value,
  (value: number, _time: number, _speed: number, seen: Set<number>) => seen.has(Math.round(value)),
  (value: number, _time: number, speed: number) => speed < value,
  (value: number, _time: number, speed: number) => speed > value,
  (value: number, _time: number, _speed: number, seen: Set<number>) => !seen.has(Math.round(value)),
];

/* what of a clip any map shows (openPlain): no pictures, sounds or cars of a folder of its own */
const PLAIN = new Set(['text', 'fade', 'shake']);

/** A map's in-race clips with only their texts, fades and shakes; null if none has any. Every clip is kept: a trigger's condition can name another by its place. */
export function plainScenes(story: Story): Story['race'] | null {
  const race = story.race.map(({ clip, trigger }) => ({ trigger, clip: { ...clip, tracks: clip.tracks.map((t) => ({ ...t, blocks: t.blocks.filter((b) => PLAIN.has(b.kind)) })) } }));
  return race.some(({ clip }) => clip.tracks.some((t) => t.blocks.length)) ? race : null;
}

/** Which scene plays: one at a time, set off where the car comes into a trigger whose condition holds. */
export class Director {
  readonly seen = new Set<number>();
  playing = -1;
  /* seconds into the scene */
  at = 0;
  private readonly inside = new Set<number>();
  private readonly cells = new Map<string, number[]>();

  constructor(
    private readonly scenes: Story['race'],
    private readonly size: [number, number],
  ) {
    scenes.forEach(({ trigger }, i) => {
      for (const cell of trigger.cells) {
        const key = cell.join();
        this.cells.set(key, [...(this.cells.get(key) ?? []), i]);
      }
    });
  }

  get clip(): StoryClip | null {
    return this.scenes[this.playing]?.clip ?? null;
  }

  /** A new race. */
  reset(): void {
    this.seen.clear();
    this.respawn();
  }

  /** Back at a checkpoint: what was playing is over, and what is set off there is again. */
  respawn(): void {
    this.inside.clear();
    this.playing = -1;
    this.at = 0;
  }

  /** On by `dt` seconds, the car at a position (m), a race time (s) and a speed (km/h). */
  step(dt: number, x: number, y: number, z: number, time: number, speed: number): void {
    this.at += dt;
    if (time < 0) return;
    const here = this.cells.get([Math.trunc(x / this.size[0]), Math.trunc(y / this.size[1]), Math.trunc(z / this.size[0])].join()) ?? [];
    for (const i of [...this.inside]) if (!here.includes(i)) this.inside.delete(i);
    const before = new Set(this.seen);
    for (const i of here) {
      const { condition, value } = this.scenes[i].trigger;
      if (!MET[condition]?.(value, time, speed, before)) {
        this.inside.delete(i);
        continue;
      }
      if (this.inside.has(i)) continue;
      this.inside.add(i);
      this.seen.add(i);
      this.playing = i;
      this.at = 0;
    }
    const clip = this.clip;
    if (clip && !clip.keep && this.at > clip.end) this.playing = -1;
  }
}

/** Where `at` is between two keys: their indices and how far. */
export function between(keys: { time: number }[], at: number): [number, number, number] {
  let i = 0;
  while (i + 1 < keys.length && keys[i + 1].time <= at) i++;
  const next = Math.min(i + 1, keys.length - 1);
  const length = keys[next].time - keys[i].time;
  return [i, next, length > 0 ? Math.min(1, Math.max(0, (at - keys[i].time) / length)) : 0];
}

const lerp = (a: number, b: number, t: number) => a + (b - a) * t;

export function effectAt(keys: EffectKey[], at: number): EffectKey {
  const [i, j, t] = between(keys, at);
  const a = keys[i];
  const b = keys[j];
  return {
    time: at,
    x: lerp(a.x, b.x, t),
    y: lerp(a.y, b.y, t),
    rotation: lerp(a.rotation, b.rotation, t),
    scaleX: lerp(a.scaleX, b.scaleX, t),
    scaleY: lerp(a.scaleY, b.scaleY, t),
    opacity: lerp(a.opacity, b.opacity, t),
    depth: lerp(a.depth, b.depth, t),
  };
}

/** The blocks of a scene to be seen or heard at a time, those further back first. */
export function active(clip: StoryClip, at: number): StoryBlock[] {
  const out: { block: StoryBlock; depth: number }[] = [];
  for (const track of clip.tracks) {
    const last = track.blocks.length - 1;
    track.blocks.forEach((block, i) => {
      if (at < block.start || (at >= block.end && !(track.keep && i === last))) return;
      const depth = block.kind === 'image' || block.kind === 'text' ? (block.keys.length ? effectAt(block.keys, at).depth : 0) : block.kind === 'shapes' ? (block.positions[0]?.[2] ?? 0) : 0;
      out.push({ block, depth });
    });
  }
  return out.sort((a, b) => b.depth - a.depth).map((o) => o.block);
}

/** A text's parts by the game's codes: its colours, $s shadow, $n narrow, $w wide, $i, $o. */
export function styled(text: string, color: string): { text: string; color: string; shadow: boolean; width: number }[] {
  const out: { text: string; color: string; shadow: boolean; width: number }[] = [];
  let now = { color, shadow: false, width: 1 };
  for (const m of text.matchAll(/\$(\$|[0-9a-f]{3}|.)|[^$]+/gi)) {
    const code = m[1]?.toLowerCase();
    if (code === undefined || code === '$') out.push({ ...now, text: code ?? m[0] });
    else if (code.length === 3) now = { ...now, color: `#${code}` };
    else if (code === 's') now = { ...now, shadow: true };
    else if (code === 'n') now = { ...now, width: 0.75 };
    else if (code === 'w') now = { ...now, width: 1.3 };
    else if (code === 'm') now = { ...now, width: 1 };
    else if (code === 'g') now = { ...now, color };
    else if (code === 'z') now = { color, shadow: false, width: 1 };
  }
  return out;
}

/* the game's letters: these 23 at scale 1 are so wide, and as high as this */
const LETTERS = 'Find an alternate route';
const LETTERS_WIDTH = 0.636;
const LETTER_SIZE = 0.1;
/* texts this large are a single letter blown up to colour the screen */
const FLOOD_SCALE = 100;
/* a scene with a picture as wide as the screen is laid out over all of it */
const FULL_SCALE = 3.9;
/* the scenes were made on a 4:3 screen */
const MADE_FOR = 4 / 3;
const FONT = '600 100px "Trebuchet MS", "Segoe UI", system-ui, sans-serif';

export interface StoryCamera {
  position: THREE.Vector3;
  quaternion: THREE.Quaternion;
  fov: number;
  showCar: boolean;
}

const base = (path: string) => path.slice(path.lastIndexOf('\\') + 1);

export class StoryPlayer {
  private director: Director | null = null;
  private readonly canvas = document.createElement('canvas');
  private readonly context = this.canvas.getContext('2d')!;
  private drawn = false;
  private readonly pictures = new Map<string, HTMLImageElement | HTMLCanvasElement | null>();
  private readonly sounds = new Map<string, Promise<ArrayBuffer | null>>();
  private readonly decoded = new Map<string, AudioBuffer | null>();
  private readonly voices = new Map<StoryBlock, { source: AudioBufferSourceNode; gain: GainNode }>();
  private letters = 0;
  private opened = 0;
  private readonly wide = new Map<StoryClip, boolean>();

  constructor(
    parent: HTMLElement,
    /* where sounds go, once the browser lets there be any */
    private readonly output: () => { context: AudioContext; out: AudioNode } | null,
    /* what the player presses to go back to the checkpoint */
    private readonly respawnKey: () => string,
    /* where its cars drive */
    private readonly scene3d: THREE.Scene,
  ) {
    this.canvas.id = 'story';
    this.canvas.hidden = true;
    parent.after(this.canvas);
  }

  get scene(): { name: string; index: number; at: number } | null {
    const d = this.director;
    return d?.clip ? { name: d.clip.name, index: d.playing, at: d.at } : null;
  }

  /**
   * Any other map's in-race clips, as far as they show texts, fades and shakes
   * (D02's shakes, StarCoastD4's and StarRallyA1's texts, StarIslandC1's
   * fade); their cameras are map-cameras.ts's.
   */
  openPlain(environment: string, race: Story['race'] | null): void {
    ++this.opened;
    this.close();
    const size = CELLS[environment];
    if (!size || !race?.length) return;
    for (const { clip } of race) this.prepare(clip);
    this.director = new Director(race, size);
  }

  close(): void {
    this.stop();
    this.director = null;
    this.pictures.clear();
    this.sounds.clear();
    this.decoded.clear();
    this.wide.clear();
  }

  private prepare(clip: StoryClip): void {
    let full = false;
    for (const track of clip.tracks) {
      for (const block of track.blocks) {
        if (block.kind === 'image') {
          full ||= block.keys.some((k) => k.scaleX >= FULL_SCALE);
          const name = base(block.file);
          if (this.pictures.has(name)) continue;
          this.pictures.set(name, null);

        }
      }
    }
    this.wide.set(clip, full);
  }

  reset(): void {
    this.director?.reset();
    this.silence();
  }

  respawn(): void {
    this.director?.respawn();
    this.silence();
  }

  step(dt: number, position: THREE.Vector3, raceTimeMs: number, speed: number): void {
    this.director?.step(dt, position.x, position.y, position.z, raceTimeMs / 1000, speed * 3.6);
  }

  /** Nothing to be seen or heard. */
  stop(): void {
    this.reset();
    this.clear();
  }

  private clear(): void {
    this.canvas.hidden = true;
    this.drawn = false;
  }

  /** The sounds stop; those of the scene go on from where it is at the next `show`. */
  silence(): void {
    for (const voice of this.voices.values()) {
      try {
        voice.source.stop();
      } catch {
        /* not started */
      }
      voice.gain.disconnect();
    }
    this.voices.clear();
  }

  /** Draws the scene and plays its sounds. */
  show(): void {
    const clip = this.director?.clip;
    if (!clip) {
      if (this.voices.size) this.silence();
      if (this.drawn) this.clear();
      return;
    }
    const at = this.director!.at;
    const blocks = active(clip, at);
    this.hear(blocks, at);
    this.draw(clip, blocks, at);
  }

  private hear(blocks: StoryBlock[], at: number): void {
    for (const [block, voice] of this.voices) {
      if (blocks.includes(block)) continue;
      voice.gain.disconnect();
      voice.source.stop();
      this.voices.delete(block);
    }
    const sound = this.output();
    if (!sound) return;
    for (const block of blocks) {
      if (block.kind !== 'sound' || !block.keys.length) continue;
      const [i, j, t] = between(block.keys, at);
      const volume = lerp(block.keys[i].volume, block.keys[j].volume, t);
      const playing = this.voices.get(block);
      if (playing) {
        playing.gain.gain.value = volume;
        continue;
      }
      const name = base(block.file);
      const buffer = this.decoded.get(name);
      if (buffer === undefined) {
        const bytes = this.sounds.get(name);
        if (!bytes) continue;
        this.decoded.set(name, null);
        void bytes
          .then((b) => (b ? sound.context.decodeAudioData(b.slice(0)) : null))
          .then((b) => this.sounds.has(name) && this.decoded.set(name, b))
          .catch((error) => console.warn(`story sound ${name}: ${(error as Error).message}`));
      }
      if (!buffer) continue;
      const offset = at - block.start;
      if (!block.loop && offset >= buffer.duration) continue;
      const source = sound.context.createBufferSource();
      source.buffer = buffer;
      source.loop = block.loop;
      const gain = sound.context.createGain();
      gain.gain.value = volume;
      source.connect(gain).connect(sound.out);
      source.start(0, offset % buffer.duration);
      this.voices.set(block, { source, gain });
    }
  }

  private draw(clip: StoryClip, blocks: StoryBlock[], at: number): void {
    const { canvas, context: c } = this;
    const ratio = Math.min(window.devicePixelRatio, 2);
    const width = Math.round(window.innerWidth * ratio);
    const height = Math.round(window.innerHeight * ratio);
    if (canvas.width !== width || canvas.height !== height) Object.assign(canvas, { width, height });
    c.setTransform(1, 0, 0, 1, 0, 0);
    c.clearRect(0, 0, width, height);
    canvas.hidden = false;
    this.drawn = true;
    /* on a wider screen than 4:3 things keep their shape, by the edge they stand at */
    const squeeze = this.wide.get(clip) ? 1 : Math.min(1, MADE_FOR / (width / height));
    const across = (x: number, rest: number) => {
      const edge = rest < -0.35 ? -1 : rest > 0.05 ? 1 : 0;
      return (width / 2) * (1 - (edge + (x - edge) * squeeze));
    };
    const down = (y: number) => (height / 2) * (1 - y);
    for (const block of blocks) {
      if (block.kind === 'fade' && block.keys.length) {
        const [i, j, t] = between(block.keys, at);
        this.flood(css(block.color), lerp(block.keys[i].opacity, block.keys[j].opacity, t));
      } else if (block.kind === 'shapes' && block.flat) {
        this.shapes(block, at, width, height);
      } else if ((block.kind === 'image' || block.kind === 'text') && block.keys.length) {
        const key = effectAt(block.keys, at);
        if (key.opacity <= 0.002) continue;
        if (block.kind === 'text' && key.scaleX >= FLOOD_SCALE) {
          this.flood(css(block.color), key.opacity);
          continue;
        }
        c.setTransform(1, 0, 0, 1, across(key.x, block.keys[block.keys.length - 1].x), down(key.y));
        c.rotate(-key.rotation);
        c.globalAlpha = Math.min(1, key.opacity);
        const wide = (key.scaleX * squeeze * width) / 2;
        const high = (key.scaleY * height) / 2;
        if (block.kind === 'image') this.image(base(block.file), at - block.start, wide / 2, high / 2);
        else this.text(block.text.replace('ENTER', this.respawnKey()), css(block.color), wide, high);
      }
    }
    c.globalAlpha = 1;
  }

  private flood(color: string, opacity: number): void {
    const c = this.context;
    c.setTransform(1, 0, 0, 1, 0, 0);
    c.globalAlpha = Math.min(1, Math.max(0, opacity));
    c.fillStyle = color;
    c.fillRect(0, 0, this.canvas.width, this.canvas.height);
  }

  private image(name: string, at: number, width: number, height: number): void {
    const picture = this.pictures.get(name);
    if (!picture) return;
    this.context.drawImage(picture, -width / 2, -height / 2, width, height);
  }

  private text(text: string, color: string, wide: number, high: number): void {
    const c = this.context;
    c.font = FONT;
    c.textBaseline = 'middle';
    c.textAlign = 'left';
    this.letters ||= c.measureText(LETTERS).width;
    const sx = (wide * LETTERS_WIDTH) / this.letters;
    const sy = (high * LETTER_SIZE) / 100;
    const parts = styled(text, color).map((p) => ({ ...p, size: c.measureText(p.text).width * p.width }));
    let x = -parts.reduce((sum, p) => sum + p.size, 0) / 2;
    c.scale(sx, sy);
    for (const part of parts) {
      c.save();
      c.translate(x, 0);
      c.scale(part.width, 1);
      if (part.shadow) {
        c.fillStyle = 'rgba(0, 0, 0, 0.75)';
        c.fillText(part.text, 6, 6);
      }
      c.fillStyle = part.color;
      c.fillText(part.text, 0, 0);
      c.restore();
      x += part.size;
    }
  }

  private shapes(block: StoryBlock & { kind: 'shapes' }, at: number, width: number, height: number): void {
    const c = this.context;
    const [i, j, t] = between(block.times.map((time) => ({ time })), at);
    const a = block.positions[i];
    const b = block.positions[j];
    if (!a || !b) return;
    c.setTransform(1, 0, 0, 1, 0, 0);
    for (let k = 0; k < block.triangles.length; k += 3) {
      const first = block.triangles[k];
      const [r, g, blue, alpha] = block.colors.subarray(first * 4, first * 4 + 4);
      c.globalAlpha = Math.min(1, Math.max(0, alpha));
      c.fillStyle = css([r, g, blue]);
      c.beginPath();
      for (let n = 0; n < 3; n++) {
        const v = block.triangles[k + n] * 3;
        c.lineTo((width / 2) * (1 - lerp(a[v], b[v], t)), (height / 2) * (1 - lerp(a[v + 1], b[v + 1], t)));
      }
      c.closePath();
      c.fill();
      /* no seam between two of them */
      c.strokeStyle = c.fillStyle;
      if (alpha >= 1) c.stroke();
    }
  }

  private readonly seen: StoryCamera = { position: new THREE.Vector3(), quaternion: new THREE.Quaternion(), fov: 50, showCar: true };

  /** The scene's own camera, where it has one now. */
  camera(car: { pos: THREE.Vector3; forward: THREE.Vector3; up: THREE.Vector3 }): StoryCamera | null {
    const clip = this.director?.clip;
    if (!clip) return null;
    const at = this.director!.at;
    const blocks = active(clip, at);
    const block = blocks.filter((b) => b.kind === 'camera').at(-1);
    if (block?.kind !== 'camera' || !block.keys.length) return null;
    cameraAt(block.keys, at, car, this.seen);
    this.shake(this.seen.quaternion);
    return this.seen;
  }

  /** The scene's shakes, on a camera's turn (its own, or the race's: D02's). */
  shake(quaternion: THREE.Quaternion): void {
    const clip = this.director?.clip;
    if (!clip) return;
    const at = this.director!.at;
    for (const shake of active(clip, at)) {
      if (shake.kind !== 'shake' || !shake.keys.length) continue;
      const [i, j, t] = between(shake.keys, at);
      const strength = lerp(shake.keys[i].intensity, shake.keys[j].intensity, t) * 0.0015;
      const beat = at * lerp(shake.keys[i].speed, shake.keys[j].speed, t) * 20;
      quaternion.multiply(turn.setFromEuler(angles.set(Math.sin(beat) * strength, Math.sin(beat * 0.73 + 1) * strength, Math.sin(beat * 0.41 + 2) * strength)));
    }
  }
}

const css = (color: [number, number, number]) => `rgb(${color.map((v) => Math.round(Math.min(1, Math.max(0, v)) * 255)).join()})`;

const turn = new THREE.Quaternion();
const angles = new THREE.Euler();
const matrix = new THREE.Matrix4();
const right = new THREE.Vector3();
const forward = new THREE.Vector3();
const up = new THREE.Vector3();
const point = new THREE.Vector3();
const Y = new THREE.Vector3(0, 1, 0);
/* three's cameras look along -z, the game's along +z */
const BACK = new THREE.Quaternion(0, 1, 0, 0);
const carTurn = new THREE.Quaternion();

/** A scene's camera at a time; fixed to the car where its keys say so. */
export function cameraAt(keys: CameraKey[], at: number, car: { pos: THREE.Vector3; forward: THREE.Vector3; up: THREE.Vector3 }, out: StoryCamera): void {
  const [i, j, t] = between(keys, at);
  const a = keys[i];
  const b = keys[j];
  out.fov = lerp(a.fov, b.fov, t);
  out.position.set(lerp(a.position[0], b.position[0], t), lerp(a.position[1], b.position[1], t), lerp(a.position[2], b.position[2], t));
  /* z ahead, pitch down, then about the upright */
  out.quaternion.setFromEuler(angles.set(lerp(a.pitch, b.pitch, t), lerp(a.yaw, b.yaw, t), lerp(a.roll, b.roll, t), 'YXZ'));
  angles.order = 'XYZ';
  const fixed = a.anchor === 0;
  out.showCar = !fixed || a.anchorVisible;
  if (fixed) {
    if (a.turns) {
      forward.copy(car.forward).normalize();
      right.crossVectors(car.up, forward).normalize();
      up.crossVectors(forward, right);
      carTurn.setFromRotationMatrix(matrix.makeBasis(right, up, forward));
      out.position.applyQuaternion(carTurn);
      out.quaternion.premultiply(carTurn);
    }
    out.position.add(car.pos);
  }
  if (a.target === 0) {
    point.copy(car.pos);
    out.quaternion.setFromRotationMatrix(matrix.lookAt(out.position, point, Y));
  } else out.quaternion.multiply(BACK);
}
