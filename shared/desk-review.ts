import { z } from 'zod';
import { wireKey } from './wire.ts';
import type { Analysis } from './types.ts';
import { continuousClosedCandles } from './market-observation.ts';
import { MAX_CLOCK_LEAD } from './terminal-feed.ts';
import { nextCandleTime } from './market-intervals.ts';

export const reviewQuestion = {zh:'专业研判当前行情', en:'Review the current market'};
export const analystRoles = ['chart','flow','news','challenge','lead'] as const;
export type AnalystRole = typeof analystRoles[number];
export const roleNames = {chart:['技术面','Technicals'], flow:['主动成交','Order flow'], news:['消息与宏观','News & macro'], challenge:['最强反证','Countercase'], lead:['综合研判','Synthesis']} as const;
export const biasNames = {bullish:['偏多','Bullish'],bearish:['偏空','Bearish'],neutral:['观望','Wait']} as const;
const ms = z.number().int().positive().max(8.64e15);
const positive = z.number().finite().positive();
const volume = z.number().finite().nonnegative();
export const deskRequestSchema = z.object({
  language:z.enum(['zh','en']), mode:z.enum(['local','model']), marketId:z.string().min(1).max(120), observedMs:ms,
  trades:z.array(z.object({id:z.string().regex(/^[\w-]{1,96}$/),time:ms,side:z.enum(['buy','sell']),price:positive,size:positive}).strict()).max(500),
}).strict();
export type DeskRequest = z.infer<typeof deskRequestSchema>;
const flow = z.object({count:z.number().int().min(1).max(500),first:ms,last:ms,buy:volume,sell:volume,
  // Six consecutive import buckets, oldest first. null means no observations.
  delta:z.array(z.number().finite().nullable()).length(6)}).strict();
const story = z.object({key:z.string().regex(wireKey),title:z.string().min(1).max(240),time:ms,source:z.string().max(120),
  summary:z.string().max(300),scope:z.enum(['asset','macro'])}).strict();
const metric = z.number().finite().nullable();
const factsSchema = z.object({
  price:positive,closed:z.number().int().positive(),close:positive,previous:positive,high:positive,low:positive,
  ema:metric,rsi:metric,macd:metric,atr:metric,adx:metric,volumeRatio:metric,
  flow:flow.nullable(),stories:z.array(story).max(5),
  feeds:z.object({latest:z.enum(['ok','stale','unavailable']),important:z.enum(['ok','stale','unavailable']),equation:z.enum(['ok','stale','unavailable'])}).strict(),
}).strict();
export type DeskFacts = z.infer<typeof factsSchema>;
export const verdictSchema = z.object({
  bias:z.enum(['bullish','bearish','neutral']),
  // Numerical claims are rendered from the bound facts only. No links, markup or model-supplied prices.
  text:z.string().trim().min(4).max(240).refine(s=>!/[\p{N}\[\]{}<>%$#`*|\r\n]|https?:|www\./iu.test(s)),
  refs:z.array(z.string().regex(/^e[1-9]$/)).min(1).max(4).refine(a=>new Set(a).size===a.length),
}).strict();
export type Verdict = z.infer<typeof verdictSchema>;
const seat = z.object({role:z.enum(analystRoles),state:z.enum(['ready','missing','local','failed','invalid','stopped']),
  sent:z.boolean(),tokens:z.number().int().nonnegative().nullable(),opinion:verdictSchema.optional()}).strict();
const deskSchema = z.object({version:z.literal(1),runId:z.string().uuid(),snapshotId:z.string().min(1),marketId:z.string(),observedMs:ms,
  language:z.enum(['zh','en']),provider:z.string().min(1).max(200).nullable(),facts:factsSchema,seats:z.array(seat).length(5)}).strict();
export type DeskReview = z.infer<typeof deskSchema>;
export type DeskSeat = DeskReview['seats'][number];
export function allowedEvidence(role:AnalystRole,f:DeskFacts) {
  const tape=f.flow?['e4']:[],wire=f.stories.map((_,i)=>`e${5+i}`),chart=['e1','e2','e3'];
  return role==='chart'?chart:role==='flow'?tape:role==='news'?wire:[...chart,...tape,...wire];
}
export function reviewUsage(review:DeskReview) {
  const sent=review.seats.filter(s=>s.sent);
  return {calls:sent.length,tokens:sent.every(s=>s.tokens!==null)?sent.reduce((n,s)=>n+s.tokens!,0):null};
}
export function validDeskReview(value:unknown,analysis?:Analysis) {
  const read=deskSchema.safeParse(value), chart=analysis?.chart;
  if(!read.success||!chart?.snapshot.candles||chart.snapshot.isDemo)return false;
  const {runId,snapshotId,marketId,observedMs,facts:f,seats,provider}=read.data;
  // ChartRun caps seconds at server time. The original exchange tick can lead that clock
  // by the same bounded skew as the terminal, but never belong to a different candle.
  const lead=Math.floor(observedMs/1000)-chart.snapshot.capturedAt;
  if(runId!==chart.runId||snapshotId!==chart.snapshotId||marketId!==chart.snapshot.market?.id||lead<0||lead>MAX_CLOCK_LEAD/1000
    ||observedMs>=nextCandleTime(chart.snapshot.lastTime,chart.interval)*1000
    ||f.price!==analysis?.price||f.price!==chart.snapshot.candles.at(-1)?.close||f.stories.some(s=>s.time>observedMs||s.time<observedMs-86400000)
    ||new Set(f.stories.map(s=>s.key)).size!==f.stories.length)return false;
  const closed=continuousClosedCandles({interval:analysis.interval,candles:chart.snapshot.candles,updatedAt:chart.snapshot.capturedAt});
  if(closed.length<20||closed.length!==f.closed||closed.at(-1)?.close!==f.close||closed.at(-2)?.close!==f.previous
    ||Math.max(...closed.slice(-20).map(b=>b.high))!==f.high||Math.min(...closed.slice(-20).map(b=>b.low))!==f.low)return false;
  if(f.flow&&(f.flow.first<=observedMs-60000||f.flow.last<f.flow.first||f.flow.last>observedMs||observedMs-f.flow.last>12000))return false;
  return seats.every((s,i)=>s.role===analystRoles[i]&&Boolean(s.opinion)===(s.state==='ready')&&(!s.opinion||s.sent)
    &&(s.sent?!!provider:s.tokens===null)&&(!s.opinion||s.opinion.refs.every(k=>allowedEvidence(s.role,f).includes(k)))
    &&(s.role!=='lead'||!s.opinion||!!seats[0].opinion&&!!seats[3].opinion&&s.opinion.refs.length>=2));
}
