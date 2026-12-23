/*
 * What was downloaded of the game files, kept on the device (IndexedDB):
 * whole files and the byte ranges of the packs. HttpSource asks here before
 * the network, so a later visit loads from the device. When the storage is
 * unavailable (private mode, full), lookups miss and nothing is kept: the
 * files are downloaded again, nothing else changes.
 *
 * Store "files": path -> the file's bytes. Store "sizes": path -> its size.
 * Store "ranges": [path, start] -> { end, bytes }: a byte range [start, end)
 * of a file, as it was fetched. Store "ends": [path, start] -> end, the same
 * keys without the bytes, so that finding out what is kept reads no bytes.
 */
interface Kept {
  end: number;
  bytes: Uint8Array;
}

export type Span = [number, number];

const STORES = ['files', 'sizes', 'ranges', 'ends', 'meta'];
/* ranges kept by older versions are copied in batches of this many */
const TIDY_BATCH = 16;
/* above this much storage, dropping the old ranges and downloading what is
   needed again is quicker than copying them */
const TIDY_LIMIT_BYTES = 1.5e9;

/*
 * A view's own bytes. IndexedDB stores the whole buffer behind a view: the
 * ranges cut out of one multipart answer each kept the entire answer, and ten
 * maps took over 500 MB.
 */
function own(bytes: Uint8Array): Uint8Array {
  return bytes.byteLength === bytes.buffer.byteLength ? bytes : bytes.slice();
}

const done = (tx: IDBTransaction) =>
  new Promise<boolean>((resolve) => {
    tx.oncomplete = () => resolve(true);
    tx.onerror = () => resolve(false);
    tx.onabort = () => resolve(false);
  });

export class GameCache {
  private opening: Promise<IDBDatabase | null> | null = null;
  private readonly name: string;
  /* A change of this value throws the kept files away once: used when the
     server's old answers may have been kept here (a broken deployment). */
  private readonly epoch: string;
  /** Told while the ranges of an older version are made smaller (0..1). */
  onTidy: ((share: number) => void) | null = null;

  constructor(name = 'wasmtm-game', epoch = '1') {
    this.name = name;
    this.epoch = epoch;
  }

  /* the database, or null when it cannot be opened */
  private open(): Promise<IDBDatabase | null> {
    this.opening ??= new Promise((resolve) => {
      let request: IDBOpenDBRequest;
      try {
        /* version 3 added the epoch record, version 4 the "ends" */
        request = indexedDB.open(this.name, 4);
      } catch {
        resolve(null);
        return;
      }
      request.onupgradeneeded = () => {
        const db = request.result;
        for (const store of STORES) {
          if (!db.objectStoreNames.contains(store)) db.createObjectStore(store);
        }
      };
      request.onsuccess = () => {
        const db = request.result;
        /* a newer version of the page in another tab: let it upgrade */
        db.onversionchange = () => db.close();
        this.adopt(db).then(resolve, () => resolve(db));
      };
      request.onerror = () => resolve(null);
      request.onblocked = () => resolve(null);
    });
    return this.opening;
  }

  /**
   * The database, with everything kept under another epoch cleared and this
   * epoch recorded, and an older version's ranges made usable. The lookups
   * wait for this, so they see a clean cache.
   */
  private async adopt(db: IDBDatabase): Promise<IDBDatabase> {
    const tx = db.transaction(STORES, 'readwrite');
    const meta = tx.objectStore('meta');
    let tidy = false;
    const known = meta.get('epoch');
    known.onsuccess = () => {
      if (known.result === this.epoch) {
        const tidied = meta.get('ends');
        tidied.onsuccess = () => {
          tidy = !tidied.result;
        };
        return;
      }
      for (const store of ['files', 'sizes', 'ranges', 'ends']) tx.objectStore(store).clear();
      meta.put(this.epoch, 'epoch');
      meta.put(true, 'ends');
    };
    await done(tx);
    if (tidy) await this.tidy(db);
    return db;
  }

  /*
   * Ranges kept before version 4 have no "ends" and carry the whole answer
   * they were cut from (see own()): copies each range's own bytes over it,
   * so nothing is downloaded again. What cannot be copied is dropped.
   */
  private async tidy(db: IDBDatabase): Promise<void> {
    const usage = await navigator.storage?.estimate?.().then((e) => e.usage ?? 0).catch(() => 0);
    let ok = (usage ?? 0) < TIDY_LIMIT_BYTES;
    if (ok) {
      const keys = await new Promise<IDBValidKey[] | null>((resolve) => {
        const request = db.transaction('ranges', 'readonly').objectStore('ranges').getAllKeys();
        request.onsuccess = () => resolve(request.result);
        request.onerror = () => resolve(null);
      });
      ok = keys !== null;
      for (let i = 0; keys && ok && i < keys.length; i += TIDY_BATCH) {
        this.onTidy?.(i / keys.length);
        const tx = db.transaction(['ranges', 'ends'], 'readwrite');
        const ranges = tx.objectStore('ranges');
        const ends = tx.objectStore('ends');
        for (const key of keys.slice(i, i + TIDY_BATCH)) {
          const request = ranges.get(key);
          request.onsuccess = () => {
            const kept = request.result as Kept | undefined;
            if (!kept) return;
            if (kept.bytes.byteLength !== kept.bytes.buffer.byteLength) ranges.put({ end: kept.end, bytes: own(kept.bytes) } satisfies Kept, key);
            ends.put(kept.end, key);
          };
        }
        ok = await done(tx);
      }
    }
    const tx = db.transaction(['ranges', 'ends', 'meta'], 'readwrite');
    if (!ok) {
      tx.objectStore('ranges').clear();
      tx.objectStore('ends').clear();
    }
    tx.objectStore('meta').put(true, 'ends');
    await done(tx);
  }

