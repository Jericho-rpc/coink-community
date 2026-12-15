/**
 * The recorded data as CSV (the Data window, $100 tier): the sets it offers, their columns, and an hour file's or a levels day's rows as text.
 * Pure, and free of the page's language: it runs in the worker, and a column's name is the same in every language.
 */
import type { HistoryColumn, HistoryRows } from '../browser/history-import.ts';
import { fullerFootprint } from '../browser/history-import.ts';
import type { FootprintMinuteRow } from '../../shared/footprint.ts';

export const SETS = ['book', 'flow', 'footprint', 'trades', 'liquidations', 'oi', 'levels'] as const;
export type SetId = typeof SETS[number];
/** The sets read from hlm-history's hour files; the others come from the levels service, a file a day. */
export const isHourly = (set: SetId): boolean => set !== 'levels';

export const HEADERS: Readonly<Record<SetId, readonly string[]>> = {
  book: ['minute_utc', 'market', 'price_low', 'price_high', 'bid_usd', 'ask_usd', 'samples'],
  flow: ['second_utc', 'market', 'buy_usd', 'sell_usd', 'vwap'],
  footprint: ['minute_utc', 'market', 'price_low', 'price_high', 'buy_usd', 'sell_usd', 'buy_orders', 'sell_orders'],
  trades: ['time_utc', 'market', 'side', 'price', 'usd', 'price_low', 'price_high', 'fills'],
  liquidations: ['time_utc', 'market', 'liquidated', 'usd', 'reported_price', 'reported_as', 'chart_price'],
  oi: ['minute_utc', 'exchange', 'open_interest_coins', 'open_interest_usd'],
  levels: ['time_utc', 'fetched_utc', 'mark_price', 'liquidated', 'distance_low_pct', 'distance_high_pct', 'usd'],
};

/** What each column holds, for the README.txt in every download (English, like the columns' names). */
export const ABOUT: Readonly<Record<SetId, readonly string[]>> = {
  book: ['Resting orders at each price, averaged over the minute.', 'price_low, price_high: the price step the orders rest in.', 'bid_usd, ask_usd: dollars resting there.', 'samples: how many of the minute\'s 12 readings were taken; a minute of few was recorded in part.'],
  flow: ['Market orders, second by second. A second without trades has no row.', 'buy_usd, sell_usd: dollars bought and sold at market.', 'vwap: the average price of that second, weighted by volume; empty where it was not kept.'],
  footprint: ['Volume traded at each price, minute by minute.', 'price_low, price_high: the price step.', 'buy_usd, sell_usd: dollars bought and sold at market there.', 'buy_orders, sell_orders: market orders that started at that price; empty where they were not counted.'],
  trades: ['Market orders of $25,000 and more on BTC (less on smaller coins), put together from their fills.', 'price: the average price.', 'price_low, price_high, fills: the prices it traded over and its number of fills.'],
  liquidations: ['Liquidations the exchanges reported. Binance reports at most one a second for each market.', 'liquidated: the position closed, long or short.', 'reported_price: the exchange\'s price; reported_as says whether it is a fill or a bankruptcy price.', 'chart_price: where the chart draws it.'],
  oi: ['Open interest once a minute, each contract counted once.', 'open_interest_usd: the exchange\'s own dollars, where it counts in dollars.'],
  levels: ['Dollars of Hyperliquid BTC positions that would be liquidated at each distance from the price.', 'time_utc: the time the positions describe; fetched_utc: when they were read.', 'liquidated: long (below the price) or short (above it).', 'distance_low_pct, distance_high_pct: the distance from mark_price in percent; an empty distance_high_pct is everything farther.'],
};

/** Which rows are wanted: those in [from, to), of the markets named (null: every market). */
export interface Wanted { from: number; to: number; markets: ReadonlySet<string> | null }

