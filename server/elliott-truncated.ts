import { nextCandleTime } from '../shared/market-intervals.ts';
import { createHash } from 'node:crypto';
import type { ChartStructure } from '../shared/chart.ts';
import type { MarketData } from '../shared/types.ts';
import { atr } from '../shared/indicators.ts';
import { closedContinuousBars } from './market-geometry.ts';
import { observedPivotWindows, pivotPoint } from './pattern-observation.ts';
import { elliottSubdivisions } from './elliott-subdivisions.ts';
import type { PatternResult } from './pattern-analysis.ts';

// A fifth that fails to exceed wave 3 still needs its own five subdivisions.
// https://chartschool.stockcharts.com/table-of-contents/market-analysis/elliott-wave-analysis-articles/identifying-elliott-wave-patterns
export const elliottTruncatedConvention = '独立扫描普通推动的第五浪截短候选。只用连续已收盘K线、左右各2/5/10根确认的六个交替端点，排除同根双侧极值。保留2浪不完全回撤1浪、3浪不为1/3/5最短、4浪不进入1浪价格区域的必要条件；5浪沿推动方向离开4浪，但严格未达到3浪终点。每腿至少首次可观测ATR(14)的0.25倍，真实影线不越所属腿端点。第5腿必须在该前缀内解析到六个真实端点的五段必要条件，否则不输出；其他腿一级核验如实列出，更深递归未知。等于3浪端点不归为严格截短，不以常见强3浪描述或斐波那契比例作额外硬门槛，不确认浪型终结或反转。';
const fmt = (value: number) => value.toLocaleString('en-US', { maximumSignificantDigits: 12 });

export function elliottTruncatedPatterns(market: MarketData): PatternResult {
  const bars = closedContinuousBars(market), scales = atr(bars);
  const candidates = new Map<string, ChartStructure>();
  let unresolved = 0;
  for (const width of [2, 5, 10] as const) for (const { group: turns, observedIndex } of observedPivotWindows(bars, 6, width)) {
    const scale = scales[observedIndex];
    if (!(scale !== null && scale > 0)) continue;
    const rawPrices = turns.map(p => p.price), lengths = rawPrices.slice(1).map((price, i) => Math.abs(price - rawPrices[i]));
    const tolerance = Math.max(Number.EPSILON * 32 * Math.max(...rawPrices.map(Math.abs)), scale * 1e-8);
    if (lengths.some(length => length < .25 * scale)) continue;
    const sign = turns[0].kind === 'low' ? 1 : -1, prices = rawPrices.map(price => sign * price);
    if (!(prices[2] > prices[0] + tolerance && prices[3] > prices[1] + tolerance && prices[4] > prices[1] + tolerance
      && prices[5] > prices[4] + tolerance && prices[5] < prices[3] - tolerance)) continue;
    if (lengths[2] + tolerance < Math.min(lengths[0], lengths[4])) continue;
    if (!turns.slice(1).every((end, i) => {
      const start = turns[i], low = Math.min(start.price, end.price), high = Math.max(start.price, end.price);
      return bars.slice(start.index, end.index + 1).every(c => c.low >= low - tolerance && c.high <= high + tolerance);
    })) continue;
    const subdivisions = elliottSubdivisions(bars, turns, width, observedIndex, market.interval, true);
    const fifth = subdivisions.legs[4];
    if (fifth.state !== 'matched' || fifth.expected !== 5 || fifth.match?.pattern !== 'five-outer') { unresolved++; continue; }
    const points = turns.map(p => pivotPoint(bars, p)), observedAt = nextCandleTime(bars[observedIndex].time, market.interval);
    const id = createHash('sha256').update(JSON.stringify([market.symbol, market.interval, market.source, 'elliott-truncated-fifth', points])).digest('hex').slice(0, 18);
    if (candidates.has(id) && candidates.get(id)!.confirmedAt <= observedAt) continue;
    const shortfall = prices[3] - prices[5], matched = subdivisions.legs.filter(leg => leg.state === 'matched').length;
    const factors = [
      `${sign > 0 ? '上行' : '下行'}截短第五浪候选；六个端点均为真实确认拐点，不移动第5点贴近第3点`,
      `2浪未触及起点${fmt(rawPrices[0])}，4浪未触及1浪终点${fmt(rawPrices[1])}；1/3/5价格幅度${[lengths[0], lengths[2], lengths[4]].map(fmt).join(' / ')}，3浪不是严格最短`,
      `3浪终点${fmt(rawPrices[3])}，5浪终点${fmt(rawPrices[5])}；第五浪未达到第三浪端点，实际价差${fmt(shortfall)}，浮点容差${fmt(tolerance)}`,
      `第5腿内部五段必要条件匹配，内部拐点宽度${fifth.match.pivotWidth}，真实端点${fifth.match.points.map(p => fmt(p.price)).join(' → ')}`,
      `一级5-3-5-3-5中${matched}/5腿匹配；其余未解析不等于浪型必然无效，也不视为完整递归已验证`,
      `形成时ATR(14)=${fmt(scale)}，最小单腿${fmt(scale * .25)}；端点、容差和子浪证据冻结于${new Date(observedAt * 1000).toISOString()}`,
    ];
    candidates.set(id, { id, kind: 'elliott-impulse', type: 'path', points, pointLabels: ['0', '1', '2', '3', '4', '5'],
      label: `${sign > 0 ? '上行' : '下行'}截短第五浪候选`, color: '#8b72cf', status: 'tentative', score: 0, confirmedAt: observedAt,
      evidenceIds: points.map((_, i) => `structure:${id}:${i}`), explanation: factors.join('；'),
      elliott: { kind: 'impulse-outer', direction: sign > 0 ? 'up' : 'down', pivotWidth: width, observedAt,
        formationScale: { atr: scale, period: 14, closedAt: observedAt }, legLengths: lengths,
        ratios: [{ name: '2/1', value: lengths[1] / lengths[0] }, { name: '4/3', value: lengths[3] / lengths[2] }], subdivisions,
        truncatedFifth: { rule: 'truncated-fifth-one-level-v1', thirdEnd: { ...points[3] }, fifthEnd: { ...points[5] }, shortfall, priceTolerance: tolerance } },
      basis: { method: '波浪理论', convention: elliottTruncatedConvention, factors,
        invalidation: '第五浪自身一级五段必要条件通过仍只构成候选；未知更深递归、完整浪型及更大级别位置，不确认第五浪已结束或后续反转。历史端点、首见ATR、容差和内部核验不因后续新极值重写；新的价格可要求不同计数。当前未解析截短对角线或内部截短递归，不生成方向评分、目标或胜率。' } });
  }
  const structures = (['up', 'down'] as const).flatMap(direction => [...candidates.values()].filter(s => s.elliott!.direction === direction)
    .sort((a, b) => b.points[5].time - a.points[5].time || a.confirmedAt - b.confirmedAt).slice(0, 1));
  return { structures, score: 0,
    evidence: structures.length ? [`截短第五浪扫描找到${candidates.size}组外层必要条件及第5腿一级五段匹配的候选，按方向各保留终点最近一组；不是完整递归或反转确认。`]
      : [`当前没有同时满足截短外层和第5腿一级五段的候选；${unresolved}次外层扫描的第五浪内部尚未解析，未仅凭未创新高或低点补造截短编号。`],
    limitations: [elliottTruncatedConvention, '当前只解析普通推动的截短第五浪外层及一层内部必要条件；截短对角线、内部截短递归、扩展及更大浪级未知。'] };
}
