import { z } from 'zod';
import { floorCandleTime } from './market-intervals.ts';
import { marketSymbolSchema, marketRequestMatches, splitMarketSymbol } from './market-symbol.ts';
import { marketObservationSchema } from './market-observation.ts';
import { timeframeCaptureWindow, assessTimeframeAlignment, compareTimeframes, RESEARCH_TIMEFRAMES, TIMEFRAME_CAPTURE_TOLERANCE_SECONDS } from './timeframe-alignment.ts';
import { formatMarketEvidenceTime, intervalSeconds } from './market-time.ts';
import { formatPrice } from './price-format.ts';
import type { MultiTimeframeReport, ResearchTimeframeRow, ResearchTrend } from './research.ts';

const timestamp=z.number().int().positive().safe(),count=z.number().int().nonnegative().safe(),positive=z.number().finite().positive();
const rowSchema=z.discriminatedUnion('status',[
  z.object({interval:z.enum(RESEARCH_TIMEFRAMES),status:z.literal('available'),price:positive,ema20:positive,ema50:positive,rsi:z.number().finite().min(0).max(100),trend:z.enum(['bullish','bearish','mixed']),source:z.enum(['binance','okx','bybit','demo']),isDemo:z.boolean(),updatedAt:timestamp,asOf:timestamp,closedAt:timestamp,sampleBars:count.min(50),warning:z.string().optional(),observation:marketObservationSchema.optional(),sample:z.object({firstOpenAt:timestamp,lastOpenAt:timestamp,bars:count.min(50),excludedBars:count}).strict().optional()}),
  z.object({interval:z.enum(RESEARCH_TIMEFRAMES),status:z.literal('unavailable'),error:z.string().trim().min(1),updatedAt:timestamp.optional(),observation:marketObservationSchema.optional()}),
]);
/** Shared by the report preview and saved compound-analysis results. Old rows
 * without sample metadata remain readable and explicitly show that absence. */
export const timeframeReportSchema=z.object({
  symbol:marketSymbolSchema,rows:z.array(rowSchema).length(4),agreement:z.enum(['bullish','bearish','mixed','unknown']),comparison:z.enum(['live','demo','unavailable']),comparisonReason:z.string().min(1),method:z.string().min(1),createdAt:timestamp,
  alignment:z.object({status:z.enum(['aligned','skewed','incomplete']),commonAt:timestamp.nullable(),oldestCapturedAt:timestamp.nullable(),newestCapturedAt:timestamp.nullable(),maxSkewSeconds:count.nullable(),toleranceSeconds:z.literal(TIMEFRAME_CAPTURE_TOLERANCE_SECONDS),reason:z.string().min(1)}).strict(),
}).refine(data=>{
  if(data.rows.some((row,i)=>row.interval!==RESEARCH_TIMEFRAMES[i]))return false;
  const window=timeframeCaptureWindow(data.rows.map(row=>row.updatedAt),data.createdAt);
  for(const row of data.rows){
    const o=row.observation;
    if(o&&(!marketRequestMatches({symbol:o.symbol,market:o.market},data.symbol)||o.interval!==row.interval||o.capturedAt!==row.updatedAt||o.market&&o.market.exchange!==o.source))return false;
    if(row.status!=='available')continue;
    const direction=row.price>row.ema20&&row.ema20>row.ema50?'bullish':row.price<row.ema20&&row.ema20<row.ema50?'bearish':'mixed';
    const s=row.sample;
    if(row.trend!==direction||row.isDemo!==(row.source==='demo')||row.asOf!==(window.commonAt??row.updatedAt)||row.closedAt!==floorCandleTime(row.asOf,row.interval)||row.updatedAt>data.createdAt||data.createdAt-row.updatedAt>90)return false;
    if(o&&(!marketRequestMatches({symbol:o.symbol,market:o.market},data.symbol)||o.interval!==row.interval||o.source!==row.source||o.isDemo!==row.isDemo||o.capturedAt!==row.updatedAt||o.market&&o.market.exchange!==row.source||o.quality&&['stale','unavailable'].includes(o.quality.status)))return false;
    if(s&&(s.bars!==row.sampleBars||s.lastOpenAt+intervalSeconds[row.interval]!==row.closedAt||s.firstOpenAt+(s.bars-1)*intervalSeconds[row.interval]!==s.lastOpenAt||!o||s.bars+s.excludedBars!==o.volume.bars))return false;
  }
  const alignment=assessTimeframeAlignment(data.rows,data.createdAt),comparison=compareTimeframes(data.rows,alignment);
  return Object.entries(alignment).every(([key,value])=>data.alignment[key as keyof typeof alignment]===value)&&Object.entries(comparison).every(([key,value])=>data[key as keyof typeof comparison]===value);
});

export const timeframeDirectionText:Record<ResearchTrend,string>={bullish:'多头排列',bearish:'空头排列',mixed:'分歧 / 过渡'};
export function timeframeQuote(row:ResearchTimeframeRow,symbol:string):string {
  return row.observation?.market?.quote??splitMarketSymbol(symbol)?.quote??'报价币未记录';
}
export function timeframeConflictText(data:MultiTimeframeReport):string {
  const rows=data.rows.filter(row=>row.status==='available');
  const groups=(['bullish','bearish','mixed']as const).flatMap(direction=>{const names=rows.filter(row=>row.trend===direction).map(row=>row.interval);return names.length?[names.join('、')+'为'+timeframeDirectionText[direction]]:[];});
  if(data.comparison==='unavailable')return '暂不能合并判断：'+data.comparisonReason+(groups.length?' 各周期独立结果：'+groups.join('；')+'。':'');
  const opposing=rows.some(r=>r.trend==='bullish')&&rows.some(r=>r.trend==='bearish');
  return (opposing?'周期方向冲突：':data.agreement==='mixed'?'周期排列未一致：':'本次周期排列一致：')+groups.join('；')+'。各周期分别描述本周期已收盘样本，不按多数投票，不换算为上涨或下跌概率，也不自动生成入场方向。';
}
export function timeframeConditions(row:ResearchTimeframeRow,symbol:string):string {
  if(row.status==='unavailable')return '资料不足；没有补造本周期方向或触发条件。';
  const unit=timeframeQuote(row,symbol),ema20=formatPrice(row.ema20),ema50=formatPrice(row.ema50);
  const current=row.trend==='mixed'?'当前没有完整多头或空头排列。':'当前'+timeframeDirectionText[row.trend]+'在上述任一比较不再成立时结束；不能继续沿用原方向。';
  return `本次多头条件：已收盘价 > EMA20 ${ema20} ${unit} > EMA50 ${ema50} ${unit}；空头条件：已收盘价 < EMA20 ${ema20} ${unit} < EMA50 ${ema50} ${unit}。${current}这些是保存时的均线值；后续K线需要重新计算，不是固定挂单触发价或收益预测。`;
}
export function timeframeSampleText(row:ResearchTimeframeRow):string {
  if(row.status==='unavailable')return row.observation?.gaps.length?`原快照有${row.observation.gaps.reduce((n,g)=>n+g.missingBars,0)}根缺口，未跨缺口补算。`:'本周期没有可用于比较的完整样本。';
  return row.sample?`比较样本：${formatMarketEvidenceTime(row.sample.firstOpenAt)} 至 ${formatMarketEvidenceTime(row.sample.lastOpenAt)}（开盘时间），连续${row.sample.bars}根已收盘K线；原快照另有${row.sample.excludedBars}根未纳入本次比较，可能位于缺口前、观察点后或尚未收盘。`:'旧记录未保存比较样本的起止位置；不能从当前行情补填。';
}
