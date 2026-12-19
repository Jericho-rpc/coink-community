import {metrics} from './study-inspection.ts';
import {z} from 'zod';
import {analystRoles} from './desk-review.ts';
import {wireKey} from './wire.ts';
import {validTimeZone} from './market-time.ts';
import {METHODS} from './analysis-method.ts';
import {studyArchive,validArchive} from './study-archive.ts';

// Cross-frame and storage contract. Times are UTC milliseconds, windows are [from,to).
export const steps = {'1m':60000,'3m':180000,'5m':300000,'15m':900000,'30m':1800000,'1h':3600000,'2h':7200000,'4h':14400000,'6h':21600000,'8h':28800000,'12h':43200000,'3d':259200000,'1d':86400000,'1w':604800000,'1M':0} as const;
export type StudyInterval = keyof typeof steps;
const tf=z.enum(Object.keys(steps) as [StudyInterval,...StudyInterval[]]);
const n=z.number().finite().nonnegative().max(1e24), p=n.positive(), time=z.number().int().positive().max(8.64e15);
const pricePoint=z.tuple([time,p]);
const candle=z.tuple([time,p,p,p,p,n]).refine(([,o,h,l,c])=>l<=Math.min(o,c)&&h>=Math.max(o,c));
export type StudyBar=z.infer<typeof candle>;
const windowShape={from:time,to:time};
export type StudyWindow={from:number;to:number};
export type ResearchLine={kind:'level'|'trend'|'zone';first:[number,number];last:[number,number];label:string};
export type StudyFocus=StudyWindow & {market:string;interval:string;price?:number;label?:string;overlay?:ResearchLine[]};
const id=z.string().regex(/^[a-z0-9]+:[a-zA-Z0-9_.\/-]{1,65}$/);
const coin=z.string().regex(/^[A-Z0-9]{1,20}$/);
const market=z.object({id,base:coin,quote:coin,kind:z.enum(['spot','perpetual'])}).strict();
export type StudyMarket=z.infer<typeof market>;
// Use the exchange's instrument, not a display symbol. Contract aliases stay venue-specific.
export function matchesInstrument(m:StudyMarket){
  const [venue,raw]=m.id.split(':'),base=m.base,quote=m.quote;
  const spot=venue==='coinbase'||venue.endsWith('spot');
  if(spot!==(m.kind==='spot')||!raw)return false;
  const pair=base+quote,s=raw.toUpperCase();
  switch(venue){
    case 'coinbase':return quote==='USD'&&s===base+'-USD';
    case 'deribit':return quote==='USD'&&s===base+'-PERPETUAL'||quote==='USDC'&&s===base+'_USDC-PERPETUAL';
    case 'hyperliquid':return quote==='USD'&&(s===base+'-PERP'||s==='K'+base+'-PERP');
    case 'kraken':case 'krakenspot':return quote==='USD'&&s.replace(/^PF_/,'').replace('/','').replace(/^XBT/,'BTC')===pair;
    case 'kucoin':return quote==='USDT'&&s.replace(/^XBT/,'BTC')===pair+'M';
    case 'kucoinspot':case 'htx':return quote==='USDT'&&s===base+'-USDT';
    case 'gateio':case 'gateiospot':case 'mexc':return quote==='USDT'&&s===base+'_USDT';
    case 'okx':case 'okxspot':return s===base+'-'+quote+(spot?'':'-SWAP');
    case 'binance':case 'binancespot':case 'bybit':case 'bybitspot':case 'bitget':case 'bitgetspot':case 'htxspot':
      return s===pair||!spot&&['1000','10000','1000000'].some(k=>s===k+pair);
    default:return false;
  }
}
const bucket=z.object({...windowShape,buy:n,sell:n,covered:z.number().int().nonnegative(),recovered:z.boolean()}).strict();
export type StudyBucket=z.infer<typeof bucket>;
const activity=z.object({market,online:z.boolean(),bins:z.array(bucket).max(120),
  preceding:bucket.optional(),
  // Explicit sampling, never relabel prints as full market coverage.
  sampled:z.boolean().optional(),firstMove:pricePoint.optional(),moveBase:pricePoint.optional(),
  oi:z.array(pricePoint).max(2).optional(), funding:z.tuple([time,z.number().finite().min(-2).max(2)]).optional(),
  liquidations:z.array(z.tuple([time,z.enum(['long','short']),p,p])).max(60),
  large:z.array(z.tuple([time,z.enum(['buy','sell']),p,p])).max(12)}).strict();
