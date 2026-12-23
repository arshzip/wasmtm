/*
 * The race around the simulation: runs and their ghosts (records.ts keeps the
 * best ones), medal times, checkpoint splits and the countdown.
 *
 * A ghost is the inputs of a run: the simulation is deterministic, so a
 * second world fed the same inputs tick by tick drives the same run.
 */

export const RACE_START_MS = 2600;

export interface MapHeader {
  name: string;
  uid: string;
  author: string;
  authorZone: string;
  bronze: number;
  silver: number;
  gold: number;
  authorTime: number;
  laps: number;
  lapRace: number;
  checkpoints: number;
  playMode: number;
  comments: string;
  thumbnail: number;
}

/** One tick of input: accelerate, brake, steer, respawn, input event. */
export type TickInput = [number, number, number, number, number];

/* the map header's playMode */
export const PLAY_RACE = 0;
export const PLAY_PLATFORM = 1;
export const PLAY_PUZZLE = 2;
export const PLAY_STUNTS = 5;

export interface Run {
  time: number;
  /* Platform maps rank by respawns first (absent: 0) */
  respawns?: number;
  checkpoints: number[];
  /* the inputs, run-length encoded: [count, a, b, steer, respawn, event] ... */
  inputs: number[];
  date: number;
  /* the map's playMode, which decides what a better run is (absent in old records) */
  playMode?: number;
}

/** Records the inputs of a run, tick by tick, run-length encoded. */
export class InputRecorder {
  private data: number[] = [];
  private last: TickInput | null = null;
  private count = 0;
  ticks = 0;

  reset(): void {
    this.data = [];
    this.last = null;
    this.count = 0;
    this.ticks = 0;
  }

  push(input: TickInput): void {
    this.ticks++;
    const l = this.last;
    if (l && l[0] === input[0] && l[1] === input[1] && l[2] === input[2] && l[3] === input[3] && l[4] === input[4]) {
      this.count++;
      return;
    }
    this.flush();
    this.last = [...input];
    this.count = 1;
  }

  private flush(): void {
    if (this.last && this.count > 0) this.data.push(this.count, ...this.last);
  }

  encoded(): number[] {
    const out = [...this.data];
    if (this.last && this.count > 0) out.push(this.count, ...this.last);
    return out;
  }
}

/** Plays back an encoded run tick by tick. */
export class InputPlayer {
  private readonly data: number[];
  private pos = 0;
  private left = 0;
  private current: TickInput = [0, 0, 0, 0, 0];

  constructor(data: number[]) {
    this.data = data;
  }

  /** The next tick's input, or null past the end. */
  next(): TickInput | null {
    if (this.left === 0) {
      if (this.pos + 6 > this.data.length) return null;
      this.left = this.data[this.pos];
      this.current = [this.data[this.pos + 1], this.data[this.pos + 2], this.data[this.pos + 3], this.data[this.pos + 4], this.data[this.pos + 5]];
      this.pos += 6;
    }
    this.left--;
    return this.current;
  }
}

export type Medal = 'author' | 'gold' | 'silver' | 'bronze' | null;

/*
 * The medal of a finish. Platform maps' bronze, silver and gold are respawn
 * counts and their author medal is no respawn within the author time;
 * Stunts' are points, which need the stunt figures the simulation does not
 * score: no medal there.
 */
export function medalFor(header: MapHeader | null, time: number, respawns = 0): Medal {
  if (!header || time < 0) return null;
  if (header.playMode === PLAY_STUNTS) return null;
  if (header.playMode === PLAY_PLATFORM) {
    if (respawns === 0 && header.authorTime > 0 && time <= header.authorTime) return 'author';
    if (respawns <= header.gold) return 'gold';
    if (respawns <= header.silver) return 'silver';
    if (respawns <= header.bronze) return 'bronze';
    return null;
  }
  if (header.authorTime > 0 && time <= header.authorTime) return 'author';
  if (header.gold > 0 && time <= header.gold) return 'gold';
  if (header.silver > 0 && time <= header.silver) return 'silver';
  if (header.bronze > 0 && time <= header.bronze) return 'bronze';
  return null;
}

