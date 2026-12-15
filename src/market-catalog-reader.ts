import { z } from 'zod';
import { MARKET_INTERVALS } from '../shared/market-intervals';
import { readMarketCatalogCursor } from '../shared/market-catalog';
import type { MarketCatalog } from '../shared/market-data';
import { marketSymbolSyntax } from '../shared/market-symbol';
import { savedMarketPriceScaleSchema } from '../shared/market-metadata';

export const marketCatalogItemSchema = z.object({
  id: z.string().min(1).max(120), exchange: z.literal('binance'), type: z.literal('spot'),
  base: z.string().min(1).max(24).regex(/^[\p{L}\p{N}]+$/u), quote: z.string().min(1).max(16).regex(/^[\p{L}\p{N}]+$/u), symbol: z.string().min(3).max(41),
  exchangeSymbol: z.string().min(1).max(60).regex(/^[\p{L}\p{N}]+$/u), unifiedSymbol: z.string().min(3).max(41).regex(marketSymbolSyntax), label: z.string().min(1).max(100),
  active: z.boolean().nullable(), supportedIntervals: z.array(z.enum(MARKET_INTERVALS)).min(1).max(8),
  pricePrecision: z.number().finite().nonnegative().nullable(), amountPrecision: z.number().finite().nonnegative().nullable(),
  priceScale: savedMarketPriceScaleSchema.optional(),
}).refine(item => item.id === 'binance:spot:' + item.exchangeSymbol && item.symbol === item.base + item.quote
  && item.unifiedSymbol === item.base + '/' + item.quote && item.label === item.unifiedSymbol
  && item.base === item.base.toUpperCase() && item.quote === item.quote.toUpperCase()
  && new Set(item.supportedIntervals).size === item.supportedIntervals.length);
const hash = z.string().regex(/^[a-f0-9]{64}$/);
const schema = z.object({
  items: z.array(marketCatalogItemSchema).max(200), total: z.number().int().nonnegative().max(100_000),
  nextCursor: z.string().min(1).max(160).nullable(), observedAt: z.number().int().positive(),
  source: z.literal('binance'), isStale: z.boolean(), warning: z.string().max(1000).optional(), retryAt: z.number().int().positive().optional(),
  revision: hash, scope: hash, offset: z.number().int().nonnegative().max(100_000),
  query: z.string().max(80), quote: z.string().max(16).nullable(), includeInactive: z.boolean(),
});
export type CatalogRequest = { query: string; limit: number; cursor?: string; quote?: string; includeInactive?: boolean };
/** Reject whole contradictory pages; deduplication must not hide skipped rows. */
export function readMarketCatalogPage(value: unknown, request: CatalogRequest, now = Math.floor(Date.now() / 1000)): MarketCatalog {
  const result = schema.safeParse(value), invalid = () => { throw new Error('交易对目录响应与当前查询或分页不一致，请重新加载目录。'); };
  if (!result.success) return invalid();
  const page = result.data;
  const query = request.query.trim().toUpperCase(), quote = request.quote?.trim().toUpperCase() || null;
  if (page.query !== query || page.quote !== quote || page.includeInactive !== (request.includeInactive === true)
    || page.observedAt > now + 5 || now - page.observedAt > 86400 || !Number.isInteger(request.limit) || request.limit < 1 || request.limit > 200
    || page.items.length > request.limit || page.offset > page.total
    || page.items.length !== Math.min(request.limit, page.total - page.offset)
    || new Set(page.items.map(item => item.id)).size !== page.items.length) return invalid();
  let previous: ReturnType<typeof readMarketCatalogCursor> | undefined;
  try { if (request.cursor !== undefined) previous = readMarketCatalogCursor(request.cursor); }
  catch { return invalid(); }
  if (page.offset !== (previous?.offset ?? 0) || previous && (previous.revision !== page.revision || previous.scope !== page.scope)) return invalid();
  if (page.items.some(item => !page.includeInactive && item.active === false || quote && item.quote !== quote
    || query && ![item.symbol,item.unifiedSymbol,item.base,item.quote].some(text => text.toUpperCase().includes(query)))) return invalid();
  const end = page.offset + page.items.length;
  if (end < page.total) {
    try { const next = readMarketCatalogCursor(page.nextCursor ?? ''); if (next.offset !== end || next.revision !== page.revision || next.scope !== page.scope) return invalid(); }
    catch { return invalid(); }
  } else if (page.nextCursor !== null) return invalid();
  return page;
}
export function appendMarketCatalogPage(previous: MarketCatalog, page: MarketCatalog): MarketCatalog {
  if (!previous.nextCursor || previous.revision !== page.revision || previous.scope !== page.scope || previous.total !== page.total
    || previous.query !== page.query || previous.quote !== page.quote || previous.includeInactive !== page.includeInactive
    || page.offset !== previous.items.length || previous.items.some(item => page.items.some(next => next.id === item.id)))
    throw new Error('目录版本或分页顺序已变化，未拼接旧列表。请重新加载目录。');
  return { ...page, offset: 0, observedAt: Math.min(previous.observedAt, page.observedAt), isStale: previous.isStale || page.isStale,
    ...(previous.isStale && previous.warning ? { warning: previous.warning } : {}), items: [...previous.items, ...page.items] };
}
