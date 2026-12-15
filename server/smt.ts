import { nextCandleTime, shiftCandleTime } from '../shared/market-intervals.ts';
import { createHash } from 'node:crypto';
import type { Candle, MarketData } from '../shared/types.ts';
import type { ChartPoint, ChartStructure, SmtComparison } from '../shared/chart.ts';
import type { PatternResult } from './pattern-analysis.ts';
import { closedContinuousBars, findPivots, type Pivot } from './market-geometry.ts';

// Conceptual reference, not an upstream scanner implementation:
// https://www.equiti.com/sc-en/news/trading-ideas/ict-smt-divergence-correlated-markets/
// Pairing windows, correlation/tolerance gates and lifecycle below are Coink conventions.
const radius = 2, correlationBars = 60, lifetime = 20;
export const smtConvention = '同来源、同周期、不同币种的真实行情，以较早采集时刻截断；只用最近连续共同已收盘K线，至少60根。左右各2根确认拐点，同类点在±2根内唯一双向最近配对；完整配对窗口关闭后才可观测。连续两组配对间隔6–60根且各有反向摆动，一侧创新极值、另一侧未确认才列背离。形成时及当前60根收盘对数收益相关系数均须≥0.5；价差容差冻结为前拐点确认时14根TR中位数的0.1倍或旧价的百万分之一，取较大值。';
const limitations = [
  'SMT为跨资产拐点不确认的本地检测规则，不等同于HaoLo私有实现。正相关会变化；60根样本相关系数不是胜率，也未经显著性检验。',
  '背离先列候选、方向保持中性；配对可观测之后，本币收盘越过两拐点间反向极值并超出容差才记为收盘跟随，不等于趋势反转或独立入场信号。',
  '主图只连接本币实际拐点；参考币的价格、时间及相关性见同份对照依据，不把参考价格套到本币坐标轴。',
];
const empty = (reason: string): PatternResult => ({ structures: [], evidence: [reason], limitations: [...limitations], score: 0 });

function correlation(own: Candle[], other: Candle[], end: number) {
  if (end < correlationBars - 1) return undefined;
  const x: number[] = [], y: number[] = [];
  for (let i = end - correlationBars + 2; i <= end; i++) {
    x.push(Math.log(own[i].close / own[i - 1].close));
    y.push(Math.log(other[i].close / other[i - 1].close));
  }
  const mx = x.reduce((a, b) => a + b, 0) / x.length, my = y.reduce((a, b) => a + b, 0) / y.length;
  let xy = 0, xx = 0, yy = 0;
  for (let i = 0; i < x.length; i++) { const a = x[i] - mx, b = y[i] - my; xy += a * b; xx += a * a; yy += b * b; }
  if (xx < 1e-20 || yy < 1e-20) return undefined;
  const value = xy / Math.sqrt(xx * yy);
  return Number.isFinite(value) ? Math.max(-1, Math.min(1, value)) : undefined;
}
function tolerance(bars: Candle[], pivot: Pivot) {
  const end = pivot.index + radius, ranges: number[] = [];
  for (let i = Math.max(0, end - 13); i <= end; i++) ranges.push(Math.max(bars[i].high - bars[i].low, i ? Math.abs(bars[i].high - bars[i - 1].close) : 0, i ? Math.abs(bars[i].low - bars[i - 1].close) : 0));
  ranges.sort((a, b) => a - b);
  const middle = Math.floor(ranges.length / 2), median = ranges.length % 2 ? ranges[middle] : (ranges[middle - 1] + ranges[middle]) / 2;
  return Math.max(median * 0.1, pivot.price * 1e-6);
}
type Pair = { primary: Pivot; reference: Pivot; primaryOrder: number; referenceOrder: number; observable: number };
function pairedPivots(primary: Pivot[], reference: Pivot[], kind: Pivot['kind'], end: number): Pair[] {
  const ownAmbiguous = new Set(primary.filter((p, i) => primary[i + 1]?.index === p.index).map(p => p.index));
  const refAmbiguous = new Set(reference.filter((p, i) => reference[i + 1]?.index === p.index).map(p => p.index));
  const own = primary.filter(p => p.kind === kind), other = reference.filter(p => p.kind === kind);
  const closest = (pivot: Pivot, candidates: Pivot[], ambiguous: Set<number>) => {
    const nearby = candidates.filter(p => !ambiguous.has(p.index) && Math.abs(p.index - pivot.index) <= radius);
    const distance = Math.min(...nearby.map(p => Math.abs(p.index - pivot.index))), nearest = nearby.filter(p => Math.abs(p.index - pivot.index) === distance);
    return nearest.length === 1 ? nearest[0] : undefined;
  };
  const result: Pair[] = [];
  for (const [primaryOrder, p] of own.entries()) {
    if (ownAmbiguous.has(p.index)) continue;
    const r = closest(p, other, refAmbiguous);
    if (!r || closest(r, own, ownAmbiguous) !== p) continue;
    // At i+4 every possible pivot within i±2 has its own right confirmation.
    // Pair selection cannot peek ahead to a closer, not-yet-confirmed pivot.
    const observable = Math.max(p.index, r.index) + radius * 2;
    if (observable <= end) result.push({ primary: p, reference: r, primaryOrder, referenceOrder: other.indexOf(r), observable });
  }
  return result;
}

