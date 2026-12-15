import { nextCandleTime } from '../shared/market-intervals.ts';
import { createHash } from 'node:crypto';
import type { ChartStructure } from '../shared/chart.ts';
import type { MarketData } from '../shared/types.ts';
import { atr } from '../shared/indicators.ts';
import { closedContinuousBars } from './market-geometry.ts';
import { observedPivotWindows, pivotPoint, reversalPriorTrend } from './pattern-observation.ts';
import { elliottSubdivisions } from './elliott-subdivisions.ts';
import type { PatternResult } from './pattern-analysis.ts';

// Independent implementation of the finite, simple 5-3-5 case.
// https://chartschool.stockcharts.com/table-of-contents/market-analysis/elliott-wave-analysis-articles/identifying-elliott-wave-patterns
// https://elliottwave-forecast.com/elliott-wave-theory/
export const elliottZigzagConvention = '独立扫描0-A-B-C四个已确认交替拐点，不要求前面已解析到同尺度1–5，也不要求C留在某条前置推动浪内部。只使用连续已收盘K线、左右各2/5/10根的当时可知序列，同根双侧极值排除。每腿至少首见ATR(14)的0.25倍，真实区间不越过所属腿端点；B严格未回到A起点，C严格越过A终点。仅在一级5-3-5三腿全部匹配时输出：A/C按非截短、非对角线五段必要价格条件，B按简单ABC必要条件。未匹配可为对角线、复杂B浪或其他尚未解析结构，不将其断言为浪型无效。常见斐波那契比例只描述，不作硬性门槛。先前两高两低的反向局部趋势独立记录，不推定2/4/B浪位置、更深递归、C浪终结或趋势反转。';
const fmt = (value: number) => value.toLocaleString('en-US', { maximumSignificantDigits: 12 });

export function elliottZigzagPatterns(market: MarketData): PatternResult {
  const bars = closedContinuousBars(market), scales = atr(bars);
  const candidates = new Map<string, ChartStructure>();
  let unresolved = 0;
  for (const width of [2, 5, 10] as const) for (const { group: turns, preceding, observedIndex } of observedPivotWindows(bars, 4, width)) {
    const scale = scales[observedIndex];
    if (!(scale !== null && scale > 0)) continue;
    const prices = turns.map(p => p.price), lengths = prices.slice(1).map((price, i) => Math.abs(price - prices[i]));
    const tolerance = Math.max(Number.EPSILON * 32 * Math.max(...prices.map(Math.abs)), scale * 1e-8);
    if (lengths.some(length => length < .25 * scale)) continue;
    if (!turns.slice(1).every((end, i) => {
      const start = turns[i], low = Math.min(start.price, end.price), high = Math.max(start.price, end.price);
      return bars.slice(start.index, end.index + 1).every(c => c.low >= low - tolerance && c.high <= high + tolerance);
    })) continue;
    const sign = turns[0].kind === 'low' ? 1 : -1, [zero, a, b, c] = prices.map(price => sign * price);
    if (!(a > zero + tolerance && b < a - tolerance && b > zero + tolerance && c > a + tolerance)) continue;
    const subdivisions = elliottSubdivisions(bars, turns, width, observedIndex, market.interval, false);
    if (subdivisions.state !== 'matched') { unresolved++; continue; }
    const points = turns.map(p => pivotPoint(bars, p)), observedAt = nextCandleTime(bars[observedIndex].time, market.interval);
    const id = createHash('sha256').update(JSON.stringify([market.symbol, market.interval, market.source, 'elliott-zigzag', points])).digest('hex').slice(0, 18);
    if (candidates.has(id) && candidates.get(id)!.confirmedAt <= observedAt) continue;
    const bRetracement = lengths[1] / lengths[0], priorTrend = reversalPriorTrend(bars, preceding, -sign, tolerance);
    const factors = [
      `${sign > 0 ? '上行' : '下行'}锯齿调整候选，0/A/B/C四点均为真实高低点；右侧${width}根收盘后才可观测，拐点宽度不是艾略特浪级`,
      `A/B/C幅度${lengths.map(fmt).join(' / ')}；B/A=${fmt(bRetracement)}，C/A=${fmt(lengths[2] / lengths[0])}；比例仅描述，不强制50%/61.8%/85.4%/161.8%等常见值`,
      `B未触及A起点${fmt(prices[0])}，C严格越过A终点${fmt(prices[1])}；价格边界浮点容差${fmt(tolerance)}`,
      '一级5-3-5三腿均匹配；A/C各六端点五段，B四端点三段，不跳过所属腿内部已知交替拐点；仅验证一层必要价格条件，不确认更深浪型',
      `此前两高两低的反向局部趋势${priorTrend.status === 'supported' ? '支持' : priorTrend.status === 'insufficient' ? '资料不足' : '不支持'}；不要求先识别到前置1–5，也未确认更大级别中的调整位置`,
      `形成时ATR(14)=${fmt(scale)}，最小单腿${fmt(scale * .25)}；端点、容差及一级依据冻结于${new Date(observedAt * 1000).toISOString()}`,
    ];
    candidates.set(id, { id, kind: 'elliott-zigzag', type: 'path', points, pointLabels: ['0', 'A', 'B', 'C'],
      label: `${sign > 0 ? '上行' : '下行'}锯齿调整候选`, color: '#9b71c1', status: 'tentative', score: 0, confirmedAt: observedAt,
      evidenceIds: points.map((_, i) => `structure:${id}:${i}`), explanation: factors.join('；'),
      elliott: { kind: 'zigzag-outer', direction: sign > 0 ? 'up' : 'down', pivotWidth: width, observedAt,
        formationScale: { atr: scale, period: 14, closedAt: observedAt }, legLengths: lengths,
        ratios: [{ name: 'B/A', value: bRetracement }, { name: 'C/A', value: lengths[2] / lengths[0] }], subdivisions,
        zigzag: { rule: 'zigzag-one-level-v1', priceTolerance: tolerance, bRetracement, cBeyondA: true, internalProfile: 'simple-5-3-5', priorTrend } },
      basis: { method: '波浪理论', convention: elliottZigzagConvention, factors,
        invalidation: '仅输出外层几何与一级5-3-5均匹配的历史候选；未来极值可能要求另一种计数，不回写已保存端点、首见ATR、容差及内部路径。必要条件全部匹配仍不确认完整递归浪型、2/4/B位置、C浪终结或后续反转；不生成方向评分、价格目标或胜率。' } });
  }
  const structures = (['up', 'down'] as const).flatMap(direction => [...candidates.values()].filter(s => s.elliott!.direction === direction)
    .sort((a, b) => b.points[3].time - a.points[3].time || a.confirmedAt - b.confirmedAt).slice(0, 1));
  return { structures, score: 0,
    evidence: structures.length ? [`独立锯齿扫描找到${candidates.size}组外层与一级5-3-5全部匹配的候选，按方向分别保留终点最近一组；不是完整递归或唯一波浪计数。`]
      : [`当前连续样本未找到外层与一级5-3-5同时匹配的简单锯齿候选；${unresolved}次外层扫描的内部尚未解析，未改画普通ABC或摆动冒充。`],
    limitations: [elliottZigzagConvention, '当前只解析非截短、非对角线A/C和简单ABC的B；对角线、复杂B浪与完整递归尚未解析；双重/三重简单锯齿由独立组成扫描器处理，不将未匹配视为全部锯齿形式都不存在。'] };
}
