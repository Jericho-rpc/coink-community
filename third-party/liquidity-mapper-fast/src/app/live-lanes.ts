/**
 * Market orders by group as lanes (Karl, 2026-12-09; the pure part of the Positions pane's Market orders view). Every lane is a group of
 * Hyperliquid BTC takers read from the same minute rows (live-flows.ts), on one shared scale:
 *
 * - Three lanes by default, +PnL (all-time profit bands 0-3), −PnL (bands 4-7) and Everyone, and a muted fourth below a hairline, the takers
 *   in no band (`pnlOther`, with `makers` folded in when the recorder fills it: then it is "No group", never "Unlabelled"). So
 *   +PnL + −PnL + Unlabelled = Everyone, cell by cell.
 * - All 8: the eight bands of one split (all-time profit or account size) and that split's own takers in no band.
 *
 * The bars are as fine as the zoom allows, whatever the chart's candles (`flowStep`): 1, 5, 15 minutes, 1 or 4 hours or a day, the finest
 * whose bar is at least `FLOW_BAR_MIN_PX` wide, kept with slack so a zoom never flaps between two, and minute steps only while the view
 * touches no more day files than the reader keeps. The step is a function of the view's span and width alone, never of where it stands.
 *
 * A bar adds whole rows together before any lane is taken from it (`sumSlot`): USD as recorded, coins as each row's USD over its own price,
 * so the lanes, the table, the hover and the Range summary all read the same sums.
 */
import { UNUSUAL_TIMES, flowBandOrder, type FlowSplit, type UnusualBand, type UnusualResult } from './group-flows.ts';
import { hlName } from './hl-sides.ts';
import { t } from './i18n.ts';
import { anomalies, type HighlightOptions } from './anomaly.ts';
import { cellBought, cellOfGroup, cellSold, mergeLiveRowsForTf, type LiveCell, type LiveFlowDataView, type LiveFlowPick, type LiveFlowRow } from './live-flows.ts';

const MIN = 60_000;
const HOUR = 3_600_000;
const DAY = 86_400_000;

/** The bar sizes, finest first. */
export const FLOW_STEPS: readonly number[] = Object.freeze([MIN, 5 * MIN, 15 * MIN, HOUR, 4 * HOUR, DAY]);
/** The narrowest bar the rule picks (CSS px). */
export const FLOW_BAR_MIN_PX = 3;
/** How far a step held may stray before it is given up: kept down to 75 % of the narrowest bar, a finer one taken only from 125 %. */
export const FLOW_STEP_SLACK = 0.25;
/** The same for the day bound: minute steps are taken again only once the span is 10 % inside it. */
export const FLOW_DAY_SLACK = 0.1;
/** A bar recorded for less than this share of its time is hatched over its lanes. */
export const FLOW_SHORT_SHARE = 0.95;
/** The newest minutes the live figure adds up. */
export const FLOW_LIVE_MINUTES = 5;

/** The longest span (ms) minute steps may show when the reader keeps `days` day files: a span of n days touches at most n + 1 of them. */
export const flowMinuteSpan = (days: number): number => Math.max(1, days - 1) * DAY;

/**
 * The bar size for a view `spanMs` wide drawn over `plotW` px, given the step drawn before (`prev`, null at first) and how many day files the
 * reader keeps (`days`): the smallest step whose bar is at least `FLOW_BAR_MIN_PX`, keeping `prev` while it is within the slack, and minute
 * steps only while the span is within `flowMinuteSpan(days)`. It reads no position, so a pan never changes it; asked again with its own answer
 * it gives the same; a zoom out never makes it finer.
 */
