/*
 * The settings: their rows, made from settings.ts. Moving through them is the
 * menus' (nav.ts); here is only choosing keys and buttons, and the sections.
 */
import type { Press, Screen } from './nav';
import type { OwnMusic } from './own-music';
import type { Records } from './records';
import { ACTIONS, DEADZONE, FOV, keyName, PAD_ACTIONS, type Action, type GhostMode, type PadAction, type PadStyle, type Quality, type SettingsStore } from './settings';
import { byId, element, padKey } from './ui';

const QUALITIES: [Quality, string][] = [
  ['auto', 'Automatic'],
  ['high', 'High'],
  ['medium', 'Medium'],
  ['low', 'Low'],
];
export const GHOSTS: [GhostMode, string][] = [
  ['best', 'My best run'],
  ['replay', 'Author ghost'],
  ['off', 'Off'],
];

const PAD_STYLES: [PadStyle, string][] = [
  ['auto', 'As the pad in hand'],
  ['xbox', 'Xbox'],
  ['playstation', 'PlayStation'],
  ['nintendo', 'Nintendo'],
];

export class SettingsPanel implements Screen {
  readonly el = byId('settings');
  private readonly rows = byId('settings-rows');
  private readonly recordsNote: HTMLElement;
  /* the action whose key or button is being asked for */
  private waiting: { button: HTMLButtonElement; key?: Action; pad?: PadAction } | null = null;

  constructor(
    private readonly settings: SettingsStore,
    private readonly records: Records,
    private readonly ownMusic: OwnMusic,
    private readonly notice: (text: string, bad?: boolean) => void,
    /* the player leaves with the Back button */
    onBack: () => void,
    /* imported records may be the current map's */
    private readonly onImport: () => void,
  ) {
    const s = settings;
    this.title('Sound');
    this.range('Volume', 0, 100, 5, () => s.values.volume * 100, (v) => s.set({ volume: v / 100, muted: false }), (v) => `${v}%`);
    this.range('Music', 0, 100, 5, () => s.values.music * 100, (v) => s.set({ music: v / 100 }), (v) => (v ? `${v}%` : 'Off'));
    this.musicRow();
    this.checkbox('Sound off', () => s.values.muted, (muted) => s.set({ muted }));
    this.title('Picture');
    this.select('Quality', 'Automatic lowers the resolution when frames take too long', QUALITIES, () => s.values.quality, (quality) => s.set({ quality }));
    this.range('Motion blur', 0, 100, 10, () => s.values.motionBlur * 100, (v) => s.set({ motionBlur: v / 100 }), (v) => (v ? `${v}%` : 'Off'));
    this.range('Field of view', FOV.min, FOV.max, 1, () => s.values.fov, (fov) => s.set({ fov }), (v) => `${v}°`);
    this.title('Race');
    this.select('Ghost', 'Takes effect at the next start', GHOSTS, () => s.values.ghost, (ghost) => s.set({ ghost }));
    this.checkbox('Play a map\'s own scenes and cameras', () => s.values.stories, (stories) => s.set({ stories }));
    this.checkbox('Fly over a map before its first start', () => s.values.intro, (intro) => s.set({ intro }));
    this.checkbox('Open campaigns level by level', () => s.values.unlock, (unlock) => s.set({ unlock }), 'Medals on two thirds of a level open the next one');

    this.title('Gamepad');
    this.select('Button names', '', PAD_STYLES, () => s.values.padStyle, (padStyle) => s.set({ padStyle }));
    this.range('Stick dead zone', DEADZONE.min * 100, DEADZONE.max * 100, 1, () => s.values.deadzone * 100, (v) => s.set({ deadzone: v / 100 }), (v) => `${v}%`);
    this.checkbox('Rumble', () => s.values.rumble, (rumble) => s.set({ rumble }));
    for (const { action, label } of PAD_ACTIONS) {
      const button = element('button', 'setting-button');
      button.type = 'button';
      button.dataset.pads = action;
      button.addEventListener('click', () => this.ask({ button, pad: action }));
      this.row(label, '', button);
    }
    const resetPad = element('button', 'setting-button', 'Reset all buttons');
    resetPad.type = 'button';
    resetPad.addEventListener('click', () => s.resetButtons());
    this.row('', '', resetPad);

    this.title('Keys');
    for (const { action, label } of ACTIONS) {
      const button = element('button', 'setting-button');
      button.type = 'button';
      button.dataset.action = action;
      button.addEventListener('click', () => this.ask({ button, key: action }));
      this.row(label, '', button);
    }
    const reset = element('button', 'setting-button', 'Reset all keys');
    reset.type = 'button';
    reset.addEventListener('click', () => s.resetKeys());
    this.row('', '', reset);

    this.title('Records');
    const save = element('button', 'setting-button', 'Export');
    const load = element('button', 'setting-button', 'Import');
    save.type = load.type = 'button';
    const file = element('input');
    file.type = 'file';
    file.accept = 'application/json,.json';
    file.hidden = true;
    const pair = element('div', 'setting-pair');
    pair.append(save, load, file);
    this.recordsNote = this.row('My best runs', ' ', pair);
    save.addEventListener('click', () => this.exportRecords());
    load.addEventListener('click', () => file.click());
    file.addEventListener('change', () => {
      const chosen = file.files?.[0];
      file.value = '';
      if (chosen) void this.importRecords(chosen);
    });

    const back = element('button', 'setting-button settings-back', 'Back');
    back.type = 'button';
    back.addEventListener('click', onBack);
    this.rows.append(back);
    s.watch(() => this.nameButtons());
    /* before the page's own key handling: the key being chosen does nothing else */
    window.addEventListener('keydown', (event) => this.choose(event), true);
  }

