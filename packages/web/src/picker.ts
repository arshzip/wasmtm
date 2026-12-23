/*
 * The campaigns: a rail of series, the chosen one's maps level by level with
 * the medals won on them, and the focused map's picture and times.
 */
import type { Library } from './library';
import { mapLabel } from './library';
import type { Press, Screen } from './nav';
import { medalOn, MEDALS, progress, seriesMaps, stillLocked, type Progress } from './progress';
import { MEDAL_NAMES } from './race';
import type { SettingsStore } from './settings';
import { button, byId, element, mapCredit, medalTable } from './ui';

/** The medals won as four counts. */
export function tally(p: Progress): HTMLElement[] {
  return MEDALS.map((medal) => {
    const el = element('span', 'tally-medal');
    el.title = `${p.won[medal]} of ${p.possible / MEDALS.length} ${MEDAL_NAMES[medal].toLowerCase()} medals`;
    el.append(element('i', `medal medal-${medal}`), String(p.won[medal]));
    return el;
  });
}

export const percent = (p: Progress): number => (p.possible ? Math.floor((p.medals / p.possible) * 100) : p.maps ? Math.floor((p.finished / p.maps) * 100) : 0);

export class Picker implements Screen {
  readonly el = byId('picker');
  private readonly rail = byId('picker-series');
  private readonly levels = byId('picker-levels');
  private readonly thumb = byId<HTMLImageElement>('picker-thumb');
  private shown = 0;
  private detail = '';
  /* what choosing a map does, and the map that is marked */
  private choose: (id: string) => void = () => undefined;
  private now = '';
  /* the campaign of the player's own maps (uploads.ts), and what its buttons do */
  mine: { series: string; add(): void; remove(id: string): void } | null = null;

  constructor(private readonly library: Library, private readonly settings: SettingsStore, private readonly moved: () => void) {
    library.series.forEach((series, i) => {
      const tab = button('rail-item');
      tab.tabIndex = -1;
      tab.append(element('small', '', series.campaign), element('span', '', series.title), element('i', 'rail-bar'));
      tab.addEventListener('click', () => this.show(i));
      this.rail.append(tab);
    });
    this.levels.addEventListener('focusin', (event) => {
      const id = (event.target as HTMLElement).closest<HTMLElement>('.map-tile')?.dataset.map;
      if (id) this.showDetail(id);
    });
    this.levels.addEventListener('click', (event) => {
      const tile = (event.target as HTMLElement).closest<HTMLElement>('.map-tile');
      if ((event.target as HTMLElement).closest('.map-remove')) this.mine?.remove(tile!.dataset.map!);
      else if (tile?.classList.contains('add')) this.mine?.add();
      else if (tile?.dataset.map && !tile.classList.contains('locked')) this.choose(tile.dataset.map);
    });
  }

  /** Before it is shown: what a chosen map is for, and where to start (a map, or a campaign). */
  aim(title: string, now: string, choose: (id: string) => void, at = ''): this {
    byId('picker-title').textContent = title;
    this.now = now;
    this.choose = choose;
    this.shown = Math.max(0, this.library.series.findIndex((s) => (at ? s.id === at : seriesMaps(s).includes(now))));
    return this;
  }

  opened(): void {
    this.show(this.shown, false);
    const total = progress(this.library.campaigns, this.library);
    byId('picker-total').replaceChildren(...tally(total), element('span', 'tally-share', `${total.medals} of ${total.possible} medals`));
  }

  first(): HTMLElement | null {
    const tiles = [...this.levels.querySelectorAll<HTMLElement>('.map-tile')];
    return tiles.find((t) => t.dataset.map === this.now) ?? tiles.find((t) => !t.classList.contains('locked')) ?? null;
  }

  press(press: Press): boolean {
    if (press === 'prev' || press === 'next') {
      this.show(this.shown + (press === 'prev' ? -1 : 1));
      this.moved();
      return true;
    }
    const id = (document.activeElement as HTMLElement | null)?.dataset.map;
    if (press === 'other' && id && this.own(id)) {
      this.mine!.remove(id);
      this.moved();
      return true;
    }
    return false;
  }

  private own(id: string): boolean {
    return this.mine !== null && id.startsWith(`${this.mine.series}/`);
  }

  /** Whether a map may be raced (always, unless the levels open one by one). */
  open(id: string): boolean {
    const series = this.library.seriesOf(id);
    if (!this.settings.values.unlock || !series) return true;
    return stillLocked(series, series.levels.findIndex((l) => l.maps.includes(id)), this.library) === 0;
  }

