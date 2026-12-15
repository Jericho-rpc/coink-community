import { el } from './dom.ts';
import { setTip } from './tip.ts';
import { clock, price as fmtPrice } from './format.ts';
import type { AppState } from './store.ts';
import type { SavingState, VenueEntry } from './source.ts';
import { language, t } from './i18n.ts';
import { exchangeGroups } from './chips.ts';
import { marketTitle } from './venues.ts';
import { selectedVenue } from './browser/venue-health.ts';

/** A price older than this is called stale. */
export const STALE_PRICE_MS = 30_000;

/** How many of the chosen venues are live: `total` counts the selected ones, `live` those that are drawing. */
export function venueSummary(entries: readonly VenueEntry[]): { live: number; total: number; trouble: string[] } {
  const chosen = entries.filter(e => e.selected);
  return { live: chosen.filter(e => e.state === 'live').length, total: chosen.length, trouble: chosen.filter(e => e.state === 'error' || e.state === 'blocked').map(e => e.name) };
}

// The map counts spot and perpetual books separately. An exchange is live if at least one selected book is live.
function marketStatus(live: number, total: number, exchangesLive: number, exchanges: number): string {
  return `${language()==='zh'?'在线市场':'Markets online'} ${live}/${total} · ${t('Exchanges')} ${exchangesLive}/${exchanges}`;
}

/** "3 s", "5 min", "2 h": how long ago, for a status line. */
export function age(ms: number): string {
  const s = Math.max(0, Math.round(ms / 1000));
  return s < 90 ? t('{n} s', { n: s }) : s < 5400 ? t('{n} min', { n: Math.round(s / 60) }) : t('{n} h', { n: Math.round(s / 3600) });
}

/** What becomes of the recordings, in words: `ok` is kept, `other` is kept by another tab of this page, `off` and `failed` are not kept. */
export interface SavingInfo { text: string; tip: string; state: 'ok' | 'other' | 'off' | 'failed' }

/** The words for what becomes of the recordings (nothing to say while it is not known yet). */
export function savingInfo(saving: SavingState): SavingInfo | null {
  switch (saving) {
    case 'server': return { text: t('Recorded by the server'), tip: t('The server records the heatmap, flow and footprint while it runs, whether or not this page is open.'), state: 'ok' };
    case 'here': return { text: t('Saving in this tab'), tip: t('Flow, footprint and large trades are saved in this browser, so they are still here after a reload or a restart.'), state: 'ok' };
    case 'other': return { text: t('Saved by another tab'), tip: t('Another tab of this page is saving the recordings; this tab reads what it saves.'), state: 'other' };
    case 'memory': return { text: t('Not saved'), tip: t('This session keeps its recordings in memory only (saving is off, or this browser does not allow it): they are gone when the page closes.'), state: 'off' };
    case 'failed': return { text: t('Saving stopped'), tip: t('The browser stopped storing the recordings (its storage may be full or refused): until the page is reloaded they are kept in memory only.'), state: 'failed' };
    case 'starting': return null;
  }
}

/** The bar's words, by the class after `status-`, in the order the bar shows them: the bar is laid out from this list and measured from it. */
export const STATUS_SLOTS = ['conn', 'venues', 'mark', 'rec', 'save', 'src'] as const;
export type StatusSlot = typeof STATUS_SLOTS[number];
/** One form a word of the bar can take, with the state it is drawn in (a state can make it bold). */
export interface StatusForm { text: string; state: string }

/** A moment to write dates with: the 28th, at 23:58, of each month of a year (their short names differ in length). */
const sampleAt = (month: number): number => Date.UTC(2026, month, 28, 23, 58);
/** The longest age a price shows while its feed runs: a quiet market goes a minute and more without a trade ("123,456.7 · 88 s"). */
const QUIET_MS = 88_000;

/**
 * Every form each of the bar's words takes while the page runs, in the page's language, filled with the longest real values: a recording that
 * has run past a day (its date said), a quiet price (its age said), the longest saving and source words. Not the words of a fault (a feed's
 * host that does not answer, a price minutes old): those hold for as long as the fault does, and the bar's words give way to them then.
 */
