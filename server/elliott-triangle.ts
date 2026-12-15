import { nextCandleTime } from '../shared/market-intervals.ts';
import { createHash } from 'node:crypto';
import { elliottTriangleNames, type ChartStructure, type ElliottTriangleVariant } from '../shared/chart.ts';
import type { MarketData } from '../shared/types.ts';
import { atr } from '../shared/indicators.ts';
import { closedContinuousBars } from './market-geometry.ts';
import { observedPivotWindows, pivotPoint } from './pattern-observation.ts';
import { elliottSubdivisions } from './elliott-subdivisions.ts';
import type { PatternResult } from './pattern-analysis.ts';

// Public pattern descriptions; the finite scanner and its tolerances are local conventions.
// https://chartschool.stockcharts.com/table-of-contents/market-analysis/elliott-wave-analysis-articles/identifying-elliott-wave-patterns
// https://elliottwave-forecast.com/trading/elliott-wave-triangle-patterns-ascending-descending-contracting/
export const elliottTriangleConvention = '三角调整扫描0-A-B-C-D-E六个已确认交替端点，分别使用左右各2/5/10根的当时可知序列；同根双侧极值排除，每腿至少首见ATR(14)的0.25倍且真实影线不越过所属腿端点。收敛型C不达A、D不达B、E不达C；B可越0，单列奔走属性。障碍型C/E依次内收，B与D之差不超过首见0.05ATR的本地近水平容差，单列实际差值，不把端点吸附到水平线。扩张型B/A、C/B、D/C、E/D均严格大于1。一级3-3-3-3-3只核对每腿简单ABC的必要价格条件，不解析复合调整、内部平台或E浪小三角。A-C和B-D连接真实端点；E可不足或越过A-C直线，不改动E以贴线。方向仅指A腿方向，未确认更大级别4/B/X位置、后续突破、终结或趋势延续。';
const fmt = (value: number) => value.toLocaleString('en-US', { maximumSignificantDigits: 12 });