export type StudyActivity=z.infer<typeof activity>;
const book=z.object({at:time,bid:n,ask:n,bidWall:z.tuple([p,p]).optional(),askWall:z.tuple([p,p]).optional()}).strict();
export type StudyBook=z.infer<typeof book>;
export const studyData=z.object({market,interval:tf,observed:time,received:time.optional(),price:p.optional(),...windowShape,
  event:z.boolean(),zone:z.string().min(1).max(80),
  series:z.array(z.object({tf,bars:z.array(candle).max(500)}).strict()).min(1).max(7),
  venues:z.array(activity).min(1).max(40),books:z.array(book).max(2),archive:studyArchive.optional(),
  profile:z.object({...windowShape,step:p,rows:z.array(z.tuple([p,n,n])).max(2000)}).strict().optional(),
  absorption:z.array(z.tuple([time,z.enum(['buy','sell']),p,p])).max(12),
  icebergs:z.array(z.tuple([time,z.enum(['buy','sell']),p,p])).max(12),
  // Visible line coordinates only. Never include private notes or hand-drawn labels.
  lines:z.array(z.object({kind:z.enum(['trend','level','fvg']),side:z.enum(['support','resistance']),first:pricePoint,last:pricePoint}).strict()).max(30),
}).strict();
export type StudyData=z.infer<typeof studyData>;
// quick/deep stay readable for saved conversations. New model requests use one investigator.
export const studyMode=z.enum(['local','quick','deep','agent']);
export const agentTurnLimit=5;
export type StudyMode=z.infer<typeof studyMode>;
const role=z.enum(analystRoles);
export const studyDelta=z.object({role,channel:z.enum(['thinking','summary','answer','discard']),text:z.string().max(32768)}).strict();
export type StudyDelta=z.infer<typeof studyDelta>;
export const studyRunMs=300_000;
// Transport guard, not a target length. Leave room for long English as well as
// Chinese answers within the 30k-token research budget, including JSON overhead.
export const studyTextLimit=256_000;
export const modelId=z.string().regex(/^[a-zA-Z0-9_-]{1,48}$/);
export const studyEffort=z.enum(['off','low','high','max']);
export type StudyEffort=z.infer<typeof studyEffort>;
export const studyPreferences=z.object({modelId:modelId.optional(),effort:studyEffort.optional(),fallbackId:modelId.optional()}).strict()
  .refine(p=>!p.fallbackId||p.fallbackId!==p.modelId);
export type StudyPreferences=z.infer<typeof studyPreferences>;
export const assignments=z.object({chart:modelId.optional(),flow:modelId.optional(),news:modelId.optional(),challenge:modelId.optional(),lead:modelId.optional()}).strict();
export type Assignments=z.infer<typeof assignments>;
export const studyRequest=z.object({version:z.union([z.literal(2),z.literal(3)]),verify:z.enum([...metrics,'levels']).optional(),freeOnly:z.boolean().optional(),receipt:z.string().uuid().optional(),language:z.enum(['zh','en']),mode:studyMode,roles:assignments,preferences:studyPreferences.optional(),stream:z.boolean().optional(),
  data:studyData.optional(),reuse:z.string().uuid().optional(),compare:z.string().uuid().optional(),
  chartRef:z.object({runId:z.string().min(1).max(200),snapshotId:z.string().min(1).max(240),revision:z.number().int().positive(),object:z.string().max(100).optional()}).strict().optional(),
  draw:z.boolean().optional()}).strict().refine(r=>Boolean(r.data)!==Boolean(r.reuse)&&!(r.reuse&&(r.compare||r.draw||r.chartRef)));
