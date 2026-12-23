/*
 * The install's maps: their series, and what their files say (the header with
 * the medal times, the picture). A map's file is read when something shows
 * it, a few at a time; its header is then kept in localStorage, so progress
 * and records can name a map without its file.
 */
import type { Engine } from './engine';
import { seriesOf, type Known, type Series } from './progress';
import { plainName, type MapHeader, type Run } from './race';
import type { Records } from './records';

/* A map's id is its path under the campaigns without the extension; the
   Nations White maps go by their bare name (A01-Race). */
const CAMPAIGNS_DIR = 'GameData/Tracks/Campaigns';
const DEFAULT_FOLDER = 'Nations/White';
export const DEFAULT_MAP = 'A01-Race';
const HEADERS_KEY = 'wasmtm:headers:v1';
const READERS = 3;

export function mapFile(id: string, ext: string): string {
  return `${CAMPAIGNS_DIR}/${id.includes('/') ? id : `${DEFAULT_FOLDER}/${id}`}.${ext}`;
}

/** A map's name as its file has it. */
export const mapLabel = (id: string): string => id.slice(id.lastIndexOf('/') + 1);

export interface MapCard {
  url: string | null;
  header: MapHeader | null;
  /** its rows top first (a map's picture), not bottom first as in a map file */
  upright?: boolean;
}

export class Library implements Known {
  readonly series: Series[];
  /* every map, in the order "next map" follows */
  ids: string[] = [];
  private readonly headers = new Map<string, MapHeader>();
  private readonly byUid = new Map<string, string>();
  private readonly cards = new Map<string, Promise<MapCard>>();
  private readonly jobs: { id: string; run: () => Promise<void> }[] = [];
  private reading = 0;
  private saving = 0;
  /** A header became known. */
  onHeader: () => void = () => undefined;

  constructor(
    manifest: string[],
    private readonly file: (path: string) => Promise<Uint8Array>,
    private readonly engine: Engine,
    private readonly records: Records,
    /* a campaign that is there even when it is empty: the player's own (uploads.ts), and not counted with the others */
    private readonly mine = '',
  ) {
    const prefix = CAMPAIGNS_DIR.slice('GameData/'.length) + '/';
    const folders = new Map<string, string[]>();
    for (const f of manifest) {
      if (!f.startsWith(prefix) || !f.endsWith('.Challenge.Gbx')) continue;
      const rel = f.slice(prefix.length, -'.Challenge.Gbx'.length);
      const slash = rel.lastIndexOf('/');
      const folder = rel.slice(0, slash);
      if (slash < 0 || folder.startsWith('BaseEditorSimple')) continue;
      const list = folders.get(folder) ?? [];
      list.push(folder === DEFAULT_FOLDER ? rel.slice(slash + 1) : rel);
      folders.set(folder, list);
    }
    if (folders.size === 0) folders.set(DEFAULT_FOLDER, [DEFAULT_MAP]);
    if (mine && !folders.has(mine)) folders.set(mine, []);
    for (const list of folders.values()) list.sort();
    this.series = seriesOf(folders);
    this.count();
    try {
      const kept = JSON.parse(localStorage.getItem(HEADERS_KEY) ?? '{}') as Record<string, MapHeader>;
      for (const [id, header] of Object.entries(kept)) if (header && typeof header.uid === 'string' && typeof header.gold === 'number') this.know(id, header);
    } catch {
      /* read again */
    }
  }

  private count(): void {
    this.ids = this.series.flatMap((s) => s.levels.flatMap((l) => l.maps));
  }

  /** The maps of the campaigns, without the player's own. */
  get campaigns(): string[] {
    return this.mine ? this.ids.filter((id) => !id.startsWith(`${this.mine}/`)) : this.ids;
  }

  /** The player's own campaign has these maps now; `changed`: one whose file is another. */
  own(maps: string[], changed?: string): void {
    const level = this.series.find((s) => s.id === this.mine)?.levels[0];
    if (!level) return;
    level.maps = [...maps];
    this.count();
    if (changed) {
      this.cards.delete(changed);
      this.headers.delete(changed);
    }
  }

  has(id: string): boolean {
    return this.ids.includes(id);
  }

  seriesOf(id: string): Series | null {
    return this.series.find((s) => s.levels.some((l) => l.maps.includes(id))) ?? null;
  }

