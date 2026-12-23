/*
 * The player's best run on each map, kept on the device: IndexedDB store
 * "runs", map uid -> Run. They are all read at the start, so looking one up
 * does not wait. They were in localStorage before, which holds a few megabytes
 * in all (a run steered with a stick takes about 2 kB a second) and then
 * dropped new records without a word. Those are still read, and left there.
 *
 * Export and import move them between browsers as one JSON file.
 */
import { beats, type Run } from './race';

const DB_NAME = 'wasmtm-records';
const OLD_KEY = 'wasmtm:pb:v1:';
/* ten hours of ticks: more than any run, less than a broken file could ask for */
const MAX_TICKS = 3_600_000;

const whole = (v: unknown): v is number => typeof v === 'number' && Number.isInteger(v);

/** A stored or imported run, checked; null when it is not one. */
export function readRun(value: unknown): Run | null {
  const run = value as Partial<Run> | null;
  if (!run || typeof run !== 'object' || !whole(run.time) || run.time <= 0 || !Array.isArray(run.inputs)) return null;
  if (run.inputs.length === 0 || run.inputs.length % 6 !== 0 || !run.inputs.every(whole)) return null;
  let ticks = 0;
  for (let i = 0; i < run.inputs.length; i += 6) {
    if (run.inputs[i] < 1) return null;
    ticks += run.inputs[i];
  }
  if (ticks > MAX_TICKS) return null;
  return {
    time: run.time,
    respawns: whole(run.respawns) && run.respawns >= 0 ? run.respawns : 0,
    checkpoints: Array.isArray(run.checkpoints) ? run.checkpoints.filter(whole) : [],
    inputs: run.inputs,
    date: typeof run.date === 'number' ? run.date : 0,
    ...(whole(run.playMode) ? { playMode: run.playMode } : {}),
  };
}

export class Records {
  private readonly runs = new Map<string, Run>();
  private db: IDBDatabase | null = null;

  /** Reads what is kept, and the records of before (localStorage). */
  async open(): Promise<void> {
    this.db = await new Promise((resolve) => {
      try {
        const request = indexedDB.open(DB_NAME, 1);
        request.onupgradeneeded = () => request.result.createObjectStore('runs');
        request.onsuccess = () => resolve(request.result);
        request.onerror = () => resolve(null);
        request.onblocked = () => resolve(null);
      } catch {
        resolve(null);
      }
    });
    const db = this.db;
    if (db) {
      db.onversionchange = () => db.close();
      await new Promise<void>((resolve) => {
        try {
          const request = db.transaction('runs', 'readonly').objectStore('runs').openCursor();
          request.onsuccess = () => {
            const cursor = request.result;
            if (!cursor) return resolve();
            const run = readRun(cursor.value);
            if (run) this.runs.set(String(cursor.key), run);
            cursor.continue();
          };
          request.onerror = () => resolve();
        } catch {
          resolve();
        }
      });
    }
    /* a record of before counts unless a later one replaced it */
    const moved: string[] = [];
    try {
      for (let i = 0; i < localStorage.length; i++) {
        const key = localStorage.key(i);
        if (!key?.startsWith(OLD_KEY)) continue;
        const uid = key.slice(OLD_KEY.length);
        let run: Run | null = null;
        try {
          run = readRun(JSON.parse(localStorage.getItem(key) ?? 'null'));
        } catch {
          /* not a run */
        }
        const known = this.runs.get(uid);
        if (!run || (known && known.date >= run.date)) continue;
        this.runs.set(uid, run);
        moved.push(uid);
      }
    } catch {
      /* no localStorage */
    }
    if (moved.length) await this.write(moved);
  }

  get size(): number {
    return this.runs.size;
  }

  uids(): string[] {
    return [...this.runs.keys()];
  }

  get(uid: string): Run | null {
    return this.runs.get(uid) ?? null;
  }

  /** Keeps a run as the map's best; false when it is only kept until the page closes. */
  async save(uid: string, run: Run): Promise<boolean> {
    this.runs.set(uid, run);
    if (await this.write([uid])) return true;
    try {
      localStorage.setItem(OLD_KEY + uid, JSON.stringify(run));
      return true;
    } catch {
      return false;
    }
  }

  private write(uids: string[]): Promise<boolean> {
    const db = this.db;
    if (!db) return Promise.resolve(false);
    return new Promise((resolve) => {
      try {
        const tx = db.transaction('runs', 'readwrite');
        for (const uid of uids) tx.objectStore('runs').put(this.runs.get(uid), uid);
        tx.oncomplete = () => resolve(true);
        tx.onerror = () => resolve(false);
        tx.onabort = () => resolve(false);
      } catch {
        resolve(false);
      }
    });
  }

  /** Every record as a file's text. */
  exported(): string {
    return JSON.stringify({ app: 'wasmtm', version: 1, runs: Object.fromEntries(this.runs) });
  }

  /** Takes the better runs of an exported file. Throws when it is not one. */
  async import(text: string): Promise<{ found: number; better: number; kept: boolean }> {
    const parse = (): { app?: unknown; runs?: unknown } | null => {
      try {
        return JSON.parse(text);
      } catch {
        return null;
      }
    };
    const file = parse();
    if (!file || file.app !== 'wasmtm' || !file.runs || typeof file.runs !== 'object') throw new Error('That is not a wasmtm records file.');
    let found = 0;
    const better: string[] = [];
    for (const [uid, value] of Object.entries(file.runs)) {
      const run = readRun(value);
      if (!run) continue;
      found++;
      const mine = this.get(uid);
      if (!beats(run.playMode ?? mine?.playMode, run.time, run.respawns ?? 0, mine)) continue;
      this.runs.set(uid, run);
      better.push(uid);
    }
    return { found, better: better.length, kept: better.length === 0 || (await this.write(better)) };
  }
}
