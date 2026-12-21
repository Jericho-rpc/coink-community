import {randomUUID} from 'node:crypto';
import type {Fact,MarketStudy,StudyBar,StudyData,StudyInterval,StudyRequest} from '../shared/market-study.ts';
import {matchesInstrument} from '../shared/market-study.ts';
import {tradeQuality} from '../shared/study-quality.ts';
import {levelsMarket,validArchive} from '../shared/study-archive.ts';
import {levelStatus} from '../shared/archive-facts.ts';
import type {ChartSnapshotInput} from '../shared/chart.ts';
import {currentTrade} from '../shared/terminal-feed.ts';
import {floorCandleTime,nextCandleTime} from '../shared/market-intervals.ts';
import {validTimeZone} from '../shared/market-time.ts';
import {indicatorsOf} from '../third-party/tradingagents/indicators.ts';
import {levelsOf,rowOf} from '../third-party/liquidity-mapper-fast/src/shared/profile.ts';
import {scopeOf} from './desk-facts.ts';
import type {WireService} from './wire.ts';
import type {Story} from '../shared/wire.ts';
import type {ChartState,ChartStructure} from '../shared/chart.ts';
import {RuntimeError} from './runtime-error.ts';
import {marketAutoDrawings} from '../src/components/market-auto-drawings.ts';

const endOf=(at:number,tf:StudyInterval)=>tf==='30m'?at+1800000:nextCandleTime(at/1000,tf)*1000;
const fmt=(v:number|null|undefined)=>v==null||!Number.isFinite(v)?'—':Number(v.toPrecision(7)).toLocaleString('en-US',{maximumSignificantDigits:8});
const tone=(v:number)=>v>0?'up':v<0?'down':'flat';
export const chartKey=(m:{exchange:string;type:string;exchangeSymbol:string})=>`${m.exchange}${m.type==='spot'?'spot':''}:${m.exchangeSymbol}`;
export function checkStudyData(d:StudyData,symbol:string,now=Date.now(),snap?:ChartSnapshotInput){
  const fail=():never=>{throw new RuntimeError(400,'study_mismatch','市场、时间或样本不匹配 / Market, time or sample mismatch');};
  const own=d.venues.find(v=>v.market.id===d.market.id),cut=d.event?d.to:d.observed;
  if(!own||!matchesInstrument(d.market)||own.market.kind!==d.market.kind||own.market.quote!==d.market.quote||symbol.replace('/','')!==d.market.base+d.market.quote||
    !validTimeZone(d.zone)||d.from>=d.to||d.to>d.observed+1||d.observed>now+10000||(!d.event&&(!currentTrade(d.observed,d.received,now)||!own.online||
      d.to-d.from!==60000||d.to%1000!==0||d.to>d.observed||Math.min(d.observed,d.received??d.observed)-d.to>=3000))||
    new Set(d.venues.map(v=>v.market.id)).size!==d.venues.length||!d.series.some(s=>s.tf===d.interval)||new Set(d.series.map(s=>s.tf)).size!==d.series.length)fail();
  if(!validArchive(d)||d.event&&(d.price!==undefined||d.lines.length)||!d.event&&!d.price)fail();
  if(snap){
    const expected=snap.candles.filter(c=>endOf(c.time*1000,d.interval)<=cut).slice(-500);
    const actual=d.series.find(s=>s.tf===d.interval)!.bars;
    if(d.event||snap.candles.at(-1)?.close!==d.price||expected.length!==actual.length||expected.some((c,i)=>
      [c.time*1000,c.open,c.high,c.low,c.close,c.volume].some((num,j)=>num!==actual[i][j])))fail();
  }
  if(d.profile&&(d.profile.from>=d.profile.to||d.profile.to>cut||d.profile.from<(d.event?d.from:d.from-60000)||d.profile.from%60000||d.profile.to%60000))fail();
  for(const {tf,bars} of d.series)for(const [i,[at]] of bars.entries())if((tf==='30m'?at%1800000:floorCandleTime(at/1000,tf)*1000-at)||endOf(at,tf)>cut||i&&bars[i-1][0]>=at)fail();
  for(const v of d.venues){
    const base=v.preceding;
    if(base&&(v.sampled||base.to!==d.from||base.from!==d.from-(d.to-d.from)||base.covered!==d.to-d.from||base.covered>1800000||base.covered%1000))fail();
    if(!matchesInstrument(v.market)||v.market.base!==d.market.base||v.market.kind==='spot'&&(v.oi||v.funding||v.liquidations.length)||
      v.oi&&(v.oi.length!==2||v.oi[0][0]<d.from-300000||v.oi[0][0]>d.from||v.oi[1][0]<=d.from||v.oi[1][0]>d.to)||v.funding&&v.funding[0]>d.to)fail();
    let last=d.from;
    for(const b of v.bins){if(b.from<last||b.to<=b.from||b.to>d.to||b.covered>b.to-b.from||b.covered%1000||v.sampled&&b.covered)fail();last=b.to;}
    if(Boolean(v.firstMove)!==Boolean(v.moveBase)||v.firstMove&&v.moveBase&&(
      v.moveBase[0]<d.from||v.moveBase[0]>=v.firstMove[0]||v.firstMove[0]+1000>d.to||v.firstMove[0]%1000||v.moveBase[0]%1000||
      Math.abs(v.firstMove[1]/v.moveBase[1]-1)<.001))fail();
  }
  if([...d.books.map(b=>b.at),...d.absorption.map(r=>r[0]),...d.icebergs.map(r=>r[0]),...d.venues.flatMap(v=>[...v.large,...v.liquidations].map(r=>r[0]))].some(t=>t<d.from||t>=d.to)||
    d.lines.some(l=>l.first[0]>l.last[0]||l.last[0]>cut)||d.books.length===2&&d.books[0].at>=d.books[1].at)fail();
}

