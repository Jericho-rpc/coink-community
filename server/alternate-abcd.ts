import { nextCandleTime } from '../shared/market-intervals.ts';
import { createHash } from 'node:crypto';
import type { ChartStructure, HarmonicRatio } from '../shared/chart.ts';
import type { MarketData } from '../shared/types.ts';
import { atr } from '../shared/indicators.ts';
import { harmonicRatioMatches } from '../shared/harmonic.ts';
import { closedContinuousBars } from './market-geometry.ts';
import { observedPivotWindows, pivotPoint } from './pattern-observation.ts';
import type { PatternResult } from './pattern-analysis.ts';

// Numeric reference: https://harmonictrader.com/harmonic-patterns/alternate-abcd-pattern/
// Only the projection arithmetic is used. Scanning, tolerances and survival are local conventions.
export const alternateAbcdConvention = '连续已收盘K线、左右各2根确认的四个连续交替拐点A/B/C/D，无需X。CD从C沿AB方向延伸，必须已达到1.27AB或1.618AB，允许单侧5%超出；BC/AB采用0.382–0.886的本地筛选范围。BC从C投射1.618或2.24倍，CD/BC须在所用倍数的相对±5%内，且AB与BC投射价差不超过目标AB长度5%；这两项须同时成立，不能仅因CD变长就称扩展候选。完成区间取AB单侧范围与BC双侧范围交集。三腿最小长度为D右侧2根收盘时冻结ATR(14)的0.25倍与A绝对价1e-7的较大者。同一ABC与AB倍数首次合格D冻结；之后影线严格越过该AB倍数×1.05外沿撤下，不以新D复活。投射价和完成区间只是数学条件，不表示反转区或交易信号已验证。';

