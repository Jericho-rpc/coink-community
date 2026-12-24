// What price did around a report. Timing only: a move after a headline is not evidence that it caused the move.
export type Bar = { open: number; close: number };          // open time in ms, close price; closed 1m bars only
export type Reaction = { before?: number; points: { minutes: number; change?: number; due: boolean }[]; base: number; baseAt: number };
export type MarketReaction = Reaction & { market: string; btc?: Reaction & { market: string } };
const MINUTE = 60_000;
export const HORIZONS = [5, 15, 60];

/** Base = the last 1m close at or before publication, so nothing printed after the report leaks into it. */
export function reactionFrom(bars: readonly Bar[], time: number, now: number): Reaction | undefined {
  const closed = new Map(bars.filter(b => b.close > 0 && b.open + MINUTE <= now).map(b => [b.open + MINUTE, b.close]));
  const baseAt = Math.floor(time / MINUTE) * MINUTE, base = closed.get(baseAt);
  if (!base) return;
  const change = (at: number) => { const v = closed.get(at); return v === undefined ? undefined : v / base - 1; };
  const earlier = closed.get(baseAt - 15 * MINUTE);
  return { base, baseAt, before: earlier === undefined ? undefined : base / earlier - 1,
    points: HORIZONS.map(minutes => ({ minutes, due: time + minutes * MINUTE <= now, change: change(baseAt + minutes * MINUTE) })) };
}

type Http = (url: string, init?: RequestInit) => Promise<Response>;
const from = (time: number) => Math.floor(time / MINUTE) * MINUTE - 16 * MINUTE;
async function rows(http: Http, url: string, signal: AbortSignal): Promise<unknown[] | undefined> {
  const res = await http(url, { signal: AbortSignal.any([signal, AbortSignal.timeout(8000)]), credentials: 'omit', referrerPolicy: 'no-referrer' });
  // An unknown pair is a normal answer (400); anything else is an outage and must not look like "no market".
  if (res.status === 400) return;
  if (!res.ok) throw Error('HTTP ' + res.status);
  const body = await res.json();
  return Array.isArray(body) ? body : body?.code === '0' && Array.isArray(body.data) ? body.data : body?.code === '51001' ? undefined : [];
}
const bars = (list: unknown[]): Bar[] => list.filter(Array.isArray).map(r => ({ open: Number(r[0]), close: Number(r[4]) }));

async function load(http: Http, code: string, time: number, now: number, signal: AbortSignal) {
  const spot = await rows(http, `https://data-api.binance.vision/api/v3/klines?symbol=${code}USDT&interval=1m&startTime=${from(time)}&limit=78`, signal);
  if (spot?.length) { const r = reactionFrom(bars(spot), time, now); if (r) return { ...r, market: `Binance ${code}/USDT` }; }
  const swap = await rows(http, `https://www.okx.com/api/v5/market/history-candles?instId=${code}-USDT-SWAP&bar=1m&after=${from(time) + 78 * MINUTE}&limit=78`, signal);
  if (swap?.length) { const r = reactionFrom(bars(swap), time, now); if (r) return { ...r, market: `OKX ${code}-USDT-SWAP` }; }
}
/** Undefined means neither venue lists the pair or has no bar at that minute. Network failures throw. */
export async function readReaction(code: string, time: number, signal: AbortSignal, http: Http = (u, i) => fetch(u, i), clock = Date.now): Promise<MarketReaction | undefined> {
  if (!/^[A-Z0-9]{2,15}$/.test(code)) return;
  const now = clock();
  const [own, btc] = await Promise.all([load(http, code, time, now, signal), code === 'BTC' ? undefined : load(http, 'BTC', time, now, signal).catch(() => undefined)]);
  return own && { ...own, btc };
}

/** When to read again, or undefined when the panel is final. `value` is undefined after a failed read.
 * A gap is retried a few times; the next horizon is always read when it falls due, whatever happened before. */
export function nextRead(value: MarketReaction | 'none' | undefined, code: string, time: number, now: number, retries: number): number | undefined {
  const holes = (r?: Reaction) => !r || r.points.some(p => p.due && p.change === undefined);
  const gap = value !== 'none' && (holes(value) || code !== 'BTC' && holes(value?.btc));
  // A slow answer can cross a horizon while in flight; what it calls pending is already readable.
  if (typeof value === 'object' && value.points.some(p => !p.due && time + p.minutes * MINUTE <= now)) return 1000;
  const due = HORIZONS.map(m => time + m * MINUTE + 5000).find(at => at > now);
  const waits = [gap && retries < 3 ? 30_000 : undefined, due && due - now].filter((n): n is number => !!n);
  return waits.length ? Math.min(...waits) : undefined;
}