export function flowStep(spanMs: number, plotW: number, prev: number | null, days: number): number {
  const held = prev !== null && FLOW_STEPS.includes(prev) ? prev : null;
  if (!(spanMs > 0) || !(plotW > 0)) return held ?? HOUR;
  const px = plotW / spanMs;
  const bound = flowMinuteSpan(days);
  // Minute steps: while one is drawn, up to the bound; otherwise only once the span is inside it by the slack.
  const minutesOk = spanMs <= (held !== null && held < HOUR ? bound : bound * (1 - FLOW_DAY_SLACK));
  const allowed = (s: number): boolean => s >= HOUR || minutesOk;
  const smallest = (from: number, minPx: number): number => {
    for (const s of FLOW_STEPS) if (s >= from && allowed(s) && s * px >= minPx) return s;
    return DAY;
  };
  if (held === null || !allowed(held)) return smallest(0, FLOW_BAR_MIN_PX);
  if (held * px < FLOW_BAR_MIN_PX * (1 - FLOW_STEP_SLACK)) return smallest(held + 1, FLOW_BAR_MIN_PX);
  const i = FLOW_STEPS.indexOf(held), finer = i > 0 ? FLOW_STEPS[i - 1]! : null;
  if (finer !== null && allowed(finer) && finer * px >= FLOW_BAR_MIN_PX * (1 + FLOW_STEP_SLACK)) return smallest(0, FLOW_BAR_MIN_PX * (1 + FLOW_STEP_SLACK));
  return held;
}

/** A step's short name: 1m, 5m, 15m, 1h, 4h, 1d. */
export function flowStepName(ms: number): string {
  return ms >= DAY ? `${Math.round(ms / DAY)}d` : ms >= HOUR ? `${Math.round(ms / HOUR)}h` : `${Math.round(ms / MIN)}m`;
}

/* ----------------------------------------------------------------- lanes -- */

export type FlowLaneId = 'plus' | 'minus' | 'all' | 'other' | `${FlowSplit}:${number}`;

/** One lane: the group it reads, its name, and whether it is the muted lane of takers in no band (set apart by a hairline). */
export interface FlowLane { id: FlowLaneId; pick: LiveFlowPick; name: string; muted: boolean }

/** Whether any of the rows has its `makers` filled (then the takers in no band are not all unlabelled ones). */
export const makersSeen = (rows: readonly LiveFlowRow[]): boolean => rows.some(r => r.makers !== null);

/** The name of the lane of takers in no band: Unlabelled while the recorder leaves `makers` empty, else No group. */
export const otherName = (makers: boolean): string => makers ? t('No group') : t('Unlabelled');

/**
 * The lanes, top to bottom: +PnL, −PnL and Everyone, then the takers in no band (`pnlOther`); or, for All 8, the eight bands of `split` in the
 * Groups panel's order, then that split's takers in no band.
 */
export function flowLanes(all8: boolean, split: FlowSplit, makers: boolean): FlowLane[] {
  if (!all8) {
    return [
      { id: 'plus', pick: { kind: 'preset', group: 'profitable' }, name: t('+PnL'), muted: false },
      { id: 'minus', pick: { kind: 'preset', group: 'losing' }, name: t('−PnL'), muted: false },
      { id: 'all', pick: { kind: 'preset', group: 'all' }, name: t('Everyone'), muted: false },
      { id: 'other', pick: { kind: 'other', split: 'pnl' }, name: otherName(makers), muted: true },
    ];
  }
  return [
    ...flowBandOrder(split).map(b => ({ id: `${split}:${b.index}` as const, pick: { kind: 'band', split, key: b.key, index: b.index } as LiveFlowPick, name: hlName(b.key), muted: false })),
    { id: 'other', pick: { kind: 'other', split }, name: otherName(makers), muted: true },
  ];
}

/** The split whose bands the table lists: the profit bands under the three lanes (their rows add up to them), the All 8 split otherwise. */
/** A band's index (0 to 7, the files' order) from its key (`pnl8`…`pnl15`, `size16`, `size1`…`size7`), or -1 for anything else. */
export function bandIndex(key: string): number {
  const at = flowBandOrder(key.startsWith('pnl') ? 'pnl' : 'size').find(b => b.key === key);
  return at ? at.index : -1;
}

export const flowTableSplit = (all8: boolean, split: FlowSplit): FlowSplit => all8 ? split : 'pnl';

/**
 * The lanes that carry Groups' finding over the last 24 hours (`unusual` in group-flows.ts, worked out for `split`), for the groups at
 * `UNUSUAL_TIMES` or more of their usual 24 hours: under All 8 each such group on its own lane; under the four lanes only the one that stands out
 * most, `named`, on the lane it is part of (+PnL or −PnL for a group by profit, Everyone for one by account size), never its figure stamped on
 * that lane as if the lane had moved so. Nothing where Groups has no verdict (no history, data too old or too thin), nor for a group that bought
 * exactly as much as it sold.
 */
