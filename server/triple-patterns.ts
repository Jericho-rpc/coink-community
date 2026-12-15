import { nextCandleTime, shiftCandleTime } from '../shared/market-intervals.ts';
import { createHash } from 'node:crypto';
import type { ChartPoint, ChartStructure, TriplePatternGeometry } from '../shared/chart.ts';
import type { MarketData } from '../shared/types.ts';
import { atr } from '../shared/indicators.ts';
import { closedContinuousBars } from './market-geometry.ts';
import { observedPivotWindows, pivotPoint, reversalPriorTrend, reversalVolume } from './pattern-observation.ts';
import type { PatternResult } from './pattern-analysis.ts';

const fmt = (value: number) => Number(value.toPrecision(12)).toString();
// StockCharts ChartSchool: triple-top-reversal / triple-bottom-reversal.
// Pivot spacing, ATR tolerances, volume ratios and expiry are local rules.
export function triplePatterns(market: MarketData): PatternResult {
  const bars = closedContinuousBars(market), scales = atr(bars);
  const candidates: { structures: ChartStructure[]; score: number }[] = [], frozen = new Set<string>();
  const point = pivotPoint.bind(null, bars);
  const convention = '连续已收盘K线、左右各2根确认的交替拐点；按当时已知前缀扫描连续五点。相邻峰/谷间隔至少5根，三峰/谷极差≤形成时0.6ATR，四条腿各至少0.75ATR；ATR(14)在第三峰/谷右侧两根收盘时冻结，同一前四点的首次有效五点锁定，不以较晚第三点复活失效形态。三重顶颈线取两处间歇低点最低值，三重底取两处间歇高点最高值，均为水平线。最早从五点全可观测的收盘判断越过颈线0.1ATR；突破前中性且无测算目标。突破后从颈线加减三峰最高/三谷最低至颈线的完整高度测算，仅下一根及以后检查目标触及。前趋势、形成缩量与突破放量独立记录；形成区间等分前后两段，后段均量/前段≤0.85才记本地缩量，突破量/此前20根均量≥1.5才记本地放量。候选及突破后各最多观察80根。这是Coink局部价格扫描，不等于教科书3–6个月反转，也不是点数图三重突破。';
  for (const { group, preceding, observedIndex } of observedPivotWindows(bars, 5)) {
    const [first, neck1, middle, neck2, third] = group, scale = scales[observedIndex];
    if (!(scale !== null && scale > 0) || middle.index - first.index < 5 || third.index - middle.index < 5) continue;
    const top = first.kind === 'high', outward = top ? 1 : -1, buffer = scale * .1;
    const peaks = [first.price, middle.price, third.price], endpointSpread = Math.max(...peaks) - Math.min(...peaks);
    const depths = [first.price - neck1.price, middle.price - neck1.price, middle.price - neck2.price, third.price - neck2.price].map(v => outward * v);
    if (endpointSpread > scale * .6 || Math.min(...depths) < scale * .75) continue;
    const key = `${top}:${group.slice(0, 4).map(p => p.index).join(':')}`;
    if (frozen.has(key)) continue;
    // Reserve before survival checks. A later extreme of the same third
    // turn cannot rewrite a once-valid formation after an intervening breach.
    frozen.add(key);
    const source = outward * (neck1.price - neck2.price) <= 0 ? neck1 : neck2;
    const neckline = source.price, outer = top ? Math.max(...peaks) : Math.min(...peaks);
    const height = outward * (outer - neckline), measured = neckline - outward * height;
    const priorTrend = reversalPriorTrend(bars, preceding, outward, buffer);
    const formation = bars.slice(first.index, third.index + 1), split = Math.floor(formation.length / 2);
    const early = formation.slice(0, split), late = formation.slice(split);
    const mean = (items: typeof bars) => items.length && items.every(c => c.volume > 0) ? items.reduce((sum, c) => sum + c.volume, 0) / items.length : undefined;
    const earlyMean = mean(early), lateMean = mean(late), ratio = earlyMean && lateMean ? lateMean / earlyMean : undefined;
    const formationVolume = { earlyBars: early.length, lateBars: late.length, earlyMean, lateMean, ratio, contracted: ratio !== undefined && ratio <= .85 };
    // Excluded dual-sided pivots may still have an extreme outside the shape.
    let invalid = bars.slice(first.index, observedIndex).some(c => outward * ((top ? c.high : c.low) - outer) > buffer);
    let brokenIndex = -1, reclaim = 0, breakout: TriplePatternGeometry['breakout'];
    for (let n = observedIndex; !invalid && n < bars.length; n++) {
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
        if (n > brokenIndex && breakout.target !== undefined && breakout.reachedAt === undefined &&
          (top ? c.low <= breakout.target : c.high >= breakout.target)) breakout.reachedAt = nextCandleTime(c.time, market.interval);
      }
    }
    if (invalid) continue;
    const observedAt = nextCandleTime(bars[observedIndex].time, market.interval), volume = reversalVolume(bars, brokenIndex);
    const patternId = createHash('sha256').update(`${market.symbol}:${market.interval}:triple:${group.map(p => bars[p.index].time).join(':')}`).digest('hex').slice(0, 18);
    const geometry: TriplePatternGeometry = { patternId, part: 'shape', direction: top ? 'top' : 'bottom', observedAt,
      formationScale: { atr: scale, period: 14, closedAt: observedAt }, turns: group.map(point) as TriplePatternGeometry['turns'],
      endpointSpread, neckline, necklineSource: point(source), height, priorTrend, formationVolume, volume, breakout,
      invalidation: { outerBoundary: outer + outward * buffer, buffer, reclaimCloses: 2, expiresAt: shiftCandleTime(bars[brokenIndex < 0 ? observedIndex : brokenIndex].time, market.interval, 82) } };
    const name = top ? '三重顶' : '三重底', kind = top ? 'triple-top' : 'triple-bottom';
    const stage = breakout?.reachedAt ? '已达测算幅度 · 历史结构' : breakout ? '颈线价格突破已确认' : '中性价格候选 · 待突破';
    const factors = [`${name}五处交替确认拐点；三峰/谷极差=${fmt(endpointSpread)}，最小腿深=${fmt(Math.min(...depths))}，完整高度=${fmt(height)}`,
      `水平颈线=${fmt(neckline)}，取两处间歇${top ? '低点中的最低' : '高点中的最高'}点；不取均值或斜线`,
      `五点首次可观测 ${new Date(observedAt * 1000).toISOString()}；ATR(14)=${fmt(scale)}，缓冲=${fmt(buffer)}，均在形成时冻结`,
      priorTrend.status === 'insufficient' ? '第一峰/谷前不足两组确认高低点，前趋势证据不足' : `前高点 ${priorTrend.highs.map(p => fmt(p.price)).join('→')}、前低点 ${priorTrend.lows.map(p => fmt(p.price)).join('→')}；${priorTrend.status === 'supported' ? '支持' : '不支持'}局部${top ? '上升' : '下降'}前趋势`,
      ratio === undefined ? '形成期存在缺失/零量，缩量比较未知' : `形成期后${late.length}根/前${early.length}根均量=${ratio.toFixed(3)}，${formationVolume.contracted ? '满足' : '不满足'}本地≤0.85缩量条件；不代表已检验全部量价演变`,
      !breakout ? '五点可观测后尚无收盘越过水平颈线及缓冲，不称价格形态完成，不提供测算目标' : `首次可观测突破收盘=${fmt(breakout.point.price)}，收盘时间 ${new Date(breakout.closedAt * 1000).toISOString()}`,
      !breakout ? '无突破K线，不评定突破放量' : volume.ratio === undefined ? '突破前不足20根或存在缺失/零量，突破量比较未知' : `突破量/此前20根均量=${volume.ratio.toFixed(3)}，${volume.expanded ? '达到' : '未达到'}本地1.5倍阈值`,
      !breakout ? '候选保持中性' : breakout.target === undefined ? '完整高度外推没有有效正价目标' : `等幅测算=${fmt(neckline)}${top ? '−' : '+'}${fmt(height)}=${fmt(breakout.target)}；${breakout.reachedAt ? '后续K线已触及，作为历史观察' : '几何参考，非必达价'}`,
      '价格突破不等于趋势反转；前趋势、形成缩量或突破放量未同时通过时不提供该形态方向分'];
    const invalidation = `影线越过冻结外侧边界 ${fmt(geometry.invalidation.outerBoundary)}，或突破后连续2根收盘回到颈线反侧并越过 ${fmt(buffer)} 缓冲时撤下；候选与突破后各最多80根；目标触及只从突破下一根观察。这是本地存续规则，不是通用交易止损。`;
    const structures: ChartStructure[] = [];
    for (const part of ['shape', 'neck'] as const) {
      const id = `${patternId}-${part}`, points: ChartPoint[] = part === 'shape' ? group.map(point)
        : [{ time: bars[first.index].time, price: neckline }, { time: bars.at(-1)!.time, price: neckline }];
      structures.push({ id, kind, type: part === 'shape' ? 'path' : 'trend', points,
        ...(part === 'shape' ? { pointLabels: top ? ['峰1', '谷1', '峰2', '谷2', '峰3'] : ['谷1', '峰1', '谷2', '峰2', '谷3'] } : {}),
        label: part === 'shape' ? `${name} · ${stage}` : `${name}水平颈线 · ${fmt(neckline)}`,
        color: top ? '#d95868' : '#209d82', status: breakout ? 'confirmed' : 'tentative', score: 0,
        confirmedAt: breakout?.closedAt ?? observedAt, evidenceIds: points.map((_, i) => `structure:${id}:${i}`),
        explanation: factors.join('；'), basis: { method: '图表形态学', convention, factors, invalidation }, triplePattern: { ...structuredClone(geometry), part } });
    }
    candidates.push({ structures, score: breakout && !breakout.reachedAt && bars.length - 1 - brokenIndex <= 12 &&
      priorTrend.status === 'supported' && formationVolume.contracted && volume.expanded ? -outward * 2 : 0 });
  }
  const retained = candidates.filter((s, i, all) => all.slice(i + 1).filter(p => p.structures[0].kind === s.structures[0].kind).length < 2);
  const structures = retained.flatMap(s => s.structures), scores = retained.map(s => s.score);
  const score = scores.some(v => v > 0) && scores.some(v => v < 0) ? 0 : scores.findLast(v => v !== 0) ?? 0;
  return { structures, score, evidence: structures.length ? structures.filter(s => s.type === 'path').map(s => s.explanation)
    : ['当前连续已收盘样本没有满足冻结ATR、五点间距、三峰谷极差、水平颈线及存续条件的三重顶/三重底价格结构。'],
    limitations: ['三重顶底突破前保持中性；颈线为两次回落的最低/反弹的最高水平位，测算取完整高度，不回溯认领第三峰谷可观测前的突破或目标。',
      '三重顶底以已收盘局部五点扫描；间距、ATR、均量比率、80根到期均为Coink本地口径，未完整检验形成期每次涨跌量能或教科书3–6个月反转，不代表走势保证；点数图三重突破未实现。'] };
}