export type StudyRequest=z.infer<typeof studyRequest>;
export const studyTools=['price','trades','depth','contracts','venues','news','changes','pace','sweeps','liquidations','walls','sources','breakout','bars','drawings','history','levels','marketHistory','inspect','purchase'] as const;
export type StudyTool=typeof studyTools[number];
export const toolLabels:Record<StudyTool,[string,string]>={
  price:['价格与结构','Price & structure'],trades:['主动成交','Taker flow'],depth:['盘口与足迹','Depth & footprint'],
  contracts:['持仓与费率','Open interest & funding'],venues:['跨所时序','Venue timing'],news:['事件时间线','News timeline'],
  changes:['快照对照','Snapshot comparison'],pace:['等长窗口成交速度','Matched window pace'],sweeps:['大额成交时序','Large trades'],
  liquidations:['强平与价格先后','Liquidation timing'],walls:['挂单墙变化','Wall changes'],sources:['核对报道来源','Check news sources'],breakout:['突破与回落','Breakout & retracement'],
  bars:['逐根 K 线','Closed bars'],drawings:['图形与锚点','Chart anchors'],history:['事件记录','Event history'],
  inspect:['按需历史调查','Historical inspection'],purchase:['申请付费查询','Request paid data'],levels:['历史强平价位与止损止盈','Historical liquidation and trigger levels'],marketHistory:['历史成交、盘口与合约','Market history'],
};
const reference=z.string().regex(/^f\d+$/);
const lookup=z.object({tool:z.enum(studyTools),by:z.union([role,z.literal('auto')]),market:id.optional(),
  round:z.number().int().min(1).max(agentTurnLimit).optional(),tf:tf.optional(),school:z.enum(METHODS).optional(),
  detail:z.string().max(160).optional(),gaps:z.array(z.string().max(160)).max(50).optional(),refs:z.array(reference).max(48),state:z.enum(['full','partial','missing']),duration:n}).strict();
export type StudyLookup=z.infer<typeof lookup>;
export const factGroups=['structure','flow','book','derivatives','news','change'] as const;
const evidence=z.object({id:z.string().regex(/^f\d+$/),group:z.enum(factGroups),market:id,...windowShape,
  label:z.string().max(200),value:z.string().max(600),tone:z.enum(['up','down','flat','unknown']),
  coverage:z.enum(['full','partial','missing']),price:p.optional(),story:z.string().regex(wireKey).optional(),members:z.array(id).max(40).optional(),
  fetchedAt:time.optional(),relation:z.enum(['before','during','after']).optional(),metric:z.string().max(100).optional(),amount:z.number().finite().optional(),change:z.number().finite().optional()}).strict();
export type Fact=z.infer<typeof evidence>;
// A document describes presentation, never a required thesis or section order.
// Only the outer transport budget and the snapshot bound the amount of content.
export const studyBlockTypes=['text','table','metrics','timeline','news','chart'] as const;
// Paint is optional metadata. It never changes the answer used for copying,
// search, follow-ups or citations. Ambiguous matches are left unpainted.
const studyHighlight=z.object({phrase:z.string().trim().min(1).max(80),tone:z.enum(['up','down','risk','key'])}).strict();
export type StudyHighlight=z.infer<typeof studyHighlight>;
export function studyHighlights(text:string,raw:unknown):StudyHighlight[]{
  if(!text||!Array.isArray(raw))return [];
  const selected:StudyHighlight[]=[],ranges:{start:number;end:number}[]=[];
  for(const entry of raw.slice(0,12)){
    const parsed=studyHighlight.safeParse(entry);
    if(!parsed.success)continue;
    const {phrase}=parsed.data,start=text.indexOf(phrase),end=start+phrase.length;
    if(start<0||start!==text.lastIndexOf(phrase)||ranges.some(r=>start<r.end&&end>r.start))continue;
    ranges.push({start,end});selected.push(parsed.data);
  }
  return selected;
}
export const studyBlock=z.object({type:z.enum(studyBlockTypes),text:z.string(),refs:z.array(reference),
  highlights:z.array(studyHighlight).max(12).optional(),
  unresolved:z.number().int().positive().optional(),compareFlow:z.literal(true).optional()}).strict().refine(b=>!!b.text.trim()||b.refs.length>0);
