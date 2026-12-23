/*
 * The title, the home menu, the cars and the records. What they start is
 * main.ts's (Game).
 */
import { track } from './analytics';
import { enterFullscreen } from './input';
import type { Library } from './library';
import { mapLabel } from './library';
import type { Menus, Press, Screen } from './nav';
import { percent, tally } from './picker';
import { medalOn, nextChase, progress } from './progress';
import { formatRun, MEDAL_NAMES } from './race';
import type { Records } from './records';
import { button, byId, element, notice } from './ui';

export interface Game {
  readonly menus: Menus;
  readonly library: Library;
  readonly records: Records;
  /* the map to go on with, and one to start after it */
  lastMap(): string;
  race(id: string): void;
  openMap(id: string): boolean;
  campaigns(): void;
  /* the player's own maps; null: there are none here */
  mine: (() => void) | null;
  hotseat(): void;
  settings(): void;
  controls(): void;
  /* the loaded map's car and its paints; null while nothing is loaded */
  cars(): { car: string; own: boolean; chosen: string; paints: string[] } | null;
  showCar(shown: boolean): void;
  paint(name: string, keep: boolean): void;
}

export class Title implements Screen {
  readonly el = byId('title');
  readonly live = true;

  constructor(private readonly go: () => void) {
    this.el.addEventListener('click', (event) => {
      if (!(event.target instanceof HTMLAnchorElement)) go();
    });
  }

  press(): boolean {
    this.go();
    return true;
  }
}

/* the cars as the player knows them, by the game's names */
const CAR_NAMES: Record<string, string> = {
  StadiumCar: 'Stadium car', SportCar: 'Island car', BayCar: 'Bay car', CoastCar: 'Coast car', SnowCar: 'Snow car', Rally: 'Rally car', American: 'Desert car',
};

/* United's own paints are called U_Blue and so on */
const paintName = (name: string) => name.replace(/^U_/, '').replaceAll('_', ' ') || 'Standard';

/* a menu entry's second line */
const note = (id: string, text: string) => (byId(id).querySelector('small')!.textContent = text);

export class Home implements Screen {
  readonly el = byId('home');
  readonly live = true;
  readonly wrap = true;
  private chase = '';

  constructor(private readonly game: Game, private readonly toTitle: () => void) {
    const on = (id: string, go: () => void) => byId(id).addEventListener('click', go);
    on('home-continue', () => game.race(game.lastMap()));
    on('home-chase', () => game.race(this.chase));
    on('home-campaigns', () => game.campaigns());
    byId('home-mine').hidden = !game.mine;
    on('home-mine', () => game.mine?.());
    on('home-hotseat', () => game.hotseat());
    on('home-cars', () => game.menus.show(cars));
    on('home-records', () => game.menus.show(records));
    on('home-settings', () => game.settings());
    on('home-controls', () => game.controls());
    /* the about page, in a tab of its own: the race stays where it is */
    on('home-about', () => {
      track('about');
      window.open('https://arsh.zip/tm/about', '_blank', 'noopener');
    });
    const cars = new Cars(game);
    const records = new RecordsList(game);
    const fullscreen = byId<HTMLButtonElement>('home-fullscreen');
    /* an iPhone gives a page no fullscreen: the app on the home screen has the whole screen */
    const installed = matchMedia('(display-mode: fullscreen), (display-mode: standalone)').matches || (navigator as Navigator & { standalone?: boolean }).standalone === true;
    const toHomeScreen = !document.documentElement.requestFullscreen && !installed && matchMedia('(pointer: coarse)').matches;
    /* the same in the pause menu */
    const pauseFullscreen = byId<HTMLButtonElement>('pause-fullscreen');
    for (const button of [fullscreen, pauseFullscreen]) {
      button.hidden = !document.documentElement.requestFullscreen && !toHomeScreen;
      button.addEventListener('click', () => {
        if (!document.fullscreenElement) track('fullscreen', { where: button === fullscreen ? 'home' : 'pause' });
        if (toHomeScreen) notice('For the whole screen: Share, then Add to Home Screen');
        else if (document.fullscreenElement) void document.exitFullscreen().catch(() => undefined);
        else void enterFullscreen();
      });
    }
    pauseFullscreen.hidden ||= installed;
    document.addEventListener('fullscreenchange', () => {
      for (const button of [fullscreen, pauseFullscreen]) button.textContent = document.fullscreenElement ? 'Leave fullscreen' : 'Fullscreen';
    });
  }

  first(): HTMLElement {
    return byId('home-continue');
  }

  back(): void {
    this.toTitle();
  }

  opened(): void {
    this.update();
  }

