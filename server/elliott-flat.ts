import { nextCandleTime } from '../shared/market-intervals.ts';
import { createHash } from 'node:crypto';
import { elliottFlatNames, type ChartStructure, type ElliottFlatVariant } from '../shared/chart.ts';
import type { MarketData } from '../shared/types.ts';
import { atr } from '../shared/indicators.ts';
import { closedContinuousBars } from './market-geometry.ts';
import { observedPivotWindows, pivotPoint, reversalPriorTrend } from './pattern-observation.ts';
import { elliottSubdivisions } from './elliott-subdivisions.ts';
import type { PatternResult } from './pattern-analysis.ts';

// Independently implemented price conventions, not a complete recursive wave count:
// https://chartschool.stockcharts.com/table-of-contents/market-analysis/elliott-wave-analysis-articles/identifying-elliott-wave-patterns
// https://elliottwave-forecast.com/elliott-wave-theory/
export const elliottFlatConvention = '平台按0-A-B-C四个已确认交替拐点扫描，分别使用左右各2/5/10根的当时可知序列；同根双侧极值排除。B/A回撤至少90%是本扫描器采用的深回撤分类口径，不将常见123.6%/161.8%比例作为硬门槛。普通平台B未越0且C达到或越A；扩散平台B越0且C越A；奔走平台B越0而C未达A。B或C与边界的相等使用公开列明的浮点容差，扩散/奔走的C等于A时不分类。每腿至少形成时ATR(14)的0.25倍且真实区间不越过该腿端点。一级内部按3-3-5核验：A/B只解析简单三段必要价格条件，C只解析非截短、非对角线五段必要价格条件；未解析可为其他细分，不能判为浪型无效。外层几何、一级细分、先前局部高低点趋势分别记录，未确认更大级别中的调整位置。';
const fmt = (n: number) => n.toLocaleString('en-US', { maximumSignificantDigits: 12 });

