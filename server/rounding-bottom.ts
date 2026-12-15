import { nextCandleTime, shiftCandleTime } from '../shared/market-intervals.ts';
import { createHash } from 'node:crypto';
import type { ChartPoint, ChartStructure, RoundingBottomGeometry } from '../shared/chart.ts';
import type { Candle, MarketData } from '../shared/types.ts';
import { atr } from '../shared/indicators.ts';
import { closedContinuousBars, findPivots } from './market-geometry.ts';
import { pivotPoint, reversalPriorTrend, reversalVolume } from './pattern-observation.ts';
import type { PatternResult } from './pattern-analysis.ts';

// Reference: https://chartschool.stockcharts.com/table-of-contents/chart-analysis/chart-patterns/rounding-bottom
// Local price subset: decline, broad low and recovery after an established
// downtrend. Bar counts do not stand in for textbook weeks/months. There is
// no handle requirement and no invented universal measured target.
export const roundingBottomConvention = '连续已收盘K线；起点为左右各2根确认的反应高点，其前已确认两高两低均下降，起点高价也须低于前一确认高点，底部须低于这两个前低及冻结0.1ATR缓冲。起点至首次收盘恢复形成24–120根局部结构，实际最低点位于中间1/3；高度至少1.5ATR(14)，底部1/4高度内连续驻留至少结构根数30%，恢复收盘达到起点至最低点高度90%，恢复段单根收盘抬升不得超过全高1/4以排除局部过急恢复。以上为本地圆钝U形筛选，不是完整视觉识别或教科书周线长期底部。此前收盘不得已上破起点高价，首次通过全部条件即冻结起点、底、恢复点、ATR与缓冲；不需要柄。随后收盘上破起点反应高价加缓冲才确认价格突破，不追认之前穿越。形成量的前1/3、实际底部驻留段、后1/3分别比较，突破量另比此前20根均量；零量或缺失量未知。未设统一目标价。';
const meanVolume = (bars: Candle[]) => bars.length && bars.every(c => c.volume > 0) ? bars.reduce((sum, c) => sum + c.volume, 0) / bars.length : undefined;
const fmt = (value: number) => Number(value.toPrecision(10)).toString();

