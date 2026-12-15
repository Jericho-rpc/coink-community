import type {Fact,MarketStudy} from '../shared/market-study.ts';
import {summarize,type Task,type Page,type Datum,type metrics} from '../shared/study-inspection.ts';
const labels:Record<typeof metrics[number],[string,string,number]>={
 bands:['潜在强平范围','Potential liquidation range',4],prints:['主动大单','Market orders',4],forced:['已报爆仓','Liquidations',4],sizes:['订单分级','Size band',10],whale:['鲸鱼均价','Whale VWAP',5],footprint:['足迹','Footprint',3],absorption:['吸收候选','Absorption candidate',3],absorptionProfile:['吸收分布','Absorption profile',3],iceberg:['冰山候选','Iceberg candidate',2],book:['分钟末盘口','Closing depth',5],heat:['压缩挂单均值','Mean depth',5],oiProfile:['持仓分布估算','Estimated OI profile',3],funding:['已结费率','Settled funding',3],ratio:['多空占比','Long/short',3],recover:['回补后覆盖','Post-recovery coverage',1],coverage:['成交覆盖','Trades coverage',1],candles:['已收盘','Closed OHLCV',5],oi:['持仓量','Open interest',1]};
const fmt=(v:number)=>String(Number(v.toPrecision(9)));
export function observations(s:MarketStudy,q:Task,page:Page){
 const m=q.metric!,zh=s.language==='zh',name=labels[m],out:Omit<Fact,'id'>[]=[],market=s.venues.find(v=>v.market.id===q.market)!.market;
 const group=['book','heat','iceberg','absorption','absorptionProfile','footprint'].includes(m)?'book':m==='candles'?'structure':['bands','forced','oiProfile','funding','ratio','oi'].includes(m)?'derivatives':'flow';
 const text=(cn:string,en:string)=>zh?cn:en;
 const push=(r:Datum,value:string,price=r.p)=>out.push({from:r.from,to:r.to,market:q.market,group,coverage:'partial',metric:'inspect:'+m,price,tone:'flat',fetchedAt:Date.now(),label:`${name[zh?0:1]} · ${m==='ratio'?q.population??'accounts':m==='bands'?q.cohort??'all':m==='candles'||m==='oi'?q.tf:'LMF'}`,value:value.slice(0,600)});
 const series:number[]=[];
 for(const r of page.rows){
   if(r.v.length!==name[2]||r.from<q.from||r.to>q.to||r.from>=r.to)continue;
   const [x,y,z,w,k,n,l,h,u,v]=r.v,[a,b,c,d,e]=r.v.map(fmt);
   if(m!=='funding'&&m!=='sizes'&&m!=='bands'&&r.v.slice(['prints','forced','iceberg','absorption'].includes(m)?1:0).some(x=>x<0))continue;
   const side=x===1?text('买','Buy'):text('卖','Sell');
   if(m==='bands'){
     if(!r.known||r.known>q.to||!(z>y&&w>=0))continue;
     push(r,`${x<0?'Long':'Short'} ${b}–${c} USD · ${d} USD · ${text('可知于','Known')} ${new Date(r.known).toISOString()}`);
   }else if(m==='prints'||m==='forced'||m==='iceberg'||m==='absorption'){
     if(!r.p||Math.abs(x)!==1||y<(q.minUsd??0))continue;
     push(r,`${m==='forced'?x>0?text('空头','Short'):text('多头','Long'):side} ${b} USD @ ${r.p} ${market.quote}`+(m==='prints'?` · ${c} fills`:m==='absorption'?` · ${c} ms`:''));
   }else if(m==='sizes'){
     if(n<=0||Math.abs(z-w-k)>0.01||Math.min(x,y,z,w,u,v)<0)continue;
     push(r,`${a}–${y?b:'∞'} USD · ${text('买/卖','Buy/sell')} ${c}/${d} USD · Delta ${e} · CVD ${fmt(l)}…${fmt(h)} · ${n} min · ${fmt((z+w)/(60*n))} USD/s · ${text('前后半段','Halves')} ${fmt(u)}/${fmt(v)} USD`);
   }else if(m==='whale')push(r,`≥${a} USD · ${text('买/卖','Buy/sell')} ${z?fmt(y/z):'—'} / ${k?fmt(w/k):'—'} ${market.quote} · ${b}/${d} USD`);
   else if(m==='candles'){
     if(y<Math.max(x,w)||z>Math.min(x,w)||r.p!==w)continue;
     push(r,`${a}/${b}/${c}/${d} ${market.quote} · V ${e} · ${fmt((w-x)/x*100)}%`);series.unshift(w);
   }else if(m==='oi'){push(r,`${a} ${market.base}`);series.unshift(x);}
   else if(m==='ratio'){if(x<0||x>100||Math.abs(x+y-100)>.001)continue;push(r,`${z?'Active · ':''}Long/Short ${a}% / ${b}%`);series.unshift(x);}
   else if(m==='funding'){push(r,`${a}% / ${c}h · ${b}% / 8h`);series.unshift(y);}
   else if(m==='coverage'||m==='recover'){if(x*1000===r.to-r.from)push(r,`${a} s`);}
   else if(m==='book'||m==='heat'){
     push(r,`Bid/Ask ${a}/${b} USD · mid ${c} · step ${d} · peak ${e} USD @ ${r.p}`);series.unshift(x+y);
   }else push(r,`@ ${r.p} · ${m==='oiProfile'?'+/−':text('买/卖','Buy/sell')} ${a}/${b} USD · Δ ${fmt(x-y)} USD · step ${c}`);
 }
 if(out.length&&page.stats?.length===4&&(m==='prints'||m==='forced')){
   const [a,b,c,d]=page.stats.map(fmt);push({from:q.from,to:q.to,v:[]},`n=${page.total} ≥${d} USD · ${m==='prints'?text('买/卖','Buy/sell'):text('空/多','Short/long')} ${a}/${b} USD · max ${c} USD`);
 }
 if(series.length>1&&!page.gaps.length&&page.rows.slice(1).every((r,i)=>r.to===page.rows[i].from&&r.to-r.from===page.rows[i].to-page.rows[i].from)){
   const [a,b,c,d,e,f]=summarize(series).map(fmt);push({from:page.rows.at(-1)!.from,to:page.rows[0].to,v:[]},`${text('本页等长样本','Equal steps')} n=${series.length} · ${a} → ${b} · Δ ${c} · percentile ${d}%${e?' · '+e+'%':''}${f?' · Z '+f:''}`);
 }
 return out;
}
