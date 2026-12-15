import { nextCandleTime, shiftCandleTime } from '../shared/market-intervals.ts';
import { createHash } from 'node:crypto';
import type { ChartPoint, ChartStructure, FlagGeometry, PatternVolume } from '../shared/chart.ts';
import type { Candle, Interval, MarketData } from '../shared/types.ts';
import { atr } from '../shared/indicators.ts';
import { closedContinuousBars } from './market-geometry.ts';
import { observedPivotWindows, pivotPoint, reversalVolume } from './pattern-observation.ts';
import type { PatternResult } from './pattern-analysis.ts';

// Geometry and pole measurement: StockCharts ChartSchool, Flag, Pennant.
// Bar durations, efficiency, ATR and volume thresholds are local conventions.
export const flagConvention = '连续已收盘K线、左右各2根确认拐点；整理区4–6处交替接触，两侧各至少2处，同侧间隔至少4根，首末跨度8–40根。旗形为逆旗杆方向的近似平行双斜边，跨度内边宽变化不超过初始宽20%；三角旗为高点降低、低点抬高的双边收敛，形成时至少收窄15%且交点未经过。旗杆起点是此前20根区间支撑/阻力的首次收盘突破价，至整理区首个高/低点；3–16根内幅度至少形成时3ATR(14)，价格路径效率至少0.75。整理回撤不超过旗杆一半，全部接触和影线在形成时0.3ATR容差内。形成即冻结边界、ATR和0.1ATR突破缓冲；之后收盘顺旗杆方向突破才记录延续价格条件。旗杆均量/其前20根均量≥1.5、整理均量/旗杆均量≤0.8、突破量/其前20根均量≥1.5分别观察；缺失或零量未知。顺向突破后才按当根边沿加减旗杆高度测算，非必达价；仅下一根起观察触及。上述数字为Coink局部扫描口径，不是教科书固定参数。';
const mean = (values: number[]) => values.reduce((sum, n) => sum + n, 0) / values.length;
const fmt = (n: number) => Number(n.toPrecision(10)).toString();
const line = (anchors: [ChartPoint, ChartPoint], time: number) => anchors[0].price + (anchors[1].price - anchors[0].price) * (time - anchors[0].time) / (anchors[1].time - anchors[0].time);
const volumeEvidence = (volume: PatternVolume): NonNullable<FlagGeometry['breakout']>['volume'] => ({ baselineBars: volume.baselineBars,
  ...(volume.baselineMean === undefined ? {} : { baselineMean: volume.baselineMean }), actual: volume.breakVolume!,
  ...(volume.ratio === undefined ? {} : { ratio: volume.ratio }), expanded: volume.expanded });

function findPole(bars: Candle[], tipIndex: number, tipPrice: number, direction: number, scale: number, scales: (number | null)[], interval: Interval): FlagGeometry['pole'] | undefined {
  // Earliest qualifying range break owns the pole. The measured origin is
  // that frozen level, not a convenient earlier swing or later breakout.
  for (let start = Math.max(20, tipIndex - 15); start <= tipIndex - 2; start++) {
    const baseline = bars.slice(start - 20, start), localScale = scales[start];
    if (!(localScale !== null && localScale > 0)) continue;
    const boundary = direction === 1 ? Math.max(...baseline.map(c => c.high)) : Math.min(...baseline.map(c => c.low));
    if (direction * (bars[start].close - boundary) <= .1 * localScale) continue;
    // An already-running breakout within the search window is not a new pole.
    if (bars.slice(Math.max(20, start - 3), start).some((c, j) => {
      const index = Math.max(20, start - 3) + j, before = bars.slice(index - 20, index);
      const level = direction === 1 ? Math.max(...before.map(b => b.high)) : Math.min(...before.map(b => b.low));
      return direction * (c.close - level) > .1 * (scales[index] ?? Infinity);
    })) continue;
    const height = direction * (tipPrice - boundary), poleBars = bars.slice(start, tipIndex + 1);
    if (height < scale * 3 || poleBars.some(c => direction === 1 ? c.high > tipPrice : c.low < tipPrice)) continue;
    const path = [boundary, ...bars.slice(start, tipIndex).map(c => c.close), tipPrice];
    const travelled = path.slice(1).reduce((sum, p, i) => sum + Math.abs(p - path[i]), 0), efficiency = height / travelled;
    if (!(efficiency >= .75 && efficiency <= 1 + 1e-12)) continue;
    const validBaseline = baseline.every(c => c.volume > 0), validPole = poleBars.every(c => c.volume > 0);
    const baselineMean = validBaseline ? mean(baseline.map(c => c.volume)) : undefined, poleMean = validPole ? mean(poleBars.map(c => c.volume)) : undefined;
    const ratio = baselineMean && poleMean !== undefined ? poleMean / baselineMean : undefined;
    const levelBar = baseline.find(c => (direction === 1 ? c.high : c.low) === boundary)!;
    return { from: { time: bars[start].time, price: boundary }, to: { time: bars[tipIndex].time, price: tipPrice }, bars: poleBars.length, height, efficiency,
      brokenLevel: { time: levelBar.time, price: boundary }, breakClosedAt: nextCandleTime(bars[start].time, interval), baselineFrom: baseline[0].time, baselineTo: nextCandleTime(baseline.at(-1)!.time, interval),
      volume: { baselineBars: 20, ...(baselineMean === undefined ? {} : { baselineMean }), ...(poleMean === undefined ? {} : { mean: poleMean }),
        ...(ratio === undefined ? {} : { ratio }), expanded: ratio !== undefined && ratio >= 1.5 } };
  }
}

