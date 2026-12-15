/**
 * Book sides built by this codebase are strictly best-first by construction (merged into a sorted array or sorted once).
 * Recording that lets later messages skip re-verifying order and read price bounds off the ends instead of scanning
 * thousands of levels on every update. A side that is not recorded here is simply verified or scanned as before.
 */
const bestFirst = new WeakMap<object, boolean>();

/** Mark `rows` as strictly best-first: descending prices for bids, ascending for asks. Returns `rows`. */
export function markBestFirst<T extends object>(rows: T, descending: boolean): T { bestFirst.set(rows, descending); return rows; }

/** True when `rows` is recorded as strictly best-first in the given direction. */
export function isBestFirst(rows: object, descending: boolean): boolean { return bestFirst.get(rows) === descending; }

/** The recorded direction (true = descending), or undefined when `rows` is not known to be sorted. */
export function bestFirstDirection(rows: object): boolean | undefined { return bestFirst.get(rows); }

/**
 * A strictly best-first side with `updates` applied (price → amount; an amount of 0 or less deletes the level), cut at `limit` levels, as one
 * new array of its final length: each update's place is found by binary search and the untouched levels between are copied over as they
 * are. Equal to copying the side and splicing each update in turn, which grew and moved the copy's backing store once per insertion; those
 * copies were a steady share of what filled the old generation (the server's allocation profile, Research_Findings.md 2026-12-05).
 * `base` must be strictly best-first; the caller checks.
 */
export function mergeBestFirst<T>(base: readonly T[], updates: ReadonlyMap<number, number>, descending: boolean, priceOf: (row: T) => number,
  make: (price: number, amount: number) => T, limit: number): T[] {
  const edits: Array<[number, number]> = [...updates].sort(descending ? (a, b) => b[0] - a[0] : (a, b) => a[0] - b[0]);
  const at = new Array<number>(edits.length), hit = new Array<boolean>(edits.length);
  let length = base.length;
  for (let e = 0, lo = 0; e < edits.length; e++) {
    const price = edits[e]![0];
    let hi = base.length; // first index at or after `price` in best-first order, from where the last edit was placed
    while (lo < hi) { const mid = (lo + hi) >>> 1; if (descending ? priceOf(base[mid]!) > price : priceOf(base[mid]!) < price) lo = mid + 1; else hi = mid; }
    const found = lo < base.length && priceOf(base[lo]!) === price;
    at[e] = lo; hit[e] = found;
    if (edits[e]![1] > 0) { if (!found) length++; } else if (found) length--;
  }
  const out = new Array<T>(Math.min(length, limit));
  let w = 0, r = 0;
  for (let e = 0; e < edits.length && w < out.length; e++) {
    const place = at[e]!;
    while (r < place && w < out.length) out[w++] = base[r++]!;
    const [price, amount] = edits[e]!;
    if (amount > 0 && w < out.length) out[w++] = make(price, amount);
    if (hit[e]) r++;
  }
  while (r < base.length && w < out.length) out[w++] = base[r++]!;
  return out;
}
