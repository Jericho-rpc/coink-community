import { nextCandleTime, shiftCandleTime } from '../shared/market-intervals.ts';
import { createHash } from 'node:crypto';
import type { ChartPoint, ChartStructure, CupHandleGeometry } from '../shared/chart.ts';
import type { MarketData } from '../shared/types.ts';
import { atr } from '../shared/indicators.ts';
import { closedContinuousBars, findPivots } from './market-geometry.ts';
import { pivotPoint, reversalPriorTrend, reversalVolume } from './pattern-observation.ts';
import type { PatternResult } from './pattern-analysis.ts';

// Reference: https://chartschool.stockcharts.com/table-of-contents/chart-analysis/chart-patterns/cup-with-handle
// Only the upright bullish continuation is covered. These local bar-count and
// roundedness filters do not identify a textbook month-scale base by duration.
export const cupHandleConvention = '连续已收盘K线、左右各2根确认拐点；杯左右沿为24–120根相隔的确认高点，杯底位于杯宽中间1/3，右沿至杯底高度至少1.5ATR(14)，两沿价差不超过该高度20%。杯底上方1/4高度内须连续停留至少杯区间根数30%，区分圆钝底部与尖V；此为本地U形筛选，不是完整视觉识别。左沿前两高两低须均抬升，杯深回撤不超过该段前涨幅2/3。柄在右沿后至少4根，最长为杯宽1/2与30根较小者；柄底是已确认低点，至首次可观测收盘间不能出现更低低点，柄回撤不超过杯右侧涨幅1/3。首次可观测时冻结沿、底、柄、ATR和0.1ATR缓冲；随后收盘上破较高杯沿加缓冲才确认价格突破。候选无目标，突破后按突破边沿加右沿至杯底高度测算，仅从下一根观察触及。突破量/此前20根均量独立观察，1.5倍为本地放量阈值；柄量/杯量仅作描述。';
const mean = (values: number[]) => values.reduce((sum, value) => sum + value, 0) / values.length;
const fmt = (value: number) => Number(value.toPrecision(10)).toString();

