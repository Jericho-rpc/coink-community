import { useEffect, useRef, useState, type RefObject } from 'react';
import { createPortal } from 'react-dom';
import { History } from 'lucide-react';
import { minuteState, parseCoverage, type CoverageAnswer } from '../../third-party/liquidity-mapper-fast/src/shared/coverage';
import type { TerminalFrame } from '../../shared/terminal-feed';
import { useText } from '../../src/language';
import type { MapSend } from './LiquidityMap';
import './history-coverage.css';

type Pair = {trades:unknown; depth:unknown};
export type CoverageCallback = (value:Pair & {requestId:string; key:string}) => void;
type Props = {local:boolean;remote:boolean;choose:(v:boolean)=>void;frame?:TerminalFrame;send:RefObject<MapSend>;receive:RefObject<CoverageCallback>};
const minute=60000, day=1440*minute;
const stamp=(time:number)=>new Date(time).toISOString().slice(5,16).replace('T',' ');
const range=(a:number,b:number)=>`${stamp(a)} – ${stamp(b)}`;
const limits=['-1','0','1','2','3','4','5','6'];
const btcMarkets=['binance:BTCUSDT','binancespot:BTCUSDT','bybit:BTCUSDT','bybitspot:BTCUSDT','okx:BTC-USDT-SWAP','okxspot:BTC-USDT','bitget:BTCUSDT','bitgetspot:BTCUSDT','coinbase:BTC-USD','deribit:BTC-PERPETUAL','hyperliquid:BTC-PERP'];
async function recorder(path:string,signal:AbortSignal) {
  const r=await fetch('/api/market-archive/'+path,{signal:AbortSignal.any([signal,AbortSignal.timeout(12500)]),headers:{'X-Coink-History':'1'},cache:'no-store',redirect:'error',credentials:'omit'});
  if(!r.ok)throw Error();
  return r.json();
}

function Metric({answer,label}:{answer:CoverageAnswer|null;label:string}) {
  const t=useText();
  const item=answer?.instruments[0];
  if(!answer || !item) return <p>{label} · {t('覆盖情况未知','Coverage unknown')}</p>;
  let start=0,end=0,partial=0,missing=0,unknown=0;
  const gaps:{from:number;to:number}[]=[];
  for(let i=0;i<item.seconds.length;i++) {
    const state=minuteState(item.seconds[i],item.held[i]), at=answer.from+i*minute;
    if(state==='missing')missing++;
    else if(state==='unknown')unknown++;
    else { if(!start)start=at; end=at+minute; if(state==='partial')partial++; }
    if(state==='missing'||state==='partial'||state==='unknown') {
      const prev=gaps.at(-1); if(prev?.to===at)prev.to+=minute;else gaps.push({from:at,to:at+minute});
    }
  }
  const recovered=item.recovered.reduce((n,[a,b])=>n+b-a,0);
  return <section>
    <strong>{label}</strong>
    <div>{start?range(start,end):t('无已确认的覆盖时段','No confirmed coverage')}</div>
    <div>{t(`缺失 ${missing} 分钟 · 部分 ${partial} · 未知 ${unknown}`,`Minutes: ${missing} missing · ${partial} partial · ${unknown} unknown`)}</div>
    {recovered>0 && <div>{t('含交易所历史补回','Includes venue backfill')} · {Math.round(recovered/1000)} s</div>}
    {gaps.length>0 && <details><summary>{t(`查看 ${gaps.length} 段不完整区间`,`Show ${gaps.length} incomplete ranges`)}</summary>
      <ul>{gaps.map(g=><li key={g.from}>{range(g.from,g.to)}</li>)}</ul></details>}
  </section>;
}

