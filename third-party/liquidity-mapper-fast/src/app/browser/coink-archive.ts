import type {ArchiveHour,StudyArchive} from '../../../../../shared/study-archive.ts';
import type {Engine} from '../../shared/engine.ts';
import {depthBandsByStore} from '../depth-series.ts';

const minute=60000,hour=60*minute;
// Read the worker's own recorder only. No network, subscription archive or
// duplicate stream. Keep all four instruments of time (minute, hour, event,
// actual sample) distinct: an hourly last book can be several minutes old.
export function recordedHours(run:Engine,ids:string[],perps:string[],cut:number):StudyArchive['markets']{
  const end=Math.floor(cut/minute)*minute,start=end-24*hour,origin=Math.floor(start/hour)*hour;
  const count=Math.ceil((end-origin)/hour),slot=(t:number)=>Math.floor((t-origin)/hour);
  const map=new Map(ids.map(id=>[id,Array.from({length:count},(_,i):ArchiveHour=>({from:Math.max(start,origin+i*hour),to:Math.min(end,origin+(i+1)*hour)}))]));
  const coverage=run.coverage(ids,'trades',start,end);
  for(const tape of run.flows.minutes(ids,start,end).instruments){
    const bins=map.get(tape.id);if(!bins)continue;
    const spans=coverage.instruments.find(c=>c.id===tape.id)?.spans??[];
    let cursor=0;
    for(let i=0;i<tape.buy.length;i++){
      const t=tape.t0+i*minute,b=tape.buy[i]!,a=tape.sell[i]!;
      if(t<start||t+minute>end||!Number.isFinite(b+a)||b<0||a<0)continue;
      while(cursor<spans.length&&spans[cursor]![1]<=t)cursor++;
      const span=spans[cursor],full=span&&span[0]<=t&&span[1]>=t+minute;
      if(!full&&!(b+a))continue;
      const values=bins[slot(t)]!.flow??=[0,0,0];
      values[0]+=b;values[1]+=a;if(full)values[2]++;
    }
  }
  for(const id of perps){
    const hours=map.get(id);if(!hours)continue;
    for(const bar of run.recordedOi(id,start,end)){
      const [t,,,,value]=bar;
      if(t>=start&&t+minute<=end&&Number.isFinite(value)&&value>0)hours[slot(t)]!.oi=[t+minute,value];
    }
  }
  // The recorder returns the largest N across the requested range by default.
  // Aggregate all retained events here instead of ranking away quiet hours.
  for(const kind of ['forced','large'] as const){
    const rows=kind==='forced'?run.liquidations(start,end,undefined,Infinity):run.prints(start,end,undefined,Infinity);
    for(const r of rows){
      if(r.t<start||r.t>=end||!(r.usd>0))continue;
      const h=map.get(r.id)?.[slot(r.t)];if(!h)continue;
      const totals=h[kind]??=[0,0,0,0,r.t];
      totals[r.side==='buy'||r.side==='long'?0:1]+=r.usd;totals[2]++;
      if(r.usd>totals[3]){totals[3]=r.usd;totals[4]=r.t;}
    }
  }
  // Bound temporary column arrays to one instrument. Never reprice a book at
  // the current mark, or at another venue's midpoint.
  for(const [id,hours] of map){
    const book=run.columns([id],start,end,hour,true).instruments[0];if(!book?.at?.length)continue;
    const depth=depthBandsByStore([book],hour,origin,origin+count*hour,count,[.01],false);
    for(const at of book.at){
      const i=slot(at),mid=depth.mid[i]!,bid=depth.bid[0]![i]!,ask=depth.ask[0]![i]!;
      if(at>=start&&at+minute<=end&&mid>0&&bid+ask>0&&depth.present[0]![i])hours[i]!.depth=[at+minute,mid,bid,ask];
    }
  }
  return [...map].map(([id,hours])=>({id,hours}));
}
