import {observations} from './study-observations.ts';
import {repairArchive} from '../shared/study-archive.ts';
import {selection,taskSchema,type Task,type Page} from '../shared/study-inspection.ts';
import {z} from 'zod';
import {allowedStudyFact as allowedFact,steps,studyTools,toolLabels,type StudyTool,type StudyLookup,type MarketStudy,type Fact,type StudyRequest,type StudyInterval} from '../shared/market-study.ts';
import {nextCandleTime} from '../shared/market-intervals.ts';
import {METHODS,type AnalysisMethod} from '../shared/analysis-method.ts';
import type {AnalystRole} from '../shared/desk-review.ts';
import type {WireService} from './wire.ts';
import {scopeOf} from './desk-facts.ts';
import {tradeQuality} from '../shared/study-quality.ts';
import {archiveFacts,levelStatus} from '../shared/archive-facts.ts';
import {hourMs,levelKinds,levelsMarket,tapeKinds} from '../shared/study-archive.ts';

type NewsAccess=Pick<WireService,'around'|'detail'>;
export type StudySources=Partial<NewsAccess>&{purchasable?:string[];offerRoute?:(path:string)=>Promise<import('../shared/data-market.ts').Route402|undefined>;paid?:{path:string;data:string};read?:(task:Task,signal:AbortSignal)=>Promise<Page>;loadNews?:(s:MarketStudy)=>Promise<void>;history?:MarketStudy[];
  loadSchool?:(s:MarketStudy,school:AnalysisMethod)=>void};

export {allowedFact};

const filters:Record<StudyTool,(f:Fact)=>boolean>={
  inspect:f=>!!f.metric?.startsWith('inspect:'),purchase:()=>false,levels:f=>f.metric==='level',marketHistory:f=>!!f.metric?.startsWith('archive:'),
  price:f=>f.group==='structure'&&!f.metric?.startsWith('bar:'),trades:f=>f.group==='flow'&&f.metric!=='move',depth:f=>f.group==='book',
  contracts:f=>f.group==='derivatives',venues:f=>!!f.members||f.metric==='move'||!!f.metric?.startsWith('delta:'),
  news:f=>f.group==='news',changes:f=>f.group==='change',pace:f=>f.metric==='pace'||f.metric==='speed'||f.metric==='cvd-rate',
  sweeps:f=>!!f.metric?.startsWith('large:'),liquidations:f=>!!f.metric?.startsWith('liq:')||f.metric==='liq-timing'||f.metric==='move',
  walls:f=>['bidWall','askWall'].includes(f.metric??''),sources:f=>f.metric==='source',
  breakout:f=>['break','retest','anchor','anchor-flow','prior-line'].includes(f.metric??'')||!!f.metric?.startsWith('prior:'),
  bars:f=>!!f.metric?.startsWith('bar:'),history:f=>!!f.metric?.startsWith('history:'),
  drawings:f=>f.metric==='anchor'||f.metric==='pattern'||!!f.metric?.startsWith('line:')||!!f.metric?.startsWith('school:'),
};
export function scopeFor(role:AnalystRole,f:Fact){
  if(role==='chart')return f.group==='structure'||f.group==='change'&&!!f.metric?.match(/^(?:post-event|change:(?:close|range|last))/);
  if(role==='news')return f.group==='news';
  if(role==='flow')return ['flow','book','derivatives'].includes(f.group)||f.group==='change'&&!f.metric?.match(/^(?:post-event|change:(?:close|range|last))/);
  return true;
}
// Optional second pass through the public news source: only an existing event
// or this instrument can be queried. A saved follow-up never fetches newer stories.
async function checkSources(s:MarketStudy,wire:StudySources,ref:string|undefined,signal:AbortSignal){
  if(s.parent||!wire.detail)return;
  const stop=s.event?s.from:s.observed;
  const found=s.facts.filter(f=>f.story&&allowedFact(s,f)&&(!ref||f.id===ref)).sort((a,b)=>b.from-a.from);
  let keys=found.map(f=>f.story!).slice(0,2);
  if(!keys.length&&!ref&&wire.around){
    const items=await wire.around(s.market.base,s.from,s.to);
    keys=[...new Set(items.filter(a=>a.time<stop&&scopeOf(a,s.market.base)).map(a=>a.key))].slice(0,2);
  }
  signal.throwIfAborted();
  const results=await Promise.allSettled(keys.map(key=>wire.detail!(key)));
  signal.throwIfAborted();
  for(const [i,result] of results.entries()){
    if(result.status!=='fulfilled'||result.value.stale||result.value.data.key!==keys[i])continue;
    const rows=result.value.data.reports.filter(r=>r.time>=s.from-86400000&&r.time<stop&&scopeOf(r,s.market.base)).sort((a,b)=>a.time-b.time);
    const earliest=rows[0],key=keys[i];if(!earliest||s.facts.length>=800||s.facts.some(f=>f.metric==='source'&&f.story===key))continue;
    const zh=s.language==='zh';
    s.facts.push({id:`f${s.facts.length+1}`,group:'news',fetchedAt:Date.now(),market:s.market.id,story:key,metric:'source',relation:earliest.time<s.from?'before':'during',
      label:((zh?'最早可核对报道':'Earliest verified report')+' · '+earliest.source).slice(0,200),
      value:(zh?earliest.title:earliest.en||earliest.title).slice(0,550),tone:'flat',coverage:'partial',from:earliest.time,to:earliest.time+1});
  }
}