  /** The entries' second lines, from what is known now. */
  update(): void {
    const { library, records } = this.game;
    const last = this.game.lastMap();
    const run = library.run(last);
    byId('home-continue').querySelector('span')!.textContent = records.size ? 'Continue' : 'Race';
    note('home-continue', `${library.name(last)}${run ? ` · ${formatRun(library.header(last), run.time, run.respawns ?? 0)}` : ''}`);
    const total = progress(library.campaigns, library);
    const mine = library.ids.length - library.campaigns.length;
    note('home-mine', mine ? `${mine} map${mine > 1 ? 's' : ''}` : 'Race your own maps, watch replays, or replay a video you exported');
    note('home-campaigns', total.medals ? `${total.medals} of ${total.possible} medals · ${percent(total)}%` : `${total.maps} maps`);
    const chase = nextChase(library.ids.filter((id) => this.game.openMap(id)), library);
    byId('home-chase').hidden = !chase;
    if (chase) {
      this.chase = chase.id;
      const gap = chase.unit === 'ms' ? `${(chase.gap / 1000).toFixed(2)} s away` : `${chase.gap} respawn${chase.gap === 1 ? '' : 's'} too many`;
      note('home-chase', `${MEDAL_NAMES[chase.medal]} on ${library.name(chase.id)} · ${gap}`);
    }
    note('home-records', records.size ? `${records.size} map${records.size > 1 ? 's' : ''}` : 'None yet');
    const cars = this.game.cars();
    note('home-cars', cars ? `${cars.own ? 'Our own car' : (CAR_NAMES[cars.car] ?? cars.car)} · ${paintName(cars.chosen)}` : '');
  }
}

/* the loaded map's car in its paints, the car itself behind the list */
class Cars implements Screen {
  readonly el = byId('cars');
  readonly live = true;
  readonly wrap = true;
  private readonly list = byId('cars-list');
  private chosen = '';

  constructor(private readonly game: Game) {
    this.list.addEventListener('focusin', (event) => {
      const name = (event.target as HTMLElement).dataset.paint;
      if (name !== undefined) game.paint(name, false);
    });
    this.list.addEventListener('click', (event) => {
      const name = (event.target as HTMLElement).closest<HTMLElement>('[data-paint]')?.dataset.paint;
      if (name === undefined) return;
      this.chosen = name;
      game.paint(name, true);
      game.menus.close();
    });
  }

  opened(): void {
    const cars = this.game.cars();
    this.chosen = cars?.chosen ?? '';
    byId('cars-note').textContent = !cars ? 'The map is still loading.' : cars.own ? 'Our own car, the same on every map, yours included.' : `${CAR_NAMES[cars.car] ?? cars.car}. Every environment has its own car: race there to paint it.`;
    this.list.replaceChildren(...['', ...(cars?.paints ?? [])].map((name) => {
      const el = button(`list-button${name === this.chosen ? ' chosen' : ''}`, paintName(name));
      el.dataset.paint = name;
      return el;
    }));
    this.game.showCar(true);
  }

  first(): HTMLElement | null {
    return [...this.list.children].find((el) => (el as HTMLElement).dataset.paint === this.chosen) as HTMLElement | null;
  }

  closed(): void {
    this.game.paint(this.chosen, false);
    this.game.showCar(false);
  }
}

class RecordsList implements Screen {
  readonly el = byId('records');
  readonly wrap = true;
  private readonly list = byId('records-list');

  constructor(private readonly game: Game) {
    this.list.addEventListener('click', (event) => {
      const id = (event.target as HTMLElement).closest<HTMLElement>('[data-map]')?.dataset.map;
      if (id) game.race(id);
    });
  }

  opened(): void {
    const { library } = this.game;
    byId('records-total').replaceChildren(...tally(progress(library.ids, library)));
    const rows: HTMLElement[] = [];
    let campaign = '';
    for (const id of library.recorded()) {
      const series = library.seriesOf(id)!;
      const title = [series.campaign, series.title].filter(Boolean).join(' ');
      if (title !== campaign) rows.push(element('h3', '', (campaign = title)));
      const run = library.run(id)!;
      const medal = medalOn(id, library);
      const row = button('record-row');
      row.dataset.map = id;
      row.append(
        element('i', medal ? `medal medal-${medal}` : 'medal medal-none'),
        element('span', 'record-name', library.name(id) || mapLabel(id)),
        element('span', 'record-time', formatRun(library.header(id), run.time, run.respawns ?? 0)),
        element('span', 'record-date', run.date > 86400000 ? new Date(run.date).toLocaleDateString(undefined, { day: 'numeric', month: 'short', year: 'numeric' }) : ''),
      );
      rows.push(row);
    }
    if (!rows.length) rows.push(element('p', 'lead', 'Finish a race and your best run on that map shows up here.'));
    this.list.replaceChildren(...rows);
  }

  press(press: Press): boolean {
    /* a page at a time */
    if (press !== 'prev' && press !== 'next') return false;
    this.list.scrollBy({ top: (press === 'prev' ? -0.8 : 0.8) * this.list.clientHeight });
    const rows = [...this.list.querySelectorAll<HTMLElement>('.record-row')];
    const top = this.list.getBoundingClientRect().top;
    rows.find((r) => r.getBoundingClientRect().top >= top)?.focus({ preventScroll: true });
    return true;
  }
}
