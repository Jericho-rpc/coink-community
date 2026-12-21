import { z } from 'zod';
import type { Interval, MarketData } from '../../shared/types.ts';
import type { Derivatives, DerivativesVenue } from '../../shared/derivatives.ts';
import { chartSnapshotValues } from '../../shared/chart-snapshot.ts';
import { liveSnapshotIssue } from './market-time.ts';
import { marketRequestMatches } from './market-symbol.ts';
import { RuntimeError } from '../../server/runtime-error.ts';
import { summarizeChartTrades, type OrderFlowProvider } from '../order-flow/order-flow.ts';
import { observeMarket } from './capabilities.ts';

// Public REST/MCP research only. No exchange keys or configurable URLs.
const spot = 'https://data-api.binance.vision/api/v3/';
const futures = 'https://fapi.binance.com/fapi/v1/';
const swaps = 'https://www.okx.com/api/v5/public/';
const numeric = z.union([z.number(), z.string().regex(/^-?\d+(?:\.\d+)?(?:[Ee][+-]?\d+)?$/)]).transform(Number).pipe(z.number().finite());
const positive = numeric.pipe(z.number().positive());
const unsigned = numeric.pipe(z.number().nonnegative());
const timestamp = positive.pipe(z.number().int());
const fresh = timestamp.refine(ms => Date.now() - ms <= 90_000 && ms <= Date.now() + 5_000);
const candlesSchema = z.array(z.tuple([timestamp, positive, positive, positive, positive, unsigned]).rest(z.unknown())).min(60).max(500);
const side = z.array(z.tuple([positive, positive])).min(1).max(20);
const ticker = z.object({ symbol: z.string(), closeTime: fresh, lastPrice: positive,
  priceChangePercent: numeric, highPrice: positive, lowPrice: positive, volume: unsigned });
const pair = z.object({ symbol: z.string(), status: z.literal('TRADING'), isSpotTradingAllowed: z.literal(true),
  baseAsset: z.string(), quoteAsset: z.string() });

async function json(url: string, signal?: AbortSignal): Promise<unknown> {
  const timeout = AbortSignal.timeout(8_000);
  const result = await fetch(url, { redirect: 'error', signal: signal ? AbortSignal.any([signal, timeout]) : timeout });
  if (!result.ok) {
    await result.body?.cancel();
    if (result.status === 400 && url.startsWith(spot)) throw new RuntimeError(400, 'unsupported_market', '请核对 Binance 现货交易对。');
    throw new Error(`HTTP ${result.status}`);
  }
  return result.json();
}

export async function publicSpot(symbol: string, interval: Interval, limit = 300, options?: { signal?: AbortSignal }): Promise<MarketData> {
  const signal = options?.signal;
  const id = symbol.replace('/', '');
  const get = (path: string, extra = '') => json(`${spot}${path}?symbol=${encodeURIComponent(id)}${extra}`, signal);
  try {
    const [metadata, bars, summary, depth] = await Promise.all([
      get('exchangeInfo'), get('klines', `&interval=${interval}&limit=${limit}`), get('ticker/24hr'),
      get('depth', '&limit=20').then(data => z.object({ bids: side, asks: side }).parse(data)).catch(() => undefined),
    ]);
    signal?.throwIfAborted();
    const [item] = z.object({ symbols: z.tuple([pair]) }).parse(metadata).symbols;
    const { baseAsset: base, quoteAsset: quote } = item;
    const info = ticker.parse(summary);
    const market = { id: `binance:spot:${id}`, exchange: 'binance', type: 'spot', base, quote,
      exchangeSymbol: id, unifiedSymbol: `${base}/${quote}`, active: true } as const;
    if (item.symbol !== id || info.symbol !== id || !marketRequestMatches({ symbol: id, market }, symbol))
      throw new RuntimeError(400, 'unsupported_market', '交易对与现货市场标识不匹配。');
    const candles = candlesSchema.parse(bars).map(([ms, open, high, low, close, volume]) => ({ time: ms / 1000, open, high, low, close, volume }));
    const updatedAt = Math.floor(Date.now() / 1000);
    const values = chartSnapshotValues(candles);
    if (!values || candles.length > limit || liveSnapshotIssue({ interval, candles, capturedAt: updatedAt }) ||
        info.lastPrice > info.highPrice || info.lastPrice < info.lowPrice) throw new Error('Invalid snapshot');
    const warnings = [];
    if (!depth) warnings.push('现货订单簿暂不可用。');
    if (candles.length < limit) warnings.push(`本次仅取得 ${candles.length} 根 K 线。`);
    observeMarket('agentSpot', warnings.length ? 'partial' : 'available');
    return { symbol: id, market, source: 'binance', isDemo: false, interval, updatedAt, candles,
      indicators: values.indicators, ticker: { price: info.lastPrice, high: info.highPrice, low: info.lowPrice,
        change: info.priceChangePercent, volume: info.volume, window: '24h', observedAtMs: info.closeTime },
      ...(depth && { orderbook: depth }), ...(warnings.length && { warning: warnings.join(' ') }) };
  } catch (error) {
    signal?.throwIfAborted();
    if (error instanceof RuntimeError) throw error;
    observeMarket('agentSpot', 'unavailable');
    throw new RuntimeError(503, 'market_evidence_unavailable', 'Binance 现货不可用、数据过期或连续 K 线不足 60 根。请检查网络、时间和交易对。');
  }
}

