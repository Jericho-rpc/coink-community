/**
 * Coink's phone layout for the chart. The chart always fills the screen; the panes that used to be separate tabs rise over it in one sheet
 * with three resting heights, and the order book is what a pull brings up. Taker flow and liquidation levels stay on the chart as two quiet
 * lines of figures. Nothing is computed differently here: every pane is the original element and every figure comes from its own functions.
 *
 * The sheet follows Vaul's snap points and non-modal mode (https://github.com/emilkowalski/vaul, MIT), written again for this page because
 * the panes are canvases that must be resized once at rest, not while they move. It is on only while the host page asks for it
 * (`<html data-coink-shell>`) and the phone is held upright, so the original tab bar is still there without it.
 */
import './coink-phone.css';
import { layoutMode, onLayoutMode } from './device.ts';
import { DOCK_TABS, type Dock, type DockTab } from './dock.ts';
import { el, setHidden } from './dom.ts';
import { TIMEFRAMES, type Hub } from './hub.ts';
import { language, t } from './i18n.ts';
import { dollarPriceOf, standingBelow, standingSaid } from './liq-levels.ts';
import { kindOf } from './scope.ts';
import { closeSheet, openSheet, openedSheet } from './sheet.ts';
import { bookBins } from './sound/alert-rules.ts';
import type { Store } from './store.ts';
import { amount, inCoins, signedAmount } from './units.ts';
import { aggregateFamilies } from './cvd/model.ts';
import { flowIds } from './cvd/ids.ts';
import { spanOnPhone } from './cvd/hero.ts';
import { CVD_SPAN_MS } from './cvd/settings.ts';
import type { LadderPane } from './panes/ladder-pane.ts';

export type Snap = 'peek' | 'half' | 'full';
interface Host { main: HTMLElement; toolbar: HTMLElement; map: HTMLElement; dock: Dock; store: Store; hub: Hub; ladder: LadderPane; settle(): void }

/** The sheet's bar at rest, the row of chart tools standing on it, and how much of the screen half a sheet takes. */
export const PEEK = 46, TOOLS = 46, HALF = 0.5;
const QUICK = ['5m', '15m', '1h', '4h'], MOVE_MS = 320, RANGE_KEY = 'hlm-liq-range';
/** The order of the views in the sheet: the book first, then what traded, then what would be forced to. */
const ORDER: readonly DockTab[] = ['book', 'flow', 'liq', 'candle', 'depth', 'oi', 'delta', 'ls', 'stats', 'script'];
const zh = (): boolean => language() === 'zh';
const say = (cn: string, en: string): string => zh() ? cn : en;
const icon = (body: string): string => `<svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${body}</svg>`;

/** Where a sheet let go at `height`, moving at `speed` px/ms (up is positive), comes to rest. */
export function restAt(height: number, speed: number, heights: Readonly<Record<Snap, number>>): Snap {
  const aim = height + speed * 160;
  return (Object.keys(heights) as Snap[]).reduce((best, s) => Math.abs(heights[s] - aim) < Math.abs(heights[best] - aim) ? s : best, 'peek' as Snap);
}

export class CoinkPhone {
  #on = false; #ready = false; #before: DockTab = 'map';
  #snap: Snap = 'peek'; #h = PEEK; #timer = 0; #tools = '';
  readonly #tf = el('div', { class: 'ckp-tf', role: 'group', ariaLabel: t('Timeframe') });
  readonly #more = el('button', { type: 'button', class: 'ckp-tf-more', ariaHasPopup: 'dialog' });
  readonly #bar = el('div', { class: 'ckp-tools' });
  readonly #sheet = el('section', { class: 'ckp-sheet' });
  readonly #head = el('div', { class: 'ckp-head' });
  readonly #peek = el('button', { type: 'button', class: 'ckp-peek' });
  readonly #tabs = el('div', { class: 'ckp-tabs', role: 'tablist', ariaLabel: t('Panels') });
  readonly #share = el('span', { class: 'ckp-share' });
  readonly #read = el('div', { class: 'ckp-read' });
  readonly #flow = el('button', { type: 'button', hidden: true });
  readonly #liq = el('button', { type: 'button', hidden: true });
  readonly #note = el('small', { hidden: true });

