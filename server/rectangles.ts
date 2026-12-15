import { nextCandleTime, shiftCandleTime } from '../shared/market-intervals.ts';
import { createHash } from 'node:crypto';
import type { ChartStructure, RectanglePatternGeometry } from '../shared/chart.ts';
import type { MarketData } from '../shared/types.ts';
import { atr } from '../shared/indicators.ts';
import { closedContinuousBars } from './market-geometry.ts';
import { observedPivotWindows, pivotPoint, reversalVolume } from './pattern-observation.ts';
import type { PatternResult } from './pattern-analysis.ts';

// Reference: https://chartschool.stockcharts.com/table-of-contents/chart-analysis/chart-patterns/rectangle
// Bar counts, tolerances and expiry below are Coink's explicit local conventions.
export const rectangleConvention = '连续已收盘K线、左右各2根确认拐点；连续4–6处交替接触，两侧各至少2处，同侧间隔至少5根，首末跨度12–120根。两水平边取各侧首个真实极值，同侧极差及形成区间影线偏差不超过首次可观测时0.3ATR(14)，高度至少1.5ATR，形成区间收盘不得越过边沿及0.1ATR缓冲。边界、ATR及0.1ATR突破缓冲首次形成即冻结；只从之后的收盘观察突破，候选中性且无目标。实际收盘突破后以边沿加减完整高度测算，仅从突破下一根观察目标触及；形成前后两段均量与突破量/此前20根均量分列，矩形没有统一形成缩量要求。未核验前趋势，不称延续或反转已确认；短周期局部矩形区间不冒充教科书数周/月级持续形态。';
const average = (values: number[]) => values.reduce((n, v) => n + v, 0) / values.length;
const fmt = (v: number) => Number(v.toPrecision(10)).toString();

