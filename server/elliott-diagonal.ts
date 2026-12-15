import { nextCandleTime } from '../shared/market-intervals.ts';
import { createHash } from 'node:crypto';
import { elliottDiagonalNames, type ChartStructure, type ElliottDiagonalRole, type ElliottDiagonalVariant } from '../shared/chart.ts';
import type { MarketData } from '../shared/types.ts';
import { atr } from '../shared/indicators.ts';
import { closedContinuousBars } from './market-geometry.ts';
import { observedPivotWindows, pivotPoint } from './pattern-observation.ts';
import { elliottSubdivisions } from './elliott-subdivisions.ts';
import type { PatternResult } from './pattern-analysis.ts';

// Independent, finite price-rule implementation; no proprietary chart code.
// https://chartschool.stockcharts.com/table-of-contents/market-analysis/elliott-wave-analysis-articles/identifying-elliott-wave-patterns
export const elliottDiagonalConvention = '对角线独立于普通推动浪与A-B-C-D-E三角调整，使用连续已收盘K线、左右各2/5/10根拐点的首次可观测序列；同根双侧极值不指定先后。0-1-2-3-4-5六端点与真实影线区间相符，每腿至少首次可观测ATR(14)的0.25倍。2不触及0、3超过1、4不触及2且严格进入1浪价格区域、5超过3；3不为1/3/5中严格最短。采用非截短对角线口径：收敛型1>3>5且2>4，扩张型1<3<5且2<4；真实1-3及2-4同向边界须分别收敛或扩张，共同时间范围内保持正宽，收敛交点须在5之后。终结型逐腿匹配一级简单3-3-3-3-3，支持收敛和扩张；引导型逐腿匹配一级非对角线5-3-5-3-5，只支持收敛。五腿全部匹配才输出，复杂三段及更深递归未解析。所有端点、ATR、边界和细分在首次可观测前缀冻结，宽度不代表浪级；局部图形不确认更大级别1/A或5/C位置，也不确认趋势终结或延续。';
const fmt = (n: number) => n.toLocaleString('en-US', { maximumSignificantDigits: 12 });

