import {studyData,steps,type StudyBar,type StudyData,type StudyWindow,type StudyInterval,type StudyActivity,type StudyFocus} from '../../shared/market-study';
import {nextCandleTime} from '../../shared/market-intervals';
import type {TerminalFrame,TerminalTrade} from '../../shared/terminal-feed';
import type {MapSend} from '../components/LiquidityMap';
import {marketAutoDrawings} from '../components/market-auto-drawings';
import type {Market} from '../api';
import {directGet,feedTarget,readBars} from './mapper';
import {marketTimeZoneLabel} from '../../shared/market-time';
import {repairArchive,validArchive} from '../../shared/study-archive';

export type StudyBridge={frame:TerminalFrame;send:MapSend};
export function studyMarketId(m:Market){const v=m.market;return v?`${v.exchange}${v.type==='spot'?'spot':''}:${v.exchangeSymbol}`:'';}
export function requestWindow(map:StudyBridge,range:StudyWindow|undefined,observed:number,signal:AbortSignal){
  const requestId=crypto.randomUUID(),key=map.frame.id+'|'+map.frame.interval;
  return new Promise<StudyData>((resolve,reject)=>{
    const stop=()=>{clearTimeout(timer);window.removeEventListener('coink:study-result',receive);signal.removeEventListener('abort',fail);};
    const fail=()=>{stop();reject(Error('行情窗口不可用 / Market window unavailable'));};
    const receive=(event:Event)=>{
      const msg=(event as CustomEvent).detail;
      if(msg?.key!==key||msg.requestId!==requestId||msg.action!=='collected')return;
      // Historical inputs are optional; a malformed remote sample must not
      // make a valid live snapshot unavailable or bypass the server's checks.
      let result=studyData.safeParse(msg.data);
      if(msg.data?.archive&&(!result.success||!validArchive(result.data))){
        const core=studyData.safeParse({...msg.data,archive:undefined});
        if(core.success)result=studyData.safeParse({...core.data,archive:repairArchive(core.data,msg.data.archive)});
      }
      if(!result.success||result.data.market.id!==map.frame.id||result.data.interval!==map.frame.interval||result.data.observed!==observed){fail();return;}
      const data=result.data,tf=data.interval;
      if(!range){
        const own=data.series.find(s=>s.tf===tf),rows=map.frame.rows;
        if(!own||!rows.length||map.frame.instrument!==map.frame.id||map.frame.seriesInterval!==tf||!steps[tf]||rows.at(-1)?.[0]!==Math.floor(observed/steps[tf])*steps[tf])return fail();
        // The terminal may have advanced while the worker answered. Freeze the displayed frame.
        own.bars=rows.slice(0,-1) as StudyBar[];data.price=rows.at(-1)![4];
      }
      stop();resolve({...data,received:map.frame.received});
    };
    const timer=setTimeout(fail,31000);
    window.addEventListener('coink:study-result',receive);signal.addEventListener('abort',fail,{once:true});
    if(signal.aborted)return fail();
    map.send('collect',{key,requestId,observed,received:map.frame.received,range,zone:marketTimeZoneLabel});
  });
}

// The independent TradingView panes already have a live price feed. Fetch only closed history.
export async function directStudy(m:Market,range:StudyWindow|undefined,observed:number,trades:TerminalTrade[],signal:AbortSignal,frozen=false):Promise<StudyData>{
  const v=m.market!;if(!v||m.isDemo)throw Error('缺少市场标识 / Missing market ID');
  const interval=m.interval as import('../../shared/types').Interval,market={id:studyMarketId(m),base:v.base,quote:v.quote,kind:v.type};
  const end=Math.floor(observed/1000)*1000;
  const {from,to}=range??{from:end-60000,to:end},cut=range?to:observed;
  const frames=[...new Set([interval,...(frozen?[]:['1m','5m','15m','1h','4h','1d'] as const)])];
  const series=await Promise.all(frames.map(async tf=>{
    const bars:StudyBar[]=[];
    const source=tf===interval&&(!range||m.candles[0]?.time*1000<=from)||frozen?m.candles:
      await readBars(feedTarget(m.symbol,tf,v.exchange,v.type),directGet(signal,25000),300,cut).then(r=>r.candles).catch(()=>[]);
    for(const r of source.slice(-500))if(nextCandleTime(r.time,tf as typeof interval)*1000<=cut)bars.push([r.time*1000,r.open,r.high,r.low,r.close,r.volume]);
    return {tf:tf as StudyInterval,bars};
  }));
  const bins:StudyActivity['bins']=[],seen=new Set<string>();
  for(const r of [...trades].sort((a,b)=>a.time-b.time)){
    if(seen.has(r.id)||r.time<from||r.time>=to)continue;seen.add(r.id);
    const start=from+Math.floor((r.time-from)/10000)*10000;
    if(bins.at(-1)?.from!==start)bins.push({from:start,to:Math.min(to,start+10000),buy:0,sell:0,covered:0,recovered:false});
    bins.at(-1)![r.side]+=r.size*r.price;
  }
  return {market,interval,observed,price:range?undefined:m.candles.at(-1)?.close,from,to,zone:marketTimeZoneLabel,event:!!range,series,books:[],icebergs:[],absorption:[],
    venues:[{market,online:!frozen,sampled:true,bins,liquidations:[],large:[]}],
    lines:range?[]:marketAutoDrawings(m.candles,interval,observed/1000).map(l=>({kind:l.kind,side:l.side,first:[l.first.time*1000,l.first.price],last:[l.last.time*1000,l.last.price]}))};
}
export function pickWindow(a:number,b:number,market:string,interval:StudyInterval,at:number):StudyFocus|undefined{
  const from=Math.min(a,b)*1000,end=Math.max(a,b),to=Math.min(Math.floor(at/1000)*1000,interval==='30m'?end*1000+steps[interval]:nextCandleTime(end,interval)*1000);
  if(from<to)return {from,to,market,interval};
}