export type StudyBlock=z.infer<typeof studyBlock>;
export const blockRefs=(blocks:StudyBlock[])=>[...new Set(blocks.flatMap(b=>b.refs))];
export function blockText(blocks:StudyBlock[]){
  return blocks.map(b=>[b.text,b.refs.length?b.refs.map(id=>`[${id}]`).join(' '):''].filter(Boolean).join('\n')).join('\n\n');
}
export function canDisplayFact(type:StudyBlock['type'],f:Fact){
  return f.coverage!=='missing'&&f.relation!=='after'&&(type!=='news'||!!f.story);
}
export const studyFactLabel=(f:Fact)=>`${f.market} · ${f.label}`;
export const studyFactDetail=(f:Fact)=>`${f.value} · ${f.coverage} · ${new Date(f.from).toISOString()} – ${new Date(f.to).toISOString()}${f.story?' · '+f.story:''}`;
export function allowedStudyFact(s:Pick<MarketStudy,'event'|'to'|'from'|'observed'>,f:Fact){
  const cut=s.event?s.to:s.observed;
  return canDisplayFact('text',f)&&f.from<=cut&&f.to<=cut+(f.from===cut?1:0)&&
    (f.group!=='news'||!!f.story&&f.from<(s.event?s.from:s.observed))&&(!s.event||f.group!=='change'&&f.relation!=='during'&&f.to<=s.to);
}
export const studyPresentation=z.object({blocks:z.array(studyBlock).min(1),facts:z.array(evidence).max(800),zone:z.string().refine(validTimeZone)}).strict().refine(p=>{
  const byId=new Map(p.facts.map(f=>[f.id,f]));
  return byId.size===p.facts.length&&byId.size===blockRefs(p.blocks).length&&p.blocks.every(b=>b.refs.every(id=>{
    const fact=byId.get(id);return !!fact&&canDisplayFact(b.type,fact);
  }));
});
export type StudyPresentation=z.infer<typeof studyPresentation>;
export const opinionSchema=z.object({bias:z.enum(['bullish','bearish','mixed','unclear']).optional(),
  refs:z.array(reference),counter:reference.nullable(),
  explanation:z.string().min(1).max(studyTextLimit),watch:reference.nullable(),
  blocks:z.array(studyBlock).min(1).optional(),
  claims:z.array(z.object({text:z.string().min(2).max(studyTextLimit),refs:z.array(reference).min(1),kind:z.enum(['interpretation','counter','limit','hypothesis'])}).strict()).min(1).optional()}).strict().refine(o=>{
    if(!o.blocks)return !!o.bias&&!!o.explanation.trim()&&!!o.refs.length;
    const refs=blockRefs(o.blocks);
    return !o.claims&&o.counter===null&&o.watch===null&&o.explanation===blockText(o.blocks)&&refs.length===o.refs.length&&refs.every((id,i)=>o.refs[i]===id);
  });
export type StudyOpinion=z.infer<typeof opinionSchema>;
const reader=z.object({role,model:z.string().max(200),effort:studyEffort.optional(),sent:z.boolean(),state:z.enum(['ready','missing','failed','invalid','stopped']),
  calls:z.number().int().min(0).max(agentTurnLimit).optional(),
  issue:z.enum(['length','interrupted','timeout','format','references','bias','counter','watch','wording','support','budget','busy','input','unavailable']).optional(),
  firstMs:n.optional(),answerMs:n.optional(),inputTokens:n.optional(),outputTokens:n.optional(),cachedTokens:n.optional(),
  thinkingParts:n.optional(),answerParts:n.optional(),omitted:n.optional(),skipped:z.enum(['scope','evidence','dependency']).optional(),
  tokens:z.number().int().nonnegative().nullable(),duration:n,reported:z.string().min(1).max(200).optional(),opinion:opinionSchema.optional()}).strict();
