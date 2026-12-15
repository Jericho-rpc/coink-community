import { nextCandleTime } from '../shared/market-intervals.ts';
import { createHash } from 'node:crypto';
import type { ChartStructure, HarmonicRatio } from '../shared/chart.ts';
import type { MarketData } from '../shared/types.ts';
import { atr } from '../shared/indicators.ts';
import { harmonicRatioMatches } from '../shared/harmonic.ts';
import { closedContinuousBars } from './market-geometry.ts';
import { observedPivotWindows, pivotPoint } from './pattern-observation.ts';
import type { PatternResult } from './pattern-analysis.ts';

// Numeric reference: https://harmonictrader.com/harmonic-patterns/abcd-pattern/
// The source's reciprocal BC projection converges with the equal-leg price.
// Our one-sided 5% overshoot, pivot selection and survival rules are local.
export const abcdConvention = '连续已收盘K线、左右各2根确认的四个连续交替拐点A/B/C/D，无需X点。BC/AB为0.382–0.886，CD/BC为1.13–2.618；CD必须已达到AB长度，CD/AB允许1–1.05的本地单侧超出容差，不把尚未等长的未完成CD计入。三腿最小长度取D右侧两根收盘时冻结ATR(14)的0.25倍与A绝对价1e-7的较大者。A/B/C首次符合全部条件的D即冻结；后续影线越过C投射1.05AB的外沿则撤下，不以同一ABC的新D复活。BC投射与等长价的交集形成有限完成区间；时间比例单独显示，不强制AB/CD时间相等。以上只验证标准AB=CD局部价格比例，不确认反转或PRZ有效性，不替代Alternate AB=CD。';

export function abcdPatterns(market: MarketData): PatternResult {
  const bars = closedContinuousBars(market), scales = atr(bars);
  const structures: ChartStructure[] = [], retained = new Set<string>();
  for (const { group, observedIndex } of observedPivotWindows(bars, 4)) {
    const [a, b, c, d] = group, direction = a.kind === 'high' ? 1 : -1;
    const scale = scales[observedIndex];
    if (!(scale !== null && scale > 0)) continue;
    const ab = direction * (a.price - b.price), bc = direction * (c.price - b.price), cd = direction * (c.price - d.price);
    if (Math.min(ab, bc, cd) <= Math.max(scale * 0.25, Math.abs(a.price) * 1e-7)) continue;
    const ratios: HarmonicRatio[] = [
      { name: 'BC/AB', value: bc / ab, minimum: 0.382, maximum: 0.886 },
      { name: 'CD/BC', value: cd / bc, minimum: 1.13, maximum: 2.618 },
      { name: 'CD/AB', value: cd / ab, minimum: 1, maximum: 1.05 },
    ];
    if (!ratios.every(r => harmonicRatioMatches(r.value, r))) continue;
    const equalityPrice = c.price - direction * ab;
    const boundary = c.price - direction * ab * 1.05;
    // Intersect the two independent projection ranges, rather than labeling
    // the entire overshoot allowance as a verified reversal zone.
    const minimumCd = Math.max(ab, 1.13 * bc), maximumCd = Math.min(1.05 * ab, 2.618 * bc);
    const near = c.price - direction * minimumCd, far = c.price - direction * maximumCd;
    if (maximumCd < minimumCd || Math.min(equalityPrice, boundary, near, far) <= 0) continue;
    const key = group.slice(0, 3).map(p => bars[p.index].time).join(':');
    if (retained.has(key)) continue;
    retained.add(key);
    // At the boundary itself the configured maximum ratio is still valid.
    if (bars.slice(d.index + 1).some(bar => direction === 1 ? bar.low < boundary : bar.high > boundary)) continue;
    const points = group.map(p => pivotPoint(bars, p)), observedAt = nextCandleTime(bars[observedIndex].time, market.interval);
    const abBars = b.index - a.index, cdBars = d.index - c.index;
    const id = createHash('sha256').update(`${market.symbol}:${market.interval}:谐波形态:abcd:${key}:${points[3].time}`).digest('hex').slice(0, 18);
    const factors = [
      `${direction === 1 ? '看涨' : '看跌'}标准AB=CD四点比例候选；无需X点，D已达到等长投射`,
      ratios.map(r => `${r.name}=${r.value.toFixed(4)}`).join('，'),
      `AB=${ab.toPrecision(8)}，BC=${bc.toPrecision(8)}，CD=${cd.toPrecision(8)}；等长价C${direction === 1 ? '−' : '+'}AB=${equalityPrice.toPrecision(8)}`,
      `完成区间为等长超出容差与BC投射范围的交集：${Math.min(near, far).toPrecision(8)}–${Math.max(near, far).toPrecision(8)}，不表示反转区已验证`,
      `AB历时${abBars}根，CD历时${cdBars}根，CD/AB时间比=${(cdBars / abBars).toFixed(4)}；未强制时间相等`,
      'D右侧两根K线收盘后才可观测；四点比例符合不确认趋势反转或确定买卖点',
    ];
    structures.push({ id, kind: 'harmonic', type: 'path', points, pointLabels: ['A', 'B', 'C', 'D'],
      label: `${direction === 1 ? '看涨' : '看跌'} AB=CD 比例候选`, color: direction === 1 ? '#209d82' : '#d95868',
      confirmedAt: observedAt, status: 'tentative', score: 0, evidenceIds: points.map((_, n) => `structure:${id}:${n}`), explanation: factors.join('；'),
      basis: { method: '谐波形态', convention: abcdConvention, factors,
        invalidation: `后续影线${direction === 1 ? '跌破' : '升破'}冻结1.05AB外沿${boundary.toPrecision(8)}撤下；边界相等仍在容差内。同一ABC不以新的D复活。这是本地候选存续规则，不是通用止损。` },
      harmonic: { family: 'abcd', abcd: { legs: { ab, bc, cd }, equalityPrice, completionZone: { low: Math.min(near, far), high: Math.max(near, far) }, duration: { abBars, cdBars, ratio: cdBars / abBars } },
        evidence: { direction: direction === 1 ? 'bullish' : 'bearish', observedAt, ratios, formationScale: { atr: scale, period: 14, closedAt: observedAt },
          invalidation: { price: boundary, direction: direction === 1 ? 'below' : 'above', basis: 'ab-envelope' } } } });
  }
  const recent = structures.slice(-4);
  return { structures: recent, score: 0, evidence: recent.length ? [`找到${structures.length}个仍满足存续条件的标准AB=CD四点比例候选，最多保留最近4个。`] : [],
    limitations: ['标准AB=CD只验证四点价格比例；完成区间是两种数学投射的交集，不能据此确认反转。1–1.05为本地完成容差，不包括1.27/1.618 Alternate AB=CD变体。'] };
}
