/**
 * The +PnL positions' arithmetic, with no page: the bars of a 6-hour block for the chosen traders, the count scale of a view, the leading side
 * in words, which dots a view draws (culled to it, merged where they coincide) and how large (one fixed scale), and a block's entry prices as
 * a histogram. `positions-pane.ts` and `layer.ts` draw what this works out; `tests/app-positions.test.mts` holds it.
 */
import { t } from '../i18n.ts';
import { BALANCED_RATIO, ratioWords } from '../mirror.ts';
import { BLOCK_MS, DOT_GROUP, type Anchor, type PositionsDay, type PositionsDots, type SideCells } from './format.ts';

/** Whose positions are shown: HyperTracker's +PnL traders (first seen in a band of 8 to 11), the −PnL ones (12 to 15), or everyone. */
export type PositionsGroup = 'profitable' | 'losing' | 'all';
export const POSITIONS_GROUPS: readonly PositionsGroup[] = ['profitable', 'losing', 'all'];
export const DEFAULT_GROUP: PositionsGroup = 'profitable';

/** One side of a block as the pane draws it: the outline (`seen`), the fill (`open`) and the fill's value at the anchor (`usd`). */
/** `late`: of `open`, those with no first sighting (Everyone's alone; in `seen` too). */
export interface SideBar { seen: number; open: number; usd: number; late?: number }
export interface BlockBar {
  start: number; end: number; day: string;
  /** Today's: still open at the latest snapshot, which moves (dashed and lighter). */
  provisional: boolean;
  long: SideBar; short: SideBar;
  /** Still open with no first sighting (both sides): counted in Everyone, in neither group. */
  unlabelled: number;
  anchor: Anchor;
}

/**
 * A day's blocks for `group`. The fill is `open`. The outline is `seen`, the first sightings in the block, open or not; under Everyone it adds
 * the positions still open that have no first sighting (`unlabelled`: seen open all the same, only not by the record), since the service
 * guarantees only `seen >= open - unlabelled` there. An outline is never drawn shorter than its fill.
 */
export function blockBars(day: PositionsDay, group: PositionsGroup, provisional: boolean): BlockBar[] {
  const side = (cells: SideCells): SideBar => {
    const c = cells[group];
    const seen = group === 'all' ? c.seen + c.unlabelled : c.seen;
    return { seen: Math.max(seen, c.open), open: c.open, usd: c.usd, ...(group === 'all' && c.unlabelled > 0 ? { late: c.unlabelled } : {}) };
  };
  return day.blocks.map(b => ({
    start: b.start, end: b.start + BLOCK_MS, day: day.day, provisional, long: side(b.long), short: side(b.short),
    unlabelled: b.long.all.unlabelled + b.short.all.unlabelled, anchor: day.anchor,
  }));
}

/**
 * Where a block's bar ends on screen: its end, or for today's (provisional) block the moment now (at least a minute after its start), as the
 * pane draws it.
 */
export const shownEnd = (b: Pick<BlockBar, 'start' | 'end' | 'provisional'>, now: number): number => b.provisional ? Math.min(b.end, Math.max(now, b.start + 60_000)) : b.end;
/**
 * The block of `bars` that `t` falls in, half-open ([start, end): a boundary belongs to the later block), today's clipped to its shown part
 * (`shownEnd`), or null: the one hit test of the pane's hover and click alike.
 */
export const blockAt = (bars: readonly BlockBar[], t: number, now = Infinity): BlockBar | null => bars.find(b => t >= b.start && t < shownEnd(b, now)) ?? null;

/** A count rounded up to a figure an axis can print (734 to 800, 1,210 to 1,500), at least 1. */
export function niceCeil(v: number): number {
  if (!(v > 1)) return 1;
  const e = 10 ** Math.floor(Math.log10(v));
  for (const m of [1, 1.5, 2, 2.5, 3, 4, 5, 6, 8, 10]) if (m * e >= v) return m * e;
  return 10 * e;
}

/** One count scale for the view (the brief: the longs' and the shorts' bars of every block in view on one scale): the largest outline among the blocks that touch [t0, t1), rounded up. */
export function countScale(bars: readonly BlockBar[], t0: number, t1: number): number {
  let max = 0;
  for (const b of bars) if (b.end > t0 && b.start < t1) max = Math.max(max, b.long.seen, b.short.seen, b.long.open, b.short.open);
  return niceCeil(max);
}

/** The share of a day's positions still open that have no first sighting (0 to 1): a day the record saw only in part says so. */
export function unlabelledShare(day: PositionsDay): number {
  let open = 0, unlabelled = 0;
  for (const b of day.blocks) { open += b.long.all.open + b.short.all.open; unlabelled += b.long.all.unlabelled + b.short.all.unlabelled; }
  return open > 0 ? unlabelled / open : 0;
}
/** From this share of a day's positions unlabelled, the pane says so beside the day. */
export const UNLABELLED_SAID = 0.2;