export function rectanglePatterns(market: MarketData): PatternResult {
  const bars = closedContinuousBars(market), scales = atr(bars);
  type Formation = { geometry: RectanglePatternGeometry; observedIndex: number; first: number; last: number };
  const formations: Formation[] = [];
  for (const count of [4, 5, 6]) for (const { group, observedIndex } of observedPivotWindows(bars, count)) {
    const first = group[0].index, last = group.at(-1)!.index, scale = scales[observedIndex];
    if (last - first < 12 || last - first > 120 || !(scale !== null && scale > 0)) continue;
    const highs = group.filter(p => p.kind === 'high'), lows = group.filter(p => p.kind === 'low');
    const tolerance = scale * .3, buffer = scale * .1;
    if ([highs, lows].some(side => side.length < 2 || side.some((p, i) => i > 0 && p.index - side[i - 1].index < 5)
      || Math.max(...side.map(p => p.price)) - Math.min(...side.map(p => p.price)) > tolerance)) continue;
    const high = highs[0].price, low = lows[0].price, height = high - low;
    if (!(low > 0 && height >= scale * 1.5)) continue;
    if (bars.slice(first, observedIndex + 1).some(c => c.high > high + tolerance || c.low < low - tolerance || c.close > high + buffer || c.close < low - buffer)) continue;
    const formationBars = bars.slice(first, last + 1), middle = Math.floor(formationBars.length / 2);
    const usable = formationBars.every(c => c.volume > 0);
    const earlyMean = usable ? average(formationBars.slice(0, middle).map(c => c.volume)) : undefined;
    const lateMean = usable ? average(formationBars.slice(middle).map(c => c.volume)) : undefined;
    const patternId = createHash('sha256').update(`${market.symbol}:${market.interval}:rectangle:${group.map(p => bars[p.index].time).join(':')}`).digest('hex').slice(0, 18);
    const observedAt = nextCandleTime(bars[observedIndex].time, market.interval);
    formations.push({ first, last, observedIndex, geometry: {
      patternId, part: 'upper', observedAt, startTime: bars[first].time, height,
      upper: [{ ...pivotPoint(bars, highs[0]) }, { ...pivotPoint(bars, highs.at(-1)!), price: high }],
      lower: [{ ...pivotPoint(bars, lows[0]) }, { ...pivotPoint(bars, lows.at(-1)!), price: low }],
      touches: group.map(p => ({ point: pivotPoint(bars, p), side: p.kind })),
      formationScale: { atr: scale, period: 14, closedAt: observedAt },
      formationVolume: { earlyMean, lateMean, ratio: earlyMean && lateMean !== undefined ? lateMean / earlyMean : undefined },
      invalidation: { buffer, touchTolerance: tolerance, reclaimCloses: 2, expiresAt: shiftCandleTime(observedAt, market.interval, 80), retentionBars: 80 },
    } });
  }
  // Deduplicate before observing later outcomes. A failed early range must
  // not be retroactively replaced by refitting its original contact window.
  const frozen: Formation[] = [];
  for (const candidate of formations.sort((a, b) => a.observedIndex - b.observedIndex || b.geometry.touches.length - a.geometry.touches.length)) {
    const g = candidate.geometry;
    if (frozen.some(p => {
      const shared = p.geometry.touches.filter(a => g.touches.some(b => a.side === b.side && a.point.time === b.point.time)).length;
      const near = Math.abs(p.geometry.upper[0].price - g.upper[0].price) <= Math.min(p.geometry.invalidation.touchTolerance, g.invalidation.touchTolerance)
        && Math.abs(p.geometry.lower[0].price - g.lower[0].price) <= Math.min(p.geometry.invalidation.touchTolerance, g.invalidation.touchTolerance);
      return shared >= 3 || near && candidate.first <= p.observedIndex;
    })) continue;
    frozen.push(candidate);
  }
  const survivors: { structures: ChartStructure[]; last: number; score: number }[] = [];
  for (const { geometry: g, observedIndex, first, last } of frozen) {
    const upper = g.upper[0].price, lower = g.lower[0].price, buffer = g.invalidation.buffer;
    let invalid = false, brokenIndex = -1, reclaim = 0;
    for (let n = observedIndex + 1; n < bars.length; n++) {
      const c = bars[n];
      if (!g.breakout) {
        if (n - observedIndex > 80 || c.high > upper + buffer && c.low < lower - buffer) { invalid = true; break; }
        const direction = c.close > upper + buffer ? 'up' : c.close < lower - buffer ? 'down' : undefined;
        if (!direction) continue;
        const boundary = direction === 'up' ? upper : lower, target = boundary + (direction === 'up' ? g.height : -g.height), volume = reversalVolume(bars, n);
        g.breakout = { point: { time: c.time, price: c.close }, closedAt: nextCandleTime(c.time, market.interval), boundary, direction,
          ...(target > 0 && Number.isFinite(target) ? { target } : {}),
          volume: { baselineBars: volume.baselineBars, baselineMean: volume.baselineMean, actual: c.volume, ratio: volume.ratio, expanded: volume.expanded } };
        brokenIndex = n;
      } else {
        const direction = g.breakout.direction === 'up' ? 1 : -1;
        reclaim = direction * (c.close - g.breakout.boundary) < -buffer ? reclaim + 1 : 0;
        if (reclaim >= 2 || direction * (c.close - (direction === 1 ? lower : upper)) < -buffer || n - brokenIndex > g.invalidation.retentionBars) { invalid = true; break; }
        if (g.breakout.target !== undefined && g.breakout.reachedAt === undefined && (direction === 1 ? c.high >= g.breakout.target : c.low <= g.breakout.target)) g.breakout.reachedAt = nextCandleTime(c.time, market.interval);
      }
    }
    if (invalid) continue;
    const breakout = g.breakout, end = breakout?.point.time ?? bars.at(-1)!.time;
    const stage = breakout?.reachedAt ? '测算已触及 · 历史结构' : breakout ? `${breakout.direction === 'up' ? '上破' : '下破'}价格确认` : '中性候选 · 待突破';
    const factors = [
      `矩形区间：${g.touches.filter(t => t.side === 'high').length}处高点、${g.touches.filter(t => t.side === 'low').length}处低点交替，跨度${last - first}根；水平上沿${fmt(upper)}、下沿${fmt(lower)}，完整高度${fmt(g.height)}`,
      `首次可观测收盘时间 ${new Date(g.observedAt * 1000).toISOString()}；两侧首个极值、接触点、ATR和容差冻结，后续价格不回拟`,
      g.formationVolume.ratio === undefined ? '形成阶段缺失/零量，前后均量比较未知；矩形不要求统一缩量模式' : `形成量后半/前半均量=${g.formationVolume.ratio.toFixed(3)}，仅描述实际变化，矩形不要求统一缩量模式`,
      breakout ? `后续收盘${breakout.direction === 'up' ? '上破' : '下破'}冻结边沿及缓冲；突破量/此前20根均量=${breakout.volume.ratio?.toFixed(3) ?? '未知'}，${breakout.volume.expanded ? '达到' : '未达到或无法判断'}本地1.5倍量扩张观察阈值；只确认价格条件` : '候选保持中性；尚无后续收盘突破，影线穿越不算突破，不输出目标',
      breakout ? breakout.target === undefined ? '等幅外推没有有效正价目标' : `等幅测算=${fmt(breakout.boundary)}${breakout.direction === 'up' ? '+' : '−'}${fmt(g.height)}=${fmt(breakout.target)}；${breakout.reachedAt ? '后续K线已触及，仅为历史观察' : '几何参考，非必达目标'}` : '仅为局部水平区间几何，不据此确认趋势延续或反转',
    ];
    const invalidation = `候选最多观察80根；同根影线双侧越界无法确定先后时撤下。突破后连续2根收盘反穿突破边沿及冻结缓冲${fmt(buffer)}，或单根收盘越过另一边沿及缓冲，或超过80根时撤下。边界停止于首次突破根，目标触及仅从下一根观察。`;
    const structures = (['upper', 'lower'] as const).map(part => {
      const id = `${g.patternId}:${part}`, boundary = part === 'upper' ? upper : lower;
      const points = [{ time: g.startTime, price: boundary }, { time: end, price: boundary }];
      return { id, kind: 'rectangle-range', type: 'trend', points, label: `矩形${part === 'upper' ? '上沿' : '下沿'} · ${stage}`, color: '#687fce',
        confirmedAt: breakout?.closedAt ?? g.observedAt, status: breakout ? 'confirmed' : 'tentative', score: 0,
        evidenceIds: points.map((_, i) => `structure:${id}:${i}`), explanation: factors.join('；'),
        basis: { method: '图表形态学', convention: rectangleConvention, factors, invalidation }, rectanglePattern: { ...structuredClone(g), part } } satisfies ChartStructure;
    });
    survivors.push({ structures, last, score: breakout && !breakout.reachedAt && breakout.volume.expanded && bars.length - 1 - brokenIndex <= 12 ? (breakout.direction === 'up' ? 2 : -2) : 0 });
  }
  const recent = survivors.sort((a, b) => a.last - b.last).slice(-2), scores = recent.map(p => p.score);
  const conflict = scores.some(s => s > 0) && scores.some(s => s < 0);
  return { structures: recent.flatMap(p => p.structures), score: conflict ? 0 : scores.findLast(s => s !== 0) ?? 0,
    evidence: recent.length ? recent.map(p => p.structures[0].explanation) : ['当前连续已收盘样本没有满足双侧水平接触、时距、容差与存续规则的矩形区间。'],
    limitations: ['矩形仅识别局部水平价格区间，4–6处交替接触、12–120根跨度、ATR容差及80根存续为Coink本地口径；不等同于教科书数周或数月的持续时间，也不单靠时长改称旗形。', '突破前中性且无目标；突破只确认本地价格条件。矩形没有统一形成缩量模式，突破量独立观察，缺失量未知。尚未核验前趋势，不能确认趋势延续、反转或吸筹派发；等幅测算非必达价。'] };
}