export function flagPatterns(market: MarketData): PatternResult {
  const bars = closedContinuousBars(market), scales = atr(bars);
  const candidates: { geometry: Omit<FlagGeometry, 'part'>; structures: ChartStructure[]; score: number; tipIndex: number }[] = [];
  const observedPoles = new Set<string>();
  for (const count of [4, 5, 6]) for (const { group, observedIndex } of observedPivotWindows(bars, count)) {
    const first = group[0], last = group.at(-1)!, span = last.index - first.index, scale = scales[observedIndex];
    if (span < 8 || span > 40 || !(scale !== null && scale > 0)) continue;
    const direction = first.kind === 'high' ? 1 : -1, highs = group.filter(p => p.kind === 'high'), lows = group.filter(p => p.kind === 'low');
    if ([highs, lows].some(side => side.length < 2 || side.some((p, i) => i > 0 && p.index - side[i - 1].index < 4))) continue;
    const point = (p: typeof first) => pivotPoint(bars, p), anchors = (side: typeof group): [ChartPoint, ChartPoint] => [point(side[0]), point(side.at(-1)!)];
    const upper = anchors(highs), lower = anchors(lows), upperAt = (i: number) => line(upper, bars[i].time), lowerAt = (i: number) => line(lower, bars[i].time);
    const upperSlope = (upper[1].price - upper[0].price) / (upper[1].time - upper[0].time), lowerSlope = (lower[1].price - lower[0].price) / (lower[1].time - lower[0].time);
    const tolerance = scale * .3, buffer = scale * .1, width = upperAt(first.index) - lowerAt(first.index), currentWidth = upperAt(observedIndex) - lowerAt(observedIndex);
    if (!(lowerAt(first.index) > 0 && width >= scale && currentWidth > scale * .5)) continue;
    const parallel = Math.abs((upperSlope - lowerSlope) * (bars[last.index].time - bars[first.index].time)) <= width * .2;
    const family = direction * upperSlope < 0 && direction * lowerSlope < 0 && parallel ? 'flag'
      : upperSlope < 0 && lowerSlope > 0 && currentWidth <= width * .85 ? 'pennant' : undefined;
    if (!family) continue;
    const apexTime = family === 'pennant' ? bars[first.index].time + width / (lowerSlope - upperSlope) : undefined;
    if (apexTime !== undefined && (!Number.isFinite(apexTime) || apexTime <= nextCandleTime(bars[observedIndex].time, market.interval))) continue;
    if (highs.some(p => Math.abs(p.price - upperAt(p.index)) > tolerance) || lows.some(p => Math.abs(p.price - lowerAt(p.index)) > tolerance)) continue;
    const formation = bars.slice(first.index, observedIndex + 1);
    if (formation.some((c, n) => c.high > upperAt(first.index + n) + tolerance || c.low < lowerAt(first.index + n) - tolerance)) continue;
    const pole = findPole(bars, first.index, first.price, direction, scale, scales, market.interval);
    if (!pole) continue;
    const retracement = (direction === 1 ? first.price - Math.min(...formation.map(c => c.low)) : Math.max(...formation.map(c => c.high)) - first.price) / pole.height;
    if (retracement > .5) continue;
    const consolidated = bars.slice(first.index + 1, observedIndex + 1), meanVolume = consolidated.every(c => c.volume > 0) ? mean(consolidated.map(c => c.volume)) : undefined;
    const volumeRatioToPole = pole.volume.mean && meanVolume !== undefined ? meanVolume / pole.volume.mean : undefined;
    const expiresAt = Math.min(shiftCandleTime(bars[first.index].time, market.interval, 41), apexTime ?? Infinity);
    if (nextCandleTime(bars[observedIndex].time, market.interval) > expiresAt) continue;
    // The first qualifying observation owns the frozen geometry, including
    // after invalidation. Later pivots cannot rescue it by refitting its edges.
    const observationKey = `${family}:${direction}:${pole.to.time}`;
    if (observedPoles.has(observationKey)) continue;
    observedPoles.add(observationKey);
    let breakout: FlagGeometry['breakout'], brokenIndex = -1, reclaim = 0, invalid = false;
    for (let i = observedIndex + 1; i < bars.length; i++) {
      const c = bars[i];
      if (!breakout) {
        const u = upperAt(i), l = lowerAt(i);
        if (nextCandleTime(c.time, market.interval) > expiresAt || u <= l || c.high > u + buffer && c.low < l - buffer
          || (direction === 1 ? first.price - c.low : c.high - first.price) > pole.height * .5
          || direction === 1 && c.close < l - buffer || direction === -1 && c.close > u + buffer) { invalid = true; break; }
        const boundary = direction === 1 ? u : l;
        if (direction * (c.close - boundary) <= buffer) continue;
        const target = boundary + direction * pole.height;
        breakout = { point: { time: c.time, price: c.close }, closedAt: nextCandleTime(c.time, market.interval), direction: direction === 1 ? 'up' : 'down', boundary,
          ...(target > 0 && Number.isFinite(target) ? { target } : {}), volume: volumeEvidence(reversalVolume(bars, i)) };
        brokenIndex = i;
      } else {
        reclaim = direction * (c.close - breakout.boundary) < -buffer ? reclaim + 1 : 0;
        if (reclaim >= 2 || direction * (c.close - (direction === 1 ? lowerAt(brokenIndex) : upperAt(brokenIndex))) < -buffer || i - brokenIndex > 80) { invalid = true; break; }
        if (breakout.target !== undefined && breakout.reachedAt === undefined && (direction === 1 ? c.high >= breakout.target : c.low <= breakout.target)) breakout.reachedAt = nextCandleTime(c.time, market.interval);
      }
    }
    if (invalid) continue;
    const patternId = createHash('sha256').update(`${market.symbol}:${market.interval}:${family}:${direction}:${pole.from.time}:${pole.to.time}:${group.map(p => bars[p.index].time).join(':')}`).digest('hex').slice(0, 18);
    const geometry: Omit<FlagGeometry, 'part'> = { patternId, family, direction: direction === 1 ? 'bullish' : 'bearish', observedAt: nextCandleTime(bars[observedIndex].time, market.interval),
      formationScale: { atr: scale, period: 14, closedAt: nextCandleTime(bars[observedIndex].time, market.interval) }, pole, upper, lower, touches: group.map(p => ({ point: point(p), side: p.kind })),
      consolidation: { bars: consolidated.length, retracement, ...(meanVolume === undefined ? {} : { meanVolume }), ...(volumeRatioToPole === undefined ? {} : { volumeRatioToPole }), contracted: volumeRatioToPole !== undefined && volumeRatioToPole <= .8, expiresAt },
      ...(apexTime === undefined ? {} : { apexTime }), ...(breakout ? { breakout } : {}), invalidation: { buffer, reclaimCloses: 2, maxRetracement: .5, retentionBars: 80 } };
    const name = `${direction === 1 ? '看涨' : '看跌'}${family === 'flag' ? '旗形' : '三角旗'}`, stage = breakout?.reachedAt ? '测算已触及 · 历史结构' : breakout ? '顺向收盘突破' : '候选 · 待顺向突破';
    const factors = [`${name}：${group.length}处交替接触，首末跨度${span}根，边界通过同侧首末真实极值；回撤旗杆的${fmt(retracement * 100)}%`,
      `旗杆从此前20根${direction === 1 ? '阻力' : '支撑'}${fmt(pole.from.price)}的首次收盘突破位置量到${fmt(pole.to.price)}，高度${fmt(pole.height)}，${pole.bars}根，路径效率${fmt(pole.efficiency)}`,
      `旗杆均量/此前20根均量=${pole.volume.ratio === undefined ? '未知' : fmt(pole.volume.ratio)}；整理均量/旗杆均量=${volumeRatioToPole === undefined ? '未知' : fmt(volumeRatioToPole)}；突破量/其前20根均量=${breakout?.volume.ratio === undefined ? '未知或尚无突破' : fmt(breakout.volume.ratio)}；三项独立观察，量数据不足不称完整量价确认`,
      `首次可观测于${new Date(geometry.observedAt * 1000).toISOString()}；当时边界、ATR及缓冲冻结，突破从下一根观察，影线穿越不确认`,
      breakout?.target === undefined ? '尚无有效正价测算目标' : `首次突破边沿${fmt(breakout.boundary)}${direction === 1 ? '+' : '−'}旗杆高度${fmt(pole.height)}=${fmt(breakout.target)}；${breakout.reachedAt ? '后续K线已触及，仅为历史观察' : '几何测算，非必达价'}`,
      '只确认局部形态与顺向价格突破；杆、整理和突破量能需分别核验，不代表趋势必然延续或收益保证'];
    const invalidation = `未突破时，整理回撤超过旗杆50%、反向收盘越边沿及冻结缓冲${fmt(buffer)}、同根影线双侧越界或整理超过40根即撤下；三角旗同时受数学交点限制。顺向突破后，连续2根收盘反穿冻结突破价及缓冲，或单根收盘越过突破时另一边沿及缓冲，或超过80根时撤下；测算触及从下一根开始记录，边界停止于突破根。`;
    const end = breakout?.point.time ?? bars.at(-1)!.time;
    const structures = (['pole', 'upper', 'lower'] as const).map(part => {
      const id = `${patternId}:${part}`, points: ChartPoint[] = part === 'pole' ? [pole.from, pole.to] : [(part === 'upper' ? upper : lower)[0], { time: end, price: line(part === 'upper' ? upper : lower, end) }];
      return { id, kind: `${family}-${geometry.direction}`, label: `${name}${{ pole: '旗杆', upper: '上沿', lower: '下沿' }[part]} · ${stage}`, type: 'trend', points, color: direction === 1 ? '#209d82' : '#d95868', status: breakout ? 'confirmed' : 'tentative', score: 0,
        confirmedAt: breakout?.closedAt ?? geometry.observedAt, evidenceIds: points.map((_, n) => `structure:${id}:${n}`), explanation: factors.join('；'), basis: { method: '图表形态学', convention: flagConvention, factors, invalidation }, flag: structuredClone({ ...geometry, part }) } satisfies ChartStructure;
    });
    const score = breakout && !breakout.reachedAt && bars.length - 1 - brokenIndex <= 12 && pole.volume.expanded && geometry.consolidation.contracted && breakout.volume.expanded ? direction * 2 : 0;
    candidates.push({ geometry, structures, score, tipIndex: first.index });
  }
  const unique: typeof candidates = [];
  for (const candidate of candidates.sort((a, b) => a.geometry.observedAt - b.geometry.observedAt || b.geometry.touches.length - a.geometry.touches.length)) {
    if (unique.some(s => s.geometry.family === candidate.geometry.family && s.geometry.direction === candidate.geometry.direction && s.geometry.pole.to.time === candidate.geometry.pole.to.time)) continue;
    unique.push(candidate);
  }
  const recent = unique.filter((s, i) => unique.slice(i + 1).filter(p => p.geometry.family === s.geometry.family && p.geometry.direction === s.geometry.direction).length < 2);
  const conflict = recent.some(s => s.score > 0) && recent.some(s => s.score < 0);
  return { structures: recent.flatMap(s => s.structures), score: conflict ? 0 : recent.findLast(s => s.score !== 0)?.score ?? 0,
    evidence: recent.length ? recent.map(s => s.structures[0].explanation) : ['当前连续已收盘样本没有同时满足实际区间突破旗杆、短期整理几何和存续条件的旗形或三角旗。'],
    limitations: ['旗形与三角旗要求有实际突破依据的急速旗杆；近似平行、收敛、3–16根旗杆、8–40根整理接触跨度及ATR/量能阈值为Coink局部口径，不等同于教科书的周/月持续时间。', '候选只有形状和旗杆依据；顺向价格突破与三项量能证据分开。反向破位撤下，不改写为相反方向延续；旗杆测算只在顺向突破后冻结，非保证目标。'] };
}
