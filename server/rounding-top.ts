import { nextCandleTime, shiftCandleTime } from '../shared/market-intervals.ts';
import { createHash } from 'node:crypto';
import type { ChartPoint, ChartStructure, RoundingTopGeometry } from '../shared/chart.ts';
import type { Candle, MarketData } from '../shared/types.ts';
import { atr } from '../shared/indicators.ts';
import { closedContinuousBars, findPivots } from './market-geometry.ts';
import { pivotPoint, reversalPriorTrend, reversalVolume } from './pattern-observation.ts';
import type { PatternResult } from './pattern-analysis.ts';

// Definitions: https://www.investopedia.com/terms/r/roundingtop.asp
// Support/closing breakdown and optional measured-height convention:
// https://www.cmelitegroup.com/knowledge-hub/rounding-top-pattern/
// Thresholds below select a local rounded-price subset, not a proprietary
// detector, complete visual recognition, or a textbook weeks/months duration.
export const roundingTopConvention = '连续已收盘K线；起点为左右各2根确认的反应低点，其前已确认两高两低均抬升，起点也须高于前一低点，最高点须高于两个前高及冻结0.1ATR缓冲。起点至首次收盘回落形成24–120根局部结构，实际最高点位于中间1/3，高度至少1.5ATR(14)；顶部1/4高度内须连续驻留至少结构根数30%，回落收盘达到全高90%，回落段单根收盘跌幅不超过全高1/4。以上是本地圆钝倒U筛选，不等同于完整视觉识别或教科书长期顶部。此前收盘不得已跌破起点低价；首次通过即冻结起点、顶、回落点、ATR及缓冲，不需柄。随后收盘跌破起点支撑减缓冲才确认价格突破。形成量的前1/3、实际顶部驻留段、后1/3分别比较，突破量另比此前20根均量；零量或缺失量未知。候选无目标，突破后选用支撑减圆顶完整高度的等幅参考，非正目标缺省；目标触及只从突破下一根观察，不承诺趋势反转或必达。';
const meanVolume = (bars: Candle[]) => bars.length && bars.every(c => c.volume > 0) ? bars.reduce((sum, c) => sum + c.volume, 0) / bars.length : undefined;
const fmt = (value: number) => Number(value.toPrecision(10)).toString();

