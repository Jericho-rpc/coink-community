import type { FlowBar, FootprintCandle, MarketType, NormalizedLiquidation, OpenInterestPoint, Timeframe, Venue, VenueSelection } from "../types/market";

export interface HistoryMarket {
  symbol: string;
  marketType: MarketType;
  venue: VenueSelection;
  selectedVenues: Venue[];
  timeframe: Timeframe;
}

export interface TerminalHistory {
  flowBars: FlowBar[];
  liquidations: NormalizedLiquidation[];
  oiPoints: OpenInterestPoint[];
  candles: FootprintCandle[];
}

export type RestoredHistory = Record<keyof TerminalHistory,number>;

const HOUR = 3_600_000;
export const HISTORY_MAX_AGE = 7 * 24 * HOUR;
export const HISTORY_LIMITS = { flowBars: 7200, oiPoints: 7200, liquidations: 1500, candles: 48 };
const MAX_FOOTPRINT_LEVELS = 8000;

export function historyPartition(workspace: string, market: HistoryMarket): string {
  // The instrument includes its quote (BTCUSDT, BTCUSDC, EUR/USD). Keep the
  // primary venue first since it also determines the primary reference price.
  const [primary, ...venues] = [...new Set(market.selectedVenues)];
  return JSON.stringify([workspace, market.symbol.toUpperCase(), market.marketType, market.venue, primary, venues.sort(), market.timeframe]);
}

export function liquidationKey(liquidation: NormalizedLiquidation): string {
  return `${liquidation.venue}:${liquidation.id}`;
}

function retain<T>(
  old: T[], added: T[], timestamp: (record: T) => number,
  key: (record: T) => number | string, from: number, through: number,
  limit: number, prefer: (existing: T, incoming: T) => T = (_, incoming) => incoming,
): T[] {
  const unique = new Map<number | string, T>();
  for (const series of [old, added]) {
    for (const record of series) {
      const time = timestamp(record);
      if (!Number.isFinite(time) || time < from || time > through) continue;
      const id = key(record);
      const existing = unique.get(id);
      unique.set(id, existing ? prefer(existing, record) : record);
    }
  }
  return [...unique.values()].sort((a, b) => timestamp(a) - timestamp(b)).slice(-limit);
}

export function combineHistory(old: Partial<TerminalHistory>, added: Partial<TerminalHistory>, now: number): TerminalHistory {
  const flowBars = retain(
    old.flowBars ?? [], added.flowBars ?? [], (b) => b.trades > 0 ? b.time : NaN, (b) => b.time,
    now - 2 * HOUR, now - 1000, HISTORY_LIMITS.flowBars, (a, b) => a.trades > b.trades ? a : b,
  );
  const oiPoints = retain(old.oiPoints ?? [], added.oiPoints ?? [], (p) => p.time, (p) => p.time, now - 2 * HOUR, now, HISTORY_LIMITS.oiPoints);
  const liquidations = retain(old.liquidations ?? [], added.liquidations ?? [], (l) => l.timestamp, liquidationKey, now - 24 * HOUR, now, HISTORY_LIMITS.liquidations);
  const candles = retain(
    old.candles ?? [], added.candles ?? [], (c) => c.complete && c.tradeCount > 0 ? c.closeTime : NaN, (c) => c.openTime,
    now - HISTORY_MAX_AGE, now, HISTORY_LIMITS.candles, (a, b) => a.tradeCount > b.tradeCount ? a : b,
  );
  // Keep whole footprints where possible, without letting a volatile instrument
  // fill the database with price levels or displaying a truncated footprint.
  let levels = 0;
  const boundedCandles: FootprintCandle[] = [];
  for (const candle of candles.reverse()) {
    if (!(candle.levels instanceof Map) || levels + candle.levels.size > MAX_FOOTPRINT_LEVELS) continue;
    boundedCandles.push(candle);
    levels += candle.levels.size;
  }
  return { flowBars, oiPoints, liquidations, candles: boundedCandles.reverse() };
}

export function countHistory(history: TerminalHistory): RestoredHistory | null {
  const { flowBars, oiPoints, liquidations, candles } = history;
  if (!(flowBars.length || oiPoints.length || liquidations.length || candles.length)) return null;
  return { flowBars: flowBars.length, oiPoints: oiPoints.length, liquidations: liquidations.length, candles: candles.length };
}

type StudyPoint = { time: number; captureSegment?: string };

export function captureBreak(previous: StudyPoint, next: StudyPoint, maxGap: number): boolean {
  return previous.captureSegment !== next.captureSegment || next.time - previous.time > maxGap;
}

export function latestCapturePoints<T extends StudyPoint>(points: T[], maxGap: number): T[] {
  let start = points.length - 1;
  while (start > 0 && !captureBreak(points[start - 1], points[start], maxGap)) start--;
  return start > 0 ? points.slice(start) : points;
}
