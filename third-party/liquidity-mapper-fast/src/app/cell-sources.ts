import { KEEP_ALWAYS } from '../shared/recorder.ts';
import { venueSlug } from './venues.ts';

/** Recorded or live columns for one instrument, flat: column `c` holds `counts[c]` bins starting where the previous one ended. */
export interface ColumnStore { step: number; times: Float64Array; counts: Uint32Array; bins: Int32Array; bid: Float32Array; ask: Float32Array }
/** What one instrument holds in a cell of the map: bid and ask USD, averaged over the cell's time as the raster does. */
export interface CellShare { id: string; bid: number; ask: number }

/**
 * How many of the markets counted had a book reaching a cell's price band (`reachInCell`): `lo` to `hi` over the cell's columns (one figure
 * where they agree), of `of` markets. `atLeast`: some market's recorded column may have had its far bins cut (`KEEP_ALWAYS`), so where it
 * does not reach the band it is not known whether its book did, or some market has no column at a moment others have; the count is then the
 * least it can be.
 */
export interface CellReach { lo: number; hi: number; of: number; atLeast: boolean }

/** The worker's answer for a cell: each market's share of it (only those with a positive amount), and how many markets' books reached it. */
export interface CellAnswer { items: CellShare[]; reach: CellReach | null }

/** One market's book in one column against a band: it reached it, it did not, or its far bins may have been cut and it is not known. */
export type Reach = 'reached' | 'not' | 'unknown';
const REACH_RANK: Record<Reach, number> = { not: 0, unknown: 1, reached: 2 };

/**
 * Bid and ask USD one instrument holds in the map cell [t0, t1) x [p0, p1): each bin that overlaps the price band counts for the share
 * of the bin inside it, each column for the share of the cell's time it covers. A column that starts at or after `cutoff` is skipped (the
 * live column stands in for it).
 */
export function shareInCell(store: ColumnStore, columnMs: number, t0: number, t1: number, p0: number, p1: number, cutoff = Infinity): { bid: number; ask: number } {
  const span = t1 - t0;
  let bid = 0, ask = 0, at = 0;
  for (let c = 0; c < store.times.length; c++) {
    const n = store.counts[c]!, t = store.times[c]!;
    const overlap = Math.min(t + columnMs, t1) - Math.max(t, t0);
    if (t < cutoff && overlap > 0) {
      const weight = overlap / span;
      for (let e = at; e < at + n; e++) {
        const lo = store.bins[e]! * store.step, inside = (Math.min(lo + store.step, p1) - Math.max(lo, p0)) / store.step;
        if (inside > 0) { bid += store.bid[e]! * inside * weight; ask += store.ask[e]! * inside * weight; }
      }
    }
    at += n;
  }
  return { bid, ask };
}

/**
 * Whether one instrument's book reached the band [p0, p1) in each of its columns overlapping [t0, t1) (the columns `shareInCell` reads, by the
 * same rule), into `into` by column start: a column's bins span from its lowest bid to its highest ask, so a band inside that span was reached
 * (with nothing resting there, maybe). A recorded column with `KEEP_ALWAYS` bins or more may have lost its far bins under the recorder's floor
 * (shared/recorder.ts `finish`), so a band beyond its span is not known; a column with fewer was never cut, and neither were the columns it was
 * merged from (a cut one keeps `KEEP_ALWAYS` bins at least). `cut` false: a live column, which keeps every bin.
 */
export function reachInCell(store: ColumnStore, columnMs: number, t0: number, t1: number, p0: number, p1: number, cutoff: number, cut: boolean, into: Map<number, Reach>): void {
  let at = 0;
  for (let c = 0; c < store.times.length; c++) {
    const n = store.counts[c]!, t = store.times[c]!;
    if (t < cutoff && Math.min(t + columnMs, t1) - Math.max(t, t0) > 0) {
      let lo = Infinity, hi = -Infinity;
      for (let e = at; e < at + n; e++) { const bin = store.bins[e]!; if (bin < lo) lo = bin; if (bin > hi) hi = bin; }
      const reach: Reach = n > 0 && lo * store.step < p1 && (hi + 1) * store.step > p0 ? 'reached' : cut && n >= KEEP_ALWAYS ? 'unknown' : 'not';
      const held = into.get(t);
      if (held === undefined || REACH_RANK[reach] > REACH_RANK[held]) into.set(t, reach);
    }
    at += n;
  }
}