export function roundingBottomPatterns(market: MarketData): PatternResult {
  const bars = closedContinuousBars(market), scales = atr(bars);
  const pivots = findPivots(bars), ambiguous = new Set(pivots.filter((p, i) => pivots[i + 1]?.index === p.index).map(p => p.index));
  const turns = pivots.filter(p => !ambiguous.has(p.index));
  type Formation = { g: RoundingBottomGeometry; observedIndex: number; points: ChartPoint[]; names: string[] };
  const formations: Formation[] = [];
  for (const left of turns.filter(p => p.kind === 'high')) {
    const preceding = turns.filter(p => p.index + 2 < left.index);
    // Evaluate prefixes in time order. Once formed, this start cannot be
    // reused with a later low/recovery just because its first candidate fails.
    for (let n = left.index + 24; n < bars.length && n - left.index <= 120; n++) {
      const scale = scales[n];
      if (!(scale !== null && scale > 0)) continue;
      const buffer = scale * .1, prior = reversalPriorTrend(bars, preceding, -1, buffer);
      if (prior.status !== 'supported') continue;
      if (left.price >= prior.highs.at(-1)!.price - buffer) continue;
      const bowlBars = bars.slice(left.index, n + 1), span = n - left.index;
      const bottomIndex = left.index + bowlBars.reduce((best, c, i) => c.low < bowlBars[best].low ? i : best, 0);
      if (bottomIndex - left.index < span / 3 || n - bottomIndex < span / 3) continue;
      const bottom = { time: bars[bottomIndex].time, price: bars[bottomIndex].low }, height = left.price - bottom.price;
      if (height < scale * 1.5 || bottom.price >= Math.min(...prior.lows.map(p => p.price)) - buffer) continue;
      const recoveryFraction = (bars[n].close - bottom.price) / height;
      if (recoveryFraction < .9 || bars[n].close > left.price + buffer) continue;
      const largestAdvanceStep = Math.max(...bars.slice(bottomIndex + 1, n + 1).map((c, i) => c.close - bars[bottomIndex + i].close));
      const maximumAdvanceStep = height * .25;
      if (largestAdvanceStep > maximumAdvanceStep) continue;
      // Do not discover a base only after a previously observable breakout.
      if (bowlBars.slice(1, -1).some(c => c.close > left.price)) continue;
      const floorCeiling = bottom.price + height * .25, minimumFloorBars = Math.ceil(bowlBars.length * .3);
      let run = 0, floorBars = 0, floorEnd = left.index;
      for (let j = left.index; j <= n; j++) {
        run = bars[j].low <= floorCeiling ? run + 1 : 0;
        if (run > floorBars) { floorBars = run; floorEnd = j; }
      }
      if (floorBars < minimumFloorBars) continue;
      const floorStart = floorEnd - floorBars + 1, count = Math.floor(bowlBars.length / 3);
      const declineMean = meanVolume(bowlBars.slice(0, count)), advanceMean = meanVolume(bowlBars.slice(-count));
      const floorMean = meanVolume(bars.slice(floorStart, floorEnd + 1));
      const observedAt = nextCandleTime(bars[n].time, market.interval), maxWaitBars = Math.min(40, Math.ceil(span / 2));
      const leftHigh = pivotPoint(bars, left), recovery = { time: bars[n].time, price: bars[n].close };
      const patternId = createHash('sha256').update(`${market.symbol}:${market.interval}:rounding-bottom:${leftHigh.time}:${bottom.time}`).digest('hex').slice(0, 18);
      const sampled = new Set<number>([bottomIndex]);
      for (let j = left.index + 1; j < n; j += Math.ceil(span / 18)) sampled.add(j);
      const points = [leftHigh, ...[...sampled].sort((a, b) => a - b).map(j => ({ time: bars[j].time, price: bars[j].low })), recovery];
      const names = points.map(p => p.time === leftHigh.time ? '起跌高点' : p.time === bottom.time ? '最低点' : p.time === recovery.time ? '恢复收盘' : '');
      formations.push({ observedIndex: n, points, names, g: {
        patternId, part: 'shape', observedAt, leftHigh, bottom, recovery, resistance: left.price, height,
        formationScale: { atr: scale, period: 14, closedAt: observedAt }, priorTrend: prior,
        bowl: { bars: span, declineBars: bottomIndex - left.index, advanceBars: n - bottomIndex, floorBars, minimumFloorBars, floorCeiling, floorFrom: bars[floorStart].time, floorTo: bars[floorEnd].time, recoveryFraction, largestAdvanceStep, maximumAdvanceStep },
        formationVolume: { declineMean, floorMean, advanceMean, floorToDecline: declineMean && floorMean !== undefined ? floorMean / declineMean : undefined, advanceToFloor: floorMean && advanceMean !== undefined ? advanceMean / floorMean : undefined },
        invalidation: { buffer, bottomFloor: bottom.price - buffer, maxWaitBars, expiresAt: shiftCandleTime(observedAt, market.interval, maxWaitBars), reclaimCloses: 2, retentionBars: 80 },
      } });
      break;
    }
  }
  // Same low may satisfy nested starts. Freeze its earliest formation before
  // future survival, so a failed bowl cannot return at a later recovery.
  const frozen: Formation[] = [], known = new Set<number>();
  for (const f of formations.sort((a, b) => a.observedIndex - b.observedIndex || b.g.bowl.bars - a.g.bowl.bars)) {
    if (known.has(f.g.bottom.time)) continue;
    known.add(f.g.bottom.time); frozen.push(f);
  }
  const survivors: { structures: ChartStructure[]; latest: number; score: number }[] = [];
  for (const { g, observedIndex, points, names } of frozen) {
    let invalid = false, brokenIndex = -1, reclaim = 0;
    for (let n = observedIndex + 1; n < bars.length; n++) {
      const c = bars[n], buffer = g.invalidation.buffer;
      if (c.low < g.invalidation.bottomFloor) { invalid = true; break; }
      if (!g.breakout) {
        if (n - observedIndex > g.invalidation.maxWaitBars) { invalid = true; break; }
        if (c.close <= g.resistance + buffer) continue;
        const v = reversalVolume(bars, n);
        g.breakout = { point: { time: c.time, price: c.close }, closedAt: nextCandleTime(c.time, market.interval), direction: 'up', boundary: g.resistance,
          volume: { baselineBars: v.baselineBars, baselineMean: v.baselineMean, actual: c.volume, ratio: v.ratio, expanded: v.expanded } };
        brokenIndex = n;
      } else {
        reclaim = c.close < g.resistance - buffer ? reclaim + 1 : 0;
        if (reclaim >= g.invalidation.reclaimCloses || n - brokenIndex > g.invalidation.retentionBars) { invalid = true; break; }
      }
    }
    if (invalid) continue;
    const b = g.breakout, stage = b ? '上破价格确认' : '局部价格候选 · 待上破';
    const factors = [
      `圆弧底局部价格筛选；起跌前反应高点${fmt(g.leftHigh.price)}、实际最低点${fmt(g.bottom.price)}、首次恢复收盘${fmt(g.recovery.price)}，阻力固定取起点高价${fmt(g.resistance)}，不需要柄`,
      `前序已确认两高${g.priorTrend.highs.map(p => fmt(p.price)).join('→')}、两低${g.priorTrend.lows.map(p => fmt(p.price)).join('→')}均下降，最低点低于两前低；不沿用杯柄前涨势`,
      `局部跨度${g.bowl.bars}根，下行${g.bowl.declineBars}根、恢复${g.bowl.advanceBars}根；恢复高度${(g.bowl.recoveryFraction * 100).toFixed(1)}%；底部1/4高度内连续${g.bowl.floorBars}根，至少${g.bowl.minimumFloorBars}根，仅为本地圆钝度条件`,
      `恢复段最大单根收盘抬升${fmt(g.bowl.largestAdvanceStep)}，不超过高度1/4=${fmt(g.bowl.maximumAdvanceStep)}，用于排除局部过急恢复，不是通用教科书阈值`,
      `底部段均量/前1/3均量=${g.formationVolume.floorToDecline?.toFixed(3) ?? '未知'}；后1/3均量/底部段均量=${g.formationVolume.advanceToFloor?.toFixed(3) ?? '未知'}，只描述实际形成量，不保证理想量形`,
      `首次可观测${new Date(g.observedAt * 1000).toISOString()}，冻结ATR(14)=${fmt(g.formationScale.atr)}、起点阻力及最低点，后续不回拟`,
      b ? `随后收盘${fmt(b.point.price)}上破起点阻力加缓冲；突破量/此前20根均量=${b.volume.ratio?.toFixed(3) ?? '未知'}，${b.volume.expanded ? '达到' : '未达到或无法判断'}本地1.5倍量扩张条件，只确认价格突破` : '尚无随后收盘上破起点阻力加缓冲，保持中性候选',
      '周线长期反转背景未由局部根数替代；不输出统一几何目标价，不能据此确认趋势反转',
    ];
    const invalidation = `候选在首次可观测后${g.invalidation.maxWaitBars}根到期；任何随后影线低于冻结底部边界${fmt(g.invalidation.bottomFloor)}撤下。突破当根同时跌破该边界亦撤下，不猜同根先后；突破后连续2根收盘低于阻力减缓冲${fmt(g.resistance - g.invalidation.buffer)}或超过80根撤下。这些为本地观察存续规则。`;
    const structures = (['shape', 'resistance'] as const).map(part => {
      const id = `${g.patternId}:${part}`, vertices = part === 'shape' ? points : [{ time: g.leftHigh.time, price: g.resistance }, { time: b?.point.time ?? bars.at(-1)!.time, price: g.resistance }];
      return { id, kind: 'rounding-bottom', type: part === 'shape' ? 'path' : 'trend', points: vertices,
        ...(part === 'shape' ? { pointLabels: names } : {}), label: `圆弧底${part === 'shape' ? '轮廓' : '起点阻力'} · ${stage}`, color: '#209d82',
        confirmedAt: b?.closedAt ?? g.observedAt, status: b ? 'confirmed' : 'tentative', score: 0,
        evidenceIds: vertices.map((_, i) => `structure:${id}:${i}`), explanation: factors.join('；'),
        basis: { method: '图表形态学', convention: roundingBottomConvention, factors, invalidation }, roundingBottom: { ...structuredClone(g), part } } satisfies ChartStructure;
    });
    survivors.push({ structures, latest: g.observedAt, score: b?.volume.expanded && bars.length - 1 - brokenIndex <= 12 ? 2 : 0 });
  }
  const recent = survivors.sort((a, b) => a.latest - b.latest).slice(-2);
  return { structures: recent.flatMap(p => p.structures), score: recent.findLast(p => p.score)?.score ?? 0,
    evidence: recent.length ? recent.map(p => p.structures[0].explanation) : ['当前连续已收盘样本没有同时满足局部前跌势、圆钝底部、收盘恢复及存续条件的圆弧底候选。'],
    limitations: ['圆弧底目前仅支持明确前跌势的局部U形价格子集，不包含所有长期盘整变体，不等于周线长期底部；24–120根、底部驻留30%、恢复90%、ATR缓冲和量阈值均为本地规则。', '收盘越过起跌前反应高点只确认价格突破；形成量与突破量独立且未知量不能当作通过。未输出统一目标价，不把几何突破或局部前跌势说成趋势反转完成。'] };
}
