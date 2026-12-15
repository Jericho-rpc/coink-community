import {blank,type Challenge,type Page} from '../../../../shared/study-inspection.ts';
import {inspect} from './coink-inspect.ts';
import type {StudyData,StudyActivity,StudyBar,StudyBook,StudyInterval,StudyMarket,StudyWindow} from '../../../../shared/market-study.ts';
import type {TerminalTrade,TerminalLine} from '../../../../shared/terminal-feed.ts';
import {bucketFlow,lastRecordedMinute} from '../../../../shared/study-window.ts';
import {IcebergDetector} from '../../../order-flow-screener/lib/engine/microstructure.ts';
import type {NormalizedOrderBook,Venue} from '../../../order-flow-screener/lib/types/market.ts';
import {marketIds} from './scope.ts';
import {TIMEFRAMES,type Hub} from './hub.ts';
import {type Store} from './store.ts';
import {currentCoin,scaledUsd} from './coin.ts';
import {isFundingVenue,readFunding} from './funding.ts';
import {markedPart} from '../shared/absorption.ts';
import {bookBins} from './sound/alert-rules.ts';
import {freeLevels,heatHistory,ratios} from './coink-history.ts';
import {historyUrl} from './history-url.ts';
import {liqLevelsUrl} from './liq-url.ts';
import {liveDepthView} from './liq-view.ts';