export type StudySeat=z.infer<typeof reader>;
export const studyMark=z.object({kind:z.enum(['level','trend','zone']),refs:z.array(reference).min(1).max(2)}).strict();
export type StudyMark=z.infer<typeof studyMark>;
export function verifiedModelMix(seats:StudySeat[]){
  const done=seats.filter(r=>r.opinion&&r.sent&&r.reported);
  return seats.at(-1)?.role==='lead'&&seats.at(-1)?.state==='ready'&&new Set(done.map(r=>r.model.toLowerCase())).size>1&&new Set(done.map(r=>r.reported!.toLowerCase())).size>1;
}
// Store the prompt once per investigation. The transcript contains public research
// inputs and tool receipts, never transport headers, credentials or reasoning streams.
const auditTurn=z.object({round:n,model:z.string().max(200),fallback:z.boolean(),duration:n,
  state:z.enum(['query','repair','answer','partial','missing','failed','switch']),
  inputTokens:n.optional(),outputTokens:n.optional(),cachedTokens:n.optional(),costCny:n.optional(),
  input:z.string(),reply:z.string().optional(),errors:z.array(z.string()).optional(),
  tools:z.array(z.object({duration:n,result:z.string()}).strict()).max(5)}).strict();
export type AuditTurn=z.infer<typeof auditTurn>;
const audit=z.object({system:z.string(),finalSuffix:z.string(),boundary:z.string(),turns:z.array(auditTurn).max(agentTurnLimit),
  gaps:z.array(z.string()),partial:z.boolean(),switched:z.boolean()}).strict();
export const studySchema=z.object({offer:z.object({path:z.string().max(150),purpose:z.string().max(200),expires:time,params:z.record(z.string(),z.string())}).strict().optional(),frames:studyData.shape.series.optional(),version:z.union([z.literal(2),z.literal(3)]),requestId:z.string().uuid(),sessionId:z.string().uuid(),snapshotId:z.string().uuid(),
  audit:audit.optional(),archive:studyArchive.optional(),
  inspections:z.array(z.object({key:z.string().max(1200),refs:z.array(z.string().max(12)).max(44),next:n.optional(),total:n.optional(),gaps:z.array(z.string().max(160)).max(42)}).strict()).max(20).optional(),
  symbol:z.string(),interval:z.string(),mode:studyMode,language:z.enum(['zh','en']),market,tf,...windowShape,observed:time,zone:z.string(),event:z.boolean(),
  facts:z.array(evidence).max(800),series:z.array(candle).max(500),venues:z.array(activity).max(40),seats:z.array(reader).max(5),
  lookups:z.array(lookup).max(24).optional(),
  marks:z.array(studyMark).max(6).optional(),
  context:z.object({question:z.string().max(20000),answer:z.string().max(studyTextLimit).optional(),at:time}).strict().optional(),
  parent:z.string().uuid().optional(),comparison:z.string().uuid().optional(),chartRef:z.string().optional(),
  crossChecked:z.boolean(),question:z.string().max(20000)}).strict();
