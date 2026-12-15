import type { Store } from '../store.ts';
import type { View } from '../view.ts';
import { BAR_CUT_H, BAR_CUT_PX, barScale, cutGap } from '../bar-scale.ts';
import { isPhone } from '../device.ts';
import { el } from '../dom.ts';
import { clock } from '../format.ts';
import { HoverCard } from '../hovercard.ts';
import { addTune } from '../pane-tune.ts';
import { helpButton } from '../help.ts';
import { t } from '../i18n.ts';
import { setTip } from '../tip.ts';
import { segmented, sizeControl } from '../ui.ts';
import { SIZE_MAX_USD } from '../sizes.ts';
import { togglePlus } from '../plus/panel.ts';
import { pageNow, replaying } from '../replay/clock.ts';
import { amount, inCoins, signedAmount, unitFloor } from '../units.ts';
import { nicknamesOn } from '../trader-names.ts';
import { wrapText } from '../text-fit.ts';
import { DAY_MS, dayText } from '../positions/format.ts';
import { MIN_SIZES, STRENGTH_EVEN, UNLABELLED_SAID, blockAt, countScale, dominance, entryHistogram, leadOf, shownEnd, type BlockBar, type PositionsGroup } from '../positions/model.ts';
import { PositionsInspector, blockCard, blockLines, blockTable, blockTime, countText } from '../positions/inspector.ts';
import { GroupsPanel, groupsButtonText } from '../positions/groups-panel.ts';
import { groupChoices, minSizeTip } from '../positions/toggle.ts';
import type { Positions } from '../positions/positions.ts';
import { LIVE_WINDOWS, type LiveWindow, type PositionsView } from '../positions/settings.ts';
import type { GroupFlows } from '../group-flows.ts';
import { LIVE_FLOW_DAYS_KEPT, LIVE_FLOW_PHONE_DAYS, LIVE_FLOW_TAIL_MS, mergeLiveMinutes, type LiveFlows, type LiveFlowTableRow } from '../live-flows.ts';
import type { FlowSplit, UnusualBand, UnusualResult } from '../group-flows.ts';
import { traderName } from '../hl-sides.ts';
import { FlowSlotCache, bandIndex, flowAccentFrom, flowEdge, flowLanes, flowStep, flowTableSplit, laneBoxes, laneFigures, liveFigures, makersSeen, otherName, slotCover, unusualLaneBands, unusualSlots, type FlowLane, type FlowSlot, type LaneBox, type LiveFigure } from '../live-lanes.ts';
import { FlowRangeCard } from '../positions/flow-range-card.ts';
import { laneCardLines, laneRangeLines, laneTableCells, laneTableFoot, laneTableRows, liveCaption, liveText, type LaneRangeHeld } from '../live-lanes-words.ts';
import type { RangeSelection } from '../range/selection.ts';
import type { RangeLine } from '../range/stats.ts';
import { durationText } from '../range/oi-lines.ts';
import { TimePane, setText } from './lower-panes.ts';
import { PaneTable, tableInk, tableLines, tableRowCap, type TablePlace } from './pane-table.ts';
import { AXIS_W, leftGutter, type HeatPane } from './heat-pane.ts';

/** The pane's title for each group: whose new positions it counts. */
function titleOf(group: PositionsGroup): string {
  return group === 'profitable' ? t('+PnL traders\' new positions, per 6 hours') : group === 'losing' ? t('−PnL traders\' new positions, per 6 hours') : t('Everyone\'s new positions, per 6 hours');
}
const two = (n: number): string => String(n).padStart(2, '0');
const utcClock = (t: number): string => { const d = new Date(t); return `${two(d.getUTCHours())}:${two(d.getUTCMinutes())}`; };
/** Market orders' lanes shorter than this (four in the pane's first 90 px are 15 px) leave no room on the axis for the scale's two words beside the
 * first lane's live figure: the scale is then said in the header, and every lane keeps its live figure on the axis. */
const SHORT_LANE_PX = 44;
/** The least height of a lane All 8 draws: where its nine lanes would be shorter (the pane's first 90 px gives each about 6 px), the four lanes stay
 * and the header says how to make room. */
const ALL8_MIN_LANE_PX = 11;
/** The live figures' face, and their gap from the now line. */
const MONO = 'ui-monospace, SFMono-Regular, Menlo, Consolas, monospace', LIVE_GAP = 6;
/** The tail, read again, still saying nothing newer after this long is Delayed (it is written every few seconds and cached for 10). */
const LIVE_DELAYED_MS = 60_000, MIN = 60_000;

/**
 * The +PnL positions' pane (under the tiers; owner's go-ahead, 2026-12-02), under the map on its time axis: for each 6-hour UTC block, a pair
 * of bars from a zero line, the longs' rising in the buy colour and the shorts' falling in the sell colour (new longs buy, new shorts sell).
 * A bar's outline counts the positions first seen open in the block, its fill those still open at the day's end, on one count scale for the
 * view; today's blocks are provisional (still open at the latest snapshot: dashed and lighter, said beside them with the snapshot's time).
 * A day without files is a gap; a day the record saw only in part says so quietly.
 *
 * Hovering a block lights its dots on the map and dims the rest; a click pins it, Esc lets it go, and the arrow keys step through the blocks
 * while one is pinned. With Table on (the default) the pane says a block's figures in a table (pane-table.ts): the pinned block's, else the one
 * under the pointer, here or on the map, else the newest in view. Pointing at its Longs or Shorts lights that side's bars here and its dots
 * on the map (the pinned block's, else every one), as the Depth pane's rows light their band (Karl, 2026-12-07). With Table off, or where no
 * table fits, the hovered block has the pop-up every pane has at the pointer, and a pinned one its inspector (inspector.ts). Shown while the
 * Chart deck's "+PnL positions" is on, on a desktop.
 */
