import type {Fact,MarketStudy} from './market-study.ts';
import {hourMs,levelKinds,levelsMarket,tapeKinds,type ArchiveHour,type LevelHistory} from './study-archive.ts';

export type ArchiveKind=typeof levelKinds[number]|typeof tapeKinds[number];
export type Grain='sample'|'hour'|'day';
type Row=Omit<Fact,'id'>;
const fmt=(v:number)=>String(Number(v.toPrecision(8)));
const iso=(at:number)=>new Date(at).toISOString();
const names:Record<ArchiveKind,[string,string]>={potential:['潜在强平','Potential liquidations'],stops:['止损价位','Stop levels'],takes:['止盈价位','Take-profit levels'],
  profile:['成交量分布','Volume profile'],heatmap:['历史热力图 · ±1% 均值','Historical heatmap · ±1% mean'],
  accounts:['多头账户占比','Long accounts'],activeAccounts:['活跃多头账户占比','Active long accounts'],topAccounts:['大户多头账户占比','Top long accounts'],topPositions:['大户多头持仓占比','Top long positions'],
  flow:['主动买 / 卖','Taker buy / sell'],forced:['已报强平 · 多 / 空','Reported liquidations · long / short'],large:['大单样本 · 买 / 卖','Large prints · buy / sell'],
  oi:['持仓量','Open interest'],depth:['±1% 挂单 · 买 / 卖','±1% depth · bid / ask'],funding:['已结费率','Settled funding']};
export function levelStatus(state:LevelHistory['state'],zh:boolean){
  const labels={off:['托管历史已关闭','Hosted history off'],excluded:['未选 Hyperliquid','Hyperliquid excluded'],unsupported:['仅 BTC','BTC only'],
    outside:['超出免费时间窗','Outside free window'],unavailable:['本次未取得价位','Levels unavailable'],partial:['部分价位快照','Partial level samples'],ready:['价位快照','Level samples']};
  return labels[state][zh?0:1];
}

