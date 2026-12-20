import type { MarketData } from '../../shared/types.ts';

export type PublicMarketStreamEvent =
  | { type: 'market'; transport: 'ccxt-websocket'; sequence: number; market: MarketData & { snapshotToken: string } }
  | { type: 'status'; transport: 'ccxt-websocket'; phase: 'connecting' | 'recovering' | 'unavailable'; notice: string; retryAt?: number }
  | { type: 'heartbeat'; at: number };
export const MARKET_STREAM_MAX_KEYS = 8;
export const MARKET_STREAM_EMIT_MS = 2000;