export class PositionsPane extends TimePane {
  protected override crossY = false;
  readonly #inspector = new PositionsInspector();
  readonly #card = new HoverCard();
  readonly #tableBox = el('input', { type: 'checkbox' });
  /** A block's figures on the pane. Its rows are pointed at (lit, with their side on the map) and not pressed. */
  readonly #table = new PaneTable({ canvas: this.canvas, left: () => leftGutter(this.store.state), rangeGesture: () => this.rangeGesture, invalidate: () => this.invalidate(), defer: fn => this.deferOverlay(fn), holdTap: true }, () => {});
  /** Market orders table: the bands of a split at the bar read; a row pointed at frames its group's lane. Its rows are only pointed at. */
  readonly #flowTable = new PaneTable({ canvas: this.canvas, left: () => leftGutter(this.store.state), rangeGesture: () => this.rangeGesture, invalidate: () => this.invalidate(), defer: fn => this.deferOverlay(fn) }, () => {});
  /** Where the table was last drawn (a click on any of it, its lines too, is not one on the blocks under it), and when a finger last tapped a row. */
  #place: TablePlace | null = null;
  #tappedAt = -Infinity;
  /** The page's reading as a finger's tap on a row found it: another (a tap on the map, or on another pane) lets the row go. */
  #tapHover: Store['state']['hover'] | undefined;
  readonly #viewSeg = el('span', { class: 'pos-view', hidden: true });
  readonly #title = el('strong', { class: 'pos-title' });
  readonly #legend = el('span', { class: 'readout pos-legend' });
  readonly #flowNote = el('span', { class: 'readout pos-flow-note', hidden: true });
  /** The live figures' window, before the readout so the two read as one phrase ("Last 5 min · to 18:38:36"); the only place it is named. */
  readonly #liveSel = el('select', { class: 'pos-live', hidden: true, ariaLabel: t('Live'),
    tip: t('The window each lane\'s live figure adds up, at the right of the lanes: the minute under way and the whole minutes before it.') });
  readonly #seg = el('span', { class: 'pos-groups' });
  readonly #sizes: HTMLElement;
  readonly #tableLabel: HTMLElement;
  readonly #plusLink = el('button', { type: 'button', class: 'pos-plus-link', textContent: t('Data permissions'), hidden: true });
  readonly #groupsBtn = el('button', { type: 'button', class: 'pos-groups-btn', textContent: t('Groups'), hidden: true });
  /** Market orders: the eight bands of one split in place of the three lanes, and which split (shown only then). */
  readonly #all8Btn = el('button', { type: 'button', class: 'pos-all8', textContent: t('All 8'), hidden: true, tip: t('Draw the eight trader groups of one split, each in a lane of its own, on the same scale. Press again for +PnL, −PnL and Everyone.') });
  readonly #splitSeg = el('span', { class: 'pos-split', hidden: true });
  /** The lanes' names over the plot: a press on one shows it alone (the others dimmed), its eye switches it off in place. */
  readonly #laneLayer = el('div', { class: 'mo-lanes', hidden: true });
  /** Each view's own "?": the positions' topic, or Market orders' (its picture and the guide's chapter). */
  readonly #posHelp = helpButton('positions');
  readonly #moHelp = helpButton('marketOrders');
  readonly #groupsPanel: GroupsPanel | null;
  #headerKey = '';
  #shownView: PositionsView | null = null;
  /** Whether the last draw rendered the Market orders view. */
  #inFlowView = false;
  /** Market orders: the bar size drawn last (live-lanes.ts `flowStep` keeps it within its slack), the bars, the lane shown alone, and the group a row points at. */
  #moStep: number | null = null;
  readonly #slots = new FlowSlotCache();
  #solo: string | null = null;
  #framedBand: { split: FlowSplit; key: string } | null = null;
  /** The Groups summary of the last 24 hours as the button last read it (null while Groups is not offered): the lanes' tags say it too. */
  #unusualRes: UnusualResult | null = null;
  /** The table's rows as last drawn (for the lane a row points at), what the Range tool reads, and memos of what changes only with the data. */
  #flowRows: LiveFlowTableRow[] = [];
  #flowTableMemo: { key: string; rows: LiveFlowTableRow[] } | null = null;
  #moRange: LaneRangeHeld | null = null;
  #makers = { version: -1, seen: false };
  #loud: { key: string; sets: Map<number, number>[] | null } | null = null;
  #live: { key: string; figs: LiveFigure[] | null } | null = null;
  /** The lanes in the Range panel (positions/flow-range-card.ts); the lane pointed at there is lit over the selection here. */
  readonly #moCard = new FlowRangeCard();
  #laneKey = '';
  /** Where the canvas starts under the header, read when either changes size (never per frame). */
  #canvasTop = 0;
  #hatch: { color: string; pattern: CanvasPattern | null } | null = null;
  /** The blocks of the days last painted: the one list the hover's hit test and the click's both read. */
  #bars: BlockBar[] = [];
  /** The block pinned by a click (its start), or null. */
  #pinned: number | null = null;
  /** The block the pointer rests on from a drag just made: not lit until it leaves it. */
  #quiet: number | null = null;
  /** Market orders' bar a Range drag is on or ended on: no card for it until the pointer moves to another bar, so the card never covers the
   * Range panel the drag opened (as `#quiet` does for New positions). */
  #moQuiet: number | null = null;

  constructor(host: HTMLElement, store: Store, view: View, private readonly heat: HeatPane, private readonly positions: Positions, private readonly groupFlows: GroupFlows | null = null, private readonly liveFlows: LiveFlows | null = null) {
    super(host, store, view, 'positions');
    this.#groupsPanel = groupFlows ? new GroupsPanel(positions, groupFlows) : null;
    this.#moCard.onFocus = () => this.invalidate();
    setTip(this.#title, t('Per 6-hour UTC block: the outline counts the positions first seen open in the block, the fill those still open when the day ended (today: at the latest snapshot), longs up and shorts down. Hover a block to light its positions on the chart.'));
    this.#plusLink.addEventListener('click', () => { togglePlus(this.#plusLink); });
    this.#groupsBtn.addEventListener('click', () => { this.#groupsPanel?.toggle(this.#groupsBtn); });
    if (this.#groupsPanel) this.#groupsPanel.onHover = band => { this.#framedBand = band; this.invalidate(); };
    for (const n of LIVE_WINDOWS) this.#liveSel.append(el('option', { value: String(n), textContent: t('Last {n} min', { n }) }));
    this.#liveSel.addEventListener('change', () => {
      const n = Number(this.#liveSel.value) as LiveWindow;
      if (LIVE_WINDOWS.includes(n)) positions.prefs.set({ liveMinutes: n });
    });
    this.#all8Btn.addEventListener('click', () => { const all8 = !positions.prefs.value.all8; this.#solo = null; positions.prefs.set({ all8 }); });
    this.root.append(this.#laneLayer);
    new ResizeObserver(() => { this.#canvasTop = this.canvas.offsetTop; this.#laneKey = ''; if (!this.#laneLayer.hidden) this.invalidate(); }).observe(this.head);
    this.#laneLayer.addEventListener('click', e => {
      const tag = e.target instanceof Element ? e.target.closest<HTMLElement>('[data-band]') : null;
      if (tag?.dataset.band) {
        // By the Groups button where it shows, so the panel opens where it lives; by the header where the button is folded behind its key.
        const anchor = this.#groupsBtn.offsetParent !== null ? this.#groupsBtn : this.head;
        this.#groupsPanel?.toggle(anchor, tag.dataset.band);
        return;
      }
      const target = e.target instanceof Element ? e.target.closest<HTMLElement>('[data-lane]') : null, id = target?.dataset.lane;
      if (!target || !id) return;
      if (target.classList.contains('mo-eye')) {
        const hidden = new Set(positions.prefs.value.hiddenLanes);
        if (hidden.has(id)) hidden.delete(id); else { hidden.add(id); if (this.#solo === id) this.#solo = null; }
        positions.prefs.set({ hiddenLanes: [...hidden] });
      } else {
        this.#solo = this.#solo === id ? null : id;
        this.#laneKey = '';
        this.invalidate();
      }
    });
    // The "?" after the title, as every pane has it; the legend gives way first (its own style), the choice and the "?" stay.
    this.#tableLabel = el('label', { class: 'ctl', tip: t('The block\'s figures in a table on the pane: the positions seen open, those still open and the share still open (Held). Point at Longs or Shorts to light that side.') }, this.#tableBox, t('Table'));
    this.#tableBox.checked = positions.prefs.value.table;
    this.#tableBox.onchange = () => { positions.prefs.set({ table: this.#tableBox.checked }); };
    // The smallest position the chart's dots show: the button's panel holds the same.
    const size = sizeControl(t('Smallest position'), { sign: '≥', value: positions.prefs.value.minUsd, presets: MIN_SIZES, min: 1, max: SIZE_MAX_USD, none: t('any') }, minUsd => { positions.prefs.set({ minUsd }); });
    this.#sizes = el('label', { class: 'ctl', tip: minSizeTip() }, t('Size'), size.root);
    positions.prefs.subscribe(() => { size.set(positions.prefs.value.minUsd); });
    this.#moHelp.hidden = true;
    this.head.append(this.#viewSeg, this.#title, this.#posHelp, this.#moHelp, this.#seg, this.#legend, this.#liveSel, this.#flowNote, this.#plusLink, this.#sizes, this.#all8Btn, this.#splitSeg, this.#groupsBtn, this.#tableLabel);
    addTune(this.head, [this.#liveSel, this.#sizes, this.#all8Btn, this.#splitSeg, this.#groupsBtn, this.#tableLabel], t('+PnL positions'), { fold: true });
    this.#inspector.onClose = () => { this.#pin(null); };
    // Other traders, split or view switched: the block pinned goes; a split change clears a band picked from the other split.
    let shown = `${positions.prefs.value.on}|${positions.prefs.value.group}|${positions.prefs.value.view}|${positions.prefs.value.groupsSplit}`;
    positions.prefs.subscribe(() => {
      const v = positions.prefs.value, next = `${v.on}|${v.group}|${v.view}|${v.groupsSplit}`;
      if (next !== shown) {
        shown = next;
        this.#pinned = null;
      }
      this.invalidate();
    });
    // A click on a block pins it (another click, or one beside the blocks, lets it go); not the end of a drag that moved the axis. The same
    // hit test as the hover's (`blockAt`: half-open at the 6-hour boundaries, today's clipped to its shown part), so both pick one block.
    this.canvas.addEventListener('click', e => {
      if (this.rangeGesture || this.#inFlowView) return;
      const x = e.clientX - this.canvas.getBoundingClientRect().left - leftGutter(this.store.state);
      const tapped = performance.now() - this.#tappedAt < 800; // the click a tap on a row ends in
      this.#tappedAt = -Infinity;
      if (tapped || this.#onTable(x, e.clientY - this.canvas.getBoundingClientRect().top)) return;
      // The pointer read as the hover reads it (TimePane): nothing left of the plot, the plot's right edge over the count axis.
      const hit = x < 0 ? null : blockAt(this.#bars, this.view.tOf(Math.min(x, this.plotW), this.plotW), pageNow());
      this.#pin(hit && hit.start !== this.#pinned ? hit.start : null);
    });
    // Left of the plot the panes read nothing and ask no pane (TimePane): a row lit a moment before goes dark there too.
    this.canvas.addEventListener('pointermove', e => {
      if (e.pointerType !== 'touch' && e.clientX - this.canvas.getBoundingClientRect().left < leftGutter(this.store.state)) {
        this.#table.release();
        this.#flowTable.release();
      }
    });
    // Esc shows every lane again after one was shown alone.
    document.addEventListener('keydown', e => {
      if (!this.#inFlowView || this.#solo === null || e.key !== 'Escape' || e.defaultPrevented || document.querySelector('dialog[open]')) return;
      this.#solo = null; this.#laneKey = ''; this.invalidate(); e.preventDefault();
    });
    document.addEventListener('keydown', e => {
      const at = document.activeElement; // a checkbox just ticked keeps the focus and has no use for these keys
      const field = (at instanceof HTMLInputElement && at.type !== 'checkbox') || at instanceof HTMLSelectElement || at instanceof HTMLTextAreaElement;
      if (this.#inFlowView || this.#pinned === null || e.defaultPrevented || e.altKey || e.ctrlKey || e.metaKey || field || document.querySelector('dialog[open]')) return;
      if (e.key === 'Escape') { this.#pin(null); e.preventDefault(); return; }
      if (e.key !== 'ArrowLeft' && e.key !== 'ArrowRight') return;
      const bars = this.positions.days().flatMap(d => d.bars), i = bars.findIndex(b => b.start === this.#pinned), next = bars[i + (e.key === 'ArrowLeft' ? -1 : 1)];
      if (i >= 0 && next) { this.#pin(next.start); e.preventDefault(); }
    });
    // Today's files are read again every five minutes while the pane is drawn: drawn again each minute while shown, so a quiet page asks too.
    window.setInterval(() => { if (this.positions.shown && document.visibilityState === 'visible') this.invalidate(); }, 60_000);
    // Live flows tail: every 10 s while Market orders view is shown, visible, live and reaching the present; never while hidden or in another view.
    window.setInterval(() => {
      if (!this.positions.shown || !this.#inFlowView || document.visibilityState !== 'visible' || replaying()) return;
      const v = this.view, now = Date.now();
      if (v.t0 <= now && v.t1 >= Math.floor(now / 60_000) * 60_000) this.invalidate();
    }, LIVE_FLOW_TAIL_MS);
    document.addEventListener('visibilitychange', () => {
      if (document.visibilityState === 'visible' && this.positions.shown && this.#inFlowView) this.invalidate();
      else if (document.visibilityState !== 'visible') this.#pauseLiveFlows();
    });
  }

  /** The bar size drawn in Market orders view, for the Range tool: a selection takes whole bars. */
  flowBarMs(): number {
    return this.#moStep ?? 3_600_000;
  }

  /** Market orders Range summary for `sel` from the bars the pane last drew. */
  flowRangeLines(sel: RangeSelection, shown: boolean): RangeLine[] {
    return laneRangeLines(sel, this.#moRange, shown, inCoins(), { card: this.#moCard, solo: this.#solo });
  }

  #pauseLiveFlows(): void {
    const lf = this.liveFlows;
    if (!lf) return;
    lf.ensure({ t0: 0, t1: 0, tfMs: 60_000, now: Date.now(), visible: false, replayAt: null, active: false, coin: this.positions.env.coin() });
  }

  /** Whether a point (plot coordinates) is on the table as drawn: its rows, its foot and the lines under them. */
  #onTable(x: number, y: number): boolean {
    const at = this.#place;
    return at !== null && x >= at.left && x <= at.left + Math.max(at.width, at.summaryW) && y >= at.y0 && y <= at.y0 + at.height + at.summaryH;
  }
  #pin(start: number | null): void { this.#pinned = start; this.invalidate(); }

  /** Let go of the inspector and the lit block (the pane is hidden, or covered by a maximized one). */
  protected override undrawn(): void {
    this.#pauseLiveFlows();
    this.#table.clear(); this.#table.release();
    this.#flowTable.clear(); this.#flowTable.release();
    this.#lanesShown(false);
    this.#card.hide(); this.#inspector.hide(); this.#groupsPanel?.close(); this.positions.setActive(null);
  }
  protected override pinChanged(): void { this.#table.release(); this.#flowTable.release(); }
  /** A finger on Longs or Shorts lights that side until a tap elsewhere; in Market orders a tap picks that group. */
  protected override claimTap(p: { x: number; y: number }): boolean {
    if (this.#inFlowView) return this.#flowTable.tap(p);
    const on = this.#table.tap(p) || this.#onTable(p.x, p.y); // its titles, foot and lines too: not the block under them
    if (on) { this.#tappedAt = performance.now(); this.#tapHover = this.store.state.hover; this.invalidate(); }
    return on;
  }
  protected override ownsPoint(x: number): boolean {
    if (this.#inFlowView) {
      const owns = this.#flowTable.owns(x, this.pointer);
      if (owns) this.canvas.style.cursor = ''; // its rows are only pointed at
      return owns;
    }
    const owns = this.#table.owns(x, this.pointer);
    if (owns) this.canvas.style.cursor = ''; // its rows are only pointed at
    return owns;
  }
  protected override ownsPress(): boolean { return false; }

  /** The header for the chosen view and group: view segment, title, choice of traders, visibility of view-specific controls. */
  #header(view: PositionsView, group: PositionsGroup, flowOffered: boolean): void {
    const isFlow = view === 'flow', prefs = this.positions.prefs.value;
    if (this.#viewSeg.hidden === flowOffered) this.#viewSeg.hidden = !flowOffered;
    if (this.#shownView !== view) {
      this.#shownView = view;
      this.#viewSeg.replaceChildren(segmented([['positions', t('New positions')], ['flow', t('Market orders')]], view, next => {
        this.positions.prefs.set({ view: next as PositionsView, viewPicked: true }); // a press, the active button's too, is a choice
      }));
      setTip(this.#tableLabel, isFlow
        ? t('Each trader group\'s market buys, sells and net in a table on the pane, for the bar under the pointer or the newest. Point at a row to frame that group\'s lane.')
        : t('The block\'s figures in a table on the pane: the positions seen open, those still open and the share still open (Held). Point at Longs or Shorts to light that side.'));
    }
    if (this.#sizes.hidden !== isFlow) this.#sizes.hidden = isFlow;
    if (this.#legend.hidden !== isFlow) this.#legend.hidden = isFlow;
    if (this.#flowNote.hidden === isFlow) this.#flowNote.hidden = !isFlow;
    if (this.#liveSel.hidden === isFlow) this.#liveSel.hidden = !isFlow;
    if (this.#liveSel.value !== String(prefs.liveMinutes)) this.#liveSel.value = String(prefs.liveMinutes);
    if (this.#seg.hidden !== isFlow) this.#seg.hidden = isFlow;
    if (this.#all8Btn.hidden === isFlow) this.#all8Btn.hidden = !isFlow;
    if (this.#moHelp.hidden === isFlow) this.#moHelp.hidden = !isFlow;
    if (this.#posHelp.hidden !== isFlow) this.#posHelp.hidden = isFlow;
    const split = isFlow && prefs.all8;
    if (this.#splitSeg.hidden === split) this.#splitSeg.hidden = !split;
    const key = `${view}|${group}|${isFlow ? `${prefs.all8}|${prefs.groupsSplit}` : ''}`;
    if (this.#headerKey === key) return;
    this.#headerKey = key;
    this.#all8Btn.classList.toggle('on', prefs.all8);
    this.#all8Btn.setAttribute('aria-pressed', String(prefs.all8));
    if (isFlow) {
      setText(this.#title, t('Hyperliquid BTC market orders'));
      setTip(this.#title, t('Hyperliquid BTC market orders by trader group: each bar is what the group bought less what it sold at market, the buy colour up for buying and the sell colour down for selling, all lanes on one scale. The bars are as fine as the zoom allows. Point at a bar for the figures.'));
      this.#seg.replaceChildren();
      this.#splitSeg.replaceChildren(segmented([['pnl', t('All-time profit')], ['size', t('Account size')]], prefs.groupsSplit, next => {
        this.positions.prefs.set({ groupsSplit: next as FlowSplit });
      }));
    } else {
      setText(this.#title, titleOf(group));
      setTip(this.#title, t('Per 6-hour UTC block: the outline counts the positions first seen open in the block, the fill those still open when the day ended (today: at the latest snapshot), longs up and shorts down. Hover a block to light its positions on the chart.'));
      this.#seg.replaceChildren(segmented(groupChoices(), group, g => { this.positions.prefs.set({ group: g as PositionsGroup }); }));
    }
  }
  /**
   * The header's line: the legend (`trouble` null; with a smallest size set, that the bars count every one), a reading's trouble in its place, or nothing (false: the pane says why it draws nothing);
   * then today's note where the plot had no room for it. Written only when it changes.
   */
  #legendOf(trouble: string | null | false, today: string | null = null): void {
    const every = this.positions.prefs.value.minUsd > 0 ? t('the bars count every size') : null;
    const key = `${trouble === false ? '\u0000' : trouble ?? ''}|${today ?? ''}|${every ?? ''}|${t('longs')}`;
    if (this.#legend.dataset.key === key) return;
    this.#legend.dataset.key = key;
    // The mock's key: the sides by their marks and colours, then an outline's swatch and a fill's, each with what it counts.
    const legend = trouble === false ? [] : trouble ? [trouble] : [el('span', { class: 'c-buy', textContent: `▲ ${t('longs')}` }), ' ', el('span', { class: 'c-sell', textContent: `▼ ${t('shorts')}` }),
      el('i', { class: 'pos-sw outline' }), t('outline: seen open in the block'), el('i', { class: 'pos-sw fill' }), t('fill: still open when the day ended'), ...(every ? [` · ${every}`] : [])];
    this.#legend.replaceChildren(...legend, ...(today && trouble !== false ? [el('i', { class: 'pos-sw today' }), today] : []));
  }

  #message(text: string): void {
    const { ctx } = this, lines = wrapText(line => ctx.measureText(line).width, text, Math.max(40, this.plotW - 24), this.h >= 56 ? 3 : 2);
    ctx.save(); ctx.fillStyle = this.palette.muted; ctx.textAlign = 'left'; ctx.textBaseline = 'middle';
    lines.forEach((line, i) => ctx.fillText(line, 12, this.h / 2 + (i - (lines.length - 1) / 2) * 14)); ctx.restore();
  }

  protected draw(): void {
    const pos = this.positions, prefs = pos.prefs.value;
    const flowOffered = this.liveFlows !== null && !this.liveFlows.featureOff && pos.offered && pos.absent !== 'locked' && pos.source.load() !== 'refused';
    const view: PositionsView = flowOffered && prefs.view === 'flow' ? 'flow' : 'positions';
    const isFlow = view === 'flow';
    this.#inFlowView = isFlow;
    this.#header(view, prefs.group, flowOffered);
    this.#table.clear(); this.#flowTable.clear(); this.#place = null; this.#flowRows = [];
    if (this.#tapHover !== undefined && this.#tapHover !== this.store.state.hover) { this.#tapHover = undefined; this.#table.release(); }
    if (this.#tableBox.checked !== prefs.table) this.#tableBox.checked = prefs.table;
    this.#bars = [];
    const noLink = pos.absent !== 'locked' && pos.source.load() !== 'refused';
    if (this.#plusLink.hidden !== noLink) this.#plusLink.hidden = noLink;
    this.#syncGroupsButton();
    const absent = pos.absent;
    if (isFlow) {
      if (absent === 'locked' || absent === 'other-coin' || !pos.shown) {
        this.#pauseLiveFlows();
        this.#lanesShown(false);
        setText(this.#flowNote, '');
        this.#message(t('+PnL positions require data access.'));
        this.#settle(null);
        return;
      }
      this.#paintFlow(this.plotW);
      return;
    }
    this.#pauseLiveFlows();
    this.#lanesShown(false);
    if (absent || !pos.shown) {
      this.#legendOf(false);
      this.#message(absent === 'replay' ? t('+PnL positions show the live market only.')
        : t('+PnL positions require data access.'));
      this.#settle(null);
      return;
    }
    const v = this.view, pw = this.plotW;
    pos.source.want(v.t0, v.t1);
    const load = pos.source.load(), days = pos.days();
    if (load === 'refused') { this.#legendOf(false); this.#message(t('Data access denied. Retrying shortly.')); this.#settle(null); return; }
    const inView = days.filter(d => d.dayStart + DAY_MS > v.t0 && d.dayStart < v.t1);
    if (!inView.length) {
      this.#legendOf(false);
      this.#message(load === 'loading' || load === 'idle' ? t('Loading…') : load === 'not-ready' ? t('The positions are not ready yet on the server. They are asked for again shortly.')
        : load === 'failed' ? t('The positions could not be read. They are asked for again in a minute.') : t('No positions in this view.'));
      this.#settle(null);
      return;
    }
    // One line a frame: a reading's trouble in the legend's place, then today's note where the plot had no room for it.
    const todayNote = this.#paint(inView, pw);
    this.#legendOf(load === 'not-ready' ? t('Some days are not ready yet on the server.') : load === 'failed' ? t('Some days could not be read. They are asked for again in a minute.') : null, todayNote);
  }

  /** Show or hide the lanes' names over the plot. */
  #lanesShown(on: boolean): void {
    if (this.#laneLayer.hidden === !on) return;
    this.#laneLayer.hidden = !on;
    if (!on) this.#laneKey = '';
  }

  /** The lanes' names over the plot, each at its lane's top left: written only when the lanes, their places or their states change. */
  #layLanes(lanes: readonly FlowLane[], boxes: readonly LaneBox[], hidden: ReadonlySet<string>): void {
    const left = leftGutter(this.store.state), top = this.#canvasTop, tags = this.#laneTags(lanes);
    const key = `${left}|${top}|${Math.round(this.plotW)}|${lanes.map((l, i) => `${l.id}:${l.name}:${Math.round(boxes[i]!.y0)}:${hidden.has(l.id) ? 1 : 0}:${tags.get(l.id)?.tip ?? ''}`).join(',')}|${this.#solo ?? ''}`;
    this.#lanesShown(true);
    if (key === this.#laneKey) return;
    this.#laneKey = key;
    this.#laneLayer.style.left = `${left}px`;
    this.#laneLayer.style.top = `${top}px`;
    // Names a size smaller in short lanes, smaller again in the least height a drag leaves (four lanes of about 11 px), and set in the middle of
    // their lane there, never past the plot's foot.
    const each = boxes.length > 0 ? boxes[0]!.y1 - boxes[0]!.y0 : 0, tight = each < 30, tiny = each < 15;
    const chipH = tiny ? 11 : tight ? 13 : 16, foot = boxes.length > 0 ? Math.floor(boxes[boxes.length - 1]!.y1) : 0;
    this.#laneLayer.classList.toggle('tight', tight && !tiny);
    this.#laneLayer.classList.toggle('tiny', tiny);
    this.#laneLayer.replaceChildren(...lanes.map((lane, i) => {
      const off = hidden.has(lane.id), solo = this.#solo === lane.id, dim = this.#solo !== null && !solo;
      const name = el('button', { type: 'button', class: 'mo-name', textContent: lane.name, tip: solo ? t('Show every lane again') : t('Show this lane alone') });
      name.dataset.lane = lane.id;
      name.setAttribute('aria-pressed', String(solo));
      const eye = el('button', { type: 'button', class: 'mo-eye', tip: off ? t('Switch this lane on') : t('Switch this lane off') });
      eye.dataset.lane = lane.id;
      eye.setAttribute('aria-label', off ? t('Switch {lane} on', { lane: lane.name }) : t('Switch {lane} off', { lane: lane.name }));
      eye.setAttribute('aria-pressed', String(off));
      const chip = el('span', { class: `mo-lane${lane.muted ? ' muted' : ''}${off ? ' off' : ''}${solo ? ' solo' : ''}${dim ? ' dim' : ''}` }, name, eye);
      // What Groups found for the group over the last 24 hours, where it stands out: a measure of its own (position change between
      // snapshots), so its window is in its words and it never reads as a bar's. In the least height it gives way; the button still says it.
      const tag = tags.get(lane.id);
      if (tag && !tiny) {
        const button = el('button', { type: 'button', class: `mo-unusual ${tag.band.net > 0 ? 'buy' : 'sell'}`, textContent: tag.text, tip: tag.tip });
        button.dataset.band = tag.band.key;
        button.setAttribute('aria-label', tag.tip);
        chip.append(button);
      }
      const b = boxes[i]!;
      chip.style.top = `${tight ? Math.max(0, Math.min(foot - chipH, Math.round(b.mid - chipH / 2))) : Math.round(b.y0) + 2}px`;
      return chip;
    }));
    // A tag that would carry its lane's name past the plot's middle, toward the live figures, gives way (measured, so in every language).
    for (const tag of this.#laneLayer.querySelectorAll<HTMLElement>('.mo-unusual')) {
      const chip = tag.parentElement!;
      if (chip.offsetLeft + chip.offsetWidth > this.plotW * 0.55) tag.hidden = true;
    }
  }

  /** The lanes' tags (`unusualLaneBands` over Groups' last 24 hours, `#unusualRes`): the words on each and in its tip. */
  #laneTags(lanes: readonly FlowLane[]): Map<string, { band: UnusualBand; text: string; tip: string }> {
    const out = new Map<string, { band: UnusualBand; text: string; tip: string }>();
    for (const [id, { band, named }] of unusualLaneBands(this.#unusualRes, lanes, this.positions.prefs.value.groupsSplit)) {
      // The side by the dollars, as the times are worked out in them; the amount in the page's units.
      const times = (band.times ?? 0).toFixed(1), up = band.net > 0, mark = up ? '▲' : '▼';
      const text = `${named ? `${traderName(band.key)} ` : ''}${mark} ${times}× · ${t('24 h')}`;
      // The panel's own sentence for the group (Groups' words), then what it counts and what a press does.
      const figure = { amount: amount(Math.abs(inCoins() ? band.netCoin : band.net)) };
      const did = up ? t('Net bought {amount}', figure) : t('Net sold {amount}', figure);
      const tip = `${t('Groups')} · ${traderName(band.key)} · ${t('last 24 hours')}: ${did} · ${t('{n}× its usual day', { n: times })}. ${t('Position change between snapshots, not the market orders drawn here. Press to open Groups.')}`;
      out.set(id, { band, text, tip });
    }
    return out;
  }

  /** A pattern of thin diagonal lines in the muted colour, for time not recorded. */
  #pattern(ctx: CanvasRenderingContext2D, color: string): CanvasPattern | null {
    if (this.#hatch?.color === color) return this.#hatch.pattern;
    const tile = document.createElement('canvas');
    tile.width = tile.height = 6;
    const g = tile.getContext('2d');
    if (g) { g.strokeStyle = color; g.lineWidth = 1; g.beginPath(); g.moveTo(-1, 7); g.lineTo(7, -1); g.moveTo(5, 7); g.lineTo(7, 5); g.moveTo(-1, 1); g.lineTo(1, -1); g.stroke(); }
    const pattern = ctx.createPattern(tile, 'repeat');
    this.#hatch = { color, pattern };
    return pattern;
  }

  /** The lane a table row or a Groups pop-up row points at: its band's lane under All 8 of that split, else +PnL or −PnL for a profit band; the takers in no band their lane. */
  #laneOf(lanes: readonly FlowLane[], pick: { kind: 'band'; split: FlowSplit; index: number } | { kind: 'other'; split: FlowSplit } | null): string | null {
    if (!pick) return null;
    const all8 = lanes.length > 4;
    if (pick.kind === 'other') return all8 ? (lanes.some(l => l.pick.kind === 'other' && l.pick.split === pick.split) ? 'other' : null) : pick.split === 'pnl' ? 'other' : null;
    if (!Number.isInteger(pick.index) || pick.index < 0 || pick.index > 7) return null;
    if (all8) return lanes.some(l => l.pick.kind === 'band' && l.pick.split === pick.split && l.pick.index === pick.index) ? `${pick.split}:${pick.index}` : null;
    return pick.split === 'pnl' ? (pick.index < 4 ? 'plus' : 'minus') : null;
  }

  /**
   * The Market orders lanes (live-lanes.ts): +PnL, −PnL and Everyone, and below a hairline the takers in no band, or All 8; one scale for every lane,
   * bars as fine as the zoom allows (whatever the chart's candles), the buy colour up for net buying and the sell colour down for net selling.
   * Time not recorded is hatched across the lanes; the bar under way and the first one are dashed; the newest minutes are a figure at each lane's end.
   */
  #paintFlow(pw: number): void {
    const lf = this.liveFlows!;
    const { ctx, palette: p, view: v, h } = this, state = this.store.state, prefs = this.positions.prefs.value;
    this.positions.setActive(null);
    this.#inspector.hide();
    const days = isPhone() ? LIVE_FLOW_PHONE_DAYS : LIVE_FLOW_DAYS_KEPT;
    const step = this.#moStep = flowStep(v.t1 - v.t0, pw, this.#moStep, days);
    const replayAt = replaying() ? pageNow() : null, now = Date.now();
    const liveFrom = replayAt === null ? Math.floor(now / MIN) * MIN - (prefs.liveMinutes - 1) * MIN : undefined;
    lf.ensure({ t0: v.t0, t1: v.t1, tfMs: step, now, visible: document.visibilityState === 'visible', replayAt, active: true, coin: this.positions.env.coin(), days, liveFrom }, () => this.invalidate());

    if (lf.refused) {
      setText(this.#flowNote, '');
      this.#moRange = null;
      this.#lanesShown(false);
      this.#message(t('Data access denied. Retrying shortly.'));
      this.#card.hide();
      return;
    }

    const coins = inCoins(), hl = state.highlight;
    const lookback = (hl.on ? hl.length : 0) * step;
    const from = Math.floor((v.t0 - lookback) / step) * step, to = Math.ceil(v.t1 / step) * step;
    const slots = this.#slots.get({ historyVersion: lf.historyVersion, tailVersion: lf.tailVersion, tailChangedFrom: lf.tailChangedFrom, step, replayAt, from, to }, () => lf.dataView());
    if (this.#makers.version !== lf.version) this.#makers = { version: lf.version, seen: makersSeen(this.#slots.rows) };
    const eight = prefs.all8 ? flowLanes(true, prefs.groupsSplit, this.#makers.seen) : null;
    const cramped = eight !== null && (h - 5) / eight.length < ALL8_MIN_LANE_PX;
    const lanes = eight && !cramped ? eight : flowLanes(false, prefs.groupsSplit, this.#makers.seen), hidden = new Set(prefs.hiddenLanes);
    if (this.#solo !== null && !lanes.some(l => l.id === this.#solo)) this.#solo = null; // a band shown alone under one split is not under the other
    const split = flowTableSplit(prefs.all8, prefs.groupsSplit);
    const since = lf.since, edge = flowEdge(lf.newestEnd, lf.tailAt, now, replayAt);
    const inView = slots.filter(s => s.t + step > v.t0 && s.t < v.t1);
    const lanesKey = `${lanes.map(l => l.id).join(',')}|${prefs.groupsSplit}`;

    const rangeKey = `${lf.version}|${step}|${replayAt ?? ''}|${from}|${to}|${lanesKey}|${prefs.hiddenLanes.join(',')}|${since ?? ''}|${Math.floor(edge / 60_000)}`;
    if (this.#moRange?.key !== rangeKey) {
      this.#moRange = { key: rangeKey, step, slots, lanes, hidden, split, since, edge, replayAt, known: (a, b) => lf.knows(a, b, step) };
      this.rangeChanged();
    }

    const learning = hl.on && since !== null && v.t1 < flowAccentFrom(since, step, hl.length);
    const trouble = lf.trouble === 'not-ready' ? t('Some market-order data is not ready yet on the server.')
      : lf.trouble === 'failed' ? t('Some market-order data could not be read. Tried again in a minute.') : '';

    if (!inView.length && (!lf.hasAnswered || (since !== null && v.t1 <= since) || since === null)) {
      setText(this.#flowNote, trouble);
      const msg = !lf.hasAnswered && lf.loading ? t('Loading Hyperliquid BTC market orders…')
        : !lf.hasAnswered && lf.trouble === 'not-ready' ? t('Market orders are not ready yet on the server. They are asked for again shortly.')
        : !lf.hasAnswered && lf.trouble === 'failed' ? t('Market orders could not be read. They are asked for again in a minute.')
        : since !== null && v.t1 <= since ? t('Market orders are recorded since {time}.', { time: clock(since, true) })
        : t('No market orders recorded in this view.');
      this.#lanesShown(false);
      this.#message(msg);
      this.#card.hide();
      return;
    }

    // Every lane's net at every bar held for the view, in the units printed: the scale, the bars, the Highlights and the table read these.
    const boxes = laneBoxes(h, 2, lanes);
    const nets = lanes.map(l => slots.map(s => laneFigures(s, l, coins).net));
    const sizes: number[] = [];
    slots.forEach((s, j) => { if (s.t + step > v.t0 && s.t < v.t1) lanes.forEach((l, i) => { if (!hidden.has(l.id)) sizes.push(Math.abs(nets[i]![j]!)); }); });
    const scale = barScale(sizes) || unitFloor(state.mark.price);
    const known = (a: number, b: number): boolean => lf.knows(a, b, step);
    const covers = slots.map(s => slotCover(s.t, step, s.coverMs, since, edge, known(s.t, s.t + step)));
    const judgedKey = `${rangeKey}|${coins}|${hl.on}|${hl.length}|${hl.mult}`;
    if (this.#loud?.key !== judgedKey) {
      const judge = hl.on && since !== null && v.t1 >= flowAccentFrom(since, step, hl.length);
      const index = new Map(slots.map((s, j) => [s, j] as const));
      this.#loud = {
        key: judgedKey,
        sets: judge ? lanes.map((_, i) => unusualSlots(slots, s => nets[i]![index.get(s)!]!, s => { const c = covers[index.get(s)!]!; return c.state === 'whole' && !c.dashed; }, since, hl)) : null,
      };
    }
    const loud = this.#loud.sets;

    // The bar read: the one under the pointer while the pointer is on this pane (past the newest, the newest); on the map or another pane, and at
    // rest, the newest in view, as the Depth pane's table (Karl, 2026-12-09: on the map over an hour before the recording the table was dashes).
    const hv = state.hover && this.pointer ? state.hover : null, newest = inView[inView.length - 1] ?? null;
    const slotT = hv ? Math.floor(hv.t / step) * step : newest?.t ?? null;
    const pastLast = !!hv && newest !== null && hv.t >= newest.t + step;
    if (hv && pastLast) this.cursorT = newest.t + step / 2;
    const read = hv ? (inView.find(s => s.t === slotT) ?? (pastLast ? newest : null)) : newest;
    const pointed = hv && hv.source === 'positions' && this.pointer ? boxes.findIndex(b => hv.y >= b.y0 && hv.y < b.y1) : -1;
    const rowPick = this.#flowTable.hovered >= 0 ? this.#flowRows[this.#flowTable.hovered]?.pick ?? null : null;
    const framed = this.#laneOf(lanes, rowPick && rowPick.kind !== 'preset' ? rowPick : null)
      ?? (this.#framedBand ? this.#laneOf(lanes, { kind: 'band', split: this.#framedBand.split, index: bandIndex(this.#framedBand.key) }) : null);

    const top = boxes[0]!.y0, foot = boxes[boxes.length - 1]!.y1;
    ctx.save(); ctx.beginPath(); ctx.rect(0, 0, pw, h); ctx.clip();
    // Time not recorded, across every lane: hatched strongly where nothing was recorded, faintly where part of it was.
    const pattern = this.#pattern(ctx, p.muted), byT = new Map(slots.map((s, j) => [s.t, j] as const));
    if (pattern) {
      ctx.fillStyle = pattern;
      let run: { x0: number; x1: number; a: number } | null = null;
      const flush = (): void => { if (run && run.x1 > run.x0) { ctx.globalAlpha = run.a; ctx.fillRect(run.x0, top, run.x1 - run.x0, foot - top); } run = null; };
      for (let t0 = Math.floor(v.t0 / step) * step; t0 < v.t1; t0 += step) {
        const j = byT.get(t0), c = j === undefined ? slotCover(t0, step, 0, since, edge, known(t0, t0 + step)) : covers[j]!;
        const a = c.state === 'missing' ? 0.55 : c.state === 'short' ? Math.round((0.15 + 0.4 * (1 - c.share)) * 20) / 20 : 0;
        const x0 = v.xOf(t0, pw), x1 = v.xOf(t0 + step, pw);
        if (!a) { flush(); continue; }
        if (run !== null && (run as { a: number }).a === a) (run as { x1: number }).x1 = x1; else { flush(); run = { x0, x1, a }; }
      }
      flush();
      ctx.globalAlpha = 1;
    }
    // The bar read, lightly, behind every lane.
    if (hv && read) {
      const hx0 = v.xOf(read.t, pw), hx1 = v.xOf(read.t + step, pw);
      ctx.fillStyle = p.text; ctx.globalAlpha = p.dark ? 0.08 : 0.06; ctx.fillRect(hx0, top, Math.max(1, hx1 - hx0), foot - top); ctx.globalAlpha = 1;
    }
    const rsel = state.range, litLane = this.#moCard.lit;
    const litBand: [number, number] | null = litLane !== null && rsel && !rsel.draft
      ? [Math.floor(rsel.t0 / step) * step, Math.max(Math.floor(rsel.t0 / step) * step + step, Math.ceil(rsel.t1 / step) * step)] : null;
    boxes.forEach((b, i) => {
      const lane = lanes[i]!, off = hidden.has(lane.id), dim = this.#solo !== null && this.#solo !== lane.id ? 0.22 : 1;
      // A lane pointed at in the Range panel: the others faint inside the selection (whole bars), as the panel adds them up.
      const faint = litBand !== null && litLane !== lane.id;
      if (b.rule) { ctx.fillStyle = p.line; ctx.globalAlpha = 0.9; ctx.fillRect(0, Math.round(b.y0 - 2), pw, 1); }
      ctx.fillStyle = p.line; ctx.globalAlpha = off ? 0.25 : 0.55; ctx.fillRect(0, b.mid - 0.5, pw, 1); ctx.globalAlpha = 1;
      if (framed === lane.id) { ctx.strokeStyle = p.text; ctx.globalAlpha = 0.55; ctx.lineWidth = 1; ctx.strokeRect(0.5, Math.round(b.y0) + 0.5, pw - 1, Math.max(1, Math.round(b.y1 - b.y0) - 1)); ctx.globalAlpha = 1; }
      if (off) return;
      const k = b.half / scale, laneNets = nets[i]!, laneLoud = loud?.[i] ?? null;
      for (let j = 0; j < slots.length; j++) {
        const s = slots[j]!;
        if (s.t + step <= v.t0 || s.t >= v.t1) continue;
        const c = covers[j]!, val = laneNets[j]!;
        const x0 = v.xOf(s.t, pw), x1 = v.xOf(s.t + step, pw);
        const bw = Math.max(1, Math.min((x1 - x0) * 0.72, 40)), bx = (x0 + x1) / 2 - bw / 2;
        if (val === 0) {
          // Recorded, and as much bought as sold: a neutral tick on the zero line.
          if (c.state !== 'missing') { ctx.fillStyle = p.muted; ctx.globalAlpha = 0.7 * dim; ctx.fillRect(bx, b.mid - 1, bw, 2); ctx.globalAlpha = 1; }
          continue;
        }
        const abs = Math.abs(val), barH = Math.max(1, Math.min(b.half, abs * k)), up = val > 0, col = up ? p.bid : p.ask;
        const by = up ? b.mid - 0.5 - barH : b.mid + 0.5, isLoud = laneLoud?.has(s.t) ?? false;
        const inBand = faint && s.t >= litBand![0] && s.t < litBand![1];
        const alpha = (lane.muted ? 0.5 : laneLoud ? (isLoud ? 1 : 0.7) : 0.84) * dim * (inBand ? 0.25 : 1);
        ctx.fillStyle = col; ctx.globalAlpha = c.dashed ? alpha * 0.5 : alpha;
        ctx.fillRect(bx, by, bw, barH);
        if (c.dashed && bw >= 4 && barH >= 3) {
          ctx.strokeStyle = col; ctx.globalAlpha = alpha; ctx.lineWidth = 1; ctx.setLineDash([2, 2]);
          ctx.strokeRect(Math.round(bx) + 0.5, Math.round(by) + 0.5, Math.max(0, Math.round(bw) - 1), Math.max(0, Math.round(barH) - 1));
          ctx.setLineDash([]);
        }
        if (isLoud && bw >= 3) { ctx.strokeStyle = p.text; ctx.globalAlpha = 0.6 * dim; ctx.lineWidth = 1; ctx.strokeRect(Math.round(bx) - 0.5, Math.round(by) - 0.5, Math.round(bw) + 1, Math.round(barH) + 1); }
        if (isLoud) {
          // A dot just past its tip, in the text's ink over a ring of the panel's (Flow history marks an unusual share so): an unusual bar is
          // found at a glance in eight lanes of small bars, and never in a side's colour or amber, which would read as buying or selling.
          const r = Math.min(2.5, Math.max(1.5, bw / 6)), cx = bx + bw / 2;
          const cy = Math.max(b.y0 + r + 1, Math.min(b.y1 - r - 1, up ? by - 3 - r : by + barH + 3 + r));
          ctx.fillStyle = p.panel; ctx.globalAlpha = dim; ctx.beginPath(); ctx.arc(cx, cy, r + 1, 0, Math.PI * 2); ctx.fill();
          ctx.fillStyle = p.text; ctx.globalAlpha = 0.85 * dim; ctx.beginPath(); ctx.arc(cx, cy, r, 0, Math.PI * 2); ctx.fill();
        }
        ctx.globalAlpha = 1;
        if (abs > scale && barH > BAR_CUT_PX + BAR_CUT_H + 1) cutGap(ctx, bx, up ? by + BAR_CUT_PX : by + barH - BAR_CUT_PX - BAR_CUT_H, bw);
      }
    });
    // Where recording began: a dotted line and its words, as the Funding pane marks its reach.
    if (since !== null && since > v.t0 && since < v.t1) {
      const sx = Math.round(v.xOf(since, pw)) + 0.5;
      if (sx > 0 && sx < pw) {
        ctx.save();
        ctx.strokeStyle = p.muted; ctx.setLineDash([2, 3]); ctx.beginPath(); ctx.moveTo(sx, 0); ctx.lineTo(sx, h); ctx.stroke(); ctx.setLineDash([]);
        ctx.font = '10px ui-sans-serif, system-ui, sans-serif'; ctx.fillStyle = p.muted; ctx.textAlign = 'right'; ctx.textBaseline = 'middle';
        const room = sx - 12;
        const label = [t('Recorded since {time}', { time: clock(since, true) }), t('since {time}', { time: clock(since, true) })].find(text => ctx.measureText(text).width <= room);
        if (label) ctx.fillText(label, sx - 6, h / 2);
        ctx.restore();
      }
    }
    // The newest minutes: each lane's net over its live window, right of now where the view leaves room, else on the axis.
    const tailAt = lf.tailAt, liveOn = replayAt === null && tailAt !== null && v.t0 <= now && v.t1 >= now - step;
    // The window's minutes from the day files and the tail together (the tail's minute wins), so a window may reach past the tail's 30 minutes.
    const liveKey = `${lf.historyVersion}|${lf.tailVersion}|${coins}|${lanesKey}|${this.#makers.seen}|${prefs.liveMinutes}`;
    if (this.#live?.key !== liveKey) {
      let liveFigs: LiveFigure[] | null = null;
      if (tailAt !== null) {
        const d = lf.dataView(), cut = Math.floor(tailAt / MIN) * MIN - prefs.liveMinutes * MIN;
        liveFigs = liveFigures(mergeLiveMinutes(d.dayRows.filter(r => r.t >= cut), d.tailRows.filter(r => r.t >= cut)), lanes, tailAt, coins, prefs.liveMinutes);
      }
      this.#live = { key: liveKey, figs: liveFigs };
    }
    // Not while the window's day files are still on their way: it would read as a window recorded in part.
    const liveFigs = this.#live.figs, settled = liveFigs !== null && (lf.knows(liveFigs[0]!.from, liveFigs[0]!.at, MIN) || !lf.readingHistory);
    const figs = liveOn && settled ? liveFigs : null;
    const xNow = v.xOf(Math.min(edge, v.t1), pw);
    let caption = '', roomRight = false; // the header names the window (its menu); the caption says to when, and how much of it was recorded
    // Lanes too short for the scale's two words beside a live figure (the pane at its first 90 px): the scale is said in the header instead.
    const each = boxes[0]!.y1 - boxes[0]!.y0, short = each < SHORT_LANE_PX;
    if (figs && tailAt !== null) {
      caption = liveCaption(figs[0]!);
      // Its menu folded behind the header's key (a narrow pane): the readout names the window itself.
      if (this.#liveSel.classList.contains('folded') && !caption.includes('·')) caption = `${t('Last {n} min', { n: prefs.liveMinutes })} · ${caption}`;
      // From just right of now, never across it: where the widest figure does not fit there, they all go to the axis.
      const left = xNow + LIVE_GAP, room = pw - 4 - left;
      roomRight = this.#liveWidth(figs, lanes, boxes, hidden) <= room;
      if (roomRight) { ctx.textAlign = 'left'; ctx.textBaseline = 'middle'; this.#paintLive(figs, lanes, boxes, hidden, left); }
    }
    ctx.restore();

    // The one scale, on the axis by the first lane; then the live figures there where the plot had no room for them.
    ctx.save(); ctx.fillStyle = p.muted; ctx.textAlign = 'left'; ctx.textBaseline = 'middle'; ctx.font = '10px ui-sans-serif, system-ui, sans-serif';
    const ax = this.w - AXIS_W + 6, b0 = boxes[0]!;
    if (!short) {
      ctx.fillText(signedAmount(scale), ax, Math.max(7, b0.mid - b0.half + 4));
      ctx.fillText(signedAmount(-scale), ax, b0.mid + b0.half - 4);
    }
    if (figs && !roomRight) {
      ctx.textAlign = 'right';
      // No figure where no lane has room for one: then the header names no live window either.
      if (!this.#paintLive(figs, lanes, boxes, hidden, this.w - 4, true, short)) caption = ''; // right-aligned on the axis
    }
    ctx.restore();
    // Older bars still on their way: said, since the time they cover is left empty until they land.
    // Up to the tail's own time: past it nothing is known yet, and a refresh of today's file would flash the word.
    const seenFrom = since === null ? v.t0 : Math.max(v.t0, since), seenTo = Math.min(v.t1, edge, lf.tailAt ?? edge);
    const reading = lf.readingHistory && seenTo > seenFrom && !lf.knows(seenFrom, seenTo, step);
    // Right after the window's menu: to when, then Delayed where the tail, read again, has said nothing newer for a minute.
    const still = lf.tailStillMs, delayed = caption !== '' && still !== null && still > LIVE_DELAYED_MS;
    if (this.#liveSel.disabled === (caption !== '')) this.#liveSel.disabled = caption === '';
    setText(this.#flowNote, [caption, delayed ? t('Delayed') : '', cramped ? t('All 8 needs more height: drag the pane\'s top edge up.') : '', reading ? t('Loading…') : '', short ? `${t('Scale')} ±${amount(scale)}` : '',
      trouble || (learning ? t('Highlights: the usual range is still being learned ({span} needed).', { span: durationText(hl.length * step) }) : '')].filter(Boolean).join(' · '));

    this.#layLanes(lanes, boxes, hidden);

    // The table of the split's bands at the bar read, the lanes' nets and that bar in words under it; the pop-up only where no table is drawn.
    let at: TablePlace | null = null;
    const cap = tableRowCap(h), cover = read ? slotCover(read.t, step, read.coverMs, since, edge, known(read.t, read.t + step)) : null;
    const unusual = read && loud ? loud.map(set => set.get(read.t)) : undefined;
    const card = read && cover ? laneCardLines({ slot: read, lanes, hidden, pointed, solo: this.#solo, cover, split, labels: lf.labels, coins, unusual }) : null;
    if (prefs.table && cap >= 1) {
      const other = otherName(this.#makers.seen);
      const memoKey = `${lf.version}|${split}|${read ? read.t : 'gap'}|${step}|${replayAt ?? ''}|${cap}|${nicknamesOn() ? 1 : 0}|${other}`;
      if (this.#flowTableMemo?.key !== memoKey) this.#flowTableMemo = { key: memoKey, rows: laneTableRows(read, split, cap, other) };
      const rows = this.#flowRows = this.#flowTableMemo.rows;
      const lit = this.#framedBand ? rows.findIndex(r => r.pick?.kind === 'band' && r.pick.split === this.#framedBand!.split && r.pick.key === this.#framedBand!.key) : -1;
      const lines = tableLines(card);
      // Where every line does not fit under the rows: how unusual a lit bar is first (its lane named in it), then the lanes' nets.
      const sigma = lines.filter(l => l.label === t('Unusual'));
      const nets3 = [...sigma, ...lines.filter(l => l.label !== undefined && !l.wrap && lanes.some(x => x.name === l.label))];
      at = this.#flowTable.draw(ctx, p, { w: this.w, h, plotW: pw, axisW: AXIS_W, pointing: this.pointer !== null, rest: !state.hover }, {
        heads: [t('Live market orders'), t('Bought'), t('Sold'), t('Net')],
        minCols: 4, plateMin: 4, cardCols: 1, focus: -1, ...(lit >= 0 ? { lit } : {}),
        foot: read && cover ? laneTableFoot(read, cover) : `${slotT !== null ? clock(slotT, true) : ''} · ${t('no data')}`,
        rows: laneTableCells(rows, read !== null, p, coins), briefRoom: true,
        restKey: `${state.marketId}|${step}|${split}|${prefs.all8 ? 1 : 0}`,
        lines, briefs: [nets3, nets3.slice(0, 1)],
      });
    } else {
      this.#flowRows = [];
    }
    const underBar = hv && hv.source === 'positions' && this.pointer ? Math.floor(hv.t / step) * step : null, sel = state.range;
    if (sel?.pane === 'positions' && sel.draft) this.#moQuiet = underBar; else if (underBar !== this.#moQuiet) this.#moQuiet = null;
    const quiet = underBar !== null && underBar === this.#moQuiet;
    // With Table on, the table says the bar and no pop-up opens beside it, whatever of its lines fit (Karl, 2026-12-10), as on the New positions view.
    if (!quiet && hv && hv.source === 'positions' && card && this.pointer && !at) this.#card.show(card, this.pointer.x, this.pointer.y);
    else this.#card.hide();
  }

  /** The widest text the live figures would draw right of now, in the fonts `#paintLive` uses. */
  #liveWidth(figs: readonly LiveFigure[], lanes: readonly FlowLane[], boxes: readonly LaneBox[], hidden: ReadonlySet<string>): number {
    const { ctx } = this;
    let widest = 0;
    boxes.forEach((b, i) => {
      const f = figs[i], lane = lanes[i]!;
      if (!f || hidden.has(lane.id)) return;
      const each = b.y1 - b.y0;
      ctx.font = `600 ${each < 16 ? 10 : 11}px ${MONO}`; widest = Math.max(widest, ctx.measureText(liveText(f.net, f)).width);
    });
    return widest;
  }

  /**
   * Each lane's live figure (its live window's net) at its zero line, at `right`: from it right of now (the context's alignment left), or
   * ending at it on the axis; whether any was drawn. On the axis of short lanes (`short`) the scale is in the header, so every lane has its place.
   */
  #paintLive(figs: readonly LiveFigure[], lanes: readonly FlowLane[], boxes: readonly LaneBox[], hidden: ReadonlySet<string>, right: number, axis = false, short = false): boolean {
    const { ctx, palette: p } = this;
    let drawn = false;
    boxes.forEach((b, i) => {
      const f = figs[i], lane = lanes[i]!;
      if (!f || hidden.has(lane.id)) return;
      const each = b.y1 - b.y0;
      if (axis && each < (short ? 11 : 22)) return; // lanes not short have room for the first lane's figure beside the scale's words
      drawn = true;
      const ink = (v: number): string => v > 0 ? tableInk(p.bid, p) : v < 0 ? tableInk(p.ask, p) : p.muted;
      const dim = this.#solo !== null && this.#solo !== lane.id ? 0.35 : lane.muted ? 0.75 : 1;
      ctx.globalAlpha = dim;
      ctx.font = `600 ${each < 16 ? 10 : 11}px ${MONO}`; ctx.fillStyle = ink(f.net);
      ctx.fillText(liveText(f.net, f), right, b.mid);
      ctx.globalAlpha = 1;
    });
    return drawn;
  }

  /** The blocks in view, the scale and the notes on the plot; today's note when the plot had no room for it (for the header's line), else null. */
  #paint(days: ReturnType<Positions['days']>, pw: number): string | null {
    const { ctx, palette: p, view: v, h } = this, now = pageNow();
    const bars = days.flatMap(d => d.bars), scale = countScale(bars, v.t0, v.t1);
    this.#bars = bars;
    const top = 4, zeroY = Math.round(h / 2) + 0.5, half = Math.max(4, h / 2 - top), k = half / scale;
    // The block under this pane's pointer, else the pinned one. None while a stretch is being selected here, nor the one the drag ended on until
    // the pointer leaves it: the Range panel speaks of them all.
    const hv = this.store.state.hover, sel = this.store.state.range, under = hv && hv.source === 'positions' ? blockAt(bars, hv.t, now) : null;
    if (sel?.pane === 'positions' && sel.draft) this.#quiet = under?.start ?? null; else if (under && under.start !== this.#quiet) this.#quiet = null;
    const hovered = under && under.start === this.#quiet ? null : under;
    const pinned = this.#pinned !== null ? bars.find(b => b.start === this.#pinned) ?? null : null, active = pinned ?? hovered;
    // The table, and the side of it under the pointer (as the last frame placed it): that side is lit here and on the map.
    const at = this.#place = this.positions.prefs.value.table ? this.#drawTable(days, pinned, now) : null;
    const row = at ? this.#table.hovered : -1, side = row === 0 ? 1 : row === 1 ? -1 : 0;
    const blockPx = pw / Math.max(1, v.t1 - v.t0) * (6 * 3_600_000), gap = Math.max(1, Math.min(5, blockPx * 0.06));
    ctx.save(); ctx.beginPath(); ctx.rect(0, 0, pw, h); ctx.clip();
    // The zero line where there are days, and "no data" where the index has a gap.
    ctx.fillStyle = p.muted; ctx.globalAlpha = 0.55;
    for (const d of days) { const a = Math.max(0, v.xOf(d.dayStart, pw)), b = Math.min(pw, v.xOf(d.dayStart + DAY_MS, pw)); if (b > a) ctx.fillRect(a, zeroY - 0.5, b - a, 1); }
    ctx.globalAlpha = 1;
    this.#gaps(days, pw, zeroY);
    for (const d of days) for (const bar of d.bars) {
      const end = shownEnd(bar, now);
      const x0 = v.xOf(bar.start, pw) + gap, x1 = v.xOf(end, pw) - (end === bar.end ? gap : 0);
      if (x1 < 0 || x0 > pw || x1 - x0 < 1) continue;
      const lit = active?.start === bar.start, dim = active && !lit ? 0.45 : 1;
      if (lit) { ctx.fillStyle = p.text; ctx.globalAlpha = p.dark ? 0.08 : 0.06; ctx.fillRect(x0 - gap, 0, x1 - x0 + 2 * gap, h); ctx.globalAlpha = 1; }
      // The side that leads among those still open drawn stronger, the other paler (`dominance`); today's paler again, told by their dashes.
      const strength = dominance(bar.long.open, bar.short.open);
      for (const long of [true, false]) {
        const s = long ? bar.long : bar.short, col = long ? p.bid : p.ask, fillH = s.open * k, lineH = s.seen * k, faint = side && long !== side > 0 ? dim * 0.3 : dim;
        const lean = (long ? strength.long : strength.short) / STRENGTH_EVEN;
        ctx.fillStyle = col; ctx.globalAlpha = Math.max(0.08, (bar.provisional ? 0.5 : 1) * STRENGTH_EVEN * lean * faint);
        if (fillH > 0) ctx.fillRect(x0, long ? zeroY - 0.5 - fillH : zeroY + 0.5, x1 - x0, fillH);
        if (lineH >= 1) {
          ctx.save(); ctx.strokeStyle = col; ctx.globalAlpha = Math.max(0.12, Math.min(0.95, (bar.provisional ? 0.85 : 0.78) * lean) * faint); ctx.lineWidth = 1;
          if (bar.provisional) ctx.setLineDash([3, 2]);
          const y = long ? zeroY - 0.5 - lineH : zeroY + 0.5;
          ctx.strokeRect(Math.round(x0) + 0.5, Math.round(y) + 0.5, Math.max(0, Math.round(x1 - x0) - 1), Math.max(0, Math.round(lineH) - 1));
          ctx.restore();
        }
      }
      ctx.globalAlpha = 1;
    }
    this.#unlabelled(days, pw);
    // A table over the plot stands where the note would: the header says it then.
    const todayNote = this.#todayNote(days, pw, zeroY, at?.plate !== true);
    ctx.restore();
    // The count scale on the pane's axis: the longs' at the top, the shorts' at the foot, zero between.
    ctx.save(); ctx.fillStyle = p.muted; ctx.textAlign = 'left'; ctx.textBaseline = 'middle'; ctx.font = '10px ui-sans-serif, system-ui, sans-serif';
    const ax = this.w - AXIS_W + 6;
    ctx.fillText(countText(scale), ax, Math.max(7, zeroY - half)); ctx.fillText('0', ax, zeroY); ctx.fillText(countText(scale), ax, Math.min(h - 7, zeroY + half));
    ctx.restore();
    this.#settle(active, side, at !== null);
    return todayNote;
  }

  /** Days of the view the index has no files for (before today, after the record's first day): a gap, named where there is room. */
  #gaps(days: ReturnType<Positions['days']>, pw: number, zeroY: number): void {
    const index = this.positions.source.index;
    if (!index?.days.length) return;
    const { ctx, palette: p, view: v } = this, held = new Set(days.map(d => d.day)), first = Date.parse(`${index.days[0]}T00:00:00Z`);
    const todayStart = index.today ? Date.parse(`${index.today}T00:00:00Z`) : Math.floor(pageNow() / DAY_MS) * DAY_MS;
    ctx.save(); ctx.fillStyle = p.muted; ctx.textAlign = 'center'; ctx.textBaseline = 'middle'; ctx.font = '10px ui-sans-serif, system-ui, sans-serif';
    for (let d = Math.max(first, Math.floor(v.t0 / DAY_MS) * DAY_MS); d < Math.min(v.t1, todayStart); d += DAY_MS) {
      const name = dayText(d);
      if (held.has(name) || (index.days.includes(name) && !this.positions.source.missing(name))) continue;
      const a = Math.max(0, v.xOf(d, pw)), b = Math.min(pw, v.xOf(d + DAY_MS, pw));
      if (b - a >= 60) ctx.fillText(t('no data'), (a + b) / 2, zeroY);
    }
    ctx.restore();
  }

  /** A day whose positions the record saw only in part (many unlabelled): said quietly at the day's top left, where there is room. */
  #unlabelled(days: ReturnType<Positions['days']>, pw: number): void {
    const { ctx, palette: p, view: v } = this;
    ctx.save(); ctx.font = '9px ui-sans-serif, system-ui, sans-serif'; ctx.textAlign = 'left'; ctx.textBaseline = 'top';
    for (const d of days) {
      if (d.unlabelled < UNLABELLED_SAID) continue;
      const a = Math.max(0, v.xOf(d.dayStart, pw)) + 3, b = Math.min(pw, v.xOf(d.dayStart + DAY_MS, pw)), text = t('{share} with no group', { share: `${Math.round(d.unlabelled * 100)}%` }), w = ctx.measureText(text).width;
      if (b - a < w + 8) continue;
      ctx.globalAlpha = 0.85; ctx.fillStyle = p.panel; ctx.fillRect(a - 2, 1, w + 4, 11); ctx.globalAlpha = 1; ctx.fillStyle = p.muted; ctx.fillText(text, a, 2);
    }
    ctx.restore();
  }

  /** Today's blocks are provisional: said beside the last of them, with the snapshot's time, where the view has room after it; else given back for the header. */
  #todayNote(days: ReturnType<Positions['days']>, pw: number, zeroY: number, room: boolean): string | null {
    const today = days.find(d => d.provisional), last = today?.bars[today.bars.length - 1];
    if (!today || !last) return null;
    const { ctx, palette: p, view: v } = this, note = t('today: still open at the latest snapshot, {time} UTC', { time: utcClock(last.anchor.asOf) });
    if (!room) return note;
    ctx.save(); ctx.font = '10.5px ui-sans-serif, system-ui, sans-serif';
    // Two lines beside the last block (the words wrapped where the language puts its spaces), as wide as the longer.
    const measure = (line: string): number => ctx.measureText(line).width, lines = wrapText(measure, note, Math.max(120, measure(note) / 2 + 24), 2);
    const x = v.xOf(Math.min(last.end, Math.max(pageNow(), last.start)), pw) + 10, w = Math.max(...lines.map(measure)) + 16;
    if (x + w <= pw - 4 && x > 0 && lines.length <= 2) {
      ctx.strokeStyle = p.muted; ctx.globalAlpha = 0.9; ctx.setLineDash([3, 2]); ctx.lineWidth = 1; ctx.strokeRect(Math.round(x) + 0.5, Math.round(zeroY - 12) + 0.5, 10, 8); ctx.setLineDash([]);
      ctx.globalAlpha = 1; ctx.fillStyle = p.muted; ctx.textAlign = 'left'; ctx.textBaseline = 'middle';
      lines.forEach((line, i) => ctx.fillText(line, x + 16, zeroY + (lines.length === 1 ? -7.5 : i ? 7.5 : -7.5)));
      ctx.restore();
      return null;
    }
    ctx.restore();
    return note;
  }

  /**
   * The table (pane-table.ts) for the pinned block, else the one under the pointer (any pane's or the map's, the time being shared; past the newest
   * it reads the newest), else the newest in view; a moment with no block (a day without files) has dashes. Null where it does not fit.
   */
  #drawTable(days: ReturnType<Positions['days']>, pinned: BlockBar | null, now: number): TablePlace | null {
    const { ctx, palette: p, view: v } = this, hv = this.store.state.hover, prefs = this.positions.prefs.value;
    const inView = days.flatMap(d => d.bars).filter(b => b.start <= now && b.end > v.t0 && b.start < v.t1), last = inView[inView.length - 1];
    if (!last && !pinned) return null;
    const read = pinned ?? (hv && hv.t < now ? blockAt(inView, hv.t, now) : last ?? null), { heads, rows } = blockTable(read, p);
    const foot = read ? `${blockTime(read)}${pinned ? ` · ${t('pinned')}` : ''}` : t('no data');
    return this.#table.draw(ctx, p, { w: this.w, h: this.h, plotW: this.plotW, axisW: AXIS_W, pointing: this.pointer !== null, rest: !hv }, {
      heads, rows, minCols: 4, plateMin: 4, cardCols: 4, focus: -1, foot, briefRoom: true, restKey: `${this.store.state.marketId}|${prefs.group}`, ...blockLines(read),
    });
  }

  /** Sync the Groups button and open Groups panel (e.g. when entering or leaving replay). */
  syncGroups(): void { this.#syncGroupsButton(); }

  /** Show the Groups button to Plus members on BTC outside replay, refresh its unusual badge, and keep an open panel in sync. */
  #syncGroupsButton(): void {
    const pos = this.positions, flows = this.groupFlows;
    const show = flows !== null && pos.offered && pos.env.coin() === 'BTC' && !pos.env.replay() && !replaying();
    if (this.#groupsBtn.hidden === show) this.#groupsBtn.hidden = !show;
    if (!show) { this.#unusualRes = null; this.#groupsPanel?.close(); return; }
    const now = Date.now();
    if (pos.drawn || this.#inFlowView || this.#groupsPanel?.open) flows.ensureRecent(now, () => { this.invalidate(); this.#groupsPanel?.sync(); });
    const res = this.#unusualRes = flows.unusual(now, pos.prefs.value.groupsSplit);
    setText(this.#groupsBtn, groupsButtonText(res, inCoins()));
    this.#groupsPanel?.sync();
  }

  /**
   * What is lit: a block (the map's dots follow it), a side of the table's, or nothing; and where no table says the block's figures (`told`), the
   * pop-up at the pointer for a hovered one, the inspector for a pinned one.
   */
  #settle(active: BlockBar | null, side: 1 | -1 | 0 = 0, told = false): void {
    this.positions.setActive(active ? { from: active.start, to: active.end, ...(side ? { side } : {}) } : side ? { from: -Infinity, to: Infinity, side } : null);
    if (!told) this.#table.release(); // a row a finger lit goes with the table
    const pinned = active !== null && this.#pinned === active.start, pointer = this.pointer, plot = this.heat.plotRect();
    if (!active || told || pinned || !pointer) this.#card.hide(); else this.#card.show(blockCard(active), pointer.x, pointer.y);
    if (!active || told || !pinned || !plot) { this.#inspector.hide(); return; }
    const v = this.view, x = (time: number): number => plot.x + (time - v.t0) / (v.t1 - v.t0) * plot.w;
    const hist = entryHistogram(this.positions.sets(), this.positions.prefs.value.group, active.start, active.end);
    this.#inspector.show({ bar: active, lead: leadOf(active.long.open, active.short.open), hist, price: this.store.state.mark.price, unlabelled: active.unlabelled },
      x(active.start), x(active.end), plot, { top: this.root.getBoundingClientRect().top, canvas: this.canvas.getBoundingClientRect().top }, this.positions.palette);
  }
}
