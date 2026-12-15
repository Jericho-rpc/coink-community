import type { Candle, Interval } from '../shared/types.ts';
import { intervalDurationHint, nextCandleTime } from '../shared/market-intervals.ts';
import type { ChanMacdLineWindow, ChanMacdMiddle, ChartPoint } from '../shared/chart.ts';
import type { ChanUnit } from './chan-segments.ts';

export type ChanMiddleObserver = (entry: ChanUnit, to: ChartPoint, observedAt: number) => ChanMacdMiddle;
type Sample = { time: number; dif: number; dea: number };

/** Observe a middle interval on the measurer's already validated MACD series.
 * This does not identify completed A/B/C movement types or impose a tolerance
 * for the original text's qualitative phrase "near the zero axis". */
export function chanMacdMiddleObserver(bars: Candle[], dif: (number | null)[], dea: (number | null)[], interval: Interval): ChanMiddleObserver {
  const secondsPerBar = intervalDurationHint[interval];
  const indices = new Map(bars.map((bar, index) => [bar.time, index])), closes = new Set(bars.map(bar => nextCandleTime(bar.time, interval)));
  const samples = (from: number, to: number): Sample[] => {
    const out: Sample[] = [];
    for (let i = from; i <= to; i++) if (dif[i] !== null && dea[i] !== null && Number.isFinite(dif[i]) && Number.isFinite(dea[i])) out.push({ time: bars[i].time, dif: dif[i]!, dea: dea[i]! });
    return out;
  };
  const line = (values: Sample[], key: 'dif' | 'dea'): ChanMacdLineWindow => {
    const point = (sample: Sample) => ({ time: sample.time, value: sample[key] });
    const first = point(values[0]);
    const result: ChanMacdLineWindow = { minimum: { ...first }, maximum: { ...first }, closest: { ...first }, zeroTouches: 0, signChanges: 0 };
    for (const [index, sample] of values.entries()) {
      const current = point(sample);
      // Equal extrema retain their first observable occurrence.
      if (current.value < result.minimum.value) result.minimum = { ...current };
      if (current.value > result.maximum.value) result.maximum = { ...current };
      if (Math.abs(current.value) < Math.abs(result.closest.value)) result.closest = { ...current };
      if (current.value === 0) { result.zeroTouches++; result.firstZeroTouch ??= current.time; }
      if (index) {
        const previous = point(values[index - 1]);
        if (previous.value < 0 && current.value > 0 || previous.value > 0 && current.value < 0) {
          result.signChanges++;
          result.firstSignChange ??= { from: previous, to: current };
        }
      }
    }
    return result;
  };
  return (entry, to, observedAt) => {
    const a = indices.get(entry.from.time), b = indices.get(entry.to.time), c = indices.get(to.time);
    const validPoint = (point: ChartPoint, index: number | undefined) => index !== undefined
      && Number.isFinite(point.price) && point.price > 0 && point.price >= bars[index].low && point.price <= bars[index].high;
    if (a === undefined || b === undefined || c === undefined || a >= b || b >= c
      || !validPoint(entry.from, a) || !validPoint(entry.to, b) || !validPoint(to, c)
      || entry.tentative || !Number.isSafeInteger(entry.confirmedAt) || !closes.has(entry.confirmedAt)
      || entry.confirmedAt < nextCandleTime(entry.to.time, interval)
      || !Number.isSafeInteger(observedAt) || !closes.has(observedAt)
      || observedAt < Math.max(entry.confirmedAt, nextCandleTime(to.time, interval))) throw new Error('中间MACD观察必须使用同份已收盘样本的连续锚点与确认依赖');
    const reference = samples(a, b), middle = samples(b, c);
    const result: ChanMacdMiddle = { rule: 'adjacent-middle-macd-v1', from: { ...entry.to }, to: { ...to }, observedAt,
      sample: { bars: c - b + 1, validBars: middle.length, interval, secondsPerBar, historyStart: bars[0].time },
      reference: { from: { ...entry.from }, to: { ...entry.to }, bars: b - a + 1, validBars: reference.length },
      macd: { status: 'insufficient-history' } };
    if (middle.length !== result.sample.bars || reference.length !== result.reference.bars) return result;
    const peaks = { dif: 0, dea: 0 };
    for (const sample of reference) { peaks.dif = Math.max(peaks.dif, Math.abs(sample.dif)); peaks.dea = Math.max(peaks.dea, Math.abs(sample.dea)); }
    let closest = middle[0];
    for (const sample of middle.slice(1)) if (Math.max(Math.abs(sample.dif), Math.abs(sample.dea)) < Math.max(Math.abs(closest.dif), Math.abs(closest.dea))) closest = sample;
    const macd: Extract<ChanMacdMiddle['macd'], { status: 'available' }> = { status: 'available',
      dif: line(middle, 'dif'), dea: line(middle, 'dea'), closestTogether: { ...closest, maximumAbsolute: Math.max(Math.abs(closest.dif), Math.abs(closest.dea)) }, referencePeaks: peaks };
    if (peaks.dif > 0 && peaks.dea > 0) {
      const metric = (sample: Sample) => Math.max(Math.abs(sample.dif) / peaks.dif, Math.abs(sample.dea) / peaks.dea);
      let selected = middle[0];
      for (const sample of middle.slice(1)) if (metric(sample) < metric(selected)) selected = sample;
      const difFraction = Math.abs(selected.dif) / peaks.dif, deaFraction = Math.abs(selected.dea) / peaks.dea;
      if (Number.isFinite(difFraction) && Number.isFinite(deaFraction)) macd.normalizedTogether = { ...selected, difFraction, deaFraction, maximumFraction: Math.max(difFraction, deaFraction) };
    }
    result.macd = macd;
    return result;
  };
}