export function elliottTrianglePatterns(market: MarketData): PatternResult {
  const bars = closedContinuousBars(market), scales = atr(bars);
  const candidates = new Map<string, ChartStructure>();
  for (const width of [2, 5, 10] as const) for (const { group: turns, observedIndex } of observedPivotWindows(bars, 6, width)) {
    const scale = scales[observedIndex];
    if (!(scale !== null && scale > 0)) continue;
    const prices = turns.map(p => p.price), lengths = prices.slice(1).map((price, i) => Math.abs(price - prices[i]));
    const tolerance = Math.max(Number.EPSILON * 32 * Math.max(...prices.map(Math.abs)), scale * 1e-8);
    if (lengths.some(length => length < scale * .25)) continue;
    if (!turns.slice(1).every((end, i) => {
      const start = turns[i], low = Math.min(start.price, end.price), high = Math.max(start.price, end.price);
      return bars.slice(start.index, end.index + 1).every(c => c.low >= low - tolerance && c.high <= high + tolerance);
    })) continue;
    const sign = turns[0].kind === 'low' ? 1 : -1;
    const [zero, a, b, c, d, e] = prices.map(price => sign * price);
    if (!(a > zero + tolerance && b < a - tolerance && c > b + tolerance && d < c - tolerance && e > d + tolerance)) continue;
    const barrierTolerance = Math.max(tolerance, .05 * scale), inward = c < a - tolerance && e < c - tolerance;
    let variant: ElliottTriangleVariant;
    if (inward && Math.abs(d - b) <= barrierTolerance) variant = 'barrier';
    else if (inward && d > b + barrierTolerance) variant = 'contracting';
    else if (lengths.slice(1).every((length, i) => length > lengths[i] + tolerance)) variant = 'expanding';
    else continue;
    const points = turns.map(p => pivotPoint(bars, p)), observedAt = nextCandleTime(bars[observedIndex].time, market.interval);
    const id = createHash('sha256').update(JSON.stringify([market.symbol, market.interval, market.source, 'elliott-triangle', variant, points])).digest('hex').slice(0, 18);
    if (candidates.has(id) && candidates.get(id)!.confirmedAt <= observedAt) continue;
    const bBeyondStart = b < zero - tolerance, running = variant !== 'expanding' && bBeyondStart;
    const linePrice = points[1].price + (points[3].price - points[1].price) * (points[5].time - points[1].time) / (points[3].time - points[1].time);
    const delta = points[5].price - linePrice, outwardDelta = sign * delta;
    const subdivisions = elliottSubdivisions(bars, turns, width, observedIndex, market.interval, 'triangle');
    const matched = subdivisions.legs.filter(leg => leg.state === 'matched').length;
    const factors = [
      `${running ? '奔走属性 · ' : ''}${elliottTriangleNames[variant]}外层价格候选，方向仅指A腿${sign > 0 ? '上行' : '下行'}；六点均为真实高低点，右侧${width}根收盘后才可观测，拐点宽度不是浪级`,
      `A/B/C/D/E幅度${lengths.map(fmt).join(' / ')}；相邻幅度比${lengths.slice(1).map((length, i) => fmt(length / lengths[i])).join(' / ')}`,
      variant === 'expanding' ? '后续每腿严格大于前腿；不把扩张型的B越0称为奔走三角' : `C不达A、E不达C；${variant === 'barrier' ? `B-D价差${fmt(Math.abs(prices[4] - prices[2]))}不超过本地近水平容差${fmt(barrierTolerance)}` : 'D严格向B内侧收缩'}；B${bBeyondStart ? '越过' : '未越过'}A起点`,
      `E相对A-C直线投影价${fmt(linePrice)}的实际差值${fmt(delta)}；${Math.abs(outwardDelta) <= tolerance ? '在浮点容差内贴线' : outwardDelta > 0 ? '越过连线' : '未达到连线'}允许存在，不改动真实E端点`,
      `一级3-3-3-3-3必要条件${matched}/5腿匹配；每腿仅检查简单三段，不匹配可为其他尚未解析调整，不据此判定整个浪型无效`,
      `形成时ATR(14)=${fmt(scale)}，最小腿${fmt(scale * .25)}；端点、分类容差与内部证据冻结于${new Date(observedAt * 1000).toISOString()}`,
    ];
    candidates.set(id, { id, kind: 'elliott-triangle', type: 'path', points, pointLabels: ['0', 'A', 'B', 'C', 'D', 'E'],
      label: `${running ? '奔走 · ' : ''}${elliottTriangleNames[variant]}外层候选`, color: '#a172ba', status: 'tentative', score: 0, confirmedAt: observedAt,
      evidenceIds: points.map((_, i) => `structure:${id}:${i}`), explanation: factors.join('；'),
      elliott: { kind: 'triangle-outer', direction: sign > 0 ? 'up' : 'down', pivotWidth: width, observedAt,
        formationScale: { atr: scale, period: 14, closedAt: observedAt }, legLengths: lengths, ratios: [], subdivisions,
        triangle: { rule: 'triangle-outer-v1', variant, running, priceTolerance: tolerance, barrierTolerance, bBeyondStart,
          ...(variant === 'barrier' ? { barrierSide: sign < 0 ? 'upper' as const : 'lower' as const } : {}),
          ac: [points[1], points[3]], bd: [points[2], points[4]],
          eVsAC: { linePrice, delta, position: Math.abs(outwardDelta) <= tolerance ? 'on-line' : outwardDelta > 0 ? 'overshoot' : 'inside' } } },
      basis: { method: '波浪理论', convention: elliottTriangleConvention, factors,
        invalidation: '历史六端点候选及首次可观测依据保持不变；未来极值可要求另一种计数。外层与一级必要条件全部匹配仍不确认更深细分、更大级别位置、E浪终结或随后突破；不提供方向评分、突破目标或胜率。A-C/B-D仅为真实端点参考线，不外推为未来转折时间或交易边界。' } });
  }
  // Preserve each explicitly selectable family, running attribute and barrier
  // orientation. A newer ordinary contraction cannot conceal a running one.
  const groups = new Map<string, ChartStructure[]>();
  for (const candidate of candidates.values()) {
    const g = candidate.elliott!.triangle!, key = `${g.variant}:${g.running}:${g.barrierSide ?? ''}`;
    const group = groups.get(key) ?? []; group.push(candidate); groups.set(key, group);
  }
  const structures = [...groups.values()].map(group => group.sort((a, b) => b.points[5].time - a.points[5].time || a.confirmedAt - b.confirmedAt)[0]);
  return { structures, score: 0,
    evidence: structures.length ? [`三角调整找到${candidates.size}组六端点外层候选，按收敛/障碍/扩张、奔走属性及障碍方向分别保留最近一组；不是唯一波浪计数。`] : ['当前连续已收盘样本没有满足本地端点、幅度及分类条件的A–B–C–D–E三角调整候选。'],
    limitations: [elliottTriangleConvention, '未确认三角调整处于4/B/X浪或组合末端；内部复合三段、平台、E浪嵌套三角及更深递归未解析。不能将图表形态学三角形替代本结构，不能据收敛或奔走外形宣称强趋势、趋势延续或终结。'] };
}
