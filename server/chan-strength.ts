import { ema } from '../shared/indicators.ts';
import type { Candle, Interval } from '../shared/types.ts';
import { intervalDurationHint, isCandleTimeAligned, nextCandleTime } from '../shared/market-intervals.ts';
import type { ChanLegStrength, ChanStrengthComparison, ChanStrengthLeg } from '../shared/chart.ts';
import type { ChanUnit } from './chan-segments.ts';
import { validChanRange } from '../shared/chan-range.ts';
import { chanMacdMiddleObserver, type ChanMiddleObserver } from './chan-macd-middle.ts';

export type ChanStrengthMeasurer = ((unit: ChanUnit) => ChanLegStrength) & { middle?: ChanMiddleObserver };

/** One continuous closed-bar series, shared with the chart's 12/26/9 MACD.
 * No endpoint is expanded to include subsequent confirmation bars. */
export function chanStrengthMeasurer(bars: Candle[], interval: Interval) {
  const secondsPerBar = intervalDurationHint[interval];
  if (!secondsPerBar) throw new Error('力度计算需要有效K线周期');
  for (let i = 0; i < bars.length; i++) {
    const b = bars[i];
    if (![b.time, b.open, b.high, b.low, b.close].every(Number.isFinite) || !Number.isSafeInteger(b.time)
      || b.low <= 0 || b.high < Math.max(b.open, b.close) || b.low > Math.min(b.open, b.close)
      || !isCandleTimeAligned(b.time, interval)
      || i > 0 && b.time !== nextCandleTime(bars[i - 1].time, interval)) throw new Error('力度计算只接受连续有效的已收盘K线');
  }
  const close = bars.map(b => b.close), fast = ema(close, 12), slow = ema(close, 26);
  const dif = close.map((_, i) => fast[i] !== null && slow[i] !== null ? fast[i]! - slow[i]! : null);
  const firstDif = dif.findIndex(v => v !== null), deaValues = ema(dif.filter((v): v is number => v !== null), 9);
  const dea = dif.map((_, i) => firstDif >= 0 && i >= firstDif ? deaValues[i - firstDif] : null);
  const histogram = dif.map((v, i) => v !== null && dea[i] !== null ? v - dea[i]! : null);
  const indices = new Map(bars.map((b, i) => [b.time, i])), closes = new Set(bars.map(b => nextCandleTime(b.time, interval)));
  const measure = (unit: ChanUnit): ChanLegStrength => {
    const start = indices.get(unit.from.time), end = indices.get(unit.to.time);
    if (start === undefined || end === undefined || start >= end || !Number.isSafeInteger(unit.confirmedAt)
      || !closes.has(unit.confirmedAt)
      || unit.confirmedAt < nextCandleTime(unit.to.time, interval) || unit.confirmedAt > nextCandleTime(bars.at(-1)!.time, interval)
      || ![unit.from.price, unit.to.price].every(v => Number.isFinite(v) && v > 0)
      || unit.from.price === unit.to.price
      || unit.from.price < bars[start].low || unit.from.price > bars[start].high
      || unit.to.price < bars[end].low || unit.to.price > bars[end].high) throw new Error('力度锚点或确认时间不属于本份连续已收盘样本');
    const direction = unit.to.price > unit.from.price ? 'up' : 'down', values = histogram.slice(start, end + 1);
    const valid = values.filter((v): v is number => v !== null), change = unit.to.price - unit.from.price;
    let macd: ChanLegStrength['macd'] = { status: 'insufficient-history', validBars: valid.length };
    if (valid.length === values.length) {
      const positiveArea = valid.reduce((sum, h) => sum + Math.max(0, h), 0);
      const negativeArea = valid.reduce((sum, h) => sum + Math.max(0, -h), 0);
      macd = { status: 'available', positiveArea, negativeArea, absoluteArea: positiveArea + negativeArea,
        directionArea: direction === 'up' ? positiveArea : negativeArea,
        directionPeak: Math.max(0, ...valid.map(h => direction === 'up' ? h : -h)),
        difFrom: dif[start]!, difTo: dif[end]!, deaFrom: dea[start]!, deaTo: dea[end]! };
    }
    return { direction, observedAt: unit.confirmedAt,
      sample: { from: unit.from.time, to: unit.to.time, bars: end - start + 1, interval, secondsPerBar, historyStart: bars[0].time },
      price: { change, changePercent: change / unit.from.price * 100, elapsedBars: end - start, changePerBar: change / (end - start) }, macd };
  };
  return Object.assign(measure, { middle: chanMacdMiddleObserver(bars, dif, dea, interval) });
}

/** Descriptive comparison only. Pending legs do not supply a completed pair;
 * neither a new extreme nor reduced MACD measures establish Chan divergence. */
export function compareChanStrengths(legs: ChanStrengthLeg[]): ChanStrengthComparison | undefined {
  const laterIndex = legs.findLastIndex(leg => !leg.tentative);
  if (laterIndex < 0) return;
  const later = legs[laterIndex], direction = later.strength.direction;
  const earlierIndex = legs.findLastIndex((leg, i) => i < laterIndex && !leg.tentative && leg.strength.direction === direction);
  if (earlierIndex < 0) return;
  const earlier = legs[earlierIndex];
  if (earlier.to.time > later.from.time || earlier.strength.sample.historyStart !== later.strength.sample.historyStart
    || earlier.strength.sample.interval !== later.strength.sample.interval
    || earlier.strength.sample.secondsPerBar !== later.strength.sample.secondsPerBar) return;
  const a = earlier.strength.macd, b = later.strength.macd;
  const side = direction === 'up' ? 'high' : 'low';
  const rangeExtreme = earlier.range && later.range && validChanRange(earlier) && validChanRange(later)
    ? { earlier: { ...earlier.range[side] }, later: { ...later.range[side] },
      newExtreme: direction === 'up' ? later.range.high.price > earlier.range.high.price : later.range.low.price < earlier.range.low.price }
    : undefined;
  const metric = (first: number, second: number) => ({ earlier: first, later: second,
    ...(first > 0 ? { ratio: second / first } : {}), relation: second < first ? 'smaller' as const : second > first ? 'larger' as const : 'equal' as const });
  return { earlierIndex, laterIndex, direction, observedAt: Math.max(earlier.observedAt, later.observedAt),
    newPriceExtreme: direction === 'up' ? later.to.price > earlier.to.price : later.to.price < earlier.to.price,
    ...(rangeExtreme ? { rangeExtreme } : {}),
    macd: a.status === 'available' && b.status === 'available'
      ? { status: 'available', area: metric(a.directionArea, b.directionArea), peak: metric(a.directionPeak, b.directionPeak) }
      : { status: 'insufficient-history' } };
}