// Build only the requested projection. Identical frozen inputs yield the same
// citation, including on follow-up when no browser connection is available.
export function archiveFacts(s:Pick<MarketStudy,'archive'|'language'|'market'>,kind:ArchiveKind,grain:Grain,market?:string):Row[]{
  const a=s.archive;if(!a)return [];
  const zh=s.language==='zh',label=names[kind][zh?0:1],metric=`archive:${kind}:${grain}`,out:Row[]=[];
  if(kind==='potential'||kind==='stops'||kind==='takes'){
    if(market&&market!==levelsMarket)return [];
    const l=a.levels,rows=l[kind],held=new Map<number,typeof rows[number]>();
    const span=grain==='day'?24*hourMs:grain==='sample'?1:hourMs;
    for(const r of rows)held.set(Math.floor(r.known/span),r);
    const group=zh?{all:'全部',profitable:'盈利组',losing:'亏损组'}[l.group]:l.group;
    for(const r of held.values()){
      const old=l.cut-r.at>90*60000;
      const bands=r.bands.map(([p,b,a])=>`${fmt(p)}%: ${fmt(b)}/${fmt(a)}`).join(' · ');
      out.push({market:levelsMarket,group:'derivatives',metric,label:`${label} · ${group}`,coverage:'partial',tone:'flat',
        from:r.at,to:Math.max(r.at+1,r.known),price:r.mark,
        value:`${old?(zh?'历史样本 · ':'Historical · '):''}${zh?'标记价':'Mark'} ${fmt(r.mark)} USD · ${zh?'下方/上方累计 USD':'Cumulative below/above USD'} · ${bands} · ${zh?'可知于':'Known'} ${iso(r.known)}`});
    }
  }else if(kind==='heatmap'){
    if(market&&market!==s.market.id)return [];
    for(const [from,to,mid,bid,ask] of a.heatmap??[])out.push({market:s.market.id,metric,from,to,group:'book',tone:'flat',coverage:'partial',label,
      value:`${(to-from)/60000} min · ${zh?'中价':'Mid'} ${fmt(mid)} ${s.market.quote} · ${zh?'买 / 卖':'Bid / ask'} ≈ ${fmt(bid)} / ${fmt(ask)} USD`});
  }else for(const venue of a.markets){
    if(market&&venue.id!==market)continue;
    const sets=grain==='hour'?venue.hours.map(h=>[h]):[venue.hours];
    for(const set of sets){
      const rows=set.filter(h=>h[kind]);if(!rows.length)continue;
      const first=rows[0],last=rows.at(-1)!;
      const row:Row={market:venue.id,metric,label,from:first.from,to:last.to,tone:'flat',coverage:'partial',value:'',
        group:kind==='depth'?'book':kind==='large'||kind==='flow'?'flow':'derivatives'};
      const sum=(get:(h:ArchiveHour)=>number)=>rows.reduce((v,h)=>v+get(h),0);
      if(kind==='flow'){
        const b=sum(h=>h.flow![0]),a=sum(h=>h.flow![1]),m=sum(h=>h.flow![2]);
        const minutes=(set.at(-1)!.to-set[0].from)/60000;
        if(m===minutes)row.coverage='full';
        row.value=`${fmt(b)} / ${fmt(a)} USD · Δ ${fmt(b-a)} USD · ${zh?'完整分钟':'Full minutes'} ${m}/${minutes}`+(m===minutes?` · ${fmt((a+b)/(m*60))} USD/s`:'');
      }else if(kind==='forced'||kind==='large'){
        const peak=rows.reduce((max,h)=>h[kind]![3]>max[3]?h[kind]!:max,first[kind]!);
        row.value=`${fmt(sum(h=>h[kind]![0]))} / ${fmt(sum(h=>h[kind]![1]))} USD · n=${sum(h=>h[kind]![2])} · ${zh?'最大样本':'Largest sample'} ${fmt(peak[3])} USD @ ${iso(peak[4])}`;
      }else if(kind==='profile'){
        const area=(h:ArchiveHour)=>`POC ${fmt(h.profile![0])} · VAH ${fmt(h.profile![1])} · VAL ${fmt(h.profile![2])} ${s.market.quote}`;
        row.group='flow';row.value=`${first===last?'':area(first)+' → '}${area(last)} · ${zh?'分时样本':'Windows'} ${rows.length}`;
      }else {
        const u=first[kind]!,v=last[kind]!;
        const point=(h:ArchiveHour)=>{
          if(kind==='oi')return `${fmt(h.oi![1])} ${s.market.base}`;
          if(kind==='funding')return `${fmt(h.funding![1]*100)}% / 8h`;
          if(kind!=='depth')return `${fmt(h[kind]![1]*100)}%`;
          const [,mid,b,a]=h.depth!;
          return `${fmt(b)} / ${fmt(a)} USD @ ${fmt(mid)} · OBI ${fmt((b-a)/(b+a))}`;
        };
        row.from=Math.max(1,u[0]-1);row.to=v[0];
        row.value=(first===last?'':`${point(first)} → `)+point(last)+` · n=${rows.length}`;
      }
      out.push(row);
    }
  }
  return out.sort((a,b)=>b.to-a.to||b.from-a.from);
}

export function matchesArchiveFact(s:MarketStudy,f:Fact){
  const [,kind,grain]=f.metric?.split(':')??[];
  if(!f.metric?.startsWith('archive:')||![...levelKinds,...tapeKinds].some(k=>k===kind)||(grain!=='day'&&grain!=='hour'&&!(grain==='sample'&&levelKinds.some(k=>k===kind))))return false;
  return archiveFacts(s,kind as ArchiveKind,grain,f.market).some(row=>{
    const keys=Object.keys(row) as (keyof Row)[];
    return keys.length===Object.keys(f).length-1&&keys.every(key=>row[key]===f[key]);
  });
}
