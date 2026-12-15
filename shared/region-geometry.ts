import { z } from 'zod';
import { formatPrice } from './price-format.ts';
import { formatMarketEvidenceTime } from './market-time.ts';
import { atr } from './indicators.ts';
import { continuousClosedCandles } from './market-observation.ts';
import { isCandleTimeAligned, MARKET_INTERVALS, nextCandleTime } from './market-intervals.ts';
import type { Candle, Interval } from './types.ts';

const price = z.number().finite().positive(), time = z.number().int().positive().max(1e11);
const candle = z.object({ time, open: price, high: price, low: price, close: price, volume: z.number().finite().nonnegative() }).strict()
  .refine(c => c.low <= Math.min(c.open, c.close) && c.high >= Math.max(c.open, c.close) && c.low <= c.high);
const band = z.object({ low: price, high: price }).strict().refine(b => b.high > b.low);
const common = {
  schema: z.literal(1), side: z.enum(['bullish', 'bearish']), original: band, current: band,
  formedAt: time, checkedAt: time,
  scale: z.object({ value: z.number().finite().nonnegative(), source: z.enum(['atr14', 'snapshot-volatility-fallback']), at: time }).strict(),
  minimumWidth: z.number().finite().nonnegative(),
};
export const regionGeometrySchema = z.discriminatedUnion('kind', [
  z.object({ ...common, kind: z.literal('fvg'), sourceCandles: z.tuple([candle, candle, candle]), fills: z.array(candle).max(140) }).strict(),
  z.object({ ...common, kind: z.literal('order-block'), sourceCandle: candle, breakout: candle,
    pivot: z.object({ time, price, kind: z.enum(['high', 'low']), confirmedAt: time }).strict(),
    lookbackBars: z.number().int().min(1).max(12), minimumBreakoutBody: z.number().finite().nonnegative(),
    widthTolerance: z.number().finite().nonnegative(), snapshotVolatility: z.number().finite().nonnegative(),
  }).strict(),
]).superRefine((r, ctx) => {
  const issue = () => ctx.addIssue({ code: 'custom', message: '区域边界与保存的原始K线或规则不一致' });
  if (r.checkedAt < r.formedAt || r.current.low < r.original.low || r.current.high > r.original.high
    || r.original.high - r.original.low < r.minimumWidth) issue();
  if (r.kind === 'fvg') {
    const [left, middle, right] = r.sourceCandles, up = r.side === 'bullish';
    const low = up ? left.high : right.high, high = up ? right.low : left.low;
    let currentLow = low, currentHigh = high, previousTime = right.time;
    if (!(left.time < middle.time && middle.time < right.time) || r.formedAt <= right.time
      || low !== r.original.low || high !== r.original.high || r.minimumWidth !== r.scale.value * .12) issue();
    for (const fill of r.fills) {
      if (fill.time <= previousTime || fill.time >= r.checkedAt) issue();
      if (up) { if (fill.low >= currentHigh) issue(); currentHigh = Math.min(currentHigh, fill.low); }
      else { if (fill.high <= currentLow) issue(); currentLow = Math.max(currentLow, fill.high); }
      previousTime = fill.time;
    }
    if (currentLow !== r.current.low || currentHigh !== r.current.high) issue();
  } else {
    const c = r.sourceCandle, up = r.side === 'bullish';
    if (c.time >= r.breakout.time || c.time < r.pivot.time || r.pivot.confirmedAt > r.breakout.time
      || r.pivot.kind !== (up ? 'high' : 'low') || (up ? c.close >= c.open : c.close <= c.open)
      || r.original.low !== (up ? c.low : c.open) || r.original.high !== (up ? c.open : c.high)
      || r.current.low !== r.original.low || r.current.high !== r.original.high
      || r.minimumBreakoutBody !== r.scale.value * .6 || r.minimumWidth !== r.widthTolerance * .2
      || Math.abs(r.breakout.close - r.breakout.open) < r.minimumBreakoutBody
      || (up ? r.breakout.close <= r.pivot.price : r.breakout.close >= r.pivot.price)) issue();
  }
});
export type RegionGeometry = z.infer<typeof regionGeometrySchema>;

export function regionGeometryIssue(drawing: { type?: string; category?: string; kind?: string; points?: {price:number}[]; region?: unknown }): string | undefined {
  if (drawing.region === undefined) return;
  const parsed = regionGeometrySchema.safeParse(drawing.region);
  if (!parsed.success) return '区域原始边界依据不完整或不一致';
  const r = parsed.data, points = drawing.points;
  if (drawing.type !== 'rectangle' || (drawing.category ?? drawing.kind) !== r.kind || points?.length !== 2
    || Math.min(points[0].price, points[1].price) !== r.current.low || Math.max(points[0].price, points[1].price) !== r.current.high)
    return '区域对象价格与保存的当前边界不一致';
}

