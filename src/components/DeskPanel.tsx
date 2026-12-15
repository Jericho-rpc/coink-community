import {useEffect,useRef,useState} from 'react';
import {ArrowUpRight,ChevronRight,Layers} from 'lucide-react';
import {biasNames,reviewUsage,roleNames,type DeskReview,type DeskSeat} from '../../shared/desk-review';
import {formatMarketEvidenceTime,formatMarketTime} from '../../shared/market-time';
import {storyPath} from '../../shared/wire';
import type {Analysis,Message} from '../api';
import {useText} from '../language';
import './DeskPanel.css';

const number=(v:number|null)=>v==null?'—':v.toLocaleString('en-US',{maximumSignificantDigits:8});
const signed=(v:number)=>(v>0?'+':'')+number(v);
const pair=(labels:readonly [string,string]):[string,string]=>[labels[0],labels[1]];
const stateText={ready:['已完成','Done'],missing:['无样本','No sample'],local:['未调用','Not run'],failed:['调用未完成','Call failed'],invalid:['引用或格式无效','Invalid response'],stopped:['已停止','Stopped']} as const;

export function DeskTabs({open,setOpen,busy}:{open:boolean;setOpen:(value:boolean)=>void;busy:boolean}) {
  const t=useText();
  return <div className="desk-tabs" role="group" aria-label={t('分析方式','Analysis mode')}>
    <button aria-pressed={!open} disabled={busy} onClick={()=>setOpen(false)}>{t('图表对话','Chart chat')}</button>
    <button aria-pressed={open} disabled={busy} onClick={()=>setOpen(true)}>{t('历史研判','Saved reviews')}</button>
  </div>;
}

function Evidence({review}:{review:DeskReview}) {
  const t=useText(), f=review.facts, flow=f.flow;
  const max=Math.max(1e-10,...(flow?.delta||[]).map(n=>Math.abs(n??0)));
  const data=[['EMA 20',f.ema],['RSI 14',f.rsi],[t('MACD 柱','MACD Hist.'),f.macd],['ATR 14',f.atr],['ADX 14',f.adx],[t('量比 · 前20根','Vol / prior 20'),f.volumeRatio]] as const;
  const unhealthy=Object.values(f.feeds).filter(v=>v!=='ok');
  return <div className="desk-facts">
    <div data-ref="e1" tabIndex={-1}><b>[1] {t('行情快照','Market snapshot')}</b><p>{t('成交时间','Trade time')} · {formatMarketEvidenceTime(review.observedMs/1000)}</p><p>{t('当时价格','Price at capture')} {number(f.price)} · {t('已收盘','Closed')} {f.closed}</p>
      <p>{t('最近两根收盘价','Last two closes')} {number(f.previous)} → {number(f.close)}</p></div>
    <div data-ref="e2" tabIndex={-1}><b>[2] {t('收盘指标','Closed-bar indicators')}</b><dl>{data.map(([key,v])=><div key={key}><dt>{key}</dt><dd>{number(v)}</dd></div>)}</dl></div>
    <div data-ref="e3" tabIndex={-1}><b>[3] {t('近 20 根高低点','20-bar extremes')}</b><p>{number(f.low)} – {number(f.high)} USDT</p></div>
    <div data-ref="e4" tabIndex={-1}><b>[4] {t('主动成交','Taker trades')}</b>{flow?<>
      <p>{flow.count} {t('笔','prints')} · {((flow.last-flow.first)/1000).toFixed(2)} s · Δ {signed(flow.buy-flow.sell)} USDT</p>
      <div className="desk-tape">{flow.delta.map((v,i)=><span key={i} title={`${formatMarketTime(review.observedMs/1000-(5-i)*10,'clock')} · ${v===null?'—':signed(v)+' USDT'}`}>
        {v===null?'·':<i className={v>0?'bid':'ask'} style={{height:`${Math.max(2,Math.abs(v)/max*48)}%`}}/>}</span>)}</div>
      <p>{t('每 10 秒样本差额 · 空点无样本','10 s sampled delta · dot = no samples')}</p>
      <p><strong className="desk-bullish">{t('买','Buy')} {number(flow.buy)}</strong> / <strong className="desk-bearish">{t('卖','Sell')} {number(flow.sell)}</strong> USDT</p>
    </>:<p>{t('无可用成交样本','No usable prints')}</p>}</div>
    <div><b>{t('相关快讯 · 24 小时','Related news · 24 h')}</b>
      {unhealthy.length>0&&<p>{t(`${unhealthy.length} 组列表未更新，已排除`,`${unhealthy.length} unavailable or stale lists excluded`)}</p>}
      {!f.stories.length&&<p>{t('暂无可引用报道','No matching reports')}</p>}
      {f.stories.map((s,i)=><div className="desk-story" key={s.key} data-ref={'e'+(5+i)} tabIndex={-1}>
        <a href={storyPath(s.key)} target="_blank" rel="noopener noreferrer">[{5+i}] {s.title} <ArrowUpRight size={12}/></a>
        <p>{s.scope==='asset'?t('品种','Asset'):t('宏观','Macro')} · {s.source} · {formatMarketEvidenceTime(s.time/1000)}</p>
        {s.summary&&<p>{s.summary}</p>}</div>)}
    </div>
  </div>;
}

