/*
 * The player's own menu music: one sound file, chosen in the settings and
 * kept in this browser (IndexedDB "wasmtm-music"). It is never sent anywhere.
 * Its loudness is measured once, so that it plays as loud as the menus' own.
 */

const DB_NAME = 'wasmtm-music';
const STORE = 'own';
const KEY = 'menu';
/* the menus' own track: its mean level (dB) */
const LEVEL_DB = -20;
const MAX_BYTES = 100 * 1024 * 1024;
const MEASURE_HZ = 22050;

export interface OwnTrack {
  name: string;
  file: Blob;
  /* how much it is turned down, 0..1 */
  gain: number;
}

/** How far down a track of these samples has to go to be as loud as the theme. */
export function levelGain(channels: Float32Array[]): number {
  let sum = 0;
  let count = 0;
  for (const c of channels) {
    for (let i = 0; i < c.length; i += 4, count++) sum += c[i] * c[i];
  }
  const db = 10 * Math.log10(sum / Math.max(1, count) + 1e-9);
  return Math.min(1, 10 ** ((LEVEL_DB - db) / 20));
}

export class OwnMusic {
  track: OwnTrack | null = null;
  private readonly listeners: ((track: OwnTrack | null) => void)[] = [];

  /** Calls fn now and whenever another file is chosen, or none. */
  watch(fn: (track: OwnTrack | null) => void): void {
    this.listeners.push(fn);
    fn(this.track);
  }

  private set(track: OwnTrack | null): void {
    this.track = track;
    for (const fn of this.listeners) fn(track);
  }

  /** The file chosen on an earlier visit. */
  async open(): Promise<void> {
    const kept = await this.store<OwnTrack>('readonly', (s) => s.get(KEY)).catch(() => undefined);
    if (kept?.file instanceof Blob && typeof kept.gain === 'number') this.set({ ...kept, name: String(kept.name) });
  }

  /** Takes a file; false when it plays only until the page closes. Throws when it is not music. */
  async choose(file: File): Promise<boolean> {
    if (file.size > MAX_BYTES) throw new Error('That file is too large: 100 MB at most.');
    let buffer: AudioBuffer;
    try {
      buffer = await new OfflineAudioContext(1, 1, MEASURE_HZ).decodeAudioData(await file.arrayBuffer());
    } catch {
      throw new Error(`${file.name} is not a sound file this browser can play.`);
    }
    const gain = levelGain(Array.from({ length: buffer.numberOfChannels }, (_, i) => buffer.getChannelData(i)));
    const track: OwnTrack = { name: file.name, file: new Blob([file], { type: file.type }), gain };
    this.set(track);
    return this.store('readwrite', (s) => s.put(track, KEY)).then(() => true, () => false);
  }

  /** Back to the track that comes with the page. */
  async clear(): Promise<void> {
    this.set(null);
    await this.store('readwrite', (s) => s.delete(KEY)).catch(() => undefined);
  }

  private async store<T>(mode: IDBTransactionMode, ask: (store: IDBObjectStore) => IDBRequest): Promise<T> {
    const db = await new Promise<IDBDatabase>((resolve, reject) => {
      const request = indexedDB.open(DB_NAME, 1);
      request.onupgradeneeded = () => request.result.createObjectStore(STORE);
      request.onsuccess = () => resolve(request.result);
      request.onerror = () => reject(request.error);
      request.onblocked = () => reject(new Error('blocked'));
    });
    try {
      return await new Promise<T>((resolve, reject) => {
        const tx = db.transaction(STORE, mode);
        const request = ask(tx.objectStore(STORE));
        tx.oncomplete = () => resolve(request.result as T);
        tx.onerror = tx.onabort = () => reject(tx.error);
      });
    } finally {
      db.close();
    }
  }
}