export function contiguous(bars:StudyBar[],tf:StudyInterval,cut:number){
  let i=bars.length;
  if(i===0||endOf(endOf(bars[i-1][0],tf),tf)<=cut)return [];
  while(i>0&&(i===bars.length||endOf(bars[i-1][0],tf)===bars[i][0]))i--;
  return bars.slice(i);
}
type Add=(group:Fact['group'],label:string,value:string,fields?:Partial<Fact>)=>void;
function candles(d:StudyData,add:Add,t:(a:string,b:string)=>string){
  const cut=d.event?d.to:d.observed;
  for(const {tf,bars:input} of d.series){
    const bars=contiguous(input,tf,cut),last=bars.at(-1);
    if(!last||bars.length<20){add('structure',tf,t('连续收盘不足 20 根','Fewer than 20 consecutive closes'),{coverage:'missing'});continue;}
    const {columns}=indicatorsOf({dates:bars.map(b=>new Date(b[0]).toISOString()),closes:bars.map(b=>b[4]),highs:bars.map(b=>b[2]),lows:bars.map(b=>b[3])},[{name:'ema'},{name:'rsi'},{name:'macd'},{name:'atr'},{name:'adx'}],bars.length-20);
    const read=(k:string)=>columns[k]?.at(-1),ema=read('ema_20'),recent=bars.slice(-20);
    const volume=recent.reduce((n,b)=>n+b[5],0),vwap=volume?recent.reduce((n,b)=>n+(b[2]+b[3]+b[4])/3*b[5],0)/volume:null;
    const status=ema==null?'unknown':tone(last[4]-ema);
    const span={from:recent[0][0],to:endOf(last[0],tf)};
    add('structure',`${tf} · ${t('收盘 / EMA20','Close / EMA20')}`,`${fmt(last[4])} / ${fmt(ema)} · VWAP20 ${fmt(vwap)}`,{...span,tone:status,price:last[4],metric:`close:${tf}`,amount:last[4]});
    const hi=(values:StudyBar[])=>Math.max(...values.map(r=>r[2])),lo=(values:StudyBar[])=>Math.min(...values.map(r=>r[3]));
    const prev=recent.slice(0,10),now=recent.slice(10),higher=hi(now)>hi(prev)&&lo(now)>lo(prev),lower=hi(now)<hi(prev)&&lo(now)<lo(prev);
    add('structure',`${tf} · ${higher?t('高低点抬升','Higher range'):lower?t('高低点下移','Lower range'):t('区间交错','Overlapping ranges')}`,
      `${fmt(lo(prev))}–${fmt(hi(prev))} → ${fmt(lo(now))}–${fmt(hi(now))}`,{...span,tone:higher?'up':lower?'down':'flat',metric:`range:${tf}`});
    add('structure',tf,`RSI ${fmt(read('rsi_14'))} · MACD Δ ${fmt(read('macd_histogram_12_26_9'))} · ATR ${fmt(read('atr_14'))} · ADX ${fmt(read('adx_14'))}`,{...span,tone:'flat'});
    const prior=bars.slice(-21,-1);
    if(prior.length===20){
      const hi=Math.max(...prior.map(b=>b[2])),lo=Math.min(...prior.map(b=>b[3])),avg=prior.reduce((n,b)=>n+b[5],0)/20;
      add('structure',`${tf} · ${t('前20根区间','Prior 20 range')}`,`${fmt(lo)} – ${fmt(hi)} · ${t('量比','Volume ratio')} ${fmt(avg?last[5]/avg:null)}×`,{...span,tone:last[4]>hi?'up':last[4]<lo?'down':'flat',price:last[4],metric:`prior:${tf}`});
      if(last[2]>hi||last[3]<lo){
        const up=last[4]>hi,down=last[4]<lo;
        add('structure',`${tf} · `+(up?t('收盘上破','Closed above'):down?t('收盘下破','Closed below'):t('刺穿后收回区间','Closed back inside')),
          `${fmt(lo)} – ${fmt(hi)} · ${t('收盘','Close')} ${fmt(last[4])}`,
          {from:last[0],to:span.to,tone:up?'up':down?'down':'flat',metric:up||down?'break':'retest',price:up?hi:down?lo:last[4]});
      }
    }
  }
  if(d.event){
    const minutes=d.series.find(v=>v.tf==='1m')?.bars??[],rows=minutes.filter(b=>b[0]>=d.from&&b[0]<d.to);
    const width=rows.length;
    if(!width||width*60000!==d.to-d.from||rows[0][0]!==d.from){add('structure',t('异动区间','Event'),t('缺少完整分钟线','Incomplete minute candles'),{coverage:'missing'});return;}
    const sum=(b:StudyBar[])=>b.reduce((n,row)=>n+row[5],0),vol=sum(rows),close=rows.at(-1)![4];
    const baseline=minutes.filter(b=>b[0]<d.from).slice(-20*width),ref=baseline.length===width*20&&baseline[0][0]===d.from-20*width*60000?sum(baseline)/20:0;
    const amplitude=(b:StudyBar[])=>(Math.max(...b.map(r=>r[2]))-Math.min(...b.map(r=>r[3])))/b[0][1];
    const avg=ref?Array.from({length:20},(_,i)=>amplitude(baseline.slice(i*width,(i+1)*width))).reduce((a,b)=>a+b,0)/20:0;
    add('structure',t('异动区间 · 涨跌','Event · change'),`${fmt((close/rows[0][1]-1)*100)}% · ${t('成交量 / 前20窗均量','Volume vs prior 20 windows')} ${fmt(ref?vol/ref:null)}×`,{tone:tone(close-rows[0][1]),price:close,metric:'event',amount:close});
    add('structure',t('振幅 / 前20窗均幅','Range vs prior 20 windows'),`${fmt(amplitude(rows)*100)}% · ${fmt(avg?amplitude(rows)/avg:null)}×`,{tone:'flat',coverage:avg?'full':'partial'});
    // The original auto-drawing engine treats the last candle as forming. At the
    // event open it can only confirm lines from earlier, fully closed bars.
    const before=minutes.filter(b=>b[0]<=d.from).map(([ms,open,high,low,close,volume])=>({time:ms/1000,open,high,low,close,volume}));
    const pre=marketAutoDrawings(before,'1m',d.from/1000);
    for(const line of pre){
      const low=Math.min(line.first.price,line.last.price),high=Math.max(line.first.price,line.last.price);
      const name=line.kind==='fvg'?'FVG':line.kind==='trend'?t('趋势线','Trend'):line.side==='support'?t('支撑','Support'):t('阻力','Resistance');
      add('structure',t('事前 1m','Prior 1m')+' · '+name,`${fmt(line.first.price)} → ${fmt(line.last.price)}`,{from:line.first.time*1000,to:d.from,price:line.last.price,tone:'flat',metric:'prior-line'});
      if(line.kind==='trend')continue;
      const level=line.side==='resistance'?high:low,prior=before.at(-2)?.close;
      if(prior==null)continue;
      const up=line.side==='resistance'&&prior<=level&&close>level,down=line.side==='support'&&prior>=level&&close<level;
      if(up||down)add('structure',name+' · '+(up?t('收盘上破','Close above'):t('收盘下破','Close below')),`${fmt(prior)} → ${fmt(close)} · ${fmt(level)} ${d.market.quote}`,{tone:up?'up':'down',price:level,metric:'break'});
    }
  }
}