import {blank,pageSchema,type Challenge,type Page} from '../../shared/study-inspection';
import {MAP_ENTRY} from '../../shared/liquidity-map';
import {TERMINAL_CHANNEL} from '../../shared/terminal-feed';
import {getScopedItem,requestWorkspaceId} from '../storage';
// A single lazily mounted reader per independent study. The integrated terminal
// always uses its running worker. Never query a recording server or paid pass.
const readers=new WeakMap<AbortSignal,Promise<StudyBridge>>();
function independent(base:string,signal:AbortSignal){
 const held=readers.get(signal);if(held)return held;
 const reader=new Promise<StudyBridge>((resolve,reject)=>{
   const frame=document.createElement('iframe'),owner=requestWorkspaceId();
   frame.hidden=true;frame.name='coink-map:'+(owner??'community');frame.referrerPolicy='no-referrer';
   const close=()=>{window.removeEventListener('message',receive);frame.remove();reject(Error('closed'));};
   let started=false;
   function receive(e:MessageEvent){
     if(e.origin!==location.origin||e.source!==frame.contentWindow||e.data?.channel!==TERMINAL_CHANNEL||owner!==requestWorkspaceId())return;
     const f=e.data.frame;
     if(!started&&e.data.action==='frame'&&f?.base===base&&f.id&&f.interval){
       started=true;resolve({frame:f,send:(action,payload)=>frame.contentWindow?.postMessage({channel:TERMINAL_CHANNEL,action,...payload},location.origin)});
     }
     if(e.data.action==='inspected')window.dispatchEvent(new CustomEvent('coink:study-result',{detail:e.data}));
   }
   window.addEventListener('message',receive);signal.addEventListener('abort',close,{once:true});
   frame.src=MAP_ENTRY+'?source=browser&tour=0&coin='+encodeURIComponent(base)+(getScopedItem('coink:hosted-levels')==='0'?'&history=off&levels=off':'');
   document.body.append(frame);
 });readers.set(signal,reader);return reader;
}
export async function inspectMarket(c:Challenge,map:StudyBridge|undefined,m:Market|null|undefined,signal:AbortSignal):Promise<Page>{
 const stop=AbortSignal.any([signal,AbortSignal.timeout(28500)]);
 if(signal.aborted||!map&&m&&m.market?.base!==c.base||map&&map.frame.base!==c.base)return blank('cancelled');
 try{
   const bridge=map??await Promise.race([independent(c.base,signal),new Promise<never>((_,reject)=>stop.addEventListener('abort',()=>reject(Error('timeout')),{once:true}))]);
   const key=bridge.frame.id+'|'+bridge.frame.interval;
   return await new Promise<Page>(resolve=>{
     function finish(page:Page){window.removeEventListener('coink:study-result',receive);stop.removeEventListener('abort',cancel);resolve(page);}
     function cancel(){bridge.send('inspect-stop',{id:c.id});finish(blank('timeout'));}
     function receive(e:Event){const msg=(e as CustomEvent).detail;
       if(msg?.key!==key||msg.action!=='inspected'||msg.requestId!==c.id)return;
       const result=pageSchema.safeParse(msg.data);finish(result.success?result.data:blank());}
     if(stop.aborted)return cancel();
     window.addEventListener('coink:study-result',receive);stop.addEventListener('abort',cancel,{once:true});bridge.send('inspect',{key,challenge:c});
   });
 }catch{return blank('timeout');}
}
