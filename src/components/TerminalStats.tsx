import {useState} from 'react';
import {X} from 'lucide-react';
import {useText} from '../language';
import type {TerminalFrame} from '../../shared/terminal-feed';
import {averageTrueRange,createFlowBar,parkinsonVolatility,rollingRealizedVolatility,rollingVolumeZScores,SECONDS_PER_YEAR} from '../../third-party/order-flow-screener/lib/engine/analytics';
import {VENUE_LOGOS} from '../../third-party/order-flow-screener/lib/config/instruments';
import {VENUE_LABEL} from '../../third-party/order-flow-screener/lib/format';

const seconds:Record<string,number>={'1m':60,'5m':300,'15m':900,'30m':1800,'1h':3600,'4h':14400,'1d':86400};
const display=(n:number|null|undefined,unit='')=>n==null||!Number.isFinite(n)?'—':n.toLocaleString('en-US',{maximumSignificantDigits:5})+unit;
export function VenueTable({frame,close}:{frame?:TerminalFrame;close:()=>void}){
  const t=useText(),groups=frame?.comparison??[];
  return <aside className="flow-tools venue-comparison">
    <header className="tool-heading">{t('跨所对比','Venue comparison')} · {frame?.base}<button className="icon-btn" aria-label={t('关闭跨所对比','Close comparison')} onClick={close}><X size={15}/></button></header>
    <div>{groups.map(({kind,quote,stats,missing})=><table key={kind+quote}>
      <caption>{kind==='spot'?t('现货','Spot'):t('永续','Perpetual')} · {quote} · {t('满 60 秒','60s ready')} {stats.filter(s=>s.coveredSeconds===60).length}/{stats.length+(missing?.length??0)}</caption>
      <thead><tr><th>{t('交易所','Venue')}</th><th>{t('成交价','Last')} · {quote}</th><th>{t('偏离中位价','vs median')} bp</th><th>{t('1 分钟成交占比','Share 1m')}</th><th>{t('1 分钟净买入','Delta 1m')} · {frame?.base}</th><th>{t('领先/滞后','Lead/lag')}</th></tr></thead>
      <tbody>{stats.map(s=><tr key={s.venue}>
        <td><img alt="" width="14" height="14" src={VENUE_LOGOS[s.venue]}/>{VENUE_LABEL[s.venue].replace(/ (Spot|Perp)$/,'')}</td>
        <td>{s.last.toLocaleString('en-US',{maximumSignificantDigits:10})}</td>
        <td>{stats.length>1?s.premiumBps.toFixed(2):'—'}</td>
        {s.coveredSeconds===60?<>
          <td>{stats.filter(s=>s.coveredSeconds===60).length>1?<><i style={{width:`${s.share*100}%`}}/>{(100*s.share).toFixed(1)}%</>:'—'}</td>
          <td className={s.delta>0?'positive':s.delta<0?'negative':''}>{display(s.delta)}</td>
          <td title={s.leadCorr===null?t('共同样本或相关性不足','Insufficient overlap or correlation'):`ρ ${s.leadCorr.toFixed(2)}`}>{s.leadMs===null?'—':s.leadMs===0?t('同步','In sync'):`${s.leadMs>0?'+':''}${s.leadMs} ms`}</td>
        </>:<><td>{t('采集中','Collecting')} {s.coveredSeconds}/60s</td><td>—</td><td>—</td></>}
      </tr>)}{missing?.map(({venue,offline})=><tr key={venue} className="venue-muted">
        <td><img alt="" width="14" height="14" src={VENUE_LOGOS[venue]}/>{VENUE_LABEL[venue].replace(/ (Spot|Perp)$/,'')}</td>
        <td>{offline?t('不可用','Unavailable'):t('等待成交','Waiting')}</td><td>—</td><td>—</td><td>—</td><td>—</td>
      </tr>)}</tbody>
    </table>)}{!groups.length&&<p className="terminal-empty">{frame?.replay?t('回放中','Replaying'):t('等待成交','Waiting for trades')}</p>}</div>
  </aside>;
}
function Strip({label,value,points}:{label:string;value:string;points?:(number|null)[]}) {
  const recent=points?.filter((n):n is number=>n!==null&&Number.isFinite(n)).slice(-60)??[];
  const lo=Math.min(...recent),span=Math.max(...recent)-lo;
  return <div><span>{label}</span><strong>{value}</strong>{recent.length>1&&<svg viewBox="0 0 90 24" aria-hidden="true"><polyline points={recent.map((n,i)=>`${i*90/(recent.length-1)},${span?22-(n-lo)/span*20:12}`).join(' ')}/></svg>}</div>;
}
export default function TerminalStats({frame}:{frame?:TerminalFrame}) {
  const t=useText(),[period,setPeriod]=useState(20);
  const step=seconds[frame?.interval??''], rows=frame?.rows??[];
  // Only settled consecutive candles from the selected venue, never a synthetic partial bucket.
  const bars=[];
  for(let i=rows.length-2;i>=0&&i>=rows.length-1-period-60;i--){
    const [time,open,high,low,close,volume]=rows[i];
    if(!step||rows[i+1][0]-time!==step*1000||!(low>0&&high>=low&&volume>=0&&close>0))break;
    bars.unshift({...createFlowBar(time,open,0),close,high,low,volume});
  }
  const sample=bars.slice(-period),rv=rollingRealizedVolatility(bars,period,step,SECONDS_PER_YEAR.crypto,period).map(p=>p.value);
  const z=rollingVolumeZScores(bars,period,period).map(p=>p.z);
  return <div className="terminal-stats">
    <label>{frame?.interval} · {t('已收盘','Closed')} <select value={period} onChange={e=>setPeriod(Number(e.target.value))}>{[20,50,100].map(n=><option key={n} value={n}>{n} {t('根','bars')}</option>)}</select></label>
    <Strip label={t('成交量偏离','Volume Z')} value={display(z.at(-1),'σ')} points={z}/>
    <Strip label={t('年化波动率','Realized vol (ann.)')} value={display(rv.at(-1),'%')} points={rv}/>
    <Strip label={t('高低价波动率','Parkinson (ann.)')} value={display(sample.length===period?parkinsonVolatility(sample,step,SECONDS_PER_YEAR.crypto):null,'%')}/>
    <Strip label={['ATR · 14',frame?.quote].filter(Boolean).join(' · ')} value={display(bars.length>=14?averageTrueRange(bars,14):null)}/>
  </div>;
}
