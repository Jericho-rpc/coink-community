import { nextCandleTime, shiftCandleTime } from '../shared/market-intervals.ts';
import { createHash } from 'node:crypto';
import type { ChartPoint, ChartStructure, InvertedCupHandleGeometry } from '../shared/chart.ts';
import type { Candle, MarketData } from '../shared/types.ts';
import { atr } from '../shared/indicators.ts';
import { closedContinuousBars, findPivots } from './market-geometry.ts';
import { reversalVolume } from './pattern-observation.ts';
import type { PatternResult } from './pattern-analysis.ts';

// Identification and handle-height measurement: https://thepatternsite.com/icup.html
// In particular, the closing boundary is the RIGHT rim. The measured height
// is the HANDLE, not the whole dome; prior direction is not a prerequisite.
export const invertedCupHandleConvention = '连续已收盘K线；左右杯沿为左右各2根确认的低点，局部杯宽24–120根，实际最高点在杯宽中间1/3，杯顶至右沿高度至少1.5ATR(14)，沿差不超过该高度20%。顶部1/4高度内连续驻留至少杯区间根数30%，为Coink局部圆钝倒U筛选，不冒充完整视觉识别或月/周时长。右沿后至少4根才观察柄，最长为杯宽1/2与30根较小者；柄须实际回升超过冻结0.1ATR缓冲，不能越过杯顶。柄回升30%–60%为资料中的常见区间，仅描述，不是硬门槛，也不强制前涨势或前跌势。首个合格右杯沿固定，不换后来的沿使失效结构复活；杯几何和ATR首见冻结，未突破柄部持续累计真实已收盘最高点，列明观察截至时间。只有首次可观测之后收盘跌破右沿低价减缓冲才确认价格突破；候选无目标，突破时冻结最终柄高，测算=右沿低价−(柄最高价−右沿低价)，非正价缺省；不套整杯高度。目标触及从突破下一根开始观察。柄量/杯量描述实际均量，不含突破当根；柄最高价包含确认跌破当根的高价，因为该高价在收盘时已可观测。突破量独立比较此前20根均量，1.5倍为本地阈值，零量/缺失量未知。';
const meanVolume = (bars: Candle[]) => bars.length && bars.every(c => c.volume > 0) ? bars.reduce((sum, c) => sum + c.volume, 0) / bars.length : undefined;
const fmt = (value: number) => Number(value.toPrecision(10)).toString();

