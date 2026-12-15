import type { Candle, Interval } from './types.ts';

export type PublicMarketSource = 'binance' | 'okx' | 'bybit';
/** Public market metadata, separate from stable exchange/market identity. */
export type MarketPriceScale = { mode: 'tick-size'; tickSize: number; basis: 'exchange-market' };
export type MarketIdentity = {
  id: string; exchange: PublicMarketSource; type: 'spot' | 'perpetual'; base: string; quote: string;
  exchangeSymbol: string; unifiedSymbol: string; active: boolean | null;
};
export type CandleGap = { from: number; to: number; missingBars: number };
export type MarketSourceFailure = {
  source: PublicMarketSource; reason: 'restricted' | 'rate_limited' | 'timeout' | 'network' | 'invalid_data' | 'unsupported' | 'upstream' | 'cooldown';
  message: string; observedAt: number; endpoint?: string; httpStatus?: number; retryAt?: number;
};
export type MarketQuality = {
  status: 'live' | 'partial' | 'stale' | 'unavailable';
  mode: 'live' | 'history' | 'snapshot'; observedAt: number; exchangeTime: number | null; lastCandleTime: number | null;
  lastTradeTime: number | null; candleClosed: boolean | null; gaps: CandleGap[];
  ticker: { status: 'live' | 'unavailable' | 'stale'; observedAt: number | null; exchangeTime: number | null; window: '24h' | 'sample' };
  orderbook: { status: 'live' | 'unavailable' | 'stale'; observedAt: number | null; exchangeTime: number | null; depth: number };
  sourceFailures: MarketSourceFailure[]; warnings: string[];
};
export type MarketProvenance = {
  adapter: 'ccxt' | 'client-snapshot'; adapterVersion: string; endpoint: string; verification: 'server-fetched' | 'user-provided';
  snapshotId: string; fetchedAt: number;
};
export type MarketCatalogItem = MarketIdentity & {
  symbol: string; label: string; supportedIntervals: Interval[];
  pricePrecision: number | null; amountPrecision: number | null;
  priceScale?: MarketPriceScale;
};
export type MarketCatalog = {
  items: MarketCatalogItem[]; total: number; nextCursor: string | null; observedAt: number;
  source: 'binance'; isStale: boolean; warning?: string; retryAt?: number;
  revision: string; scope: string; offset: number;
  query: string; quote: string | null; includeInactive: boolean;
};
export type MarketHistoryPage = {
  symbol: string; interval: Interval; source: PublicMarketSource; market: MarketIdentity; candles: Candle[];
  priceScale?: MarketPriceScale;
  quality: MarketQuality; provenance: MarketProvenance;
  pagination: { since: number | null; until: number; nextSince: number | null; nextUntil: number | null; hasMore: boolean | null; exhausted: boolean; returned: number; requested: number };
};
