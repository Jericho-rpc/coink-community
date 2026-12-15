import { nextCandleTime, shiftCandleTime } from '../shared/market-intervals.ts';
import { createHash } from 'node:crypto';
import type { ChartPoint, ChartStructure, DoublePatternGeometry } from '../shared/chart.ts';
import type { MarketData } from '../shared/types.ts';
import { atr } from '../shared/indicators.ts';
import { closedContinuousBars } from './market-geometry.ts';
import { observedPivotWindows, pivotPoint, reversalPriorTrend, reversalVolume } from './pattern-observation.ts';
import type { PatternResult } from './pattern-analysis.ts';

const fmt = (value: number) => Number(value.toPrecision(12)).toString();
// Geometry reference: StockCharts ChartSchool, double-top/bottom-reversal.
// Intraday spacing, ATR tolerances, volume threshold and expiry are local rules.
export function doublePatterns(market: MarketData, _volatility?: number): PatternResult {
  const bars = closedContinuousBars(market), scales = atr(bars);
  const candidates: { structures: ChartStructure[]; key: string; score: number }[] = [];
  const point = pivotPoint.bind(null, bars);
  const convention = '连续已收盘K线、左右各2根确认的交替拐点；按当时已知前缀扫描连续三点。两峰/谷间隔至少5根，价差≤形成时0.6ATR，较浅一侧至颈线深度≥0.75ATR；ATR(14)在第二峰/谷右侧两根收盘时冻结，后续不改变容差。最早在三点全可观测的收盘时判断越过颈线0.1ATR，不追认此前突破。突破后按两峰最高/两谷最低至颈线的完整高度测算；前趋势与突破量分别观察，未同时满足则不提供该形态方向分。最多观察80根。以上是Coink局部扫描口径，不冒称教科书周/月级反转形态。';
  for (const { group, preceding, observedIndex } of observedPivotWindows(bars, 3)) {
    const [first, middle, second] = group, scale = scales[observedIndex];
    if (!(scale !== null && scale > 0) || second.index - first.index < 5) continue;
    const top = first.kind === 'high', outward = top ? 1 : -1, buffer = scale * .1;
    const endpointDifference = Math.abs(first.price - second.price);
    const shallowDepth = top ? Math.min(first.price, second.price) - middle.price : middle.price - Math.max(first.price, second.price);
    if (endpointDifference > scale * .6 || shallowDepth < scale * .75) continue;
    const neckline = middle.price, outer = top ? Math.max(first.price, second.price) : Math.min(first.price, second.price);
    const height = outward * (outer - neckline), measured = neckline - outward * height;
    const priorTrend = reversalPriorTrend(bars, preceding, outward, buffer);
    let brokenIndex = -1, reclaim = 0, invalid = false, breakout: DoublePatternGeometry['breakout'];
    for (let n = observedIndex; n < bars.length; n++) {
      const c = bars[n];
      if (n - (brokenIndex < 0 ? observedIndex : brokenIndex) > 80 || outward * ((top ? c.high : c.low) - outer) > buffer) { invalid = true; break; }
      if (!breakout && outward * (c.close - neckline) < -buffer) {
        brokenIndex = n;
        breakout = { point: { time: c.time, price: c.close }, closedAt: nextCandleTime(c.time, market.interval),
          ...(measured > 0 && Number.isFinite(measured) ? { target: measured } : {}) };
      }
      if (breakout) {
        reclaim = outward * (c.close - neckline) > buffer ? reclaim + 1 : 0;
        if (reclaim >= 2) { invalid = true; break; }
        // The crossing and extreme order inside the observable break bar is
        // unknown. Earlier target touches cannot become a past trade outcome.
        if (n > brokenIndex && breakout.target !== undefined && breakout.reachedAt === undefined &&
          (top ? c.low <= breakout.target : c.high >= breakout.target)) breakout.reachedAt = nextCandleTime(c.time, market.interval);
      }
    }
    if (invalid) continue;
    const observedAt = nextCandleTime(bars[observedIndex].time, market.interval), volume = reversalVolume(bars, brokenIndex);
    const geometry: DoublePatternGeometry = { direction: top ? 'top' : 'bottom', observedAt, formationScale: { atr: scale, period: 14, closedAt: observedAt },
      turns: group.map(point) as [ChartPoint, ChartPoint, ChartPoint], neckline, height, endpointDifference, priorTrend, volume, breakout,
      invalidation: { outerBoundary: outer + outward * buffer, buffer, reclaimCloses: 2, expiresAt: shiftCandleTime(bars[brokenIndex < 0 ? observedIndex : brokenIndex].time, market.interval, 82) } };
    const name = top ? '双顶' : '双底', kind = top ? 'double-top' : 'double-bottom';
    const stage = breakout?.reachedAt ? '已达测算幅度 · 历史结构' : breakout ? '颈线价格突破已确认' : '价格候选 · 待突破颈线';
    const factors = [`${name}三处交替确认拐点；两峰/谷价差=${fmt(endpointDifference)}，最浅颈线深度=${fmt(shallowDepth)}，完整测算高度=${fmt(height)}`,
      `三点首次可观测 ${new Date(observedAt * 1000).toISOString()}；形成时ATR(14)=${fmt(scale)}，缓冲=${fmt(buffer)}，后续K线不重新拟合`,
      priorTrend.status === 'insufficient' ? '第一峰/谷之前不足两组确认高低点，前趋势证据不足' : `前高点 ${priorTrend.highs.map(p => fmt(p.price)).join('→')}、前低点 ${priorTrend.lows.map(p => fmt(p.price)).join('→')}；${priorTrend.status === 'supported' ? '支持' : '不支持'}局部${top ? '上升' : '下降'}前趋势`,
      breakout ? `可观测后收盘越过颈线 ${fmt(neckline)} 及缓冲，收盘时间 ${new Date(breakout.closedAt * 1000).toISOString()}` : '三点可观测后尚无收盘越过颈线及缓冲，不称价格形态完成',
      !breakout ? '尚无突破，不比较突破量' : volume.ratio === undefined ? '突破前不足20根或存在缺失/零量，量扩张未知' : `突破量/此前20根均量=${volume.ratio.toFixed(3)}，${volume.expanded ? '达到' : '未达到'}本地1.5倍放量阈值`,
      !breakout ? '尚未突破颈线，不提供等幅测算目标' : breakout.target === undefined ? '等幅外推没有有效正价目标，不提供测算价位' : `等幅测算=${fmt(neckline)}${top ? '−' : '+'}${fmt(height)}=${fmt(breakout.target)}；${breakout.reachedAt ? '后续K线已触及，仅保留历史观察' : '几何参考，非必达目标'}`,
      '价格颈线突破不等于趋势反转；前趋势不足/不匹配、突破量未知/不足时不提供该形态方向分'];
    const invalidation = `后续影线越过冻结外侧边界 ${fmt(geometry.invalidation.outerBoundary)}，或突破后连续2根收盘回到颈线反侧并越过冻结缓冲 ${fmt(buffer)} 时撤下。候选与突破后各最多观察80根；只从可观测突破下一根检查目标触及；以上不是通用交易止损。`;
    const structures: ChartStructure[] = [];
    const add = (part: string, type: ChartStructure['type'], points: ChartPoint[], label: string) => {
      const id = createHash('sha256').update(`${market.symbol}:${market.interval}:double:${bars[first.index].time}:${bars[second.index].time}:${part}`).digest('hex').slice(0, 18);
      structures.push({ id, kind, type, points, label, color: top ? '#d95868' : '#209d82', status: breakout ? 'confirmed' : 'tentative',
        score: 0, confirmedAt: breakout?.closedAt ?? observedAt, evidenceIds: points.map((_, i) => `structure:${id}:${i}`), explanation: factors.join('；'),
        basis: { method: '图表形态学', convention, factors, invalidation }, doublePattern: structuredClone(geometry) });
    };
    add('shape', 'path', group.map(point), `${name} · ${stage}`);
    structures[0].pointLabels = top ? ['峰1', '颈', '峰2'] : ['谷1', '颈', '谷2'];
    add('neck', 'trend', [{ time: bars[first.index].time, price: neckline }, { time: bars.at(-1)!.time, price: neckline }], `${name}颈线 · ${fmt(neckline)}`);
    candidates.push({ structures, key: `${top}:${first.index}:${middle.index}`,
      score: breakout && !breakout.reachedAt && bars.length - 1 - brokenIndex <= 12 && priorTrend.status === 'supported' && volume.expanded ? -outward * 2 : 0 });
  }
  // A later same-side turn cannot replace a still-valid frozen formation.
  const unique = candidates.filter((s, i, all) => !all.slice(0, i).some(p => p.key === s.key));
  const retained = unique.filter((s, i, all) => all.slice(i + 1).filter(p => p.structures[0].kind === s.structures[0].kind).length < 2);
  const structures = retained.flatMap(s => s.structures), scores = retained.map(s => s.score);
  const score = scores.some(v => v > 0) && scores.some(v => v < 0) ? 0 : scores.findLast(v => v !== 0) ?? 0;
  return { structures, score, evidence: structures.length ? structures.filter(s => s.type === 'path').map(s => s.explanation) : ['当前连续已收盘样本没有满足冻结ATR、端点间距、颈线深度及存续条件的双顶/双底价格结构。'],
    limitations: ['双顶双底先区分三点价格候选与可观测后的颈线突破；局部前趋势及20根正量基准分别检查，不把两个相近高低点或一次突破直接认定为趋势反转。', '形成容差冻结，不追认确认时间之前的突破或目标；目标取两峰最高/两谷最低至颈线的完整几何高度，不代表必达价格；时距及80根到期为Coink本地口径。'] };
}