export function elliottDiagonalPatterns(market: MarketData): PatternResult {
  const bars = closedContinuousBars(market), scales = atr(bars);
  const candidates = new Map<string, ChartStructure>();
  for (const width of [2, 5, 10] as const) for (const { group: turns, observedIndex } of observedPivotWindows(bars, 6, width)) {
    const scale = scales[observedIndex];
    if (!(scale !== null && scale > 0)) continue;
    const direction = turns[0].kind === 'low' ? 1 : -1;
    const prices = turns.map(p => direction * p.price), lengths = prices.slice(1).map((p, i) => Math.abs(p - prices[i]));
    const tolerance = Math.max(Number.EPSILON * 32 * Math.max(...prices.map(Math.abs)), scale * 1e-8);
    if (lengths.some(length => length < scale * .25)) continue;
    if (!(prices[2] > prices[0] + tolerance && prices[3] > prices[1] + tolerance
      && prices[4] > prices[2] + tolerance && prices[4] < prices[1] - tolerance && prices[5] > prices[3] + tolerance)) continue;
    if (lengths[2] + tolerance < Math.min(lengths[0], lengths[4])) continue;
    if (!turns.slice(1).every((end, i) => {
      const start = turns[i], low = Math.min(start.price, end.price), high = Math.max(start.price, end.price);
      return bars.slice(start.index, end.index + 1).every(c => c.low >= low - tolerance && c.high <= high + tolerance);
    })) continue;
    let variant: ElliottDiagonalVariant;
    if (lengths[0] > lengths[2] + tolerance && lengths[2] > lengths[4] + tolerance && lengths[1] > lengths[3] + tolerance) variant = 'contracting';
    else if (lengths[0] + tolerance < lengths[2] && lengths[2] + tolerance < lengths[4] && lengths[1] + tolerance < lengths[3]) variant = 'expanding';
    else continue;
    // Normalized prices let the same arithmetic handle both chart directions.
    const oneThreeSlope = (prices[3] - prices[1]) / (bars[turns[3].index].time - bars[turns[1].index].time);
    const twoFourSlope = (prices[4] - prices[2]) / (bars[turns[4].index].time - bars[turns[2].index].time);
    const boundary = (index: number, a: 1 | 2, slope: number) => prices[a] + (bars[index].time - bars[turns[a].index].time) * slope;
    const gap = (index: number) => boundary(index, 1, oneThreeSlope) - boundary(index, 2, twoFourSlope);
    const first = gap(turns[2].index), later = gap(turns[4].index), final = gap(turns[5].index);
    if (!(first > tolerance && later > tolerance && final > tolerance)) continue;
    if (variant === 'contracting' ? !(later < first - tolerance) : !(later > first + tolerance)) continue;
    const slopeDifference = oneThreeSlope - twoFourSlope;
    const apexTime = bars[turns[2].index].time - first / slopeDifference;
    if (!Number.isFinite(apexTime) || Math.abs(apexTime) > 8.64e12 || variant === 'contracting' && apexTime <= bars[turns[5].index].time) continue;
    const points = turns.map(p => pivotPoint(bars, p)), observedAt = nextCandleTime(bars[observedIndex].time, market.interval);
    const normalizedBoundary = boundary(turns[5].index, 1, oneThreeSlope), signedDelta = prices[5] - normalizedBoundary;
    for (const role of (variant === 'contracting' ? ['leading', 'ending'] : ['ending']) as ElliottDiagonalRole[]) {
      const subdivisions = elliottSubdivisions(bars, turns, width, observedIndex, market.interval, role === 'leading' ? true : 'ending-diagonal');
      if (subdivisions.state !== 'matched') continue;
      const internalProfile = role === 'leading' ? '5-3-5-3-5' as const : '3-3-3-3-3' as const;
      const id = createHash('sha256').update(JSON.stringify([market.symbol, market.interval, market.source, 'elliott-diagonal', role, variant, points])).digest('hex').slice(0, 18);
      if (candidates.has(id) && candidates.get(id)!.confirmedAt <= observedAt) continue;
      const shape = variant === 'contracting' ? '收敛' : '扩张';
      const factors = [
        `${direction > 0 ? '上行' : '下行'}${shape}${elliottDiagonalNames[role]}候选；真实六端点，右侧${width}根收盘才可观测`,
        `1/3/5幅度${[lengths[0], lengths[2], lengths[4]].map(fmt).join(' / ')}；2/4幅度${[lengths[1], lengths[3]].map(fmt).join(' / ')}；3不是严格最短`,
        `2未触及0，4未触及2且与1浪有正宽价格重叠，5严格超过3；未采用截短五浪`,
        `真实1-3和2-4边界${shape}；共同区间宽度${fmt(first)} → ${fmt(later)}；5相对1-3投影的顺势差${fmt(signedDelta)}`,
        `一级${internalProfile}五腿全部匹配；只解析简单三段与非对角线五段，更深递归未知`,
        `${elliottDiagonalNames[role]}在更大浪级中的${role === 'leading' ? '1/A' : '5/C'}位置尚未核验；不由局部楔形确认趋势${role === 'leading' ? '延续' : '终结'}`,
        `首次可观测ATR(14)=${fmt(scale)}；每腿最小${fmt(scale * .25)}；浮点边界容差${fmt(tolerance)}`,
      ];
      candidates.set(id, { id, kind: 'elliott-diagonal', type: 'path', points, pointLabels: ['0', '1', '2', '3', '4', '5'],
        label: `${direction > 0 ? '上行' : '下行'}${shape}${elliottDiagonalNames[role]}候选`, color: '#b979ad', status: 'tentative', score: 0, confirmedAt: observedAt,
        evidenceIds: points.map((_, i) => `structure:${id}:${i}`), explanation: factors.join('；'),
        elliott: { kind: 'diagonal-outer', direction: direction > 0 ? 'up' : 'down', pivotWidth: width, observedAt,
          formationScale: { atr: scale, period: 14, closedAt: observedAt }, legLengths: lengths,
          ratios: [{ name: '2/1', value: lengths[1] / lengths[0] }, { name: '4/3', value: lengths[3] / lengths[2] }], subdivisions,
          diagonal: { rule: 'diagonal-one-level-v1', role, variant, internalProfile, priceTolerance: tolerance, position: 'unverified',
            overlap: { low: Math.max(Math.min(points[0].price, points[1].price), Math.min(points[3].price, points[4].price)),
              high: Math.min(Math.max(points[0].price, points[1].price), Math.max(points[3].price, points[4].price)) },
            oneThree: [points[1], points[3]], twoFour: [points[2], points[4]], width: { first, later }, apexTime,
            fifthVsBoundary: { linePrice: direction * normalizedBoundary, signedDelta,
              position: Math.abs(signedDelta) <= tolerance ? 'on-line' : signedDelta > 0 ? 'throw-over' : 'inside' } } },
        basis: { method: '波浪理论', convention: elliottDiagonalConvention, factors,
          invalidation: '这是非截短对角线的历史几何与一级内部候选，不是已确认的正式浪位。更大级别1/A或5/C位置、更深子浪均未知；后续新极值可能产生其他计数，不回写原端点、冻结ATR、投影边界和子路径。5越过1-3投影只记录为越线，不确认终结、延续、突破目标或胜率。' } });
    }
  }
  const structures = (['leading', 'ending'] as const).flatMap(role => (['contracting', 'expanding'] as const).flatMap(variant =>
    (['up', 'down'] as const).flatMap(direction => [...candidates.values()].filter(s => s.elliott!.diagonal!.role === role
      && s.elliott!.diagonal!.variant === variant && s.elliott!.direction === direction)
      .sort((a, b) => b.points[5].time - a.points[5].time || a.confirmedAt - b.confirmedAt).slice(0, 1))));
  return { structures, score: 0,
    evidence: structures.length ? [`对角线找到${candidates.size}组外层及一级内部全部匹配的候选，按引导/终结、收敛/扩张和方向分别保留最新；更大浪级位置尚未确认。`]
      : ['当前连续样本没有同时满足非截短对角线几何、真实区间和五腿一级细分的候选，未用普通楔形或三角调整替代。'],
    limitations: [elliottDiagonalConvention, '未解析扩张引导型、3-3-3-3-3引导型、截短对角线、复杂内部调整及更深递归；局部楔形不证明更大浪级位置，不预测趋势终结或延续。'] };
}
