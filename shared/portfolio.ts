import type { DataSource, Position } from './types.ts';
import { isUsdtLedgerSymbol } from './market-symbol.ts';

export type PortfolioQuotes = { items: { symbol: string; price: number }[]; source: DataSource; isDemo: boolean; updatedAt: number; warning?: string };
export const PORTFOLIO_QUOTE_FRESH_SECONDS = 90;

/** Value one portfolio from one fresh quote batch; a missing price is unknown. */
export function portfolioValuation<T extends Pick<Position, 'id' | 'symbol' | 'direction' | 'entry' | 'quantity'>>(positions: T[], snapshot: PortfolioQuotes | null, now = Date.now() / 1000) {
  const validSource = snapshot && ['binance', 'okx', 'bybit', 'demo'].includes(snapshot.source) && snapshot.isDemo === (snapshot.source === 'demo');
  const validTime = snapshot && Number.isFinite(snapshot.updatedAt) && snapshot.updatedAt > 0 && snapshot.updatedAt <= now + 60;
  const stale = Boolean(validTime && now - snapshot!.updatedAt > PORTFOLIO_QUOTE_FRESH_SECONDS);
  const available = Boolean(validSource && !snapshot!.isDemo && validTime && !stale && Array.isArray(snapshot!.items));
  const prices = new Map<string, number>(), duplicates = new Set<string>();
  if (available) for (const row of snapshot!.items) {
    if (!row || typeof row.symbol !== 'string' || !Number.isFinite(row.price) || row.price <= 0) continue;
    if (prices.has(row.symbol)) duplicates.add(row.symbol);
    prices.set(row.symbol, row.price);
  }
  for (const symbol of duplicates) prices.delete(symbol);
  const rows = positions.map(position => {
    const price = isUsdtLedgerSymbol(position.symbol) ? prices.get(position.symbol) : undefined;
    const candidate = price !== undefined && Number.isFinite(position.entry) && position.entry > 0 && Number.isFinite(position.quantity) && position.quantity > 0 && ['long', 'short'].includes(position.direction)
      ? (price - position.entry) * position.quantity * (position.direction === 'short' ? -1 : 1) : undefined;
    const pnl = candidate !== undefined && Number.isFinite(candidate) ? candidate : undefined;
    return { position, price, pnl };
  });
  const missingCount = rows.filter(row => row.pnl === undefined).length;
  const total = rows.reduce((sum, row) => sum + (row.pnl ?? 0), 0);
  const totalPnl = !missingCount && Number.isFinite(total) ? total : undefined;
  return { rows, totalPnl, missingCount, stale, available, source: validSource ? snapshot!.source : undefined, isDemo: Boolean(validSource && snapshot!.isDemo), updatedAt: validTime ? snapshot!.updatedAt : undefined };
}
