/**
 * The price at a day's snapshot (the moment its positions were counted and valued), read once for each from the chart market's hourly candles:
 * straight from the exchange, as the white price line is (`DataSource.priceHistory`), and only while a Range panel speaks of the positions. The
 * candle the moment falls in, along the straight line from its open to its close (an estimate, written with ≈; a day's snapshot comes some minutes
 * after midnight, close by its candle's open). A read that fails is tried again a minute later, and until all are in the panel speaks of dollars.
 *
 * What is asked for at once is read together, in stretches of `STRETCH_MS` (half a year is three reads, not 184), and the panel is told once, when
 * the last is in. One rule for every selection, so a day's price is the same in each.
 */
const BAR_MS = 3_600_000, RETRY_MS = 60_000, STRETCH_MS = 80 * 86_400_000, KEPT = 1_000;
export type ReadBars = (market: string, from: number, to: number) => Promise<readonly (readonly (number | undefined)[])[]>;

export class DayPrices {
  readonly #held = new Map<number, number>();
  readonly #asked = new Map<number, number>();
  #wanted: number[] = [];
  #out = 0;
  #market = '';
  /** `market`: the one whose candles are read; another one's prices are let go. */
  constructor(private readonly market: () => string, private readonly read: ReadBars, private readonly changed: () => void, private readonly now: () => number = Date.now) {}

  /** Whether prices are on their way. */
  get busy(): boolean { return this.#out > 0 || this.#wanted.length > 0; }

  /** The price at `at`, or null while it is being read (or could not be). */
  at(at: number): number | null {
    const market = this.market();
    if (market !== this.#market) { this.#market = market; this.#held.clear(); this.#asked.clear(); this.#wanted = []; }
    const held = this.#held.get(at);
    if (held !== undefined) return held;
    const now = this.now(), asked = this.#asked.get(at);
    if (!market || (asked !== undefined && now - asked < RETRY_MS)) return null;
    this.#asked.set(at, now);
    if (this.#wanted.push(at) === 1) queueMicrotask(() => { void this.#ask(); });
    return null;
  }

  async #ask(): Promise<void> {
    const all = this.#wanted.sort((a, b) => a - b);
    this.#wanted = [];
    const groups: number[][] = [];
    for (const at of all) { const last = groups[groups.length - 1]; if (last && at - last[0]! < STRETCH_MS) last.push(at); else groups.push([at]); }
    // One after another, the newest first: they are stretches of one series, which the source's cache reads one at a time and keeps in part.
    this.#out++;
    for (const group of groups.reverse()) await this.#readGroup(group);
    if (--this.#out === 0) this.changed();
  }

  async #readGroup(moments: readonly number[]): Promise<void> {
    const market = this.#market, ms = BAR_MS, barOf = (at: number): number => Math.floor(at / ms) * ms;
    try {
      const bars = new Map((await this.read(market, barOf(moments[0]!), barOf(moments[moments.length - 1]!) + ms)).map(b => [b[0], b] as const));
      if (market !== this.#market) return;
      for (const at of moments) {
        const from = barOf(at), bar = bars.get(from), open = bar?.[1], close = bar?.[4];
        if (open === undefined || close === undefined) continue;
        // A candle still under way ends now.
        const price = open + (close - open) * Math.min(1, (at - from) / Math.max(1, Math.min(ms, this.now() - from)));
        if (!(price > 0)) continue;
        for (const old of this.#held.keys()) { if (this.#held.size < KEPT) break; this.#held.delete(old); }
        this.#held.set(at, price);
      }
    } catch { /* Asked again after RETRY_MS. */ }
  }
}