export function elliottFlatPatterns(market: MarketData): PatternResult {
  const bars = closedContinuousBars(market), scales = atr(bars);
  const candidates = new Map<string, ChartStructure>();
  for (const width of [2, 5, 10] as const) for (const { group: turns, preceding, observedIndex } of observedPivotWindows(bars, 4, width)) {
    const scale = scales[observedIndex];
    if (!(scale !== null && scale > 0)) continue;
    const prices = turns.map(p => p.price), lengths = prices.slice(1).map((p, i) => Math.abs(p - prices[i]));
    const tolerance = Math.max(Number.EPSILON * 32 * Math.max(...prices.map(Math.abs)), scale * 1e-8);
    if (lengths.some(length => length < .25 * scale)) continue;
    if (!turns.slice(1).every((end, i) => {
      const start = turns[i], low = Math.min(start.price, end.price), high = Math.max(start.price, end.price);
      return bars.slice(start.index, end.index + 1).every(c => c.low >= low - tolerance && c.high <= high + tolerance);
    })) continue;
    const sign = turns[0].kind === 'high' ? -1 : 1;
    const [zero, a, b, c] = prices.map(price => sign * price);
    if (!(a > zero + tolerance && b < a - tolerance && c > b + tolerance)) continue;
    const bRetracement = lengths[1] / lengths[0];
    if (lengths[1] + tolerance < .9 * lengths[0]) continue;
    const bBeyondStart = b < zero - tolerance, cBeyondA = c > a + tolerance;
    let variant: ElliottFlatVariant;
    if (!bBeyondStart && c >= a - tolerance) variant = 'regular';
    else if (bBeyondStart && cBeyondA) variant = 'expanded';
    else if (bBeyondStart && c < a - tolerance) variant = 'running';
    else continue;
    const points = turns.map(p => pivotPoint(bars, p));
    const id = createHash('sha256').update(JSON.stringify([market.symbol, market.interval, market.source, 'elliott-flat', variant, points])).digest('hex').slice(0, 18);
    const observedAt = nextCandleTime(bars[observedIndex].time, market.interval);
    if (candidates.has(id) && candidates.get(id)!.confirmedAt <= observedAt) continue;
    const subdivisions = elliottSubdivisions(bars, turns, width, observedIndex, market.interval, 'flat');
    const priorTrend = reversalPriorTrend(bars, preceding, -sign, tolerance);
    const matched = subdivisions.legs.filter(leg => leg.state === 'matched').length;
    const factors = [
      `${elliottFlatNames[variant]}外层几何；0/A/B/C均为真实高低点，右侧${width}根收盘后才可观测，宽度不是艾略特浪级`,
      `A/B/C幅度${lengths.map(fmt).join(' / ')}；B/A=${fmt(bRetracement)}（本地最小回撤0.9），C/A=${fmt(lengths[2] / lengths[0])}`,
      `B${bBeyondStart ? '严格越过' : '未越过'}A起点${fmt(prices[0])}；C${cBeyondA ? '严格越过' : Math.abs(c - a) <= tolerance ? '在浮点容差内达到' : '未达到'}A终点${fmt(prices[1])}；价格边界容差${fmt(tolerance)}`,
      `一级3-3-5必要条件${matched}/3段匹配；仅在首次可观测前缀解析A/B简单三段与C非截短五段，不支持的内部组合保持未解析`,
      `此前两高两低的反向局部趋势${priorTrend.status === 'supported' ? '支持' : priorTrend.status === 'insufficient' ? '资料不足' : '不支持'}；不据局部趋势确认更大级别中的调整位置、强趋势或奔走平台完成`,
      `形成时ATR(14)=${fmt(scale)}；每腿最小${fmt(scale * .25)}；参数与内部核验停留于${new Date(observedAt * 1000).toISOString()}`,
    ];
    candidates.set(id, { id, kind: 'elliott-flat', label: `${sign > 0 ? '上行' : '下行'}${elliottFlatNames[variant]}外层候选`, type: 'path', points, pointLabels: ['0', 'A', 'B', 'C'],
      color: '#9971c9', status: 'tentative', score: 0, confirmedAt: observedAt,
      evidenceIds: points.map((_, i) => `structure:${id}:${i}`), explanation: factors.join('；'),
      elliott: { kind: 'flat-outer', direction: sign > 0 ? 'up' : 'down', pivotWidth: width, observedAt,
        formationScale: { atr: scale, period: 14, closedAt: observedAt }, legLengths: lengths,
        ratios: [{ name: 'B/A', value: bRetracement }, { name: 'C/A', value: lengths[2] / lengths[0] }], subdivisions,
        flat: { rule: 'flat-outer-v1', variant, minimumBRetracement: .9, priceTolerance: tolerance, bBeyondStart, cBeyondA, priorTrend } },
      basis: { method: '波浪理论', convention: elliottFlatConvention, factors,
        invalidation: '这是已观测四端点的历史价格候选；后续同侧更极端端点可能产生另一候选，但不回写本图端点、首次可观测时间、ATR及内部证据。一级3-3-5全部匹配仍不确认更深细分、调整位置、C浪终结或随后反转，不生成目标、方向评分或概率。' } });
  }
  // Keep each named variant available; a newer expanded flat cannot conceal
  // the most recent regular or running candidate requested by the user.
  const structures = (['regular', 'expanded', 'running'] as const).flatMap(variant => [...candidates.values()]
    .filter(s => s.elliott!.flat!.variant === variant)
    .sort((a, b) => b.points[3].time - a.points[3].time || a.confirmedAt - b.confirmedAt).slice(0, 1));
  return { structures, score: 0, evidence: structures.length ? [`平台扫描找到${candidates.size}组外层价格候选，按普通/扩散/奔走分别保留终点最近的一组；不是唯一波浪计数。`] : ['当前连续样本没有满足本地深回撤、端点区间及幅度条件的平台外层候选。'],
    limitations: [elliottFlatConvention, '未推定平台所在的2/4/B浪位置；A/B复杂调整、C对角线及更深细分尚未解析，未匹配不等于浪型必然无效。'] };
}
