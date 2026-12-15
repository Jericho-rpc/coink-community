import type { ChartState } from './chart.ts';
import type { Candle, MarketData } from './types.ts';
import { computeIndicators } from './indicators.ts';
import { intervalSeconds } from './market-time.ts';
import { isCandleTimeAligned, nextCandleTime } from './market-intervals.ts';
import { savedMarketMetadataSchema } from './market-metadata.ts';
import { marketRequestMatches } from './market-symbol.ts';

export const missingChartSnapshotMessage = '原K线快照缺失或损坏，已暂停标注；请重新分析。';

/** Finite input numbers can still overflow when volumes, prices and indicators are combined. */
export function chartSnapshotValues(candles: Candle[]): Pick<MarketData, 'ticker' | 'indicators'> | undefined {
  if (!Array.isArray(candles) || !candles.length || candles.length > 1000
    || candles.some(c => !c || [c.open, c.high, c.low, c.close, c.volume].some(n => !Number.isFinite(n))
      || c.low <= 0 || c.volume < 0 || c.high < Math.max(c.open, c.close) || c.low > Math.min(c.open, c.close) || c.high < c.low)) return;
  const first = candles[0], last = candles.at(-1)!;
  const ticker = { price: last.close, change: (last.close / first.open - 1) * 100, high: Math.max(...candles.map(c => c.high)), low: Math.min(...candles.map(c => c.low)), volume: candles.reduce((sum, c) => sum + c.volume, 0), window: 'sample' as const };
  if (Object.values(ticker).some(value => typeof value === 'number' && !Number.isFinite(value))) return;
  const indicators = computeIndicators(candles);
  if (Object.values(indicators).some(value => typeof value === 'number' && !Number.isFinite(value))
    || Object.values(indicators.series).some(series => series.some(p => !Number.isFinite(p.value)))) return;
  return { ticker, indicators };
}

/** Reproduce the captured series, including the then unfinished final candle.
 * Old records without a saved series cannot be reconstructed from new prices. */
export function savedChartMarket(chart: ChartState): MarketData | undefined {
  if (!chart || typeof chart !== 'object' || !chart.snapshot || typeof chart.snapshot !== 'object') return;
  const snapshot = chart.snapshot, input = snapshot.candles;
  if (!savedMarketMetadataSchema.safeParse(snapshot).success || snapshot.market && (snapshot.market.exchange !== snapshot.source || !marketRequestMatches({symbol:chart.symbol, market:snapshot.market},snapshot.market.unifiedSymbol))) return;
  if (!Array.isArray(input) || !input.length || input.length > 1000 || input.length !== snapshot.candleCount
    || !Number.isFinite(snapshot.capturedAt) || snapshot.capturedAt <= 0 || snapshot.capturedAt > 1e11
    || !intervalSeconds[chart.interval] || !['binance', 'okx', 'bybit', 'demo'].includes(snapshot.source)
    || snapshot.isDemo !== (snapshot.source === 'demo')) return;
  if (input.some((c, i) => !c || !Number.isSafeInteger(c.time) || c.time <= 0 || c.time > snapshot.capturedAt
    || !isCandleTimeAligned(c.time, chart.interval) || i > 0 && c.time <= input[i - 1].time)) return;
  if (input[0].time !== snapshot.firstTime || input.at(-1)!.time !== snapshot.lastTime) return;
  const values = chartSnapshotValues(input); if (!values) return;
  const candles = input.map(c => ({ ...c }));
  return { symbol: chart.symbol, interval: chart.interval, source: snapshot.source, isDemo: snapshot.isDemo, updatedAt: snapshot.capturedAt,
    candles, ...values, ...(snapshot.market ? { market: structuredClone(snapshot.market) } : {}), ...(snapshot.quality ? { quality: structuredClone(snapshot.quality) } : {}), ...(snapshot.provenance ? { provenance: structuredClone(snapshot.provenance) } : {}), ...(snapshot.ticker ? { ticker: structuredClone(snapshot.ticker) } : {}), ...(snapshot.priceScale ? { priceScale: structuredClone(snapshot.priceScale) } : {}),
    warning: '分析时保存的K线副本；价格与指标停留在采集时点，最后一根可能尚未收盘，不随当前行情更新。' };
}