  private show(index: number, focus = true): void {
    const { series } = this.library;
    this.shown = (index + series.length) % series.length;
    [...this.rail.children].forEach((tab, i) => {
      const p = progress(seriesMaps(series[i]), this.library);
      tab.classList.toggle('active', i === this.shown);
      tab.querySelector<HTMLElement>('.rail-bar')!.style.setProperty('--share', String(percent(p) / 100));
    });
    this.rail.children[this.shown]?.scrollIntoView({ block: 'nearest', inline: 'center' });
    const current = series[this.shown];
    this.levels.replaceChildren(...current.levels.map((level, i) => {
      const section = element('section', `level level-${level.name.toLowerCase() || 'plain'}`);
      const missing = this.settings.values.unlock ? stillLocked(current, i, this.library) : 0;
      const p = progress(level.maps, this.library);
      const head = element('h3');
      head.append(level.name || current.title);
      const note = element('span', 'tally');
      const mine = this.mine?.series === current.id;
      if (mine) note.textContent = 'Maps from your own files. They stay in this browser.';
      else if (missing) note.textContent = `Win a medal on ${missing} more ${current.levels[i - 1].name.toLowerCase()} map${missing > 1 ? 's' : ''} to open`;
      else note.append(...(p.possible ? tally(p) : [`${p.finished} of ${p.maps} finished`]));
      head.append(note);
      const grid = element('div', 'map-grid');
      grid.append(...level.maps.map((id) => this.tile(id, missing > 0)));
      if (mine) {
        const add = button('map-tile add');
        add.append(element('span', 'map-thumb', '+'), element('span', 'map-name', 'Add a map, replay or video'));
        grid.append(add);
      }
      section.append(head, grid);
      return section;
    }));
    this.library.hurry(seriesMaps(current));
    this.levels.scrollTop = 0;
    if (!seriesMaps(current).length) this.showDetail('');
    if (focus) this.first()?.focus({ preventScroll: true });
    if (focus) document.activeElement?.scrollIntoView({ block: 'nearest' });
  }

  /** The player's own maps are others now. */
  refresh(): void {
    if (!this.el.hidden) this.show(this.shown);
  }

  private tile(id: string, locked: boolean): HTMLElement {
    const tile = button(`map-tile${locked ? ' locked' : ''}${id === this.now ? ' current' : ''}`);
    tile.dataset.map = id;
    if (locked) tile.setAttribute('aria-disabled', 'true');
    const picture = element('span', 'map-thumb');
    const img = element('img');
    img.alt = '';
    img.hidden = true;
    picture.append(img);
    const medal = element('i');
    const mark = () => {
      const won = medalOn(id, this.library);
      medal.className = won ? `map-medal medal medal-${won}` : this.library.run(id) ? 'map-medal finished' : 'map-medal';
      medal.title = won ? `${MEDAL_NAMES[won]} medal` : this.library.run(id) ? 'Finished' : '';
    };
    mark();
    tile.append(picture, element('span', 'map-name', mapLabel(id)), medal);
    if (this.own(id)) {
      const remove = element('span', 'map-remove', '×');
      remove.title = 'Remove this map from here';
      tile.append(remove);
    }
    void this.library.card(id).then((card) => {
      mark();
      if (!card.url) return;
      img.src = card.url;
      img.classList.toggle('upright', !!card.upright);
      img.hidden = false;
    });
    return tile;
  }

  private showDetail(id: string): void {
    this.detail = id;
    byId('picker-remove').hidden = !this.own(id);
    if (!id) {
      byId('picker-name').textContent = 'No maps yet';
      byId('picker-author').textContent = 'A .Challenge.Gbx to race it. A .Replay.Gbx, or a video exported from here, to watch the run again. Choose a file or drop it anywhere on the page.';
      byId('picker-medals').innerHTML = '';
      this.thumb.hidden = true;
      return;
    }
    const header = this.library.header(id);
    const fill = (h = header) => {
      byId('picker-name').textContent = h?.name || mapLabel(id);
      byId('picker-author').textContent = mapCredit(h);
      byId('picker-medals').innerHTML = h ? medalTable(h, this.library.run(id)) : '';
    };
    fill();
    this.thumb.hidden = true;
    void this.library.card(id, true).then((card) => {
      if (this.detail !== id) return;
      fill(card.header);
      if (!card.url) return;
      this.thumb.src = card.url;
      this.thumb.classList.toggle('upright', !!card.upright);
      this.thumb.hidden = false;
    });
  }
}