export function statusForms(): Record<StatusSlot, StatusForm[]> {
  const savings: Exclude<SavingState, 'starting'>[] = ['server', 'here', 'other', 'memory', 'failed'];
  return {
    conn: [t('live'), t('connecting'), t('reconnecting'), t('unavailable')].map(text => ({ text, state: 'live' })),
    venues: [{ text: marketStatus(88, 88, 88, 88), state: 'ok' }, { text: marketStatus(0, 88, 0, 88), state: 'none' }],
    mark: [123_456.7, 0.000_012_34].map(p => ({ text: `${fmtPrice(p)} · ${age(QUIET_MS)}`, state: 'stale' })),
    rec: Array.from({ length: 12 }, (_, month) => ({ text: t('Recording since {time}', { time: clock(sampleAt(month), true) }), state: '' })),
    save: savings.map(saving => { const info = savingInfo(saving)!; return { text: info.text, state: info.state }; }),
    src: [t('Server'), t('This browser')].map(source => ({ text: t('Data: {source}', { source }), state: '' })),
  };
}

/** The least room left between the bar's words and its buttons, beyond the bar's own gaps, for a button's word to show. */
export const SPACER_MIN = 16;
/** Whether a bar `have` px wide holds what needs `need` px (both measured; half a pixel for rounding). */
export const fitsIn = (need: number, have: number): boolean => need > 0 && have > 0 && need <= have + 0.5;

export interface StatusInfo {
  connection: { text: string; state: 'live' | 'down' };
  venues: { text: string; tip: string; state: 'ok' | 'some' | 'none' } | null;
  mark: { text: string; stale: boolean; tip: string } | null;
  recording: string | null;
  saving: SavingInfo | null;
  source: string;
}

/** Everything the status bar says, from what the page knows: pure, so the words are tested. */
export function statusInfo(state: Pick<AppState, 'status' | 'connected' | 'mark' | 'marketId'>, entries: readonly VenueEntry[], recordedSince: number, kind: 'server' | 'browser', now: number, saving: SavingState = 'starting'): StatusInfo {
  const v = venueSummary(entries);
  const chosen = entries.filter(e => e.selected);
  const exchanges = exchangeGroups(chosen.map(e => e.id)).length;
  const exchangesLive = exchangeGroups(chosen.filter(e => e.state === 'live').map(e => e.id)).length;
  const selected = selectedVenue(entries, state.marketId);
  const live = state.connected && (kind !== 'browser' || selected?.state === 'live');
  const elapsed = now - state.mark.asOf;
  const mark = live && state.mark.price > 0 && (kind !== 'browser' || (elapsed >= 0 && elapsed < 12_000)) ? {
    text: `${fmtPrice(state.mark.price)}${elapsed > 5_000 ? ` · ${age(elapsed)}` : ''}`,
    stale: elapsed > STALE_PRICE_MS,
    tip: elapsed > STALE_PRICE_MS ? t('The price has not changed for {age}: the feed behind it may be down.', { age: age(elapsed) }) : t('The latest price of the market on screen.'),
  } : null;
  return {
    connection: kind === 'browser' && !live
      ? {text: selected?.state === 'connecting' || (!entries.length && !state.marketId) ? t('connecting') : t('unavailable'), state:'down'}
      : { text: state.status, state: live ? 'live' : 'down' },
    venues: v.total ? {
      text: marketStatus(v.live, v.total, exchangesLive, exchanges),
      tip: t('Live / selected. Spot and perpetual count as separate markets.') + (v.trouble.length ? ' ' + t('Not drawing: {names}', { names: v.trouble.map(marketTitle).join(', ') }) : ''),
      state: v.live === v.total ? 'ok' : v.live ? 'some' : 'none',
    } : null,
    mark,
    recording: recordedSince > 0 ? t('Recording since {time}', { time: clock(recordedSince, now - recordedSince > 86_400_000) }) : null,
    saving: savingInfo(saving),
    source: kind === 'server' ? t('Server') : t('This browser'),
  };
}

/**
 * The bar along the bottom of the desktop page: whether the data is flowing, how many venues are live, the price and how old it is,
 * since when the recordings go, and where the data comes from. On a phone the top bar's status dot says the first of these and the rest
 * live in Settings, so this bar is a desktop thing (the stylesheet hides it elsewhere).
 */