export function unusualLaneBands(res: UnusualResult | null, lanes: readonly FlowLane[], split: FlowSplit): Map<FlowLaneId, { band: UnusualBand; named: boolean }> {
  const out = new Map<FlowLaneId, { band: UnusualBand; named: boolean }>();
  if (!res || res.status !== 'ok') return out;
  const stands = (b: UnusualBand): boolean => b.times !== null && b.times >= UNUSUAL_TIMES && b.net !== 0;
  if (lanes.some(l => l.pick.kind === 'band')) {
    for (const lane of lanes) {
      if (lane.pick.kind !== 'band' || lane.pick.split !== split) continue;
      const key = lane.pick.key, band = res.bands.find(b => b.key === key);
      if (band && stands(band)) out.set(lane.id, { band, named: false });
    }
    return out;
  }
  const lead = res.lead;
  if (!lead || !stands(lead)) return out;
  const id: FlowLaneId = split === 'pnl' ? (bandIndex(lead.key) < 4 ? 'plus' : 'minus') : 'all';
  if (lanes.some(l => l.id === id)) out.set(id, { band: lead, named: true });
  return out;
}

/* ----------------------------------------------------------------- slots -- */

const addInto = (acc: number[], c: LiveCell, k = 1): void => {
  acc[0]! += c[0] * k; acc[1]! += c[1] * k; acc[2]! += c[2] * k; acc[3]! += c[3] * k; acc[4]! += c[4] * k; acc[5]! += c[5] * k;
};
const zeros = (): number[] => [0, 0, 0, 0, 0, 0];
const asCell = (a: readonly number[]): LiveCell => [a[0]!, a[1]!, a[2]!, a[3]!, a[4]!, a[5]!];

/**
 * Whole rows added together as one row (`t` the bar's start, `price` 0, `coverMs` their sum): in USD as recorded (`k` = 1), or in coins with
 * each row's USD over its own price (a row with no price adds nothing to the coins). `makers` stays null only while every row's is.
 */
export function sumRows(t0: number, rows: readonly LiveFlowRow[], coins: boolean): LiveFlowRow {
  const all = zeros(), pnlOther = zeros(), sizeOther = zeros();
  const pnl = Array.from({ length: 8 }, zeros), size = Array.from({ length: 8 }, zeros);
  let makers: number[] | null = null, coverMs = 0;
  for (const r of rows) {
    coverMs += r.coverMs;
    const k = coins ? (r.price > 0 ? 1 / r.price : 0) : 1;
    if (k === 0) continue;
    addInto(all, r.all, k); addInto(pnlOther, r.pnlOther, k); addInto(sizeOther, r.sizeOther, k);
    for (let i = 0; i < 8; i++) { addInto(pnl[i]!, r.pnl[i]!, k); addInto(size[i]!, r.size[i]!, k); }
    if (r.makers) addInto(makers ??= zeros(), r.makers, k);
  }
  if (makers === null && rows.some(r => r.makers !== null)) makers = zeros();
  return { t: t0, coverMs, price: 0, all: asCell(all), pnl: pnl.map(asCell), pnlOther: asCell(pnlOther), size: size.map(asCell), sizeOther: asCell(sizeOther), makers: makers ? asCell(makers) : null };
}

/** One drawn bar: whole rows added together, in USD and in coins, with the time recorded in it. */
export interface FlowSlot {
  t: number;
  ms: number;
  /** Time recorded in the bar (the rows' `coverMs` added, at most the bar's length). */
  coverMs: number;
  rows: number;
  usd: LiveFlowRow;
  coin: LiveFlowRow;
}

export function sumSlot(t0: number, ms: number, rows: readonly LiveFlowRow[]): FlowSlot {
  const usd = sumRows(t0, rows, false), coin = sumRows(t0, rows, true);
  return { t: t0, ms, coverMs: Math.min(ms, usd.coverMs), rows: rows.length, usd, coin };
}

/** First index of `rows` (sorted by `t`) at or after `t`. */
export function rowIndexAt(rows: readonly { t: number }[], t: number): number {
  let lo = 0, hi = rows.length;
  while (lo < hi) { const mid = (lo + hi) >>> 1; if (rows[mid]!.t < t) lo = mid + 1; else hi = mid; }
  return lo;
}

