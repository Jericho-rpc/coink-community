/**
 * A long read of the recorder's stores in slices, with the event loop let go once a turn has had `TURN_MS`. The server has one thread: on a
 * week's recording (Karl's store, 2026-12-04) one read of a week of a market's open-interest minutes held it 0.3 s, a day of large orders
 * from $1M 0.6 s and a week of them 2.6 s (every order of the window is scanned: there is no index by size, AGENTS.md). The AI door reads
 * through these, so a question about a week costs the recorder short turns instead of a stall: on the same store a week of large orders
 * read this way held the thread 47 to 70 ms at a time and took 1.1 to 1.3 times as long as one read, the same answer (2026-12-04).
 */

/**
 * How much one slice reads, each a few to some tens of milliseconds on that store with the PC busy: six hours of a market's minute bars
 * (360 rows, about 12 ms of open interest), an hour of liquidations, a quarter of an hour of large orders (some 7,000 orders scanned).
 */
export const BAR_SLICE_MS = 6 * 3_600_000, LIQUIDATION_SLICE_MS = 3_600_000, ORDER_SLICE_MS = 15 * 60_000;

/**
 * How long a read holds the thread before its next slice waits for the loop. Not after every slice: each wait is a turn of the loop behind
 * whatever else it runs, and a week of large orders is 672 slices, so a read that let go after each took 0.3 s on a quiet recorder holding
 * two hours, where the read itself took 9 ms (2026-12-04); the Liquidity Tracker's lane learned the same (`LT_TURN_MS`, AGENTS.md).
 */
export const TURN_MS = 25;

/** Lets the server's other work run (frames, writes, the page's requests) before the next slice. */
export const letGo = (): Promise<void> => new Promise(resolve => setImmediate(resolve));

/** [from, to) cut at each whole multiple of `step` inside it. With `step` a whole number of minutes, no minute is cut. */
export function slicesOf(from: number, to: number, step: number): [number, number][] {
  if (!(step > 0) || !Number.isFinite(from) || !Number.isFinite(to)) throw new RangeError('slicesOf needs finite times and a step above 0');
  const out: [number, number][] = [];
  for (let at = from; at < to;) {
    const next = Math.min(to, (Math.floor(at / step) + 1) * step);
    out.push([at, next]);
    at = next;
  }
  return out;
}

/** Calls `each` on every slice of [from, to) in time order, letting the loop go before a slice once the turn has had `turnMs`. */
async function eachSlice(from: number, to: number, step: number, turnMs: number, each: (from: number, to: number) => void): Promise<void> {
  let turn = performance.now(), first = true;
  for (const [a, b] of slicesOf(from, to, step)) {
    if (!first && performance.now() - turn >= turnMs) { await letGo(); turn = performance.now(); }
    first = false;
    each(a, b);
  }
}

/**
 * What `read` gives for [from, to), a slice at a time, in time order. Rows that each belong to one slice (minute bars, rows by their own
 * time) come out as one read of the whole window gives them.
 */
export async function readPaced<T>(from: number, to: number, step: number, read: (from: number, to: number) => readonly T[],
  turnMs: number = TURN_MS): Promise<T[]> {
  const out: T[] = [];
  await eachSlice(from, to, step, turnMs, (a, b) => { for (const row of read(a, b)) out.push(row); });
  return out;
}

/**
 * The `limit` largest of [from, to) by `largest`'s rule (the largest `usd`, the newest winning a tie, kept in their input's order), read a
 * slice at a time: every one of the whole window's largest is among its own slice's largest, so the answer is the one read whole.
 *
 * What is kept is cut back to the `limit` largest whenever it holds more than twice that (cut after every slice, a week of liquidations
 * from $100, 168 slices of up to 5,000, sorted 10,000 rows 168 times). Once cut, nothing smaller than the smallest kept can be among the
 * largest, while a later row of the same size is newer and wins the tie: `read` is given that size as `floor` (none before, -Infinity), to
 * hand over only rows of at least that size. Without it every row of the window came out of the store, where one read hands over only the
 * `limit` kept: a week of liquidations from $100 took 4.3 times as long as one read, 2.2 times with it (Karl's store, 2026-12-04).
 */
export async function largestPaced<T extends { usd: number }>(from: number, to: number, step: number, limit: number,
  read: (from: number, to: number, floor: number) => readonly T[], largest: (rows: readonly T[], limit: number) => T[],
  turnMs: number = TURN_MS): Promise<T[]> {
  let kept: T[] = [], floor = -Infinity;
  await eachSlice(from, to, step, turnMs, (a, b) => {
    for (const row of read(a, b, floor)) kept.push(row);
    if (kept.length > 2 * limit) {
      kept = largest(kept, limit);
      if (kept.length) floor = kept.reduce((min, row) => Math.min(min, row.usd), Infinity);
    }
  });
  return largest(kept, limit);
}
