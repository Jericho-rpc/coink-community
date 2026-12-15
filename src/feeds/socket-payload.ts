import type { Interval } from '../../shared/types.ts';
import type { FeedEvent, FeedTarget } from './types.ts';

type Frame = Record<string, unknown>;
type CandleEvent = Extract<FeedEvent, { kind: 'candle' }>;
type MetricsEvent = Extract<FeedEvent, { kind: 'metrics' }>;

const OKX_INTERVAL: Record<Interval, string> = {
  '1m': '1m', '5m': '5m', '15m': '15m', '1h': '1H', '4h': '4H', '1d': '1Dutc', '1w': '1Wutc', '1M': '1Mutc',
};
const BYBIT_INTERVAL: Record<Interval, string> = {
  '1m': '1', '5m': '5', '15m': '15', '1h': '60', '4h': '240', '1d': 'D', '1w': 'W', '1M': 'M',
};

export function record(value: unknown): Frame | undefined {
  return value && typeof value === 'object' && !Array.isArray(value) ? value as Frame : undefined;
}

function number(value: unknown): number {
  return typeof value === 'number' || (typeof value === 'string' && value.trim()) ? Number(value) : NaN;
}

export function timestamp(...values: unknown[]): number {
  for (const value of values) {
    const ms = number(value);
    if (Number.isSafeInteger(ms) && ms > 0) return ms;
  }
  return Date.now();
}

export function candleTopic(target: FeedTarget): string {
  if (target.source === 'binance') return `${target.exchangeSymbol.toLowerCase()}@kline_${target.interval}`;
  if (target.source === 'okx') return `candle${OKX_INTERVAL[target.interval]}`;
  return `kline.${BYBIT_INTERVAL[target.interval]}.${target.exchangeSymbol}`;
}

function candle(values: unknown[], ...timestamps: unknown[]): CandleEvent | null {
  const [start, open, high, low, close, volume] = values.map(number);
  if (![start, open, high, low, close, volume].every(Number.isFinite) || !Number.isSafeInteger(start) || start <= 0 || start % 1000 !== 0 || volume < 0 ||
      low <= 0 || high < Math.max(open, close) || low > Math.min(open, close)) return null;
  const exchangeAt = timestamps.map(number).find(ms => Number.isSafeInteger(ms) && ms > 0);
  return { kind: 'candle', at: exchangeAt ?? Date.now(), receivedOnly: exchangeAt === undefined, candle: { time: start / 1_000, open, high, low, close, volume } };
}

/** Undefined identifies another topic. An empty array identifies a candle frame with no valid rows. */
export function parseCandles(target: FeedTarget, topic: string, frame: Frame): CandleEvent[] | undefined {
  const inst = target.exchangeSymbol;
  if (target.source === 'binance') {
    if (frame.e !== 'kline' || frame.s !== inst) return;
    const row = record(frame.k);
    if (!row || row.i !== target.interval) return [];
    const event = candle([row.t, row.o, row.h, row.l, row.c, row.v], frame.E);
    return event ? [event] : [];
  }

  const data = Array.isArray(frame.data) ? frame.data as unknown[] : [];
  if (target.source === 'okx') {
    const arg = record(frame.arg);
    if (arg?.channel !== topic || arg.instId !== inst) return;
    return data.flatMap(row => {
      if (!Array.isArray(row)) return [];
      // Spot vol is base currency. Swap vol is contracts and volCcy is base currency.
      const volume = target.type === 'spot' ? row[5] : row[6];
      const event = candle([...row.slice(0, 5), volume], frame.ts);
      return event ? [event] : [];
    });
  }

  if (frame.topic !== topic) return;
  return data.flatMap(value => {
    const row = record(value);
    if (!row) return [];
    const event = candle([row.start, row.open, row.high, row.low, row.close, row.volume], frame.ts, row.timestamp);
    return event ? [event] : [];
  });
}

export function parseFunding(target: FeedTarget, frame: Frame): MetricsEvent[] {
  if (target.type !== 'perpetual') return [];
  const inst = target.exchangeSymbol;
  const event = (rate: unknown, at: unknown): MetricsEvent[] => {
    const funding = number(rate);
    return Number.isFinite(funding) ? [{ kind: 'metrics', funding, at: timestamp(at) }] : [];
  };
  if (target.source === 'binance') {
    return frame.e === 'markPriceUpdate' && frame.s === inst ? event(frame.r, frame.E) : [];
  }
  if (target.source === 'bybit') {
    return frame.topic === `tickers.${inst}` ? event(record(frame.data)?.fundingRate, frame.ts) : [];
  }
  const arg = record(frame.arg);
  if (arg?.channel !== 'funding-rate' || arg.instId !== inst || !Array.isArray(frame.data)) return [];
  return frame.data.flatMap(value => {
    const row = record(value);
    return row && (row.instId === undefined || row.instId === inst) ? event(row.fundingRate, row.ts) : [];
  });
}