export function smtPatterns(market: MarketData, reference?: MarketData): PatternResult {
  if (!reference || market.isDemo || reference.isDemo || market.source === 'demo' || reference.source !== market.source || reference.interval !== market.interval || reference.symbol === market.symbol) return empty('缺少同来源、同周期且不同币种的真实参考行情，SMT保持中性且不补造图形。');
  if (!Number.isFinite(market.updatedAt) || !Number.isFinite(reference.updatedAt) || Math.abs(market.updatedAt - reference.updatedAt) > 90) return empty('两资产采集时刻相差超过90秒，参考快照不同步，SMT暂无有效结论。');
  const cutoff = Math.min(market.updatedAt, reference.updatedAt);
  const primaryBars = closedContinuousBars({ ...market, updatedAt: cutoff }), referenceBars = closedContinuousBars({ ...reference, updatedAt: cutoff });
  if (!primaryBars.length || primaryBars.at(-1)?.time !== referenceBars.at(-1)?.time) return empty('两资产最近已收盘K线时间不一致，未沿用陈旧参考尾部或跨缺口连线。');
  const lookup = new Map(referenceBars.map(c => [c.time, c])), common = primaryBars.filter(c => lookup.has(c.time));
  let start = 0;
  for (let i = 1; i < common.length; i++) if (common[i].time !== nextCandleTime(common[i - 1].time, market.interval)) start = i;
  const own = common.slice(start), other = own.map(c => lookup.get(c.time)!);
  if (own.length < correlationBars) return empty('最近连续共同已收盘K线不足60根，不能检查相关性及配对拐点，SMT暂无有效结论。');
  const end = own.length - 1, currentCorrelation = correlation(own, other, end);
  if (currentCorrelation === undefined || currentCorrelation < 0.5) return empty(currentCorrelation === undefined ? '最近60根收盘收益缺少有效变化，相关系数不可计算，未推断SMT背离。' : `最近60根收盘收益相关系数ρ=${currentCorrelation.toFixed(3)}，低于本地正相关门槛0.5，未按正相关资产推断SMT背离。`);
  const primaryPivots = findPivots(own), referencePivots = findPivots(other);
  const point = (bars: Candle[], p: Pivot): ChartPoint => ({ time: bars[p.index].time, price: p.price });
  const structures: ChartStructure[] = [], summaries: string[] = [];
  let bullish = false, bearish = false;
  for (const kind of ['high', 'low'] as const) {
    const pairs = pairedPivots(primaryPivots, referencePivots, kind, end), direction = kind === 'low' ? 1 : -1;
    let newest: { first: Pair; second: Pair; ownTolerance: number; refTolerance: number; ownBreaks: boolean; refBreaks: boolean } | undefined;
    for (let i = 1; i < pairs.length; i++) {
      const first = pairs[i - 1], second = pairs[i];
      if (second.primaryOrder !== first.primaryOrder + 1 || second.referenceOrder !== first.referenceOrder + 1) continue;
      const gaps = [second.primary.index - first.primary.index, second.reference.index - first.reference.index];
      if (gaps.some(g => g < 6 || g > 60)) continue;
      const opposite = (points: Pivot[], a: Pivot, b: Pivot) => points.some(p => p.kind !== kind && p.index > a.index && p.index < b.index && !points.some(q => q !== p && q.index === p.index));
      if (!opposite(primaryPivots, first.primary, second.primary) || !opposite(referencePivots, first.reference, second.reference)) continue;
      const ownTolerance = tolerance(own, first.primary), refTolerance = tolerance(other, first.reference);
      const ownBreaks = -direction * (second.primary.price - first.primary.price) > ownTolerance;
      const refBreaks = -direction * (second.reference.price - first.reference.price) > refTolerance;
      if (ownBreaks !== refBreaks) newest = { first, second, ownTolerance, refTolerance, ownBreaks, refBreaks };
    }
    if (!newest) continue;
    const { first, second, ownTolerance, refTolerance, ownBreaks, refBreaks } = newest, observed = second.observable;
    if (end - observed >= lifetime) continue;
    const formationCorrelation = correlation(own, other, observed);
    if (formationCorrelation === undefined || formationCorrelation < 0.5) continue;
    // A newer extreme by the breaking asset or later confirmation by the
    // non-breaking asset cancels the original pair, even before observability.
    const invalidated = (bars: Candle[], a: Pivot, b: Pivot, breaks: boolean, tol: number) => bars.slice(b.index + 1).some(c => -direction * ((kind === 'high' ? c.high : c.low) - (breaks ? b.price : a.price)) > tol);
    if (invalidated(own, first.primary, second.primary, ownBreaks, ownTolerance) || invalidated(other, first.reference, second.reference, refBreaks, refTolerance)) continue;
    const between = own.slice(first.primary.index + 1, second.primary.index);
    const threshold = direction > 0 ? Math.max(...between.map(c => c.high)) : Math.min(...between.map(c => c.low));
    let followedAt: number | undefined, recrossed = false;
    for (let i = observed + 1; i <= end; i++) {
      const distance = direction * (own[i].close - threshold);
      if (followedAt !== undefined && distance < -ownTolerance) { recrossed = true; break; }
      if (followedAt === undefined && distance > ownTolerance) followedAt = nextCandleTime(own[i].time, market.interval);
    }
    if (recrossed) continue;
    const status = followedAt === undefined ? 'tentative' : 'confirmed', label = direction > 0 ? '看涨' : '看跌';
    const relation = (a: Pivot, b: Pivot, tol: number) => Math.abs(b.price - a.price) <= tol ? 'EQ' : kind === 'high' ? b.price > a.price ? 'HH' : 'LH' : b.price < a.price ? 'LL' : 'HL';
    const comparison: SmtComparison = {
      kind: 'smt', source: market.source, interval: market.interval,
      primary: { symbol: market.symbol, points: [point(own, first.primary), point(own, second.primary)], relation: relation(first.primary, second.primary, ownTolerance), tolerance: ownTolerance },
      reference: { symbol: reference.symbol, points: [point(other, first.reference), point(other, second.reference)], relation: relation(first.reference, second.reference, refTolerance), tolerance: refTolerance },
      correlation: { windowBars: correlationBars, formation: formationCorrelation, current: currentCorrelation, from: own[end - correlationBars + 1].time, to: own[end].time },
      observedAt: nextCandleTime(own[observed].time, market.interval), expiresAt: shiftCandleTime(own[observed].time, market.interval, (lifetime + 1)), pairingToleranceBars: radius,
      followthrough: { price: threshold, direction: direction > 0 ? 'above' : 'below', confirmedAt: followedAt },
    };
    const factors = [
      `${market.symbol} ${comparison.primary.relation}：${first.primary.price}→${second.primary.price}；${reference.symbol} ${comparison.reference.relation}：${first.reference.price}→${second.reference.price}。端点价格分别属于各自资产，EQ表示冻结容差内持平。`,
      `前后两组分别相差${Math.abs(first.primary.index - first.reference.index)}、${Math.abs(second.primary.index - second.reference.index)}根；唯一双向最近配对，无跳过同类拐点。`,
      `形成时ρ=${formationCorrelation.toFixed(3)}，当前ρ=${currentCorrelation.toFixed(3)}；各用当时最近60根收盘的59个对数收益，不用后来的相关性回填候选。`,
      `本币冻结容差${ownTolerance.toPrecision(6)}，参考币冻结容差${refTolerance.toPrecision(6)}；可观测于${new Date(comparison.observedAt * 1000).toISOString()}。`,
      followedAt === undefined ? `配对可观测后，尚无本币收盘${direction > 0 ? '高于' : '低于'}结构跟随门槛${threshold}并超出容差；仅为背离候选。` : `配对可观测后，本币在${new Date(followedAt * 1000).toISOString()}收盘${direction > 0 ? '高于' : '低于'}两点间反向极值${threshold}并超出容差；只确认本地收盘跟随条件。`,
    ];
    const invalidation = `创新极值一侧再越第二端点，或未确认一侧也越过旧基准，超出各自冻结容差即撤销；跟随后本币收盘反穿门槛超出容差亦撤销。可观测后最多保留20根；参考缺失、时间断档或当前ρ低于0.5不续用。${ownBreaks ? market.symbol : reference.symbol}是本组创新极值一侧。`;
    const key = [market.symbol, reference.symbol, market.source, market.interval, kind, ...comparison.primary.points.map(p => p.time), ...comparison.reference.points.map(p => p.time)].join(':');
    const add = (suffix: string, structureKind: ChartStructure['kind'], text: string, type: ChartStructure['type'], points: ChartPoint[]) => {
      const id = createHash('sha256').update(`smt:${key}:${suffix}`).digest('hex').slice(0, 18);
      structures.push({ id, kind: structureKind, label: text, type, points, color: direction > 0 ? '#209d82' : '#d95868', status, confirmedAt: followedAt ?? comparison.observedAt, score: 0,
        evidenceIds: points.map((_, i) => `structure:${id}:${i}`), explanation: factors.join('；'), basis: { method: 'SMT背离', convention: smtConvention, factors, invalidation }, comparison });
    };
    add('pair', direction > 0 ? 'smt-bullish' : 'smt-bearish', `${label}SMT · ${status === 'tentative' ? '待收盘跟随' : '已收盘跟随'}`, 'trend', comparison.primary.points);
    structures.at(-1)!.pointLabels = kind === 'high' ? ['H1', 'H2'] : ['L1', 'L2'];
    add('follow', 'smt-followthrough', `SMT${label}跟随门槛`, 'horizontal', [{ time: own[observed].time, price: threshold }]);
    summaries.push(...factors);
    if (status === 'confirmed') { if (direction > 0) bullish = true; else bearish = true; }
  }
  const bothDirections = structures.some(s => s.kind === 'smt-bullish') && structures.some(s => s.kind === 'smt-bearish');
  return { structures, score: bothDirections ? 0 : bullish ? 2 : bearish ? -2 : 0, limitations: [...limitations], evidence: [
    `${market.symbol}与${reference.symbol}同来源${market.source}、同周期${market.interval}；较早采集时刻截断后连续共同已收盘${own.length}根，当前60根收益ρ=${currentCorrelation.toFixed(3)}。`,
    ...(structures.length ? summaries : ['当前没有同时满足配对、形成时相关性、时效及未失效条件的SMT背离；没有背离不等于两资产未来必定同步。']),
    ...(bothDirections ? ['看涨与看跌背离同时有效，方向冲突，保持中性，不选择其中一侧冒充单向信号。'] : []),
  ] };
}