export class StatusBar {
  readonly root = el('footer', { class: 'statusbar' });
  /** Where the language and theme buttons go on a desktop screen. */
  readonly controls = el('span', { class: 'status-controls' });
  /** Where the notice that a newer version of the page is out goes on a desktop screen (update-notice.ts, placed by the toolbar). */
  readonly notices = el('span', { class: 'status-notices' });
  #items = Object.fromEntries(STATUS_SLOTS.map(slot => [slot, el('span', { class: `status-item status-${slot}` })])) as Record<StatusSlot, HTMLSpanElement>;
  #connection = this.#items.conn;
  #venues = this.#items.venues;
  #mark = this.#items.mark;
  #recording = this.#items.rec;
  #saving = this.#items.save;
  #source = this.#items.src;
  #entries: readonly VenueEntry[] = [];
  #written = new Map<Element, string>();

  constructor(private kind: 'server' | 'browser') {
    this.root.append(...STATUS_SLOTS.map(slot => this.#items[slot]), this.notices, el('span', { class: 'spacer' }), this.controls);
  }

  /**
   * How wide the bar must be to show every word at its longest (`statusForms`) beside `controls`, a copy of its buttons as they would be, with
   * `SPACER_MIN` between them. Measured on a hidden copy of the bar beside it, laid out by the same rules (the frame's fields, the theme's
   * font, the meter at its left end), so the answer is in the bar's own pixels: each word is the widest of its forms laid over each other.
   * 0 where the bar is not shown (a phone).
   */
  widest(controls: HTMLElement): number {
    const forms = statusForms();
    const copy = el('div', { class: 'statusbar status-measure' });
    copy.setAttribute('aria-hidden', 'true');
    if (this.root.querySelector(':scope > .fps-meter')) copy.append(el('span', { class: 'fps-meter' }));
    for (const slot of STATUS_SLOTS) copy.append(el('span', { class: 'status-forms' }, ...forms[slot].map(form => {
      const item = el('span', { class: `status-item status-${slot}`, textContent: form.text });
      item.dataset.state = form.state;
      return item;
    })));
    const room = el('span', { class: 'spacer' });
    room.style.flex = 'none'; room.style.width = `${SPACER_MIN}px`;
    copy.append(room, controls);
    this.root.after(copy);
    const width = copy.getBoundingClientRect().width;
    copy.remove();
    return width;
  }

  /**
   * Put the frame-rate meter at the bar's left end (fps/meter.ts): the page's own status first, where the bar's data begins (Karl, 2026-11-14).
   * Its GPU lamp is what the red dot of a browser without WebGL2 was.
   */
  placeMeter(meter: HTMLElement): void { this.root.prepend(meter); }

  setVenues(entries: readonly VenueEntry[]): void { this.#entries = entries; }

  update(state: Pick<AppState, 'status' | 'connected' | 'mark' | 'marketId'>, recordedSince: number, saving: SavingState, now: number = Date.now()): void {
    const info = statusInfo(state, this.#entries, recordedSince, this.kind, now, saving);
    const ageLabel = document.getElementById('coink-tick-age');
    if (ageLabel) {
      const elapsed = now - state.mark.asOf;
      const zh = document.documentElement.lang.startsWith('zh');
      const valid = info.mark && state.mark.asOf > 0 && elapsed >= 0;
      ageLabel.textContent = (zh ? '距上次报价 ' : 'Quote age ') + (valid ? `${Math.round(elapsed)} ms` : '—');
    }
    this.#set(this.#connection, info.connection.text, info.connection.state, t('Connection to the data source: live when frames are arriving.'));
    this.#set(this.#venues, info.venues?.text ?? '', info.venues?.state ?? '', info.venues?.tip ?? '');
    this.#set(this.#mark, info.mark?.text ?? '', info.mark?.stale ? 'stale' : '', info.mark?.tip ?? '');
    this.#set(this.#recording, info.recording ?? '', '', t('The heatmap, flow and footprint are recorded while the page (or the server) is running.'));
    this.#set(this.#saving, info.saving?.text ?? '', info.saving?.state ?? '', info.saving?.tip ?? '');
    this.#set(this.#source, t('Data: {source}', { source: info.source }), '', this.kind === 'server' ? t('The page reads the local server and its recorded history.') : t('The page reads the exchanges itself, in a worker, and records in this browser.'));
  }

  /** Write a node only when what it says changed: this runs every second and on every status change. */
  #set(node: HTMLElement, text: string, state: string, tip: string): void {
    const key = `${text}|${state}|${tip}`;
    if (this.#written.get(node) === key) return;
    this.#written.set(node, key);
    node.textContent = text; node.hidden = text === ''; node.dataset.state = state;
    setTip(node, tip);
  }
}