function Result({message,onView}:{message:Message;onView:(analysis:Analysis)=>void}) {
  const t=useText(),review=message.review!,a=message.analysis!,f=review.facts,usage=reviewUsage(review);
  const evidence=useRef<HTMLDetailsElement>(null),lead=review.seats[4].opinion,challenge=review.seats[3];
  const [readers,setReaders]=useState(!lead&&!!review.provider);
  const jump=(id:string)=>{
    if(!evidence.current)return;
    evidence.current.open=true;
    const row=evidence.current.querySelector<HTMLElement>(`[data-ref="${id}"]`);
    row?.focus({preventScroll:true});row?.scrollIntoView({block:'nearest'});
  };
  const refs=(s:DeskSeat)=>s.opinion?.refs.map(id=><button key={id} className="desk-ref" onClick={()=>jump(id)} aria-label={t('查看证据 ','Show evidence ')+id.substring(1)}>[{id.substring(1)}]</button>);
  const details=(s:DeskSeat)=><div key={s.role} className="desk-opinion"><div><b>{t(...pair(roleNames[s.role]))}</b>
    {s.opinion?<strong className={'desk-'+s.opinion.bias}>{t(...pair(biasNames[s.opinion.bias]))}</strong>:<span>{t(...pair(stateText[s.state]))}</span>}</div>
    {s.opinion&&<p>{s.opinion.text} {refs(s)}</p>}</div>;
  const position=Math.max(0,Math.min(100,100*(f.price-f.low)/(f.high-f.low||1)));
  return <>
    <div className="desk-identity"><span>{a.symbol} · {a.dataSource.toUpperCase()} · {a.chart?.snapshot.market?.type==='spot'?t('现货','Spot'):t('永续','Perp')} · {a.interval}</span>
      <time>{t('快照','Snapshot')} · {formatMarketEvidenceTime(a.chart!.snapshot.capturedAt)}</time></div>
    <section className="desk-result">
      <div className="desk-headline">{lead?<strong className={'desk-'+lead.bias}>{t(...pair(biasNames[lead.bias]))}</strong>:<strong>{review.provider?t('未形成综合结论','No synthesis'):t('本地数据核对','Local evidence')}</strong>}
        <span>{t('规则','Rules')} · {t(...pair(biasNames[a.bias as keyof typeof biasNames]))}</span></div>
      {lead&&<p>{lead.text} {refs(review.seats[4])}</p>}
      {challenge.opinion&&<p className="desk-challenge"><b>{t('反证','Countercase')} · </b>{challenge.opinion.text} {refs(challenge)}</p>}
      <div className="desk-summary"><span>{t('收盘涨跌','Close change')} <b className={f.close>f.previous?'desk-bullish':f.close<f.previous?'desk-bearish':''}>{signed(Number(((f.close/f.previous-1)*100).toFixed(2)))}%</b></span>
        <span>{t('主动买占比','Taker buy share')} <b>{f.flow?`${(100*f.flow.buy/(f.flow.buy+f.flow.sell)).toFixed(1)}%`:'—'}</b></span>
        <span>{t('快讯','News')} <b>{f.stories.length||'—'}</b></span></div>
      {(!f.flow||review.provider&&!review.seats[1].opinion)&&<small>{t('未纳入主动成交初评','No order flow opinion')}</small>}
      {(!f.stories.length||review.provider&&!review.seats[2].opinion)&&<small>{t('未纳入消息面初评','No news opinion')}</small>}
    </section>
    <section className="desk-bounds"><div><b>{t('收盘确认','Close confirmation')} · {a.interval}</b><button className="desk-ref" onClick={()=>jump('e3')}>[3]</button><span>USDT</span></div>
      <div className="desk-scale"><i style={{left:`${position}%`}}/></div>
      <div className="desk-levels"><span>{number(f.low)}</span><b>{number(f.price)}</b><span>{number(f.high)}</span></div>
      <p>{lead?.bias==='bullish'?t('收盘突破上沿确认，跌破下沿失效。','A close above confirms. A close below invalidates.'):lead?.bias==='bearish'?t('收盘跌破下沿确认，突破上沿失效。','A close below confirms. A close above invalidates.'):t('收盘越过区间边界后重新评估。','Reassess after a close outside the range.')}</p>
    </section>
    <div className="desk-usage">{review.provider??t('本地','Local')} · {usage.calls} {t('次调用','calls')} · {usage.tokens==null?t('用量未知','Usage unknown'):`${usage.tokens.toLocaleString('en-US')} tokens`}</div>
    {review.provider&&<details open={readers} onToggle={e=>setReaders(e.currentTarget.open)}><summary>{t('各方观点','Role breakdown')}<ChevronRight size={15}/></summary>{review.seats.map(details)}</details>}
    <details ref={evidence} open={!review.provider}><summary>{t('依据与来源','Evidence & sources')}<ChevronRight size={15}/></summary><Evidence review={review}/></details>
    <button className="desk-chart" onClick={()=>onView(a)}><Layers size={14}/>{t('打开当时图表','View saved chart')}</button>
  </>;
}