  opened(): void {
    this.countRecords();
    this.nameButtons();
    this.rows.scrollTop = 0;
  }

  closed(): void {
    this.stopAsking();
  }

  /** The shoulder buttons go from section to section. */
  press(press: Press): boolean {
    if (this.waiting) {
      /* a button is being chosen with the pad: chooseButton has it */
      if (press === 'back' || press === 'start') this.stopAsking();
      return true;
    }
    if (press !== 'prev' && press !== 'next') return false;
    const titles = [...this.rows.querySelectorAll('h3')];
    const focused = document.activeElement as HTMLElement;
    const at = titles.filter((t) => t.compareDocumentPosition(focused) & Node.DOCUMENT_POSITION_FOLLOWING).length - 1;
    const title = titles[(at + (press === 'prev' ? -1 : 1) + titles.length) % titles.length];
    title.scrollIntoView({ block: 'start' });
    title.nextElementSibling?.querySelector<HTMLElement>('input, select, button')?.focus({ preventScroll: true });
    return true;
  }

  /* ---- the rows ---- */

  private title(text: string): void {
    this.rows.append(element('h3', '', text));
  }

  /** A row; returns its note's element. */
  private row(label: string, note: string, control: HTMLElement, value?: HTMLElement): HTMLElement {
    /* a label where it names one control, so that a click on it reaches it */
    const row = element(control instanceof HTMLInputElement || control instanceof HTMLSelectElement ? 'label' : 'div', 'setting');
    const name = element('span', '', label);
    const small = element('small', '', note);
    if (note) name.append(small);
    row.append(name, control);
    if (value) row.append(value);
    if (control instanceof HTMLButtonElement && label) control.setAttribute('aria-label', label);
    this.rows.append(row);
    return small;
  }

  private range(label: string, min: number, max: number, step: number, get: () => number, set: (v: number) => void, show: (v: number) => string): void {
    const input = element('input');
    input.type = 'range';
    Object.assign(input, { min: String(min), max: String(max), step: String(step) });
    const output = element('output');
    input.addEventListener('input', () => set(Number(input.value)));
    this.settings.watch(() => {
      const v = Math.round(get());
      input.value = String(v);
      output.textContent = show(v);
    });
    this.row(label, '', input, output);
  }

  private checkbox(label: string, get: () => boolean, set: (v: boolean) => void, note = ''): void {
    const input = element('input');
    input.type = 'checkbox';
    input.addEventListener('change', () => set(input.checked));
    this.settings.watch(() => (input.checked = get()));
    this.row(label, note, input);
  }

  private select<T extends string>(label: string, note: string, options: [T, string][], get: () => T, set: (v: T) => void): void {
    const input = element('select');
    for (const [value, text] of options) input.add(new Option(text, value));
    input.addEventListener('change', () => set(input.value as T));
    this.settings.watch(() => (input.value = get()));
    this.row(label, note, input);
  }