// Re-examine the raw time buckets only when a check calls for it. Never promote
// a sampled print or an incomplete bucket to the peak of an entire window.
function inspectBuckets(s:MarketStudy,tool:StudyTool,market:string){
  if(s.parent||!['trades','pace','liquidations','sweeps'].includes(tool)||s.facts.length>=800)return;
  const venue=s.venues.find(v=>v.market.id===market);
  if(!venue||tradeQuality(s,venue).state!=='full')return;
  const bins=venue.bins,zh=s.language==='zh',metric='detail:'+tool;
  if(s.facts.some(f=>f.market===market&&f.metric===metric))return;
  const rate=(b:typeof bins[number])=>(b.buy+b.sell)*1000/(b.to-b.from);
  const complete=bins.filter(b=>b.covered===b.to-b.from);
  if(!complete.length)return;
  const event=tool==='liquidations'||tool==='sweeps';
  const sample=event?[...(tool==='liquidations'?venue.liquidations:venue.large)].sort((a,b)=>b[3]-a[3])[0]:undefined;
  if(event&&!sample||!event&&complete.reduce((sum,b)=>sum+b.covered,0)!==s.to-s.from)return;
  const bin=sample?complete.find(b=>b.from<=sample[0]&&sample[0]<b.to):complete.reduce((best,b)=>rate(b)>rate(best)?b:best);
  if(!bin||!rate(bin))return;
  const fmt=(v:number)=>v.toLocaleString('en-US',{maximumSignificantDigits:6});
  const label=tool==='liquidations'?(zh?'最大强平样本所在时段':'Largest reported liquidation bucket'):tool==='sweeps'?(zh?'最大单笔样本所在时段':'Largest print sample bucket'):(zh?'成交最快时段':'Peak turnover bucket');
  s.facts.push({id:`f${s.facts.length+1}`,group:'flow',market,label,metric,from:bin.from,to:bin.to,coverage:sample?'partial':'full',
    value:`${fmt(rate(bin))} USD/s · ${zh?'主动买 / 卖':'Buy / sell'} ${fmt(bin.buy)} / ${fmt(bin.sell)} USD`,
    tone:'flat',price:sample?.[2],amount:rate(bin)});
}

