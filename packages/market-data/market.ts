import type { PublicMarketSource } from '../../shared/market-data.ts';
import { MARKET_INTERVALS } from '../../shared/market-intervals.ts';
import type { Interval, MarketData } from '../../shared/types.ts';
import { RuntimeError } from '../../server/runtime-error.ts';

export const SYMBOLS = ['BTCUSDT', 'ETHUSDT', 'SOLUSDT', 'BNBUSDT', 'XRPUSDT', 'DOGEUSDT', 'AVAXUSDT', 'LINKUSDT', 'SUIUSDT', 'TONUSDT'] as const;
export const INTERVALS = MARKET_INTERVALS;

export function serverMarketDisabled() {
  return new RuntimeError(503, 'server_market_disabled', '服务端行情已停用。请在图表中连接交易所公共行情。');
}

/** Default for features without a browser snapshot. Offline callers may supply their own data. */
export async function getMarket(_symbol: string, _interval: Interval, _limit?: number, _options?: { source?: PublicMarketSource }): Promise<MarketData> {
  throw serverMarketDisabled();
}
