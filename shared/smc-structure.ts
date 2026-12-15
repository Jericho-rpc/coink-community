import { z } from 'zod';
import type { Candle, Interval } from './types.ts';
import { continuousClosedCandles } from './market-observation.ts';
import { MARKET_INTERVALS, nextCandleTime } from './market-intervals.ts';
import { formatPrice } from './price-format.ts';
import { formatMarketEvidenceTime } from './market-time.ts';

const price=z.number().finite().positive(),time=z.number().int().positive().max(1e11);
const candle=z.object({time,open:price,high:price,low:price,close:price,volume:z.number().finite().nonnegative()}).strict()
 .refine(c=>c.low<=Math.min(c.open,c.close)&&c.high>=Math.max(c.open,c.close));
export const smcEventSchema=z.object({
 schema:z.literal(1),rule:z.literal('closed-local-pivots-v1'),
 event:z.enum(['initial-break','bos','choch','sweep']),side:z.enum(['up','down']),
 previousDirection:z.enum(['up','down','unknown']),
 pivot:z.object({time,price,kind:z.enum(['high','low']),width:z.literal(2),confirmedAt:time}).strict(),
 previousCandle:candle,eventCandle:candle,observedAt:time,
}).strict().superRefine((e,ctx)=>{
 const up=e.side==='up',p=e.pivot.price,c=e.eventCandle,b=e.previousCandle;
 const crossed=up?c.close>p&&b.close<=p:c.close<p&&b.close>=p;
 const swept=up?c.high>p&&c.close<=p&&b.close<=p:c.low<p&&c.close>=p&&b.close>=p;
 const expected=e.previousDirection==='unknown'?'initial-break':e.previousDirection===e.side?'bos':'choch';
 if(e.pivot.kind!==(up?'high':'low')||e.pivot.confirmedAt>c.time||e.pivot.confirmedAt<=e.pivot.time
  ||b.time>=c.time||e.observedAt<=c.time||(e.event==='sweep'?!swept:!crossed||e.event!==expected))
  ctx.addIssue({code:'custom',message:'局部结构事件与保存的收盘/影线或方向依据不一致'});
});
export type SmcEvent=z.infer<typeof smcEventSchema>;
export type SmcDetection={index:number;pivotIndex:number;evidence:SmcEvent};
export const smcConvention='Coink 局部结构 v1：左右各2根连续已收盘K线严格极值；拐点确认后的下一根起观察。首次收盘越位只记初始突破；之后同向越位为BOS、反向为CHoCH候选。影线严格越位但收盘回到边界内（含相等）单列扫回候选，不消耗该价位的后续收盘突破。每个拐点最多记录一次扫回与一次收盘突破；更近已确认同侧拐点替换观察对象。此级别只指本周期左右2根的局部尺度。';

