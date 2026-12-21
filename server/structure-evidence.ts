import { createHash } from 'node:crypto';
import type { Candle, MarketData } from '../shared/types.ts';
import type { ChartPoint, ChartStructure } from '../shared/chart.ts';
import { nextCandleTime } from '../shared/market-intervals.ts';
import { continuousClosedCandles } from '../shared/market-observation.ts';
import { readOrderFlowAudit } from '../shared/order-flow-audit.ts';

const ny = new Intl.DateTimeFormat('en-US',{timeZone:'America/New_York',hourCycle:'h23',
  year:'numeric',month:'2-digit',day:'2-digit',hour:'2-digit',minute:'2-digit',timeZoneName:'shortOffset'});
const local=(time:number)=>{
  const p=Object.fromEntries(ny.formatToParts(time*1000).map(p=>[p.type,p.value]));
  return {day:`${p.year}-${p.month}-${p.day}`,hour:Number(p.hour),minute:Number(p.minute),offset:p.timeZoneName};
};
const iso=(t:number)=>new Date(t*1000).toISOString();
const high=(bars:Candle[])=>Math.max(...bars.map(c=>c.high));
const low=(bars:Candle[])=>Math.min(...bars.map(c=>c.low));
function pattern(market:MarketData,method:string,label:string,points:ChartPoint[],observed:number,explanation:string,type:ChartStructure['type']='rectangle'):ChartStructure {
  const id=createHash('sha256').update(JSON.stringify([method,market.symbol,market.source,market.interval,label,points,observed])).digest('hex').slice(0,18);
  return {id,kind:'method-pattern',label,points,type,score:0,confirmedAt:observed,color:'#7488be',status:'tentative',
    evidenceIds:points.map((_,i)=>`structure:${id}:${i}`),explanation,
    basis:{method,convention:'只读取连续已收盘行情，不预测方向。',factors:[explanation],invalidation:'历史几何事实，不作为持续有效的入场信号。'}};
}

// Local midnight is determined from the sequence, not by subtracting a fixed 86400 seconds.
export function sessionEvidence(market:MarketData) {
  const evidence:string[]=[],structures:ChartStructure[]=[];
  const bars=continuousClosedCandles(market),end=bars.at(-1);
  if(!end || !['1m','5m','15m','1h'].includes(market.interval))return {structures,evidence:['纽约时段分析需要 1 小时或更细的已收盘 K 线。']};
  const now=local(end.time),stamp=local(market.updatedAt);
  const times=bars.map(b=>local(b.time)),start=times.findIndex(t=>t.day===stamp.day);
  const day=start<0?[]:bars.slice(start);
  const size=nextCandleTime(end.time,market.interval)-end.time;
  evidence.push(`研究时点纽约当地 ${stamp.day} ${stamp.hour}:${String(stamp.minute).padStart(2,'0')} ${stamp.offset}，按 America/New_York 切换夏令时；末根已收盘样本起于 ${iso(end.time)}（当地 ${now.hour}:${String(now.minute).padStart(2,'0')}）。`);
  const windows=[['亚洲',20,24],['伦敦',2,5],['纽约',7,10]] as const;
  for(const [name,from,to] of windows){
    const slice=day.filter((_,i)=>times[start+i].hour>=from&&times[start+i].hour<to);
    const label=`${name} Kill Zone`;
    if(!slice.length){evidence.push(`${label}（纽约 ${from}–${to} 时）：当前本地日尚无已收盘样本。`);continue;}
    const a=slice[0],b=slice.at(-1)!,hi=high(slice),lo=low(slice),until=nextCandleTime(b.time,market.interval);
    const status=slice.length*size===(to-from)*3600?'完整覆盖':'部分覆盖';
    const fact=`${label}（纽约 ${from}–${to} 时）${status}：${iso(a.time)} 至 ${iso(until)}，低 ${lo}、高 ${hi}。仅为本地参考时段。`;
    evidence.push(fact);
    if(hi>lo && a.time<b.time) structures.push(pattern(market,'ICT-SMC',label,[{time:a.time,price:lo},{time:b.time,price:hi}],until,fact));
  }
  const midnight=(t:number)=>{const value=local(t);return value.hour===0 && value.minute===0 && t%60===0;};
  const boundary=start<0?bars.length:start;
  const dayStart=boundary>0?nextCandleTime(bars[boundary-1].time,market.interval):0;
  const prior=boundary>0?bars.slice(0,boundary).filter((_,i)=>times[i].day===times[boundary-1].day):[];
  if(!prior.length || local(dayStart).day!==stamp.day || !midnight(dayStart) || !midnight(prior[0].time)) {
    evidence.push('未完整覆盖纽约上一自然日，不使用滚动 24 小时替代前日高低。');return {structures,evidence};
  }
  const top=high(prior),bottom=low(prior),hours=(dayStart-prior[0].time)/3600;
  evidence.push(`纽约前日 ${times[boundary-1].day} 共 ${hours} 小时，前日高 ${top}、前日低 ${bottom}，于 ${iso(dayStart)} 可知。`);
  for (const [price,name,up] of [[top,'前日高',true],[bottom,'前日低',false]] as const){
    const edge=prior.find(b=>(up?b.high:b.low)===price)!;
    const event=day.find(b=>up?b.high>price:b.low<price);
    const swept=event && event.close<top && event.close>bottom && !(event.high>top && event.low<bottom);
    const action=!event?'尚未越界':swept?'首次越界后收回（扫取候选）':'首次越界不满足单向扫回条件';
    const fact=`${name} ${price}：${action}。${event?`${iso(event.time)} 开盘，范围 ${event.low}–${event.high}，收盘 ${event.close}。`:''}`;
    evidence.push(fact);
    structures.push(pattern(market,'ICT-SMC',name+(swept?' · 扫取候选':''),[{time:edge.time,price}],event?nextCandleTime(event.time,market.interval):dayStart,fact,'horizontal'));
  }
  return {structures,evidence};
}