/** The bars of step `ms` starting in `[from, to)` (both on the step), from rows sorted by `t`; a bar with no row is left out. */
export function buildSlots(rows: readonly LiveFlowRow[], ms: number, from: number, to: number): FlowSlot[] {
  const out: FlowSlot[] = [];
  let i = rowIndexAt(rows, from);
  while (i < rows.length && rows[i]!.t < to) {
    const start = Math.floor(rows[i]!.t / ms) * ms, end = start + ms;
    let j = i;
    while (j < rows.length && rows[j]!.t < end) j++;
    out.push(sumSlot(start, ms, rows.slice(i, j)));
    i = j;
  }
  return out;
}

/** A bar's figures for one lane, in the units asked: what was bought and sold at market, the net, and the six parts. */
export interface LaneFigures { bought: number; sold: number; net: number; cell: LiveCell }

export function laneFigures(slot: FlowSlot, lane: Pick<FlowLane, 'pick'>, coins: boolean): LaneFigures {
  const cell = cellOfGroup(coins ? slot.coin : slot.usd, lane.pick);
  const bought = cellBought(cell), sold = cellSold(cell);
  return { bought, sold, net: bought - sold, cell };
}

/** The share of a bar's market orders (bought and sold) made by takers in a band of `split`; null where nothing traded. */
export function labelledShare(slot: FlowSlot, split: FlowSplit): number | null {
  const all = slot.usd.all, other = cellOfGroup(slot.usd, { kind: 'other', split });
  const total = cellBought(all) + cellSold(all);
  return total > 0 ? Math.max(0, Math.min(1, 1 - (cellBought(other) + cellSold(other)) / total)) : null;
}

/** What `FlowSlotCache.get` is asked: the reader's versions, the step, a replay's moment and the bars wanted (`from`, `to` on the step). */
export interface SlotQuery {
  historyVersion: number;
  tailVersion: number;
  tailChangedFrom: number;
  step: number;
  replayAt: number | null;
  from: number;
  to: number;
}

/** The most bars the cache keeps before letting go of those far from the ones asked. */
export const SLOT_CACHE_MAX = 6_000;

/**
 * The bars, kept by their start while the files and the step stay: a pan builds only the bars it uncovers, a tail tick only the bars from the
 * first minute it changed (closed bars keep their objects), anything else (another day file, step or replay moment) builds afresh.
 */
export class FlowSlotCache {
  #key = '';
  #tailVersion = -1;
  #rows: LiveFlowRow[] = [];
  readonly #slots = new Map<number, FlowSlot | null>();
  #built = 0;