/** The event stream is causal: a pivot becomes available after both right bars close. */
export function smcStructureEvents(bars:Candle[],interval:Interval):SmcDetection[]{
 const pivots:{index:number;kind:'high'|'low';price:number}[]=[];
 for(let i=2;i<bars.length-2;i++){
  const neighbors=bars.slice(i-2,i+3);
  if(neighbors.every((c,j)=>j===2||c.high<bars[i].high))pivots.push({index:i,kind:'high',price:bars[i].high});
  if(neighbors.every((c,j)=>j===2||c.low>bars[i].low))pivots.push({index:i,kind:'low',price:bars[i].low});
 }
 let cursor=0,high:typeof pivots[number]|undefined,low:typeof pivots[number]|undefined;
 let direction:SmcEvent['previousDirection']='unknown';
 const broken=new Set<string>(),swept=new Set<string>(),events:SmcDetection[]=[];
 for(let i=3;i<bars.length;i++){
  while(cursor<pivots.length&&pivots[cursor].index+2<i){const p=pivots[cursor++];if(p.kind==='high')high=p;else low=p;}
  for(const[p,up]of[[high,true],[low,false]]as const){
   if(!p)continue;
   const key=p.kind+':'+p.index;if(broken.has(key))continue;
   const c=bars[i],previous=bars[i-1],side=up?'up':'down';
   const closeBreak=up?c.close>p.price&&previous.close<=p.price:c.close<p.price&&previous.close>=p.price;
   const wickSweep=!swept.has(key)&&(up?c.high>p.price&&c.close<=p.price&&previous.close<=p.price:c.low<p.price&&c.close>=p.price&&previous.close>=p.price);
   if(!closeBreak&&!wickSweep)continue;
   const event:SmcEvent['event']=closeBreak?(direction==='unknown'?'initial-break':direction===side?'bos':'choch'):'sweep';
   events.push({index:i,pivotIndex:p.index,evidence:{schema:1,rule:'closed-local-pivots-v1',event,side,previousDirection:direction,
    pivot:{time:bars[p.index].time,price:p.price,kind:p.kind,width:2,confirmedAt:nextCandleTime(bars[p.index+2].time,interval)},
    previousCandle:structuredClone(previous),eventCandle:structuredClone(c),observedAt:nextCandleTime(c.time,interval)}});
   if(closeBreak){broken.add(key);direction=side;}else swept.add(key);
  }
 }
 return events;
}
export const smcEventNames:Record<SmcEvent['event'],string>={'initial-break':'初始收盘突破',bos:'BOS局部同向突破',choch:'CHoCH局部转向候选',sweep:'影线扫回候选'};
export function smcEventFacts(e:SmcEvent):string[]{
 const p=formatPrice,t=formatMarketEvidenceTime,up=e.side==='up';
 return [
  `${smcEventNames[e.event]}：${up?'上侧高点':'下侧低点'} ${p(e.pivot.price)}（${t(e.pivot.time)}），左右各2根确认，${t(e.pivot.confirmedAt)} 后才可使用。`,
  `事件K线 ${t(e.eventCandle.time)}：high ${p(e.eventCandle.high)}，low ${p(e.eventCandle.low)}，close ${p(e.eventCandle.close)}；前根close ${p(e.previousCandle.close)}。最早可观测于 ${t(e.observedAt)}。`,
  e.event==='sweep'?'影线越过价位而收盘收回或等于边界；不改变突破方向，不确认反转、止损成交或真实流动性被扫。'
   :e.previousDirection==='unknown'?'此前没有可比的已记录突破方向；本次不命名为BOS延续或CHoCH反转。'
    :`此前局部收盘突破方向为${e.previousDirection==='up'?'向上':'向下'}；本次${e.event==='bos'?'与此前同向':'与此前反向，只列转向候选'}。这不是完整趋势确认。`,
  '同根OHLC不能说明上下影线的先后；本事件是本周期局部价格事实或候选，不是机构持仓、流动性池或入场证明。',
 ];
}

type EventObject={type?:string;kind?:string;category?:string;points?:{time:number;price:number}[];smc?:unknown};
export function smcEventIssue(object:EventObject):string|undefined{
 if(object.smc===undefined)return;
 const parsed=smcEventSchema.safeParse(object.smc);if(!parsed.success)return '局部结构事件依据不完整或矛盾';
 const e=parsed.data,kind=e.event==='initial-break'?'structure-break':e.event==='sweep'?'liquidity-sweep':e.event;
 if((object.kind??object.category)!==kind||object.type!=='trend'||object.points?.length!==2
  ||object.points[0].time!==e.pivot.time||object.points[1].time!==e.eventCandle.time||object.points.some(p=>p.price!==e.pivot.price))
  return '局部结构事件与实际绘图锚点不一致';
}
type SmcChart={interval:string;snapshotId:string;snapshot:{capturedAt:number;candles?:unknown};structures?:EventObject[];objects:(EventObject&{structureId?:string;evidenceSnapshot?:{snapshotId:string;capturedAt:number}})[]};
export function smcChartIssue(state:SmcChart):string|undefined{
 const invalid='局部结构事件与其原始行情快照不一致';
 if(!state.snapshot||!Array.isArray(state.objects))return invalid;
 let events:SmcEvent[]|undefined;
 const check=(object:EventObject)=>{
  if(object.smc===undefined)return;
  const issue=smcEventIssue(object);if(issue)return issue;
  if(state.snapshot.candles===undefined)return;
  if(events===undefined){
   const parsed=z.array(candle).min(12).max(1000).safeParse(state.snapshot.candles);
   if(!parsed.success||!MARKET_INTERVALS.includes(state.interval as Interval))return invalid;
   events=smcStructureEvents(continuousClosedCandles({candles:parsed.data,interval:state.interval as Interval,updatedAt:state.snapshot.capturedAt}),state.interval as Interval).map(x=>x.evidence);
  }
  const actual=smcEventSchema.parse(object.smc);
  if(!events.some(e=>JSON.stringify(smcEventSchema.parse(e))===JSON.stringify(actual)))return invalid;
 };
 for(const s of state.structures??[]){const issue=check(s);if(issue)return issue;}
 for(const o of state.objects){
  const issue=smcEventIssue(o);if(issue)return issue;
  if(o.evidenceSnapshot?.snapshotId===state.snapshotId){
   if(o.evidenceSnapshot.capturedAt!==state.snapshot.capturedAt)return invalid;
   const ownIssue=check(o);if(ownIssue)return ownIssue;
  }
 }
}
