import { excessOf, percentOf } from './returns.ts';

// What price did around a report. Timing only: a move after a headline is not evidence that it caused the move.
/** `open` is the opening time. Closed means final at the venue, never judged by the local clock. */
export type Bar = { open: number; close: number; closed: boolean };
/** Only a `ready` point carries a number, so an unfinished window can never enter a statistic. */
export type Point = { minutes: number; status: 'ready'; percent: number } | { minutes: number; status: 'pending' | 'missing'; percent?: undefined };
export type Reaction = { base: number; baseAt: number; before: Point; points: Point[] };
export type Market = { source: 'binance' | 'okx'; type: 'spot' | 'perpetual' };
/** `btc` is read from the same venue, market type and minutes, or left out. */
export type MarketReaction = Reaction & { market: Market; symbol: string; btc?: Reaction };
const MINUTE = 60_000, BACK = 15;
export const HORIZONS = [5, 15, 60];

/** Base = the last 1m close at or before publication, so nothing printed after the report leaks into it.
 * A horizon ends at the last 1m close at or before publication + horizon, and exists only once that has passed. */
export function reactionFrom(bars: readonly Bar[], time: number, now: number): Reaction | undefined {
  const closes = new Map(bars.filter(b => b.closed && b.close > 0).map(b => [b.open + MINUTE, b.close]));
  const baseAt = Math.floor(time / MINUTE) * MINUTE, base = closes.get(baseAt);
  if (!base) return;
  const earlier = closes.get(baseAt - BACK * MINUTE);
  return { base, baseAt,
    before: earlier === undefined ? { minutes: -BACK, status: 'missing' } : { minutes: -BACK, status: 'ready', percent: percentOf(earlier, base) },
    points: HORIZONS.map((minutes): Point => {
      if (time + minutes * MINUTE > now) return { minutes, status: 'pending' };
      const end = closes.get(baseAt + minutes * MINUTE);
      return end === undefined ? { minutes, status: 'missing' } : { minutes, status: 'ready', percent: percentOf(base, end) };
    }) };
}
/** Own move less BTC over the same window. Unknown unless both are final and share one base minute. */
export const excessAt = (r: MarketReaction, minutes: number) => {
  const at = (x?: Reaction) => (minutes < 0 ? x?.before : x?.points.find(p => p.minutes === minutes))?.percent;
  return r.btc?.baseAt === r.baseAt ? excessOf(at(r), at(r.btc)) : undefined;
};

type Http = (url: string, init?: RequestInit) => Promise<Response>;
const from = (time: number) => Math.floor(time / MINUTE) * MINUTE - (BACK + 1) * MINUTE, COUNT = 79;
async function rows(http: Http, url: string, signal: AbortSignal): Promise<unknown[][] | undefined> {
  const res = await http(url, { signal: AbortSignal.any([signal, AbortSignal.timeout(8000)]), credentials: 'omit', referrerPolicy: 'no-referrer' });
  // An unknown pair is a normal answer (400); anything else is an outage and must not look like "no market".
  if (res.status === 400) return;
  if (!res.ok) throw Error('HTTP ' + res.status);
  const body = await res.json(), list = Array.isArray(body) ? body : body?.code === '0' && Array.isArray(body.data) ? body.data : undefined;
  if (!list && body?.code !== '51001') throw Error('Unexpected answer');
  return list?.filter(Array.isArray);
}
const venues: { market: Market; symbol: (code: string) => string; url: (code: string, time: number) => string; closed: (row: unknown[], last: number) => boolean }[] = [
  { market: { source: 'binance', type: 'spot' }, symbol: code => `Binance ${code}/USDT`,
    url: (code, time) => `https://data-api.binance.vision/api/v3/klines?symbol=${code}USDT&interval=1m&startTime=${from(time)}&limit=${COUNT}`,
    // This venue has no final flag: a candle is final once a later one exists.
    closed: (row, last) => Number(row[0]) < last },
  { market: { source: 'okx', type: 'perpetual' }, symbol: code => `OKX ${code}-USDT-SWAP`,
    url: (code, time) => `https://www.okx.com/api/v5/market/history-candles?instId=${code}-USDT-SWAP&bar=1m&after=${from(time) + COUNT * MINUTE}&limit=${COUNT}`,
    closed: row => String(row[8]) === '1' },
];
async function load(http: Http, venue: (typeof venues)[number], code: string, time: number, clock: () => number, signal: AbortSignal) {
  const list = await rows(http, venue.url(code, time), signal);
  if (!list?.length) return;
  const last = Math.max(...list.map(r => Number(r[0])));
  // A full page ends after the last horizon, so its newest candle is final too.
  const full = last < clock() - 2 * MINUTE;
  return reactionFrom(list.map(r => ({ open: Number(r[0]), close: Number(r[4]), closed: full || venue.closed(r, last) })), time, clock());
}
/** Undefined means neither venue lists the pair or has no bar at that minute. Network failures throw. */
export async function readReaction(code: string, time: number, signal: AbortSignal, http: Http = (u, i) => fetch(u, i), clock = Date.now): Promise<MarketReaction | undefined> {
  if (!/^[A-Z0-9]{2,15}$/.test(code)) return;
  for (const venue of venues) {
    const [own, btc] = await Promise.all([load(http, venue, code, time, clock, signal), code === 'BTC' ? undefined : load(http, venue, 'BTC', time, clock, signal).catch(() => undefined)]);
    if (own) return { ...own, market: venue.market, symbol: venue.symbol(code), btc };
  }
}

/** When to read again, or undefined when the panel is final. `value` is undefined after a failed read.
 * A gap is retried a few times; the next horizon is always read when it falls due, whatever happened before. */
export function nextRead(value: MarketReaction | 'none' | undefined, code: string, time: number, now: number, retries: number): number | undefined {
  const holes = (r?: Reaction) => !r || r.points.some(p => p.status === 'missing');
  const gap = value !== 'none' && (holes(value) || code !== 'BTC' && holes(value?.btc));
  // A slow answer can cross a horizon while in flight; what it calls pending is already readable.
  if (typeof value === 'object' && value.points.some(p => p.status === 'pending' && time + p.minutes * MINUTE <= now)) return 1000;
  const due = HORIZONS.map(m => time + m * MINUTE + 5000).find(at => at > now);
  const waits = [gap && retries < 3 ? 30_000 : undefined, due && due - now].filter((n): n is number => !!n);
  return waits.length ? Math.min(...waits) : undefined;
}