export function roundingTopPatterns(market: MarketData): PatternResult {
  const bars = closedContinuousBars(market), scales = atr(bars);
  const pivots = findPivots(bars), ambiguous = new Set(pivots.filter((p, i) => pivots[i + 1]?.index === p.index).map(p => p.index));
  const turns = pivots.filter(p => !ambiguous.has(p.index));
  type Formation = { g: RoundingTopGeometry; observedIndex: number; points: ChartPoint[]; names: string[] };
  const formations: Formation[] = [];
  for (const left of turns.filter(p => p.kind === 'low')) {
    const preceding = turns.filter(p => p.index + 2 < left.index);
    for (let n = left.index + 24; n < bars.length && n - left.index <= 120; n++) {
      const scale = scales[n];
      if (!(scale !== null && scale > 0)) continue;
      const buffer = scale * .1, prior = reversalPriorTrend(bars, preceding, 1, buffer);
      if (prior.status !== 'supported' || left.price <= prior.lows.at(-1)!.price + buffer) continue;
      const domeBars = bars.slice(left.index, n + 1), span = n - left.index;
      const topIndex = left.index + domeBars.reduce((best, c, i) => c.high > domeBars[best].high ? i : best, 0);
      if (topIndex - left.index < span / 3 || n - topIndex < span / 3) continue;
      const top = { time: bars[topIndex].time, price: bars[topIndex].high }, height = top.price - left.price;
      if (height < scale * 1.5 || top.price <= Math.max(...prior.highs.map(p => p.price)) + buffer) continue;
      const returnFraction = (top.price - bars[n].close) / height;
      if (returnFraction < .9 || bars[n].close < left.price - buffer) continue;
      const largestDeclineStep = Math.max(...bars.slice(topIndex + 1, n + 1).map((c, i) => bars[topIndex + i].close - c.close));
      const maximumDeclineStep = height * .25;
      if (largestDeclineStep > maximumDeclineStep || domeBars.slice(1, -1).some(c => c.close < left.price)) continue;
      const crestFloor = top.price - height * .25, minimumCrestBars = Math.ceil(domeBars.length * .3);
      let run = 0, crestBars = 0, crestEnd = left.index;
      for (let j = left.index; j <= n; j++) {
        run = bars[j].high >= crestFloor ? run + 1 : 0;
        if (run > crestBars) { crestBars = run; crestEnd = j; }
      }
      if (crestBars < minimumCrestBars) continue;
      const crestStart = crestEnd - crestBars + 1, count = Math.floor(domeBars.length / 3);
      const advanceMean = meanVolume(domeBars.slice(0, count)), declineMean = meanVolume(domeBars.slice(-count));
      const crestMean = meanVolume(bars.slice(crestStart, crestEnd + 1));
      const observedAt = nextCandleTime(bars[n].time, market.interval), maxWaitBars = Math.min(40, Math.ceil(span / 2));
      const leftLow = pivotPoint(bars, left), rollover = { time: bars[n].time, price: bars[n].close };
      const patternId = createHash('sha256').update(`${market.symbol}:${market.interval}:rounding-top:${leftLow.time}:${top.time}`).digest('hex').slice(0, 18);
      const sampled = new Set<number>([topIndex]);
      for (let j = left.index + 1; j < n; j += Math.ceil(span / 18)) sampled.add(j);
      const points = [leftLow, ...[...sampled].sort((a, b) => a - b).map(j => ({ time: bars[j].time, price: bars[j].high })), rollover];
      const names = points.map(p => p.time === leftLow.time ? '起涨低点' : p.time === top.time ? '最高点' : p.time === rollover.time ? '回落收盘' : '');
      formations.push({ observedIndex: n, points, names, g: {
        patternId, part: 'shape', observedAt, leftLow, top, rollover, support: left.price, height,
        formationScale: { atr: scale, period: 14, closedAt: observedAt }, priorTrend: prior,
        dome: { bars: span, advanceBars: topIndex - left.index, declineBars: n - topIndex, crestBars, minimumCrestBars, crestFloor, crestFrom: bars[crestStart].time, crestTo: bars[crestEnd].time, returnFraction, largestDeclineStep, maximumDeclineStep },
        formationVolume: { advanceMean, crestMean, declineMean, crestToAdvance: advanceMean && crestMean !== undefined ? crestMean / advanceMean : undefined, declineToCrest: crestMean && declineMean !== undefined ? declineMean / crestMean : undefined },
        invalidation: { buffer, topCeiling: top.price + buffer, maxWaitBars, expiresAt: shiftCandleTime(observedAt, market.interval, maxWaitBars), reclaimCloses: 2, retentionBars: 80 },
      } });
      // Freeze this origin before observing future survival. A failed first
      // dome is not replaced by a later peak or rollover at the same origin.
      break;
    }
  }
  const frozen: Formation[] = [], known = new Set<number>();
  for (const f of formations.sort((a, b) => a.observedIndex - b.observedIndex || b.g.dome.bars - a.g.dome.bars)) {
    if (known.has(f.g.top.time)) continue;
    known.add(f.g.top.time); frozen.push(f);
  }
  const survivors: { structures: ChartStructure[]; latest: number; score: number }[] = [];
  for (const { g, observedIndex, points, names } of frozen) {
    let invalid = false, brokenIndex = -1, reclaim = 0;
    for (let n = observedIndex + 1; n < bars.length; n++) {
      const c = bars[n], buffer = g.invalidation.buffer;
      if (c.high > g.invalidation.topCeiling) { invalid = true; break; }
      if (!g.breakout) {
        if (n - observedIndex > g.invalidation.maxWaitBars) { invalid = true; break; }
        if (c.close >= g.support - buffer) continue;
        const v = reversalVolume(bars, n), target = g.support - g.height;
        g.breakout = { point: { time: c.time, price: c.close }, closedAt: nextCandleTime(c.time, market.interval), direction: 'down', boundary: g.support,
          ...(Number.isFinite(target) && target > 0 ? { target } : {}),
          volume: { baselineBars: v.baselineBars, baselineMean: v.baselineMean, actual: c.volume, ratio: v.ratio, expanded: v.expanded } };
        brokenIndex = n;
      } else {
        reclaim = c.close > g.support + buffer ? reclaim + 1 : 0;
        if (reclaim >= g.invalidation.reclaimCloses || n - brokenIndex > g.invalidation.retentionBars) { invalid = true; break; }
        if (g.breakout.target !== undefined && g.breakout.reachedAt === undefined && c.low <= g.breakout.target) g.breakout.reachedAt = nextCandleTime(c.time, market.interval);
      }
    }
    if (invalid) continue;
    const b = g.breakout, stage = b?.reachedAt ? '等幅参考已触及 · 历史结构' : b ? '下破价格确认' : '局部价格候选 · 待下破';
    const factors = [
      `圆弧顶局部价格筛选；起涨反应低点${fmt(g.leftLow.price)}、实际最高点${fmt(g.top.price)}、首次回落收盘${fmt(g.rollover.price)}；支撑固定取起点低价${fmt(g.support)}，不需要柄`,
      `前序已确认两高${g.priorTrend.highs.map(p => fmt(p.price)).join('→')}、两低${g.priorTrend.lows.map(p => fmt(p.price)).join('→')}均抬升；起点仍为更高低点，顶部高于两前高`,
      `局部跨度${g.dome.bars}根，上行${g.dome.advanceBars}根、回落${g.dome.declineBars}根；回落高度${(g.dome.returnFraction * 100).toFixed(1)}%；顶部1/4高度内连续${g.dome.crestBars}根，至少${g.dome.minimumCrestBars}根，仅为本地圆钝度筛选`,
      `回落段最大单根收盘跌幅${fmt(g.dome.largestDeclineStep)}，不超过高度1/4=${fmt(g.dome.maximumDeclineStep)}，为排除局部过急回落的本地条件`,
      `顶部段均量/前1/3均量=${g.formationVolume.crestToAdvance?.toFixed(3) ?? '未知'}；后1/3均量/顶部段均量=${g.formationVolume.declineToCrest?.toFixed(3) ?? '未知'}，只描述实际量能，不保证理想量形`,
      `首次可观测${new Date(g.observedAt * 1000).toISOString()}，冻结ATR(14)=${fmt(g.formationScale.atr)}、起点支撑和顶部，后续不回拟`,
      b ? `随后收盘${fmt(b.point.price)}下破支撑减缓冲；突破量/此前20根均量=${b.volume.ratio?.toFixed(3) ?? '未知'}，${b.volume.expanded ? '达到' : '未达到或无法判断'}本地1.5倍量扩张条件，只确认价格突破` : '尚无随后收盘下破起点支撑减缓冲，保持中性候选',
      b?.target !== undefined ? `选用等幅参考=${fmt(g.support)}−(${fmt(g.top.price)}−${fmt(g.leftLow.price)})=${fmt(b.target)}；${b.reachedAt ? '随后已触及，仅为历史观察' : '规划参考，非必达价'}` : b ? '等幅计算不为正价，未输出目标' : '突破前没有测算目标',
      '局部根数不替代教科书长期顶部背景；收盘跌破也不能证明趋势已反转',
    ];
    const invalidation = `候选在首次可观测后${g.invalidation.maxWaitBars}根到期；任何随后影线高于冻结顶部边界${fmt(g.invalidation.topCeiling)}撤下。突破当根同时越过该顶部边界亦撤下，不猜同根先后。突破后连续2根收盘高于支撑加缓冲${fmt(g.support + g.invalidation.buffer)}或超过80根撤下；目标触及仅从突破下一根观察。这些为本地存续条件，不是通用止损。`;
    const structures = (['shape', 'support'] as const).map(part => {
      const id = `${g.patternId}:${part}`, vertices = part === 'shape' ? points : [{ time: g.leftLow.time, price: g.support }, { time: b?.point.time ?? bars.at(-1)!.time, price: g.support }];
      return { id, kind: 'rounding-top', type: part === 'shape' ? 'path' : 'trend', points: vertices,
        ...(part === 'shape' ? { pointLabels: names } : {}), label: `圆弧顶${part === 'shape' ? '轮廓' : '起点支撑'} · ${stage}`, color: '#d95868',
        confirmedAt: b?.closedAt ?? g.observedAt, status: b ? 'confirmed' : 'tentative', score: 0,
        evidenceIds: vertices.map((_, i) => `structure:${id}:${i}`), explanation: factors.join('；'),
        basis: { method: '图表形态学', convention: roundingTopConvention, factors, invalidation }, roundingTop: { ...structuredClone(g), part } } satisfies ChartStructure;
    });
    survivors.push({ structures, latest: g.observedAt, score: b && !b.reachedAt && b.volume.expanded && bars.length - 1 - brokenIndex <= 12 ? -2 : 0 });
  }
  const recent = survivors.sort((a, b) => a.latest - b.latest).slice(-2);
  return { structures: recent.flatMap(p => p.structures), score: recent.findLast(p => p.score)?.score ?? 0,
    evidence: recent.length ? recent.map(p => p.structures[0].explanation) : ['当前连续已收盘样本没有同时满足局部前涨势、圆钝顶部、收盘回落及存续条件的圆弧顶候选。'],
    limitations: ['圆弧顶仅支持明确前涨势的局部倒U价格子集，不包含全部长期盘整变体，不等同于教科书长期顶部。24–120根、顶部驻留30%、回落90%、急速过滤、ATR缓冲和量阈值均为本地规则。', '形成量与突破量独立观察，未知量不能当作通过。收盘跌破只确认价格条件；突破后选用支撑减完整高度的等幅规划参考，非普遍保证，非正目标缺省；触及记录仅从下一根观察，已经触及的参考不作新目标。'] };
}
