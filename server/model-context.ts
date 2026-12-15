import type { Candle } from '../shared/types.ts';

/** Preserve every quoted value while avoiding repeated OHLCV keys in model input. */
export function chartContextForModel<T extends { candles: readonly Candle[] }>(context: T) {
  return {
    ...context,
    candles: {
      format: 'ohlcv-columns-v1' as const,
      columns: ['time', 'open', 'high', 'low', 'close', 'volume'] as const,
      rows: context.candles.map(candle => [candle.time, candle.open, candle.high, candle.low, candle.close, candle.volume]),
    },
  };
}