  header(id: string): MapHeader | null {
    return this.headers.get(id) ?? null;
  }

  run(id: string): Run | null {
    const uid = this.headers.get(id)?.uid;
    return uid ? this.records.get(uid) : null;
  }

  /** The map's name: its header's, or its file's until that is known. */
  name(id: string): string {
    return this.header(id)?.name || mapLabel(id);
  }

  next(id: string | undefined): string {
    return this.ids[(this.ids.indexOf(id ?? '') + 1) % this.ids.length];
  }

  /** Keeps what a map's file says about it. */
  learn(id: string, header: MapHeader | null): void {
    if (!header || this.headers.get(id)?.uid === header.uid) return;
    this.know(id, header);
    clearTimeout(this.saving);
    this.saving = window.setTimeout(() => {
      try {
        localStorage.setItem(HEADERS_KEY, JSON.stringify(Object.fromEntries(this.headers)));
      } catch {
        /* read again next time */
      }
    }, 500);
    this.onHeader();
  }

  private know(id: string, header: MapHeader): void {
    const { name, uid, author, bronze, silver, gold, authorTime, playMode } = header;
    this.headers.set(id, { name: plainName(name), uid, author, authorZone: '', bronze, silver, gold, authorTime, laps: 0, lapRace: 0, checkpoints: 0, playMode, comments: '', thumbnail: 0 });
    this.byUid.set(uid, id);
  }

  /** The map of this uid, if its header is known. */
  idOf(uid: string): string | undefined {
    return this.byUid.get(uid);
  }

  /** A map whose file is not to be read: its picture (a map's). */
  give(id: string, url: string): void {
    this.cards.set(id, Promise.resolve({ url, header: this.header(id), upright: true }));
  }

  /** A map's picture and header, from its file; `first` before the others asked for. */
  card(id: string, first = false): Promise<MapCard> {
    let card = this.cards.get(id);
    if (!card) {
      card = new Promise<MapCard>((resolve) => {
        const job = async () => {
          try {
            const bytes = await this.file(mapFile(id, 'Challenge.Gbx'));
            const jpeg = this.engine.mapThumbnail(bytes);
            const header = this.engine.mapHeader(bytes) as MapHeader | null;
            this.learn(id, header);
            resolve({ url: jpeg ? URL.createObjectURL(new Blob([jpeg as Uint8Array<ArrayBuffer>], { type: 'image/jpeg' })) : null, header });
          } catch {
            this.cards.delete(id); // asked for again the next time it is shown
            resolve({ url: null, header: this.header(id) });
          }
        };
        this.jobs.push({ id, run: job });
      });
      this.cards.set(id, card);
    }
    if (first) this.hurry([id]);
    this.read();
    return card;
  }

  /** These maps' files before the others still waiting. */
  hurry(ids: string[]): void {
    const now = this.jobs.filter((j) => ids.includes(j.id));
    if (now.length) this.jobs.splice(0, this.jobs.length, ...now, ...this.jobs.filter((j) => !ids.includes(j.id)));
  }

  private read(): void {
    while (this.reading < READERS && this.jobs.length > 0) {
      this.reading++;
      void this.jobs.shift()!.run().finally(() => {
        this.reading--;
        this.read();
      });
    }
  }

  /** The records whose map is not known yet (made before maps were remembered). */
  private unknown(): number {
    return this.records.uids().filter((uid) => !this.byUid.has(uid)).length;
  }

  /**
   * Finds the maps of the records there are: reads the maps' files one after
   * the other (18 kB each) until every record has its map. Only ever work for
   * records from before, or imported ones.
   */
  async findRecords(pause: () => boolean): Promise<void> {
    for (const id of this.ids) {
      if (this.unknown() === 0) return;
      if (this.headers.has(id)) continue;
      while (pause()) await new Promise((resolve) => setTimeout(resolve, 500));
      try {
        this.learn(id, this.engine.mapHeader(await this.file(mapFile(id, 'Challenge.Gbx'))) as MapHeader | null);
      } catch {
        /* another time */
      }
    }
  }

  /** The maps with a record, in the campaigns' order. */
  recorded(): string[] {
    return this.ids.filter((id) => this.run(id) !== null);
  }
}
