import type { Candle } from '../shared/types.ts';
import type { ChartPoint, PatternPriorTrend, PatternVolume } from '../shared/chart.ts';
import { findPivots, type Pivot } from './market-geometry.ts';

/** Yield each window when its final pivot first becomes knowable, before a
 * later same-side pivot can replace that endpoint in the alternating chain. */
export function* observedPivotWindows(bars: Candle[], count: number, width = 2) {
  const pivots = findPivots(bars, width), turns: Pivot[] = [];
  const ambiguous = new Set(pivots.filter((p, i) => pivots[i + 1]?.index === p.index).map(p => p.index));
  for (const pivot of pivots) {
    if (ambiguous.has(pivot.index)) continue;
    const previous = turns.at(-1);
    if (previous?.kind === pivot.kind) {
      if (!(pivot.kind === 'high' ? pivot.price > previous.price : pivot.price < previous.price)) continue;
      turns[turns.length - 1] = pivot;
    } else turns.push(pivot);
    if (turns.length >= count) yield { group: turns.slice(-count), preceding: turns.slice(0, -count).slice(-64), observedIndex: pivot.index + width };
  }
}

export const pivotPoint = (bars: Candle[], p: Pivot): ChartPoint => ({ time: bars[p.index].time, price: p.price });

export function reversalPriorTrend(bars: Candle[], preceding: Pivot[], outward: number, buffer: number): PatternPriorTrend {
  const highs = preceding.filter(p => p.kind === 'high').slice(-2), lows = preceding.filter(p => p.kind === 'low').slice(-2);
  return { status: highs.length < 2 || lows.length < 2 ? 'insufficient'
    : outward * (highs[1].price - highs[0].price) > buffer && outward * (lows[1].price - lows[0].price) > buffer ? 'supported' : 'unsupported',
    highs: highs.map(p => pivotPoint(bars, p)), lows: lows.map(p => pivotPoint(bars, p)) };
}

export function reversalVolume(bars: Candle[], index: number): PatternVolume {
  const baseline = index < 0 ? [] : bars.slice(Math.max(0, index - 20), index);
  const actual = index < 0 ? undefined : bars[index].volume;
  const usable = baseline.length === 20 && baseline.every(c => c.volume > 0) && actual !== undefined && actual > 0;
  const baselineMean = usable ? baseline.reduce((sum, c) => sum + c.volume, 0) / 20 : undefined;
  const ratio = baselineMean && actual !== undefined ? actual / baselineMean : undefined;
  return { baselineBars: baseline.length, baselineMean, breakVolume: actual, ratio, expanded: ratio !== undefined && ratio >= 1.5 };
}