  /** A read-write transaction over the stores; false when it fails. */
  private async write(stores: string[], fn: (tx: IDBTransaction) => void): Promise<boolean> {
    const db = await this.open();
    if (!db) return false;
    try {
      const tx = db.transaction(stores, 'readwrite');
      const finished = done(tx);
      fn(tx);
      return await finished;
    } catch {
      return false;
    }
  }

  /** Reads one entry of a store; null when it fails or holds nothing. */
  private async get<T>(store: string, key: IDBValidKey): Promise<T | null> {
    const db = await this.open();
    if (!db) return null;
    return new Promise((resolve) => {
      try {
        const request = db.transaction(store, 'readonly').objectStore(store).get(key) as IDBRequest<T | undefined>;
        request.onsuccess = () => resolve(request.result ?? null);
        request.onerror = () => resolve(null);
      } catch {
        resolve(null);
      }
    });
  }

  /** A whole file that was kept. */
  file(path: string): Promise<Uint8Array | null> {
    return this.get<Uint8Array>('files', path);
  }

  putFile(path: string, bytes: Uint8Array): Promise<boolean> {
    return this.write(['files'], (tx) => tx.objectStore('files').put(own(bytes), path));
  }

  /** A file's size, once a range of it was fetched. */
  size(path: string): Promise<number | null> {
    return this.get<number>('sizes', path);
  }

  putSize(path: string, size: number): Promise<boolean> {
    return this.write(['sizes'], (tx) => tx.objectStore('sizes').put(size, path));
  }

  /** The kept ranges [start, end) of a file in order of their start (they may overlap). */
  async spans(path: string): Promise<Span[]> {
    const db = await this.open();
    if (!db) return [];
    return new Promise((resolve) => {
      try {
        const store = db.transaction('ends', 'readonly').objectStore('ends');
        const all = IDBKeyRange.bound([path, 0], [path, Infinity]);
        const keys = store.getAllKeys(all);
        const ends = store.getAll(all);
        /* the second request: both are answered, in the same order */
        ends.onsuccess = () => resolve(keys.result.map((key, i) => [(key as [string, number])[1], ends.result[i] as number]));
        ends.onerror = () => resolve([]);
      } catch {
        resolve([]);
      }
    });
  }

  /** The bytes of the kept ranges that start at `starts` (absent: gone). */
  async load(path: string, starts: number[]): Promise<Map<number, Uint8Array>> {
    const out = new Map<number, Uint8Array>();
    const db = starts.length ? await this.open() : null;
    if (!db) return out;
    try {
      const tx = db.transaction('ranges', 'readonly');
      const finished = done(tx);
      for (const start of starts) {
        const request = tx.objectStore('ranges').get([path, start]);
        request.onsuccess = () => {
          if (request.result) out.set(start, (request.result as Kept).bytes);
        };
      }
      await finished;
    } catch {
      /* what was read so far */
    }
    return out;
  }

  /** Keeps byte ranges of a file, each from its start. */
  putRanges(path: string, list: { start: number; bytes: Uint8Array }[]): Promise<boolean> {
    return this.write(['ranges', 'ends'], (tx) => {
      const ranges = tx.objectStore('ranges');
      const ends = tx.objectStore('ends');
      for (const { start, bytes } of list) {
        const end = start + bytes.length;
        if (end === start) continue;
        /* the kept ranges inside this one are not needed any more */
        let covered = false;
        const request = ends.openCursor(IDBKeyRange.bound([path, start], [path, end - 1]));
        request.onsuccess = () => {
          const cursor = request.result;
          if (!cursor) {
            if (covered) return;
            ranges.put({ end, bytes: own(bytes) } satisfies Kept, [path, start]);
            ends.put(end, [path, start]);
            return;
          }
          if ((cursor.value as number) <= end) {
            ranges.delete(cursor.key);
            cursor.delete();
          } else if ((cursor.key as [string, number])[1] === start) {
            covered = true; // a longer one from the same start
          }
          cursor.continue();
        };
      }
    });
  }
}
