import {useEffect,useRef,useState} from 'react';
import {Bell} from 'lucide-react';
import {createPortal} from 'react-dom';
import {currentTrade,type TerminalFrame} from '../../shared/terminal-feed';
import {useText} from '../language';
import {Modal} from './UI';
import './BrowserBacktest.css';

export function PriceWatch({frame,toast}:{frame?:TerminalFrame;toast:(text:string)=>void}){
  const t=useText();
  const [open,show]=useState(false),[input,write]=useState('');
  const [watch,set]=useState<{price:number;up:boolean}>(),[hit,report]=useState('');
  const notified=useRef(false);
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
    set(undefined);report(text);toast(text);
  },[price,watch,frame,t,toast]);
  const label=t('价格提醒','Price alert');
  return <><button aria-label={label} aria-pressed={!!watch||!!hit} onClick={()=>show(true)} title={hit||label}>
    <Bell size={13}/>{hit?t('已触及','Reached'):watch?`${watch.up?'≥':'≤'} ${watch.price}${price?'':t(' · 暂停',' · paused')}`:label}
  </button>{open&&createPortal(<Modal title={label} onClose={()=>show(false)}>
    <form className="watch-form" onSubmit={e=>{
      e.preventDefault();const last=livePrice();if(!last||!Number.isFinite(level)||level<=0||level===last)return;
      notified.current=false;report('');set({price:level,up:level>last});show(false);
    }}>
      <b>{frame?.id} · {price??t('等待本所成交','Awaiting trades')} {frame?.quote}</b>
      {hit&&<p role="status">{hit}</p>}
      <label>{t('目标价格','Target price')} · {frame?.quote}<input type="number" required step="any" min="0" value={input} placeholder={price?.toString()} onChange={e=>write(e.target.value)}/></label>
      <small>{t('仅在此看盘页可见时检查最新价。离开看盘、切换市场或刷新会清除提醒。','Checks the last price while this terminal is visible. Leaving, changing markets or refreshing clears it.')}</small>
      <div className="deep-actions">{(watch||hit)&&<button className="button" type="button" onClick={()=>{set(undefined);report('');write('');show(false)}}>{t('清除提醒','Clear')}</button>}
      <button type="submit" className="button primary" disabled={!price||!Number.isFinite(level)||level<=0||price===level}>{price&&level>0&&price!==level?(level>price?t('涨至提醒','Alert above'):t('跌至提醒','Alert below')):t('设置提醒','Set alert')}</button></div>
    </form></Modal>,document.querySelector('.app')??document.body)}</>;
}
