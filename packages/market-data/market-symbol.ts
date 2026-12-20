import { z } from 'zod';

/** Syntax only, never an assertion that a market exists or is currently trading. */
export const marketSymbolSyntax = /^[\p{L}\p{N}]{1,24}(?:\/[\p{L}\p{N}]{1,16})?$/u;
export function normalizeMarketSymbol(value: string): string {
  const symbol = value.trim().toUpperCase();
  if (symbol.length < 3 || !marketSymbolSyntax.test(symbol)) throw new Error('请选择有效的BASE/QUOTE或紧凑格式现货交易对');
  return symbol;
}
export const marketSymbolSchema = z.string().trim().toUpperCase().min(3).max(41).regex(marketSymbolSyntax, '请选择有效的现货交易对');
/** Compare a requested alias only against the identity resolved by the provider. */
export function marketRequestMatches(actual: { symbol: string; market?: { base: string; quote: string } }, requested: string): boolean {
  const value = normalizeMarketSymbol(requested);
  if (actual.market) {
    const compact = actual.market.base + actual.market.quote, unified = actual.market.base + '/' + actual.market.quote;
    return (actual.symbol === compact || actual.symbol === unified) && (value === compact || value === unified);
  }
  return actual.symbol === value;
}
/** For compact legacy records only. The live catalog remains authoritative for identity. */
export function splitMarketSymbol(value: string): { base: string; quote: string } | null {
  let symbol: string; try { symbol = normalizeMarketSymbol(value); } catch { return null; }
  if (symbol.includes('/')) { const [base, quote] = symbol.split('/'); return base && quote ? { base, quote } : null; }
  for (const quote of ['FDUSD', 'USDT', 'USDC', 'TUSD', 'BUSD', 'DAI', 'BTC', 'ETH', 'BNB', 'EUR', 'TRY', 'BRL', 'AUD', 'GBP', 'JPY', 'ZAR', 'RUB', 'IDRT', 'BIDR', 'UAH', 'PLN', 'RON', 'ARS', 'MXN', 'AEUR', 'EURI', 'USTC']) {
    if (symbol.endsWith(quote) && symbol.length > quote.length) return { base: symbol.slice(0, -quote.length), quote };
  }
  return null;
}

/** Manual monetary ledgers currently have a USDT accounting contract. */
export function isUsdtLedgerSymbol(value: unknown): value is string {
  return typeof value === 'string' && splitMarketSymbol(value)?.quote === 'USDT';
}