export function collectFacts(d:StudyData,language:'zh'|'en',structures:ChartStructure[]=[],chart?:ChartState,object?:string){
  const t=(zh:string,en:string)=>language==='zh'?zh:en,facts:Fact[]=[];
  const add:Add=(group,label,value,extra)=>facts.push({id:`f${facts.length+1}`,group,label,value,market:d.market.id,from:d.from,to:d.to,tone:'unknown',coverage:'full',...extra});
  if(d.price&&!d.event){
    const lag=d.received===undefined?'':` · ${t(d.received<d.observed?'时钟偏差':'成交延迟',d.received<d.observed?'Clock skew':'Trade lag')} ${Math.abs(d.received-d.observed)} ms`;
    add('structure',t('最新成交','Last trade'),`${fmt(d.price)} ${d.market.quote}${lag}`,{from:d.observed,to:d.observed+1,price:d.price,metric:'last',amount:d.price,tone:'flat'});
  }
  candles(d,add,t);
  const moves:{id:string;at:number;price:number;base:number}[]=[];
  for(const v of d.venues){
    const market=v.market.id,partial={market,coverage:'partial' as const},missing={market,coverage:'missing' as const};
    const label=v.market.kind==='spot'?t('现货','Spot'):t('永续','Perp');
    const quality=tradeQuality(d,v),covered=quality.coveredMs,full=quality.state==='full';
    if(!full){
      const reason={offline:t('已断流','Disconnected'),sample:t('逐笔抽样','Sampled'),missing:t('缺失','Missing'),stale:t('末段过期','Stale end'),partial:t('部分覆盖','Partial')}[quality.state];
      add('flow',t('成交质量','Trade quality'),`${reason} · ${covered/1000}/${quality.windowMs/1000}s`,{...missing,metric:'quality'});
      if(quality.state==='offline'||quality.state==='stale')continue;
    }
    if(v.bins.length){
      const buy=v.bins.reduce((n,b)=>n+b.buy,0),sell=v.bins.reduce((n,b)=>n+b.sell,0);
      const units=v.sampled?v.market.quote:'USD';
      const stats={market,coverage:full?'full' as const:'partial' as const};
      add('flow',label+' · '+t('主动买 / 卖','Buy / sell'),`${fmt(buy)} / ${fmt(sell)} ${units} · Δ ${fmt(buy-sell)} · ${v.sampled?t('逐笔样本','Sample'):`${covered/1000}/${(d.to-d.from)/1000}s`}`,{...stats,tone:tone(buy-sell),metric:`delta:${units}`,amount:buy-sell});
      if(full){
        const base=v.preceding;
        if(base&&base.covered===d.to-d.from&&base.to===d.from){
          const before=(base.buy+base.sell)*1000/base.covered,after=(buy+sell)*1000/covered;
          add('flow',t('前窗 → 本窗 · 成交速度','Previous → current window · turnover'),`${fmt(before)} → ${fmt(after)} USD/s`,{
            ...stats,from:base.from,metric:'pace',amount:after,change:after-before,tone:'flat'});
        }
        const speed=(b:typeof v.bins[number])=>(b.buy+b.sell)*1000/(b.to-b.from),first=v.bins[0],last=v.bins.at(-1)!;
        if(first!==last)add('flow',t('首段 → 末段','First → last'),`${fmt(speed(first))} → ${fmt(speed(last))} USD/s`,{...stats,tone:'flat',metric:'speed',amount:speed(last),change:speed(last)-speed(first)});
        const rate=(b:typeof first)=>(b.buy-b.sell)*1000/(b.to-b.from);
        if(first!==last)add('flow',t('累计差额斜率 · 首段 → 末段','CVD slope · first → last'),`${fmt(rate(first))} → ${fmt(rate(last))} USD/s`,{...stats,tone:'flat',metric:'cvd-rate',amount:rate(last),change:rate(last)-rate(first)});
        if(v.firstMove&&v.moveBase&&v.moveBase[0]===d.from)moves.push({id:market,at:v.firstMove[0],price:v.firstMove[1],base:v.moveBase[1]});
      }
    }else add('flow',label,t('无成交覆盖','No trade coverage'),missing);
    for(const [at,side,price,usd] of v.large.slice(0,2))add('flow',side==='buy'?t('大额主动买','Large buy'):t('大额主动卖','Large sell'),`${fmt(usd)} USD @ ${fmt(price)}`,{...partial,from:at,to:at+1,price,tone:side==='buy'?'up':'down',metric:'large:'+side,amount:usd});
    if(v.market.kind==='spot')continue;
    if(v.oi?.length===2){const [a,b]=v.oi;add('derivatives',a[0]===d.from&&b[0]===d.to?'OI':t('OI · 邻近采样','OI · nearby samples'),`${fmt(a[1])} → ${fmt(b[1])} ${v.market.base} · ${fmt((b[1]/a[1]-1)*100)}%`,{...partial,from:a[0],to:b[0],tone:'flat',metric:'oi',amount:b[1],change:b[1]-a[1]});}
    else add('derivatives','OI','—',missing);
    if(v.funding&&d.to-v.funding[0]>86400000)add('derivatives',t('资金费率','Funding'),t('已过期','Stale'),missing);
    else if(v.funding)add('derivatives',t('已结资金费率','Settled funding'),`${fmt(v.funding[1]*100)}% / 8h`,{market,from:v.funding[0],to:v.funding[0]+1,tone:'flat',metric:'funding',amount:v.funding[1]});
    else add('derivatives',t('资金费率','Funding'),'—',missing);
    if(!v.liquidations.length)add('derivatives',t('强平','Liquidations'),t('无可核对记录','No verified records'),missing);
    for(const side of ['long','short'] as const){const rows=v.liquidations.filter(r=>r[1]===side).sort((a,b)=>a[0]-b[0]);if(!rows.length)continue;
      add('derivatives',side==='short'?t('已记录空单强平','Reported shorts liquidated'):t('已记录多单强平','Reported longs liquidated'),`${rows.length} · ${fmt(rows.reduce((n,r)=>n+r[3],0))} USD`,{...partial,from:rows[0][0],to:rows.at(-1)![0]+1,tone:side==='short'?'up':'down',metric:`liq:${side}`});}
  }
  if(moves.length>=2)for(const m of moves.sort((a,b)=>a.at-b.at))add('flow',t('秒均价首次偏移 ≥0.1%','First ≥0.1% shift in second VWAP'),`${fmt(m.base)} → ${fmt(m.price)} · ${fmt(100*(m.price/m.base-1))}% · +${(m.at-d.from)/1000}s`,{market:m.id,from:m.at,to:m.at+1000,price:m.price,tone:tone(m.price-m.base),metric:'move'});
  for(const v of d.venues){
    const market=v.market.id,shift=moves.find(m=>m.id===market);
    if(['offline','stale'].includes(tradeQuality(d,v).state))continue;
    const first=v.liquidations.slice().sort((a,b)=>a[0]-b[0])[0];
    if(shift&&first){
      const offset=Math.floor(first[0]/1000)-Math.floor(shift.at/1000);
      add('derivatives',t('首笔已录强平相对价格偏移','First recorded liquidation vs price shift'),
        `${offset>0?'+':''}${offset}s · ${first[1]==='short'?t('空单','Short'):t('多单','Long')} · ${fmt(first[3])} USD`,
        {market,metric:'liq-timing',coverage:'partial',from:first[0],to:first[0]+1,price:first[2],change:offset,tone:'flat'});
    }
    if(v.large.length>1){
      const sorted=v.large.slice().sort((a,b)=>a[0]-b[0]);
      const total=(side:'buy'|'sell')=>sorted.reduce((a,r)=>a+(r[1]===side?r[3]:0),0);
      add('flow',t('大单样本 · 主动买 / 卖','Large prints · buy / sell'),`${fmt(total('buy'))} / ${fmt(total('sell'))} USD · ${sorted.length}`,
        {market,from:sorted[0][0],to:sorted.at(-1)![0]+1,coverage:'partial',metric:'large:sample',tone:'flat'});
    }
  }
  for(const kind of ['spot','perpetual'] as const){
    const sources=d.venues.filter(v=>v.market.kind===kind);
    if(!sources.length)continue;
    const usable=sources.filter(v=>tradeQuality(d,v).state==='full');
    const sum=usable.flatMap(v=>v.bins).reduce((a,b)=>a+b.buy-b.sell,0);
    const label=kind==='spot'?t('现货合计','Spot total'):t('永续合计','Perp total');
    add('flow',`${label} · ${usable.length}/${sources.length}`,usable.length?`Δ ${fmt(sum)} USD · ${t('只计完整窗口','Full windows only')}`:t('暂无完整成交窗口','No full trade windows'),{
      market:`aggregate:${kind}`,metric:`aggregate:${kind}`,members:usable.map(v=>v.market.id),tone:usable.length?tone(sum):'unknown',
      coverage:!usable.length?'missing':usable.length===sources.length?'full':'partial',amount:usable.length?sum:undefined});
  }
  if(d.venues.some(v=>v.market.id===levelsMarket)){
    const l=d.archive?.levels,r=l?.potential.at(-1),fresh=r&&l&&l.cut-r.at<=90*60000;
    const band=r?.bands.findLast(([p])=>p<=1.000001)??r?.bands[0];
    if(fresh&&band)add('derivatives',t('Hyperliquid 潜在强平 · 下方 / 上方','Potential liquidations · below / above'),
      `${l.group} · ${fmt(r.mark)} USD ±${fmt(band[0])}% · ${fmt(band[1])} / ${fmt(band[2])} USD`,
      {coverage:'partial',market:levelsMarket,metric:'level',from:r.at,to:Math.max(r.at+1,r.known),price:r.mark,tone:'flat'});
    else add('derivatives',t('Hyperliquid 潜在强平价','Hyperliquid potential liquidation levels'),r?t('仅有较早快照','Historical samples only'):levelStatus(l?.state??'unavailable',language==='zh'),{coverage:'missing',market:levelsMarket});
  }
  const latest=d.books.at(-1),start=d.books[0];
  if(latest&&latest.bid+latest.ask>0){
    const obi=(latest.bid-latest.ask)/(latest.bid+latest.ask);
    add('book','OBI · ±1%',`${fmt(obi)} · ${fmt(latest.bid)} / ${fmt(latest.ask)} USD · ${t('接收时间','Receipt time')}`,{from:latest.at,to:latest.at+1,tone:tone(obi),coverage:'partial',metric:'obi',amount:obi});
    for(const side of ['bidWall','askWall'] as const){
      const w=latest[side],prev=start[side];if(!w)continue;
      const same=prev&&start!==latest&&prev[0]===w[0];
      add('book',side==='bidWall'?t('最大买墙','Largest bid'):t('最大卖墙','Largest ask'),`${prev&&start!==latest?`${fmt(prev[1])} @ ${fmt(prev[0])} → `:''}${fmt(w[1])} USD @ ${fmt(w[0])}`,{
        from:prev?start.at:latest.at,to:latest.at+1,price:w[0],coverage:'partial',tone:'flat',metric:side,amount:w[1],change:same?w[1]-prev[1]:undefined});
    }
  }else add('book',t('盘口','Book'),'—',{coverage:'missing'});
  for(const [name,items] of [[t('吸收候选','Possible absorption'),d.absorption],[t('冰山候选','Possible iceberg'),d.icebergs]] as const){
    if(!items.length)add('book',name,'—',{coverage:'missing'});
    for(const [at,side,price,usd] of items.slice(0,4))add('book',name,`${side==='buy'?t('主动买','Buy'):t('主动卖','Sell')} · ${fmt(usd)} USD @ ${fmt(price)}`,{price,from:at,to:at+1,tone:'flat',coverage:'partial'});
  }
  if(d.profile){const {rows,step,from,to}=d.profile,levels=levelsOf(new Map(rows.map(([price,b,s])=>[rowOf(price,step),b+s])),step,.7);
    if(levels)add('book','POC / VAH / VAL',[levels.poc,levels.vah,levels.val].map(fmt).join(' / '),{from,to,price:levels.poc,coverage:'partial',tone:'flat'});
    for(const [price,b,s] of [...rows].sort((a,b)=>b[1]+b[2]-a[1]-a[2]).slice(0,4))add('book',t('足迹 · 买 / 卖','Footprint · buy / sell'),`${fmt(price)} · ${fmt(b)} / ${fmt(s)} USD`,{from,to,price,metric:'footprint',coverage:'partial',tone:tone(b-s)});
  }else add('book','POC / VAH / VAL','—',{coverage:'missing'});
  // Keep market evidence IDs stable when ChartRun selects the final objects after preview.
  for(const l of d.lines)add('structure',`${t('自动线','Auto')} · ${l.kind==='fvg'?'FVG':l.side==='support'?t('支撑','Support'):t('阻力','Resistance')}`,`${fmt(l.first[1])} → ${fmt(l.last[1])}`,{from:l.first[0],to:l.last[0]+1,price:l.last[1],metric:'line:'+l.kind,tone:'flat'});
  for(const s of structures.slice(0,8)){
    const point=s.points.at(-1),cut=d.event?d.to:d.observed;
    if(!point||point.time*1000>cut||s.confirmedAt*1000>cut||d.event&&chart&&chart.snapshot.capturedAt*1000>cut)continue;
    add('structure',t(s.label,s.kind),`${s.status==='confirmed'?t('已确认','Confirmed'):t('候选','Candidate')} · ${fmt(point.price)}`,{from:point.time*1000,to:point.time*1000+1,price:point.price,metric:'pattern',tone:'flat'});
  }
  const selected=chart?.objects.filter(v=>!v.hidden&&(!object||v.id===object)).slice(-12)??[];
  for(const shape of selected){
    const p=shape.points.at(-1),cut=d.event?d.to:d.observed;
    if(!p||p.time*1000>cut||chart!.snapshot.capturedAt*1000>cut)continue;
    const label=shape.category||shape.type;
    add('structure',t('原图锚点','Saved drawing')+' · '+label,`${fmt(p.price)} · R${chart!.revision}`,{from:p.time*1000,to:p.time*1000+1,price:p.price,tone:'flat',metric:'anchor'});
    const at=p.time*1000,stop=endOf(at,d.interval);
    const own=d.venues.find(v=>v.market.id===d.market.id);
    const inside=own?.bins.filter(b=>b.from>=at&&b.to<=stop)??[];
    if(!inside.length)continue;
    const total=inside.reduce((n,b)=>n+b.buy-b.sell,0),full=inside.reduce((n,b)=>n+b.covered,0)===stop-at&&!own?.sampled;
    add('flow',`${label} · ${t('锚点所在 K 线','Anchor bar')} Δ`,`${fmt(total)} ${own?.sampled?d.market.quote:'USD'}`,{from:inside[0].from,to:inside.at(-1)!.to,price:p.price,tone:tone(total),coverage:full?'full':'partial',metric:'anchor-flow'});
  }
  if(object&&!facts.some(f=>f.metric==='anchor'))add('structure',t('原图锚点','Saved drawing'),t('当时尚不可用','Not known at the cut-off'),{coverage:'missing'});
  return facts;
}

