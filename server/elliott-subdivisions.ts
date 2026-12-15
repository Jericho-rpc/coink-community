import type { Candle, Interval } from '../shared/types.ts';
import { nextCandleTime } from '../shared/market-intervals.ts';
import type { ElliottSubdivisionLeg, ElliottSubdivisions } from '../shared/chart.ts';
import { atr } from '../shared/indicators.ts';
import { alternatingPivots, findPivots, type Pivot } from './market-geometry.ts';
import { pivotPoint } from './pattern-observation.ts';

// A finite, explicitly named level of necessary internal price conditions.
// It does not infer the unobserved subdivisions of those internal legs.
export function elliottSubdivisions(bars: Candle[], turns: Pivot[], outerWidth: 2 | 5 | 10, observedIndex: number, interval: Interval, mode: boolean | 'flat' | 'triangle' | 'ending-diagonal'): ElliottSubdivisions {
  const prefix = bars.slice(0, observedIndex + 1), scales = atr(prefix);
  const widths = ([1, 2, 5] as const).filter(width => width < outerWidth);
  const pivotSets = widths.map(width => ({ width, pivots: findPivots(prefix, width) }));
  const impulse = mode === true;
  const expected: (3 | 5)[] = impulse ? [5, 3, 5, 3, 5] : mode === 'triangle' || mode === 'ending-diagonal' ? [3, 3, 3, 3, 3] : mode === 'flat' ? [3, 3, 5] : [5, 3, 5];
  const names = impulse || mode === 'ending-diagonal' ? ['1', '2', '3', '4', '5'] : mode === 'triangle' ? ['A', 'B', 'C', 'D', 'E'] : ['A', 'B', 'C'];
  const legs: ElliottSubdivisionLeg[] = turns.slice(1).map((end, index) => {
    const start = turns[index], needed = expected[index];
    const leg: ElliottSubdivisionLeg = { wave: names[index], expected: needed,
      from: pivotPoint(bars, start), to: pivotPoint(bars, end), state: 'unresolved', scans: [] };
    for (const { width, pivots } of pivotSets) {
      // Build only from the parent's observed prefix. Later pivots cannot
      // replace an interior point in this saved decomposition.
      const raw = pivots.filter(p => p.index >= start.index && p.index <= end.index);
      const chain = alternatingPivots(raw);
      const scan: ElliottSubdivisionLeg['scans'][number] = { pivotWidth: width, pivots: chain.length, outcome: 'endpoint-unresolved' };
      leg.scans.push(scan);
      if (raw.some((p, i) => raw[i + 1]?.index === p.index)) { scan.outcome = 'ambiguous-order'; continue; }
      if (chain[0]?.index !== start.index || chain[0]?.kind !== start.kind || chain.at(-1)?.index !== end.index || chain.at(-1)?.kind !== end.kind) continue;
      if (chain.length !== needed + 1) { scan.outcome = 'count-mismatch'; continue; }
      const knownIndex = end.index + width, scale = scales[knownIndex];
      if (!(scale !== null && scale > 0)) { scan.outcome = 'amplitude-insufficient'; continue; }
      const lengths = chain.slice(1).map((p, i) => Math.abs(p.price - chain[i].price));
      if (lengths.some(length => length < scale * .25)) { scan.outcome = 'amplitude-insufficient'; continue; }
      const e = Math.max(Number.EPSILON * 32 * Math.max(...chain.map(p => Math.abs(p.price))), scale * 1e-8);
      const bounded = chain.slice(1).every((p, i) => {
        const a = chain[i], low = Math.min(a.price, p.price), high = Math.max(a.price, p.price);
        return prefix.slice(a.index, p.index + 1).every(c => c.low >= low - e && c.high <= high + e);
      });
      const direction = end.price > start.price ? 1 : -1, prices = chain.map(p => direction * p.price);
      const valid = needed === 5
        ? prices[2] > prices[0] + e && prices[3] > prices[1] + e && prices[4] > prices[1] + e && prices[5] > prices[3] + e && lengths[2] + e >= Math.min(lengths[0], lengths[4])
        : prices[2] > prices[0] + e && prices[3] > prices[1] + e;
      if (!bounded || !valid) { scan.outcome = 'price-rule-mismatch'; continue; }
      scan.outcome = 'matched';
      const observedAt = nextCandleTime(prefix[knownIndex].time, interval);
      leg.state = 'matched';
      leg.match = { pivotWidth: width, observedAt, formationScale: { atr: scale, period: 14, closedAt: observedAt },
        pattern: needed === 5 ? 'five-outer' : 'three-outer', points: chain.map(p => pivotPoint(prefix, p)),
        pointLabels: needed === 5 ? ['0', 'i', 'ii', 'iii', 'iv', 'v'] : ['0', 'a', 'b', 'c'] };
      break;
    }
    return leg;
  });
  const matched = legs.filter(leg => leg.state === 'matched').length;
  return { rule: 'one-level-v1', checkedAt: nextCandleTime(prefix.at(-1)!.time, interval), depth: 1, expected,
    state: matched === expected.length ? 'matched' : matched ? 'partial' : 'unresolved', legs };
}