const query=z.object({...selection,path:z.string().max(150).optional(),purpose:z.string().trim().min(3).max(200).optional(),tool:z.enum(studyTools),market:z.string().max(90).optional(),ref:z.string().regex(/^f\d+$/).optional(),
  kind:z.enum([...levelKinds,...tapeKinds]).optional(),grain:z.enum(['sample','hour','day']).optional(),
  hoursAgo:z.number().int().min(0).max(87600).optional(),
  school:z.enum(METHODS).optional(),
  refs:z.tuple([z.string().regex(/^f\d+$/),z.string().regex(/^f\d+$/)]).optional(),
  tf:z.custom<StudyInterval>(v=>typeof v==='string'&&Object.hasOwn(steps,v)).optional(),
  field:z.enum(['high','low','close','open']).optional(),offset:z.number().int().min(0).max(10000000).optional(),
  take:z.number().int().min(1).max(40).optional()}).strict();
type Query=z.infer<typeof query>;

// Explicit, comparable observations only. A wall, a price, a speed and a taker
// delta may all have numbers in USD but cannot be compared with each other.
function comparePair(s:MarketStudy,first:Fact,last:Fact){
  const metric=first.metric?.replace(/^history:/,'');
  if(!metric||metric!==last.metric?.replace(/^history:/,'')||first.market!==last.market||first.market!==s.market.id||
     first.coverage!=='full'||last.coverage!=='full'||first.to>last.from||first.to-first.from!==last.to-last.from)return;
  const price=/^(last|close:.+|bar:.+)$/.test(metric);
  const unit=price?s.market.quote:metric.startsWith('delta:')?metric.slice(6):metric==='pace'?'USD/s':undefined;
  const a=price?first.price:first.amount,b=price?last.price:last.amount;
  if(!unit||a==null||b==null)return;
  const code=`pair:${first.id}:${last.id}`;
  const previous=s.facts.find(f=>f.metric===code);if(previous)return previous;
  if(s.parent||s.facts.length>=800)return;
  const zh=s.language==='zh',label=b>a?(zh?'上升':'Higher'):b<a?(zh?'下降':'Lower'):(zh?'不变':'Unchanged');
  const row:Fact={id:`f${s.facts.length+1}`,market:first.market,group:'change',coverage:'full',from:first.from,to:last.to,
    metric:code,change:b-a,tone:b>a?'up':b<a?'down':'flat',label:`${last.label} · ${label}`.slice(0,200),
    value:`${a} → ${b} ${unit} · Δ ${Number((b-a).toPrecision(8))} ${unit} · ${first.id} → ${last.id}`};
  s.facts.push(row);return row;
}

function readBars(s:MarketStudy,request:StudyRequest,q:Query){
  const tf=q.tf??(s.event?'1m':s.tf),field=q.field??'close';
  const metric=`bar:${tf}:${field}`,column={open:1,high:2,low:3,close:4}[field];
  const end=(at:number)=>tf==='30m'?at+1800000:nextCandleTime(at/1000,tf)*1000;
  const cap=s.event?s.to:s.observed;
  const series=(request.data?.series??s.frames)?.find(v=>v.tf===tf)?.bars??(tf===(s.event?'1m':s.tf)?s.series:[]);
  const bars=series.filter(b=>end(b[0])<=cap).reverse().slice(q.offset??0);
  const result:Fact[]=[];
  for(const b of bars.slice(0,q.take??10)){
    let f=s.facts.find(v=>v.metric===metric&&v.from===b[0]);
    if(!f&&(!s.parent||s.frames)&&s.facts.length<800){
      const label=s.language==='zh'?({open:'开盘',close:'收盘',low:'最低',high:'最高'})[field]:field;
      f={id:'f'+(s.facts.length+1),market:s.market.id,from:b[0],to:end(b[0]),group:'structure',metric,coverage:'full',price:b[column],
        label:`${tf} · ${label}`,value:`${b[column]} ${s.market.quote} · OHLCV ${b.slice(1).join(' / ')}`,tone:'flat'};
      s.facts.push(f);
    }
    if(f)result.push(f);
  }
  return {rows:result,more:bars.length>(q.take??10),next:(q.offset??0)+(q.take??10)};
}