export async function studyNews(d:StudyData,wire:Pick<WireService,'list'|'detail'> & Partial<Pick<WireService,'around'>>){
  let truncated=false;
  const incomplete=()=>{truncated=true};
  const extra=d.event&&wire.around?wire.around(d.market.base,d.from,d.to,incomplete).catch(()=>{incomplete();return []}):[];
  const [result,nearby]=await Promise.all([Promise.allSettled([wire.list('latest'),wire.list('important'),wire.list('equation')]),extra]);
  const articles=new Map<string,Story>();let feeds=0;
  const include=(row:Story)=>{
    if(!scopeOf(row,d.market.base)||row.time<d.from-86400000||row.time>Math.min(d.observed,d.to+3600000))return;
    if(!articles.has(row.key)||articles.get(row.key)!.time>row.time)articles.set(row.key,row);
  };
  nearby.forEach(include);
  for(const response of result){
    if(response.status!=='fulfilled'||response.value.stale)continue;
    feeds++;
    response.value.data.forEach(include);
  }
  const sorted=[...articles.values()].sort((a,b)=>Math.abs(a.time-d.from)-Math.abs(b.time-d.from));
  const closest=[...new Set([...sorted.filter(r=>r.time<d.from).slice(0,4),...sorted])].slice(0,8);
  if(d.event)await Promise.allSettled(closest.filter(r=>r.key.startsWith('event-')).slice(0,3).map(async r=>{
    const detail=await wire.detail(r.key);if(detail.stale)return;
    const first=detail.data.reports.filter(x=>x.time>=d.from-86400000&&x.time<=r.time).sort((a,b)=>a.time-b.time)[0];
    if(first)articles.set(r.key,{...first,key:r.key});
  }));
  return {feeds,truncated,items:closest.map(r=>articles.get(r.key)!).sort((a,b)=>a.time-b.time)};
}

