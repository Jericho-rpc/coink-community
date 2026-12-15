import { nextCandleTime } from '../shared/market-intervals.ts';
import { createHash } from 'node:crypto';
import type { ChartStructure, ElliottGeometry, ElliottMultipleZigzagWave } from '../shared/chart.ts';
import type { MarketData } from '../shared/types.ts';
import { atr } from '../shared/indicators.ts';
import { elliottMultipleZigzagInstruction } from '../shared/elliott-multiple-zigzag.ts';
import { closedContinuousBars } from './market-geometry.ts';
import { observedPivotWindows, pivotPoint } from './pattern-observation.ts';
import { elliottSubdivisions } from './elliott-subdivisions.ts';
import type { PatternResult } from './pattern-analysis.ts';

// Finite composition, not arbitrary recursive grammar recognition.
// https://chartschool.stockcharts.com/table-of-contents/market-analysis/elliott-wave-analysis-articles/identifying-elliott-wave-patterns
export function elliottMultipleZigzagPatterns(market: MarketData): PatternResult {
  const bars = closedContinuousBars(market), scales = atr(bars);
  const candidates = new Map<string, ChartStructure>();
  type Part = NonNullable<ElliottGeometry['multipleZigzag']>['parts'][number];
  const partCache = new Map<string, Omit<Part, 'wave'> | null>();
  for (const count of [2, 3] as const) for (const width of [2, 5, 10] as const) {
    const componentCount = count * 2 - 1;
    for (const { group: turns, observedIndex } of observedPivotWindows(bars, componentCount * 3 + 1, width)) {
      const scale = scales[observedIndex];
      if (!(scale !== null && scale > 0)) continue;
      const sign = turns[0].kind === 'low' ? 1 : -1, prices = turns.map(p => sign * p.price);
      const tolerance = Math.max(Number.EPSILON * 32 * Math.max(...prices.map(Math.abs)), scale * 1e-8);
      // Require progressive sharp corrections. X stays inside the immediately
      // preceding W/Y range. This is an explicit supported local variant.
      if (!(prices[6] > prices[0] + tolerance && prices[9] > prices[3] + tolerance)) continue;
      if (count === 3 && !(prices[12] > prices[6] + tolerance && prices[15] > prices[9] + tolerance)) continue;
      const names: ElliottMultipleZigzagWave[] = count === 2 ? ['W', 'X1', 'Y'] : ['W', 'X1', 'Y', 'X2', 'Z'];
      const parts: Part[] = [];
      for (let i = 0; i < componentCount; i++) {
        const group = turns.slice(i * 3, i * 3 + 4), key = `${width}:${group.map(p => p.index).join(':')}`;
        let part = partCache.get(key);
        if (part === undefined) {
          part = null;
          const knownIndex = group[3].index + width, localScale = scales[knownIndex];
          if (localScale !== null && localScale > 0) {
            const raw = group.map(p => p.price), dir = group[0].kind === 'low' ? 1 : -1;
            const [zero, a, b, c] = raw.map(p => dir * p);
            const e = Math.max(Number.EPSILON * 32 * Math.max(...raw.map(Math.abs)), localScale * 1e-8);
            const legs = group.slice(1), lengths = legs.map((p, n) => Math.abs(p.price - group[n].price));
            const bounded = legs.every((end, n) => {
              const start = group[n], low = Math.min(start.price, end.price), high = Math.max(start.price, end.price);
              return bars.slice(start.index, end.index + 1).every(bar => bar.low >= low - e && bar.high <= high + e);
            });
            if (a > zero + e && b < a - e && b > zero + e && c > a + e && lengths.every(v => v >= localScale * .25) && bounded) {
              const subdivisions = elliottSubdivisions(bars, group, width, knownIndex, market.interval, false);
              if (subdivisions.state === 'matched') {
                const observedAt = nextCandleTime(bars[knownIndex].time, market.interval);
                part = { points: group.map(p => pivotPoint(bars, p)), subdivisions, observedAt, pivotWidth: width,
                  formationScale: { atr: localScale, period: 14, closedAt: observedAt }, priceTolerance: e };
              }
            }
          }
          partCache.set(key, part);
        }
        if (!part) break;
        parts.push({ ...part, wave: names[i] });
      }
      if (parts.length !== componentCount) continue;
      const observedAt = nextCandleTime(bars[observedIndex].time, market.interval);
      const allPoints = parts.flatMap((p, n) => n ? p.points.slice(1) : p.points);
      const id = createHash('sha256').update(JSON.stringify([market.symbol, market.interval, market.source, 'elliott-multiple-zigzag', count, allPoints])).digest('hex').slice(0, 18);
      if (candidates.has(id) && candidates.get(id)!.confirmedAt <= observedAt) continue;
      const points = [parts[0].points[0], ...parts.map(p => p.points[3])];
      const title = count === 2 ? '双重锯齿' : '三重锯齿';
      const factors = [`${sign > 0 ? '上行' : '下行'}${title}候选，${count === 2 ? 'W-X-Y' : 'W-X₁-Y-X₂-Z'}；采用同一${width}根外层拐点宽度和连续已收盘K线，不跳过组成边界间的交替拐点`,
        `${parts.length}个组成部分分别通过真实0-A-B-C与一级5-3-5；X方向反向、未完全回撤前一W/Y，Y/Z终点逐次超过前一顺向组成终点；这是当前明确支持的局部分类口径`,
        '每一组成部分在其自身首次可观测时冻结ATR、价格容差和内部路径；较晚组成不能改写前面的内部核验，拐点宽度不是正式艾略特浪级',
        '当前X只解析简单5-3-5锯齿；平台、三角和复合X及混合双重三/三重三尚未解析，不以普通ABC替代',
        '全部仍是有限深度候选，更大浪级调整位置未知，不宣称调整终结、随后反转或价格目标'];
      candidates.set(id, { id, kind: 'elliott-multiple-zigzag', type: 'path', points,
        pointLabels: count === 2 ? ['0', 'W', 'X', 'Y'] : ['0', 'W', 'X₁', 'Y', 'X₂', 'Z'],
        label: `${sign > 0 ? '上行' : '下行'}${title}候选`, color: '#9770c0', status: 'tentative', score: 0, confirmedAt: observedAt,
        evidenceIds: points.map((_, i) => `structure:${id}:${i}`), explanation: factors.join('；'),
        elliott: { kind: 'multiple-zigzag', direction: sign > 0 ? 'up' : 'down', pivotWidth: width, observedAt,
          formationScale: { atr: scale, period: 14, closedAt: observedAt }, legLengths: points.slice(1).map((p, i) => Math.abs(p.price - points[i].price)), ratios: [],
          multipleZigzag: { rule: 'multiple-simple-zigzag-v1', count, position: 'unverified', connectorProfile: 'simple-5-3-5', priceTolerance: tolerance, parts: structuredClone(parts) } },
        basis: { method: '波浪理论', convention: elliottMultipleZigzagInstruction, factors,
          invalidation: '这是首次可观测时保存的有限深度历史候选；后续计数可变，不回写组成端点、ATR或内部证据。并未验证无限递归、更大浪级位置或调整终结，不生成方向评分、胜率或交易信号。' } });
    }
  }
  const structures = ([2, 3] as const).flatMap(count => (['up', 'down'] as const).flatMap(direction => [...candidates.values()]
    .filter(s => s.elliott!.multipleZigzag!.count === count && s.elliott!.direction === direction)
    .sort((a, b) => b.points.at(-1)!.time - a.points.at(-1)!.time || a.confirmedAt - b.confirmedAt).slice(0, 1)));
  return { structures, score: 0, evidence: [structures.length
    ? `找到${candidates.size}组所有组成及各自一级5-3-5均匹配的多重锯齿候选，分别保留双重/三重及上下行最近候选。`
    : '当前连续样本没有所有组成及各自一级内部均匹配的双重/三重简单锯齿；未改用单锯齿或三段摆动替代。'],
    limitations: [elliottMultipleZigzagInstruction] };
}
