/*
 * Hotseat's screens: who plays and on what, whose turn it is, and the
 * standings. hotseat.ts has the rules.
 */
import { Hotseat, MAX_PLAYERS, MAX_TRIES, MIN_PLAYERS, type Player } from './hotseat';
import type { Library } from './library';
import type { Menus, Screen } from './nav';
import { formatRun, type Run } from './race';
import { button, byId, element } from './ui';

const KEY = 'wasmtm:hotseat:v1';

interface Setup {
  names: string[];
  players: number;
  tries: number;
}

function readSetup(): Setup {
  let v: Partial<Setup> = {};
  try {
    v = (JSON.parse(localStorage.getItem(KEY) ?? '{}') ?? {}) as Partial<Setup>;
  } catch {
    /* the defaults */
  }
  const whole = (n: unknown, min: number, max: number, or: number) => (Number.isInteger(n) ? Math.min(max, Math.max(min, n as number)) : or);
  return {
    names: Array.from({ length: MAX_PLAYERS }, (_, i) => (Array.isArray(v.names) && typeof v.names[i] === 'string' ? v.names[i].slice(0, 20) : `Player ${i + 1}`)),
    players: whole(v.players, MIN_PLAYERS, MAX_PLAYERS, MIN_PLAYERS),
    tries: whole(v.tries, 1, MAX_TRIES, 3),
  };
}

export interface HotseatHost {
  readonly menus: Menus;
  readonly library: Library;
  lastMap(): string;
  nextMap(id: string): string;
  chooseMap(now: string, choose: (id: string) => void): void;
  /* loads the map if need be, then the next turn's screen */
  begin(game: Hotseat, map: string): void;
  /* the player whose turn it is starts */
  drive(): void;
  end(): void;
}

export class HotseatScreens {
  readonly setup: Screen;
  readonly turn: Screen;
  readonly standings: Screen;
  private readonly values = readSetup();
  private map = '';
  private game: Hotseat | null = null;

  constructor(private readonly host: HotseatHost) {
    const rows = byId('hotseat-rows');
    const row = (label: string, control: HTMLElement) => {
      const el = element(control instanceof HTMLButtonElement ? 'div' : 'label', 'setting');
      el.append(element('span', '', label), control);
      rows.append(el);
      return el;
    };
    const count = (from: number, to: number, value: number) => {
      const el = element('select');
      for (let n = from; n <= to; n++) el.add(new Option(String(n), String(n)));
      el.value = String(value);
      return el;
    };
    const players = count(MIN_PLAYERS, MAX_PLAYERS, this.values.players);
    row('Players', players);
    const seats = this.values.names.map((name, i) => {
      const input = element('input');
      input.type = 'text';
      input.maxLength = 20;
      input.value = name;
      input.autocomplete = 'off';
      input.spellcheck = false;
      input.addEventListener('input', () => {
        this.values.names[i] = input.value;
        this.keep();
      });
      return row(`Seat ${i + 1}`, input);
    });
    const show = () => seats.forEach((el, i) => (el.hidden = i >= this.values.players));
    players.addEventListener('change', () => {
      this.values.players = Number(players.value);
      show();
      this.keep();
    });
    show();
    const tries = count(1, MAX_TRIES, this.values.tries);
    tries.addEventListener('change', () => {
      this.values.tries = Number(tries.value);
      this.keep();
    });
    row('Tries each', tries);
    const map = button('setting-button');
    const name = () => (map.textContent = host.library.name(this.map));
    map.addEventListener('click', () => host.chooseMap(this.map, (id) => {
      this.map = id;
      host.menus.close();
      name();
    }));
    row('Map', map);
    const start = button('menu-button', 'Start');
    start.addEventListener('click', () => {
      host.begin(new Hotseat(this.values.names.slice(0, this.values.players), this.values.tries), this.map);
    });
    rows.append(start);

    this.setup = {
      el: byId('hotseat'),
      wrap: true,
      opened: () => {
        this.map ||= host.lastMap();
        name();
      },
      first: () => start,
    };
    this.turn = {
      el: byId('turn'),
      wrap: true,
      /* the game goes on: leaving it is in the pause menu */
      back: () => undefined,
      press: (press) => {
        if (press !== 'start') return false;
        host.drive();
        return true;
      },
    };
    this.standings = { el: byId('standings'), wrap: true, back: () => host.end() };
    byId('turn-go').addEventListener('click', () => {
      if (this.game?.over) this.showStandings();
      else host.drive();
    });
    byId('standings-again').addEventListener('click', () => this.game && host.begin(this.game.again(), this.map));
    byId('standings-next').addEventListener('click', () => {
      this.map = host.nextMap(this.map);
      if (this.game) host.begin(this.game.again(), this.map);
    });
    byId('standings-menu').addEventListener('click', () => host.end());
  }

  private keep(): void {
    try {
      localStorage.setItem(KEY, JSON.stringify(this.values));
    } catch {
      /* until the page closes */
    }
  }

  /** The next player's card, after a turn (`last`) or at the start. */
  showTurn(game: Hotseat, map: string, last?: { player: Player; run: Run | null; leads: boolean; better: boolean }): void {
    this.game = game;
    this.map = map;
    const header = this.host.library.header(map);
    const time = (run: Run) => formatRun(header, run.time, run.respawns ?? 0);
    byId('turn-last').textContent = !last
      ? this.host.library.name(map)
      : !last.run
        ? `${last.player.name} gave up that try`
        : `${last.player.name}: ${time(last.run)}${last.leads ? ', in the lead' : last.better ? ', their best' : ''}`;
    byId('turn-name').textContent = game.over ? 'That was the last try' : game.player.name;
    const best = game.leader?.best;
    byId('turn-note').textContent = game.over ? '' : `Try ${game.round} of ${game.tries}${best ? ` · ${time(best)} to beat` : ''}`;
    byId('turn-go').textContent = game.over ? 'Standings' : 'Go';
    this.fill(byId('turn-table'), game, map);
    this.host.menus.reset(this.turn);
  }

  private showStandings(): void {
    const game = this.game!;
    const { leader } = game;
    byId('standings-map').textContent = this.host.library.name(this.map);
    byId('standings-title').textContent = leader ? `${leader.name} wins` : 'Nobody finished';
    this.fill(byId('standings-table'), game, this.map);
    this.host.menus.reset(this.standings);
  }

  private fill(list: HTMLElement, game: Hotseat, map: string): void {
    const header = this.host.library.header(map);
    const first = game.leader?.best;
    list.replaceChildren(...game.standings().map((player) => {
      const row = element('li', !game.over && player === game.player ? 'next' : '');
      const gap = player.best && first && player.best !== first && player.best.time >= first.time ? `+${((player.best.time - first.time) / 1000).toFixed(2)}` : '';
      row.append(
        element('span', 'standing-name', player.name),
        element('span', 'standing-gap', gap),
        element('span', 'standing-time', player.best ? formatRun(header, player.best.time, player.best.respawns ?? 0) : '–'),
        element('span', 'standing-tries', `${player.tries.length}/${game.tries}`),
      );
      return row;
    }));
  }
}
