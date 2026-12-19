import { atr } from '../../shared/indicators';
import { linePriceAt, type LinePoint } from '../../shared/line-geometry';
import { findPivots, type Pivot } from '../../shared/market-geometry';
import { isCandleTimeAligned, MARKET_INTERVALS, nextCandleTime } from '../../shared/market-intervals';
import { continuousClosedCandles } from '../../shared/market-observation';
import type { Candle, Interval } from '../../shared/types';
import type { ChartExportContext } from '../chart-export';

export type AutoDrawing = {
  kind: 'level' | 'trend' | 'fvg';
  side: 'support' | 'resistance';
  first: LinePoint;
  last: LinePoint;
};

const PIVOT_WIDTH = 2;
const WINDOW = 180;

export function autoDrawingObservation(context?: ChartExportContext) {
  if (!context || context.view !== 'current' || context.isDemo !== false
    || (context.source !== 'binance' && context.source !== 'okx' && context.source !== 'bybit')
    || !MARKET_INTERVALS.includes(context.interval as Interval)) return;
  const value = context.capturedAt ?? NaN;
  const capturedAt = value > 1e12 ? value / 1000 : value;
  if (!Number.isFinite(capturedAt) || capturedAt <= 0 || capturedAt > 1e11) return;
  return { interval: context.interval as Interval, capturedAt };
}

const beyond = (close: number, price: number, direction: 1 | -1, tolerance: number) => direction * (close - price) < -tolerance;

export function marketAutoDrawings(candles: Candle[], interval: import('../../shared/market-intervals').CandleInterval, capturedAt: number): AutoDrawing[] {
  if (!Number.isFinite(capturedAt) || capturedAt <= 0) return [];
  const byTime = new Map<number, Candle>();
  for (const candle of candles) {
    const time = candle.time > 1e12 ? candle.time / 1000 : candle.time;
    if (!isCandleTimeAligned(time, interval) || time > capturedAt) continue;
    if (![candle.low, candle.high, candle.open, candle.close].every(value => Number.isFinite(value) && value > 0)
      || candle.low > Math.min(candle.open, candle.close) || candle.high < Math.max(candle.open, candle.close)) continue;
    byTime.set(time, { ...candle, time });
  }
  const ordered = [...byTime.values()].sort((a, b) => a.time - b.time).slice(-WINDOW - 1);
  const forming = ordered.at(-1);
  // An updated quote alone can advance the capture clock. Require a following
  // candle before treating the latest recorded OHLC as a settled bar.
  if (!forming || nextCandleTime(forming.time, interval) <= capturedAt) return [];
  const bars = continuousClosedCandles({ candles: ordered, interval, updatedAt: forming.time });
  if (bars.length < 14) return [];
  const last = bars.at(-1)!;
  if (nextCandleTime(last.time, interval) !== forming.time) return [];

  const atrs = atr(bars);
  const volatility = Math.max(atrs.at(-1) ?? 0, last.close * 0.0001);
  const tolerance = volatility * 0.18;
  const pivots = findPivots(bars, PIVOT_WIDTH);
  const drawings: AutoDrawing[] = [];
  for (const [kind, side, direction] of [['low', 'support', 1], ['high', 'resistance', -1]] as const) {
    const recent = pivots.filter(pivot => pivot.kind === kind && pivot.index >= bars.length - 120);

    const groups: Pivot[][] = [];
    for (const pivot of recent.slice(-30).sort((a, b) => a.price - b.price)) {
      const group = groups.at(-1);
      if (group && pivot.price - group[0].price <= volatility * 0.4) group.push(pivot);
      else groups.push([pivot]);
    }
    const level = groups.flatMap(group => {
      const earliest = Math.min(...group.map(pivot => pivot.index));
      const latest = Math.max(...group.map(pivot => pivot.index));
      if (latest - earliest < PIVOT_WIDTH * 2 + 1) return [];
      const price = group[Math.floor(group.length / 2)].price;
      const distance = direction * (last.close - price);
      if (distance <= tolerance || distance > volatility * 5) return [];
      if (bars.slice(latest + PIVOT_WIDTH + 1).some(bar => beyond(bar.close, price, direction, tolerance))) return [];
      return [{ earliest, price, distance }];
    }).sort((a, b) => a.distance - b.distance)[0];
    if (level) drawings.push({ kind: 'level', side, first: { time: bars[level.earliest].time, price: level.price }, last: { time: last.time, price: level.price } });

    const anchors = recent.slice(-10);
    let trend: { first: LinePoint; last: LinePoint; score: number } | undefined;
    for (let i = 0; i < anchors.length - 1; i++) for (let j = i + 1; j < anchors.length; j++) {
      const a = anchors[i], b = anchors[j];
      if (b.index - a.index < PIVOT_WIDTH * 2 + 1 || Math.abs(b.price - a.price) < volatility * 0.45) continue;
      const first = { time: bars[a.index].time, price: a.price };
      const line = { start: first, end: { time: bars[b.index].time, price: b.price }, extent: 'ray-right' } as const;
      const price = linePriceAt(line, last.time);
      if (price === undefined || price <= 0) continue;
      const distance = direction * (last.close - price);
      if (distance < 0 || distance > volatility * 4 || (level && Math.abs(price - level.price) < volatility * 0.55)) continue;
      // Reject lines that would cut through the observed closes.
      if (bars.slice(a.index + 1).some(bar => {
        const value = linePriceAt(line, bar.time);
        return value === undefined || value <= 0 || beyond(bar.close, value, direction, tolerance);
      })) continue;
      const score = Math.log2(b.index - a.index) - (bars.length - 1 - b.index) / 35 - distance / volatility;
      if (!trend || score > trend.score) trend = { first, last: { time: last.time, price }, score };
    }
    if (trend) drawings.push({ kind: 'trend', side, first: trend.first, last: trend.last });
  }

  // One recent active three-bar imbalance. Later closed bars may shrink or fill it.
  for (let i = bars.length - 1; i >= Math.max(13, bars.length - 48); i--) {
    const left = bars[i - 2], right = bars[i];
    const up = right.low > left.high;
    if (!up && right.high >= left.low) continue;
    let low = up ? left.high : right.high, high = up ? right.low : left.low;
    const minWidth = Math.max(atrs[i] ?? 0, right.close * 0.0001) * 0.12;
    if (high - low < minWidth) continue;
    for (const bar of bars.slice(i + 1)) {
      if (up) high = Math.min(high, bar.low);
      else low = Math.max(low, bar.high);
      if (high <= low) break;
    }
    if (high <= low || Math.abs(last.close - (up ? high : low)) > volatility * 3) continue;
    drawings.unshift({ kind: 'fvg', side: up ? 'support' : 'resistance', first: { time: left.time, price: low }, last: { time: last.time, price: high } });
    break;
  }
  return drawings;
}
