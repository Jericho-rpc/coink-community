import { useBinanceRoutes } from '../../third-party/liquidity-mapper-fast/src/shared/binance-routes';
import { fetchCandles, webGetWithin, type Fetcher } from '../../third-party/liquidity-mapper-fast/src/shared/history';
import { timeframeMs } from '../../third-party/liquidity-mapper-fast/src/shared/series';
import { splitMarketSymbol } from '../../shared/market-symbol';
import { candleDistance, floorCandleTime, MARKET_INTERVALS, nextCandleTime, shiftCandleTime } from '../../shared/market-intervals';
import type { Candle, Interval } from '../../shared/types';
import type { MarketIdentity, MarketHistoryPage, MarketQuality, PublicMarketSource } from '../../shared/market-data';
import type { FeedTarget } from './types';

useBinanceRoutes();
export const venues = ['binance', 'okx', 'bybit'] as const;
export const venueName = { binance: 'Binance', okx: 'OKX', bybit: 'Bybit' };
export type MarketChoice = { source: PublicMarketSource | 'auto'; type: MarketIdentity['type'] };
export const defaultChoice: MarketChoice = { source: 'auto', type: 'spot' };

export function feedTarget(symbol: string, interval: string, source: PublicMarketSource, type: MarketIdentity['type']): FeedTarget {
  const pair = splitMarketSymbol(symbol);
  if (!pair || !MARKET_INTERVALS.includes(interval as Interval) || type === 'perpetual' && pair.quote !== 'USDT') throw new Error('不支持该市场或周期');
  const { base, quote } = pair;
  const exchangeSymbol = source === 'okx' ? `${base}-${quote}${type === 'perpetual' ? '-SWAP' : ''}` : base + quote;
  return { symbol, interval: interval as Interval, source, type, base, quote, exchangeSymbol };
}

export function identity({ source, type, base, quote, exchangeSymbol }: FeedTarget): MarketIdentity {
  return { id: `${source}:${type}:${exchangeSymbol}`, exchange: source, type, base, quote, exchangeSymbol, unifiedSymbol: `${base}/${quote}`, active: null };
}

export function directGet(signal: AbortSignal, timeout = 8000): Fetcher {
  const get = webGetWithin(timeout);
  return (url, init) => get(url, { ...init, cache: 'no-store', signal });
}

export async function readBars(target: FeedTarget, get: Fetcher, limit = 300, until?: number) {
  const { source, interval, type, exchangeSymbol } = target;
  const venue = type === 'spot' ? `${source}spot` : source;
  const end = until ?? Date.now();
  const first = shiftCandleTime(end / 1000, interval, 1 - limit) * 1000;
  const calendar = interval === '1w' || interval === '1M';
  const duration = timeframeMs(interval) ?? 86_400_000;
  let endpoint = '';
  const rows = await fetchCandles(venue, duration, first, end, async (url, init) => {
    const request = new URL(url);
    if (source === 'okx' && until === undefined) {
      request.pathname = '/api/v5/market/candles';
      request.searchParams.delete('after');
    }
    if (calendar) {
      const unit = interval === '1w' ? 'W' : 'M';
      request.searchParams.set(source === 'okx' ? 'bar' : 'interval', source === 'okx' ? `1${unit}utc` : source === 'bybit' ? unit : interval);
    }
    endpoint = request.origin + request.pathname;
    const result = await get(request.href, init);
    if (source === 'bybit' && (result as {result?: {symbol?:string}})?.result?.symbol !== exchangeSymbol) throw new Error('交易对不一致');
    return result;
  }, { symbol: exchangeSymbol, unit: 1 }, 1, { strict: true, pageSize: limit });
  const candles: Candle[] = rows.map(([start, open, high, low, close, volume]) => ({ time: start / 1000, open, high, low, close, volume }));
  if (candles.some(bar => floorCandleTime(bar.time, interval) !== bar.time)) throw new Error('K 线周期异常');
  if (until === undefined && candles.at(-1)?.time !== floorCandleTime(end / 1000, interval)) throw new Error('缺少当前 K 线');
  return { candles, endpoint };
}

export function candleQuality(candles: Candle[], interval: Interval, observedAt: number, history = false): MarketQuality {
  const gaps: MarketQuality['gaps'] = [];
  for (let index = 1; index < candles.length; index++) {
    const prev = candles[index - 1].time, current = candles[index].time;
    const missingBars = candleDistance(prev, current, interval) - 1;
    if (missingBars > 0) gaps.push({ from: nextCandleTime(prev, interval), to: shiftCandleTime(current, interval, -1), missingBars });
  }
  const last = candles.at(-1);
  return { status: gaps.length ? 'partial' : 'live', mode: history ? 'history' : 'live', observedAt, exchangeTime: null,
    lastCandleTime: last?.time ?? null, candleClosed: last ? nextCandleTime(last.time, interval) <= observedAt : null, lastTradeTime: null,
    ticker: { status: 'unavailable', observedAt: null, exchangeTime: null, window: 'sample' },
    orderbook: { status: 'unavailable', observedAt: null, exchangeTime: null, depth: 0 }, gaps, warnings: [], sourceFailures: [] };
}

export async function digest(value: unknown) {
  const bytes = new TextEncoder().encode(JSON.stringify(value));
  const hash = await crypto.subtle.digest('SHA-256', bytes);
  return Array.from(new Uint8Array(hash), value => value.toString(16).padStart(2, '0')).join('');
}

export async function readOlderBars(target: { symbol: string; market: MarketIdentity; interval: Interval }, until: number, limit: number, signal: AbortSignal): Promise<MarketHistoryPage> {
  const { symbol, market, interval } = target;
  const feed = feedTarget(symbol, interval, market.exchange, market.type);
  if (identity(feed).id !== market.id) throw new Error('市场已切换');
  const { candles, endpoint } = await readBars(feed, directGet(signal), limit, until);
  const observedAt = Math.floor(Date.now() / 1000);
  const snapshotId = await digest([market.id, interval, candles]);
  return { symbol, market, interval, source: market.exchange, candles, quality: candleQuality(candles, interval, observedAt, true),
    provenance: { adapter: 'client-snapshot', adapterVersion: 'LMF-61e78a1', endpoint, verification: 'user-provided', snapshotId, fetchedAt: observedAt },
    pagination: { since: null, until, nextSince: null, nextUntil: candles.length ? candles[0].time * 1000 - 1 : null, hasMore: null, exhausted: false, returned: candles.length, requested: limit } };
}
