import { nextCandleTime, shiftCandleTime } from '../shared/market-intervals.ts';
import { createHash } from 'node:crypto';
import type { ChartPoint, ChartStructure, TriangleGeometry, WedgeGeometry } from '../shared/chart.ts';
import type { MarketData } from '../shared/types.ts';
import { atr } from '../shared/indicators.ts';
import { closedContinuousBars, findPivots, type Pivot } from './market-geometry.ts';
import type { PatternResult } from './pattern-analysis.ts';

// Geometry reference: StockCharts ChartSchool, ascending/descending/symmetrical-triangle.
// All timing, ATR, volume and retention thresholds are explicit Coink conventions.
export const triangleConvention = '连续已收盘K线、左右各2根确认拐点；按当时已知拐点依次扫描连续4–6处交替接触，两侧各至少2处，同侧间距至少5根，首末跨度12–120根。上升型上沿水平、低点逐次抬高；下降型下沿水平、高点逐次降低；对称型高点降低且低点抬高。水平边沿取首个真实极值，斜边通过该侧首末真实极值，其他接触偏差≤形成时0.3ATR；两线需正宽收敛，形成时已收窄至少15%，交点尚未经过。形成与0.1ATR缓冲冻结后不回拟，首次后续收盘越过动态边沿及缓冲只确认价格突破；形成量后半/前半≤0.8及突破量/此前20根均量≥1.5分别观察，不是理论固定参数。';
export const wedgeConvention = '连续已收盘K线、左右各2根确认拐点；4–6处交替接触，两侧各至少2处，同侧间隔至少5根，首末跨度12–120根。上升楔形高低点均逐次抬高且下沿斜率更大；下降楔形高低点均逐次降低且上沿斜率更负；平行、扩散或异向边界不计入。边界通过同侧首末真实极值，其他接触偏差不超过首次可观测时0.3ATR(14)，边宽至少收窄15%，形成时仍有正宽且交点未经过。首次形成即冻结边界、ATR与0.1ATR缓冲，仅观察之后的收盘突破；形状倾向与实际突破方向分开，形成量后半/前半≤0.8和突破量/此前20根均量≥1.5分别观察。阈值为Coink局部扫描口径，不是理论固定参数；不提供统一楔形测算目标。';
const names = { ascending: '上升三角', descending: '下降三角', symmetrical: '对称三角', rising: '上升楔形', falling: '下降楔形' };
const average = (values: number[]) => values.reduce((sum, v) => sum + v, 0) / values.length;
const fmt = (v: number) => Number(v.toPrecision(10)).toString();