/**
 * The markets' reach over a cell's columns (`reachInCell`, one map a market) as one count of `of` markets: the fewest and the most that
 * reached in any column some market was recorded in. A market with no column at a moment others have one (its feed down, not recorded yet)
 * is not known to have reached or not, as a cut column is: the count is then the least it can be (`atLeast`). Null where none was recorded.
 */
export function cellReach(markets: readonly ReadonlyMap<number, Reach>[], of: number): CellReach | null {
  const columns = new Map<number, { reached: number; unknown: number; seen: number }>();
  for (const m of markets) for (const [t, r] of m) {
    const c = columns.get(t) ?? { reached: 0, unknown: 0, seen: 0 };
    c.seen++;
    if (r === 'reached') c.reached++; else if (r === 'unknown') c.unknown++;
    columns.set(t, c);
  }
  if (!columns.size) return null;
  let lo = Infinity, hi = -Infinity, atLeast = false;
  for (const c of columns.values()) { lo = Math.min(lo, c.reached); hi = Math.max(hi, c.reached); if (c.unknown > 0 || c.seen < of) atLeast = true; }
  return { lo, hi, of, atLeast };
}

/**
 * The cell a question to the worker is about (Karl, 2026-12-10: the Source answer was kept under a count of the venues and read without asking
 * whose it was, so a venue switched on or off could show another cell's): the markets by name, sorted, the recorded column of `stepMs` holding
 * the moment `t` (cut at `until`, a replay's moment), and the band of prices [p0, p1), as one key. The column, not the picture's pixel, so a
 * picture drawn again with its bounds moved along in time (it is, at the live edge, every second or two) asks about the same cell. Null where the
 * column starts at or after `until`.
 */
export function cellKey(ids: readonly string[], t: number, stepMs: number, p0: number, p1: number, until = Infinity): { key: string; t0: number; t1: number; p0: number; p1: number } | null {
  const col = Math.floor(t / stepMs), t0 = col * stepMs, t1 = Math.min(t0 + stepMs, until);
  if (!(t1 > t0)) return null;
  return { key: `${[...ids].sort().join(',')}|${t0}|${t1}|${p0.toPrecision(12)}|${p1.toPrecision(12)}`, t0, t1, p0, p1 };
}

/**
 * One worker answer kept for one cell at a time: `read` gives the answer for the key asked, never another key's, and asks for it (again when
 * `gen`, the data's version, has moved on, keeping the one held for the same cell meanwhile, so the figures do not blink). A reply for a key no
 * longer wanted is dropped.
 */
export class CellSlot<A> {
  #held: { key: string; answer: A } | null = null;
  #wanted = '';
  #gen = Number.NaN;
  read(key: string, gen: number, ask: () => Promise<A>, done: () => void): A | null {
    if (this.#wanted !== key || this.#gen !== gen) {
      this.#wanted = key; this.#gen = gen;
      void ask().then(answer => { if (this.#wanted !== key) return; this.#held = { key, answer }; done(); });
    }
    return this.#held?.key === key ? this.#held.answer : null;
  }
  /** Forget what is held and asked (another coin). */
  clear(): void { this.#held = null; this.#wanted = ''; this.#gen = Number.NaN; }
}

/**
 * The venue behind the liquidity in a cell on `side`, as a short handle: "@binance-spot" when it is nearly all one venue (90 % or more),
 * otherwise the largest with its share and how many others share the cell ("@bybit 62% +2"). Empty when nothing is there.
 */
export function describeSources(shares: readonly CellShare[], side: 'bid' | 'ask'): string {
  const list = shares.map(item => ({ id: item.id, usd: item[side] })).filter(item => item.usd > 0).sort((a, b) => b.usd - a.usd);
  const total = list.reduce((sum, item) => sum + item.usd, 0), top = list[0];
  if (!top || !(total > 0)) return '';
  const share = top.usd / total;
  return `@${venueSlug(top.id)}${share >= 0.9 ? '' : ` ${Math.round(share * 100)}%${list.length > 1 ? ` +${list.length - 1}` : ''}`}`;
}