export function invertedCupHandlePatterns(market: MarketData): PatternResult {
  const bars = closedContinuousBars(market), scales = atr(bars);
  const pivots = findPivots(bars), ambiguous = new Set(pivots.filter((p, i) => pivots[i + 1]?.index === p.index).map(p => p.index));
  const lows = pivots.filter(p => !ambiguous.has(p.index) && p.kind === 'low');
  type Cup = { left: number; right: number; topIndex: number; cup: InvertedCupHandleGeometry['cup']; height: number };
  const cups: Cup[] = [], origins = new Set<string>();
  // Commit the first geometrically valid cup BEFORE observing its handle.
  // A subsequent lower rim cannot rewrite a cup which already broke down.
  for (const right of lows) for (const left of lows) {
    const span = right.index - left.index;
    if (span < 24 || span > 120) continue;
    const cupBars = bars.slice(left.index, right.index + 1);
    const topIndex = left.index + cupBars.reduce((best, c, i) => c.high > cupBars[best].high ? i : best, 0);
    if (topIndex - left.index < span / 3 || right.index - topIndex < span / 3) continue;
    const height = bars[topIndex].high - right.price, rimDifference = Math.abs(left.price - right.price);
    if (!(height > 0) || rimDifference > height * .2) continue;
    const crestFloor = bars[topIndex].high - height * .25, minimumCrestBars = Math.ceil(cupBars.length * .3);
    let run = 0, crestBars = 0;
    for (const c of cupBars) { run = c.high >= crestFloor ? run + 1 : 0; crestBars = Math.max(crestBars, run); }
    if (crestBars < minimumCrestBars) continue;
    const key = `${left.index}:${topIndex}`;
    if (origins.has(key)) continue;
    origins.add(key);
    cups.push({ left: left.index, right: right.index, topIndex, height, cup: { bars: span, crestBars, minimumCrestBars, crestFloor, rimDifference } });
  }
  const survivors: { structures: ChartStructure[]; latest: number; score: number }[] = [];
  for (const cup of cups) {
    const firstIndex = cup.right + 4, scale = scales[firstIndex];
    if (firstIndex >= bars.length || !(scale !== null && scale > 0) || cup.height < scale * 1.5) continue;
    const buffer = scale * .1, support = bars[cup.right].low, top = { time: bars[cup.topIndex].time, price: bars[cup.topIndex].high };
    const maxHandleBars = Math.min(30, Math.floor(cup.cup.bars / 2)), firstHandle = bars.slice(cup.right + 1, firstIndex + 1);
    if (firstHandle.some(c => c.high > top.price || c.close < support - buffer)) continue;
    let highIndex = cup.right + 1;
    for (let n = highIndex + 1; n <= firstIndex; n++) if (bars[n].high > bars[highIndex].high) highIndex = n;
    if (bars[highIndex].high <= support + buffer) continue;
    const observedAt = nextCandleTime(bars[firstIndex].time, market.interval);
    const patternId = createHash('sha256').update(`${market.symbol}:${market.interval}:inverted-cup:${bars[cup.left].time}:${top.time}:${bars[cup.right].time}`).digest('hex').slice(0, 18);
    const g: InvertedCupHandleGeometry = {
      patternId, part: 'shape', observedAt,
      leftRim: { time: bars[cup.left].time, price: bars[cup.left].low }, top,
      rightRim: { time: bars[cup.right].time, price: support }, support, height: cup.height,
      formationScale: { atr: scale, period: 14, closedAt: observedAt }, cup: cup.cup,
      handle: { high: { time: bars[highIndex].time, price: bars[highIndex].high }, height: 0, bars: 4, observedThrough: observedAt, retracement: 0, inCommonBand: false, volumeBars: 4, volumeObservedThrough: observedAt, cupMeanVolume: meanVolume(bars.slice(cup.left, cup.right + 1)) },
      invalidation: { buffer, cupCeiling: top.price, maxHandleBars, expiresAt: shiftCandleTime(bars[cup.right].time, market.interval, (maxHandleBars + 1)), reclaimCloses: 2, retentionBars: 80 },
    };
    let invalid = false, brokenIndex = -1, reclaim = 0, handleEnd = firstIndex;
    for (let n = firstIndex + 1; n < bars.length; n++) {
      const c = bars[n];
      if (c.high > top.price) { invalid = true; break; }
      if (!g.breakout) {
        if (n - cup.right > maxHandleBars) { invalid = true; break; }
        handleEnd = n;
        if (c.high > bars[highIndex].high) highIndex = n;
        if (c.close >= support - buffer) continue;
        const v = reversalVolume(bars, n), target = support - (bars[highIndex].high - support);
        g.breakout = { point: { time: c.time, price: c.close }, closedAt: nextCandleTime(c.time, market.interval), direction: 'down', boundary: support,
          ...(Number.isFinite(target) && target > 0 ? { target } : {}),
          volume: { baselineBars: v.baselineBars, baselineMean: v.baselineMean, actual: c.volume, ratio: v.ratio, expanded: v.expanded } };
        brokenIndex = n;
      } else {
        reclaim = c.close > support + buffer ? reclaim + 1 : 0;
        if (reclaim >= g.invalidation.reclaimCloses || c.close > bars[highIndex].high + buffer || n - brokenIndex > g.invalidation.retentionBars) { invalid = true; break; }
        if (g.breakout.target !== undefined && g.breakout.reachedAt === undefined && c.low <= g.breakout.target) g.breakout.reachedAt = nextCandleTime(c.time, market.interval);
      }
    }
    if (invalid) continue;
    const handleHigh = { time: bars[highIndex].time, price: bars[highIndex].high }, handleHeight = handleHigh.price - support;
    const handleRetracement = handleHeight / g.height;
    // Include the entire breakdown candle: its high is already observed by
    // the confirming close. It may enlarge the handle before confirmation.
    const volumeEnd = brokenIndex >= 0 ? brokenIndex - 1 : handleEnd;
    const handleBars = bars.slice(cup.right + 1, volumeEnd + 1), handleMean = meanVolume(handleBars);
    g.handle = { ...g.handle, high: handleHigh, height: handleHeight, bars: handleEnd - cup.right, observedThrough: nextCandleTime(bars[handleEnd].time, market.interval),
      retracement: handleRetracement, inCommonBand: handleRetracement >= .3 && handleRetracement <= .6,
      volumeBars: handleBars.length, volumeObservedThrough: nextCandleTime(bars[volumeEnd].time, market.interval),
      meanVolume: handleMean, volumeRatioToCup: g.handle.cupMeanVolume && handleMean !== undefined ? handleMean / g.handle.cupMeanVolume : undefined };
    const sampled = new Set<number>([cup.topIndex]);
    for (let n = cup.left + 1; n < cup.right; n += Math.ceil(cup.cup.bars / 18)) sampled.add(n);
    const points = [g.leftRim, ...[...sampled].sort((a, b) => a - b).map(n => ({ time: bars[n].time, price: bars[n].high })), g.rightRim, handleHigh,
      { time: bars[handleEnd].time, price: bars[handleEnd].close }];
    const names = points.map((p, i) => i === 0 ? '左沿' : i === points.length - 3 ? '右沿' : i === points.length - 2 ? '柄顶' : i === points.length - 1 ? g.breakout ? '跌破收盘' : '柄部收盘' : p.time === top.time ? '杯顶' : '');
    const b = g.breakout, stage = b?.reachedAt ? '柄高参考已触及 · 历史结构' : b ? '下破价格确认' : '价格候选 · 待下破';
    const factors = [
      `倒杯柄真实左沿${fmt(g.leftRim.price)}、杯顶${fmt(g.top.price)}、右沿${fmt(g.rightRim.price)}；确认支撑固定取右沿低价${fmt(g.support)}，不取较低沿或整杯中线`,
      `杯宽${g.cup.bars}根，顶部1/4高度内连续${g.cup.crestBars}根，最低${g.cup.minimumCrestBars}根；沿差${fmt(g.cup.rimDifference)}，杯顶至右沿高度${fmt(g.height)}，均为局部价格筛选`,
      `杯几何及ATR(14)=${fmt(scale)}在${new Date(observedAt * 1000).toISOString()}冻结；此前方向不作为硬条件，不据形态推断反转或延续`,
      `柄最高${fmt(handleHigh.price)}，柄高${fmt(handleHeight)}，回升全杯高度${(handleRetracement * 100).toFixed(1)}%；${g.handle.inCommonBand ? '位于' : '不在'}资料所述常见30%–60%区间，非必要门槛`,
      `柄最高点累计至${new Date(g.handle.observedThrough * 1000).toISOString()}，${g.handle.bars}根${b ? '，包含确认跌破当根的高价' : '，仍为形成中的柄部'}；未突破时最高点可随新的已收盘高点更新，突破后冻结`,
      `柄均量/杯均量=${g.handle.volumeRatioToCup?.toFixed(3) ?? '未知'}，柄均量取${g.handle.volumeBars}根${b ? '，不含突破当根' : '，截至当前已收盘样本'}；独立量能描述，不要求统一量形`,
      b ? `随后收盘${fmt(b.point.price)}跌破右沿减冻结缓冲；突破量/此前20根均量=${b.volume.ratio?.toFixed(3) ?? '未知'}，${b.volume.expanded ? '达到' : '未达到或无法判断'}本地1.5倍量阈值，只确认价格条件` : '尚未随后收盘跌破右沿支撑减缓冲，候选无目标',
      b?.target !== undefined ? `柄高测算=${fmt(g.support)}−(${fmt(handleHigh.price)}−${fmt(g.support)})=${fmt(b.target)}，${b.reachedAt ? '后续已触及，仅为历史观察' : '几何参考，非必达价'}；不用整杯高度` : b ? '柄高测算不为正价，未输出目标' : '尚未突破，不输出柄高测算目标',
    ];
    const invalidation = `候选至右沿后${maxHandleBars}根到期；任何随后影线越过杯顶${fmt(top.price)}撤下，突破当根亦同，不猜同根先后。突破后连续2根收盘回到右沿加缓冲${fmt(support + buffer)}、单根收盘高于冻结柄顶加缓冲${fmt(handleHigh.price + buffer)}或超过80根撤下；参考触及仅从下一根观察。以上为本地存续条件。`;
    const structures = (['shape', 'rim'] as const).map(part => {
      const id = `${patternId}:${part}`, vertices = part === 'shape' ? points : [{ time: g.rightRim.time, price: support }, { time: b?.point.time ?? bars.at(-1)!.time, price: support }];
      return { id, kind: 'inverted-cup-handle', type: part === 'shape' ? 'path' : 'trend', points: vertices,
        ...(part === 'shape' ? { pointLabels: names } : {}), label: `倒杯柄${part === 'shape' ? '轮廓' : '右沿支撑'} · ${stage}`, color: '#d95868',
        confirmedAt: b?.closedAt ?? observedAt, status: b ? 'confirmed' : 'tentative', score: 0,
        evidenceIds: vertices.map((_, i) => `structure:${id}:${i}`), explanation: factors.join('；'),
        basis: { method: '图表形态学', convention: invertedCupHandleConvention, factors, invalidation }, invertedCupHandle: { ...structuredClone(g), part } } satisfies ChartStructure;
    });
    survivors.push({ structures, latest: observedAt, score: b && !b.reachedAt && b.volume.expanded && bars.length - 1 - brokenIndex <= 12 ? -2 : 0 });
  }
  const recent = survivors.sort((a, b) => a.latest - b.latest).slice(-2);
  return { structures: recent.flatMap(p => p.structures), score: recent.findLast(p => p.score)?.score ?? 0,
    evidence: recent.length ? recent.map(p => p.structures[0].explanation) : ['当前连续已收盘样本未形成同时满足圆钝倒杯、近价双沿、右侧回升柄及存续条件的倒杯柄候选。'],
    limitations: ['倒杯柄采用右沿收盘跌破及柄高测算口径；不直接镜像正向杯柄规则，不用整杯高度。24–120根杯宽、顶部驻留、柄时长、ATR缓冲及量阈值为Coink本地口径，非完整视觉识别或教科书周/月持续时间。', '候选无目标；柄回升30%–60%仅常见范围描述，不作为必需条件。前趋势不作硬门槛，确认只表示价格突破，量能独立，不能保证反转、延续或测算必达。'] };
}
