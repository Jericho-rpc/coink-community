import { useEffect, useRef, useState, type RefObject } from 'react';
import { createPortal } from 'react-dom';
import { History } from 'lucide-react';
import { MAP_ENTRY, MAP_TUNNEL } from '../../shared/liquidity-map';
import { useLanguage, useText } from '../../src/language';
import { getScopedItem, setScopedItem, requestWorkspaceId } from '../../src/storage';
import { TERMINAL_CHANNEL, type TerminalFrame, type TerminalEvents } from '../../shared/terminal-feed';
import { marketAutoDrawings } from '../../src/components/market-auto-drawings';
import type { Market } from '../../src/api';
import {chartInterval} from '../../shared/market-intervals';
import '../../src/components/OrderFlowTerminal.css';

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
      <p>{t('本机或自有服务器 · 从启动时开始录制，滚动保留 7 天。','Local or private server · Records from startup, retaining 7 days.')}</p>
      <p>{t('Windows 双击 Coink-History.cmd，或在项目目录运行：','On Windows open Coink-History.cmd, or run from the project folder:')}</p>
      <code>node scripts/history-recorder.mjs</code>
      <p>{t('保持录制器运行。远程录制与备份见 docs/history-recorder.md。','Keep the recorder running. For remote setup and backups see docs/history-recorder.md.')}</p>
      {status==='offline'&&<p role="alert">{t('未连上录制器，请确认本机 18762 端口已启动或 SSH 隧道已连接。','Check the local recorder or SSH tunnel on port 18762.')}</p>}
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
  const [pendingLayer,waitForLayer]=useState(''),[layerNotice,notifyLayer]=useState('');
  const pendingRequest=useRef('');
  useEffect(()=>{pendingRequest.current='';waitForLayer('');notifyLayer('');if(frame?.id)sendRef.current('getLayers')},[frame?.id,frame?.interval,frame?.replay,sendRef]);
  useEffect(()=>{if(!pendingLayer)return;const timeout=window.setTimeout(()=>{pendingRequest.current='';waitForLayer('');notifyLayer('timeout');sendRef.current('getLayers')},4500);return()=>clearTimeout(timeout)},[pendingLayer,sendRef]);
  const [layers,setLayers]=useState({levels:false,history:false});
  const levelsSlot=document.getElementById('coink-levels');
  const lang=useLanguage(),t=useText();
  const language=useRef(lang);language.current=lang;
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
      if(e.data.action==='ready'){clearTimeout(timeout);fail(false);send('language',{lang:language.current});send('getLayers',{});send('theme',{theme:latest.current.theme});send('capture',{enabled:latest.current.capture});send('compare',{enabled:latest.current.compare});}
      if(e.data.action==='terminal-ack'&&pendingRequest.current&&pendingRequest.current===e.data.requestId){pendingRequest.current='';waitForLayer('');notifyLayer(e.data.ok?'':'failed')}
      if(e.data.action==='layers'&&e.data.key===latest.current.frame?.id+'|'+latest.current.frame?.interval)setLayers({levels:!!e.data.levels,history:!!e.data.history});
      if(e.data.action==='language-error')notifyLayer('language');
      if(e.data.action==='events'&&latest.current.capture)stream.current(e.data.batch);
      if((e.data.action==='drawing-picked'||e.data.action==='terminal-ack'||e.data.action==='inspected'||e.data.action==='collected'||e.data.action==='picked')&&e.data.key===latest.current.frame?.id+'|'+latest.current.frame?.interval)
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
  },[remote,attempt,sendRef,hosted]);
  useEffect(()=>sendRef.current('language',{lang}),[lang,sendRef]);
  const layer=(action:string,enabled:boolean)=>{if(!frame||pendingRequest.current)return;pendingRequest.current=crypto.randomUUID();waitForLayer(action);notifyLayer('');sendRef.current(action,{enabled,requestId:pendingRequest.current,key:frame.id+'|'+frame.interval})};
  const unavailable=!frame||frame.replay||!hosted||frame.base!=='BTC';
  useEffect(()=>sendRef.current('theme',{theme}),[theme,sendRef]);
  useEffect(()=>sendRef.current('capture',{enabled:capture}),[capture,sendRef]);
  useEffect(()=>sendRef.current('compare',{enabled:compare}),[compare,sendRef]);
  useEffect(()=>{
    if(!frame?.id)return;
    const interval=chartInterval(frame.interval);
    const own=frame.id===frame.instrument&&interval===frame.seriesInterval&&frame.connected&&!frame.replay&&Math.abs(Date.now()-frame.observed)<12000;
    const bars=market?.candles??(auto&&own?frame.rows.map(([ms,open,high,low,close,volume])=>({time:ms/1000,open,high,low,close,volume})):[]);
    const lines=auto&&own&&interval&&bars.length?marketAutoDrawings(bars,interval,frame.observed/1000):[];
    sendRef.current('lines',{key:frame.id+'|'+frame.interval,lines});
  },[frame?.id,frame?.interval,frame?.instrument,frame?.seriesInterval,frame?.connected,frame?.replay,frame?.rows.length,frame?.rows.at(-1)?.[0],auto,sendRef]);
  const title=t('专业看盘','Professional chart');
  return <section className="coink-order-flow-workspace" aria-label={title}>
    {levelsSlot&&!remote&&createPortal(<>
      <button disabled={unavailable||!!pendingLayer} aria-pressed={layers.levels} title={t('Hyperliquid · BTC 潜在强平价位，不是已发生的爆仓','Hyperliquid · BTC potential levels, not settled liquidations')} onClick={()=>layer('setLayers',!layers.levels)}>{t('显示强平价位','Liquidation levels')}</button>
      <button disabled={unavailable||!!pendingLayer} aria-pressed={layers.history} title={t('在深度面板中查看可用的强平历史','Inspect available history in Depth')} onClick={()=>layer('setHistoryWindow',!layers.history)}>{layers.history?t('关闭强平历史','Close history'):t('查看强平历史','Level history')}</button>
      {pendingLayer&&<small role="status">{t('正在切换图层…','Updating layer…')}</small>}
      {layerNotice&&<small role="alert">{layerNotice==='language'?t('图表语言加载失败','Chart translation unavailable'):t('图层未确认，请重新核对','Layer change not confirmed')}</small>}
      {layers.history&&!unavailable&&<small role="status">{t('强平历史 · 深度面板，主图仍为实时','History in Depth · Main chart remains live')}</small>}
      {unavailable&&<small>{!hosted?t('数据源已停用','Source disabled'):frame?.replay?t('回放中','Replay'):t('仅 BTC 实时市场','Live BTC only')}</small>}
      <details><summary>{t('数据源设置','Data source')}</summary><button disabled={capture} onClick={()=>{try{setScopedItem('coink:hosted-levels',hosted?'0':'1')}catch{}onFrame();setHosted(v=>!v)}}>{hosted?t('停用并重新连接','Disable & reconnect'):t('启用并重新连接','Enable & reconnect')}</button></details></>,levelsSlot)}
    {community&&<HistorySwitch remote={remote} choose={value=>{if(value!==remote){onFrame();onRemote(value);setPersonal(value)}}}/>}
    {failed&&<p role="alert">{t('行情终端加载失败','Unable to load terminal')}<button onClick={()=>retry(v=>v+1)}>{t('重试','Retry')}</button></p>}
    <iframe key={`${remote}:${attempt}`} ref={ref} name={remote?'coink-recorder':`coink-map:${requestWorkspaceId()??'community'}`} title={title} referrerPolicy="no-referrer" allow="fullscreen; clipboard-write"/>
  </section>;
}