export const trianglePatterns = (market: MarketData): PatternResult => convergingPatterns(market, 'triangle');
export const wedgePatterns = (market: MarketData): PatternResult => convergingPatterns(market, 'wedge');
type ConvergingGeometry = TriangleGeometry | WedgeGeometry;
function convergingPatterns(market: MarketData, shape: 'triangle' | 'wedge'): PatternResult {
  const bars = closedContinuousBars(market), scales = atr(bars);
  const rawPivots = findPivots(bars), ambiguous = new Set(rawPivots.filter((p, i) => rawPivots[i + 1]?.index === p.index).map(p => p.index));
  const turns: Pivot[] = [], candidates: { structures: ChartStructure[]; geometry: ConvergingGeometry; score: number; lastPivot: number; start: number; family: ConvergingGeometry['family'] }[] = [];
  const point = (p: Pivot): ChartPoint => ({ time: bars[p.index].time, price: p.price });
  const line = (anchors: [ChartPoint, ChartPoint], time: number) => anchors[0].price + (anchors[1].price - anchors[0].price) * (time - anchors[0].time) / (anchors[1].time - anchors[0].time);
  for (const pivot of rawPivots) {
    if (ambiguous.has(pivot.index)) continue;
    const prior = turns.at(-1);
    if (prior?.kind === pivot.kind) {
      if (!(pivot.kind === 'high' ? pivot.price > prior.price : pivot.price < prior.price)) continue;
      turns[turns.length - 1] = pivot;
    } else turns.push(pivot);
    // Process the prefix as it became observable. Later pivots cannot move a
    // saved boundary or retroactively bring an earlier breakout into existence.
    for (const count of [6, 5, 4]) {
      if (turns.length < count) continue;
      const group = turns.slice(-count), first = group[0], last = group.at(-1)!, observedIndex = last.index + 2;
      const span = last.index - first.index, scale = scales[observedIndex];
      if (span < 12 || span > 120 || !(scale !== null && scale > 0)) continue;
      const highs = group.filter(p => p.kind === 'high'), lows = group.filter(p => p.kind === 'low');
      if ([highs, lows].some(side => side.length < 2 || side.some((p, i) => i > 0 && p.index - side[i - 1].index < 5))) continue;
      const buffer = scale * .1, tolerance = scale * .3;
      const flat = (side: Pivot[]) => Math.max(...side.map(p => p.price)) - Math.min(...side.map(p => p.price)) <= tolerance;
      const moves = (side: Pivot[], sign: number) => side.every((p, i) => !i || sign * (p.price - side[i - 1].price) > tolerance);
      const family: ConvergingGeometry['family'] | undefined = shape === 'wedge'
        ? moves(highs, 1) && moves(lows, 1) ? 'rising' : moves(highs, -1) && moves(lows, -1) ? 'falling' : undefined
        : flat(highs) && moves(lows, 1) ? 'ascending'
          : flat(lows) && moves(highs, -1) ? 'descending' : moves(highs, -1) && moves(lows, 1) ? 'symmetrical' : undefined;
      if (!family) continue;
      const anchors = (side: Pivot[], horizontal: boolean): [ChartPoint, ChartPoint] => [point(side[0]), { ...point(side.at(-1)!), price: horizontal ? side[0].price : side.at(-1)!.price }];
      const upper = anchors(highs, family === 'ascending'), lower = anchors(lows, family === 'descending');
      const upperAt = (i: number) => line(upper, bars[i].time), lowerAt = (i: number) => line(lower, bars[i].time);
      if (highs.some(p => Math.abs(p.price - upperAt(p.index)) > tolerance) || lows.some(p => Math.abs(p.price - lowerAt(p.index)) > tolerance)) continue;
      const upperSlope = (upper[1].price - upper[0].price) / (upper[1].time - upper[0].time), lowerSlope = (lower[1].price - lower[0].price) / (lower[1].time - lower[0].time);
      const startTime = bars[first.index].time, height = upperAt(first.index) - lowerAt(first.index), remainingWidth = upperAt(observedIndex) - lowerAt(observedIndex);
      if (!(lowerAt(first.index) > 0 && upperSlope < lowerSlope && height >= scale * 1.5 && remainingWidth > scale * .5 && remainingWidth <= height * .85)) continue;
      const apexTime = startTime + height / (lowerSlope - upperSlope);
      // A base is the vertical distance between the frozen boundaries at the
      // first touch; it is not the difference of extrema from different times.
      if (!Number.isFinite(apexTime) || apexTime <= nextCandleTime(bars[observedIndex].time, market.interval)) continue;
      if (bars.slice(first.index, observedIndex + 1).some((c, offset) => c.high > upperAt(first.index + offset) + tolerance || c.low < lowerAt(first.index + offset) - tolerance)) continue;
      const formation = bars.slice(first.index, last.index + 1), middle = Math.floor(formation.length / 2);
      const completeVolume = formation.every(c => c.volume > 0);
      const earlyMean = completeVolume ? average(formation.slice(0, middle).map(c => c.volume)) : undefined;
      const lateMean = completeVolume ? average(formation.slice(middle).map(c => c.volume)) : undefined;
      const volumeRatio = earlyMean && lateMean !== undefined ? lateMean / earlyMean : undefined;
      const formationVolume: TriangleGeometry['formationVolume'] = { earlyMean, lateMean, ratio: volumeRatio, contracted: volumeRatio !== undefined && volumeRatio <= .8 };
      let breakout: TriangleGeometry['breakout'], brokenIndex = -1, reclaim = 0, invalid = false;
      for (let n = observedIndex + 1; n < bars.length; n++) {
        const c = bars[n], u = upperAt(n), l = lowerAt(n);
        if (!breakout) {
          if (c.time >= apexTime || n - observedIndex > 80 || c.high > u + buffer && c.low < l - buffer) { invalid = true; break; }
          const direction = c.close > u + buffer ? 'up' : c.close < l - buffer ? 'down' : undefined;
          if (!direction) continue;
          const baseline = bars.slice(Math.max(0, n - 20), n), usable = baseline.length === 20 && baseline.every(c => c.volume > 0) && c.volume > 0;
          const baselineMean = usable ? average(baseline.map(c => c.volume)) : undefined, ratio = baselineMean ? c.volume / baselineMean : undefined;
          const boundary = direction === 'up' ? u : l, target = boundary + (direction === 'up' ? height : -height);
          breakout = { point: { time: c.time, price: c.close }, closedAt: nextCandleTime(c.time, market.interval), direction, boundary, ...(shape === 'triangle' && target > 0 && Number.isFinite(target) ? { target } : {}),
            volume: { baselineBars: baseline.length, baselineMean, actual: c.volume, ratio, expanded: ratio !== undefined && ratio >= 1.5 } };
          brokenIndex = n;
        } else {
          // Do not extend converging edges past their intersection. Reclaim is
          // measured against the price frozen at breakout, not a crossed line.
          const side = breakout.direction === 'up' ? 1 : -1;
          reclaim = side * (c.close - breakout.boundary) < -buffer ? reclaim + 1 : 0;
          if (reclaim >= 2 || side * (c.close - (side === 1 ? lowerAt(brokenIndex) : upperAt(brokenIndex))) < -buffer || n - brokenIndex > 80) { invalid = true; break; }
          if (breakout.target !== undefined && breakout.reachedAt === undefined && (side === 1 ? c.high >= breakout.target : c.low <= breakout.target)) breakout.reachedAt = nextCandleTime(c.time, market.interval);
        }
      }
      if (invalid) continue;
      const common = { observedAt: nextCandleTime(bars[observedIndex].time, market.interval), upper, lower, touches: group.map(p => ({ point: point(p), side: p.kind })), startTime, apexTime, height, remainingWidth, formationVolume,
        ...(breakout ? { breakout } : {}), invalidation: { buffer, reclaimCloses: 2 } };
      const geometry: ConvergingGeometry = family === 'rising' || family === 'falling'
        ? { ...common, family, formationScale: { atr: scale, period: 14, closedAt: common.observedAt } }
        : { ...common, family };
      const name = names[family], directionName = breakout?.direction === 'up' ? '上破' : '下破';
      const stage = breakout?.reachedAt ? '测算已触及 · 历史结构' : breakout ? `${directionName}价格确认` : '收敛候选 · 待突破';
      const factors = [`${name}：${highs.length}处高点、${lows.length}处低点，首末跨度${span}根；形成时边宽 ${fmt(remainingWidth)} / 基部 ${fmt(height)}，水平边取首个极值，斜边通过同侧首末极值`,
        `首次可观测收盘时间 ${new Date(geometry.observedAt * 1000).toISOString()}；四至六个端点及边界仅使用当时数据，不随突破后价格重新拟合`,
        volumeRatio === undefined ? '形成阶段存在缺失/零量，缩量情况未知' : `形成阶段后半/前半均量=${volumeRatio.toFixed(3)}，${formationVolume.contracted ? '达到' : '未达到'}本地0.8缩量观察阈值`,
        breakout ? `后续收盘${directionName}冻结动态边沿及缓冲；突破量/此前20根均量=${breakout.volume.ratio?.toFixed(3) ?? '未知'}，${breakout.volume.expanded ? '达到' : '未达到或无法判断'}1.5倍量扩张阈值；只确认价格条件`
          : '当前没有后续收盘越过边沿及缓冲；影线穿越不算突破，对称型不预判方向，上升/下降型仅为形状倾向',
        breakout ? breakout.target === undefined ? '几何外推没有有效正价测算位置' : `等幅测算=${fmt(breakout.boundary)}${breakout.direction === 'up' ? '+' : '−'}${fmt(height)}=${fmt(breakout.target)}，冻结于首次突破；${breakout.reachedAt ? '后续K线已触及，仅为历史观察' : '不是必达目标'}` : '尚未突破，不输出测算目标',
        '本扫描仅判断局部价格几何与分开量能观察；没有独立核验前趋势，不称趋势延续、吸筹派发或反转已确认'];
      if (shape === 'wedge') {
        factors[0] = `${name}：${highs.length}处高点、${lows.length}处低点，首末跨度${span}根；两侧同向收敛，形成时边宽 ${fmt(remainingWidth)} / 基部 ${fmt(height)}；两边均通过同侧首末真实极值`;
        factors[3] = breakout ? `后续收盘${directionName}冻结动态边沿及缓冲；突破量/此前20根均量=${breakout.volume.ratio?.toFixed(3) ?? '未知'}，${breakout.volume.expanded ? '达到' : '未达到或无法判断'}本地1.5倍量扩张阈值；只确认实际价格突破`
          : '尚无后续收盘越过冻结边沿及缓冲，影线穿越不算突破；形状倾向尚未得到突破支持';
        factors[4] = `${family === 'rising' ? '上升楔形偏空，需下破下沿' : '下降楔形偏多，需上破上沿并单独检查放量'}；${breakout ? breakout.direction === (family === 'rising' ? 'down' : 'up') ? '本次价格突破与形状倾向一致，仍不能确认反转' : '实际突破与形状倾向相反，不能当作预期方向确认' : '当前仅为局部几何候选'}；不提供统一测算目标`;
      }
      const invalidation = `未突破候选在交点前有效，最多观察80根；同根影线双侧越界无法确定先后时撤下。突破后连续2根收盘反穿首次突破价并越过冻结缓冲 ${fmt(buffer)}，或单根收盘越过突破时另一边沿及缓冲，或突破后超过80根时撤下。${shape === 'triangle' ? '只从突破下一根观察测算触及；' : ''}边界停止于首次突破根，不延伸穿过交点。`;
      const end = breakout?.point.time ?? bars.at(-1)!.time;
      const structures: ChartStructure[] = (['upper', 'lower'] as const).map(part => {
        const a = part === 'upper' ? upper : lower, id = createHash('sha256').update(`${market.symbol}:${market.interval}:${shape}:${family}:${group.map(p => bars[p.index].time).join(':')}:${part}`).digest('hex').slice(0, 18);
        const points = [a[0], { time: end, price: line(a, end) }];
        const metadata = geometry.family === 'rising' || geometry.family === 'falling' ? { wedge: structuredClone(geometry) as WedgeGeometry } : { triangle: structuredClone(geometry) as TriangleGeometry };
        return { id, kind: `${shape}-${family}` as ChartStructure['kind'], type: 'trend', label: `${name}${part === 'upper' ? '上沿' : '下沿'} · ${stage}`, points, color: family === 'ascending' || family === 'falling' ? '#209d82' : family === 'descending' || family === 'rising' ? '#d95868' : '#687fce',
          status: breakout ? 'confirmed' : 'tentative', confirmedAt: breakout?.closedAt ?? geometry.observedAt, score: 0, evidenceIds: points.map((_, i) => `structure:${id}:${i}`), explanation: factors.join('；'), basis: { method: '图表形态学', convention: shape === 'wedge' ? wedgeConvention : triangleConvention, factors, invalidation }, ...metadata };
      });
      const matchesBias = shape === 'triangle' || breakout?.direction === (family === 'rising' ? 'down' : 'up');
      const score = breakout && matchesBias && !breakout.reachedAt && bars.length - 1 - brokenIndex <= 12 && formationVolume.contracted && breakout.volume.expanded ? (breakout.direction === 'up' ? 2 : -2) : 0;
      candidates.push({ structures, geometry, score, lastPivot: last.index, start: first.index, family });
    }
  }
  // Keep the earliest surviving geometry. A later contact window must not
  // replace a valid frozen boundary, buffer, formation-volume baseline or ID.
  const unique: typeof candidates = [];
  const sameBoundaries = (a: ConvergingGeometry, b: ConvergingGeometry) => {
    if (b.startTime >= a.apexTime) return false;
    const tolerance = Math.min(a.invalidation.buffer, b.invalidation.buffer) * 3;
    return [b.startTime, shiftCandleTime(b.observedAt, market.interval, -1)].every(time =>
      Math.abs(line(a.upper, time) - line(b.upper, time)) <= tolerance && Math.abs(line(a.lower, time) - line(b.lower, time)) <= tolerance);
  };
  for (const candidate of candidates.sort((a, b) => a.lastPivot - b.lastPivot || b.geometry.touches.length - a.geometry.touches.length)) {
    const touches = candidate.geometry.touches;
    if (unique.some(s => s.family === candidate.family &&
      (s.start === candidate.start || sameBoundaries(s.geometry, candidate.geometry) || s.geometry.touches.filter(t => touches.some(p => p.point.time === t.point.time && p.side === t.side)).length >= 3))) continue;
    unique.push(candidate);
  }
  const recent = unique.sort((a, b) => a.lastPivot - b.lastPivot).filter((s, i, all) => all.slice(i + 1).filter(p => p.family === s.family).length < 2);
  const scores = recent.map(s => s.score), conflict = scores.some(s => s > 0) && scores.some(s => s < 0);
  return { structures: recent.flatMap(s => s.structures), score: conflict ? 0 : scores.findLast(s => s !== 0) ?? 0,
    evidence: recent.length ? recent.map(s => s.structures[0].explanation) : [`当前连续已收盘样本没有满足交替接触、时距、边界容差、正宽收敛和存续规则的${shape === 'wedge' ? '上升或下降楔形' : '上升、下降或对称三角形'}。`],
    limitations: shape === 'wedge' ? ['楔形覆盖两边同向收敛的上升、下降型局部价格结构；4–6处接触、12–120根跨度和ATR/量能阈值为Coink本地口径，不等同于教科书的周/月时长。', '上升楔形偏空需下破，下降楔形偏多需上破并独立检查放量；相反方向突破只记录实际价格条件，不当作形状倾向成立。没有统一测算目标；未验证前趋势，不能确认延续、反转或完整量价信号。']
      : ['三角形覆盖上升、下降、对称型局部价格结构；4–6处接触、12–120根跨度及ATR阈值为Coink本地口径，不等同于教科书的周/月时长；楔形使用独立类型，不覆盖旗形或所有变体。', '对称型突破前保持中性；上升/下降型的形状倾向不等于突破方向。形成缩量和突破放量分别列示，缺失/零量保持未知；未独立验证前趋势，不能宣称延续或反转。'] };
}