export type MarketStudy=z.infer<typeof studySchema>;
// Coordinates always come from the original same-market evidence, never from model text.
export function researchLine(s:MarketStudy,mark:StudyMark):ResearchLine|undefined{
  if(mark.refs.length!==(mark.kind==='level'?1:2))return;
  const [a,second]=mark.refs.map(id=>s.facts.find(f=>f.id===id&&f.market===s.market.id&&f.coverage!=='missing'&&f.relation!=='after'&&f.price&&f.to<=(s.event?s.to:s.observed)+1));
  const b=mark.kind==='level'?a:second;
  const at=(f:Fact)=>/^(?:line:|close:|prior:|bidWall|askWall|prior-line)/.test(f.metric??'')?f.to-1:f.from;
  if(!a?.price||!b?.price||mark.kind==='trend'&&at(a)>=at(b)||mark.kind==='zone'&&a.price===b.price)return;
  return {kind:mark.kind,first:[at(a),a.price],last:[at(b),b.price],label:mark.refs.join(' · ')};
}
export function researchFocus(s:MarketStudy):StudyFocus|undefined{
  const overlay=s.marks?.map(m=>researchLine(s,m)).filter((v):v is ResearchLine=>!!v);
  if(!overlay?.length)return;
  const times=overlay.flatMap(v=>[v.first[0],v.last[0]]);
  return {market:s.market.id,interval:s.tf,from:Math.min(s.from,...times),to:Math.max(s.to,...times.map(v=>v+1)),overlay};
}
export function validStudy(value:unknown,sessionId:string,requestId?:string):value is MarketStudy {
  const parsed=studySchema.safeParse(value);if(!parsed.success)return false;
  const s=parsed.data,byId=new Map(s.facts.map(f=>[f.id,f])),ids=new Set(byId.keys());
  const returned=new Set(s.lookups?.flatMap(q=>q.refs));
  return validArchive(s)&&s.sessionId===sessionId&&validTimeZone(s.zone)&&(!requestId||requestId===s.requestId)&&s.from<s.to&&s.to<=s.observed+1&&ids.size===s.facts.length&&
    (!s.marks||s.mode==='agent'&&!!s.seats[0]?.opinion&&s.marks.every(m=>m.refs.every(k=>returned.has(k))&&!!researchLine(s,m)))&&
    (s.mode!=='agent'||s.seats.every(r=>r.sent===!!r.calls&&(!r.opinion||[...r.opinion.refs,r.opinion.counter,r.opinion.watch].every(k=>k===null||returned.has(k))))&&
      !!s.lookups?.every(q=>q.by==='lead'&&!!q.round&&q.round<=(s.seats[0]?.calls??0)))&&
    s.symbol.replace('/','')===s.market.base+s.market.quote&&matchesInstrument(s.market)&&s.interval===(['30m','3m','2h','6h','8h','12h','3d'].includes(s.tf)?'1m':s.tf)&&
    new Set(s.venues.map(v=>v.market.id)).size===s.venues.length&&s.venues.every(v=>matchesInstrument(v.market)&&v.market.base===s.market.base&&
      (!v.preceding||!v.sampled&&v.preceding.to===s.from&&s.from-v.preceding.from===s.to-s.from&&v.preceding.covered===s.to-s.from)&&
      v.bins.every((b,i)=>b.from>=(i?v.bins[i-1].to:s.from)&&b.to>b.from&&b.to<=s.to&&b.covered<=b.to-b.from&&(!v.sampled||!b.covered)))&&
    (!s.lookups||s.lookups.every(q=>(!q.market||s.venues.some(v=>v.market.id===q.market))&&q.refs.every(k=>ids.has(k))))&&
    s.venues.some(v=>v.market.id===s.market.id&&v.market.quote===s.market.quote)&&s.facts.every(f=>f.from<f.to&&(f.members?
      f.market===f.metric&&['aggregate:spot','aggregate:perpetual'].includes(f.market)&&new Set(f.members).size===f.members.length&&
      f.members.every(id=>s.venues.some(v=>v.market.id===id&&'aggregate:'+v.market.kind===f.market)):
      s.venues.some(v=>v.market.id===f.market)))&&
    s.seats.length===(s.mode==='local'?0:s.mode==='deep'?5:1)&&s.seats.every((r,i)=>r.role===(s.mode==='deep'?analystRoles[i]:'lead')&&
      (r.state==='ready')===!!r.opinion&&(!r.opinion||r.sent&&[...r.opinion.refs,r.opinion.counter,r.opinion.watch].every(k=>k===null||ids.has(k))&&
        (!r.opinion.blocks||r.opinion.blocks.every(b=>b.refs.every(id=>{
          const f=byId.get(id);return !!f&&canDisplayFact(b.type,f)&&allowedStudyFact(s,f);
        })))&&
        (!r.opinion.claims||r.opinion.claims.every(c=>c.refs.every(k=>r.opinion!.refs.includes(k)))&&r.opinion.explanation===r.opinion.claims.map(c=>c.text).join('\n'))))&&
    (!s.crossChecked||s.mode==='deep'&&verifiedModelMix(s.seats));
}
