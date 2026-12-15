import { createRoot } from 'react-dom/client';
import { useEffect } from 'react';
import { Buffer } from 'buffer/';
import { ORDER_FLOW_TERMINAL_MESSAGE } from '../../../shared/order-flow-terminal';
import { configureCoinkTerminal } from '../lib/coink';
import {THEME_OPTIONS} from '../lib/theme';
import {venuesWithData} from '../lib/config/instruments';
import { getTerminalTranslation, isTerminalLanguage, setTerminalLanguage, type TerminalLanguage } from '../lib/i18n';
import 'react-grid-layout/css/styles.css';
import 'react-resizable/css/styles.css';
import './globals.css';
import './coink.css';

const mount = document.getElementById('order-flow-root')!;
function updateLanguage(language: TerminalLanguage) {
  setTerminalLanguage(language);
  const t = getTerminalTranslation();
  document.title = `Coink · ${t('Order Flow')}`;
  if (mount.getAttribute('role') === 'status') mount.textContent = t('Opening Order Flow Terminal…');
}
updateLanguage('zh');
const tellParent = (action: 'ready' | 'mounted' | 'error') => window.parent.postMessage({ type: ORDER_FLOW_TERMINAL_MESSAGE, action }, window.location.origin);

function TerminalReady() {
  useEffect(() => { tellParent('mounted'); }, []);
  return null;
}

if (window.parent === window) {
  const link = document.createElement('a');
  link.href = '/?view=order-flow';
  link.textContent = '在 Coink 专业看盘中打开订单流工具';
  mount.replaceChildren(link);
} else {
  let opened = false;
  const receive = async (event: MessageEvent) => {
    if (event.origin !== window.location.origin || event.source !== window.parent) return;
    const request = event.data;
    if (request?.type !== ORDER_FLOW_TERMINAL_MESSAGE) return;
    if(request.action==='theme' && opened){
      const option=THEME_OPTIONS.find(o=>o.value===request.theme);
      if(option)(await import('../lib/store/uiStore')).useUIStore.getState().setTheme(option.value);
      return;
    }
    if (request.action === 'language') {
      if (isTerminalLanguage(request.language)) updateLanguage(request.language);
      return;
    }
    if (opened || request.action !== 'open' ||
      typeof request.symbol !== 'string' || !/^[A-Z0-9]{2,30}$/.test(request.symbol) ||
      typeof request.interval !== 'string' || !/^[1-9]\d{0,2}[mhdwM]$/.test(request.interval) ||
      (request.source !== undefined && request.source !== 'binance' && request.source !== 'okx' && request.source !== 'bybit') ||
      (request.marketType !== undefined && request.marketType !== 'spot' && request.marketType !== 'perpetual') ||
      (request.workspace !== undefined && (typeof request.workspace !== 'string' || !/^[a-z0-9-]{1,80}$/i.test(request.workspace)))) return;
    opened = true;
    if (isTerminalLanguage(request.language)) updateLanguage(request.language);
    if(request.feedKey && (typeof request.feedKey!=='string'||!venuesWithData(request.symbol,request.marketType).includes(request.sharedVenue)))return tellParent('error');
    configureCoinkTerminal({ symbol: request.symbol, interval: request.interval, workspace: request.workspace, source: request.source, type: request.marketType, restoreSelection: request.restoreSelection === true,feedKey:request.feedKey,sharedVenue:request.sharedVenue });
    // KuCoin's SDK checks Buffer on both text and binary MessageEvents.
    // Install the browser implementation in this frame only, before loading it.
    if (!globalThis.Buffer) Reflect.set(globalThis, 'Buffer', Buffer);
    const showFailure = () => tellParent('error');
    let left = false;
    window.addEventListener('pagehide', (event) => { if (!event.persisted) left = true; });
    try {
      const { default: Terminal } = await import('../components/Terminal');
      if (left) return;
      mount.removeAttribute('role');
      const root = createRoot(mount, { onUncaughtError: showFailure });
      root.render(<><Terminal /><TerminalReady /></>);
      window.addEventListener('pagehide', (event) => { if (!event.persisted) root.unmount(); });
    } catch {
      if (!left) showFailure();
    }
  };
  window.addEventListener('message', receive);
  tellParent('ready');
}