export function appendStudyNews(facts:Fact[],d:StudyData,zh:boolean,news?:Awaited<ReturnType<typeof studyNews>>){
  const extra=(f:Omit<Fact,'id'|'market'>)=>{if(facts.length<800)facts.push({...f,market:d.market.id,id:`f${facts.length+1}`});};
  for(const item of news?.items??[]){
    const relation=item.time<d.from?'before':item.time<d.to?'during':'after';
    extra({group:'news',fetchedAt:Date.now(),label:item.source.slice(0,150),value:((zh?item.title:item.en||item.title)+' · '+(zh?item.summary:item.summaryEn||item.summary)).slice(0,550),
      tone:'flat',coverage:'partial',story:item.key,from:item.time,to:item.time+1,relation});
  }
  if(news?.truncated)extra({group:'news',label:zh?'事件报道':'Event timeline',value:zh?'事前 24 小时报道未完整覆盖（上游或翻页限制）':'Incomplete 24h pre-event coverage (feed or page limit)',coverage:'partial',tone:'unknown',from:d.from,to:d.to});
  if(!news?.items.length||news.feeds<3)extra({group:'news',label:zh?'资讯覆盖':'News coverage',value:`${news?.feeds??0}/3 · ${zh?'可用列表，未检索到不等于没有消息':'available feeds; no match is inconclusive'}`,coverage:'missing',tone:'unknown',from:d.from,to:d.to});
}

