import type {LevelHistory,StudyArchive} from '../../../../shared/study-archive.ts';
import type {DataSource} from './source.ts';
import {depthBandsByStore} from './depth-series.ts';
import {LS_METRICS,LS_VENUES} from '../shared/long-short.ts';
import {freeFrom,plusTiers} from './plus/config.ts';
import {LiqHistory} from './liq-history.ts';
import {bandIndex,type LiqRow} from './liq-rows.ts';
import {liqLevelsUrl,type LiqGroup} from './liq-url.ts';
import {FREE_VIEW,type LiqView} from './liq-view.ts';

// Separate cache: even on a subscriber's machine a research request must
// never inherit their pass, comparison view, or paid rollups.
const reader=new LiqHistory(undefined,{freeFrom,windowed:plusTiers,pass:()=>null,refused:()=>{},onSale:()=>true});
const hour=3600000;
// Reuse public heatmap tiles, independently of the subscription chart history.
// Asking for coarser levels bounds this to 128 completed windows, not a fixed
// number of days. Never project the current, unfinished tile into an event.
export async function heatHistory(source:DataSource,id:string,cut:number){
  const rows:NonNullable<StudyArchive['heatmap']>=[];
  const first=source.archiveFirst?.();
  if(!first||!source.archiveRange||first>=cut)return rows;
  let step=source.archiveMinStep?.()||120000;
  while(step<4096*60000&&(cut-first)/step>128)step*=2;
  const end=Math.floor(cut/step)*step,start=Math.max(end-128*step,Math.ceil(first/step)*step),n=(end-start)/step;
  if(n<=0)return rows;
  let frame=await source.archiveRange([id],start,end,step);
  if(frame.partial){
    await new Promise(resolve=>setTimeout(resolve,1450));
    frame=await source.archiveRange([id],start,end,step);
  }
  const book=frame.instruments.find(i=>i.id===id);if(!book||!book.times.length)return rows;
  const d=depthBandsByStore([book],step,start,end,n,[.01],false);
  for(let i=0;i<n;i++){
    const mid=d.mid[i]!,b=d.bid[0]![i]!,a=d.ask[0]![i]!,t=start+i*step;
    if(d.present[0]![i]&&mid>0&&b+a>0)rows.push([t,t+step,mid,b,a]);
  }
  return rows;
}

export async function ratios(source:DataSource,ids:string[],end:number){
  const venues=ids.filter(id=>LS_VENUES.includes(id.split(':')[0]!));
  const results=await Promise.allSettled(venues.flatMap(id=>LS_METRICS.map(k=>source.longShort(id,k,'1h',end-24*hour,end,undefined,20000,hour))));
  return results.flatMap(r=>r.status==='fulfilled'&&r.value.status==='ok'&&r.value.periodMs>0?[r.value]:[]);
}
function sample(rows:LiqRow[],edges:readonly number[],since:number,cut:number){
  const indices=[...new Set([.0025,.005,.01,.02,.03,.05,.1,.2].map(r=>bandIndex(edges,r)))].filter(i=>i>=0);
  const held=new Map<number,LevelHistory['potential'][number]>();
  for(const r of rows){
    const known=Math.max(r.asOf,r.createdAt,r.fetchedAt);
    if(!Number.isSafeInteger(known)||!Number.isSafeInteger(r.asOf)||r.asOf<since||known>cut||!(r.mark>0))continue;
    const bin=Math.floor(known/(15*60000));
    if((held.get(bin)?.known??0)>=known)continue;
    const bands=indices.map((i):[number,number,number]=>[edges[i]!,r.long[i]!,r.short[i]!]);
    if(!bands.length||bands.some(([p,b,a])=>!(p>0&&p<=100&&b>=0&&a>=0&&Number.isFinite(b+a))))continue;
    held.set(bin,{at:r.asOf,known,mark:r.mark,bands});
  }
  return [...held.values()].sort((a,b)=>a.known-b.known).slice(-768);
}
export async function freeLevels(base:string,enabled:boolean,cut:number,group:LiqGroup):Promise<LevelHistory>{
  const since=freeFrom(Date.now());
  const out:LevelHistory={group:plusTiers()?group:'all',cut,since,state:'unavailable',potential:[],stops:[],takes:[]};
  if(!liqLevelsUrl())return {...out,state:'off'};
  if(base!=='BTC')return {...out,state:'unsupported'};
  if(!enabled)return {...out,state:'excluded'};
  if(cut<since)return {...out,state:'outside'};
  const liq={...FREE_VIEW,group:out.group},orders:LiqView={liq:false,stops:true,takes:true,group:out.group};
  const views=plusTiers()?[liq,orders]:[liq];
  try{
    // First call obtains the index; subsequent calls start missing days only.
    // Poll the shared cache too: an earlier request can own the callback.
    const deadline=performance.now()+23500;
    let complete=false;
    do{
      const now=Date.now();
      for(const view of views)reader.ensure(since,cut,now,()=>{},view);
      // A cached current-day file remains useful until the next scheduled
      // update. holds() otherwise compares the previous request time to T0.
      const through=Math.max(since,Math.floor(cut/86400000)*86400000,cut-30*60000);
      complete=views.every(v=>reader.holds(v,since,through));
      if(complete)break;
      await new Promise(resolve=>setTimeout(resolve,120));
    }while(performance.now()<deadline);
    const lower=Math.max(freeFrom(Date.now()),reader.closedBefore(Date.now())??since,since);
    for(const view of views){
      const series=reader.series(lower,cut,view);
      if(series.wide||!series.edges)continue;
      if(view.liq)out.potential=sample(series.rows,series.edges,lower,cut);
      else{
        out.stops=sample(series.rows,series.edges,lower,cut);
        out.takes=sample(series.takes??[],series.edges,lower,cut);
      }
    }
    const lists=[out.potential,out.stops,out.takes];
    if(lists.some(a=>a.length))out.state=complete&&lists.every(a=>a.length&&cut-a.at(-1)!.at<=90*60000)?'ready':'partial';
  }catch{if(out.potential.length||out.stops.length||out.takes.length)out.state='partial';}
  return out;
}

// Native cumulative edges: include whole intersecting bins, report the actual bounds.
export async function bandRows(q:import('../../../../shared/study-inspection.ts').Task){
  const group=q.cohort??'all',view={...FREE_VIEW,group};
  const status=await freeLevels('BTC',true,q.to,group);
  if(status.group!==group||!status.potential.length)return [];
  const series=reader.series(Math.max(status.since,q.from),q.to,view),edges=series.edges;
  if(!edges||series.wide)return [];
  const out:import('../../../../shared/study-inspection.ts').Datum[]=[];
  for(const r of series.rows){
    const known=Math.max(r.asOf,r.createdAt,r.fetchedAt);
    if(r.asOf<q.from||known>q.to||known<r.asOf)continue;
    for(const sign of [-1,1]){
      if(q.side&&q.side!==(sign<0?'long':'short'))continue;
      const a=sign<0?r.long:r.short;
      let lo=Infinity,hi=0,usd=0;
      for(let i=0;i<edges.length;i++){
        const x=r.mark*(1+sign*(edges[i-1]??0)/100),y=r.mark*(1+sign*edges[i]!/100);
        if(Math.max(x,y)<=(q.low??0)||Math.min(x,y)>=(q.high??Infinity))continue;
        lo=Math.min(lo,x,y);hi=Math.max(hi,x,y);usd+=a[i]!-(a[i-1]??0);
      }
      if(hi>lo)out.push({from:r.asOf,to:r.asOf+1,p:r.mark,known,v:[sign,lo,hi,usd]});
    }
  }
  return out;
}