/**
 * Which side leads, by count, as the page's two-sided words say it (the leading side named, with how many times the other it is: "Longs
 * 1.42× the shorts"); about even within the Mirror's balance (`BALANCED_RATIO`); only one side where the other has none. `side` is 1 for the
 * longs (the buy colour: new longs buy), -1 for the shorts (the sell colour), 0 for neither.
 */
export interface Lead { side: 1 | -1 | 0; text: string }
export function leadOf(longs: number, shorts: number): Lead {
  const l = longs > 0 ? longs : 0, s = shorts > 0 ? shorts : 0;
  if (!l && !s) return { side: 0, text: t('None still open') };
  if (!s) return { side: 1, text: t('Only longs') };
  if (!l) return { side: -1, text: t('Only shorts') };
  if (Math.max(l, s) / Math.min(l, s) < BALANCED_RATIO) return { side: 0, text: t('Longs and shorts about even') };
  return l > s ? { side: 1, text: t('Longs {ratio} the shorts', { ratio: ratioWords(l, s) }) } : { side: -1, text: t('Shorts {ratio} the longs', { ratio: ratioWords(s, l) }) };
}

/**
 * How strongly a block's two sides are drawn, so the side that leads stands out (Karl, 2026-12-10, after the HyperTracker bot's hourly bars):
 * the leading side stronger and the other paler the more it leads, both alike where `leadOf` calls them about even, so the bars and the words
 * under the table never disagree. The same measure (still open, by count) and the bot's strengths (0.66 each when even, up to 0.95 and down to
 * 0.38), but full from a 2:1 split rather than the bot's 3:1: 6-hour blocks lean far less than its hours, and at 3:1 most blocks would
 * hardly differ (measured, Research_Findings.md).
 */
export const STRENGTH_EVEN = 0.66;
export const DOMINANCE_FULL_RATIO = 2;
export interface Strengths { long: number; short: number }
export function dominance(longs: number, shorts: number): Strengths {
  const lead = leadOf(longs, shorts).side;
  if (!lead) return { long: STRENGTH_EVEN, short: STRENGTH_EVEN };
  const l = Math.max(0, longs), s = Math.max(0, shorts), full = (DOMINANCE_FULL_RATIO - 1) / (DOMINANCE_FULL_RATIO + 1);
  const lean = Math.min(1, Math.abs(l - s) / (l + s) / full), strong = STRENGTH_EVEN + 0.29 * lean, weak = STRENGTH_EVEN - 0.28 * lean;
  return lead > 0 ? { long: strong, short: weak } : { long: weak, short: strong };
}

/** Whether a dot of group code `code` (`DOT_GROUP`) is one of `group`'s: Everyone takes every dot, the unlabelled and the other bands among them. */
export const dotShown = (code: number, group: PositionsGroup): boolean => group === 'all' ? code > 0 : code === DOT_GROUP[group];

/** The sizes offered for the smallest position shown. */
export const MIN_SIZES: readonly number[] = [10_000, 50_000, 100_000, 250_000, 500_000, 1_000_000, 5_000_000];
/** The dots of `d` worth at least `minUsd` each (at their day's snapshot), in the same order; `d` itself where that is all of them. */
export function dotsFrom(d: PositionsDots, minUsd: number): PositionsDots {
  if (!(minUsd > 0)) return d;
  let n = 0;
  for (let i = 0; i < d.n; i++) if (d.usd[i]! >= minUsd) n++;
  if (n === d.n) return d;
  const t = new Float64Array(n), price = new Float64Array(n), usd = new Float64Array(n), side = new Int8Array(n), group = new Uint8Array(n);
  for (let i = 0, k = 0; i < d.n; i++) {
    if (d.usd[i]! < minUsd) continue;
    t[k] = d.t[i]!; price[k] = d.price[i]!; usd[k] = d.usd[i]!; side[k] = d.side[i]!; group[k++] = d.group[i]!;
  }
  return { ...d, n, t, price, usd, side, group };
}

/** The first index of `arr` (its first `n` values, ascending) at or after `value`. */
export function lowerBound(arr: Float64Array, n: number, value: number): number {
  let lo = 0, hi = n;
  while (lo < hi) { const mid = (lo + hi) >>> 1; if (arr[mid]! < value) lo = mid + 1; else hi = mid; }
  return lo;
}

/** The plot a set of dots is placed on: its time and price span and its size in CSS pixels. */
export interface PlotMap { t0: number; t1: number; p0: number; p1: number; pw: number; ph: number }

