import { useEffect, useRef, useState, type RefObject } from 'react';
import { createPortal } from 'react-dom';
import { History } from 'lucide-react';
import { MAP_ENTRY, MAP_TUNNEL } from '../../shared/liquidity-map';
import { useLanguage, useText } from '../language';
import { getScopedItem, setScopedItem, requestWorkspaceId } from '../storage';
import { TERMINAL_CHANNEL, type TerminalFrame, type TerminalEvents } from '../../shared/terminal-feed';
import { marketAutoDrawings } from './market-auto-drawings';
import type { Market } from '../api';
import {MARKET_INTERVALS} from '../../shared/market-intervals';
import './OrderFlowTerminal.css';

function HistorySwitch({remote, choose}:{remote:boolean;choose:(v:boolean)=>void}) {
  const t=useText();
  const dialog=useRef<HTMLDialogElement>(null);
  const pending=useRef<AbortController|null>(null);
  const [status,setStatus]=useState<'idle'|'busy'|'offline'>('idle');
  useEffect(()=>()=>pending.current?.abort(),[]);
  const slot=document.getElementById('coink-history-switch');
  if (!slot) return null;
  const historyLabel=remote?t('自有服务器','My server'):t('历史记录','History');
  async function connect(){
    pending.current?.abort();
    const controller=pending.current=new AbortController();
    setStatus('busy');
    try {
      const response=await fetch('/api/market-archive/health',{signal:controller.signal,headers:{'X-Coink-History':'1'},cache:'no-store',redirect:'error',credentials:'omit'});
      if(!response.ok || (await response.json()).ok!==true) throw new Error();
      if(!controller.signal.aborted){ choose(true);dialog.current?.close(); }
    } catch { if(!controller.signal.aborted)setStatus('offline'); }
  }
  return createPortal(<>
    <button className="switch-language" aria-label={historyLabel} title={historyLabel} onClick={()=>dialog.current?.showModal()}><History size={15}/><span>{historyLabel}</span></button>
    <dialog className="map-source-dialog" ref={dialog} onClose={()=>{pending.current?.abort();setStatus('idle')}}>
      <header><strong>{t('历史记录','History')} · BTC</strong><button aria-label={t('关闭','Close')} onClick={()=>dialog.current?.close()}>×</button></header>
      <p>{t('自有服务器 · 7 天滚动录制','Private server · 7-day rolling history')}</p>
      <p>{t('双击 Coink-History.cmd，连接后保持窗口打开。','Open Coink-History.cmd and leave it running while connected.')}</p>
      {status==='offline'&&<p role="alert">{t('未连上录制器，请检查 SSH 隧道。','Recorder unavailable. Check your SSH tunnel.')}</p>}
      <footer><button onClick={()=>{choose(false);dialog.current?.close()}}>{t('浏览器直连','Browser')}</button>
        <button disabled={status==='busy'} onClick={()=>void connect()}>{status==='busy'?'…':t('打开服务器记录','Server history')}</button></footer>
    </dialog>
  </>,slot);
}

export type MapSend=(action:string, payload?:Record<string,unknown>)=>void;
export type MapSelection={symbol?:string;interval?:string;venue?:string;instrument?:string};
type Props={initial:MapSelection;theme:string;auto:boolean;market:Market|null;
  frame?:TerminalFrame;onFrame:(frame?:TerminalFrame)=>void;sendRef:RefObject<MapSend>;onRemote:(remote:boolean)=>void;
  stream:RefObject<(batch:TerminalEvents)=>void>;capture:boolean;compare:boolean};
