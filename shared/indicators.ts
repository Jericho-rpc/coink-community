import type { Candle, Indicators } from './types.ts';

const last = (values: (number | null)[]) => values.at(-1) ?? null;
export function ema(values: number[], period: number): (number | null)[] {
  const result: (number | null)[] = values.map(() => null);
  if (values.length < period) return result;
  let value = values.slice(0, period).reduce((a, b) => a + b, 0) / period;
  result[period - 1] = value;
  for (let i = period; i < values.length; i++) { value += (values[i] - value) * 2 / (period + 1); result[i] = value; }
  return result;
}
export function rsi(values: number[], period = 14): (number | null)[] {
  const result: (number | null)[] = values.map(() => null);
  if (values.length <= period) return result;
  let gain = 0, loss = 0;
  for (let i = 1; i <= period; i++) { const d = values[i] - values[i - 1]; gain += Math.max(0, d); loss += Math.max(0, -d); }
  gain /= period; loss /= period;
  const value = () => loss === 0 ? (gain === 0 ? 50 : 100) : 100 - 100 / (1 + gain / loss);
  result[period] = value();
  for (let i = period + 1; i < values.length; i++) { const d = values[i] - values[i - 1]; gain = (gain * (period - 1) + Math.max(d, 0)) / period; loss = (loss * (period - 1) + Math.max(-d, 0)) / period; result[i] = value(); }
  return result;
}
export function atr(candles: Candle[], period = 14): (number | null)[] {
  const ranges = candles.map((c, i) => i ? Math.max(c.high - c.low, Math.abs(c.high - candles[i - 1].close), Math.abs(c.low - candles[i - 1].close)) : c.high - c.low);
  const result: (number | null)[] = candles.map(() => null);
  if (candles.length < period) return result;
  let value = ranges.slice(0, period).reduce((a, b) => a + b, 0) / period; result[period - 1] = value;
  for (let i = period; i < candles.length; i++) { value = (value * (period - 1) + ranges[i]) / period; result[i] = value; }
  return result;
}
export function computeIndicators(candles: Candle[]): Indicators {
  const close = candles.map(c => c.close), ema20 = ema(close, 20), ema50 = ema(close, 50), ema12 = ema(close, 12), ema26 = ema(close, 26);
  const macd = close.map((_, i) => ema12[i] !== null && ema26[i] !== null ? ema12[i]! - ema26[i]! : null);
  const validMacd = macd.filter((v): v is number => v !== null), signalValues = ema(validMacd, 9);
  const macdSignal = [...Array(close.length - validMacd.length).fill(null), ...signalValues] as (number | null)[];
  const macdHistogram = macd.map((v, i) => v !== null && macdSignal[i] !== null ? v - macdSignal[i]! : null);
  const rsis = rsi(close), atrs = atr(candles), bbUpper: (number | null)[] = [], bbLower: (number | null)[] = [], bbMiddle: (number | null)[] = [], vwaps: (number | null)[] = [];
  const knownVolume = candles.every(c => typeof c.volume === 'number' && Number.isFinite(c.volume) && c.volume >= 0);
  let pv = 0, volume = 0;
  candles.forEach((c, i) => {
    if (knownVolume) { pv += (c.high + c.low + c.close) / 3 * c.volume; volume += c.volume; }
    vwaps.push(knownVolume && volume > 0 && Number.isFinite(pv) && Number.isFinite(volume) ? pv / volume : null);
    if (i < 19) { bbUpper.push(null); bbLower.push(null); bbMiddle.push(null); return; }
    const window = close.slice(i - 19, i + 1), mean = window.reduce((a, b) => a + b, 0) / 20, sd = Math.sqrt(window.reduce((a, b) => a + (b - mean) ** 2, 0) / 20);
    bbUpper.push(mean + 2 * sd); bbLower.push(mean - 2 * sd); bbMiddle.push(mean);
  });
  const all: Record<string, (number | null)[]> = { ema20, ema50, rsi: rsis, macd, macdSignal, macdHistogram, atr: atrs, vwap: vwaps, bbUpper, bbMiddle, bbLower };
  const series = Object.fromEntries(Object.entries(all).map(([key, values]) => [key, values.flatMap((value, i) => value === null ? [] : [{ time: candles[i].time, value }])]));
  return { rsi: last(rsis), ema20: last(ema20), ema50: last(ema50), macd: last(macd), macdSignal: last(macdSignal), macdHistogram: last(macdHistogram), atr: last(atrs), vwap: last(vwaps), bbUpper: last(bbUpper), bbMiddle: last(bbMiddle), bbLower: last(bbLower), series };
}
