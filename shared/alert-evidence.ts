import { z } from 'zod';
import { savedMarketIdentitySchema, savedMarketProvenanceSchema, savedMarketQualitySchema, savedMarketTickerSchema, savedMarketPriceScaleSchema } from './market-metadata.ts';
import { computeIndicators } from './indicators.ts';
import { liveSnapshotIssue } from './market-time.ts';
import { nextCandleTime } from './market-intervals.ts';
import type { AlertTrigger, Interval, MarketData } from './types.ts';
import {marketRequestMatches} from './market-symbol.ts';

const seconds = z.number().finite().positive();
const candle = z.object({time:seconds,open:z.number().finite().positive(),high:z.number().finite().positive(),low:z.number().finite().positive(),close:z.number().finite().positive(),volume:z.number().finite().nonnegative()}).strict()
 .refine(c=>c.high>=Math.max(c.open,c.close)&&c.low<=Math.min(c.open,c.close));
export const alertEvidenceSchema = z.object({
 version:z.literal(1),market:savedMarketIdentitySchema,capturedAt:z.number().int().positive(),
 candles:z.array(candle).min(1).max(1000),ticker:savedMarketTickerSchema,
 quality:savedMarketQualitySchema,provenance:savedMarketProvenanceSchema,
 priceScale:savedMarketPriceScaleSchema.optional(),
}).strict();
export type AlertEvidence = z.infer<typeof alertEvidenceSchema>;
export const alertPreviousEvidenceSchema=z.object({snapshot:alertEvidenceSchema,checkedAt:z.number().int().positive()}).strict();
export type AlertPreviousEvidence=z.infer<typeof alertPreviousEvidenceSchema>;
export function freezeAlertEvidence(market:MarketData):AlertEvidence {
 return structuredClone(alertEvidenceSchema.parse({version:1,market:market.market,capturedAt:market.updatedAt,candles:market.candles,ticker:market.ticker,quality:market.quality,provenance:market.provenance,...(market.priceScale?{priceScale:market.priceScale}:{})}));
}
// Both sides use this same deterministic JS evaluator and lossless JSON numbers.
// An absolute epsilon would accept materially different readings for micro-price assets.
const sameValue=(a:number,b:number)=>Number.isFinite(a)&&Number.isFinite(b)&&a===b;
export function alertMarketKey(market:AlertEvidence['market']) {
 const {active:_active,...identity}=savedMarketIdentitySchema.parse(market);
 return JSON.stringify(identity);
}
export function alertEvidenceMarketIssue(e:AlertEvidence,context:{symbol:string;interval:Interval;source:string;checkedAt:number;capturedAt:number}):string|undefined {
 if(e.capturedAt!==context.capturedAt||e.market.exchange!==context.source||!marketRequestMatches({symbol:e.market.base+e.market.quote,market:e.market},context.symbol)||e.market.active===false
  ||e.provenance.adapter!=='ccxt'||e.provenance.verification!=='server-fetched'||e.provenance.fetchedAt!==e.capturedAt
  ||!['live','partial'].includes(e.quality.status)||e.quality.mode!=='live'
  ||liveSnapshotIssue({capturedAt:e.capturedAt,interval:context.interval,candles:e.candles},context.checkedAt))return '预警冻结行情与市场、采样时间或来源不一致';
}

function reading(e:AlertEvidence,row:AlertTrigger['conditions'][number],interval:Interval,checkedAt:number):{value:number;basis:typeof row.sampleBasis;sampleTime:number}|string {
 const observedAt=Math.min(checkedAt,e.capturedAt),closed=e.candles.filter(c=>nextCandleTime(c.time,interval)<=observedAt);
  const kind=row.condition;
  let value:number,basis:typeof row.sampleBasis,sampleTime:number;
  if(kind.startsWith('macd_')||kind==='volume_breakout'){
   const latest=closed.at(-1);if(!latest)return '预警缺少收盘依据';
   sampleTime=latest.time;basis='closed-candle';
   if(kind==='volume_breakout'){
    const four=closed.slice(-4);if(four.length!==4)return '量能预警样本不足';
    value=latest.volume-Math.max(...four.slice(0,3).map(c=>c.volume));
   }else{if(closed.length<35)return 'MACD预警样本不足';const v=computeIndicators(closed).macdHistogram;if(v===null)return 'MACD预警指标不可用';value=v;}
  }else if(kind.startsWith('rsi_')){
   if(e.candles.length<15)return 'RSI预警样本不足';
   const v=computeIndicators(e.candles).rsi;if(v===null)return 'RSI预警指标不可用';value=v;sampleTime=observedAt;basis='forming-rsi';
  }else{
   const q=e.quality.ticker;
   if(q.status!=='live'||q.window!=='24h'||e.ticker.window!=='24h'||q.exchangeTime===null||q.exchangeTime>observedAt||observedAt-q.exchangeTime>90)return '预警缺少新鲜的交易所报价';
   sampleTime=q.exchangeTime;
   basis=kind==='change_above'?'ticker-24h':'exchange-quote';
   value=kind==='change_above'?e.ticker.change:e.ticker.price;
   if(kind.startsWith('trendline_')){const l=row.trendline;if(!l)return '趋势线锚点缺失';const price=linePriceAt(l,sampleTime,'infinite');if(price===undefined||price<=0)return '报价时刻不在图形有效区间或投影无效';value-=price;}
  }
  return {value,basis,sampleTime};
}
/** Recompute both readings from their archived windows, never today's market.
 * Metadata and numerical consistency are checked here; this is not a signature. */
export function alertEvidenceIssue(trigger:AlertTrigger):string|undefined {
 if(!trigger.evidence)return;
 const parsed=alertEvidenceSchema.safeParse(trigger.evidence);
 if(!parsed.success)return '预警冻结行情格式不完整';
 const e=parsed.data,issue=alertEvidenceMarketIssue(e,trigger);if(issue)return issue;
 for(const row of trigger.conditions){
  const current=reading(e,row,trigger.interval,trigger.checkedAt);
  if(typeof current==='string')return current;
  if(!sameValue(row.sampleValue,current.value)||row.sampleTime!==current.sampleTime||row.sampleBasis!==current.basis)return '预警本次条件数值与冻结行情不一致';
  const prior=alertPreviousEvidenceSchema.safeParse(row.previousEvidence);
  if(!prior.success)return '预警缺少前次原始采样依据';
  const p=prior.data;
  if(p.checkedAt>trigger.checkedAt||alertMarketKey(p.snapshot.market)!==alertMarketKey(e.market)
   ||alertEvidenceMarketIssue(p.snapshot,{...trigger,capturedAt:p.snapshot.capturedAt,checkedAt:p.checkedAt}))return '预警前次采样与市场或时间不一致';
  const previous=reading(p.snapshot,row,trigger.interval,p.checkedAt);
  if(typeof previous==='string')return previous;
  if(!sameValue(row.previousValue,previous.value)||row.previousSampleTime!==previous.sampleTime||previous.basis!==current.basis)return '预警前次条件数值与冻结行情不一致';
 }
 if(trigger.marketPrice!==e.ticker.price)return '预警价格与冻结行情不一致';
}
import { linePriceAt } from './line-geometry';