export default function LiquidityMap({initial,theme,auto,market,frame,onFrame,sendRef,onRemote,stream,capture,compare}:Props) {
  const [personal,setPersonal]=useState(false);
  const [hosted,setHosted]=useState(()=>{try{return getScopedItem('coink:hosted-levels')!=='0'}catch{return false}});
  const levelsSlot=document.getElementById('coink-levels');
  const lang=useLanguage(),t=useText();
  const community=__COINK_BUILD_EDITION__==='community'&&['127.0.0.1','localhost','[::1]'].includes(location.hostname);
  const remote=community&&personal;
  const ref=useRef<HTMLIFrameElement>(null);
  const latest=useRef({theme,frame,onFrame,initial,capture,compare});latest.current={theme,frame,onFrame,initial,capture,compare};
  const [attempt,retry]=useState(0), [failed,fail]=useState(false);
  useEffect(()=>{
    const el=ref.current,owner=requestWorkspaceId(); if(!el)return;
    const origin=location.origin;
    const send:MapSend=(action,payload)=>{
      if(!remote && owner===requestWorkspaceId())el.contentWindow?.postMessage({channel:TERMINAL_CHANNEL,action,...payload},origin);
    };
    sendRef.current=send;
    const ctx=latest.current, first=ctx.frame;
    const params=new URLSearchParams({source:remote?'server':'browser',lang,tour:'0'});
    if(remote)params.set('coin','BTC');
    else {
      if(!hosted){params.set('history','off');params.set('levels','off')}
      const base=first?.base||ctx.initial.symbol?.match(/^([A-Z0-9]+)USDT$/)?.[1];
      const venue=first?.venue||ctx.initial.venue, tf=first?.interval||ctx.initial.interval;
      const instrument=first?.id||ctx.initial.instrument;
      if(base)params.set('coin',base);
      if(venue)params.set('venue',venue);
      if(instrument)params.set('instrument',instrument);
      if(tf)params.set('tf',tf);
      params.set('palette',ctx.theme);
    }
    fail(false);
    let timeout:number|undefined, expiry:number|undefined;
    if(!remote)timeout=window.setTimeout(()=>fail(true),25000);
    function receive(e:MessageEvent){
      if(remote || !el?.contentWindow || e.source!==el.contentWindow || e.origin!==origin || owner!==requestWorkspaceId() || e.data?.channel!==TERMINAL_CHANNEL)return;
      if(e.data.action==='ready'){clearTimeout(timeout);fail(false);send('theme',{theme:latest.current.theme});send('capture',{enabled:latest.current.capture});send('compare',{enabled:latest.current.compare});}
      if(e.data.action==='events'&&latest.current.capture)stream.current(e.data.batch);
      if((e.data.action==='inspected'||e.data.action==='collected'||e.data.action==='picked')&&e.data.key===latest.current.frame?.id+'|'+latest.current.frame?.interval)
        window.dispatchEvent(new CustomEvent('coink:study-result',{detail:e.data}));
      if(e.data.action==='leave'){clearTimeout(expiry);latest.current.onFrame();}
      const f=e.data.frame;
      if(e.data.action==='frame'&&f&&typeof f.id==='string'&&typeof f.base==='string'&&typeof f.interval==='string'&&Array.isArray(f.rows)){
        clearTimeout(expiry);
        latest.current.onFrame(f);
        if(f.rows.length||f.comparison?.length)expiry=window.setTimeout(()=>{
          if(owner===requestWorkspaceId())latest.current.onFrame({...f,connected:false,rows:[],trades:undefined,comparison:undefined});
        },f.rows.length?Math.max(0,Math.min(12000,Math.min(f.received??f.observed,f.observed)+12000-Date.now())):12000);
      }
    }
    window.addEventListener('message',receive);
    el.src=(remote?MAP_TUNNEL+'/':MAP_ENTRY)+'?'+params;
    return ()=>{clearTimeout(expiry);clearTimeout(timeout);window.removeEventListener('message',receive);sendRef.current=()=>{};};
  },[remote,lang,attempt,sendRef,hosted]);
  useEffect(()=>sendRef.current('theme',{theme}),[theme,sendRef]);
  useEffect(()=>sendRef.current('capture',{enabled:capture}),[capture,sendRef]);
  useEffect(()=>sendRef.current('compare',{enabled:compare}),[compare,sendRef]);
  useEffect(()=>{
    if(!frame?.id)return;
    const interval=MARKET_INTERVALS.find(i=>i===frame.interval);
    const own=frame.id===frame.instrument&&interval===frame.seriesInterval&&frame.connected&&!frame.replay&&Math.abs(Date.now()-frame.observed)<12000;
    const bars=market?.candles??(auto&&own?frame.rows.map(([ms,open,high,low,close,volume])=>({time:ms/1000,open,high,low,close,volume})):[]);
    const lines=auto&&own&&interval&&bars.length?marketAutoDrawings(bars,interval,frame.observed/1000):[];
    sendRef.current('lines',{key:frame.id+'|'+frame.interval,lines});
  },[frame?.id,frame?.interval,frame?.instrument,frame?.seriesInterval,frame?.connected,frame?.replay,frame?.rows.length,frame?.rows.at(-1)?.[0],auto,sendRef]);
  const title=t('专业看盘','Professional chart');
  return <section className="coink-order-flow-workspace" aria-label={title}>
    {levelsSlot&&!remote&&createPortal(<button aria-pressed={hosted} disabled={capture}
      title={capture?t('请先结束录制','Close recording tools first'):t('切换数据源将重新连接','Switching sources reconnects the chart')}
      onClick={()=>{try{setScopedItem('coink:hosted-levels',hosted?'0':'1')}catch{/* session only */}onFrame();setHosted(v=>!v)}}>
      {t('强平价位与历史','Liq levels & history')}</button>,levelsSlot)}
    {community&&<HistorySwitch remote={remote} choose={value=>{if(value!==remote){onFrame();onRemote(value);setPersonal(value)}}}/>}
    {failed&&<p role="alert">{t('行情终端加载失败','Unable to load terminal')}<button onClick={()=>retry(v=>v+1)}>{t('重试','Retry')}</button></p>}
    <iframe key={`${remote}:${lang}:${attempt}:${hosted}`} ref={ref} name={remote?'coink-recorder':`coink-map:${requestWorkspaceId()??'community'}`} title={title} referrerPolicy="no-referrer" allow="fullscreen; clipboard-write"/>
  </section>;
}
