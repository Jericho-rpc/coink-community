import { nextCandleTime } from '../shared/market-intervals.ts';
import {formatMarketEvidenceTime} from '../shared/market-time.ts';
import { createHash } from 'node:crypto';
import { atr, findPivots } from './engine.ts';
import type { MarketData } from '../shared/types.ts';
import type { ChartPoint, ChartStructure, StructureKind } from '../shared/chart.ts';
import { assessStructures, independentRetests } from './chart-evidence.ts';
import { closedContinuousBars } from './market-geometry.ts';
import type { RegionGeometry } from '../shared/region-geometry.ts';
import { smcStructureEvents, smcConvention, smcEventFacts, smcEventNames } from '../shared/smc-structure.ts';

const green = '#209d82', red = '#d95868';
const identity = (text: string) => createHash('sha256').update(text).digest('hex').slice(0, 18);
const timeLabel = formatMarketEvidenceTime;

/** All detections use a continuous sequence of closed bars. No future bars or account data. */
export function chartStructures(market: MarketData): ChartStructure[] {
  const bars = closedContinuousBars(market);
  if (bars.length < 12) return [];
  const last = bars.at(-1)!, atrValues = atr(bars), volatility = Math.max(atrValues.filter((n): n is number => n !== null).at(-1) ?? last.close * 0.005, last.close * 0.0001);
  const tolerance = Math.max(volatility * 0.18, last.close * 0.0001);
  const pivots = findPivots(bars), structures: ChartStructure[] = [];
  const at = (index: number, price: number): ChartPoint => ({ time: bars[index].time, price });
  const add = (kind: StructureKind, key: string, label: string, type: ChartStructure['type'], points: ChartPoint[], color: string, explanation: string, confirmedAt: number, score: number, status: ChartStructure['status'] = 'confirmed', trendLine?: ChartStructure['trendLine'], region?: RegionGeometry) => {
    if (points.some(p => !Number.isFinite(p.price) || p.price <= 0)) return;
    const id = identity(`${market.symbol}:${market.interval}:${kind}:${key}`);
    if (!structures.some(s => s.id === id)) structures.push({ id, kind, label, type, points, color, explanation, confirmedAt, score, status, ...(trendLine ? { trendLine } : {}), ...(region ? { region } : {}), evidenceIds: points.map((_, n) => `structure:${id}:${n}`) });
  };

  for (const kind of ['low', 'high'] as const) {
    const side = pivots.filter(p => p.kind === kind).slice(-40).sort((a, b) => a.price - b.price);
    const clusters: (typeof side)[] = [];
    for (const p of side) {
      const group = clusters.at(-1);
      if (group && p.price - group[0].price <= volatility * 0.4) group.push(p); else clusters.push([p]);
    }
    let count = 0;
    for (const group of clusters.sort((a, b) => Math.abs(a[Math.floor(a.length / 2)].price - last.close) - Math.abs(b[Math.floor(b.length / 2)].price - last.close)).slice(0, 8)) {
      const p = group[Math.floor(group.length / 2)];
      if (kind === 'low' ? p.price >= last.close : p.price <= last.close) continue;
      const origin = group.reduce((a, b) => a.index < b.index ? a : b);
      const confirmation = Math.max(...group.map(p => p.index)) + 2;
      add(kind === 'low' ? 'support' : 'resistance', String(bars[origin.index].time), `${kind === 'low' ? '支撑' : '阻力'} ${++count}`, 'horizontal', [at(p.index, p.price)], kind === 'low' ? green : red,
        `${group.length} 个左右各 2 根已收盘K线确认的${kind === 'low' ? '低' : '高'}点合并为同一价位；组内总跨度不超过 0.4 ATR，使用真实拐点的中位价，不以连续贴线K线重复计分。`, nextCandleTime(bars[confirmation].time, market.interval), 0);
    }
  }

  // A line is defined by two observed pivots; its extension is computed, never guessed by the LLM.
  for (const width of [2, 5] as const) {
    const swings = findPivots(bars, width);
    for (const kind of ['low', 'high'] as const) {
      const side = swings.filter(p => p.kind === kind).slice(-12);
      const lines: { a: typeof side[number]; b: typeof side[number]; price: number; touches: number; score: number }[] = [];
      for (let i = 0; i < side.length - 1; i++) for (let j = i + 1; j < side.length; j++) {
        const a = side[i], b = side[j];
        if (b.index - a.index < width * 2 + 1) continue;
        const slope = (b.price - a.price) / (b.index - a.index);
        const value = (index: number) => a.price + slope * (index - a.index);
        let violations = 0, consecutive = 0, broken = false;
        for (let k = a.index; k < bars.length; k++) {
          const crossed = kind === 'low' ? bars[k].close < value(k) - tolerance : bars[k].close > value(k) + tolerance;
          if (crossed) violations++;
          consecutive = crossed ? consecutive + 1 : 0;
          if (consecutive >= 3) broken = true;
        }
        if (broken || violations > Math.max(2, (bars.length - a.index) * 0.08) || value(bars.length - 1) <= 0) continue;
        const visits = independentRetests(bars, b.index + width + 1, k => ({ low: value(k) - tolerance, high: value(k) + tolerance }), kind === 'low' ? 1 : -1, volatility);
        const touches = visits.tests;
        const score = touches * 4 + visits.rejections * 5 + Math.log2(b.index - a.index + 1) - violations * 3 - (bars.length - b.index) / 80;
        lines.push({ a, b, price: value(bars.length - 1), touches, score });
      }
      const chosen: typeof lines = [];
      for (const line of lines.sort((a, b) => b.score - a.score)) {
        if (chosen.some(other => Math.abs(other.price - line.price) < volatility * 0.4)) continue;
        chosen.push(line);
        const { a, b } = line;
        add('trend', `${kind}:${width}:${bars[a.index].time}:${bars[b.index].time}`, `${width === 5 ? '大' : '小'}波段${kind === 'low' ? '支撑' : '阻力'}趋势线`, 'trend', [at(a.index, a.price), at(bars.length - 1, line.price)], kind === 'low' ? green : red,
          `连接 ${timeLabel(bars[a.index].time)} 与 ${timeLabel(bars[b.index].time)} 的确认${kind === 'low' ? '低' : '高'}点，两点分别经左右各 ${width} 根已收盘K线确认，再按斜率延伸；绘制右端不是第二拐点。确认后独立回访 ${line.touches} 次；连续 3 根收盘越线及容差后移除；从首锚点起累计收盘越界超过 ${Math.floor(Math.max(2, (bars.length - a.index) * 0.08))} 根也不保留。`, nextCandleTime(bars[b.index + width].time, market.interval), line.score, 'confirmed', {
            rule: 'confirmed-pivots-v1', side: kind === 'low' ? 'support' : 'resistance', pivotWidth: width,
            anchors: [at(a.index, a.price), at(b.index, b.price)], observedAt: nextCandleTime(bars[b.index + width].time, market.interval),
          });
        if (chosen.length === 1) break;
      }
    }
  }

  // Three-bar imbalance: filled gaps are excluded and partial fills shrink the active zone.
  const gaps: { i: number; up: boolean; low: number; high: number; partial: boolean; region: RegionGeometry }[] = [];
  for (let i = Math.max(2, bars.length - 140); i < bars.length; i++) {
    const left = bars[i - 2], right = bars[i];
    const up = right.low > left.high, down = right.high < left.low;
    if (!up && !down) continue;
    let low = up ? left.high : right.high, high = up ? right.low : left.low;
    if (high - low < (atrValues[i] ?? volatility) * 0.12) continue;
    const originalLow = low, originalHigh = high, fills: typeof bars = [];
    for (const c of bars.slice(i + 1)) {
      if (up ? c.low < high : c.high > low) fills.push(structuredClone(c));
      if (up) high = Math.min(high, c.low); else low = Math.max(low, c.high);
      if (high <= low) break;
    }
    if (high > low) gaps.push({ i, up, low, high, partial: low !== originalLow || high !== originalHigh, region: {
      schema: 1, kind: 'fvg', side: up ? 'bullish' : 'bearish', original: { low: originalLow, high: originalHigh }, current: { low, high },
      formedAt: nextCandleTime(right.time, market.interval), checkedAt: nextCandleTime(last.time, market.interval),
      scale: { value: atrValues[i] ?? volatility, source: atrValues[i] == null ? 'snapshot-volatility-fallback' : 'atr14', at: nextCandleTime(atrValues[i] == null ? last.time : right.time, market.interval) },
      minimumWidth: (atrValues[i] ?? volatility) * .12, sourceCandles: structuredClone([left, bars[i-1], right]), fills,
    } });
  }
  for (const gap of gaps.slice(-6)) add('fvg', String(bars[gap.i].time), `${gap.up ? '看涨' : '看跌'} FVG${gap.partial ? ' · 部分回补' : ''}`, 'rectangle',
    [at(gap.i - 2, gap.low), at(Math.max(gap.i, bars.length - 1), gap.high)], gap.up ? green : red,
    `三根已收盘K线形成的价格缺口；形成K线开盘于 ${timeLabel(bars[gap.i].time)}，收盘后可观测。已排除完全回补区域，当前显示剩余缺口；原区与回补来源见区域边界依据。不是机构订单证明。`, nextCandleTime(bars[gap.i].time, market.interval), 8 + gap.i / bars.length, 'confirmed', undefined, gap.region);

  const events = smcStructureEvents(bars, market.interval);
  const breaks = events.filter(e=>e.evidence.event!=='sweep').map(e=>({i:e.index,pivot:{index:e.pivotIndex,price:e.evidence.pivot.price,kind:e.evidence.pivot.kind},up:e.evidence.side==='up'}));
  const retainedEvents = [...events.filter(e=>e.evidence.event!=='sweep').slice(-6), ...events.filter(e=>e.evidence.event==='sweep').slice(-6)]
    .sort((a,b)=>a.index-b.index);
  for(const event of retainedEvents){
    const e=event.evidence,up=e.side==='up',kind=e.event==='initial-break'?'structure-break':e.event==='sweep'?'liquidity-sweep':e.event;
    const label=`${smcEventNames[e.event]} ${up?'↑':'↓'}`,facts=smcEventFacts(e);
    const previousCount = structures.length;
    add(kind,`${e.pivot.time}:${e.eventCandle.time}:${e.side}`,label,'trend',[at(event.pivotIndex,e.pivot.price),at(event.index,e.pivot.price)],up?green:red,
      facts.join(' '),e.observedAt,8+event.index/bars.length,e.event==='choch'||e.event==='sweep'?'tentative':'confirmed');
    if (structures.length === previousCount) continue;
    const structure=structures.at(-1)!;
    structure.smc=e;
    structure.basis={method:'ICT-SMC',convention:smcConvention,factors:facts,invalidation:'记录已发生的局部收盘/影线事件；不将历史事件当作当前有效支撑、阻力、反转或成交证明。'};
  }

  // Last opposing candle before a displacement and confirmed structure break: a disclosed heuristic.
  const orderBlocks: { event: typeof breaks[number]; index: number; lower: number; upper: number }[] = [];
  for (const event of breaks.slice(-15)) {
    const { i, up } = event;
    if (Math.abs(bars[i].close - bars[i].open) < (atrValues[i] ?? volatility) * 0.6) continue;
    for (let j = i - 1; j >= Math.max(event.pivot.index, i - 12); j--) {
      const c = bars[j]; if (up ? c.close >= c.open : c.close <= c.open) continue;
      const lower = up ? c.low : c.open, upper = up ? c.open : c.high;
      if (upper - lower < tolerance * 0.2) continue;
      if (!bars.slice(i + 1).some(b => up ? b.close < lower : b.close > upper)) orderBlocks.push({ event, index: j, lower, upper });
      break;
    }
  }
  for (const ob of orderBlocks.slice(-4)) add('order-block', String(bars[ob.index].time), `${ob.event.up ? '看涨' : '看跌'}订单块候选`, 'rectangle', [at(ob.index, ob.lower), at(bars.length - 1, ob.upper)], ob.event.up ? '#547fe0' : '#a370c7',
    `确认结构突破前12根内、且不早于确认拐点的最近一根满足宽度要求的反向K线，突破实体至少为0.6倍实际ATR或回退尺度；${ob.event.up ? '低点至开盘' : '开盘至高点'}为候选区，尚无收盘穿过远端。属于价格行为启发式，不代表真实机构挂单。`, nextCandleTime(bars[ob.event.i].time, market.interval), 7 + ob.event.i / bars.length, 'tentative', undefined, {
      schema: 1, kind: 'order-block', side: ob.event.up ? 'bullish' : 'bearish', original: { low: ob.lower, high: ob.upper }, current: { low: ob.lower, high: ob.upper },
      formedAt: nextCandleTime(bars[ob.event.i].time, market.interval), checkedAt: nextCandleTime(last.time, market.interval),
      scale: { value: atrValues[ob.event.i] ?? volatility, source: atrValues[ob.event.i] == null ? 'snapshot-volatility-fallback' : 'atr14', at: nextCandleTime(atrValues[ob.event.i] == null ? last.time : bars[ob.event.i].time, market.interval) },
      minimumWidth: tolerance * .2, sourceCandle: structuredClone(bars[ob.index]), breakout: structuredClone(bars[ob.event.i]),
      pivot: { time: bars[ob.event.pivot.index].time, price: ob.event.pivot.price, kind: ob.event.pivot.kind, confirmedAt: nextCandleTime(bars[ob.event.pivot.index+2].time, market.interval) },
      lookbackBars: ob.event.i-ob.index, minimumBreakoutBody: (atrValues[ob.event.i] ?? volatility) * .6, widthTolerance: tolerance, snapshotVolatility: volatility,
    });

  const alternating: typeof pivots = [];
  for (const p of pivots) {
    if (pivots.some(other => other.index === p.index && other.kind !== p.kind)) continue;
    const previous = alternating.at(-1);
    if (previous?.kind !== p.kind) alternating.push(p);
    else if (p.kind === 'high' ? p.price > previous.price : p.price < previous.price) alternating[alternating.length - 1] = p;
  }
  const swings = alternating.slice(-8);
  if (swings.length >= 2) add('swing', swings.map(p => bars[p.index].time).join(':'), '确认波段', 'path', swings.map(p => at(p.index, p.price)), '#8b72cf', '交替连接已确认高低点；同向拐点保留更极端者，不推断严格缠论笔或艾略特浪型。', nextCandleTime(bars[swings.at(-1)!.index + 2].time, market.interval), 5);
  return assessStructures(market, bars, structures);
}
