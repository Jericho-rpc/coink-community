import type { Market } from '../api';
import type { ChartSnapshotInput } from '../../shared/chart';
import type { PublicMarketSource } from '../../shared/market-data';
import { chartSnapshotValues } from '../../shared/chart-snapshot';
import { analysisSnapshotIssue } from '../../shared/market-time';
import { floorCandleTime, isCandleTimeAligned, nextCandleTime } from '../../shared/market-intervals';
import { candleQuality, directGet, feedTarget, identity, readBars, venues, type MarketChoice } from './mapper';
import type { FeedEvent, FeedTarget, Pulse } from './types';
import { AnchoredVwap, type Anchor } from '../../third-party/flowsurface-indicator-engine/anchored-vwap';

const anchorFor:Partial<Record<FeedTarget['interval'],Anchor>>={'1m':'1d','5m':'1d','15m':'1d','1h':'1w','4h':'1M','1d':'1M'};
export function marketVwap(market:Market) {
  const interval=market.interval as FeedTarget['interval'],anchor=anchorFor[interval];
  const last=market.candles.at(-1);
  const sample={label:'窗口 VWAP',value:market.indicators.vwap};
  if(!anchor||!last)return sample;
  const start=floorCandleTime(last.time,anchor);
  const series=new AnchoredVwap(anchor);
  let expected=start,value:number|null=null;
  for(const bar of market.candles){
    if(bar.time<start)continue;
    if(bar.time!==expected)return sample;
    value=series.update(bar.time,(bar.high+bar.low+bar.close)/3,bar.volume);
    expected=nextCandleTime(bar.time,interval);
  }
  return {label:({'1d':'日','1w':'周','1M':'月'} as const)[anchor]+' VWAP',value};
}

export async function marketBaseline(symbol: string, interval: string, choice: MarketChoice, signal: AbortSignal): Promise<Market> {
  const sources = choice.source === 'auto' ? venues : [choice.source];
  for (const source of sources) {
    const target = feedTarget(symbol, interval, source, choice.type);
    try {
      const { candles } = await readBars(target, directGet(signal, sources.length === 1 ? 9000 : 4500));
      signal.throwIfAborted();
      const updatedAt = Math.floor(Date.now() / 1000);
      const values = chartSnapshotValues(candles);
      if (!values || analysisSnapshotIssue({ capturedAt: updatedAt, candles, interval: target.interval })) continue;
      return { ...values, symbol, interval, source, candles, updatedAt, isDemo: false, market: identity(target), quality: candleQuality(candles, target.interval, updatedAt) };
    } catch { signal.throwIfAborted(); }
  }
  throw new Error('行情不可用，请切换交易所');
}

export function applyCandle(market: Market, target: FeedTarget, event: Extract<FeedEvent, {kind:'candle'}>, now = Date.now()): Market | undefined {
  const { candle, at } = event;
  const last = market.candles.at(-1);
  if (!last || market.market?.id !== identity(target).id || market.interval !== target.interval || !Number.isFinite(at) || at > now + 5000 || now - at > 15_000
    || !isCandleTimeAligned(candle.time, target.interval) || candle.time > now / 1000 || candle.time < last.time || candle.time > nextCandleTime(last.time, target.interval)
    || candle.time === last.time && (candle.open !== last.open || candle.volume < last.volume)) return;
  const candles = candle.time === last.time ? [...market.candles.slice(0,-1), candle] : [...market.candles, candle].slice(-300);
  const values = chartSnapshotValues(candles);
  if (!values) return;
  const updatedAt = Math.floor(now / 1000), quality = candleQuality(candles, target.interval, updatedAt);
  quality.exchangeTime = event.receivedOnly ? null : Math.floor(at/1000);
  return { ...market, ...values, candles, updatedAt, quality };
}

/** Reconcile completed bars without letting an older REST reply rewind the forming WS bar. */
export function reconcileBars(rest: Market, stream: Market): Market {
  const tail=stream.candles.at(-1), last=rest.candles.at(-1);
  if (!tail || !last || !rest.market || rest.market.id!==stream.market?.id || rest.interval!==stream.interval || last.time>tail.time) return rest;
  const interval=rest.interval as FeedTarget['interval'];
  if (last.time<tail.time && nextCandleTime(last.time,interval)!==tail.time) return stream;
  if (tail.time===last.time && (last.open!==tail.open || last.volume>tail.volume)) return rest;
  const candles=[...rest.candles.filter(c=>c.time<tail.time),tail].slice(-300);
  const values=chartSnapshotValues(candles);
  if (!values) return stream;
  const quality=candleQuality(candles,interval,stream.updatedAt);
  quality.exchangeTime=stream.quality?.exchangeTime??null;
  return {...stream,...values,candles,quality};
}

export function attachPulse(market: Market, pulse: Pulse): Market {
  if (!market.quality) return market;
  const { book, bookAt, exchangeBookAt, trades } = pulse;
  const quality = { ...market.quality };
  if (book && bookAt) quality.orderbook = { status: 'live', observedAt: Math.floor(bookAt / 1000), exchangeTime: exchangeBookAt ? Math.floor(exchangeBookAt / 1000) : null, depth: Math.min(book.bids.length,book.asks.length) };
  if (trades.length) quality.lastTradeTime = Math.floor(trades.at(-1)!.time / 1000);
  return { ...market, quality, orderbook: book };
}

export async function referenceFor(snapshot: ChartSnapshotInput, signal: AbortSignal): Promise<ChartSnapshotInput['reference']> {
  if (!snapshot.market || snapshot.isDemo) return;
  const symbol = (snapshot.market.base === 'BTC' ? 'ETH' : 'BTC') + snapshot.market.quote;
  const target = feedTarget(symbol, snapshot.interval, snapshot.source as PublicMarketSource, snapshot.market.type);
  const {candles} = await readBars(target,directGet(signal,5000));
  const capturedAt = Math.floor(Date.now()/1000);
  if (analysisSnapshotIssue({candles,interval:snapshot.interval,capturedAt}) || floorCandleTime(capturedAt,snapshot.interval) !== floorCandleTime(snapshot.capturedAt,snapshot.interval)) return;
  return {symbol,market:identity(target),capturedAt,candles};
}
