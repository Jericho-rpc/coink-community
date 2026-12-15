import type { CandleRow } from './store.ts';

/**
 * The highest and the lowest price of the candles on screen, each with a tiny tag of its exact price beside its candle (Karl, 2026-12-01: "on
 * the high and low price points on the screen ... tiny tags that print out the exact price at the exact high point and low point"). Of what
 * the map draws: the candles (the longer ones made of them zoomed out), or the closes where the price is a line. A switch in the Chart type
 * menu (`state.extremeTags`, on by default). Pure, tested in tests/app-chart-extremes.test.mts; `HeatPane.#paintExtremes` draws them.
 */

/** A price and the start of the candle that reached it. */
export interface Extreme { t: number; price: number }

/** The first row whose candle could still be in [t0, ...): rows are in time order. */
function firstFrom(rows: readonly CandleRow[], t: number): number {
  let lo = 0, hi = rows.length;
  while (lo < hi) { const mid = (lo + hi) >>> 1; if (rows[mid]![0] < t) lo = mid + 1; else hi = mid; }
  return lo;
}

/**
 * The highest high and the lowest low of the candles `tf` long whose middle is in [t0, t1] (rows oldest first), each at the first candle that
 * reaches it; of the closes where `closes` (a line). None after `until` (a replay's moment). Null where no candle's middle is in view.
 */
export function viewExtremes(rows: readonly CandleRow[], tf: number, t0: number, t1: number, closes = false, until = Infinity): { high: Extreme; low: Extreme } | null {
  let high: Extreme | null = null, low: Extreme | null = null;
  for (let i = firstFrom(rows, t0 - tf); i < rows.length; i++) {
    const c = rows[i]!, mid = c[0] + tf / 2;
    if (mid > t1 || c[0] > until) break;
    if (mid < t0) continue;
    const h = closes ? c[4] : c[2], l = closes ? c[4] : c[3];
    if (!(h > 0) || !(l > 0) || !Number.isFinite(h) || !Number.isFinite(l)) continue;
    if (!high || h > high.price) high = { t: c[0], price: h };
    if (!low || l < low.price) low = { t: c[0], price: l };
  }
  return high && low ? { high, low } : null;
}

/** A tag's height and its leader's length, in CSS px. */
export const EXTREME_TAG_H = 14, EXTREME_LEAD = 8;

/**
 * Where a tag `w` wide goes for a price at (`x`, `y`) on a plot `pw` x `ph`: a short leader from `gap` px beside the candle, then the tag, to the
 * right where it fits inside the plot, else to the left; the tag kept inside the plot's height, the leader at the price itself. Null where the
 * price is above or below the plot (a price scale zoomed in past it).
 */
export function extremeTagPlace(x: number, y: number, w: number, pw: number, ph: number, gap: number): { from: number; to: number; left: number; top: number; y: number } | null {
  if (!Number.isFinite(x) || !Number.isFinite(y) || y < 0 || y > ph) return null;
  const right = x + gap + EXTREME_LEAD + w <= pw - 2, from = right ? x + gap : x - gap, to = right ? from + EXTREME_LEAD : from - EXTREME_LEAD;
  return { from, to, left: Math.max(1, right ? to : to - w), top: Math.max(1, Math.min(ph - EXTREME_TAG_H - 1, y - EXTREME_TAG_H / 2)), y };
}
