import { useEffect, useRef, useState, type RefObject } from 'react';
import {TERMINAL_CHANNEL,type TerminalEvents,type TerminalFrame} from '../../shared/terminal-feed';
import { ORDER_FLOW_TERMINAL_MESSAGE, ORDER_FLOW_TERMINAL_PATH } from '../../shared/order-flow-terminal';
import type { MarketIdentity, PublicMarketSource } from '../../shared/market-data';
import { venuesWithData } from '../../third-party/order-flow-screener/lib/config/instruments';
import { requestWorkspaceId } from '../../src/storage';
import { getLanguage, useLanguage, useText } from '../../src/language';
import '../../src/components/OrderFlowTerminal.css';

export function sharedSelection(frame?:TerminalFrame){
  if(!frame?.id||frame.replay||!['1m','5m','15m','30m','1h','4h'].includes(frame.interval))return;
  const type=frame.kind;if(type!=='spot'&&type!=='perpetual')return;
  const name=frame.venue.replace(/spot$/,'').replace(/^gateio$/,'gate');
  const venue=name==='deribit'||name==='hyperliquid'?name:name+(type==='spot'?'-spot':'-futures');
  const symbol=frame.base+frame.quote;
  const sharedVenue=venuesWithData(symbol,type).find(v=>v===venue);if(!sharedVenue)return;
  return {sharedVenue,symbol,type,feedKey:frame.id+'|'+frame.interval,interval:frame.interval} as const;
}

export default function OrderFlowTerminal({ symbol, interval, source, type, restoreSelection, onViewSpot, sharedVenue,feedKey,stream,theme }: {
  restoreSelection: boolean;
  symbol: string;
  interval: string;
  source?: PublicMarketSource;
  type?: MarketIdentity['type'];
  onViewSpot?: (symbol: string, interval: string, source?: PublicMarketSource) => void;
  sharedVenue?:string;feedKey?:string;stream?:RefObject<(batch:TerminalEvents)=>void>;theme?:string;
}) {
  const frame = useRef<HTMLIFrameElement>(null);
  const language = useLanguage();
  const t = useText();
  const title = t('订单流工具','Order flow tools');
  const [initial, setInitial] = useState(() => ({ symbol:symbol.replace('/',''), interval, source, marketType: type ?? 'spot', restoreSelection, workspace: requestWorkspaceId(),sharedVenue,feedKey }));
  const supported = venuesWithData(initial.symbol, initial.marketType);
  const suffix = initial.marketType === 'spot' ? 'spot' : 'futures';
  const available = initial.source ? supported.includes(`${initial.source}-${suffix}`) : supported.length > 0;
  const [connected, setConnected] = useState(false);
  const [loadIssue, setLoadIssue] = useState(false);
  const [attempt, setAttempt] = useState(0);
  const viewSpot = useRef(onViewSpot);
  viewSpot.current = onViewSpot;
  useEffect(()=>{
    if(!connected||!stream||!feedKey)return;
    stream.current=batch=>{if(batch.key===feedKey&&requestWorkspaceId()===initial.workspace)frame.current?.contentWindow?.postMessage({channel:TERMINAL_CHANNEL,action:'events',batch},location.origin)};
    return ()=>{stream.current=()=>{}};
  },[connected,stream,feedKey,initial]);
  useEffect(()=>{
    if(connected&&theme)frame.current?.contentWindow?.postMessage({type:ORDER_FLOW_TERMINAL_MESSAGE,action:'theme',theme},location.origin);
  },[connected,theme]);
  useEffect(() => {
    if (connected && requestWorkspaceId() === initial.workspace) frame.current?.contentWindow?.postMessage({type:ORDER_FLOW_TERMINAL_MESSAGE,action:'language',language}, window.location.origin);
  }, [connected, language, initial]);
  useEffect(() => {
    if (!available) return;
    const origin = window.location.origin;
    const timer = window.setTimeout(() => setLoadIssue(true), 12_000);
    function receive(event: MessageEvent) {
      const child = frame.current?.contentWindow;
      if (!child || event.origin !== origin || event.source !== child || event.data?.type !== ORDER_FLOW_TERMINAL_MESSAGE) return;
      if (requestWorkspaceId() !== initial.workspace) return;
      if (event.data.action === 'ready') {
        child.postMessage({ ...initial, language:getLanguage(), type: ORDER_FLOW_TERMINAL_MESSAGE, action: 'open' }, origin);
      } else if (event.data.action === 'mounted') {
        window.clearTimeout(timer);
        setLoadIssue(false);
        setConnected(true);
      } else if (event.data.action === 'error') {
        window.clearTimeout(timer);
        setConnected(false);
        setLoadIssue(true);
      } else if (event.data.action === 'view-spot' && typeof event.data.symbol === 'string' &&
        /^[A-Z0-9]{2,22}USDT$/.test(event.data.symbol) && typeof event.data.interval === 'string' &&
        /^[1-9]\d{0,2}[mhdwM]$/.test(event.data.interval)) {
        const { source } = event.data;
        if (source === 'binance' || source === 'okx' || source === 'bybit') viewSpot.current?.(event.data.symbol, event.data.interval, source);
      }
    }
    window.addEventListener('message', receive);
    if (frame.current) frame.current.src = ORDER_FLOW_TERMINAL_PATH;
    return () => { window.clearTimeout(timer); window.removeEventListener('message', receive); };
  }, [initial, attempt, available]);
  if (!available) return <section className="coink-order-flow-workspace" aria-label={title}>
    <p role="status">{initial.source?.toUpperCase()} {symbol} {initial.marketType === 'spot' ? t('现货','Spot') : t('永续','Perp')} · {t('终端暂不支持','Not available')}
      <button type="button" onClick={() => setInitial({...initial, symbol: 'BTCUSDT'})}>{t('打开','Open')} BTC/USDT</button>
    </p>
  </section>;
  return <section className="coink-order-flow-workspace" aria-label={title}>
    {!connected && <p role="status">{loadIssue ? <>{t('终端未能加载','Terminal unavailable')}<button type="button" onClick={() => { setLoadIssue(false); setAttempt(value => value + 1); }}>{t('重试','Retry')}</button></> : t('正在打开看盘页…','Opening terminal…')}</p>}
    <iframe key={attempt} ref={frame} title={title} referrerPolicy="no-referrer" />
  </section>;
}
