import type { Candle } from './types.ts';

export type Pivot = { index: number; price: number; kind: 'high' | 'low' };

export function findPivots(candles: Candle[], width = 2): Pivot[] {
  const pivots: Pivot[] = [];
  for (let i = width; i < candles.length - width; i++) {
    const neighbors = candles.slice(i - width, i + width + 1);
    if (neighbors.every((c, j) => j === width || c.high < candles[i].high)) pivots.push({ index: i, price: candles[i].high, kind: 'high' });
    if (neighbors.every((c, j) => j === width || c.low > candles[i].low)) pivots.push({ index: i, price: candles[i].low, kind: 'low' });
  }
  return pivots;
}