const aggregateTrades = z.array(z.object({
  a: z.number().int().nonnegative().safe(), p: positive, q: positive,
  T: z.number().int().positive().safe(), m: z.boolean(),
})).min(1).max(1000);

/** Use the frozen spot snapshot's cutoff, never the latest trades after that cutoff.
 * Binance m=true means the buyer was maker, hence the seller was the aggressor. */
export const publicOrderFlow: OrderFlowProvider = async (symbol, source, asOfMs = Date.now(), signal, options, identity) => {
  signal?.throwIfAborted();
  if (source !== 'binance' || !Number.isSafeInteger(asOfMs) || asOfMs > Date.now() || Date.now() - asOfMs > 90_000)
    throw new RuntimeError(503, 'order_flow_unavailable', '主动成交需要同一时刻的 Binance 现货快照。');
  const id = symbol.replace('/', '');
  const encoded = encodeURIComponent(id);
  try {
    if (!identity) {
      const meta = await json(`${spot}exchangeInfo?symbol=${encoded}`, signal);
      const [item] = z.object({ symbols: z.tuple([pair]) }).parse(meta).symbols;
      if (item.symbol !== id) throw Error('Wrong instrument');
      identity = { base: item.baseAsset, quote: item.quoteAsset };
    }
    if (!identity.base || !identity.quote || identity.base + identity.quote !== id) throw Error('Wrong pair');
    const data = await json(`${spot}aggTrades?symbol=${encoded}&endTime=${asOfMs}&limit=1000`, signal);
    signal?.throwIfAborted();
    const rows = aggregateTrades.parse(data);
    if (rows.some((r, i) => r.T > asOfMs || i > 0 && (r.a <= rows[i-1].a || r.T < rows[i-1].T)))
      throw Error('Out-of-order trade sample');
    const flow = summarizeChartTrades(rows.map(r => ({ id: String(r.a), timeMs: r.T, price: r.p,
      quantity: r.q, side: r.m ? 'sell' : 'buy' })), symbol, identity.base, source, asOfMs, Date.now(),
      { ...options, publicBinanceQuote: identity.quote });
    observeMarket('agentOrderFlow', flow.status !== 'available' ? 'unavailable' : flow.idGapDetected ? 'partial' : 'available');
    return flow;
  } catch {
    signal?.throwIfAborted();
    observeMarket('agentOrderFlow', 'unavailable');
    throw new RuntimeError(503, 'order_flow_unavailable', '未取得有效的 Binance 现货主动成交样本。');
  }
};

const iso = (ms: number) => new Date(ms).toISOString();
const rateUnit = 'decimal-per-funding-period';
const funding = z.object({ fundingRate: numeric, ts: fresh, fundingTime: timestamp, nextFundingTime: timestamp.optional().catch(undefined) });
const premium = z.object({ symbol: z.string(), time: fresh, lastFundingRate: numeric, markPrice: positive, nextFundingTime: timestamp });

