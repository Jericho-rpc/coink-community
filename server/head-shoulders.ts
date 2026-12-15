import { nextCandleTime, shiftCandleTime } from '../shared/market-intervals.ts';
import { createHash } from 'node:crypto';
import type { ChartPoint, ChartStructure, HeadShouldersGeometry } from '../shared/chart.ts';
import type { MarketData } from '../shared/types.ts';
import type { PatternResult } from './pattern-analysis.ts';
import { closedContinuousBars } from './market-geometry.ts';
import { atr } from '../shared/indicators.ts';
import { observedPivotWindows, pivotPoint, reversalPriorTrend, reversalVolume } from './pattern-observation.ts';

const price = (value: number) => Number(value.toPrecision(12)).toString();
// Geometry reference: StockCharts ChartSchool, head-and-shoulders-top / -bottom.
// ATR tolerances, timing, volume threshold and removal are explicit local rules.
export function headShoulderPatterns(market: MarketData, _volatility?: number): PatternResult {
  const bars = closedContinuousBars(market);
  const scales = atr(bars), candidates: { structures: ChartStructure[]; score: number; key: string; observedIndex: number }[] = [];
  const point = pivotPoint.bind(null, bars);
  const convention = '连续已收盘K线、左右各2根确认的交替拐点；按当时已知前缀扫描连续五点，头至每肩至少间隔5根，左右时长比1/3–3，两肩价差≤形成时0.6ATR，头部突出两肩及两肩离各自颈线至少0.75ATR。形成时ATR(14)在右肩右侧两根收盘时冻结，后续不重拟容差。颈线通过两处真实拐点按时间作算术价格直线；最早在五点全可观测的收盘时判断越过当根颈线0.1ATR，不追认此前突破或目标触及。最多观察80根。以上是Coink本地扫描约定，不覆盖所有变体。';
  for (const { group, preceding, observedIndex } of observedPivotWindows(bars, 5)) {
    const [left, neck1, head, neck2, right] = group, volatility = scales[observedIndex];
    if (!(volatility !== null && volatility > 0)) continue;
    const structures: ChartStructure[] = [], buffer = volatility * .1, shoulderTolerance = volatility * .6;
    const top = head.kind === 'high', outward = top ? 1 : -1;
    const leftSpan = head.index - left.index, rightSpan = right.index - head.index;
    if (leftSpan < 5 || rightSpan < 5 || leftSpan / rightSpan < 1 / 3 || leftSpan / rightSpan > 3) continue;
    const shoulderDifference = Math.abs(left.price - right.price);
    if (shoulderDifference > shoulderTolerance || outward * (head.price - left.price) < volatility * 0.75 || outward * (head.price - right.price) < volatility * 0.75) continue;
    const slope = (neck2.price - neck1.price) / (bars[neck2.index].time - bars[neck1.index].time);
    const neckline = (index: number) => neck1.price + slope * (bars[index].time - bars[neck1.index].time);
    const height = outward * (head.price - neckline(head.index));
    if (height < volatility * 0.75 || [left, right].some(p => outward * (p.price - neckline(p.index)) < volatility * 0.75)) continue;
    // Prior trend and breakout volume are measured separately from the five
    // points. A geometric neckline break cannot manufacture either context.
    const priorTrend = reversalPriorTrend(bars, preceding, outward, buffer);
    let brokenAt = -1, reclaim = 0, invalid = false, target: number | undefined, reachedAt: number | undefined;
    for (let n = observedIndex; n < bars.length; n++) {
      const bar = bars[n], neck = neckline(n);
      if (n - (brokenAt < 0 ? observedIndex : brokenAt) > 80 || !(neck > 0)) { invalid = true; break; }
      if (outward * ((top ? bar.high : bar.low) - head.price) > buffer) { invalid = true; break; }
      if (brokenAt < 0 && outward * (bar.close - neck) < -buffer) {
        brokenAt = n;
        const measured = neck - outward * height;
        if (measured > 0 && Number.isFinite(measured)) target = measured;
      }
      if (brokenAt >= 0) {
        reclaim = outward * (bar.close - neck) > buffer ? reclaim + 1 : 0;
        if (reclaim >= 2) { invalid = true; break; }
        // The order of high/low and neckline crossing on the break candle is
        // unknowable from OHLC. Only a later candle can mark a reached target.
        if (n > brokenAt && target !== undefined && reachedAt === undefined && (top ? bar.low <= target : bar.high >= target)) reachedAt = nextCandleTime(bar.time, market.interval);
      }
    }
    if (invalid) continue;
    const observedAt = nextCandleTime(bars[observedIndex].time, market.interval);
    const breakout = brokenAt < 0 ? undefined : { time: bars[brokenAt].time, closedAt: nextCandleTime(bars[brokenAt].time, market.interval), neckline: neckline(brokenAt), target, reachedAt };
    const volume = reversalVolume(bars, brokenAt), ratio = volume.ratio;
    const geometry: HeadShouldersGeometry = { direction: top ? 'top' : 'bottom', observedAt, formationScale: { atr: volatility, period: 14, closedAt: observedAt }, neckline: [point(neck1), point(neck2)], height, shoulderDifference, priorTrend, volume, breakout, invalidation: { headBoundary: head.price + outward * buffer, buffer, reclaimCloses: 2, expiresAt: shiftCandleTime(bars[brokenAt < 0 ? observedIndex : brokenAt].time, market.interval, 82) } };
    const name = top ? '头肩顶' : '头肩底', kind = top ? 'head-shoulders-top' : 'head-shoulders-bottom';
    const stage = reachedAt !== undefined ? '已达测算幅度 · 历史结构' : breakout ? '价格颈线突破已确认' : '价格候选 · 待突破';
    const trendFactor = priorTrend.status === 'insufficient' ? '左肩前不足两组确认高低点，前趋势证据不足' : `左肩前高点${priorTrend.highs.map(p => price(p.price)).join('→')}、低点${priorTrend.lows.map(p => price(p.price)).join('→')}；${priorTrend.status === 'supported' ? `支持局部${top ? '上升' : '下降'}前趋势` : `不满足局部${top ? '上升' : '下降'}前趋势规则`}`;
    const volumeFactor = !breakout ? '尚无突破K线，不评定突破量' : ratio === undefined ? '突破前不足20根或存在缺失/零量，突破量比较未知' : `突破量/此前20根均量=${ratio.toFixed(3)}；${volume.expanded ? '达到' : '未达到'}本地1.5倍放量观察阈值，不等于完整量价验证`;
    const factors = [`${name}五点价格几何；两肩价差=${price(shoulderDifference)}，头至颈线垂直高度=${price(height)}`, `颈线由${price(neck1.price)}→${price(neck2.price)}两处真实拐点按时间投影，${breakout ? `突破根颈线=${price(breakout.neckline)}，收盘时间=${new Date(breakout.closedAt * 1000).toISOString().replace('T', ' ').replace('.000Z', ' UTC')}` : '右肩后尚无收盘越过颈线及0.1ATR缓冲'}`, trendFactor, volumeFactor,
      `五点首次可观测时ATR(14)=${price(volatility)}，观察缓冲=${price(buffer)}；后续K线不改变两肩容差或头部撤下边界`,
      breakout ? target !== undefined ? `等幅测算=${price(breakout.neckline)}${top ? '−' : '+'}${price(height)}=${price(target)}，冻结于首次可观测突破根；${reachedAt !== undefined ? '后续K线已触及，仅保留历史观察' : '不是必达目标'}` : '外推没有有效正价测算位置，不提供目标' : '未突破时不提供等幅目标，防止把候选当作已完成结构', '颈线突破仅指本地价格条件，不代表已确定趋势反转；前趋势与成交量必须独立审视'];
    const invalidation = `后续影线${top ? '高于' : '低于'}头部外侧边界${price(geometry.invalidation.headBoundary)}，或突破后连续两根收盘回到动态颈线反侧并越过${price(buffer)}缓冲时撤下；ATR取五点首次可观测时并冻结，不作为通用交易止损。候选/突破后各最多观察80根；测算幅度只从可观测突破下一根观察。`;
    const key = `${market.symbol}:${market.interval}:head-shoulders:${bars[left.index].time}:${bars[right.index].time}`;
    const confirmedAt = Math.max(observedAt, breakout?.closedAt ?? 0);
    const add = (part: string, type: ChartStructure['type'], points: ChartPoint[], label: string) => {
      const id = createHash('sha256').update(key + ':' + part).digest('hex').slice(0, 18);
      structures.push({ id, kind, type, points, label, color: top ? '#d95868' : '#209d82', status: breakout ? 'confirmed' : 'tentative', confirmedAt, score: 0, evidenceIds: points.map((_, n) => `structure:${id}:${n}`), explanation: factors.join('；'), basis: { method: '图表形态学', convention, factors, invalidation }, headShoulders: structuredClone(geometry) });
    };
    add('shape', 'path', group.map(point), `${name} · ${stage}`);
    structures.at(-1)!.pointLabels = ['左肩', '颈1', '头', '颈2', '右肩'];
    add('neckline', 'trend', [point(neck1), { time: bars.at(-1)!.time, price: neckline(bars.length - 1) }], `${name}颈线`);
    candidates.push({ structures, key: `${top}:${left.index}:${neck1.index}:${head.index}:${neck2.index}`, observedIndex,
      score: breakout && reachedAt === undefined && bars.length - 1 - brokenAt <= 12 && priorTrend.status === 'supported' && volume.expanded ? -outward * 2 : 0 });
  }
  const unique = candidates.filter((s, i, all) => !all.slice(0, i).some(p => p.key === s.key));
  const retained = unique.filter((s, i, all) => all.slice(i + 1).filter(p => p.structures[0].kind === s.structures[0].kind).length < 2);
  const recent = retained.flatMap(s => s.structures), scores = retained.map(s => s.score);
  const score = scores.some(v => v > 0) && scores.some(v => v < 0) ? 0 : scores.findLast(v => v !== 0) ?? 0;
  return { structures: recent, score, evidence: recent.length ? recent.filter(s => s.type === 'path').map(s => s.explanation) : ['当前连续已收盘样本没有满足五点几何、时距、颈线深度及存续条件的头肩顶/底价格结构。'], limitations: ['头肩图形先表示五点价格候选，收盘颈线突破只确认本地价格结构；前趋势不足或不匹配、无突破量扩张时不提供该结构的方向分。', 'ATR在右肩确认时冻结；不追认五点可观测前的突破或目标触及。局部前趋势采用左肩前两组确认高低点同向推进；突破量需20根全部正量的独立基准，1.5倍为本地观察阈值。几何测算不是必达价。'] };
}
