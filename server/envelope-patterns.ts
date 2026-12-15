import { nextCandleTime, shiftCandleTime } from '../shared/market-intervals.ts';
import { createHash } from 'node:crypto';
import type { BroadeningVariant, ChartPoint, ChartStructure, EnvelopePatternGeometry as Geometry } from '../shared/chart.ts';
import { broadeningKinds, broadeningNames, broadeningShapes } from '../shared/broadening.ts';
import type { MarketData } from '../shared/types.ts';
import { atr } from '../shared/indicators.ts';
import { closedContinuousBars, type Pivot } from './market-geometry.ts';
import { observedPivotWindows, pivotPoint, reversalVolume } from './pattern-observation.ts';
import type { PatternResult } from './pattern-analysis.ts';

// Geometry references (independent implementation, no upstream scanner/code):
// StockCharts ChartSchool: chart-patterns/broadening-top-or-megaphone-top
// ChartMill: technical-analysis/chart-patterns/408-Diamond-formation
// Bulkowski identification/measure rules: thepatternsite.com/{rabfa,rabfd,abw,dbw}.html
// Counts, tolerances, close confirmation, expiry and scoring are local rules.
export const envelopeConvention = '连续已收盘K线，左右各2根确认的交替拐点，排除同根双侧极值。经典扩散需5–6处接触、两侧各至少2处，高点依次抬高且低点依次降低；钻石需6–10处接触，两侧各至少3处，高点先升后降、低点先降后升，最高与最低是交替序列中相邻的中间转折，四条边都须存在。直角扩散分下沿水平上沿上升、上沿水平下沿下降；同向扩散楔形分双边向上/向下且上沿斜率大于下沿，上升型需两侧各3次接触，下降型至少5次且两侧各2次。水平边取该侧接触最低/最高价且全侧价差不超过0.3ATR；其余边通过该侧首末真实接触点，其他接触与影线偏差不超过首见0.3ATR(14)，收盘不得越过当时边界0.1ATR；同侧间距至少5根，首末跨度12–120根。扩散宽度增加至少15%，钻石左右宽度各收窄至完整高度85%以下；钻石数学交点尚未经过。首次完整形成即冻结全部边界、ATR、极值与高度，在观察后续成败前去重。只用之后的收盘越界确认本地价格条件，影线不确认；量能独立，不要求统一形成缩量。经典扩散突破前中性；钻石顶/底须有形态前两高两低同升/同降，否则仅称钻石几何。最高最低完整高度形成时冻结；经典双侧扩散和钻石按突破当根边界加减1倍高度。直角上升上破用最高价加高度、下破用水平下沿减高度；直角下降上破用水平上沿加高度、下破用最低价减高度。同向上升下破参考最低价，上破用最高价加高度；同向下降上破参考最高价，下破用最低价减高度。不引入股票历史统计折扣；突破收盘已越过的参考不作为未来目标；候选无目标，目标触及从下一根记录。短周期根数不是教科书时长，不能据此确认反转。';
const mean = (values: number[]) => values.reduce((a, b) => a + b, 0) / values.length;
const fmt = (value: number) => Number(value.toPrecision(10)).toString();
type Edge = [ChartPoint, ChartPoint];
const at = (edge: Edge, time: number) => edge[0].price + (edge[1].price - edge[0].price) * (time - edge[0].time) / (edge[1].time - edge[0].time);
const slope = (edge: Edge) => (edge[1].price - edge[0].price) / (edge[1].time - edge[0].time);

export const broadeningPatterns = (market: MarketData) => envelopePatterns(market, 'broadening');
export const diamondPatterns = (market: MarketData) => envelopePatterns(market, 'diamond');

