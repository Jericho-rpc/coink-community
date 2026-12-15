import { nextCandleTime } from '../shared/market-intervals.ts';
import type { ChanCandleCenterGeometry } from '../shared/chart.ts';
import type { MarketData } from '../shared/types.ts';
import { closedContinuousBars, intervalSeconds } from './market-geometry.ts';

/** Lesson 17's finite recursion base: three consecutive unit candles overlap.
 * Enumerate the minimal witnesses, rather than inventing movement endpoints or
 * merging adjacent witnesses into a completed higher-level movement. */
export function chanCandleCenters(market: Pick<MarketData, 'candles' | 'interval' | 'updatedAt'>): ChanCandleCenterGeometry[] {
  const bars = closedContinuousBars(market), step = intervalSeconds[market.interval];
  if (!Number.isFinite(market.updatedAt) || !Number.isFinite(step) || step <= 0
    || bars.some(bar => ![bar.time, bar.low, bar.high].every(Number.isFinite)
      || bar.low <= 0 || bar.low > bar.high)) throw new Error('最低级别中枢需要有效的已收盘K线');
  const centers: ChanCandleCenterGeometry[] = [];
  for (let i = 0; i + 2 < bars.length; i++) {
    const members = bars.slice(i, i + 3);
    const low = Math.max(...members.map(bar => bar.low)), high = Math.min(...members.map(bar => bar.high));
    // Same positive-width convention as the structural center scanner. A
    // single touching price cannot supply a rectangle with a price interval.
    if (low >= high) continue;
    centers.push({ rule: 'minimum-three-candle-overlap-v1', interval: market.interval,
      low, high, formedAt: nextCandleTime(members[2].time, market.interval),
      candles: members.map(bar => ({ time: bar.time, low: bar.low, high: bar.high })) as ChanCandleCenterGeometry['candles'] });
  }
  return centers;
}
