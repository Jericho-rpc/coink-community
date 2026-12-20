import {useEffect,useRef,useState,useSyncExternalStore} from 'react';
import {Bell} from 'lucide-react';
import {createPortal} from 'react-dom';
import {currentTrade,type TerminalFrame} from '../../shared/terminal-feed';
import {useText} from '../language';
import {getScopedItem, onStorageScopeChange, removeScopedItem, scopedStorageKey, setScopedItem, storageScopeVersion} from '../storage';
import {Modal} from './UI';
import './BrowserBacktest.css';

type Props = {frame?:TerminalFrame;toast:(text:string)=>void};
type Watch = {price:number;up:boolean};
function readWatch(key:string): Watch|undefined {
  try {
    const saved = JSON.parse(getScopedItem(key) || 'null');
    if (Number.isFinite(saved?.price) && saved.price > 0 && typeof saved.up === 'boolean') return saved;
  } catch { /* Restricted storage; new alerts can still run in this tab. */ }
}

export function PriceWatch(props: Props){
  const scope = useSyncExternalStore(onStorageScopeChange, storageScopeVersion);
  const f = props.frame;
  const storageKey = 'coink:price-watch:v1:' + encodeURIComponent(JSON.stringify([f?.venue, f?.kind, f?.id, f?.quote]));
  return <MarketWatch {...props} storageKey={storageKey} key={`${scope}:${storageKey}`} />;
}

function MarketWatch({frame,toast,storageKey}:Props & {storageKey:string}){
  const t=useText();
  const [open,show]=useState(false),[input,write]=useState('');
  const [watch,set]=useState(()=>readWatch(storageKey)),[hit,report]=useState('');
  const notified=useRef(false);
  function persist(next?:Watch) {
    set(next);
    try {
      if (next) setScopedItem(storageKey, JSON.stringify(next));
      else removeScopedItem(storageKey);
    } catch {
      toast(next ? t('无法保存，仅当前页面有效','Could not save. Active in this tab only.') : t('无法清除浏览器中保存的提醒','Could not remove the saved alert'));
    }
  }
  useEffect(()=>{
    const refresh = (e:StorageEvent)=>{
      if(e.key!==null && e.key!==scopedStorageKey(storageKey)) return;
      notified.current=false; report(''); set(readWatch(storageKey));
    };
    window.addEventListener('storage', refresh);
    return ()=>window.removeEventListener('storage', refresh);
  },[storageKey]);
  function livePrice(){
    if(!frame?.connected||frame.replay||frame.id!==frame.instrument||frame.seriesInterval!==frame.interval||
      !currentTrade(frame.observed,frame.received,Date.now())||document.hidden)return;
    const price=frame.rows.at(-1)?.[4];return price&&Number.isFinite(price)&&price>0?price:undefined;
  }
  const price=livePrice(),level=Number(input);
  useEffect(()=>{
    if(!price||!watch||notified.current||!frame||(watch.up?price<watch.price:price>watch.price))return;
    notified.current=true;
    const text=`${frame.id} · ${t('已触及','Reached')} ${watch.price} ${frame.quote} · ${t('成交价','Last')} ${price}`;
    persist();report(text);toast(text);
  },[price,watch,frame,t,toast]);
  const label=t('价格提醒','Price alert');
  return <><button aria-label={label} aria-pressed={!!watch||!!hit} onClick={()=>show(true)} title={hit||label}>
    <Bell size={13}/>{hit?t('已触及','Reached'):watch?`${watch.up?'≥':'≤'} ${watch.price}${price?'':t(' · 暂停',' · paused')}`:label}
  </button>{open&&createPortal(<Modal title={label} onClose={()=>show(false)}>
    <form className="watch-form" onSubmit={e=>{
      e.preventDefault();const last=livePrice();if(!last||!Number.isFinite(level)||level<=0||level===last)return;
      notified.current=false;report('');persist({price:level,up:level>last});show(false);
    }}>
      <b>{frame?.id} · {price??t('等待本所成交','Awaiting trades')} {frame?.quote}</b>
      {hit&&<p role="status">{hit}</p>}
      <label>{t('目标价格','Target price')} · {frame?.quote}<input type="number" required step="any" min="0" value={input} placeholder={price?.toString()} onChange={e=>write(e.target.value)}/></label>
      <small>{t('每个市场保存一个提醒，刷新或切回时恢复。仅当前看盘页可见且有实时成交时检查，不补报离线期间的穿价。触发后自动清除。','One saved alert per market. Resumes on return or reload. Checks fresh trades only while visible, without replaying missed crossings. Clears after firing.')}</small>
      <div className="deep-actions">{(watch||hit)&&<button className="button" type="button" onClick={()=>{persist();report('');write('');show(false)}}>{t('清除提醒','Clear')}</button>}
      <button type="submit" className="button primary" disabled={!price||!Number.isFinite(level)||level<=0||price===level}>{price&&level>0&&price!==level?(level>price?t('涨至提醒','Alert above'):t('跌至提醒','Alert below')):t('设置提醒','Set alert')}</button></div>
    </form></Modal>,document.querySelector('.app')??document.body)}</>;
}
