import { t } from './i18n.ts';

/** Display names for venue ids (the part of an instrument id before the colon). */
const NAMES: Readonly<Record<string, string>> = {
  gateiospot:'Gate.io spot', krakenspot:'Kraken spot', kucoinspot:'KuCoin spot', htxspot:'HTX spot',
  aster: 'Aster', binance: 'Binance', binanceus: 'Binance US', binancespot: 'Binance spot', bitfinex: 'Bitfinex', bitget: 'Bitget', bitgetspot: 'Bitget spot', bitmart: 'BitMart', bitmex: 'BitMEX',
  bitstamp: 'Bitstamp', bitunix: 'Bitunix', bybit: 'Bybit', bybitspot: 'Bybit spot', coinbase: 'Coinbase', cryptocom: 'Crypto.com', deribit: 'Deribit', dydx: 'dYdX', gateio: 'Gate.io',
  hitbtc: 'HitBTC', htx: 'HTX', hyperliquid: 'Hyperliquid', kraken: 'Kraken', kucoin: 'KuCoin', mexc: 'MEXC', okx: 'OKX', okxspot: 'OKX spot', phemex: 'Phemex', poloniex: 'Poloniex', whitebit: 'WhiteBIT',
};

/** A short handle for a venue in popups: "binance-spot", "hyperliquid". */
export function venueSlug(id: string): string { return venueLabel(id).toLowerCase().replace(/\s+/g, '-'); }

export function venueLabel(id: string): string {
  const venue = id.split(':')[0]!;
  return NAMES[venue] ?? venue.replace(/^./, c => c.toUpperCase());
}

/** Translate only the UI suffix; slugs, instrument ids and exchange names stay stable. */
export function marketTitle(name: string): string {
  return name.replace(/ (spot|perpetual|perp)$/i, (_, kind: string) => ' ' + t(kind.toLowerCase()));
}

/**
 * One line colour per venue for panes that draw a line each (Long/Short, Funding's every venue), apart from each other on either theme (the
 * brands' own are black on two of them) and from the buy and sell colours; the venue's mark ends its line. Gate.io's is a magenta (its brand's blue
 * is Hyperliquid's; without one its Long/Short line was drawn in the text colour, 2026-12-04).
 */
export const VENUE_LINE: Readonly<Record<string, string>> = { binance: '#d4a106', bybit: '#e8590c', okx: '#7a5af8', bitget: '#0ca5b8', hyperliquid: '#3d8bfd', deribit: '#8d6e63', gateio: '#d6409f' };