  constructor(private host: Host) {
    const tool = (name: string, body: string, act: () => void, dialog = false): HTMLButtonElement => {
      const b = el('button', { type: 'button', class: 'ckp-tool', ariaLabel: name, onclick: act });
      if (dialog) b.setAttribute('aria-haspopup', 'dialog');
      b.innerHTML = icon(body); return b;
    };
    for (const tf of QUICK) { const b = el('button', { type: 'button', textContent: tf, onclick: () => this.#pick(tf) }); b.dataset.tf = tf; this.#tf.append(b); }
    this.#more.onclick = () => this.#periods();
    this.#tf.append(this.#more);
    const draw = tool(t('Draw'), '<path d="M4 20l4.2-1 10.6-10.6a2 2 0 0 0-2.9-2.9L5.2 16z"/><path d="M14 7.4l2.9 2.9"/>', () => host.map.querySelector<HTMLElement>('.map-draw-phone')?.click());
    draw.classList.add('ckp-draw');
    this.#bar.append(this.#tf, el('div', { class: 'ckp-keys' },
      tool(say('指标与面板', 'Indicators'), '<path d="M4 18V9M10 18V5M16 18v-7"/><path d="M20 15v6M17 18h6" transform="translate(-1 -1)"/>', () => this.#settings(t('Panels')), true),
      draw,
      tool(say('回到最新', 'Back to now'), '<circle cx="12" cy="12" r="6.5"/><path d="M12 2.8v4M12 17.2v4M2.8 12h4M17.2 12h4"/>', () => host.toolbar.querySelector<HTMLElement>('.tb-time > button')?.click()),
      tool(say('图表设置', 'Chart settings'), '<path d="M4 7h9M18 7h2M4 17h2M11 17h9"/><circle cx="15.5" cy="7" r="2.3"/><circle cx="8.5" cy="17" r="2.3"/>', () => this.#settings(t('Chart')), true)));

    this.#peek.append(el('b', { textContent: t('Order Book') }), this.#share);
    this.#peek.insertAdjacentHTML('beforeend', icon('<path d="M6 14.5l6-6 6 6"/>'));
    this.#peek.setAttribute('aria-expanded', 'false');
    for (const id of ORDER) {
      const spec = DOCK_TABS.find(x => x.id === id); if (!spec) continue;
      const b = el('button', { type: 'button', role: 'tab', textContent: id === 'book' ? t('Order Book') : id === 'liq' ? t('Liq levels') : spec.label, onclick: () => this.open(id) });
      b.dataset.tab = id; this.#tabs.append(b);
    }
    this.#tabs.onkeydown = event => {
      if (event.key !== 'ArrowRight' && event.key !== 'ArrowLeft') return;
      const list = [...this.#tabs.querySelectorAll<HTMLElement>('button:not([hidden])')], at = list.indexOf(document.activeElement as HTMLElement);
      const next = list[(at + (event.key === 'ArrowRight' ? 1 : list.length - 1)) % list.length]; next?.focus(); next?.click(); event.preventDefault();
    };
    const grab = el('button', { type: 'button', class: 'ckp-grab', ariaLabel: say('调整高度', 'Resize'), onclick: event => { if (!event.detail) this.#to(this.#snap === 'full' ? 'half' : 'full'); } }, el('i'));
    grab.onkeydown = event => { if (event.key === 'ArrowUp') this.#to(this.#snap === 'half' ? 'full' : 'half'); else if (event.key === 'ArrowDown') this.#to(this.#snap === 'full' ? 'half' : 'peek'); else return; event.preventDefault(); };
    const close = el('button', { type: 'button', class: 'ckp-close', ariaLabel: say('收起', 'Close'), onclick: () => { this.#to('peek'); this.#peek.focus({ preventScroll: true }); } });
    close.innerHTML = icon('<path d="M6 9.5l6 6 6-6"/>');
    this.#peek.onclick = event => { if (this.#dragged) return; this.open('book'); if (!event.detail) grab.focus({ preventScroll: true }); };
    this.#head.append(grab, this.#peek, this.#tabs, close);
    this.#sheet.append(this.#head);
    this.#flow.onclick = () => this.open('flow'); this.#liq.onclick = () => this.open('liq');
    this.#read.append(this.#flow, this.#liq, this.#note);
    this.#drag();
    document.addEventListener('keydown', event => {
      if (event.key !== 'Escape' || event.defaultPrevented || !this.#on || this.#snap === 'peek' || openedSheet() || document.querySelector('.panel, .menu, dialog[open], .lv-sheet-layer')) return;
      event.preventDefault(); this.#to('peek'); this.#peek.focus({ preventScroll: true });
    });
  }

  /** The chart under the sheet is still in view: it keeps drawing whichever pane is open. */
  get split(): boolean { return this.#on && this.#snap !== 'full'; }

  /** Begin once the page has laid its panes out. */
  start(): void {
    this.#ready = true;
    const { main, map, store } = this.host;
    map.append(this.#read); main.append(this.#bar, this.#sheet);
    const root = document.documentElement;
    new MutationObserver(() => this.#toggle()).observe(root, { attributes: true, attributeFilter: ['data-coink-shell'] });
    onLayoutMode(() => this.#toggle());
    new ResizeObserver(() => { if (this.#on && !this.#dragging) this.#place(this.#heights()[this.#snap], true); }).observe(main);
    store.subscribe((_s, changed) => { if (this.#on && (changed.has('timeframe') || changed.has('show') || changed.has('liqLevels') || changed.has('units'))) this.#sync(); });
    // The host page dims its own bars while something here covers the chart.
    new MutationObserver(() => {
      const over = !!document.querySelector('.sheet-scrim, .lv-sheet-layer, dialog[open]');
      if (root.hasAttribute('data-coink-modal') !== over) root.toggleAttribute('data-coink-modal', over);
    }).observe(document.body, { childList: true });
    window.setInterval(() => { if (this.#on && !document.hidden) this.#sync(); }, 1000);
    this.#toggle();
  }

  /** The page itself opened a pane (a member's door, a study): the sheet shows it. */
  follow(tab: DockTab): void {
    if (!this.#on || this.#dragging) return;
    if (tab === 'map') { if (this.#snap !== 'peek') this.#to('peek'); } else if (this.#snap === 'peek') this.#to('half');
    this.#sync();
  }

  /** Where the chart's own figures end: ours stand under them. */
  place(bottom: number): void { const top = `${Math.round(bottom)}px`; if (this.#on && this.#read.style.top !== top) this.#read.style.top = top; }

  /** The levels' source line, kept in full under their figures. */
  note(text: string): boolean {
    if (!this.#on) return false;
    if (this.#note.textContent !== text) this.#note.textContent = text;
    setHidden(this.#note, !text); return true;
  }

  open(tab: DockTab): void {
    this.host.dock.show(tab);
    if (this.#snap === 'peek') this.#to('half');
    this.#sync();
  }

  #toggle(): void {
    if (!this.#ready) return;
    const on = document.documentElement.hasAttribute('data-coink-shell') && layoutMode() === 'phone';
    if (on === this.#on) return;
    const { dock, main } = this.host;
    if (on) {
      this.#before = dock.tab; this.#on = true; this.#snap = 'peek';
      document.documentElement.setAttribute('data-ckp', '');
      dock.show('map'); this.#place(PEEK, true); this.#sync();
    } else {
      clearTimeout(this.#timer);
      this.#on = false; document.documentElement.removeAttribute('data-ckp');
      for (const name of ['--ckp-h', '--ckp-ph', '--ckp-pad']) main.style.removeProperty(name);
      dock.show(this.#before);
    }
    this.host.settle();
  }

  #heights(): Record<Snap, number> { const all = this.host.main.clientHeight; return { peek: PEEK, half: Math.round(all * HALF), full: all }; }

  /** Put the sheet at `height`; `rest` also gives the pane and the chart their sizes for it. */
  #place(height: number, rest = false): void {
    const { style } = this.host.main, pane = Math.max(0, height - PEEK);
    this.#h = height; style.setProperty('--ckp-h', `${height}px`);
    if (rest || pane > (parseFloat(style.getPropertyValue('--ckp-ph')) || 0)) style.setProperty('--ckp-ph', `${pane}px`);
    if (rest) style.setProperty('--ckp-pad', `${(this.#snap === 'full' ? this.#heights().half : height) + TOOLS}px`);
  }

  #to(snap: Snap): void {
    const { main, dock } = this.host, heights = this.#heights(), target = heights[snap], growing = target > this.#h;
    clearTimeout(this.#timer);
    if (snap !== 'peek' && dock.tab === 'map') dock.show('book');
    this.#snap = snap; main.dataset.ckp = snap;
    this.#peek.setAttribute('aria-expanded', String(snap !== 'peek'));
    // The chart comes back at once behind a sheet going down; under one coming up it gives its room only when the sheet has arrived.
    if (!growing) main.style.setProperty('--ckp-pad', `${target + TOOLS}px`);
    main.classList.add('ckp-move');
    this.#place(target);
    this.host.settle();
    this.#timer = window.setTimeout(() => {
      main.classList.remove('ckp-move');
      if (this.#snap === 'peek' && dock.tab !== 'map') dock.show('map');
      this.#place(this.#heights()[this.#snap], true);
      this.host.settle(); this.#sync();
    }, matchMedia('(prefers-reduced-motion: reduce)').matches ? 0 : MOVE_MS);
    this.#sync();
  }

  #dragging = false; #dragged = false;
  #drag(): void {
    let y = 0, x = 0, from = 0, held = -1, frame = 0, trail: { at: number; h: number }[] = [];
    const { main } = this.host;
    this.#head.addEventListener('pointerdown', event => {
      this.#dragged = false;
      if (event.button !== 0 || (event.target as Element).closest('.ckp-close')) return;
      held = event.pointerId; y = event.clientY; x = event.clientX; from = this.#h; trail = [];
    });
    // Followed on the whole page: a quick mouse leaves the handle before the drag has begun and taken the pointer.
    document.addEventListener('pointermove', event => {
      if (event.pointerId !== held) return;
      const moved = y - event.clientY;
      if (!this.#dragging) {
        if (Math.abs(moved) < 6 || Math.abs(moved) < Math.abs(event.clientX - x)) return;
        this.#dragging = this.#dragged = true; clearTimeout(this.#timer);
        main.classList.remove('ckp-move'); this.#head.setPointerCapture(held);
        if (this.host.dock.tab === 'map') this.host.dock.show('book');
        // The chart must be drawn again before the sheet uncovers it.
        if (this.#snap === 'full') { this.#snap = 'half'; this.host.settle(); }
        main.dataset.ckp = 'half'; this.#sync();
      }
      const { peek, full } = this.#heights(), h = Math.max(peek, Math.min(full, from + moved));
      trail.push({ at: event.timeStamp, h }); if (trail.length > 6) trail.shift();
      cancelAnimationFrame(frame); frame = requestAnimationFrame(() => { if (this.#dragging) this.#place(h); });
    });
    const release = (event: PointerEvent): void => {
      if (event.pointerId !== held) return;
      held = -1; if (!this.#dragging) return;
      cancelAnimationFrame(frame); this.#dragging = false;
      const a = trail[0], b = trail.at(-1), idle = b ? event.timeStamp - b.at > 90 : true;
      if (b) this.#h = b.h;
      this.#to(restAt(this.#h, a && b && !idle && b.at > a.at ? (b.h - a.h) / (b.at - a.at) : 0, this.#heights()));
    };
    document.addEventListener('pointerup', release); document.addEventListener('pointercancel', release);
    // The press that began a drag must not also choose what it began on.
    this.#head.addEventListener('click', event => { if (this.#dragged && event.detail) { event.stopPropagation(); event.preventDefault(); this.#dragged = false; } }, true);
  }

  #sync(): void {
    if (!this.#on) return;
    const { dock, store } = this.host, state = store.state, key = `${state.timeframe}|${zh()}`;
    if (this.#tools !== key) {
      this.#tools = key;
      const quick = QUICK.includes(state.timeframe);
      for (const b of this.#tf.querySelectorAll<HTMLButtonElement>('[data-tf]')) b.setAttribute('aria-pressed', String(b.dataset.tf === state.timeframe));
      this.#more.textContent = quick ? '' : state.timeframe; this.#more.dataset.on = String(!quick);
      this.#more.ariaLabel = say('更多周期', 'More timeframes') + (quick ? '' : ` · ${state.timeframe}`);
    }
    for (const b of this.#tabs.querySelectorAll<HTMLButtonElement>('button')) {
      const id = b.dataset.tab as DockTab, on = id === dock.tab;
      setHidden(b, dock.root.querySelector<HTMLElement>(`[data-tab="${id}"]`)?.hidden !== false);
      if ((b.getAttribute('aria-selected') === 'true') !== on) { b.setAttribute('aria-selected', String(on)); if (on) b.scrollIntoView({ block: 'nearest', inline: 'center' }); }
      b.tabIndex = on ? 0 : -1;
    }
    this.#figures();
  }

  /** The figures on the chart and on the closed sheet, each worked out by the pane it stands for. */
  #figures(): void {
    const { store, hub, ladder, dock } = this.host, s = store.state, write = (node: HTMLElement, html: string): void => { if (node.dataset.said !== html) { node.dataset.said = html; node.innerHTML = html; } };
    const has = (id: DockTab): boolean => dock.root.querySelector<HTMLElement>(`[data-tab="${id}"]`)?.hidden === false;
    if (this.#snap === 'peek') {
      const bins = s.connected && !s.replay ? bookBins(s.levels, new Set(ladder.visibleIds()), s.mark.price, 0.01) : null, all = bins ? bins.bidTotal + bins.askTotal : 0;
      if (bins && all > 0) {
        const bid = Math.round(bins.bidTotal / all * 100);
        write(this.#share, `<small>±1%</small><em class="bid">${bid}%</em><i style="--bid-share:${bid}%"></i><em class="ask">${100 - bid}%</em>`);
      } else write(this.#share, `<small>${say('上拉查看', 'Pull up')}</small>`);
      this.#peek.ariaLabel = t('Order Book') + (all > 0 && bins ? ` · ${say('买盘', 'Bids')} ${Math.round(bins.bidTotal / all * 100)}%` : '');
    }
    const span = spanOnPhone(s.cvd.span), to = Math.floor(Date.now() / 1000), from = to - CVD_SPAN_MS[span] / 1000;
    let net = 0, found = false;
    if (has('flow') && !s.replay) {
      const ids = flowIds(s, hub.flow.ids);
      void hub.ensureFlow(ids, from * 1000);
      for (const lane of aggregateFamilies(hub.flow, ids, id => kindOf(s.markets, id)).aggregate.flatMap(f => f.lanes)) {
        const track = hub.flow.track(lane.id, inCoins()); if (!track) continue;
        found = true; net += track.cumDelta(to) - track.cumDelta(from - 1);
      }
    }
    setHidden(this.#flow, !found);
    if (found) write(this.#flow, `<span>${t('Flow')} ${span}</span><b class="${net < 0 ? 'ask' : 'bid'}">${signedAmount(net)}</b>`);
    const standing = has('liq') && !s.replay && hub.liqLevels.state === 'ready' ? hub.liqLevels.standing() : null, price = dollarPriceOf(s);
    setHidden(this.#liq, !standing || !(price > 0));
    if (standing && price > 0) {
      let range = 0.025;
      try { const saved = Number(localStorage.getItem(RANGE_KEY)); if (saved > 0 && saved <= 1) range = saved; } catch { /* the pane's own default */ }
      const said = standingSaid(standing, inCoins());
      const longs = Math.max(0, standingBelow(said, 'long', price) - standingBelow(said, 'long', price * (1 - range)));
      const shorts = Math.max(0, standingBelow(said, 'short', price * (1 + range)) - standingBelow(said, 'short', price));
      write(this.#liq, `<span>${t('Liq')} ±${Number((range * 100).toFixed(1))}%</span><i>${say('多', 'L')}</i><b class="ask">${amount(longs)}</b><i>${say('空', 'S')}</i><b class="bid">${amount(shorts)}</b>`);
    }
  }

  #pick(tf: string): void { if (Object.hasOwn(TIMEFRAMES, tf)) this.host.store.set({ timeframe: tf }); }

  #periods(): void {
    openSheet(say('K 线周期', 'Timeframe'), body => {
      const grid = el('div', { class: 'ckp-periods' });
      for (const tf of Object.keys(TIMEFRAMES)) {
        const b = el('button', { type: 'button', textContent: tf, onclick: () => { this.#pick(tf); closeSheet(); this.#more.focus({ preventScroll: true }); } });
        b.setAttribute('aria-pressed', String(tf === this.host.store.state.timeframe)); grid.append(b);
      }
      body.append(grid);
    }).root.classList.add('ckp-short');
  }

  /** The original settings, one section at a time: the same controls, reached by name instead of by scrolling one long list. */
  #settings(first: string): void {
    this.host.toolbar.querySelector<HTMLElement>('.more-btn')?.click();
    const sheet = openedSheet(); if (!sheet) return;
    const sections = [...sheet.body.querySelectorAll<HTMLElement>(':scope > .sheet-sec')], name = (s: HTMLElement): string => s.querySelector('h4')?.textContent ?? '';
    const nav = el('div', { class: 'ckp-sections', role: 'tablist' });
    const show = (at: HTMLElement): void => {
      for (const s of sections) s.hidden = s !== at;
      for (const b of nav.children) b.setAttribute('aria-selected', String(b.textContent === name(at)));
      sheet.body.scrollTop = 0;
    };
    const rank = [t('Panels'), t('Chart'), t('Heatmap'), t('Venues'), t('Tape'), t('Alerts'), t('Appearance'), t('Tools')];
    for (const s of [...sections].sort((a, b) => rank.indexOf(name(a)) - rank.indexOf(name(b)))) nav.append(el('button', { type: 'button', role: 'tab', textContent: name(s), onclick: event => { show(s); (event.currentTarget as HTMLElement).scrollIntoView({ block: 'nearest', inline: 'center' }); } }));
    // Folding the old top bar and the note about its tabs mean nothing here.
    for (const b of sheet.body.querySelectorAll<HTMLElement>('.sheet-tiles > button')) if (b.textContent === t('Hide the controls')) b.hidden = true;
    for (const p of sheet.body.querySelectorAll<HTMLElement>('.sheet-note')) p.hidden = true;
    sheet.root.classList.add('ckp-set'); sheet.body.before(nav);
    const title = sheet.root.querySelector('h3'); if (title) title.textContent = say('图表设置', 'Chart settings');
    show(sections.find(s => name(s) === first) ?? sections[0]!);
  }
}
