import type { MarketIdentity, PublicMarketSource } from '../../shared/market-data';
import type { Candle, Interval } from '../../shared/types';

export type FeedTarget = {
  source: PublicMarketSource;
  type: MarketIdentity['type'];
  symbol: string;
  interval: Interval;
  base: string;
  quote: string;
  exchangeSymbol: string;
  contractSize?: number;
};

export type TapeTrade = { id: string; time: number; price: number; size: number; side: 'buy' | 'sell' };
export type Book = { bids: [number, number][]; asks: [number, number][] };
export type Pulse = {
  observedMs?: number;
  book?: Book; bookAt?: number; exchangeBookAt?: number; trades: TapeTrade[];
  oi?: number; funding?: number; fundingHours?: number; nextFunding?: number;
  rtt?: number; clockSkew?: number; taker?: { buy: number; sell: number; seconds: number };
};
export type WorkerUpdate = { kind: 'pulse'; pulse: Pulse } | Extract<FeedEvent, {kind: 'status' | 'candle'}>;
export type FeedEvent =
  | { kind: 'status'; state: 'connecting' | 'open' | 'closed' }
  | { kind: 'candle'; candle: Candle; at: number; receivedOnly?: boolean }
  | { kind: 'trades'; trades: TapeTrade[]; at: number }
  | { kind: 'book'; book: Book | null; at: number }
  | { kind: 'metrics'; oi?: number; funding?: number; at: number };