export const MEDAL_NAMES: Record<Exclude<Medal, null>, string> = {
  author: 'Author',
  gold: 'Gold',
  silver: 'Silver',
  bronze: 'Bronze',
};

export function formatTime(ms: number): string {
  if (ms < 0) return '–:––.––';
  const cs = Math.floor(ms / 10);
  const minutes = Math.floor(cs / 6000);
  const seconds = Math.floor(cs / 100) % 60;
  const hundredths = cs % 100;
  return `${minutes}:${String(seconds).padStart(2, '0')}.${String(hundredths).padStart(2, '0')}`;
}

export function formatDiff(ms: number): string {
  const sign = ms < 0 ? '-' : '+';
  const a = Math.abs(ms);
  /* +05.32, and from a minute on +1:05.32 */
  return sign + (a < 60000 ? formatTime(a).slice(2) : formatTime(a));
}

/** The countdown's figure at a world time: 3, 2, 1, then 0 for "Go!". */
export function countdownAt(worldMs: number): number | null {
  if (worldMs >= RACE_START_MS + 1000) return null;
  if (worldMs >= RACE_START_MS) return 0;
  const left = RACE_START_MS - worldMs;
  return Math.min(3, Math.ceil(left / (RACE_START_MS / 3)));
}

/** Whether a finish beats the best run (Platform: fewer respawns, then time). */
export function beats(playMode: number | undefined, time: number, respawns: number, best: Run | null): boolean {
  if (!best) return true;
  if (playMode === PLAY_PLATFORM) {
    const b = best.respawns ?? 0;
    if (respawns !== b) return respawns < b;
  }
  return time < best.time;
}

/** A run as the medal table shows it. */
export function formatRun(header: MapHeader | null, time: number, respawns = 0): string {
  return header?.playMode === PLAY_PLATFORM ? `${formatTime(time)} · ${respawns} resp.` : formatTime(time);
}

/** The map's medal targets as shown: [medal, its target as text, the medal's threshold kind]. */
export function medalTargets(header: MapHeader): [Exclude<Medal, null>, string][] {
  const out: [Exclude<Medal, null>, string][] = [];
  const add = (m: Exclude<Medal, null>, value: number, text: string) => {
    if (value > 0 || (header.playMode === PLAY_PLATFORM && m !== 'author' && value >= 0)) out.push([m, text]);
  };
  if (header.playMode === PLAY_PLATFORM) {
    add('author', header.authorTime, `0 resp. ${formatTime(header.authorTime)}`);
    add('gold', header.gold, `${header.gold} resp.`);
    add('silver', header.silver, `${header.silver} resp.`);
    add('bronze', header.bronze, `${header.bronze} resp.`);
  } else if (header.playMode === PLAY_STUNTS) {
    add('gold', header.gold, `${header.gold} pts`);
    add('silver', header.silver, `${header.silver} pts`);
    add('bronze', header.bronze, `${header.bronze} pts`);
  } else {
    add('author', header.authorTime, formatTime(header.authorTime));
    add('gold', header.gold, formatTime(header.gold));
    add('silver', header.silver, formatTime(header.silver));
    add('bronze', header.bronze, formatTime(header.bronze));
  }
  return out;
}

export const PLAY_MODE_NAMES: Record<number, string> = { 0: 'Race', 1: 'Platform', 2: 'Puzzle', 5: 'Stunts' };

/** A name without the game's colour and style codes ($f00, $w, $l[link]; $$ is a dollar). */
export const plainName = (name: string): string =>
  name.replace(/\$(?:(\$)|[0-9a-f]{3}|[lhp]\[[^\]]*\]|.|$)/gi, (_, dollar?: string) => dollar ?? '').trim();