export function additionalCandles(market:MarketData) {
  const bars=continuousClosedCandles(market),events:ChartStructure[]=[];
  for(let i=Math.max(1,bars.length-80);i<bars.length;i++) {
    const c=bars[i],b=bars[i-1],a=bars[i-2],confirm=nextCandleTime(c.time,market.interval);
    const record=(label:string,first:Candle,fact:string)=>{
      const group=bars.slice(bars.indexOf(first),i+1),lo=low(group),hi=high(group);
      events.push(pattern(market,'裸K分析',label,[{time:first.time,price:lo},{time:c.time,price:hi}],confirm,
        `${label} · ${iso(first.time)} 至 ${iso(confirm)}，范围 ${lo}–${hi}。${fact} 仅为几何观察，不确认趋势反转。`));
    };
    if(c.low>b.low && c.high<b.high) record('内包线',b,`母线 ${b.low}–${b.high} 严格包含后根 ${c.low}–${c.high}，不预设突破方向。`);
    if(!a)continue;
    const body=Math.abs(a.close-a.open),middle=Math.abs(b.close-b.open),half=(a.close+a.open)/2;
    if(body>0 && body>=(a.high-a.low)*.6 && middle<=body*.35 && Math.abs(c.close-c.open)>=body*.5) {
      const morning=a.open>a.close && c.close>c.open && Math.max(b.open,b.close)<=a.close+body*.2 && c.close>half;
      const evening=a.open<a.close && c.close<c.open && Math.min(b.open,b.close)>=a.close-body*.2 && c.close<half;
      if(morning||evening)record(morning?'晨星候选':'黄昏星候选',a,`首根实体 ${body}（至少振幅 60%），中段实体 ${middle}（≤ 首根 35%），反向末根实体至少首根一半，收盘 ${c.close} 越过首根中点 ${half}。连续市场不要求跳空。`);
    }
    if(i<20)continue;
    const prior=bars.slice(i-20,i),top=high(prior),bottom=low(prior);
    if(c.close>bottom && c.close<top && (c.high>top)!==(c.low<bottom))
      record(c.high>top?'上方假突破候选':'下方假突破候选',prior[0],`此前 20 根区间 ${bottom}–${top}，末根 ${c.low}–${c.high} 单侧越界、收盘 ${c.close} 返回区间。`);
  }
  return events.slice(-24);
}

export function responseEvidence(market:MarketData):string[] {
  const flow=market.orderFlow;
  if(flow?.status!=='available' || flow.source!==market.source || flow.symbol!==market.symbol || flow.idGapDetected ||
    flow.asOfMs>market.updatedAt*1000 || market.updatedAt*1000-flow.lastTradeMs>30000)return [];
  const audit=readOrderFlowAudit(flow),fp=flow.footprint;
  if(audit.status!=='available'||audit.audit.scope!=='whole-sample'||fp?.status!=='available'||!fp.signalsAvailable)return [];
  const evidence:string[]=[];
  for(const bar of fp.bars) {
    if(!bar.closed || bar.partialStart)continue;
    const until=bar.timeMs+fp.barSeconds*1000;
    const trades=audit.audit.trades.filter(t=>t.timeMs>=bar.timeMs && t.timeMs<until);
    if(trades.length!==bar.records || trades.length<2)continue;
    const start=trades[0].price,end=trades.at(-1)!.price;
    for(const side of ['buy','sell'] as const) {
      const stacked=bar.cells.filter(c=>side==='buy'?c.stackedBuy:c.stackedSell);
      if(stacked.length<3)continue;
      const absorbed=side==='buy'?bar.delta>0&&end<=start:bar.delta<0&&end>=start;
      const direction=side==='buy'?'主动买':'主动卖';
      evidence.push(`${iso(bar.timeMs/1000)} 起 ${fp.barSeconds} 秒，${direction}方堆叠失衡 ${stacked.length} 档（价档下界 ${stacked.map(c=>c.price).join('、')}），Δ ${bar.delta} ${flow.unit}，成交首尾 ${start} → ${end}。${absorbed?'同向净主动量未推动价格，列为吸收候选；不证明真实挂单吸收。':'未满足同向净量与价格停滞/反向条件。'}`);
    }
  }
  return evidence;
}
