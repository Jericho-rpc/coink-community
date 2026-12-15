import { MARKET_LISTS, type CoinVenue, type ListRow } from '../../third-party/liquidity-mapper-fast/src/shared/coins.ts';
import { MARKET_INTERVALS } from '../../shared/market-intervals.ts';
import type { MarketCatalogItem, PublicMarketSource } from '../../shared/market-data.ts';
import { splitMarketSymbol } from '../../shared/market-symbol.ts';
import { PORTFOLIO_QUOTE_FRESH_SECONDS, type PortfolioQuotes } from '../../shared/portfolio.ts';
import { directGet, venues, type MarketChoice } from './mapper.ts';

type RecordValue = Record<string, unknown>;
type Catalog = { source: PublicMarketSource; items: MarketCatalogItem[] };
const BINANCE_SPOT_INFO = 'https://api.binance.com/api/v3/exchangeInfo';
const checked = /^[\p{L}\p{N}]+$/u;
const record = (value: unknown): RecordValue | undefined => value && typeof value === 'object' && !Array.isArray(value) ? value as RecordValue : undefined;
const rows = (value: unknown): RecordValue[] => Array.isArray(value) ? value.flatMap(value => { const row = record(value); return row ? [row] : []; }) : [];
const text = (value: unknown) => typeof value === 'string' ? value : '';
const listId = (source: PublicMarketSource, type: MarketChoice['type']): CoinVenue => type === 'spot' ? `${source}spot` : source;

async function readList(venue: CoinVenue, get: ReturnType<typeof directGet>, now: number) {
  const { urls, read } = MARKET_LISTS[venue];
  const body = await Promise.all(urls.map(({ url, init }) => get(url, init)));
  return { listings: read(body, now), body: body[0] };
}

function catalogItem(source: PublicMarketSource, type: MarketChoice['type'], base: string, quote: string, exchangeSymbol: string, active: boolean | null): MarketCatalogItem | undefined {
  if (!checked.test(base) || !checked.test(quote) || base.length > 24 || quote.length > 16 || (base + quote).length < 3 || base !== base.toUpperCase() || quote !== quote.toUpperCase()) return;
  const symbol = base + quote, unifiedSymbol = `${base}/${quote}`;
  const expected = source === 'okx' ? `${base}-${quote}${type === 'perpetual' ? '-SWAP' : ''}` : symbol;
  if (exchangeSymbol !== expected || type === 'perpetual' && quote !== 'USDT') return;
  return {
    id: `${source}:${type}:${exchangeSymbol}`, exchange: source, type, base, quote, exchangeSymbol, unifiedSymbol, active,
    symbol, label: unifiedSymbol, supportedIntervals: [...MARKET_INTERVALS], pricePrecision: null, amountPrecision: null,
  };
}

function tickerItem(source: PublicMarketSource, type: MarketChoice['type'], row: ListRow) {
  const exchangeSymbol = row.listing.symbol;
  const suffix = source === 'okx' ? (type === 'perpetual' ? '-USDT-SWAP' : '-USDT') : 'USDT';
  // The upstream coin name can omit a multiplier, but the user's symbol must preserve the actual listing.
  return exchangeSymbol.endsWith(suffix)
    ? catalogItem(source, type, exchangeSymbol.slice(0, -suffix.length), 'USDT', exchangeSymbol, null)
    : undefined;
}

function unique(items: (MarketCatalogItem | undefined)[]): MarketCatalogItem[] {
  return [...new Map(items.flatMap(item => item ? [[item.id, item] as const] : [])).values()];
}