// Memory is a view over earlier market observations, never chat text or private notes.
function readHistory(s:MarketStudy,history:MarketStudy[]){
  if(s.parent||s.facts.some(filters.history))return;
  const seen=new Set<string>();
  for(const old of history.slice().reverse()){
    if(old.sessionId!==s.sessionId||old.market.id!==s.market.id||old.tf!==s.tf||old.observed>=(s.event?s.from:s.observed)||seen.has(old.snapshotId))continue;
    if(seen.size>=12)break;
    seen.add(old.snapshotId);
    for(const v of old.facts){
      if(s.facts.length>=800)return;
      if(v.market!==s.market.id||!allowedFact(old,v)||v.to>old.observed+1||!v.metric||!['last','event','oi','obi','delta:USD','pace','bidWall','askWall','liq:short','liq:long'].includes(v.metric))continue;
      s.facts.push({...v,id:`f${s.facts.length+1}`,metric:`history:${v.metric}`,group:'change',relation:undefined,
        label:`${s.language==='zh'?'历史':'Past'} · ${v.label}`.slice(0,200),tone:'flat'});
    }
  }
}

// One bounded capability interface. No question text, recipes or implied follow-up
// calls here: the only selectors are arguments supplied by the active model.
export function purchaseParams(s:MarketStudy,path:string,through?:number){
 const exchange=s.market.id.split(':')[0].replace(/spot$/,'');
 const endTime=String(through??(s.event?s.to:s.observed));
 const params:Record<string,string>=path.endsWith('funding-rate/hist')?{baseCoin:s.market.base,endTime,size:'100'}:path.includes('/etf/')?{}:{symbol:s.symbol.replace('/',''),exchange,interval:s.tf,endTime,size:'100'};
 if(path.endsWith('kline/lists'))params.productType=s.market.kind==='spot'?'SPOT':'SWAP';
 return params;
}
export function openStudyTools(s:MarketStudy,request:StudyRequest,wire:StudySources,signal:AbortSignal,guard:()=>void,progress:(label:string)=>void){
  const log:StudyLookup[]=s.lookups=[];
  const seen=new Set<string>(),visible=new Map<string,Fact>();
  let newsRead=false,sourceReads=0;
  const check=()=>{signal.throwIfAborted();guard();};
  async function execute(raw:unknown,round:number):Promise<string|Record<string,unknown>>{
    check();
    const parsed=query.safeParse(raw);
    if(!parsed.success)return 'invalid_arguments';
    const q=parsed.data,{tool,market,ref,refs,tf,field,school}=q;
    if(market&&!s.venues.some(v=>v.market.id===market))return 'market_unavailable';
    if(market&&market!==s.market.id&&['price','news','sources','bars','drawings','depth','walls','history','breakout'].includes(tool))return 'current_chart_only';
    if(ref&&(tool!=='sources'||!visible.get(ref)?.story))return 'unknown_story';
    if(refs&&(tool!=='changes'||market&&market!==s.market.id||!refs.every(id=>visible.has(id))))return 'invalid_pair';
    if(field&&tool!=='bars'||tf&&tool!=='inspect'&&tool!=='bars'&&tool!=='price'||school&&tool!=='drawings')return 'invalid_selector';
    const levels=tool==='levels',archive=levels||tool==='marketHistory';
    if(!archive&&(q.kind||q.grain||tool!=='inspect'&&q.hoursAgo!=null)||archive&&q.kind&&!(levels?levelKinds:tapeKinds).some(k=>k===q.kind))return 'invalid_selector';
    if(levels&&market&&market!==levelsMarket)return 'hyperliquid_btc_only';
    if(!levels&&q.grain==='sample')return 'invalid_selector';
    if((q.kind==='profile'||q.kind==='heatmap')&&market&&market!==s.market.id)return 'current_chart_only';
    const key=JSON.stringify(q);
    if(seen.has(key))return 'already_read';
    if(log.length>=20||visible.size>=144)return 'capacity';
    seen.add(key);
    const start=Date.now(),zh=s.language==='zh';
    progress(`${zh?'查证':'Check'} ${round} · ${toolLabels[tool][zh?0:1]}${market?' · '+market:''}`);
    if(tool==='purchase'){
      if(!q.path||!q.purpose||!wire.purchasable?.includes(q.path)||request.freeOnly!==false||s.offer||s.parent||!log.some(l=>['inspect','marketHistory','levels'].includes(l.tool)&&l.state!=='full'))return 'free_sources_first_or_not_available';
      const route=await wire.offerRoute?.(q.path);if(!route||signal.aborted||s.offer)return 'quote_unavailable';
      const params=purchaseParams(s,q.path);s.offer={path:q.path,purpose:q.purpose,params:Object.fromEntries(Object.entries(params).filter(([k])=>route.allowed_params.includes(k))),expires:Date.now()+600000};
      log.push({tool,by:'lead',round,refs:[],state:'missing',duration:Date.now()-start});
      return {state:'awaiting_user',round,query:q,refs:[],gaps:['请用免费资料完成本次回答，用户授权后另行继续。']};
    }
    const cap=s.event?s.to:s.observed;
    if(tool==='inspect'){
      const m=q.metric;if(!m)return 'metric_required';
      const target=market??(m==='bands'?levelsMarket:s.market.id),venue=s.venues.find(v=>v.market.id===target);
      if(!venue||m==='bands'&&target!==levelsMarket||venue.market.kind==='spot'&&['oi','oiProfile','bands','forced','funding','ratio'].includes(m))return 'market_unavailable';
      const cut=m==='bands'&&s.event?s.from:cap,to=q.to??cut-(q.hoursAgo??0)*hourMs,from=q.from??(s.event&&to===s.to?s.from:to-hourMs);
      if(m==='coverage'&&s.parent&&!q.hoursAgo&&(q.from==null||q.from===s.from)&&(q.to==null||q.to===s.to)){
        return execute({tool:'trades',market:target},round);
      }
      const maxDays=['funding','ratio'].includes(m)?366:['candles','oi'].includes(m)?3660:m==='heat'?90:8;
      if(to>cut||from>=to||from<1||to-from>maxDays*86400000||q.low&&q.high&&q.low>=q.high)return 'invalid_window';
      if((m==='candles'||m==='oi')&&to-from>10000*steps[tf??'1m'])return 'use_smaller_time_window';
      const job=taskSchema.parse({...Object.fromEntries(Object.keys(selection).map(k=>[k,q[k as keyof Query]])),tool,market:target,tf:tf??'1m',from,to,offset:q.offset??0,take:q.take??20});
      const gaps:string[]=[],refs:string[]=[];
      let next:number|undefined,total:number|undefined;
      const saved=s.facts.filter(f=>f.market===target&&f.metric==='inspect:'+m&&f.from>=from&&f.to<=to);
      const identity=JSON.stringify(job),receipt=s.inspections?.find(i=>i.key===identity);
      if(receipt||!wire.read||s.parent){
        if(!receipt)gaps.push('not_recorded_for_these_parameters');
        else{
          next=receipt.next;total=receipt.total;gaps.push(...receipt.gaps);
          for(const id of receipt.refs){const f=saved.find(v=>v.id===id);if(f&&allowedFact(s,f)&&(visible.has(id)||visible.size<144)){visible.set(id,f);refs.push(id);}}
        }
      }else{
        const page=await wire.read(job,signal);check();total=page.total;
        if(page.note)gaps.push(page.note);
        for(const [a,b] of page.gaps)if(a>=from&&b<=to&&a<b)gaps.push(new Date(a).toISOString()+' – '+new Date(b).toISOString());
        for(const r of observations(s,job,page)){
          if(!allowedFact(s,{...r,id:'f0'})||s.facts.length>=800||visible.size>=144)break;
          let f=saved.find(x=>x.from===r.from&&x.to===r.to&&x.value===r.value&&x.label===r.label);
          if(!f){f={...r,id:'f'+(s.facts.length+1)};s.facts.push(f);}
          visible.set(f.id,f);refs.push(f.id);
        }
        if(page.more&&page.rows.length)next=job.offset+page.rows.length;
        if(s.version===3&&(s.inspections?.length??0)<20)(s.inspections??=[]).push({key:identity,refs:[...refs],next,total,gaps:[...gaps]});
      }
      const state=refs.length?'partial':'missing';
      log.push({tool,by:'lead',market:target,tf,round,refs,state,gaps,detail:m+' · '+new Date(from).toISOString()+' – '+new Date(to).toISOString(),duration:Date.now()-start});
      return {query:job,round,state,total,next,refs,gaps};
    }
    if(archive){
      const metric=q.kind??(levels?'potential':'flow');
      const horizon=levels||metric==='heatmap'?(s.event?s.from:s.observed):cap;
      const cached=levels?s.archive?.levels.potential.length:metric==='heatmap'?s.archive?.heatmap?.length:s.archive?.markets.some(v=>v.hours.some(h=>h[metric as keyof typeof h]));
      if(!cached&&wire.read&&!s.parent){
        const response=await wire.read({tool:levels?'levels':'marketHistory',kind:metric,market:levels?levelsMarket:s.market.id,tf:s.tf,from:Math.max(1,horizon-(levels?8:1)*86400000),to:horizon,offset:0,take:1},signal);check();
        if(response.archive){
          const a=repairArchive(s,response.archive),old=s.archive;
          if(a){
            if(old){a.hosted||=old.hosted;if(!levels)a.levels=old.levels;if(!a.heatmap?.length)a.heatmap=old.heatmap;
              for(const v of old.markets){const found=a.markets.find(t=>t.id===v.id);if(!found)a.markets.push(v);else for(const h of found.hours){const prev=v.hours.find(t=>t.from===h.from&&t.to===h.to);if(prev)Object.assign(h,prev);}}
            }
            s.archive=a;
          }
        }
      }
      const kind=q.kind??(levels?'potential':'flow'),grain=q.grain??(q.hoursAgo!=null?'hour':'day');
      const cut=levels||kind==='heatmap'?(s.event?s.from:s.observed):(s.event?s.to:s.observed);
      const until=cut-(q.hoursAgo??0)*hourMs,offset=q.offset??0,take=q.take??(grain==='hour'?12:24);
      const rows=archiveFacts(s,kind,grain,market).filter(r=>r.to<=until+(r.from===until?1:0)&&allowedFact(s,{...r,id:'f0'}));
      const refs:string[]=[],gaps:string[]=[];
      for(const row of rows.slice(offset,offset+take)){
        let f=s.facts.find(v=>v.market===row.market&&v.metric===row.metric&&v.from===row.from&&v.to===row.to);
        if(!f){
          if(s.facts.length>=800||visible.size>=144){gaps.push('capacity');break;}
          f={...row,id:`f${s.facts.length+1}`};s.facts.push(f);
        }
        if(!visible.has(f.id)&&visible.size>=144){gaps.push('capacity');break;}
        visible.set(f.id,f);refs.push(f.id);
      }
      if(!s.archive)gaps.push('no_archive_in_snapshot');
      else if(levels){
        const l=s.archive.levels;
        if(l.state!=='ready')gaps.push(levelStatus(l.state,zh));
        if(!rows.length||until-rows[0].from>90*60000)gaps.push('no_fresh_snapshot_at_cut');
      }else if(kind!=='heatmap'&&kind!=='profile'){
        const missing=s.venues.filter(v=>(!market||v.market.id===market)&&(['flow','large','depth'].includes(kind)||v.market.kind==='perpetual')&&!rows.some(r=>r.market===v.market.id));
        if(missing.length)gaps.push('no_samples: '+missing.map(v=>v.market.id).join(', '));
      }
      if(!refs.length)gaps.push('no_matching_samples');
      const more=offset+take<rows.length;
      const state=!refs.length?'missing':more||gaps.length||refs.some(k=>visible.get(k)?.coverage!=='full')?'partial':'full';
      log.push({tool,by:'lead',market,round,refs,state,duration:Math.max(0,Date.now()-start)});
      return {query:q,kind,grain,until,round,state,refs,gaps,next:more&&visible.size<144?offset+take:undefined};
    }
    // A timed-out news fetch must never append to the live investigation later.
    if(!s.parent&&(tool==='news'||tool==='sources')){
      const staged={...s,facts:s.facts.slice()};
      const timeout=AbortSignal.timeout(10000),stop=AbortSignal.any([timeout,signal]);
      const load=async()=>{
        if(!newsRead)await wire.loadNews?.(staged);
        stop.throwIfAborted();
        if(tool==='sources'&&sourceReads++<3)await checkSources(staged,wire,ref,stop);
      };
      let abort:()=>void=()=>{};
      try{
        await Promise.race([load(),new Promise<never>((_,reject)=>{abort=()=>reject(stop.reason);stop.addEventListener('abort',abort,{once:true});})]);
        check();stop.throwIfAborted();s.facts=staged.facts;newsRead=true;
      }catch{check();return timeout.aborted?'tool_timeout':'source_unavailable';}
      finally{stop.removeEventListener('abort',abort);}
    }
    if(tool==='history')readHistory(s,wire.history??[]);
    if(school&&!s.parent){
      try{wire.loadSchool?.(s,school);}catch{check();}
    }
    inspectBuckets(s,tool,market??s.market.id);
    const story=ref?visible.get(ref)?.story:undefined;
    const pair=refs?comparePair(s,visible.get(refs[0])!,visible.get(refs[1])!):undefined;
    const found=refs?pair?[pair]:[]:tool==='bars'?[]:s.facts.filter(f=>!f.metric?.startsWith('archive:')&&(filters[tool](f)||f.metric==='detail:'+tool)&&(!market||f.market===market)&&(!story||f.story===story)&&
      (!school||f.metric==='school:'+school)&&(!tf||f.metric?.endsWith(':'+tf)||f.label===tf||f.label.startsWith(tf+' · ')));
    if(Date.now()-start>10000)return 'tool_timeout';
    const valid=found.filter(f=>allowedFact(s,f));
    // The tape also contains several per-venue speed and print records. Do
    // not bury the two totals and comparable deltas behind those on page 2.
    if(!market&&(tool==='trades'||tool==='venues')){
      const priority=(f:Fact)=>f.members?0:f.metric?.startsWith('delta:')?1:2;
      valid.sort((a,b)=>priority(a)-priority(b));
    }
    const offset=q.offset??0,take=q.take??32;
    const page=tool==='bars'?readBars(s,request,q):{rows:valid.slice(offset,offset+take),more:valid.length>offset+take,next:offset+take};
    const matches:Fact[]=[];
    for(const f of page.rows){
      if(!allowedFact(s,f)||(!visible.has(f.id)&&visible.size>=144))continue;
      visible.set(f.id,f);matches.push(f);
    }
    const state=!matches.length?'missing':page.more||matches.length<page.rows.length||found.length>valid.length||matches.some(f=>f.coverage!=='full')?'partial':'full';
    log.push({tool,by:'lead',market,tf,school,round,refs:matches.map(f=>f.id),state,duration:Math.max(0,Date.now()-start)});
    return {query:q,round,state,refs:matches.map(v=>v.id),next:page.more&&visible.size<144?page.next:undefined,
      gaps:found.filter(v=>v.coverage==='missing').slice(0,12).map(v=>[v.market,v.label,v.value])};
  }
  return {visible,execute,log};
}