function envelopePatterns(market: MarketData, family: Geometry['family']): PatternResult {
  const bars = closedContinuousBars(market), scales = atr(bars);
  const point = (p: Pivot) => pivotPoint(bars, p);
  const edge = (side: Pivot[]): Edge => [point(side[0]), point(side.at(-1)!)];
  type Formation = { geometry: Geometry; observedIndex: number; first: number; last: number };
  const formations: Formation[] = [];
  const counts = family === 'broadening' ? [5, 6] : [6, 7, 8, 9, 10];
  for (const count of counts) for (const { group, preceding, observedIndex } of observedPivotWindows(bars, count)) {
    const first = group[0].index, last = group.at(-1)!.index, scale = scales[observedIndex];
    if (last - first < 12 || last - first > 120 || !(scale !== null && scale > 0)) continue;
    const highs = group.filter(p => p.kind === 'high'), lows = group.filter(p => p.kind === 'low');
    const tolerance = scale * .3, buffer = scale * .1;
    if ([highs, lows].some(side => side.length < (family === 'broadening' ? 2 : 3)
      || side.some((p, i) => i > 0 && p.index - side[i - 1].index < 5))) continue;
    const moves = (side: Pivot[], sign: number) => side.every((p, i) => !i || sign * (p.price - side[i - 1].price) > tolerance);
    const highest = highs.reduce((a, b) => a.price > b.price ? a : b), lowest = lows.reduce((a, b) => a.price < b.price ? a : b);
    const height = highest.price - lowest.price;
    if (!(height >= scale * 1.5 && lowest.price > 0)) continue;
    // A plateau omitted by the strict pivot finder must not silently make
    // the declared highest/lowest (and thus the measured height) inaccurate.
    if (bars.slice(first, last + 1).some(c => c.high > highest.price || c.low < lowest.price)) continue;
    let upper: Edge, lower: Edge, expansion: Geometry['expansion'], apexTime: number | undefined, variant: BroadeningVariant | undefined;
    let horizontal: Geometry['horizontal'];
    let boundary: (i: number, side: 'high' | 'low') => number;
    if (family === 'broadening') {
      upper = edge(highs); lower = edge(lows);
      const flat = (side: Pivot[]) => Math.max(...side.map(p => p.price)) - Math.min(...side.map(p => p.price)) <= tolerance;
      const upHighs = moves(highs, 1), downHighs = moves(highs, -1), upLows = moves(lows, 1), downLows = moves(lows, -1);
      if (flat(lows) && upHighs) {
        variant = 'right-ascending';
        horizontal = { side: 'lower', price: Math.min(...lows.map(p => p.price)) };
        lower = lower.map(p => ({ ...p, price: horizontal!.price })) as Edge;
      } else if (flat(highs) && downLows) {
        variant = 'right-descending';
        horizontal = { side: 'upper', price: Math.max(...highs.map(p => p.price)) };
        upper = upper.map(p => ({ ...p, price: horizontal!.price })) as Edge;
      } else if (upHighs && downLows) variant = 'symmetrical';
      else if (upHighs && upLows && highs.length >= 3 && lows.length >= 3 && slope(upper) > slope(lower)) variant = 'wedge-ascending';
      else if (downHighs && downLows && slope(upper) > slope(lower)) variant = 'wedge-descending';
      else continue;
      boundary = (i, side) => at(side === 'high' ? upper : lower, bars[i].time);
      const initial = boundary(first, 'high') - boundary(first, 'low'), observed = boundary(observedIndex, 'high') - boundary(observedIndex, 'low');
      if (!(initial > scale * .5 && observed >= initial * 1.15)) continue;
    } else {
      const hi = highs.indexOf(highest), lo = lows.indexOf(lowest);
      if (hi === 0 || hi === highs.length - 1 || lo === 0 || lo === lows.length - 1
        || Math.abs(group.indexOf(highest) - group.indexOf(lowest)) !== 1) continue;
      if (!moves(highs.slice(0, hi + 1), 1) || !moves(highs.slice(hi), -1)
        || !moves(lows.slice(0, lo + 1), -1) || !moves(lows.slice(lo), 1)) continue;
      expansion = { upper: edge(highs.slice(0, hi + 1)), lower: edge(lows.slice(0, lo + 1)) };
      upper = edge(highs.slice(hi)); lower = edge(lows.slice(lo));
      boundary = (i, side) => at(side === 'high'
        ? i <= highest.index ? expansion!.upper : upper
        : i <= lowest.index ? expansion!.lower : lower, bars[i].time);
      const initial = boundary(first, 'high') - boundary(first, 'low'), observed = boundary(observedIndex, 'high') - boundary(observedIndex, 'low');
      if (!(initial > scale * .5 && initial <= height * .85 && observed > scale * .5 && observed <= height * .85)) continue;
      const difference = slope(lower) - slope(upper);
      apexTime = bars[observedIndex].time + observed / difference;
      if (!(difference > 0 && Number.isFinite(apexTime) && apexTime > nextCandleTime(bars[observedIndex].time, market.interval))) continue;
    }
    // Every contact and every candle must fit its actual side. A broadening
    // outline cannot be inferred from a few extremes across an empty gap.
    if (group.some(p => Math.abs(p.price - boundary(p.index, p.kind)) > tolerance)) continue;
    if (bars.slice(first, observedIndex + 1).some((c, offset) => {
      const u = boundary(first + offset, 'high'), l = boundary(first + offset, 'low');
      return !(l > 0 && u > l) || c.high > u + tolerance || c.low < l - tolerance || c.close > u + buffer || c.close < l - buffer;
    })) continue;
    const beforeHighs = preceding.filter(p => p.kind === 'high').slice(-2), beforeLows = preceding.filter(p => p.kind === 'low').slice(-2);
    const trend = (sign: number) => beforeHighs.length === 2 && beforeLows.length === 2
      && sign * (beforeHighs[1].price - beforeHighs[0].price) > buffer && sign * (beforeLows[1].price - beforeLows[0].price) > buffer;
    const formation = bars.slice(first, last + 1), middle = Math.floor(formation.length / 2), usable = formation.every(c => c.volume > 0);
    const earlyMean = usable ? mean(formation.slice(0, middle).map(c => c.volume)) : undefined;
    const lateMean = usable ? mean(formation.slice(middle).map(c => c.volume)) : undefined;
    const observedAt = nextCandleTime(bars[observedIndex].time, market.interval);
    const patternId = createHash('sha256').update(`${market.symbol}:${market.interval}:${family}${variant ? ':' + variant : ''}:${group.map(p => bars[p.index].time).join(':')}`).digest('hex').slice(0, 18);
    formations.push({ first, last, observedIndex, geometry: { patternId, family, ...(variant ? { variant } : {}), ...(horizontal ? { horizontal } : {}), part: 'upper', startTime: bars[first].time, observedAt,
      upper, lower, ...(expansion ? { expansion } : {}), ...(apexTime === undefined ? {} : { apexTime }),
      highest: point(highest), lowest: point(lowest), height,
      width: { initial: boundary(first, 'high') - boundary(first, 'low'), observed: boundary(observedIndex, 'high') - boundary(observedIndex, 'low') },
      touches: group.map(p => ({ point: point(p), side: p.kind })), formationScale: { atr: scale, period: 14, closedAt: observedAt },
      priorTrend: { direction: trend(1) ? 'up' : trend(-1) ? 'down' : 'undetermined', highs: beforeHighs.map(point), lows: beforeLows.map(point) },
      formationVolume: { earlyMean, lateMean, ratio: earlyMean && lateMean !== undefined ? lateMean / earlyMean : undefined },
      invalidation: { buffer, touchTolerance: tolerance, reclaimCloses: 2, expiresAt: shiftCandleTime(observedAt, market.interval, 80), retentionBars: 80 } } });
  }
  // Freeze before inspecting outcomes. A later contact must not resurrect a
  // failed shape by fitting the same formation to a more convenient boundary.
  const frozen: Formation[] = [];
  for (const candidate of formations.sort((a, b) => a.observedIndex - b.observedIndex || b.geometry.touches.length - a.geometry.touches.length)) {
    const g = candidate.geometry;
    if (frozen.some(p => p.geometry.touches.filter(t => g.touches.some(n => n.side === t.side && n.point.time === t.point.time)).length >= (family === 'diamond' ? 4 : 3))) continue;
    frozen.push(candidate);
  }
  const survivors: { structures: ChartStructure[]; score: number; last: number }[] = [];
  for (const { geometry: g, observedIndex, last } of frozen) {
    const buffer = g.invalidation.buffer;
    let invalid = false, brokenIndex = -1, reclaim = 0;
    for (let n = observedIndex + 1; n < bars.length; n++) {
      const c = bars[n], u = at(g.upper, c.time), l = at(g.lower, c.time);
      if (!g.breakout) {
        if (n - observedIndex > 80 || g.apexTime !== undefined && c.time >= g.apexTime || l <= 0
          || c.high > u + buffer && c.low < l - buffer) { invalid = true; break; }
        const direction = c.close > u + buffer ? 'up' : c.close < l - buffer ? 'down' : undefined;
        if (!direction) continue;
        const boundary = direction === 'up' ? u : l;
        const reference: NonNullable<NonNullable<Geometry['breakout']>['reference']> = { rule: 'dynamic-height', base: boundary, delta: direction === 'up' ? g.height : -g.height };
        if (g.variant === 'wedge-ascending' && direction === 'down') Object.assign(reference, { rule: 'opposite-extreme', base: g.lowest.price, delta: 0 });
        else if (g.variant === 'wedge-descending' && direction === 'up') Object.assign(reference, { rule: 'opposite-extreme', base: g.highest.price, delta: 0 });
        else if (g.variant === 'right-ascending' || g.variant === 'wedge-ascending') Object.assign(reference, direction === 'up'
          ? { rule: 'highest-height', base: g.highest.price, delta: g.height }
          : { rule: 'horizontal-height', base: g.horizontal!.price, delta: -g.height });
        else if (g.variant === 'right-descending' || g.variant === 'wedge-descending') Object.assign(reference, direction === 'down'
          ? { rule: 'lowest-height', base: g.lowest.price, delta: -g.height }
          : { rule: 'horizontal-height', base: g.horizontal!.price, delta: g.height });
        const target = reference.base + reference.delta;
        const forward = (direction === 'up' ? 1 : -1) * (target - c.close) > 0;
        const volume = reversalVolume(bars, n);
        g.breakout = { point: { time: c.time, price: c.close }, closedAt: nextCandleTime(c.time, market.interval), direction, boundary,
          ...(target > 0 && Number.isFinite(target) && forward ? { target, reference } : {}),
          volume: { baselineBars: volume.baselineBars, baselineMean: volume.baselineMean, actual: c.volume, ratio: volume.ratio, expanded: volume.expanded } };
        brokenIndex = n;
      } else {
        const sign = g.breakout.direction === 'up' ? 1 : -1;
        reclaim = sign * (c.close - g.breakout.boundary) < -buffer ? reclaim + 1 : 0;
        const other = at(sign === 1 ? g.lower : g.upper, bars[brokenIndex].time);
        if (reclaim >= 2 || sign * (c.close - other) < -buffer || n - brokenIndex > 80) { invalid = true; break; }
        if (g.breakout.target !== undefined && g.breakout.reachedAt === undefined
          && (sign === 1 ? c.high >= g.breakout.target : c.low <= g.breakout.target)) g.breakout.reachedAt = nextCandleTime(c.time, market.interval);
      }
    }
    if (invalid) continue;
    const b = g.breakout, end = b?.point.time ?? bars.at(-1)!.time;
    const kind = family === 'broadening' ? broadeningKinds[g.variant ?? 'symmetrical'] : g.priorTrend.direction === 'up' ? 'diamond-top' : g.priorTrend.direction === 'down' ? 'diamond-bottom' : 'diamond-range';
    const name = family === 'broadening' ? broadeningNames[g.variant ?? 'symmetrical'] : kind === 'diamond-top' ? '钻石顶' : kind === 'diamond-bottom' ? '钻石底' : '钻石几何';
    const stage = b?.reachedAt ? '历史·已触及' : b ? `${b.direction === 'up' ? '上破' : '下破'}` : '候选';
    const factors = [`${name}，${g.touches.length}次交替真实接触；${family === 'diamond' ? '左扩散、右收敛，四边俱全' : broadeningShapes[g.variant ?? 'symmetrical']}；轮廓、ATR和最高最低在首次完整形成时冻结，后续不回拟`,
      ...(g.horizontal ? [`${g.horizontal.side === 'upper' ? '上' : '下'}沿按该侧全部接触${g.horizontal.side === 'upper' ? '最高' : '最低'}价${fmt(g.horizontal.price)}冻结为水平边界；实际接触点单独保留，水平容差不等于斜率`] : []),
      `最高${fmt(g.highest.price)}，最低${fmt(g.lowest.price)}，完整高度${fmt(g.height)}；高度取形态内真实最高价减最低价`,
      `前趋势${g.priorTrend.direction === 'up' ? '两高两低同升' : g.priorTrend.direction === 'down' ? '两高两低同降' : '不足或不明确'}，仅局部拐点证据；不确认趋势反转`,
      g.formationVolume.ratio === undefined ? '形成期零量或缺失，均量比较未知' : `形成量后半/前半均量=${g.formationVolume.ratio.toFixed(3)}，仅描述变化，不要求统一缩量`,
      b ? `后续收盘${b.direction === 'up' ? '上破' : '下破'}冻结动态边界；量/此前20根均量=${b.volume.ratio?.toFixed(3) ?? '未知'}，价格与量能独立；仅确认本地收盘突破条件` : '尚无后续收盘突破，影线不确认方向；候选没有目标',
      b ? b.target === undefined ? '没有有效正价且位于突破收盘前方的测算参考，不把已越过价位当作未来目标' : `测算参考=${b.reference?.rule === 'opposite-extreme' ? `冻结形态${b.direction === 'up' ? '最高' : '最低'}价` : `${fmt(b.reference?.base ?? b.boundary)}${b.direction === 'up' ? '+' : '−'}${fmt(g.height)}`}=${fmt(b.target)}；${b.reachedAt ? '下一根起已观察到触及，仅为历史事件' : '非必达目标'}；等幅倍数为本地1倍，不引入股票历史统计折扣` : '不从形状预判实际突破方向'];
    const invalidation = `候选最多80根，钻石还须在数学交点前，双侧同时越界或扩散下沿外推至非正价撤下。突破后连续2根收盘反穿冻结突破价及${fmt(buffer)}缓冲、单根收盘越过突破时对侧边界及缓冲、或超过80根撤下。全部边界停止于突破根；目标触及从下一根观察。`;
    const parts: [Geometry['part'], Edge][] = g.expansion ? [['upper-left', g.expansion.upper], ['lower-left', g.expansion.lower], ['upper-right', g.upper], ['lower-right', g.lower]] : [['upper', g.upper], ['lower', g.lower]];
    const partNames = { upper: '上沿', lower: '下沿', 'upper-left': '左上沿', 'lower-left': '左下沿', 'upper-right': '右上沿', 'lower-right': '右下沿' };
    const structures = parts.map(([part, anchors]) => {
      const left = part.endsWith('left'), points = left ? structuredClone(anchors) : [anchors[0], { time: end, price: at(anchors, end) }];
      const id = `${g.patternId}:${part}`;
      return { id, kind, type: 'trend', points, label: `${name}${partNames[part]} · ${stage}`, color: '#687fce',
        confirmedAt: b?.closedAt ?? g.observedAt, status: b ? 'confirmed' : 'tentative', score: 0,
        evidenceIds: points.map((_, i) => `structure:${id}:${i}`), explanation: factors.join('；'),
        basis: { method: '图表形态学', convention: envelopeConvention, factors, invalidation }, envelopePattern: { ...structuredClone(g), part } } satisfies ChartStructure;
    });
    // Shape alone is neutral; no historical probabilities are imported. A
    // recent volume-supported closing break may contribute a small rule bias.
    survivors.push({ structures, last, score: b && !b.reachedAt && b.volume.expanded && bars.length - 1 - brokenIndex <= 12 ? b.direction === 'up' ? 2 : -2 : 0 });
  }
  const sorted = survivors.sort((a, b) => a.last - b.last);
  // Preserve independently requested variants even when another class is newer.
  const recent = family === 'diamond' ? sorted.slice(-2) : sorted.filter((s, i) => sorted.slice(i + 1).filter(n => n.structures[0].kind === s.structures[0].kind).length < 2);
  const scores = recent.map(s => s.score);
  return { structures: recent.flatMap(s => s.structures), score: scores.some(s => s > 0) && scores.some(s => s < 0) ? 0 : scores.findLast(s => s !== 0) ?? 0,
    evidence: recent.length ? recent.map(s => s.structures[0].explanation) : [`当前连续已收盘样本没有满足全部接触、边界与存续规则的${family === 'broadening' ? '双侧、直角或同向扩散' : '四边钻石'}形态。`],
    limitations: [`${family === 'broadening' ? '覆盖双侧、直角上升/下降与同向上升/下降五类扩散；同向上升须两侧各3次接触，其余至少5次且两侧各2次。水平边用接触极值冻结，容差内波动不绘为斜边。' : '钻石需四条独立边界，缺一不画；前两高两低同升/同降才标为顶/底，前趋势不明仅称钻石几何。'}时距、容差、收盘突破与80根存续为Coink本地规则，非教材固定参数或原站私有算法。`,
      '形成量仅描述实际变化，突破量独立；价格确认不等于量价完整确认、趋势反转或收益保证。候选不提供目标；同向上升下破/下降上破参考冻结的对侧极值，直角及其余扩散方向用相应冻结极值或水平边加减1倍高度，双侧经典与钻石仍用突破动态边界加减高度。未引入股票历史统计折扣或胜率；已在突破收盘越过的参考不作为未来目标，触及仅从下一根记录。'] };
}
