import type { Interval } from './types.ts';

export const MARKET_INTERVALS = ['1m', '5m', '15m', '1h', '4h', '1d', '1w', '1M'] as const;
/** Duration hints are for estimates only. Month boundaries must use the calendar helpers. */
export type CandleInterval = Interval | import('./market-study').StudyInterval;
export const intervalDurationHint: Record<CandleInterval, number> = {
  '3m':180, '30m':1800, '2h':7200, '6h':21600, '8h':28800, '12h':43200, '3d':259200, '1m': 60, '5m': 300, '15m': 900, '1h': 3600, '4h': 14400, '1d': 86400, '1w': 604800, '1M': 2592000,
};
export const chartInterval = (id:string): CandleInterval|undefined=>Object.hasOwn(intervalDurationHint,id)?id as CandleInterval:undefined;
export function floorCandleTime(seconds: number, interval: CandleInterval): number {
  if (!Number.isFinite(seconds)) throw new Error('行情时间无效');
  if (interval === '1M') {
    const date = new Date(seconds * 1000);
    return Date.UTC(date.getUTCFullYear(), date.getUTCMonth(), 1) / 1000;
  }
  if (interval === '1w') {
    // Binance/CCXT spot weeks start Monday 00:00 UTC, not the Unix epoch's Thursday.
    return Math.floor((seconds - 345600) / 604800) * 604800 + 345600;
  }
  const step = intervalDurationHint[interval];
  return Math.floor(seconds / step) * step;
}
export function shiftCandleTime(seconds: number, interval: CandleInterval, count: number): number {
  if (!Number.isSafeInteger(count)) throw new Error('行情周期偏移无效');
  const start = floorCandleTime(seconds, interval);
  if (interval === '1M') {
    const date = new Date(start * 1000);
    return Date.UTC(date.getUTCFullYear(), date.getUTCMonth() + count, 1) / 1000;
  }
  return start + intervalDurationHint[interval] * count;
}
export const nextCandleTime = (seconds: number, interval: CandleInterval) => shiftCandleTime(seconds, interval, 1);
export const isCandleTimeAligned = (seconds: number, interval: CandleInterval) =>
  Number.isSafeInteger(seconds) && seconds > 0 && floorCandleTime(seconds, interval) === seconds;

/** Counts real candle boundaries, including variable-length calendar months. */
export function candleDistance(from: number, to: number, interval: CandleInterval): number {
  if (!isCandleTimeAligned(from, interval) || !isCandleTimeAligned(to, interval)) return NaN;
  if (interval === '1M') {
    const first = new Date(from * 1000), last = new Date(to * 1000);
    return (last.getUTCFullYear() - first.getUTCFullYear()) * 12 + last.getUTCMonth() - first.getUTCMonth();
  }
  return (to - from) / intervalDurationHint[interval];
}