type RegionSnapshot = { interval: string; snapshot: { capturedAt: number; candles?: unknown } };
const sameCandle = (a: Candle, b: Candle) => ['time','open','high','low','close','volume'].every(k => a[k as keyof Candle] === b[k as keyof Candle]);
const ordered = (value: unknown): string => Array.isArray(value) ? '['+value.map(ordered).join(',')+']' : value && typeof value === 'object'
  ? '{'+Object.entries(value).filter(([,v])=>v!==undefined).sort(([a],[b])=>a.localeCompare(b)).map(([k,v])=>JSON.stringify(k)+':'+ordered(v)).join(',')+'}' : JSON.stringify(value) ?? 'undefined';

/** Check saved claims against their own original series, never a later chart. */
export function regionGeometrySnapshotIssue(value: unknown, source: RegionSnapshot): string | undefined {
  const parsed=regionGeometrySchema.safeParse(value), series=z.array(candle).min(12).max(1000).safeParse(source.snapshot.candles);
  const invalid='区域来源或实际规则参数与原始行情快照不一致';
  if(!parsed.success || !series.success || !MARKET_INTERVALS.includes(source.interval as Interval)) return invalid;
  const r=parsed.data, interval=source.interval as Interval, candles=series.data;
  if(candles.some((c,i)=>!isCandleTimeAligned(c.time,interval)||i>0&&c.time<=candles[i-1].time)) return invalid;
  const bars=continuousClosedCandles({candles,interval,updatedAt:source.snapshot.capturedAt}), last=bars.at(-1);
  if(!last || r.checkedAt!==nextCandleTime(last.time,interval)) return invalid;
  const values=atr(bars), volatility=Math.max(values.filter((n):n is number=>n!==null).at(-1)??last.close*.005,last.close*.0001);
  const at=bars.findIndex(c=>c.time===(r.kind==='fvg'?r.sourceCandles[2].time:r.breakout.time));
  if(at<0 || r.formedAt!==nextCandleTime(bars[at].time,interval) || r.scale.value!==(values[at]??volatility)
    || r.scale.source!==(values[at]==null?'snapshot-volatility-fallback':'atr14')
    || r.scale.at!==nextCandleTime(values[at]==null?last.time:bars[at].time,interval)) return invalid;
  const up=r.side==='bullish';
  if(r.kind==='fvg') {
    if(at<2 || !r.sourceCandles.every((c,i)=>sameCandle(c,bars[at-2+i]))) return invalid;
    let low=r.original.low, high=r.original.high;const fills:Candle[]=[];
    for(const c of bars.slice(at+1)) {
      if(up?c.low<high:c.high>low) fills.push(c);
      if(up) high=Math.min(high,c.low); else low=Math.max(low,c.high);
      if(high<=low) return invalid;
    }
    if(low!==r.current.low || high!==r.current.high || fills.length!==r.fills.length || !fills.every((c,i)=>sameCandle(c,r.fills[i]))) return invalid;
  } else {
    const index=bars.findIndex(c=>c.time===r.sourceCandle.time), pivot=bars.findIndex(c=>c.time===r.pivot.time), tolerance=Math.max(volatility*.18,last.close*.0001);
    if(index<0 || pivot<2 || pivot+2>=at || r.lookbackBars!==at-index || !sameCandle(bars[index],r.sourceCandle) || !sameCandle(bars[at],r.breakout)
      || r.pivot.confirmedAt!==nextCandleTime(bars[pivot+2].time,interval) || r.pivot.price!==(up?bars[pivot].high:bars[pivot].low)
      || r.widthTolerance!==tolerance || r.snapshotVolatility!==volatility || (up?bars[at-1].close>r.pivot.price:bars[at-1].close<r.pivot.price)) return invalid;
    const neighbors=bars.slice(pivot-2,pivot+3);
    if(!neighbors.every((c,i)=>i===2||(up?c.high<r.pivot.price:c.low>r.pivot.price))) return invalid;
    let selected=-1;
    for(let j=at-1;j>=Math.max(pivot,at-12);j--) {
      const c=bars[j];if(up?c.close>=c.open:c.close<=c.open) continue;
      if((up?c.open-c.low:c.high-c.open)<tolerance*.2) continue;
      selected=j;break;
    }
    if(selected!==index || bars.slice(at+1).some(c=>up?c.close<r.current.low:c.close>r.current.high)) return invalid;
  }
}