export function alternateAbcdPatterns(market: MarketData): PatternResult {
  const bars = closedContinuousBars(market), scales = atr(bars);
  const structures: ChartStructure[] = [], retained = new Set<string>();
  for (const { group, observedIndex } of observedPivotWindows(bars, 4)) {
    const [a, b, c, d] = group, direction = a.kind === 'high' ? 1 : -1, scale = scales[observedIndex];
    if (!(scale !== null && scale > 0)) continue;
    const ab = direction * (a.price - b.price), bc = direction * (c.price - b.price), cd = direction * (c.price - d.price);
    if (Math.min(ab, bc, cd) <= Math.max(scale * .25, Math.abs(a.price) * 1e-7)) continue;
    if (!harmonicRatioMatches(bc / ab, { minimum: .382, maximum: .886 })) continue;
    for (const abMultiple of [1.27, 1.618] as const) {
      const target = ab * abMultiple;
      if (!harmonicRatioMatches(cd / ab, { minimum: abMultiple, maximum: abMultiple * 1.05 })) continue;
      const projections = ([1.618, 2.24] as const).map(bcMultiple => ({ bcMultiple, gap: Math.abs(target - bc * bcMultiple) / target }))
        .filter(p => p.gap <= .05 + 1e-10 && harmonicRatioMatches(cd / bc, { minimum: p.bcMultiple * .95, maximum: p.bcMultiple * 1.05 }))
        .sort((a, b) => a.gap - b.gap);
      const projection = projections[0];
      if (!projection) continue;
      const { bcMultiple } = projection;
      const minimumCd = Math.max(target, bc * bcMultiple * .95), maximumCd = Math.min(target * 1.05, bc * bcMultiple * 1.05);
      const equalityPrice = c.price - direction * ab, abPrice = c.price - direction * target, bcPrice = c.price - direction * bc * bcMultiple;
      const boundary = c.price - direction * target * 1.05;
      const near = c.price - direction * minimumCd, far = c.price - direction * maximumCd;
      if (maximumCd < minimumCd || Math.min(equalityPrice, abPrice, bcPrice, boundary, near, far) <= 0) continue;
      const key = `${abMultiple}:${group.slice(0, 3).map(p => bars[p.index].time).join(':')}`;
      if (retained.has(key)) continue;
      retained.add(key);
      if (bars.slice(d.index + 1).some(bar => direction === 1 ? bar.low < boundary : bar.high > boundary)) continue;
      const points = group.map(p => pivotPoint(bars, p)), observedAt = nextCandleTime(bars[observedIndex].time, market.interval);
      const ratios: HarmonicRatio[] = [
        { name: 'BC/AB', value: bc / ab, minimum: .382, maximum: .886 },
        { name: 'CD/AB', value: cd / ab, minimum: abMultiple, maximum: abMultiple * 1.05 },
        { name: 'CD/BC', value: cd / bc, minimum: bcMultiple * .95, maximum: bcMultiple * 1.05 },
      ];
      const abBars = b.index - a.index, cdBars = d.index - c.index;
      const id = createHash('sha256').update(`${market.symbol}:${market.interval}:alternate-abcd:${key}:${points[3].time}`).digest('hex').slice(0, 18);
      const factors = [`${direction === 1 ? '看涨' : '看跌'}四点扩展候选；CD已越过标准等长价并达到${abMultiple}AB，不需要X点`,
        ratios.map(r => `${r.name}=${r.value.toFixed(4)}`).join('，'),
        `AB=${ab.toPrecision(8)}，BC=${bc.toPrecision(8)}，CD=${cd.toPrecision(8)}；从C沿AB方向投射${abMultiple}AB=${abPrice.toPrecision(8)}、${bcMultiple}BC=${bcPrice.toPrecision(8)}`,
        `两投射价差/目标AB长度=${projection.gap.toFixed(6)}，须≤0.05；完成区间${Math.min(near, far).toPrecision(8)}–${Math.max(near, far).toPrecision(8)}仅为数学交集`,
        `AB历时${abBars}根，CD历时${cdBars}根，时间比=${(cdBars / abBars).toFixed(4)}，未强制等时；D右侧两根收盘后才可观测`];
      structures.push({ id, kind: 'harmonic', type: 'path', points, pointLabels: ['A', 'B', 'C', 'D'],
        label: `${direction === 1 ? '看涨' : '看跌'} ${abMultiple} 扩展AB=CD 比例候选`, color: direction === 1 ? '#209d82' : '#d95868',
        confirmedAt: observedAt, status: 'tentative', score: 0, evidenceIds: points.map((_, n) => `structure:${id}:${n}`), explanation: factors.join('；'),
        basis: { method: '谐波形态', convention: alternateAbcdConvention, factors,
          invalidation: `后续影线${direction === 1 ? '跌破' : '升破'}冻结${abMultiple}×1.05AB外沿${boundary.toPrecision(8)}撤下；边界相等仍在容差内。同一ABC与AB倍数不以新D复活；这是本地存续规则，不是通用止损。` },
        harmonic: { family: 'alternate-abcd', alternateAbcd: { legs: { ab, bc, cd }, equalityPrice,
          projection: { abMultiple, bcMultiple, abPrice, bcPrice, relativeGap: projection.gap, tolerance: .05 },
          completionZone: { low: Math.min(near, far), high: Math.max(near, far) }, duration: { abBars, cdBars, ratio: cdBars / abBars } },
          evidence: { direction: direction === 1 ? 'bullish' : 'bearish', observedAt, ratios, formationScale: { atr: scale, period: 14, closedAt: observedAt },
            invalidation: { price: boundary, direction: direction === 1 ? 'below' : 'above', basis: 'ab-envelope' } } } });
    }
  }
  return { structures: structures.slice(-8), score: 0,
    evidence: structures.length ? [`找到${structures.length}个仍满足本地存续条件的1.27/1.618扩展AB=CD四点比例候选。`] : [],
    limitations: ['扩展AB=CD采用1.27/1.618AB与1.618/2.24BC的公开数学投射；拐点、BC回撤筛选、5%投射接近度、完成容差及撤下条件均为明确的本地约定，不覆盖全部变体，不验证潜在反转区。'] };
}