  /* the menus' music: the page's, or a file of the player's */
  private musicRow(): void {
    const choose = element('button', 'setting-button', 'Choose a file');
    const reset = element('button', 'setting-button', 'None');
    choose.type = reset.type = 'button';
    const file = element('input');
    file.type = 'file';
    file.accept = 'audio/*';
    file.hidden = true;
    file.id = 'own-music';
    const pair = element('div', 'setting-pair');
    pair.append(choose, reset, file);
    const note = this.row('Menu music', ' ', pair);
    this.ownMusic.watch((track) => {
      note.textContent = track ? track.name : 'None. A file of yours plays here, and stays in this browser';
      reset.disabled = !track;
    });
    choose.addEventListener('click', () => file.click());
    reset.addEventListener('click', () => {
      choose.focus();
      void this.ownMusic.clear();
    });
    file.addEventListener('change', () => {
      const chosen = file.files?.[0];
      file.value = '';
      if (!chosen) return;
      note.textContent = 'Reading it';
      this.ownMusic.choose(chosen).then(
        (kept) => this.notice(kept ? `The menus play ${chosen.name}` : 'This browser could not keep the file: it plays until the page closes', !kept),
        (error: Error) => {
          note.textContent = this.ownMusic.track?.name ?? 'None';
          this.notice(error.message, true);
        },
      );
    });
  }

  /* ---- choosing a key or a button ---- */

  private nameButtons(): void {
    const { keys, padButtons } = this.settings.values;
    for (const el of this.rows.querySelectorAll<HTMLButtonElement>('[data-action], [data-pads]')) {
      if (this.waiting?.button === el) continue;
      const key = el.dataset.action as Action | undefined;
      const names: (string | HTMLElement)[] = key ? keys[key].map(keyName) : padButtons[el.dataset.pads as PadAction].map((b) => padKey(b));
      el.replaceChildren(...(names.length ? names.flatMap((n, i) => (i ? [' or ', n] : [n])) : ['None']));
    }
  }

  private ask(waiting: NonNullable<SettingsPanel['waiting']>): void {
    this.stopAsking();
    this.waiting = waiting;
    waiting.button.classList.add('waiting');
    waiting.button.textContent = waiting.key ? 'Press a key (Esc: cancel)' : 'Press a button on the pad (Esc: cancel)';
  }

  private stopAsking(): void {
    const button = this.waiting?.button;
    this.waiting = null;
    button?.classList.remove('waiting');
    this.nameButtons();
  }

  private choose(event: KeyboardEvent): void {
    const { waiting } = this;
    if (!waiting) return;
    event.preventDefault();
    event.stopImmediatePropagation();
    if (event.repeat || (waiting.pad && event.code !== 'Escape')) return;
    if (waiting.key && event.code !== 'Escape' && !this.settings.bind(waiting.key, event.code)) this.notice(`${event.key || 'That key'} can't be used`, true);
    this.stopAsking();
  }

  /** The pad's presses while a button is being chosen; true when they were taken for that. */
  chooseButton(pressed: Set<number>): boolean {
    const { waiting } = this;
    if (!waiting) return false;
    const [button] = pressed;
    if (button === undefined) return true;
    if (waiting.pad && !this.settings.bindButton(waiting.pad, button) && button !== 9) this.notice("That button can't be used: it pauses, opens the maps or steers", true);
    this.stopAsking();
    return true;
  }

  /* ---- records ---- */

  private countRecords(): void {
    const n = this.records.size;
    this.recordsNote.textContent = n === 0 ? 'None yet' : n === 1 ? '1 map' : `${n} maps`;
  }

  private exportRecords(): void {
    if (this.records.size === 0) return this.notice('There are no records to export yet');
    const link = element('a');
    link.href = URL.createObjectURL(new Blob([this.records.exported()], { type: 'application/json' }));
    const now = new Date();
    link.download = `wasmtm-records-${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}.json`;
    link.click();
    setTimeout(() => URL.revokeObjectURL(link.href), 10000);
  }

  private async importRecords(file: File): Promise<void> {
    try {
      const { found, better, kept } = await this.records.import(await file.text());
      if (!kept) this.notice('The records could not be saved on this device: they last until the page closes', true);
      else this.notice(better ? `Imported ${better} of ${found} records` : `None of the ${found} records beat yours`);
      this.countRecords();
      if (better) this.onImport();
    } catch (error) {
      this.notice((error as Error).message, true);
    }
  }
}