/** Query one venue at a time. Searching, paginating and favoriting an obtained list are local operations. */
export async function readMarketDirectory(choice: MarketChoice, signal: AbortSignal, get = directGet(signal, choice.source === 'auto' ? 4500 : 9000)): Promise<Catalog> {
  const choices = choice.source === 'auto' ? venues : [choice.source];
  for (const source of choices) {
    signal.throwIfAborted();
    if (source === 'binance' && choice.type === 'spot') {
      try {
        const instruments = rows(record(await get(BINANCE_SPOT_INFO))?.symbols);
        signal.throwIfAborted();
        const items = unique(instruments.map(row => {
          const status = text(row.status);
          const active = row.isSpotTradingAllowed === false || status === 'HALT' || status === 'BREAK' ? false : status === 'TRADING' ? true : null;
          return catalogItem(source, 'spot', text(row.baseAsset), text(row.quoteAsset), text(row.symbol), active);
        }));
        if (items.length) return { source, items };
      } catch { signal.throwIfAborted(); }
    }
    try {
      const { listings } = await readList(listId(source, choice.type), get, Date.now());
      signal.throwIfAborted();
      const items = unique(listings.sort((a, b) => b.volumeUsd - a.volumeUsd).map(row => tickerItem(source, choice.type, row)));
      if (items.length) return { source, items };
    } catch { signal.throwIfAborted(); }
  }
  throw new Error('交易所目录暂不可用');
}

function spotQuotes(source: PublicMarketSource, body: unknown): Map<string, { price: number; at: number }> {
  const result = record(body);
  const tickers = source === 'binance' ? rows(body) : source === 'okx' ? rows(result?.data) : rows(record(result?.result)?.list);
  const quotes = new Map<string, { price: number; at: number }>(), duplicates = new Set<string>();
  for (const row of tickers) {
    const id = text(source === 'okx' ? row.instId : row.symbol);
    if (quotes.has(id)) duplicates.add(id);
    quotes.set(id, {
      price: Number(source === 'okx' ? row.last : row.lastPrice),
      at: Number(source === 'binance' ? row.closeTime : source === 'okx' ? row.ts : result?.time),
    });
  }
  for (const id of duplicates) quotes.delete(id);
  return quotes;
}

/** Ledger prices are USDT spot references. Every request asks for the public market's entire batch. */
export async function readPortfolioQuotes(symbols: readonly string[], signal: AbortSignal, get = directGet(signal, 4000)): Promise<PortfolioQuotes> {
  const requested = new Map<string, string>();
  for (const alias of new Set(symbols)) {
    const pair = splitMarketSymbol(alias);
    if (pair?.quote === 'USDT') requested.set(alias, pair.base + pair.quote);
  }
  if (!requested.size) throw new Error('没有 USDT 现货估值交易对');

  let best: PortfolioQuotes | undefined;
  for (const source of venues) {
    signal.throwIfAborted();
    try {
      const { listings, body } = await readList(listId(source, 'spot'), get, Date.now());
      signal.throwIfAborted();
      const now = Date.now();
      const quotes = spotQuotes(source, body);
      const prices = new Map<string, { price: number; at: number }>();
      for (const row of listings) {
        const item = tickerItem(source, 'spot', row);
        const quote = quotes.get(row.listing.symbol);
        if (!item || !quote) continue;
        const { at, price } = quote;
        if (Number.isSafeInteger(at) && at <= now + 60_000 && at >= now - PORTFOLIO_QUOTE_FRESH_SECONDS * 1000 && Number.isFinite(price) && price > 0) prices.set(item.symbol, quote);
      }
      let oldest = now;
      const items = [...requested].flatMap(([symbol, compact]) => {
        const quote = prices.get(compact);
        if (!quote) return [];
        oldest = Math.min(oldest, quote.at);
        return [{ symbol, price: quote.price }];
      });
      if (!items.length) continue;
      const snapshot = { items, source, isDemo: false, updatedAt: Math.floor(oldest / 1000) };
      if (items.length === requested.size) return snapshot;
      if (!best || items.length > best.items.length) best = snapshot;
    } catch { signal.throwIfAborted(); }
  }
  if (best) return best;
  throw new Error('公开现货报价暂不可用');
}