/** A time as the files write it: whole seconds without a fraction. */
const iso = (t: number): string => { const s = new Date(t).toISOString(); return s.endsWith('.000Z') ? `${s.slice(0, 19)}Z` : s; };
/** A number without the noise of a binary fraction: at most `digits` decimals. */
function num(v: number, digits = 2): string {
  // The same text without the long way round (a book's hour is half a million of these): a 32-bit float times 100 is exact.
  if (digits === 0 && v >= 0 && v < 1e15) return String(Math.round(v));
  if (digits === 2 && v >= 0 && v < 1e12 && Math.fround(v) === v) return String(Math.round(v * 100) / 100);
  return String(Number(v.toFixed(digits)));
}
const price = (v: number): string => String(Number(v.toPrecision(10)));
/** A price kept as a 32-bit float: what it holds of it. */
const price32 = (v: number): string => String(Number(v.toPrecision(7)));
/** A row's `price_low,price_high,`, kept by step and row: the same rows come every minute. */
const STEPS_HELD = 64, ROWS_HELD = 200_000;
const bands = new Map<number, Map<number, string>>();
function bandsOf(step: number): (row: number) => string {
  let held = bands.get(step);
  if (!held) { if (bands.size >= STEPS_HELD) bands.clear(); bands.set(step, held = new Map()); }
  const rows = held;
  return row => {
    let text = rows.get(row);
    if (text === undefined) { if (rows.size >= ROWS_HELD) rows.clear(); rows.set(row, text = `${price(row * step)},${price((row + 1) * step)},`); }
    return text;
  };
}
const sum = (values: Float32Array): number => { let total = 0; for (const v of values) total += v; return total; };

/** The one copy of each key, in the order first met: `better` says whether the later of two takes the earlier's place. */
function once<T>(rows: readonly T[], key: (row: T) => string, better: (kept: T, next: T) => boolean): T[] {
  const held = new Map<string, T>();
  for (const row of rows) { const k = key(row), kept = held.get(k); if (kept === undefined || better(kept, row)) held.set(k, row); }
  return [...held.values()];
}

export interface Hour { columns: readonly HistoryColumn[]; rows: HistoryRows }

/**
 * Two hour files as one, for the rows of the first hour: a minute written again once its last order was counted, and a trade or liquidation
 * reported late, stand in the file of the hour they were written in.
 */
export const withNext = (hour: Hour, next: Hour | null): Hour => next === null ? hour : {
  columns: [...hour.columns, ...next.columns],
  rows: { ...hour.rows, flow: [...hour.rows.flow, ...next.rows.flow], liquidations: [...hour.rows.liquidations, ...next.rows.liquidations], oi: [...hour.rows.oi, ...next.rows.oi], prints: [...hour.rows.prints, ...next.rows.prints], footprint: [...hour.rows.footprint, ...next.rows.footprint] },
};

/** An hour's rows of one set as CSV lines (without the header), in time order. */
export function* hourLines(set: SetId, hour: Hour, want: Wanted): Generator<string> {
  const inTime = (t: number): boolean => t >= want.from && t < want.to;
  const of = (market: string): boolean => want.markets === null || want.markets.has(market);
  const byTime = <T extends { t: number }>(rows: T[]): T[] => rows.sort((a, b) => a.t - b.t);
  if (set === 'book') {
    const columns = once(hour.columns.filter(c => inTime(c.column.t) && of(c.inst)), c => `${c.inst}|${c.column.t}`, (a, b) => b.column.n >= a.column.n).sort((a, b) => a.column.t - b.column.t);
    for (const { inst, step, column } of columns) {
      const head = `${iso(column.t)},${inst},`, band = bandsOf(step);
      for (let i = 0; i < column.bins.length; i++) {
        const k = column.bins[i]!;
        yield `${head}${band(k)}${num(column.bid[i]!, 0)},${num(column.ask[i]!, 0)},${column.n}`;
      }
    }
  } else if (set === 'flow') {
    for (const row of byTime(once(hour.rows.flow.filter(r => of(r.inst)), r => `${r.inst}|${r.t}`, (a, b) => sum(b.buy) + sum(b.sell) >= sum(a.buy) + sum(a.sell)))) {
      for (let s = 0; s < row.buy.length; s++) {
        const t = row.t + s * 1000, buy = row.buy[s]!, sell = row.sell[s]!, px = row.px?.[s] ?? 0;
        if ((buy > 0 || sell > 0) && inTime(t)) yield `${iso(t)},${row.inst},${num(buy)},${num(sell)},${px > 0 ? price32(px) : ''}`;
      }
    }
  } else if (set === 'footprint') {
    const rows = byTime(once<FootprintMinuteRow>(hour.rows.footprint.filter(r => inTime(r.t) && of(r.inst)), r => `${r.inst}|${r.t}`, (a, b) => fullerFootprint(a, b)));
    for (const row of rows) {
      const head = `${iso(row.t)},${row.inst},`, band = bandsOf(row.step);
      for (const bin of row.bins) yield `${head}${band(bin[0])}${num(bin[1])},${num(bin[2])},${bin.length === 5 ? `${bin[3]},${bin[4]}` : ','}`;
    }
  } else if (set === 'trades') {
    for (const p of byTime(hour.rows.prints.filter(r => inTime(r.t) && of(r.id)))) yield `${iso(p.t)},${p.id},${p.side},${price(p.price)},${num(p.usd)},${price(p.lo ?? p.price)},${price(p.hi ?? p.price)},${p.n ?? 1}`;
  } else if (set === 'liquidations') {
    for (const l of byTime(hour.rows.liquidations.filter(r => inTime(r.t) && of(r.id)))) yield `${iso(l.t)},${l.id},${l.side},${num(l.usd)},${price(l.reported)},${l.kind},${price(l.price)}`;
  } else if (set === 'oi') {
    const venues = want.markets && new Set([...want.markets].map(m => m.split(':')[0]!));
    for (const r of byTime(once(hour.rows.oi.filter(o => inTime(o.t) && (!venues || venues.has(o.venue))), o => `${o.venue}|${o.t}`, (a, b) => (b.at ?? b.t) >= (a.at ?? a.t)))) yield `${iso(r.t)},${r.venue},${num(r.base, 4)},${r.quote === undefined ? '' : num(r.quote)}`;
  }
}