export function HistoryCoverage({local,remote,frame,choose,send,receive}:Props) {
  const t=useText(), dialog=useRef<HTMLDialogElement>(null);
  const [open,setOpen]=useState(false),[server,setServer]=useState(remote),[offset,setOffset]=useState(-1),[revision,refresh]=useState(0);
  const [result,setResult]=useState<{scope:string;from:number;to:number;depth:CoverageAnswer|null;trades:CoverageAnswer|null}>();
  const [error,setError]=useState(false),[switchError,setSwitchError]=useState(false),[switching,setSwitching]=useState(false);
  const pending=useRef<AbortController|null>(null);
  const [recorderMarket,selectMarket]=useState(btcMarkets[0]);
  const id=server ? recorderMarket : frame?.id;
  const key=`${frame?.id}|${frame?.interval}`;
  const scope=JSON.stringify([server,id,key,offset,revision]);
  useEffect(()=>()=>pending.current?.abort(),[]);
  useEffect(()=>{
    if(!open)return;
    setError(false);setSwitchError(false);setResult(undefined);
    if(!id)return;
    const requestId=crypto.randomUUID(), control=new AbortController();
    const to=Math.floor(Date.now()/minute)*minute-Math.max(offset,0)*day,from=to-(offset<0?60*minute:day);
    const timeout=window.setTimeout(()=>{control.abort();setError(true)},13000);
    const finish=(value:Pair)=>{
      if(control.signal.aborted)return;
      clearTimeout(timeout);
      const trades=parseCoverage(value?.trades,[id],'trades',from,to),depth=parseCoverage(value?.depth,[id],'depth',from,to);
      if(!trades&&!depth)setError(true);else setResult({scope,from,to,trades,depth});
    };
    if(server){
      const query=new URLSearchParams({inst:id,from:String(from),to:String(to)});
      void recorder('coverage?'+query,control.signal).then(finish).catch(()=>{if(!control.signal.aborted){clearTimeout(timeout);setError(true)}});
    }else{
      receive.current=value=>{if(value.requestId===requestId&&value.key===key)finish(value)};
      send.current('history-coverage',{requestId,from,to,key});
    }
    return ()=>{control.abort();clearTimeout(timeout);receive.current=()=>{}};
  },[open,scope,server,id,key,offset,receive,send]);
  const slot=document.getElementById('coink-history-switch');
  if(!slot)return null;
  const current=result?.scope===scope?result:undefined;
  const title=remote?t('自有服务器','My server'):t('历史记录','History');
  const close=()=>dialog.current?.close();
  async function connect(){
    if(!local||switching||!current)return;
    const control=pending.current=new AbortController();
    setSwitching(true);setSwitchError(false);
    try {
      const status=await recorder('health',control.signal);
      if(status?.ok!==true)throw Error();
      if(!control.signal.aborted){choose(true);close()}
    }catch{if(!control.signal.aborted)setSwitchError(true)}
    finally{if(!control.signal.aborted)setSwitching(false)}
  }
  return createPortal(<>
    <button className="switch-language" aria-label={title} title={title} onClick={()=>{setOpen(true);setServer(remote);dialog.current?.showModal()}}><History size={15}/><span>{title}</span></button>
    <dialog className="map-source-dialog history-coverage" ref={dialog} onClose={()=>{pending.current?.abort();setSwitching(false);setOpen(false)}}>
      <header><strong>{t('历史覆盖','History coverage')} · UTC</strong><button aria-label={t('关闭','Close')} onClick={close}>×</button></header>
      <p>{remote?t('当前：录制器页面。下方查询独立于页面内切换的市场。','Recorder view. The query below is independent of market changes inside it.'):t('当前：浏览器直连。查看覆盖不会切换行情源。','Browser feed. Inspecting coverage does not switch feeds.')}</p>
      {local&&!remote&&<div className="coverage-actions">
        <button disabled={switching} aria-pressed={!server} onClick={()=>setServer(false)}>{t('浏览器记录','Browser recording')}</button>
        <button disabled={switching} aria-pressed={server} onClick={()=>setServer(true)}>{t('检查 BTC 录制器','Inspect BTC recorder')}</button>
      </div>}
      <div className="coverage-actions">
        {server?<select disabled={switching} aria-label={t('查询录制市场','Recorded market to inspect')} value={recorderMarket} onChange={e=>selectMarket(e.target.value)}>
          {btcMarkets.map(m=><option key={m}>{m}</option>)}
        </select>:<b>{id||t('等待主图','Waiting for chart')}</b>}
        <select disabled={switching} aria-label={t('查询区间','Window')} value={offset} onChange={e=>setOffset(Number(e.target.value))}>
          {limits.map(n=><option value={n} key={n}>{n==='-1'?t('最近 1 小时','Last hour'):n==='0'?t('最近 24 小时','Last 24h'):t(`${+n+1} 至 ${n} 天前`,`${+n+1}–${n} days ago`)}</option>)}
        </select><button disabled={switching} onClick={()=>refresh(v=>v+1)}>{t('刷新','Refresh')}</button>
      </div>
      {!server&&frame&&<section><strong>{t('主图 K 线快照','Chart candles')} · {frame.instrument} · {frame.seriesInterval}</strong>
        <div>{frame.rows.length?range(frame.rows[0][0],frame.rows.at(-1)![0]):t('暂无可用快照','No current snapshot')}</div>
        <small>{t('仅最近传回的开盘时间范围，最多 500 根，不代表连续覆盖。','Latest candle open times, up to 500 bars. Continuity not implied.')}</small></section>}
      {current ? <>
        <p>{server?t('录制器','Recorder'):t('浏览器','Browser')} · {range(current.from,current.to)}</p>
        <Metric answer={current.trades} label={t('逐笔成交与足迹','Trades and footprint')}/>
        <Metric answer={current.depth} label={t('订单簿深度与热力图','Book depth and heatmap')}/>
        <p>{t('统计完整分钟，结束时间不含在内。无成交不等于缺失。强平事件及估算图层不提供连续覆盖证明。','Closed minutes, exclusive end. A quiet minute is not a gap. Liquidation events and estimates have no continuous coverage guarantee.')}</p>
      </>:error||switchError?<p role="alert">{server?t('录制器尚未就绪，请检查 18762 端口或 SSH 隧道。当前主图保持不变。','Recorder not ready. Check port 18762 or SSH. The current chart is unchanged.'):t('覆盖信息暂不可用，主图保持不变。','Coverage is unavailable. The chart is unchanged.')}</p>:id&&<p role="status">{t('正在读取覆盖记录…','Reading coverage…')}</p>}
      {server && <>
        <p>{t('这里只查询所选 BTC 市场的覆盖，不改变录制器的市场。录制从启动开始，最多滚动保留 7 天。切换将重载主图，返回直连需重新连接。','This query does not change the recorder market. BTC recording starts at launch and rolls over after up to seven days. Switching reloads the chart. Returning reconnects the browser feed.')}</p>
        <details><summary>{t('如何开启录制','Start recording')}</summary>
          <p>{t('Windows 双击 Coink-History.cmd，或在项目目录运行下列命令并保持运行。远程录制见 docs/history-recorder.md。','Open Coink-History.cmd on Windows or keep the command below running. Remote instructions: docs/history-recorder.md.')}</p><code>node scripts/history-recorder.mjs</code>
        </details>
      </>}
      {switchError&&current&&<p role="alert">{t('录制器已断开，保留原行情。','Recorder disconnected. Current feed kept.')}</p>}
      {local&&<footer><button disabled={switching} onClick={()=>{if(remote)choose(false);close()}}>{t('浏览器直连','Browser')}</button>
        {!remote&&server&&<button disabled={switching||!current} onClick={()=>void connect()}>{switching?'…':t('打开服务器记录','Server history')}</button>}</footer>}
    </dialog>
  </>,slot);
}
