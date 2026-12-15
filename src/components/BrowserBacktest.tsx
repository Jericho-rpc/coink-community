import {useEffect,useRef,useState} from 'react';
import type {PersonalStrategy} from '../../shared/runtime';
import type {TerminalFrame} from '../../shared/terminal-feed';
import {currentTrade} from '../../shared/terminal-feed';
import {STRATEGY_TEMPLATES} from '../../shared/strategy-templates';
import {simulateRules} from '../../shared/strategy-backtest';
import {ruleWarmup} from '../../shared/strategy-evaluation';
import {nextCandleTime,MARKET_INTERVALS} from '../../shared/market-intervals';
import {marketTimeZoneLabel,formatMarketTime} from '../../shared/market-time';
import {directGet,feedTarget,readBars,venues,venueName} from '../feeds/mapper';
import {useText} from '../language';
import {templateCopy} from './strategy-copy';
import './BrowserBacktest.css';

type Result=ReturnType<typeof simulateRules>&{from:number;to:number;count:number;market:string;tf:string};
const pct=(v:number)=>`${v.toFixed(2)}%`;
export default function BrowserBacktest({frame,strategy}:{frame?:TerminalFrame;strategy?:PersonalStrategy}){
  const t=useText(),[choice,select]=useState(0),[fee,setFee]=useState('10');
  const [venue,setVenue]=useState<typeof venues[number]>('binance'),[busy,loading]=useState(false);
  const [result,show]=useState<Result>(),[error,fail]=useState('');
  const pending=useRef<AbortController|null>(null);
  const spec=strategy?.spec??STRATEGY_TEMPLATES[choice].spec;
  const count=Math.max(100,2+Math.max(...[...spec.entryRules,...spec.exitRules].map(ruleWarmup)));
  const unavailable=!strategy&&(!frame?.connected||frame.replay||frame.instrument!==frame.id||frame.interval!==frame.seriesInterval||!frame.rows.length);
  const reset=()=>{pending.current?.abort();show(undefined);fail('');loading(false)};
  useEffect(()=>()=>pending.current?.abort(),[]);
  async function run(){
    if(busy)return;
    const ctrl=new AbortController();pending.current=ctrl;loading(true);show(undefined);fail('');
    try{
      const tf=strategy?.interval??frame?.interval;
      const interval=MARKET_INTERVALS.find(i=>i===tf);
      if(!tf||(!interval&&tf!=='30m'))throw Error(t('暂不支持该周期','Unsupported interval'));
      if(!spec.entryRules.length||spec.questions.length)throw Error(t('请先补全策略规则','Complete the strategy rules first'));
      const bps=Number(fee);
      if(!fee.trim()||!Number.isFinite(bps)||bps<0||bps>100)throw Error(t('手续费范围为 0–100 基点','Fees must be 0–100 bps'));
      const next=(time:number)=>interval?nextCandleTime(time,interval):time+1800;
      const market=strategy?`${venueName[venue]} · ${strategy.symbol} · ${t('现货','Spot')}`:frame?.id;
      if(!market||!strategy&&(!frame||unavailable||!currentTrade(frame.observed,frame.received,Date.now())))throw Error(t('等待本所实时 K 线','Waiting for live candles'));
      const rows=strategy?(await readBars(feedTarget(strategy.symbol,strategy.interval,venue,'spot'),directGet(ctrl.signal),300)).candles:
        frame!.rows.map(([ms,open,high,low,close,volume])=>({time:ms/1000,open,high,low,close,volume}));
      if(ctrl.signal.aborted)return;
      // Both feeds provide the open candle last. Do not treat it as a fill or a signal.
      const bars=rows.slice(0,-1);
      if(bars.length<count)throw Error(t(`已收盘 ${bars.length} 根，至少需要 ${count} 根`,`${bars.length} closed bars; ${count} required`));
      if(bars.some((b,i)=>next(b.time)!==rows[i+1].time||![b.open,b.close,b.high,b.low,b.volume].every(Number.isFinite)||b.low<=0||b.volume<0||b.low>Math.min(b.open,b.close)||b.high<Math.max(b.open,b.close)))
        throw Error(t('K 线有缺口或数值异常，未计算','Gaps or invalid bars. Backtest stopped.'));
      show({...simulateRules(bars,spec,bps),from:bars[0].time,to:next(bars.at(-1)!.time),market,tf,count:bars.length});
    }catch(e){if(!ctrl.signal.aborted)fail(e instanceof Error?e.message:t('数据不可用','Data unavailable'))}
    finally{if(!ctrl.signal.aborted)loading(false)}
  }
  return <section className="browser-backtest">
    <div className="backtest-controls">
      {strategy?<label>{t('行情 · USDT 现货','Source · USDT spot')}<select value={venue} disabled={busy} onChange={e=>{reset();setVenue(e.target.value as typeof venue)}}>{venues.map(v=><option value={v} key={v}>{venueName[v]}</option>)}</select></label>:
        <label>{t('策略模板','Strategy')}<select disabled={busy} value={choice} onChange={e=>{reset();select(Number(e.target.value))}}>{STRATEGY_TEMPLATES.map((s,i)=><option value={i} key={s.id}>{templateCopy(s).name}</option>)}</select></label>}
      <label>{t('单边手续费 (bp)','Fee per side (bp)')}<input type="number" min="0" max="100" step="any" value={fee} onChange={e=>{reset();setFee(e.target.value)}} disabled={busy}/></label>
      <button type="button" className="button primary" disabled={busy||unavailable} onClick={run}>{busy?t('读取中…','Loading…'):t('开始回测','Run backtest')}</button>
    </div>
    <p>{strategy?`${strategy.symbol} · ${strategy.interval}`:`${frame?.id??'—'} · ${frame?.interval??'—'}`} · {t('收盘确认，下一根开盘成交','Signal at close, fill at next open')}</p>
    <small>{t('初始 10,000 · 不加杠杆 · 不计滑点、借币与资金费 · 仅本次模拟','10,000 initial · No leverage, slippage, borrow or funding · Session only')}</small>
    {unavailable&&<p role="status">{t('等待本所实时 K 线','Waiting for this market’s candles')}</p>}
    {error&&<p role="alert" className="warning-text">{error}</p>}
    {result&&<><p role="status">{result.market} · {result.tf} · {result.count} {t('根已收盘','closed bars')}<br/>{formatMarketTime(result.from)} – {formatMarketTime(result.to)} · {marketTimeZoneLabel}</p>
      <dl>{[[t('净收益率','Net return'),pct(result.returnPercent)],[t('最大回撤','Max drawdown'),pct(result.maxDrawdownPercent)],[t('交易次数','Trades'),result.tradeCount],[t('胜率','Win rate'),result.tradeCount?pct(result.winRate):'—']].map(([name,v])=><div key={name}><dt>{name}</dt><dd>{v}</dd></div>)}</dl>
      {result.trades.length>0&&<details><summary>{t('模拟明细','Simulated fills')}</summary><div className="bt-trades"><table><thead><tr><th>{t('开仓时间','Open')}</th><th>{t('入场价','Entry')}</th><th>{t('出场价','Exit')}</th><th>{t('净收益率','Return')}</th></tr></thead><tbody>{result.trades.map(r=><tr key={r.entryTime}><td>{formatMarketTime(r.entryTime)}</td><td>{r.entry}</td><td>{r.exit}</td><td>{pct(r.netReturnPercent)}</td></tr>)}</tbody></table></div></details>}
    </>}
  </section>;
}