export function makeStudy(o:{request:StudyRequest;requestId:string;sessionId:string;symbol:string;interval:string;question:string;news?:Awaited<ReturnType<typeof studyNews>>;
  chart?:ChartState;structures?:ChartStructure[];previous?:MarketStudy}):MarketStudy {
  const {request:r,requestId,sessionId,symbol,interval,question,previous,news}=o;
  const common={version:r.version,sessionId,requestId,question,symbol,interval,mode:r.mode,seats:[],crossChecked:false};
  const context=previous?{question:previous.question,answer:previous.seats.at(-1)?.opinion?.explanation,at:previous.observed}:undefined;
  if(r.reuse&&previous)return {...previous,...common,offer:undefined,facts:previous.facts.slice(),marks:undefined,audit:undefined,lookups:[],parent:r.reuse,comparison:undefined,context};
  const d=r.data!,language=r.language,zh=language==='zh';
  const facts=collectFacts(d,language,o.structures,o.chart,r.chartRef?.object);
  const extra=(f:Omit<Fact,'id'|'market'>)=>facts.push({...f,market:d.market.id,id:`f${facts.length+1}`});
  if(r.mode!=='agent'||news)appendStudyNews(facts,d,zh,news);
  if(previous){
    if(previous.market.id!==d.market.id||previous.tf!==d.interval||previous.observed>d.observed)throw new RuntimeError(409,'study_compare','请选择同一市场、周期的较早记录 / Select an earlier matching study');
    const event=previous.facts.find(f=>f.metric==='event'&&f.coverage==='full');
    if(event?.price&&d.price&&d.observed>previous.to)extra({group:'change',metric:'post-event',label:zh?'事后复盘 · 事件收盘 → 最新成交':'Follow-up · Event close → last trade',value:`${fmt(event.price)} → ${fmt(d.price)} ${d.market.quote} · ${fmt((d.price/event.price-1)*100)}%`,from:previous.to,to:d.observed,coverage:'full',tone:tone(d.price-event.price),price:event.price});
    for(const f of facts.slice()){
      if(f.members&&f.coverage!=='missing'&&f.amount!=null){
        const before=previous.facts.find(x=>x.market===f.market&&x.members&&x.amount!=null&&x.to-x.from===f.to-f.from);
        if(!before||before.amount==null||before.to>=f.to)continue;
        const title=f.market==='aggregate:spot'?(zh?'现货差额':'Spot delta'):(zh?'永续差额':'Perp delta');
        if(before.members!.slice().sort().join('|')!==f.members.slice().sort().join('|')){
          extra({group:'change',label:title,value:zh?'两次计入的市场不同，未比较合计':'Different market sets; totals not compared',coverage:'missing',tone:'unknown',from:before.to,to:f.to});continue;
        }
        extra({group:'change',metric:`change:${f.market}`,label:title,value:`${fmt(before.amount)} → ${fmt(f.amount)} USD`,from:before.to,to:f.to,
          change:f.amount-before.amount,coverage:f.coverage==='full'&&before.coverage==='full'?'full':'partial',tone:tone(f.amount-before.amount)});continue;
      }
      if(!f.metric||f.members||f.market!==d.market.id||f.amount==null||f.coverage!=='full')continue;
      const prior=previous.facts.find(x=>x.metric===f.metric&&x.market===f.market&&x.coverage==='full'&&x.amount!=null&&x.to-x.from===f.to-f.from);
      if(prior?.amount==null||prior.to>=f.to)continue;
      const unit=f.metric.startsWith('delta:')?f.metric.slice(6):['speed','cvd-rate','pace'].includes(f.metric)?'USD/s':d.market.quote;
      extra({group:'change',metric:'change:'+f.metric,change:f.amount-prior.amount,label:f.metric.startsWith('close:')?f.metric.slice(6)+(zh?' · 收盘':' · Close'):f.metric.startsWith('delta:')?(zh?'成交差额':'Taker delta'):f.label,value:`${fmt(prior.amount)} → ${fmt(f.amount)} · Δ ${fmt(f.amount-prior.amount)} ${unit}`,from:prior.to,to:f.to,coverage:'full',tone:tone(f.amount-prior.amount)});
    }
    for(const f of facts.slice()){
      if(!f.metric?.startsWith('range:')||f.market!==d.market.id||f.coverage!=='full')continue;
      const prior=previous.facts.find(x=>x.market===f.market&&x.metric===f.metric&&x.coverage==='full');
      if(!prior||prior.to>=f.to)continue;
      const title=(v:Fact)=>v.tone==='up'?(zh?'抬升':'Higher'):v.tone==='down'?(zh?'下移':'Lower'):(zh?'交错':'Mixed');
      extra({group:'change',metric:'change:'+f.metric,label:`${f.metric.slice(6)} · ${zh?'结构':'Structure'}`,value:`${title(prior)} → ${title(f)}`,from:prior.to,to:f.to,coverage:'full',tone:f.tone});
    }
    if(!facts.some(f=>f.group==='change'))extra({group:'change',label:zh?'对照':'Comparison',value:zh?'没有可比的完整窗口':'No matching complete windows',coverage:'missing',tone:'unknown',from:d.from,to:d.to});
  }
  return {...common,snapshotId:randomUUID(),market:d.market,tf:d.interval,zone:d.zone,observed:d.observed,from:d.from,to:d.to,event:d.event,language,
    facts,frames:r.version===3?d.series:undefined,archive:d.archive,series:d.series.find(s=>s.tf===(d.event?'1m':d.interval))?.bars??[],venues:d.venues,comparison:previous?.requestId,chartRef:o.chart?.runId,context};
}