const minute=60000;
const partial=async<T>(pending:Promise<T>,ms=2600)=>{
  let timer:number|undefined;
  try{return await Promise.race([pending,new Promise<undefined>(resolve=>{timer=window.setTimeout(resolve,ms)})]);}
  catch{return undefined;}finally{clearTimeout(timer);}
};
export function studyReader(store:Store,hub:Hub){
  const detector=new IcebergDetector(),books:StudyBook[]=[],icebergs:StudyData['icebergs']=[];
  let latest:NormalizedOrderBook|undefined,mean=0;
  function reset(){detector.reset();books.length=icebergs.length=0;latest=undefined;mean=0;}
  function trades(rows:TerminalTrade[]){
    const book=latest;if(!book)return;
    for(const r of rows){
      if(r.time<book.timestamp||r.time-book.timestamp>2500)continue;
      mean=mean?mean*.98+r.size*.02:r.size;
      detector.onTrade({id:r.id,venue:book.venue,symbol:book.symbol,timestamp:r.time,localTimestamp:Date.now(),side:r.side,
        price:r.price,quantity:r.size,quoteVolume:r.size*r.price,marketType:book.venue.endsWith('spot')?'spot':'perpetual'},book);
    }
  }
  function sample(){
    const s=store.state,frame=s.levels,id=s.marketId,tick=hub.currentTick;
    if(!frame||!tick||!s.connected||s.replay)return;
    const b=frame.books.find(item=>item.id===id);
    // Connector.alive stamps books with the browser's receipt clock. The trade
    // timestamp belongs to the exchange and can be several seconds ahead.
    if(!b||!tick.received||b.timestamp<=(latest?.timestamp??0)+220||Math.abs(b.timestamp-tick.received)>5000||Date.now()-b.timestamp>5000)return;
    const bins=bookBins(frame,new Set([id]),tick.price,.01);
    const book:StudyBook={at:b.timestamp,bid:bins.bidTotal,ask:bins.askTotal};
    const side=(v:typeof b.bids,key:'bidWall'|'askWall')=>{
      const out=[];
      for(let i=0;i<v.lo.length;i++){
        const price=v.lo[i],usd=v.usd[i];
        if(!(price>0&&usd>0)||Math.abs(price/tick.price-1)>.01||price!==v.hi[i])continue;
        if(usd>(book[key]?.[1]??0))book[key]=[price,usd];
        if(out.length<150)out.push({price,size:usd/price});
      }
      return out;
    };
    const bids=side(b.bids,'bidWall'),asks=side(b.asks,'askWall');
    if(!b.coarse&&bids.length&&asks.length){
      latest={venue:b.venue as Venue,symbol:id,timestamp:b.timestamp,localTimestamp:Date.now(),bids,asks};
      detector.onBook(latest);
      for(const ev of detector.evaluate(b.timestamp,mean*10))icebergs.push([ev.time,ev.side==='bid'?'sell':'buy',ev.price,ev.notional]);
      if(icebergs.length>4096)icebergs.splice(0,icebergs.length-4096);
    }
    if(book.bid+book.ask>0&&book.at-(books.at(-1)?.at??0)>=950){books.push(book);if(books.length>3600)books.shift();}
  }
  const funding=new Map<string,{at:number;rows:Awaited<ReturnType<typeof readFunding>>['rows']}>();
  async function collect(observed:number,range:StudyWindow|undefined,lines:TerminalLine[],zone:string,received?:number):Promise<StudyData>{
    const s=store.state,source=hub.source,id=s.marketId,tf=s.timeframe as StudyInterval;
    if(!Number.isSafeInteger(observed)||observed<=0||s.replay||!TIMEFRAMES[tf])throw Error('window');
    const enabled=new Set([...marketIds({...s,scope:'all'}),id]);
    const markets:StudyMarket[]=s.markets.flatMap(m=>{
      const key=m.instrumentId??m.id;
      return key&&enabled.has(key)&&m.base&&m.quote&&(m.marketType==='perpetual'||m.marketType==='spot')?
        [{id:key,base:m.base,quote:m.quote,kind:m.marketType}]:[];
    });
    const market=markets.find(v=>v.id===id);if(!market)throw Error('market');
    const ids=markets.map(v=>v.id);
    const liveCover=!range&&source.coverage?await partial(source.coverage(ids,'trades',Math.floor((observed-135000)/minute)*minute,Math.ceil(observed/minute)*minute),450):undefined;
    const recordedThrough=liveCover?.instruments.find(v=>v.id===id)?.spans.at(-1)?.[1];
    const {from,to}=range??lastRecordedMinute(observed,received,recordedThrough);
    if(!Number.isSafeInteger(from)||!Number.isSafeInteger(to)||from<=0||to<=from||to>observed+1)throw Error('window');
    const inRange=(t:number)=>t>=from&&t<to;
    const frames=[...new Set<StudyInterval>([tf,'1m','5m','15m','1h','4h','1d'])];
    const snapshotBooks=books.filter(b=>inRange(b.at)),frozenIce=icebergs.filter(e=>inRange(e[0])).slice(-12);
    const series=Promise.all(frames.map(async interval=>{
      const width=TIMEFRAMES[interval],cutoff=range?to:observed;
      const rows=await partial(source.candles(id,interval,cutoff-500*width,cutoff),range?24000:4000);
      const bars:StudyBar[]=(rows??[]).filter(r=>r[0]+width<=cutoff).slice(-500).map(r=>[r[0],r[1],r[2],r[3],r[4],r[5]]);
      return {tf:interval,bars};
    }));
    // Keep the worker's second arrays bounded. An interrupted read leaves a genuine gap.
    const flow=(async()=>{
      const result=ids.map(()=>({bins:[] as StudyActivity['bins'],preceding:undefined as StudyActivity['preceding'],firstMove:undefined as StudyActivity['firstMove'],moveBase:undefined as StudyActivity['moveBase']}));
      const step=Math.max(10000,Math.ceil((to-from)/60000)*1000),chunk=Math.min(7200000,Math.max(step,Math.floor(7200000/step)*step));
      const deadline=performance.now()+(range?24500:5200);
      for(let stop=to;stop>from&&performance.now()<deadline;){
        const begin=Math.max(from,stop-chunk);
        // Read a neighbouring baseline in the same worker round trip. Never stretch a short sample.
        const start=begin===from&&to-from<=30*minute&&from%1000===0&&to%1000===0?from-(to-from):begin;
        const [f,c]=await Promise.all([partial(source.flow(ids,start,stop),Math.max(1,deadline-performance.now())),
          liveCover??(source.coverage&&partial(source.coverage(ids,'trades',Math.floor(start/minute)*minute,Math.ceil(stop/minute)*minute),Math.max(1,deadline-performance.now())))]);
        if(!f)break;
        ids.forEach((key,i)=>{
          const tape=f.instruments.find(r=>r.id===key),coverage=c?.instruments.find(r=>r.id===key);
          const part=bucketFlow(tape,coverage,{from:begin,to:stop},step);
          if(start<begin){
            const base=bucketFlow(tape,coverage,{from:start,to:begin},begin-start).bins[0];
            if(base?.covered===begin-start)result[i].preceding=base;
          }
          result[i].bins.unshift(...part.bins);
          if(begin===from&&stop===to){result[i].firstMove=part.firstMove;result[i].moveBase=part.moveBase;}
        });
        stop=begin;
      }
      return result;
    })();
    const events=source.studyEvents&&partial(source.studyEvents(from,to,scaledUsd(25000),scaledUsd(100)));
    const large=events?events.then(v=>v?.[0]):partial(source.prints(from,to,scaledUsd(25000)));
    const liquidations=events?events.then(v=>v?.[1]):source.liquidations&&partial(source.liquidations(from,to,scaledUsd(100)));
    const abs=partial(source.absorption([id],[scaledUsd(25000)],from,to,12,from));
    const step=s.markets.find(m=>(m.instrumentId??m.id)===id)?.tickSize||.01;
    const profileTo=Math.floor(to/minute)*minute,profileFrom=range?Math.ceil(from/minute)*minute:profileTo-minute;
    const profile=profileFrom<profileTo?partial(source.profile([id],profileFrom,profileTo,step)):undefined;
    const activity=markets.map(async (m,index):Promise<StudyActivity>=>{
      const online=!!s.connected&&source.venues.live?.(m.id)===true;
      const perp=m.kind==='perpetual',venue=m.id.split(':')[0],listing=currentCoin().markets[venue as keyof ReturnType<typeof currentCoin>['markets']];
      // Read this venue's recorded base quantity. A later chart mark must not reprice inverse OI.
      const oi=perp?partial(source.oi(m.id,'1m',from-5*minute,to)):undefined;
      const cached=funding.get(m.id);
      if(range&&perp&&isFundingVenue(venue)&&listing&&(!cached||Date.now()-cached.at>300000||!cached.rows.some(r=>r.t<=to&&to-r.t<=r.hours*3600000))){
        const result=await partial(readFunding(venue,listing,from-86400000,to),1800);
        if(result)funding.set(m.id,{at:Date.now(),rows:result.rows});
      }
      const settled=funding.get(m.id)?.rows.findLast(r=>r.t<=to&&to-r.t<=r.hours*3600000);
      const [f,liq,big,o]=await Promise.all([flow,liquidations,large,oi]);
      const bins=f[index];
      const points=o?.filter(b=>b[0]+minute<=to&&b[4]>0)??[];
      const before=points.findLast(b=>b[0]+minute<=from),after=points.at(-1);
      return {market:m,online,...bins,oi:before&&after&&after[0]>before[0]&&after[0]+minute>from&&to-after[0]<=2*minute?[[before[0]+minute,before[4]],[after[0]+minute,after[4]]]:undefined,
        funding:settled?[settled.t,settled.per8h]:undefined,
        liquidations:(liq??[]).filter(r=>r.id===m.id&&inRange(r.t)).slice(-60).map(r=>[r.t,r.side,r.price,r.usd]),
        large:(big??[]).filter(r=>r.id===m.id&&inRange(r.t)).sort((a,b)=>b.usd-a.usd).slice(0,12).map(r=>[r.t,r.side,r.price,r.usd])};
    });
    const [venues,seriesData,groups,profileData]=await Promise.all([Promise.all(activity),series,abs,profile]);
    if(store.state.marketId!==id||store.state.timeframe!==tf||store.state.replay||hub.source!==source)throw Error('changed');
    const profileRows=profileData?.instruments.find(x=>x.id===id);
    const absorption:StudyData['absorption']=[];
    for(const g of groups?.groups??[]){const hit=markedPart(g,scaledUsd(25000));if(g.id===id&&hit&&inRange(hit.t0)&&hit.t1<to)absorption.push([hit.t0,g.side,g.price,hit.usd]);}
    return {observed,from,to,market,interval:tf,zone,event:!!range,venues,series:seriesData,books:snapshotBooks.length>1?[snapshotBooks[0],snapshotBooks.at(-1)!]:snapshotBooks,
      absorption,icebergs:frozenIce,profile:profileRows?.rows.length&&profileRows.rows.length<=2000?{from:profileFrom,to:profileTo,step:profileRows.step,rows:profileRows.rows}:undefined,
      lines:range?[]:lines.map(l=>({kind:l.kind,side:l.side,first:[l.first.time*1000,l.first.price],last:[l.last.time*1000,l.last.price]}))};
  }
  async function query(c:Challenge,signal:AbortSignal):Promise<Page>{
    const s=store.state,source=hub.source,task=c.task,id=task.market;
    const allowed=new Set([...marketIds({...s,scope:'all'}),s.marketId]);
    const markets=s.markets.map(m=>({...m,id:m.instrumentId??m.id,kind:m.marketType})).filter(m=>m.id&&allowed.has(m.id)&&m.base===c.base);
    const market=markets.find(m=>m.id===id);if(!market||s.replay||task.to>c.cut||task.from>=task.to)return blank();
    const ids=markets.map(m=>m.id!),step=market.tickSize||.01;
    if(task.tool==='inspect')return inspect(source,c,step,id===s.marketId?icebergs:[],signal);
    const levelsOnly=task.tool==='levels';
    const levels=levelsOnly?freeLevels(c.base,ids.includes('hyperliquid:BTC-PERP'),task.to,task.cohort??liveDepthView(s.liqLevels).group):undefined;
    const perps=markets.filter(m=>m.kind==='perpetual').map(m=>m.id!),cut=task.to;
    const end=Math.floor(cut/minute)*minute,windows=[];
    for(let t=end-1440*minute;t<end;){const next=Math.min(end,(Math.floor(t/3600000)+1)*3600000);windows.push({from:t,to:next});t=next;}
    const recorded=!levelsOnly&&source.studyHours?partial(source.studyHours(ids,perps,cut),25000):undefined;
    const areas=task.kind==='profile'?partial(source.valueAreas([id],windows,step,.7),25000):undefined;
    const heat=task.kind==='heatmap'&&historyUrl(c.base)?partial(heatHistory(source,id,cut),24000):undefined;
    const shares=['accounts','activeAccounts','topAccounts','topPositions'].includes(task.kind??'')?partial(ratios(source,perps,end),24000):undefined;
    const rates=task.kind==='funding'?Promise.all(perps.map(async marketId=>{
      const venue=marketId.split(':')[0]!,listing=currentCoin().markets[venue as keyof ReturnType<typeof currentCoin>['markets']];
      if(!isFundingVenue(venue)||!listing||signal.aborted)return;
      const data=await partial(readFunding(venue,listing,end-86400000,end),23000);
      if(data&&!signal.aborted&&hub.source===source)funding.set(marketId,{at:Date.now(),rows:data.rows});
    })):undefined;
    const [levelData,hours,heatmap,values,ratiosData]=await Promise.all([levels,recorded,heat,areas,shares,rates]);
    for(const m of hours??[]){
      const settlements=funding.get(m.id)?.rows;
      for(const h of m.hours){
        const v=m.id===id?values?.windows.find(w=>w.from===h.from&&w.to===h.to):null;
        if(v?.poc&&v.vah&&v.val&&v.total>0&&v.val<=v.poc&&v.poc<=v.vah)h.profile=[v.poc,v.vah,v.val,v.total];
        for(const ls of ratiosData??[]){
          if(ls.id!==m.id||!ls.population)continue;
          const point=ls.points.findLast(x=>x.t+ls.periodMs>h.from&&x.t+ls.periodMs<=h.to);
          if(point&&point.long>=0&&point.long<=1)h[ls.population]=[point.t+ls.periodMs,point.long];
        }
        const r=settlements?.findLast(x=>x.t>h.from&&x.t<=h.to);
        if(r&&Number.isFinite(r.per8h)&&Math.abs(r.per8h)<=2)h.funding=[r.t,r.per8h];
      }
    }

    signal.throwIfAborted();
    return {rows:[],total:0,more:false,gaps:[],archive:{hosted:!!historyUrl(c.base)||!!liqLevelsUrl()&&c.base==='BTC',levels:levelData,markets:hours??[],heatmap}};
  }
  return {collect,sample,reset,trades,query};
}