type Props={messages:Message[];selectedId:string;openReview:(id:string)=>void;onView:(a:Analysis)=>void;
  busy:boolean;onChat:()=>void};
export function DeskPanel(p:Props) {
  const t=useText(), container=useRef<HTMLDivElement>(null);
  const history=p.messages.filter(m=>m.review&&m.analysis).reverse();
  const current=history.find(m=>m.id===p.selectedId)??history[0];
  useEffect(()=>{if(container.current)container.current.scrollTop=0;},[current?.id,p.busy]);
  return <div className="desk-panel">
    <div className="desk-scroll" ref={container}>
      {history.length>1&&<select disabled={p.busy} aria-label={t('研判记录','Saved reviews')} value={current.id} onChange={e=>p.openReview(e.target.value)}>
        {history.map(row=><option key={row.id} value={row.id}>{row.analysis?.interval} · {formatMarketEvidenceTime(row.analysis!.chart!.snapshot.capturedAt)} · {row.review!.provider?t('研判','Review'):t('本地','Local')}</option>)}
      </select>}
      {current&&<Result key={current.id} message={current} onView={p.onView}/>}
    </div>
    <footer>
      <button onClick={p.onChat}>{t('返回市场研究','Back to research')}<ArrowUpRight size={14}/></button>
    </footer>
  </div>;
}