export function cupHandlePatterns(market: MarketData): PatternResult {
  const bars = closedContinuousBars(market), scales = atr(bars);
  const pivots = findPivots(bars), ambiguous = new Set(pivots.filter((p, i) => pivots[i + 1]?.index === p.index).map(p => p.index));
  const turns = pivots.filter(p => !ambiguous.has(p.index)), highs = turns.filter(p => p.kind === 'high'), lows = turns.filter(p => p.kind === 'low');
  type Formation = { g: CupHandleGeometry; observedIndex: number; rightIndex: number; points: ChartPoint[]; names: string[] };
  const formations: Formation[] = [];
  const point = pivotPoint.bind(null, bars);
  for (const right of highs) for (const left of highs) {
    const span = right.index - left.index;
    if (span < 24 || span > 120) continue;
    const cupBars = bars.slice(left.index, right.index + 1);
    const bottomIndex = left.index + cupBars.reduce((best, c, i) => c.low < cupBars[best].low ? i : best, 0);
    if (bottomIndex - left.index < span / 3 || right.index - bottomIndex < span / 3) continue;
    const bottom = { time: bars[bottomIndex].time, price: bars[bottomIndex].low }, height = right.price - bottom.price;
    const resistance = Math.max(left.price, right.price), rimDifference = Math.abs(left.price - right.price);
    if (!(height > 0 && bottom.price > 0) || rimDifference > height * .2) continue;
    // A rounded floor spends observable time near its low; a sharp V does not.
    const floorCeiling = bottom.price + height * .25, minimumFloorBars = Math.ceil(cupBars.length * .3);
    let run = 0, floorBars = 0;
    for (const c of cupBars) { run = c.low <= floorCeiling ? run + 1 : 0; floorBars = Math.max(floorBars, run); }
    if (floorBars < minimumFloorBars) continue;
    const maxHandleBars = Math.min(30, Math.floor(span / 2));
    for (const handle of lows) {
      const observedIndex = handle.index + 2, handleBars = observedIndex - right.index, scale = scales[observedIndex];
      if (handle.index <= right.index || handleBars < 4 || handleBars > maxHandleBars || !(scale !== null && scale > 0) || height < scale * 1.5) continue;
      const buffer = scale * .1, retracement = (right.price - handle.price) / height;
      if (!(retracement > 0 && retracement <= 1 / 3)) continue;
      if (cupBars.some(c => c.high > resistance + buffer)) continue;
      const handleCandles = bars.slice(right.index + 1, observedIndex + 1);
      if (handleCandles.some(c => c.low < handle.price || c.close > resistance + buffer)) continue;
      const preceding = turns.filter(p => p.index + 2 < left.index);
      const prior = reversalPriorTrend(bars, preceding, 1, buffer);
      if (prior.status !== 'supported') continue;
      const advance = left.price - Math.min(...prior.lows.map(p => p.price)), cupRetracement = (left.price - bottom.price) / advance;
      if (!(advance > 0 && cupRetracement <= 2 / 3)) continue;
      const observedAt = nextCandleTime(bars[observedIndex].time, market.interval);
      const patternId = createHash('sha256').update(`${market.symbol}:${market.interval}:cup:${bars[left.index].time}:${bottom.time}:${bars[right.index].time}`).digest('hex').slice(0, 18);
      const cupMeanVolume = cupBars.every(c => c.volume > 0) ? mean(cupBars.map(c => c.volume)) : undefined;
      const meanVolume = handleCandles.every(c => c.volume > 0) ? mean(handleCandles.map(c => c.volume)) : undefined;
      // The bowl outline visits actual candle lows, without fitting a curve
      // through invented coordinates. Keep at most 20 intermediate samples.
      const sampled = new Set<number>([bottomIndex]);
      for (let i = left.index + 1; i < right.index; i += Math.ceil(span / 18)) sampled.add(i);
      const bowl = [...sampled].sort((a, b) => a - b).map(i => ({ time: bars[i].time, price: bars[i].low }));
      const points = [point(left), ...bowl, point(right), point(handle), { time: bars[observedIndex].time, price: bars[observedIndex].close }];
      const names = points.map(p => p.time === bars[left.index].time ? '左沿' : p.time === bottom.time ? '杯底' : p.time === bars[right.index].time ? '右沿' : p.time === bars[handle.index].time ? '柄底' : '');
      formations.push({ observedIndex, rightIndex: right.index, points, names, g: {
        patternId, part: 'shape', observedAt, leftRim: point(left), bottom, rightRim: point(right), handleLow: point(handle), resistance, height,
        formationScale: { atr: scale, period: 14, closedAt: observedAt },
        cup: { bars: span, floorBars, minimumFloorBars, floorCeiling, rimDifference },
        priorTrend: { ...prior, advance, retracement: cupRetracement },
        handle: { bars: handleBars, retracement, cupMeanVolume, meanVolume, volumeRatioToCup: cupMeanVolume && meanVolume !== undefined ? meanVolume / cupMeanVolume : undefined },
        invalidation: { buffer, handleFloor: right.price - height / 3, maxHandleBars, expiresAt: shiftCandleTime(bars[right.index].time, market.interval, (maxHandleBars + 1)), reclaimCloses: 2, retentionBars: 80 },
      } });
    }
  }
  // Freeze before checking future survival. A failed handle cannot be
  // replaced by a later low/right rim around the same original cup bottom.
  const frozen: Formation[] = [], keys = new Set<string>();
  for (const f of formations.sort((a, b) => a.observedIndex - b.observedIndex || b.g.cup.bars - a.g.cup.bars)) {
    const key = `${f.g.leftRim.time}:${f.g.bottom.time}`;
    if (keys.has(key)) continue;
    keys.add(key); frozen.push(f);
  }
  const survivors: { structures: ChartStructure[]; latest: number; score: number }[] = [];
  for (const { g, observedIndex, rightIndex, points, names } of frozen) {
    let invalid = false, brokenIndex = -1, reclaim = 0;
    for (let n = observedIndex + 1; n < bars.length; n++) {
      const c = bars[n], buffer = g.invalidation.buffer;
      if (!g.breakout) {
        if (n - rightIndex > g.invalidation.maxHandleBars || c.low < g.invalidation.handleFloor) { invalid = true; break; }
        if (c.close <= g.resistance + buffer) continue;
        const v = reversalVolume(bars, n), target = g.resistance + g.height;
        g.breakout = { point: { time: c.time, price: c.close }, closedAt: nextCandleTime(c.time, market.interval), direction: 'up', boundary: g.resistance,
          ...(Number.isFinite(target) && target > 0 ? { target } : {}),
          volume: { baselineBars: v.baselineBars, baselineMean: v.baselineMean, actual: c.volume, ratio: v.ratio, expanded: v.expanded } };
        brokenIndex = n;
      } else {
        reclaim = c.close < g.resistance - buffer ? reclaim + 1 : 0;
        if (reclaim >= g.invalidation.reclaimCloses || c.close < g.handleLow.price - buffer || n - brokenIndex > g.invalidation.retentionBars) { invalid = true; break; }
        if (g.breakout.target !== undefined && g.breakout.reachedAt === undefined && c.high >= g.breakout.target) g.breakout.reachedAt = nextCandleTime(c.time, market.interval);
      }
    }
    if (invalid) continue;
    const b = g.breakout, stage = b?.reachedAt ? '测算已触及 · 历史结构' : b ? '上破价格确认' : '价格候选 · 待上破';
    const factors = [
      `杯柄局部价格结构；左沿${fmt(g.leftRim.price)}、杯底${fmt(g.bottom.price)}、右沿${fmt(g.rightRim.price)}、柄底${fmt(g.handleLow.price)}；较高沿阻力${fmt(g.resistance)}`,
      `杯跨度${g.cup.bars}根；底部1/4高度内最长连续${g.cup.floorBars}根，达到本地${g.cup.minimumFloorBars}根U形筛选；沿差${fmt(g.cup.rimDifference)}，杯右侧高度${fmt(g.height)}`,
      `左沿前两高点${g.priorTrend.highs.map(p => fmt(p.price)).join('→')}、两低点${g.priorTrend.lows.map(p => fmt(p.price)).join('→')}均抬升；杯深/该段前涨幅=${g.priorTrend.retracement.toFixed(3)}，不超过2/3`,
      `柄形成${g.handle.bars}根，柄回撤/杯右侧涨幅=${g.handle.retracement.toFixed(3)}，不超过1/3；柄量/杯量=${g.handle.volumeRatioToCup?.toFixed(3) ?? '未知'}，仅作实际描述`,
      `首次可观测${new Date(g.observedAt * 1000).toISOString()}，ATR(14)=${fmt(g.formationScale.atr)}和边界冻结，后续不回拟`,
      b ? `后续收盘上破较高杯沿及缓冲；突破量/此前20根均量=${b.volume.ratio?.toFixed(3) ?? '未知'}，${b.volume.expanded ? '达到' : '未达到或无法判断'}本地1.5倍量扩张条件；只确认价格突破` : '尚无后续收盘上破较高杯沿及缓冲，保持价格候选，不输出目标',
      b?.target !== undefined ? `测算=${fmt(b.boundary)}+(${fmt(g.rightRim.price)}−${fmt(g.bottom.price)})=${fmt(b.target)}；${b.reachedAt ? '后续已触及，保留历史观察' : '几何参考，非必达价'}` : '候选没有测算目标',
    ];
    const invalidation = `候选至右沿后${g.invalidation.maxHandleBars}根到期，影线低于冻结最大柄回撤边界${fmt(g.invalidation.handleFloor)}撤下；突破后连续2根收盘低于阻力减缓冲${fmt(g.resistance - g.invalidation.buffer)}、单根收盘低于原柄底减缓冲${fmt(g.handleLow.price - g.invalidation.buffer)}或超过80根撤下。突破当根同时越过最大柄回撤边界时亦撤下，不猜同根先后。目标触及仅从突破下一根开始观察。`;
    const structures = (['shape', 'rim'] as const).map(part => {
      const id = `${g.patternId}:${part}`, vertices = part === 'shape' ? points : [{ time: g.leftRim.time, price: g.resistance }, { time: b?.point.time ?? bars.at(-1)!.time, price: g.resistance }];
      return { id, kind: 'cup-handle', type: part === 'shape' ? 'path' : 'trend', points: vertices,
        ...(part === 'shape' ? { pointLabels: names } : {}), label: `${part === 'shape' ? '杯柄轮廓' : '杯柄阻力'} · ${stage}`, color: '#209d82',
        confirmedAt: b?.closedAt ?? g.observedAt, status: b ? 'confirmed' : 'tentative', score: 0,
        evidenceIds: vertices.map((_, i) => `structure:${id}:${i}`), explanation: factors.join('；'),
        basis: { method: '图表形态学', convention: cupHandleConvention, factors, invalidation }, cupHandle: { ...structuredClone(g), part } } satisfies ChartStructure;
    });
    survivors.push({ structures, latest: g.observedAt, score: b && !b.reachedAt && b.volume.expanded && bars.length - 1 - brokenIndex <= 12 ? 2 : 0 });
  }
  const recent = survivors.sort((a, b) => a.latest - b.latest).slice(-2);
  return { structures: recent.flatMap(p => p.structures), score: recent.findLast(p => p.score)?.score ?? 0,
    evidence: recent.length ? recent.map(p => p.structures[0].explanation) : ['当前连续已收盘样本没有同时满足局部前涨势、圆钝杯底、较浅柄部及存续条件的正向杯柄价格候选。'],
    limitations: ['当前仅支持正向杯柄的局部价格扫描；24–120根杯宽、连续底部驻留、柄时长、ATR容差及量阈值是Coink本地口径，不冒充教科书月/周持续时间或完整视觉识别。倒杯柄由独立扫描器使用右沿与柄高口径处理。', '候选不输出目标；收盘越过较高杯沿只确认价格突破。突破量独立观察，零量/缺失量未知；前涨势是局部已确认高低点条件，不能保证趋势延续。目标按杯右侧高度测算，非必达价。'] };
}
