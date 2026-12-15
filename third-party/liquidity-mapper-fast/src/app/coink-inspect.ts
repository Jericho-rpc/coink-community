import {blank,type Challenge,type Datum,type Page} from '../../../../shared/study-inspection.ts';
import type {DataSource} from './source.ts';
import {bandRows} from './coink-history.ts';
import {currentCoin,scaledUsd} from './coin.ts';
import {readFunding,isFundingVenue} from './funding.ts';
import {markedPart} from '../shared/absorption.ts';
import {touchOf} from './depth-series.ts';
import {TIMEFRAMES} from './hub.ts';
import {historyUrl} from './history-url.ts';
const minute=60000;
export async function inspect(src:DataSource,c:Challenge,tick:number,ice:[number,string,number,number][],signal:AbortSignal):Promise<Page>{
 const q=c.task,{market:id,metric:m,from,to}=q,ids=[id],step=Math.max(tick,q.step??tick),venue=id.split(':')[0]!;
 const a=Math.ceil(from/minute)*minute,b=Math.floor(to/minute)*minute;
 const within=(p:number)=>p>=(q.low??0)&&p<=(q.high??Infinity);
 let rows:Datum[]=[],note:Page['note']='samples',stats:number[]|undefined;
 const gaps:[number,number][]=[];
 const add=(t:number,end:number,v:number[],p?:number)=>{if(t>=from&&end<=to&&end>t&&v.every(Number.isFinite)&&(p===undefined||within(p)))rows.push({from:t,to:end,v,p});};
 if(m==='bands'){
   if(id!=='hyperliquid:BTC-PERP'||c.base!=='BTC')return blank('unsupported');
   rows=await bandRows(q);note='precision';
 }else if(m==='prints'||m==='forced'){
   if(!src.studyEvents)return blank('unsupported');
   const floor=Math.max(q.minUsd??0,scaledUsd(m==='prints'?25000:100));
   const both=await src.studyEvents(from,to,m==='prints'?floor:scaledUsd(25000),m==='forced'?floor:scaledUsd(100));
   let buy=0,sell=0,peak=0;
   for(const r of both[m==='prints'?0:1]){
     if(r.id!==id||r.t<from||r.t>=to||!within(r.price)||r.usd<floor||q.side&&r.side!==q.side)continue;
     const dir=r.side==='buy'||r.side==='short'?1:-1;
     if(dir>0)buy+=r.usd;else sell+=r.usd;peak=Math.max(peak,r.usd);
     add(r.t,r.t+1,[dir,r.usd,'n' in r?r.n??1:1,floor],r.price);
   }
   stats=[buy,sell,peak,floor];
 }else if(m==='iceberg'){
   for(const [t,side,p,usd] of ice)if((!q.side||q.side===side)&&usd>=(q.minUsd??0))add(t,t+1,[side==='buy'?1:-1,usd],p);
 }else if(m==='candles'||m==='oi'){
   const width=TIMEFRAMES[q.tf as keyof typeof TIMEFRAMES];if(!width)return blank('unsupported');
   const bars=m==='candles'?await src.candles(id,q.tf,from,to):await src.oi(id,q.tf,from,to);
   let next=Math.ceil(from/width)*width;
   for(const r of bars){if(r[0]<from||r[0]+width>to)continue;
     if(r[0]>next)gaps.push([next,r[0]]);next=r[0]+width;
     add(r[0],next,m==='candles'?[r[1],r[2],r[3],r[4],r[5]??0]:[r[4]],m==='candles'?r[4]:undefined);
   }
   if(next+width<=to)gaps.push([next,Math.floor(to/width)*width]);
 }else if(m==='funding'){
   const listing=currentCoin().markets[venue as keyof ReturnType<typeof currentCoin>['markets']];
   if(!isFundingVenue(venue)||!listing)return blank('unsupported');
   let end=to;
   for(let i=0;i<8&&end>from;i++){
     signal.throwIfAborted();const result=await readFunding(venue,listing,from,end);
     for(const r of result.rows)if(r.t<end)add(r.t,r.t+1,[100*r.rate,100*r.per8h,r.hours]);
     if(!result.rows.length||result.from>=end)break;end=result.from;
   }
   if(end>from)gaps.push([from,end]);
 }else if(m==='ratio'){
   const population=q.population??'accounts';
   for(let t=from;t<to;t+=7*86400000){
     signal.throwIfAborted();const end=Math.min(t+7*86400000,to);
     const s=await src.longShort(id,population,'1h',t,end,signal,20000,3600000);
     if(s.status!=='ok'||!s.population||s.population!==population&&!(population==='accounts'&&s.population==='activeAccounts')){gaps.push([t,end]);continue;}
     for(const r of s.points)if(r.t>=t&&r.t<end)add(r.t,r.t+s.periodMs,[100*r.long,100*(1-r.long),s.population==='activeAccounts'?1:0]);
   }
 }else if(a>=b)return blank('precision');
 else if(m==='sizes'){
   const floors=[0,25000,100000,500000,1000000,5000000].map(x=>scaledUsd(x));
   const f=await src.footprint(id,'1m',a,b,tick,[],undefined,false,true);
   const sums=floors.map(()=>[0,0,0,0,0,0,0]),mid=(a+b)/2;
   let n=0;
   for(const r of f.bars){
     if(r.t<a||r.t+minute>b||r.stats?.buy.length!==8||r.stats.sell.length!==8){note='incomplete';continue;}
     // Native size buckets have two extra splits at 50k and 250k. The custom-cut API only accepts four thresholds.
     const ranges=[0,1,3,5,6,7,8],stats=r.stats;n++;
     sums.forEach((pair,i)=>{for(let j=0;j<2;j++){
       const usd=(j?stats.sell:stats.buy).slice(ranges[i],ranges[i+1]).reduce((sum,v)=>sum+v,0);pair[j]!+=usd;pair[r.t<mid?2:3]!+=usd;
       pair[4]!+=j?-usd:usd;if(j===0)continue;pair[5]=Math.min(pair[5]!,pair[4]!);pair[6]=Math.max(pair[6]!,pair[4]!);
     }});
   }
   if(n)for(const [i,r] of sums.entries())add(a,b,[floors[i]!,floors[i+1]??0,r[0]!,r[1]!,r[4]!,n,r[5]!,r[6]!,r[2]!,r[3]!]);
 }else if(m==='whale'){
   if(!src.printSums)return blank('unsupported');
   for(const floor of [100000,250000,1000000,5000000].map(x=>scaledUsd(x))){
     if(q.minUsd&&floor<q.minUsd)continue;
     const {rows:r}=await src.printSums(ids,a,b,floor,minute);let x=0,y=0,z=0,w=0;
     for(const [t,u,v,k,l] of r)if(t>=a&&t+minute<=b){x+=u;y+=v;z+=k;w+=l;}
     if(y+w>0)add(a,b,[floor,x,y,z,w]);
   }
 }else if(m==='footprint'||m==='absorptionProfile'||m==='oiProfile'){
   const f=m==='footprint'?await src.profile(ids,a,b,step):m==='oiProfile'?await src.oiProfile?.(ids,a,b,step):await src.absorptionProfile(ids,[q.minUsd??scaledUsd(25000)],a,b,step);
   const r=f?.instruments.find(v=>v.id===id);if(!r)return blank();
   for(const [p,x,y] of r.rows)add(a,b,[x,y,r.step],p);
 }else if(m==='absorption'){
   const floor=q.minUsd??scaledUsd(25000),f=await src.absorption(ids,[floor],a,b,1000,a);
   for(const g of f.groups){const r=markedPart(g,floor);if(r&&g.id===id&&(!q.side||g.side===q.side))add(r.t0,r.t1+1,[g.side==='buy'?1:-1,r.usd,r.t1-r.t0],g.price);}
 }else if(m==='book'||m==='heat'){
   if(m==='heat'&&(!historyUrl(c.base)||!src.archiveRange))return blank('unsupported');
   let width=m==='book'?minute:src.archiveMinStep?.()||120000;
   while((b-a)/width>1500)width*=2;
   const start=Math.ceil(a/width)*width,end=Math.floor(b/width)*width;if(end<=start)return blank('precision');
   const f=m==='heat'?await src.archiveRange!(ids,start,end,width):await src.columns(ids,start,end,width,true);
   const r=f.instruments.find(i=>i.id===id);if(!r)return blank();note=m==='heat'?'compressed':'samples';
   let pos=0,next=start;
   for(let i=0;i<r.times.length;i++){
     const t=r.times[i]!,count=r.counts[i]!,mid=touchOf(r,pos,count),d=(q.radius??1)/100;
     if(t>next)gaps.push([next,t]);next=t+width;
     let x=0,y=0,peak=0,price=0;
     for(let j=0;j<count;j++,pos++){
       const p=r.bins[pos]!*r.step;if(!within(p)||(!q.low&&!q.high&&Math.abs(p/mid-1)>d))continue;
       const bid=q.side==='sell'?0:r.bid[pos]!,ask=q.side==='buy'?0:r.ask[pos]!;x+=bid;y+=ask;
       if(Math.max(bid,ask)>peak){peak=Math.max(bid,ask);price=p;}
     }
     if(count&&mid>0&&price)add(t,next,[x,y,mid,r.step,peak],price);
   }
   if(end>next)gaps.push([next,end]);
 }else if(m==='recover'||m==='coverage'){
   if(!src.coverage)return blank('unsupported');
   if(m==='recover'){if(!src.recover)return blank('unsupported');await src.recover({ids,windows:[{from:a,to:b}]});signal.throwIfAborted();}
   const v=(await src.coverage(ids,'trades',a,b)).instruments.find(i=>i.id===id);if(!v)return blank();
   let next=a;
   for(const [start,end] of v.spans){if(start>next)gaps.push([next,start]);next=end;add(start,end,[(end-start)/1000]);}
   if(next<b)gaps.push([next,b]);
 }
 signal.throwIfAborted();rows.sort((x,y)=>y.from-x.from);
 return {rows:rows.slice(q.offset,q.offset+q.take),total:rows.length,more:rows.length>q.offset+q.take,gaps:gaps.slice(0,40),note:rows.length?note:'unrecorded',stats};
}