/**
 * The size scale, the approved mock's and its legend's: a dot's radius in CSS px on a square-root scale of its value (its area in proportion
 * to dollars) from a floor of 3 px, so the many small positions stay visible as a soft cloud round the candles, to 20 px at $5M and up. Fixed:
 * never rescaled to what is in view, where one whale would shrink everything else to the floor.
 */
export const R_FLOOR = 3;
export const R_SPAN = 17;
export const R_FULL_USD = 5_000_000;
export const R_MAX = R_FLOOR + R_SPAN;
export const dotRadius = (usd: number): number => R_FLOOR + R_SPAN * Math.sqrt((usd > 0 ? Math.min(usd, R_FULL_USD) : 0) / R_FULL_USD);
/** The values the map's legend shows its sizes by (the mock's). */
export const SIZE_KEY: readonly number[] = [2_000, 200_000, 1_000_000];

/**
 * Dots as drawn, the largest first (the graphics card lays each dot over those before it, as the mock's canvas does, so the small stay on top):
 * each one position or, merged for speed alone, the positions of one side and one size step that fall on one pixel (`count` of them, which
 * deepens the dot as that many would). A size is one position's value, so merging never adds values up into a larger dot.
 */
export interface Placed { n: number; x: Float32Array; y: Float32Array; r: Float32Array; side: Int8Array; count: Uint32Array }
/** Above this many dots in view (a week of +PnL ones and more), those that coincide are merged: one pixel, one side, one step of size. */
export const MERGE_ABOVE = 10_000;
/** The size steps: a pixel of radius each, from the floor (0) to the full size (`R_SPAN`). */
const stepOf = (r: number): number => Math.min(R_SPAN, Math.max(0, Math.floor(r - R_FLOOR)));

/**
 * The dots of `sets` a plot draws: those of `group` whose time lies inside the plot widened by `margin` pixels each side (found by binary
 * search in each set's time order, so a long history costs only what is in view) and, within `from` to `to` when given (a block), whose price
 * lies inside the plot widened the same way, of one `side` alone when given and `only` those asked for (a day's dots and a dot's place in them); each at its place and size (`dotRadius`). Past `mergeAbove` of them, those of one side and size
 * step on one pixel are merged (at their mean place, the step's largest size, and their count), found with a table of the dots' keys.
 */