const numbers = (v: unknown, length: number): v is number[] => Array.isArray(v) && v.length === length && v.every(x => typeof x === 'number' && Number.isFinite(x));

/**
 * A day of the liquidation levels' history (`/v1/btc/liquidation-history/<day>.json`, rows `[asOf, createdAt, fetchedAt, mark, beyondLong,
 * beyondShort, long[], short[]]`) as CSV lines: each distance that holds something, by `edges` (the index's upper edges in percent). A row of
 * another shape is left out; a body of another shape is none.
 */
export function* levelsLines(body: unknown, edges: readonly number[]): Generator<string> {
  const rows = (body as { rows?: unknown } | null)?.rows;
  if (!Array.isArray(rows)) return;
  for (const row of rows as unknown[]) {
    if (!Array.isArray(row) || row.length < 8 || !numbers(row.slice(0, 6), 6) || !numbers(row[6], edges.length) || !numbers(row[7], edges.length)) continue;
    const r = row as unknown[], [asOf, , fetchedAt, mark] = r as number[];
    for (const [side, beyond, buckets] of [['long', r[4], r[6]], ['short', r[5], r[7]]] as [string, number, number[]][]) {
      const head = `${iso(asOf!)},${iso(fetchedAt!)},${price(mark!)},${side},`;
      for (let i = 0; i < buckets.length; i++) if (buckets[i]! > 0) yield `${head}${price(i ? edges[i - 1]! : 0)},${price(edges[i]!)},${num(buckets[i]!, 0)}`;
      if (beyond > 0) yield `${head}${price(edges[edges.length - 1]!)},,${num(beyond, 0)}`;
    }
  }
}

/**
 * Where a sample of `lines` starts: a book's first lines are tens of percent from the price, so its sample starts just before its first market's
 * asks (the price), a few lines of bids first.
 */
export function sampleStart(set: SetId, lines: readonly string[]): number {
  if (set !== 'book') return 0;
  return Math.max(0, lines.findIndex(line => Number(line.split(',')[5]) > 0) - 3);
}

/** The README.txt of a download. */
export function readme(set: SetId, coin: string, from: number, to: number, missing: readonly number[]): string {
  const lines = [`${coin}, ${new Date(from).toISOString().slice(0, 10)} to ${new Date(to - 1).toISOString().slice(0, 10)} (UTC days).`, '', ...ABOUT[set], '', 'Every time is UTC. Dollars are US dollars.', ''];
  if (missing.length) lines.push(isHourly(set) ? 'Not recorded (the hours beginning at):' : 'Not recorded (days):', ...missing.map(t => isHourly(set) ? iso(t) : iso(t).slice(0, 10)), '');
  lines.push('Data: liquiditymapper.com', '');
  return lines.join('\r\n');
}
