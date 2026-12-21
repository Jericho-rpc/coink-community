import {useEffect,useRef,useState,useSyncExternalStore} from 'react';
import {Bell} from 'lucide-react';
import {createPortal} from 'react-dom';
import type {TerminalFrame} from '../../shared/terminal-feed';
import {useText} from '../language';
import {onStorageScopeChange, removeScopedItem, scopedStorageKey, setScopedItem, storageScopeVersion} from '../storage';
import {alertPrice, loadAlerts, marketOf, prefix, readWatch, recentHits, recentKey, recentLimit, watchKey, type Watch} from './price-watch-store';
import {Modal} from './UI';
import './BrowserBacktest.css';
import './PriceWatch.css';

type Props = {frame?:TerminalFrame; active?:boolean; toast:(text:string)=>void};
const target = (w:Watch) => `${w.up?'≥':'≤'} ${w.price}`;

export function PriceWatch(props: Props) {
  const scope = useSyncExternalStore(onStorageScopeChange, storageScopeVersion);
  const key = watchKey(props.frame);
  return <MarketWatch {...props} storageKey={key} scope={scope} key={`${scope}:${key}`} />;
}

function MarketWatch({frame,active=true,toast,storageKey,scope}:Props & {storageKey:string;scope:number}) {
  const t=useText();
  const [open,show]=useState(false),[input,write]=useState('');
  const [alerts,replace]=useState(loadAlerts), [temporary,setTemporary]=useState<Watch>();
  const [since,setSince]=useState(() => active && !document.hidden ? 0 : Infinity);
  const notified=useRef<Watch|undefined>(undefined);
  const watch=temporary ?? alerts.watches.get(storageKey);
  const hit=alerts.recent.find(h=>h.key===storageKey);
  const currentScope=()=>scope===storageScopeVersion();
  useEffect(()=>{
    const sync=()=>{
      const enabled=active && !document.hidden, at=Date.now();
      setSince(prev => !enabled ? Infinity : prev===Infinity ? at : prev);
    };
    sync();
    document.addEventListener('visibilitychange',sync);
    return ()=>document.removeEventListener('visibilitychange',sync);
  },[active]);
  useEffect(()=>{
    const refresh = (e:StorageEvent)=>{
      if(e.key!==null && !e.key.startsWith(scopedStorageKey(prefix)))return;
      if(e.key===null || e.key===scopedStorageKey(storageKey))setTemporary(undefined);
      replace(loadAlerts());
    };
    window.addEventListener('storage',refresh);
    return ()=>window.removeEventListener('storage',refresh);
  },[storageKey]);
  const livePrice=()=>alertPrice(frame,active && !document.hidden,since,Date.now());
  const price=livePrice(),level=Number(input);
  const canSet=price!==undefined && Number.isFinite(level) && level>0 && level!==price;
  const markets=new Map(alerts.watches);
  if(temporary)markets.set(storageKey,temporary);
  const ordered=[...markets.entries()].sort(([a],[b])=>Number(b===storageKey)-Number(a===storageKey)||a.localeCompare(b));
  function name(key:string) {
    const m=marketOf(key)!;
    const kind=m.kind==='spot'?t('现货','Spot'):m.kind==='perpetual'?t('永续','Perpetual'):m.kind;
    return `${m.id} · ${m.venue} · ${kind}`;
  }
  function remove(key:string) {
    if(!currentScope())return;
    try {
      if(key===storageKey && temporary)setTemporary(undefined);
      else removeScopedItem(key);
      const watches=new Map(alerts.watches);
      watches.delete(key);
      replace({...alerts,watches});
      if(key===storageKey)write('');
    } catch {toast(t('无法移除提醒，请检查浏览器存储','Could not remove alert. Check browser storage.'));}
  }
  useEffect(()=>{
    if(!price || !watch || !frame || notified.current===watch || !currentScope() || document.hidden ||
       (watch.up?price<watch.price:price>watch.price))return;
    notified.current=watch;
    const entry={...watch,key:storageKey,observed:frame.observed,trade:price};
    let recent=alerts.recent, failed=false;
    try {
      if(!temporary){
        // A second tab may have cleared or replaced the target since the last frame.
        const stored=readWatch(storageKey);
        if(!stored || stored.price!==watch.price || stored.up!==watch.up){replace(loadAlerts());return;}
        removeScopedItem(storageKey);
      }
      recent=recentHits();
    } catch {failed=true;}
    recent=[entry,...recent].slice(0,recentLimit);
    try {setScopedItem(recentKey,JSON.stringify(recent));}catch{failed=true;}
    const watches=new Map(alerts.watches);
    watches.delete(storageKey);
    setTemporary(undefined);
    replace({watches,recent,unavailable:failed});
    toast(`${frame.id} · ${t('已触及','Reached')} ${watch.price} ${frame.quote} · ${t('成交价','Last')} ${price}`+
      (failed?t(' · 未能保存变更，请检查浏览器存储',' · Changes not saved. Check browser storage.'):''));
  },[price,watch,frame,alerts,temporary,storageKey,scope,toast,t]);

  const label=t('价格提醒','Price alerts');
  return <><button aria-label={label} aria-pressed={!!watch||!!hit} onClick={()=>show(true)} title={label}>
    <Bell size={13}/>{watch?`${target(watch)}${price?'':t(' · 暂停',' · paused')}`:hit?t('已触发','Triggered'):label}
  </button>{open&&createPortal(<Modal title={label} onClose={()=>show(false)}>
    <form className="watch-form" onSubmit={e=>{
      e.preventDefault();
      const last=livePrice();
      if(!currentScope() || !last || !Number.isFinite(level) || level<=0 || level===last)return;
      const next={price:level,up:level>last};
      try {
        setScopedItem(storageKey, JSON.stringify(next));
        setTemporary(undefined);
        replace(loadAlerts());
      } catch {
        if(alerts.watches.has(storageKey)){
          toast(t('保存失败，原提醒仍保留','Save failed. Your previous alert was kept.'));
          return;
        }
        setTemporary(next);
        toast(t('无法保存，切换市场或刷新后失效','Storage unavailable. Expires on market change or reload.'));
      }
      write('');show(false);
    }}>
      <b>{storageKey?name(storageKey):t('等待市场','Waiting for market')} · {price??t('已暂停','Paused')} {frame?.quote}</b>
      <small>{t('每个市场一个提醒。仅在看盘页可见、对应市场有实时成交时检查。切换市场、回放或离线时暂停，不补报错过的穿价。','One alert per market. Checks only new trades on the visible chart. Other markets, replay and offline periods are paused. Missed crossings are not replayed.')}</small>
      {alerts.unavailable&&<p role="alert">{t('浏览器存储不可用，列表可能不完整。','Browser storage unavailable. The list may be incomplete.')}</p>}
      <div className="watch-entry">
        <label>{t('目标价格','Target price')} · {frame?.quote}<input type="number" required step="any" min="0" value={input} placeholder={price?.toString()} onChange={e=>write(e.target.value)}/></label>
        <button type="submit" className="button primary" disabled={!canSet}>{watch?t('更新提醒','Update alert'):canSet && price!==undefined?(level>price?t('涨至提醒','Alert above'):t('跌至提醒','Alert below')):t('设置提醒','Set alert')}</button>
      </div>
      <section className="watch-list">
        <h3>{t('全部市场','All markets')} · {markets.size}</h3>
        {!markets.size&&<small>{t('输入当前市场的目标价即可添加提醒。','Enter a target for this market to add an alert.')}</small>}
        {ordered.map(([key,w])=>{
          const current=key===storageKey, live=current && !!price;
          return <div className="watch-row" key={key}>
            <div><b>{name(key)}</b><small>{target(w)} {marketOf(key)?.quote} · <span data-live={live}>{live?t('监测中','Monitoring'):t('已暂停','Paused')}</span>
              {current && temporary?t(' · 临时',' · Temporary'):!current?t(' · 切回该市场恢复',' · Switch back to resume'):!price?t(' · 等待主图实时成交',' · Waiting for live chart'):''}</small></div>
            <button type="button" className="button" aria-label={`${t('移除','Remove')} ${name(key)}`} onClick={()=>remove(key)}>{t('移除','Remove')}</button>
          </div>;
        })}
      </section>
      {alerts.recent.length>0&&<section className="watch-list">
        <h3>{t('最近触发','Recently triggered')} · {alerts.recent.length}/{recentLimit}</h3>
        <small>{t('触发后停止监测。需要再次提醒时，请重新设置。','Alerts stop after firing. Set a new target to monitor again.')}</small>
        {alerts.recent.map((h,i)=><div className="watch-row" key={h.key+':'+h.observed+':'+i}><div>
          <b>{name(h.key)} · {target(h)} {marketOf(h.key)?.quote}</b>
          <small>{new Date(h.observed).toLocaleString()} · {t('已触发，成交价','Triggered at')} {h.trade}</small>
        </div></div>)}
        <button type="button" className="button" onClick={()=>{
          if(!currentScope())return;
          try { removeScopedItem(recentKey);replace({...alerts,recent:[]}); }
          catch {toast(t('无法清除记录','Could not clear history'));}
        }}>{t('清空触发记录','Clear trigger history')}</button>
      </section>}
    </form></Modal>,document.querySelector('.app')??document.body)}</>;
}
