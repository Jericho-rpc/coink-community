import type { MarketData } from '../../shared/types.ts';
import { continuousClosedCandles } from '../../shared/market-observation.ts';
import type { Pivot } from '../../shared/market-geometry.ts';
export { intervalSeconds } from '../../shared/market-time.ts';
export { findPivots, type Pivot } from '../../shared/market-geometry.ts';

/** Never join a structure across a missing bar or use an unfinished candle. */
export function closedContinuousBars(market: Pick<MarketData, 'candles' | 'interval' | 'updatedAt'>) {
  return continuousClosedCandles(market);
}

export function alternatingPivots(pivots: Pivot[]): Pivot[] {
  // OHLC cannot tell which extreme occurred first inside a two-sided pivot.
  const ambiguous = new Set(pivots.filter((p, i) => pivots[i + 1]?.index === p.index).map(p => p.index));
  const result: Pivot[] = [];
  for (const pivot of pivots) {
    if (ambiguous.has(pivot.index)) continue;
    const previous = result.at(-1);
    if (!previous || previous.kind !== pivot.kind) result.push(pivot);
    else if (pivot.kind === 'high' ? pivot.price > previous.price : pivot.price < previous.price) result[result.length - 1] = pivot;
  }
  return result;
}