export function placeDots(sets: readonly PositionsDots[], m: PlotMap, o: { margin: number; group: PositionsGroup; from?: number; to?: number; side?: 1 | -1; only?: (dots: PositionsDots, i: number) => boolean; mergeAbove?: number }): Placed {
  const spanT = m.t1 - m.t0, spanP = m.p1 - m.p0;
  if (!(spanT > 0) || !(spanP > 0) || !(m.pw > 0) || !(m.ph > 0)) return placed(0);
  const margin = Math.max(0, o.margin);
  const tFrom = Math.max(m.t0 - margin / m.pw * spanT, o.from ?? -Infinity), tTo = Math.min(m.t1 + margin / m.pw * spanT, o.to ?? Infinity);
  let room = 0;
  const spans = sets.map(d => { const lo = lowerBound(d.t, d.n, tFrom), hi = Math.max(lo, lowerBound(d.t, d.n, tTo)); room += hi - lo; return [lo, hi] as const; });
  const out = placed(room), { x, y, r, side, count } = out;
  let n = 0;
  sets.forEach((d, s) => {
    for (let i = spans[s]![0], end = spans[s]![1]; i < end; i++) {
      if (!dotShown(d.group[i]!, o.group) || (o.side !== undefined && d.side[i]! > 0 !== o.side > 0) || (o.only && !o.only(d, i))) continue;
      const py = (1 - (d.price[i]! - m.p0) / spanP) * m.ph;
      if (!(py >= -margin && py <= m.ph + margin)) continue;
      x[n] = (d.t[i]! - m.t0) / spanT * m.pw; y[n] = py; r[n] = dotRadius(d.usd[i]!); side[n] = d.side[i]! > 0 ? 1 : -1; count[n] = 1;
      n++;
    }
  });
  if (n > (o.mergeAbove ?? MERGE_ABOVE)) {
    // Each dot's key (its pixel, side and size step) in a table twice its size, open addressing; a dot whose key is held joins that dot, the
    // others move down into place. Its sums of places are divided at the end.
    const cols = Math.ceil(m.pw + 2 * margin) + 2, bits = Math.ceil(Math.log2(2 * n + 2)), keys = new Int32Array(1 << bits).fill(-1), at = new Int32Array(1 << bits);
    let kept = 0;
    for (let i = 0; i < n; i++) {
      const key = ((Math.floor(y[i]! + margin) * cols + Math.floor(x[i]! + margin)) * 2 + (side[i]! > 0 ? 0 : 1)) * (R_SPAN + 1) + stepOf(r[i]!);
      let h = Math.imul(key, 0x9e3779b1) >>> (32 - bits);
      while (keys[h] !== -1 && keys[h] !== key) h = (h + 1) & ((1 << bits) - 1);
      if (keys[h] === -1) { keys[h] = key; at[h] = kept; x[kept] = x[i]!; y[kept] = y[i]!; r[kept] = r[i]!; side[kept] = side[i]!; count[kept] = 1; kept++; continue; }
      const j = at[h]!;
      x[j] += x[i]!; y[j] += y[i]!; count[j]++;
      if (r[i]! > r[j]!) r[j] = r[i]!;
    }
    for (let j = 0; j < kept; j++) if (count[j]! > 1) { x[j] /= count[j]!; y[j] /= count[j]!; }
    n = kept;
  }
  // The largest first: the size steps counted, then each dot put in its step's place (a counting sort; within a step, time order is kept).
  const inStep = new Uint32Array(R_SPAN + 2);
  for (let i = 0; i < n; i++) inStep[stepOf(r[i]!) + 1]!++;
  for (let k = R_SPAN, next = 0; k >= 0; k--) { const c = inStep[k + 1]!; inStep[k + 1] = next; next += c; }
  const sorted = placed(n);
  for (let i = 0; i < n; i++) {
    const j = inStep[stepOf(r[i]!) + 1]!++;
    sorted.x[j] = x[i]!; sorted.y[j] = y[i]!; sorted.r[j] = r[i]!; sorted.side[j] = side[i]!; sorted.count[j] = count[i]!;
  }
  return sorted;
}
/** Dots named one by one, as `placeDots` places them, in the order given (the largest first): what the Range panel lights one after another. */
export function placePicked(items: readonly { dots: PositionsDots; i: number }[], m: PlotMap, margin: number): Placed {
  const spanT = m.t1 - m.t0, spanP = m.p1 - m.p0;
  if (!(spanT > 0) || !(spanP > 0) || !(m.pw > 0) || !(m.ph > 0)) return placed(0);
  const out = { ...placed(items.length), n: 0 };
  for (const { dots: d, i } of items) {
    const x = (d.t[i]! - m.t0) / spanT * m.pw, y = (1 - (d.price[i]! - m.p0) / spanP) * m.ph, n = out.n;
    if (!(x >= -margin && x <= m.pw + margin && y >= -margin && y <= m.ph + margin)) continue;
    out.x[n] = x; out.y[n] = y; out.r[n] = dotRadius(d.usd[i]!); out.side[n] = d.side[i]! > 0 ? 1 : -1; out.count[n] = 1; out.n++;
  }
  return out;
}
const placed = (n: number): Placed => ({ n, x: new Float32Array(n), y: new Float32Array(n), r: new Float32Array(n), side: new Int8Array(n), count: new Uint32Array(n) });

/** The dots of one block as a histogram of entry prices: `bins` rows from `lo` to `hi`, the longs' and the shorts' counts in each. */
export interface Histogram { lo: number; hi: number; longs: number[]; shorts: number[]; max: number; n: number }
/**
 * The entry prices of `group`'s dots opened within [from, to): the range from the 2nd to the 98th percentile (a stray entry far off does not
 * squeeze the rest into one row), padded a little, in `bins` rows; null without a dot.
 */
export function entryHistogram(sets: readonly PositionsDots[], group: PositionsGroup, from: number, to: number, bins = 13): Histogram | null {
  const prices: number[] = [], sides: number[] = [];
  for (const d of sets) for (let i = lowerBound(d.t, d.n, from); i < d.n && d.t[i]! < to; i++) if (dotShown(d.group[i]!, group)) { prices.push(d.price[i]!); sides.push(d.side[i]!); }
  if (!prices.length) return null;
  const sorted = [...prices].sort((a, b) => a - b);
  const q = (f: number): number => sorted[Math.min(sorted.length - 1, Math.max(0, Math.round(f * (sorted.length - 1))))]!;
  let lo = q(0.02), hi = q(0.98);
  const pad = Math.max((hi - lo) * 0.06, (lo + hi) / 2 * 0.0003);
  lo -= pad; hi += pad;
  const longs = new Array<number>(bins).fill(0), shorts = new Array<number>(bins).fill(0), step = (hi - lo) / bins;
  prices.forEach((p, i) => {
    const b = Math.floor((p - lo) / step);
    if (b < 0 || b >= bins) return;
    (sides[i]! > 0 ? longs : shorts)[b]!++;
  });
  return { lo, hi, longs, shorts, max: Math.max(1, ...longs, ...shorts), n: prices.length };
}