  /** The bars built by the last `get` (0 when every bar asked was kept). */
  get lastBuilt(): number { return this.#built; }
  /** The merged rows behind the bars (minutes, or minutes and hours for steps of an hour and up). */
  get rows(): readonly LiveFlowRow[] { return this.#rows; }
  clear(): void { this.#key = ''; this.#tailVersion = -1; this.#rows = []; this.#slots.clear(); this.#built = 0; }

  get(q: SlotQuery, data: () => LiveFlowDataView): FlowSlot[] {
    const key = `${q.historyVersion}|${q.step}|${q.replayAt ?? ''}`;
    if (key !== this.#key) {
      this.#key = key; this.#tailVersion = q.tailVersion; this.#slots.clear();
      this.#rows = mergeLiveRowsForTf(data(), q.step, q.replayAt);
    } else if (q.tailVersion !== this.#tailVersion) {
      const tick = q.replayAt === null && q.tailVersion === this.#tailVersion + 1;
      this.#tailVersion = q.tailVersion;
      this.#rows = mergeLiveRowsForTf(data(), q.step, q.replayAt);
      if (!tick) this.#slots.clear();
      else if (Number.isFinite(q.tailChangedFrom)) for (const t0 of [...this.#slots.keys()]) if (t0 + q.step > q.tailChangedFrom) this.#slots.delete(t0);
    }
    this.#built = 0;
    const out: FlowSlot[] = [];
    const rows = this.#rows;
    for (let t0 = q.from; t0 < q.to; t0 += q.step) {
      let slot = this.#slots.get(t0);
      if (slot === undefined) {
        const i = rowIndexAt(rows, t0);
        let j = i;
        while (j < rows.length && rows[j]!.t < t0 + q.step) j++;
        slot = j > i ? sumSlot(t0, q.step, rows.slice(i, j)) : null;
        this.#slots.set(t0, slot);
        this.#built++;
      }
      if (slot) out.push(slot);
    }
    if (this.#slots.size > SLOT_CACHE_MAX) {
      const span = q.to - q.from;
      for (const t0 of [...this.#slots.keys()]) if (t0 < q.from - span || t0 >= q.to + span) this.#slots.delete(t0);
    }
    return out;
  }
}

/* -------------------------------------------------------------- coverage -- */

/**
 * What a bar's time slot is, for drawing:
 * - `before`: before recording began (nothing is drawn; the pane says since when).
 * - `pending`: after the moment the files held speak to (`edge`), or in a file not read yet or that failed (`known` false): not known, never
 *   hatched.
 * - `missing`: inside the recording and the files, with nothing recorded: hatched strongly.
 * - `short`: recorded for less than `FLOW_SHORT_SHARE` of the time it could have been: hatched faintly.
 * - `whole`: recorded throughout.
 * `dashed` marks a bar under way (it holds `edge`) or the first recorded one (it holds `since`): drawn with a dashed outline.
 */
export type SlotState = 'before' | 'pending' | 'missing' | 'short' | 'whole';
export interface SlotCover { state: SlotState; dashed: boolean; expectMs: number; share: number }

export function slotCover(t0: number, ms: number, coverMs: number, since: number | null, edge: number, known = true): SlotCover {
  const end = t0 + ms;
  if (since !== null && end <= since) return { state: 'before', dashed: false, expectMs: 0, share: 0 };
  if (t0 >= edge) return { state: 'pending', dashed: false, expectMs: 0, share: 0 };
  const from = since !== null ? Math.max(t0, since) : t0, to = Math.min(end, edge);
  const expectMs = Math.max(0, to - from);
  const dashed = edge < end || (since !== null && since > t0);
  if (!(expectMs > 0)) return { state: 'pending', dashed, expectMs: 0, share: 0 };
  const share = Math.max(0, Math.min(1, coverMs / expectMs));
  const state: SlotState = coverMs <= 0 ? 'missing' : share < FLOW_SHORT_SHARE ? 'short' : 'whole';
  // A file not read yet (or one that failed) holds no rows: that time is not known, never "not recorded".
  if (!known && state !== 'whole') return { state: 'pending', dashed, expectMs, share };
  return { state, dashed, expectMs, share };
}

/**
 * The moment held files speak to: in a replay the moment shown; live, the tail's `at`, else the end of the newest row held (`newestEnd`), never
 * past `now`.
 */
export function flowEdge(newestEnd: number | null, tailAt: number | null, now: number, replayAt: number | null): number {
  if (replayAt !== null) return replayAt;
  const edge = Math.max(tailAt ?? -Infinity, newestEnd ?? -Infinity);
  return Number.isFinite(edge) ? Math.min(now, edge) : now;
}

/* ------------------------------------------------------------- the scale -- */

/** Where each lane sits in a pane `h` tall from `top`: its band, its zero line (the middle) and the half-height a bar may take. */
export interface LaneBox { y0: number; y1: number; mid: number; half: number; rule: boolean }

/** Equal lanes from `top` to the foot, a hairline's room (`rule`) above the first muted lane after an unmuted one. */
export function laneBoxes(h: number, top: number, lanes: readonly Pick<FlowLane, 'muted'>[]): LaneBox[] {
  const n = lanes.length;
  if (!n) return [];
  const ruleAt = lanes.findIndex((l, i) => l.muted && i > 0 && !lanes[i - 1]!.muted);
  const room = Math.max(n * 6, h - top - (ruleAt > 0 ? 3 : 0));
  const each = room / n;
  const out: LaneBox[] = [];
  let y = top;
  for (let i = 0; i < n; i++) {
    const rule = i === ruleAt;
    if (rule) y += 3;
    const y0 = y, y1 = y + each, mid = Math.round((y0 + y1) / 2) + 0.5;
    out.push({ y0, y1, mid, half: Math.max(2, each / 2 - 2), rule });
    y = y1;
  }
  return out;
}

/* ------------------------------------------------------------ Highlights -- */

/**
 * The first bar Highlights may judge at bar size `step`: the one whose whole baseline, the `length` bars before it, lies inside the record, as
 * on every pane (Karl, 2026-12-10: the lanes waited seven days whatever the bar size, so the first days recorded lit nothing; at the default 72
 * bars that is 72 minutes of one-minute bars, 18 hours of fifteen-minute bars, 3 days of hours). Never while the record's start is not known.
 */
export const flowAccentFrom = (since: number | null, step: number, length: number): number => since === null ? Infinity : since + length * step;

/**
 * The bars of one lane that stand out from those before them (the page's Highlights rule on the net's size, whatever the side), judged only from
 * `flowAccentFrom(since, step, opts.length)` (`step` the bars' own size): before it nothing is unusual. A bar recorded in part, or under way, is no baseline and is not judged.
 * Each lit bar's start maps to how far its net's size stands above the baseline's mean, in standard deviations, from the same pass that lit it
 * (0 where the baseline is flat: every bar before it the same size).
 */
export function unusualSlots(slots: readonly FlowSlot[], value: (s: FlowSlot) => number, judged: (s: FlowSlot) => boolean, since: number | null, opts: Pick<HighlightOptions, 'length' | 'mult'>): Map<number, number> {
  const from = flowAccentFrom(since, slots[0]?.ms ?? Infinity, opts.length);
  const out = new Map<number, number>();
  if (!slots.some(s => s.t >= from)) return out;
  const { threshold, sigma } = anomalies(slots.map(s => judged(s) ? Math.abs(value(s)) : NaN), opts);
  slots.forEach((s, i) => { if (s.t >= from && judged(s) && Math.abs(value(s)) > threshold[i]!) out.set(s.t, Number.isFinite(sigma[i]) ? sigma[i]! : 0); });
  return out;
}

/* ---------------------------------------------------------- live figure -- */

/** A lane's newest minutes: the net of its live window (the minute under way and the whole minutes before it), with how much of it was recorded. */
export interface LiveFigure {
  /** Start of the first minute counted and the moment the files speak to. */
  from: number;
  at: number;
  net: number;
  /** Recorded time in the window and the time it spans (≈ where short). */
  coverMs: number;
  expectMs: number;
}

/**
 * The live figures for `lanes` from the newest minute rows (sorted), as of `at` (the tail's moment): the minute holding `at` and the
 * `minutes - 1` before it. Null where no minute of the window is held.
 */
export function liveFigures(rows: readonly LiveFlowRow[], lanes: readonly Pick<FlowLane, 'pick'>[], at: number, coins: boolean, minutes = FLOW_LIVE_MINUTES): LiveFigure[] | null {
  const span = Math.max(1, Math.round(minutes)), cur = Math.floor(at / MIN) * MIN, from = cur - (span - 1) * MIN;
  const i0 = rowIndexAt(rows, from), win: LiveFlowRow[] = [];
  for (let i = i0; i < rows.length && rows[i]!.t <= cur; i++) win.push(rows[i]!);
  if (!win.length) return null;
  const all = sumSlot(from, span * MIN, win);
  const expectMs = Math.max(1_000, at - from); // at least a second: a window of the minute under way just begun expects little of it
  return lanes.map(l => ({ from, at, net: laneFigures(all, l, coins).net, coverMs: Math.min(expectMs, all.usd.coverMs), expectMs }));
}

/** Whole minutes recorded of the live window, for "3 of 5 min" (rounded down, at least 0). */
export const liveMinutesRecorded = (f: Pick<LiveFigure, 'coverMs'>): number => Math.max(0, Math.floor(f.coverMs / MIN + 1e-9));

/* ------------------------------------------------------ the sum identity -- */

/** Cell-by-cell difference between Everyone and the sum of `parts` (0 where the identity holds); for tests and the page's own check. */
export function sumGap(row: LiveFlowRow, parts: readonly LiveFlowPick[]): number {
  const acc = zeros();
  for (const p of parts) addInto(acc, cellOfGroup(row, p));
  let worst = 0;
  for (let i = 0; i < 6; i++) worst = Math.max(worst, Math.abs(acc[i]! - row.all[i]!));
  return worst;
}

