import { z } from 'zod';

const seconds = z.number().int().positive().max(1e11);
const source = z.enum(['binance', 'okx', 'bybit']);
const status = z.enum(['live', 'stale', 'unavailable']);
export const savedMarketPriceScaleSchema = z.object({ mode: z.literal('tick-size'), tickSize: z.number().finite().positive(), basis: z.literal('exchange-market') }).strict();
export const savedMarketTickerSchema = z.object({
  price: z.number().finite().positive(), change: z.number().finite(), high: z.number().finite().positive(),
  low: z.number().finite().positive(), volume: z.number().finite().nonnegative(), window: z.enum(['24h', 'sample']).optional(),
  observedAtMs:z.number().int().positive().optional(),
}).strict().refine(v => v.high >= v.low && v.price >= v.low && v.price <= v.high);
export const savedMarketIdentitySchema = z.object({
  id: z.string().min(1).max(200), exchange: source, type: z.enum(['spot','perpetual']), base: z.string().min(1).max(24), quote: z.string().min(1).max(16),
  exchangeSymbol: z.string().min(1).max(80), unifiedSymbol: z.string().min(1).max(80), active: z.boolean().nullable(),
}).strict().refine(v => v.id === `${v.exchange}:${v.type}:${v.exchangeSymbol}` && v.unifiedSymbol === `${v.base}/${v.quote}`
  && (v.type === 'spot' || v.quote === 'USDT' && v.exchangeSymbol === (v.exchange === 'okx' ? `${v.base}-USDT-SWAP` : `${v.base}USDT`)));
export const savedMarketProvenanceSchema = z.object({
  adapter: z.enum(['ccxt', 'client-snapshot']), adapterVersion: z.string().min(1).max(80), endpoint: z.string().max(2048),
  verification: z.enum(['server-fetched', 'user-provided']), snapshotId: z.string().regex(/^[a-f0-9]{64}$/), fetchedAt: seconds,
}).strict().refine(v => v.adapter === 'ccxt' ? v.verification === 'server-fetched' : v.verification === 'user-provided');
export const savedMarketQualitySchema = z.object({
  status: z.enum(['live', 'partial', 'stale', 'unavailable']), mode: z.enum(['live', 'history', 'snapshot']), observedAt: seconds,
  exchangeTime: seconds.nullable(), lastCandleTime: seconds.nullable(), lastTradeTime: seconds.nullable(), candleClosed: z.boolean().nullable(),
  gaps: z.array(z.object({ from: seconds, to: seconds, missingBars: z.number().int().positive() }).strict().refine(v => v.to >= v.from)).max(1000),
  ticker: z.object({ status, observedAt: seconds.nullable(), exchangeTime: seconds.nullable(), window: z.enum(['24h','sample']) }).strict(),
  orderbook: z.object({ status, observedAt: seconds.nullable(), exchangeTime: seconds.nullable(), depth: z.number().int().nonnegative().max(10000) }).strict(),
  sourceFailures: z.array(z.object({ source, reason: z.enum(['restricted','rate_limited','timeout','network','invalid_data','unsupported','upstream','cooldown']), message: z.string().max(1000), observedAt: seconds, endpoint: z.string().max(2048).optional(), httpStatus: z.number().int().min(100).max(599).optional(), retryAt: seconds.optional() }).strict()).max(100),
  warnings: z.array(z.string().max(2000)).max(100),
}).strict();

/** Added metadata must fail closed if a saved record is damaged. Legacy absence is explicit. */
export const savedMarketMetadataSchema = z.object({ ticker: savedMarketTickerSchema.optional(), market: savedMarketIdentitySchema.optional(), quality: savedMarketQualitySchema.optional(), provenance: savedMarketProvenanceSchema.optional(), priceScale: savedMarketPriceScaleSchema.optional() });
