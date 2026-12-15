import { createHash } from 'node:crypto';
import type { MarketData } from '../shared/types.ts';
import type { ChartStructure } from '../shared/chart.ts';
import { nextCandleTime } from '../shared/market-intervals.ts';
import { splitMarketSymbol } from '../shared/market-symbol.ts';
import { candleMeasure, detectPriceActionFamilies, priceActionConvention, priceActionFacts, priceActionGeometrySchema,
  priceActionNames, priceActionRule, priceActionStateNames, priceActionDrawingGeometry, validPriceActionCandle, type PriceActionGeometry } from '../shared/price-action.ts';
import { closedContinuousBars } from './market-geometry.ts';
import { chartStructures } from './chart-structures.ts';

/** Every candidate is calculated at its own prefix, rather than at the current end. */
export function priceActionStructures(market: MarketData) {
  const bars = closedContinuousBars(market), candidates: ChartStructure[] = [];
  if (bars.length < 50) return { structures: candidates, matched: 0, notice: '连续已收盘样本不足50根，未扫描裸K形态。' };
  if (bars.some(c => !validPriceActionCandle(c))) throw new Error('裸K样本含无效OHLC或成交量，未生成形态');
  const from = Math.max(0, bars.length - 80), detected = bars.flatMap((current, i) => i < from ? [] : detectPriceActionFamilies(bars[i - 1], current).map(family => ({ i, family })));
  // Bound the expensive prefix reference scans, while disclosing truncation.
  for (const { i, family } of detected.slice(-24)) {
    const direction = family.startsWith('bullish') ? 'bullish' : 'bearish', start = family.endsWith('engulfing') ? i - 1 : i;
    const formation = bars.slice(start, i + 1).map(c => ({ ...c })), before = bars.slice(0, start), window = before.slice(-20);
    const meanTR = before.length >= 21 ? window.reduce((sum, c, j) => {
      const previous = before[before.length - 20 + j - 1];
      return sum + Math.max(c.high - c.low, previous ? Math.abs(c.high - previous.close) : 0, previous ? Math.abs(c.low - previous.close) : 0);
    }, 0) / 20 : null;
    const net = window.length === 20 ? window.at(-1)!.close - window[0].close : null;
    const normalized = net !== null && meanTR !== null && meanTR > 0 ? net / meanTR : null;
    const low = Math.min(...formation.map(c => c.low)), high = Math.max(...formation.map(c => c.high)), extreme = direction === 'bullish' ? low : high;
    const prefix: MarketData = { ...market, candles: before, updatedAt: formation[0].time };
    const references = before.length >= 12 ? chartStructures(prefix).filter(s => s.kind === (direction === 'bullish' ? 'support' : 'resistance') && s.confirmedAt <= formation[0].time) : [];
    references.sort((a, b) => Math.abs(a.points[0].price - extreme) - Math.abs(b.points[0].price - extreme) || a.id.localeCompare(b.id));
    const ref = references[0], distance = ref ? Math.abs(ref.points[0].price - extreme) : null;
    const observedAt = nextCandleTime(bars[i].time, market.interval);
    const geometry: PriceActionGeometry = {
      rule: priceActionRule, family, direction, symbol: market.symbol, interval: market.interval, source: market.source,
      quote: market.market?.quote ?? splitMarketSymbol(market.symbol)?.quote ?? null,
      candles: formation, measurements: formation.map(candleMeasure), observedAt,
      context: { cutoff: formation[0].time, windowBars: 20, availableBars: window.length, from: window[0]?.time ?? null, to: window.at(-1)?.time ?? null,
        hasPreviousClose: before.length >= 21,
        state: before.length < 21 ? 'unknown' : normalized === null ? 'sideways' : normalized > 1 ? 'up' : normalized < -1 ? 'down' : 'sideways',
        netChange: net, meanTrueRange: meanTR, normalizedChange: normalized,
        referenceStatus: ref ? 'available' : before.length < 12 ? 'insufficient' : 'none', reference: ref ? {
          id: ref.id, kind: ref.kind as 'support' | 'resistance', price: ref.points[0].price, anchor: { ...ref.points[0] }, observedAt: ref.confirmedAt,
          distance: distance!, distanceInMeanTR: meanTR && meanTR > 0 ? distance! / meanTR : null,
          near: meanTR && meanTR > 0 ? distance! <= .5 * meanTR : null,
        } : null },
      thresholds: { followthrough: direction === 'bullish' ? high : low, invalidation: direction === 'bullish' ? low : high, comparison: 'strict-close' },
      lifecycle: { state: 'candidate', checkedThrough: nextCandleTime(bars.at(-1)!.time, market.interval), followthrough: null, invalidation: null },
    };
    for (const current of bars.slice(i + 1)) {
      const event = { time: current.time, closedAt: nextCandleTime(current.time, market.interval), close: current.close };
      if (direction === 'bullish' ? current.close < low : current.close > high) { geometry.lifecycle.invalidation = event; geometry.lifecycle.state = 'invalidated'; break; }
      if (!geometry.lifecycle.followthrough && (direction === 'bullish' ? current.close > high : current.close < low)) {
        geometry.lifecycle.followthrough = event; geometry.lifecycle.state = 'followthrough';
      }
    }
    priceActionGeometrySchema.parse(geometry);
    const id = createHash('sha256').update(JSON.stringify([priceActionRule, market.source, market.symbol, market.interval, family, formation])).digest('hex').slice(0, 18);
    const { type, points } = priceActionDrawingGeometry(geometry);
    const facts = priceActionFacts(geometry);
    candidates.push({ id, kind: 'price-action', label: `${priceActionNames[family]} · ${priceActionStateNames[geometry.lifecycle.state]}`,
      type, points,
      color: geometry.lifecycle.state === 'invalidated' ? '#87909e' : direction === 'bullish' ? '#209d82' : '#d95868', status: 'tentative',
      score: 0, confirmedAt: observedAt, explanation: facts.join(' '), evidenceIds: points.map((_, n) => `structure:${id}:${n}`),
      priceAction: geometry, basis: { method: '裸K分析', convention: priceActionConvention, factors: facts,
        invalidation: facts[4] + ' ' + facts[5] } });
  }
  return { structures: candidates, matched: detected.length,
    notice: `裸K扫描：连续已收盘${bars.length}根，最近${Math.min(80, bars.length)}个结束位置（${new Date(bars[from].time * 1000).toISOString()}起），四类几何命中${detected.length}个，保留最近${candidates.length}个${detected.length > 24 ? '；已截断更早候选' : ''}；窗口外和截断项未纳入本次选择，不等于没有形态。` };
}