// Keep the instrument and exchange timestamp with each observation. One missing
// feed must not zero out a position or discard a different venue's valid data.
async function venueData(venue: DerivativesVenue['venue'], symbol: string, signal?: AbortSignal): Promise<DerivativesVenue | null> {
  const binance = venue === 'binance';
  const base = symbol.slice(0, -4);
  const instrument = binance ? symbol : `${base}-USDT-SWAP`;
  const swapQuery = `?instType=SWAP&instId=${instrument}`;
  const rateUrl = binance ? `${futures}premiumIndex?symbol=${symbol}` : `${swaps}funding-rate?instId=${instrument}`;
  const oiUrl = binance ? `${futures}openInterest?symbol=${symbol}` : `${swaps}open-interest${swapQuery}`;
  const markUrl = binance ? rateUrl : `${swaps}mark-price${swapQuery}`;
  const intervalUrl = `${futures}fundingInfo`;
  const read = async (url: string) => {
    const raw = await json(url, signal);
    if (binance) return z.object({ symbol: z.literal(instrument) }).passthrough().parse(raw);
    return z.object({ code: z.literal('0'), data: z.tuple([z.object({ instId: z.literal(instrument) }).passthrough()]) }).parse(raw).data[0];
  };
  const [rate, oi, mark, hours] = await Promise.all([
    read(rateUrl).then(row => binance ? premium.parse(row) : funding.parse(row)).catch(() => null),
    read(oiUrl).then(row => ({ value: unsigned.parse(binance ? row.openInterest : row.oiCcy), unit: binance ? 'native-quantity' : base,
      observedAt: iso(fresh.parse(binance ? row.time : row.ts)) })).catch(() => null),
    binance ? null : read(markUrl).then(row => ({ value: positive.parse(row.markPx), observedAt: iso(fresh.parse(row.ts)) })).catch(() => null),
    binance ? json(intervalUrl, signal).then(rows => z.array(z.object({ symbol: z.string(), fundingIntervalHours: positive })).parse(rows)
      .find(row => row.symbol === symbol)?.fundingIntervalHours).catch(() => undefined) : undefined,
  ]);
  if (!rate && !oi && !mark) return null;
  const price = rate && 'markPrice' in rate ? { value: rate.markPrice, observedAt: iso(rate.time) } : mark;
  const warnings = [];
  if (!oi) warnings.push('持仓量不可用或已过期。');
  if (!rate) warnings.push('资金费率不可用或已过期。');
  if (!price) warnings.push('标记价不可用或已过期。');
  const source = (endpoint: string, field: string, unitDescription: string) => ({ endpoint, field, timeField: binance ? 'time' : 'ts', unitDescription });
  const next = rate && ('time' in rate ? rate.nextFundingTime : rate.fundingTime);
  let fundingInterval: DerivativesVenue['fundingInterval'] = null;
  if (hours && hours <= 24) fundingInterval = { hours, observedAt: iso(Date.now()), timeBasis: 'received', kind: 'exchange-config',
    fromAt: null, toAt: null, endpoints: [intervalUrl], fields: ['fundingIntervalHours'], rule: 'Binance fundingIntervalHours' };
  if (rate && 'ts' in rate && rate.nextFundingTime) {
    const duration = (rate.nextFundingTime - rate.fundingTime) / 3600000;
    if (duration > 0 && duration <= 24) fundingInterval = { hours: duration, observedAt: iso(rate.ts), timeBasis: 'exchange',
      kind: 'schedule-difference', fromAt: iso(rate.fundingTime), toAt: iso(rate.nextFundingTime), endpoints: [rateUrl],
      fields: ['fundingTime', 'nextFundingTime'], rule: '(nextFundingTime - fundingTime) / 3600000' };
  }
  return { venue, instrument, warnings, fundingInterval,
    fundingRate: rate && { value: 'time' in rate ? rate.lastFundingRate : rate.fundingRate,
      unit: rateUnit, observedAt: iso('time' in rate ? rate.time : rate.ts) },
    fundingRateBasis: binance ? 'exchange-last-rate' : 'upcoming-estimate',
    nextFundingAt: next && next > Date.now() ? iso(next) : null,
    openInterest: oi, openInterestBasis: binance ? 'native-quantity' : 'coin', markPrice: price && { ...price, unit: 'USDT' },
    sources: { fundingRate: source(rateUrl, binance ? 'lastFundingRate' : 'fundingRate', rateUnit),
      nextFundingAt: source(rateUrl, binance ? 'nextFundingTime' : 'fundingTime', 'Unix ms'),
      openInterest: source(oiUrl, binance ? 'openInterest' : 'oiCcy', binance ? 'native-quantity' : base),
      markPrice: source(markUrl, binance ? 'markPrice' : 'markPx', 'USDT') } };
}

export async function publicDerivatives(requested: string, signal?: AbortSignal): Promise<Derivatives> {
  const symbol = requested.replace('/', '');
  const results = await Promise.all((['binance', 'okx'] as const).map(source => venueData(source, symbol, signal)));
  signal?.throwIfAborted();
  const venues = results.filter(item => item !== null);
  observeMarket('agentDerivatives', !venues.length ? 'unavailable' : venues.length < 2 || venues.some(v => v.warnings.length) ? 'partial' : 'available');
  if (!venues.length) throw new RuntimeError(503, 'derivatives_unavailable', '未取得有效的 Binance 或 OKX USDT 永续观测。请检查交易对、系统时间和网络。');
  const warnings = venues.flatMap(item => item.warnings.map(message => `${item.venue}: ${message}`));
  if (!results[0]) warnings.push('Binance USDT 永续观测不可用。');
  if (!results[1]) warnings.push('OKX USDT 永续观测不可用。');
  return { symbol, market: 'USDT-linear-perpetual', venues, warnings };
}
