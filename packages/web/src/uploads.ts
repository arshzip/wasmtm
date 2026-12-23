/*
 * The player's own maps: .Challenge.Gbx files, chosen in the campaigns
 * or dropped on the page, and kept in this browser (IndexedDB "wasmtm-maps").
 * They are never sent anywhere. To the rest of the page they are files like
 * the game's, in a campaign of their own: HttpSource asks here first.
 */
import { mapFile } from './library';
import { HttpError } from './net';
import { plainName, type MapHeader } from './race';

/** The campaign they are in: their ids begin with it. */
export const MY_MAPS = 'My maps';
export const isUpload = (id: string): boolean => id.startsWith(`${MY_MAPS}/`);

const DB_NAME = 'wasmtm-maps';
const STORE = 'maps';
const MAX_BYTES = 16 * 1024 * 1024;
const FOLDER = mapFile(`${MY_MAPS}/`, '').slice(0, -2);
const EXT = 'Challenge.Gbx';

/** The environment a map's file names in its head ("Stadium"), or ''. */
export function environmentOf(bytes: Uint8Array): string {
  const head = new TextDecoder('latin1').decode(bytes.subarray(0, 65536));
  return /<desc [^>]*\benvir="(\w+)"/.exec(head)?.[1] ?? '';
}

/** A map's name from its file's. */
export function nameOfFile(file: string): string {
  const name = file.replace(/\.gbx$/i, '').replace(/\.(challenge|map|replay)$/i, '');
  return plainName(name).replace(/[\\/]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 80) || 'Map';
}

export class Uploads {
  private readonly files = new Map<string, Uint8Array>();

  /** The maps of earlier visits. */
  async open(): Promise<void> {
    const kept = await this.store<{ id: string; bytes: Uint8Array }[]>('readonly', (s) => s.getAll()).catch(() => []);
    for (const map of kept) if (typeof map?.id === 'string' && isUpload(map.id) && map.bytes instanceof Uint8Array) this.files.set(map.id, map.bytes);
  }

  get ids(): string[] {
    return [...this.files.keys()].sort();
  }

  /** A file of theirs; null when the path is none of theirs. */
  file(path: string): Uint8Array | null {
    if (path.startsWith(`${FOLDER}/`)) {
      const bytes = path.endsWith(`.${EXT}`) ? this.files.get(`${MY_MAPS}/${path.slice(FOLDER.length + 1, -EXT.length - 1)}`) : undefined;
      if (bytes) return bytes;
    } else if (!path.startsWith(`hints/${MY_MAPS.toLowerCase()}/`)) return null;
    /* nor does the server have it: a replay, a file list */
    throw new HttpError(path, 404);
  }

  /** Takes a file; its id, and whether it is kept for the next visit. Throws when it is not a map. */
  async add(file: File, headerOf: (bytes: Uint8Array) => MapHeader | null): Promise<{ id: string; kept: boolean }> {
    if (file.size > MAX_BYTES) throw new Error(`${file.name} is too large for a map.`);
    const bytes = new Uint8Array(await file.arrayBuffer());
    const header = bytes.length > 16 && String.fromCharCode(...bytes.subarray(0, 3)) === 'GBX' ? headerOf(bytes) : null;
    if (!header?.uid) throw new Error(`${file.name} is not a map (.Challenge.Gbx).`);
    /* the same map again takes its own place; another of its name does not */
    const name = `${MY_MAPS}/${nameOfFile(file.name)}`;
    let id = name;
    for (let n = 2; this.files.has(id) && headerOf(this.files.get(id)!)?.uid !== header.uid; n++) id = `${name} ${n}`;
    this.files.set(id, bytes);
    const kept = await this.store('readwrite', (s) => s.put({ id, bytes })).then(() => true, () => false);
    return { id, kept };
  }

  async remove(id: string): Promise<void> {
    this.files.delete(id);
    await this.store('readwrite', (s) => s.delete(id)).catch(() => undefined);
  }

  private async store<T>(mode: IDBTransactionMode, ask: (store: IDBObjectStore) => IDBRequest): Promise<T> {
    const db = await new Promise<IDBDatabase>((resolve, reject) => {
      const request = indexedDB.open(DB_NAME, 1);
      request.onupgradeneeded = () => request.result.createObjectStore(STORE, { keyPath: 'id' });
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