type RegionChart = RegionSnapshot & { snapshotId: string; structures?: {region?:unknown}[]; objects: {region?:unknown;structureId?:string;evidenceSnapshot?:{snapshotId:string;capturedAt:number}}[] };
/** Retained/unknown objects only use a matching saved source when available. */
export function regionChartIssue(state: RegionChart, sources?: ReadonlyMap<string,RegionChart>): string | undefined {
  if(!state.snapshot || !Array.isArray(state.objects) || state.structures!==undefined&&!Array.isArray(state.structures)) return '区域图表快照不完整';
  for(const s of state.structures??[]) if(s.region!==undefined) {
    const geometry=regionGeometryIssue(s);if(geometry) return geometry;
    if(state.snapshot.candles!==undefined) {const issue=regionGeometrySnapshotIssue(s.region,state);if(issue) return issue;}
  }
  for(const o of state.objects) if(o.region!==undefined) {
    const geometry=regionGeometryIssue(o);if(geometry) return geometry;
    const ref=o.evidenceSnapshot, own=ref?.snapshotId===state.snapshotId&&ref.capturedAt===state.snapshot.capturedAt;
    const source=own?state:ref?sources?.get(ref.snapshotId):undefined;
    if(source && ref?.capturedAt!==source.snapshot.capturedAt) return '区域来源快照时间不一致';
    if(source?.snapshot.candles!==undefined) {const issue=regionGeometrySnapshotIssue(o.region,source);if(issue) return issue;}
    const original=own?(state.structures as ({id?:string;region?:unknown}[]|undefined))?.find(s=>s.id===o.structureId):undefined;
    if(original?.region!==undefined && ordered(original.region)!==ordered(o.region)) return '区域对象与同源结构依据不一致';
  }
}

/** The numeric receipt comes from the same frozen region used to draw. */
export function regionBoundaryFacts(r: RegionGeometry): string[] {
  const p = formatPrice, t = formatMarketEvidenceTime;
  const facts = [
    `原始区域 ${p(r.original.low)}–${p(r.original.high)}，宽度 ${p(r.original.high-r.original.low)}；当前区域 ${p(r.current.low)}–${p(r.current.high)}，宽度 ${p(r.current.high-r.current.low)}。`,
    `形成于 ${t(r.formedAt)}；检查至 ${t(r.checkedAt)}。矩形显示端点时间不等于边界源K线时间。`,
    `实际尺度 ${p(r.scale.value)}（${r.scale.source === 'atr14' ? '形成时ATR(14)' : '本快照波动回退值'}，${t(r.scale.at)}）；最小原始宽度 ${p(r.minimumWidth)}。`,
  ];
  if (r.kind === 'fvg') {
    const [left,,right] = r.sourceCandles, up = r.side === 'bullish';
    facts.push(`原始下沿来自 ${t(up ? left.time : right.time)} 的 high=${p(r.original.low)}；原始上沿来自 ${t(up ? right.time : left.time)} 的 low=${p(r.original.high)}。`);
    facts.push(r.fills.length ? `部分回补：${r.fills.map(c => `${t(c.time)} 的 ${up ? 'low' : 'high'}=${p(up ? c.low : c.high)}`).join('；')}，据此${up ? '收缩上沿' : '抬高下沿'}。` : '形成后尚无收缩边界的部分回补。');
    facts.push(`后续影线${up ? '低至' : '高至'} ${p(up ? r.original.low : r.original.high)}，剩余区完全回补后撤下；不把回补当机构成交证明。`);
  } else {
    const c = r.sourceCandle, up = r.side === 'bullish';
    facts.push(`边界来自 ${t(c.time)} 的${up ? ' low 至 open' : ' open 至 high'}，在突破前 ${r.lookbackBars} 根；取最近一根满足方向及宽度要求的反向K线，最多回看12根且不早于确认拐点。`);
    facts.push(`突破 ${t(r.breakout.time)} 收盘 ${p(r.breakout.close)}，越过已确认${up ? '高' : '低'}点 ${p(r.pivot.price)}（${t(r.pivot.time)}）；实体 ${p(Math.abs(r.breakout.close-r.breakout.open))}，最低要求 ${p(r.minimumBreakoutBody)}。`);
    facts.push(`宽度容差 ${p(r.widthTolerance)}，取本快照波动 ${p(r.snapshotVolatility)} 的0.18倍与末根已收盘close的0.01%中较大者；最小宽度为容差的0.2倍。后续仅收盘${up ? '低于' : '高于'}远端 ${p(up ? r.current.low : r.current.high)} 才撤下，影线不等于收盘失效。`);
  }
  facts.push('区域中线仅是两边界的算术均值，不是精确入场或成交确认；计划参考价和用户假设价分别说明。');
  return facts;
}
