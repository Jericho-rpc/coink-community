import {X,Inbox,LoaderCircle} from 'lucide-react';
import { useText } from '../../src/language';
import {cloneElement,isValidElement,useEffect,useRef,type ReactNode} from 'react';
export function Modal({title,children,onClose,wide=false}:{title:string;children:ReactNode;onClose:()=>void;wide?:boolean}) {
  const t=useText();
  const dialog=useRef<HTMLElement>(null),close=useRef(onClose);close.current=onClose;
  const restoreFocus=useRef(typeof document==='undefined'?null:document.activeElement as HTMLElement|null);
  useEffect(()=>{
    const element=dialog.current!,previous=restoreFocus.current,overflow=document.body.style.overflow;
    const website=typeof __COINK_BUILD_EDITION__!=='undefined' && __COINK_BUILD_EDITION__==='commercial' && !!element.closest('.app17');
    document.body.style.overflow='hidden';
    const topmost=()=>!document.querySelector('dialog:modal') && Array.from(document.querySelectorAll('[aria-modal="true"]')).at(-1)===element;
    const controls=()=>Array.from(element.querySelectorAll<HTMLElement>('summary,button:not(:disabled),a[href],input:not(:disabled),select:not(:disabled),textarea:not(:disabled),[tabindex]:not([tabindex="-1"])')).filter(item=>item.tabIndex>=0&&item.getClientRects().length>0);
    const focus=()=>{
      const items=controls();
      const firstField=items.find(item=>item.matches('[autofocus],select,input,textarea')&&item.getBoundingClientRect().bottom<=element.getBoundingClientRect().bottom);
      (firstField??items[0]??element).focus({preventScroll:true});
    };
    const frame=requestAnimationFrame(focus);
    const keydown=(event:KeyboardEvent)=>{
      if(!topmost())return;
      if(website && (event.defaultPrevented || event.isComposing))return;
      if(event.key==='Escape'){
        event.preventDefault();
        if(website){
          event.stopImmediatePropagation();
          if(event.repeat)return;
          const menu=element.querySelectorAll<HTMLDetailsElement>('details[open]:focus-within');
          const current=menu.item(menu.length-1);
          if(current){
            current.open=false;
            current.querySelector('summary')?.focus();
            return;
          }
        }else event.stopPropagation();
        close.current();
      }
      if(event.key==='Tab'){
        const items=controls(),first=items[0],last=items.at(-1);
        if(!first){event.preventDefault();element.focus();}
        else if(event.shiftKey&&(document.activeElement===first||!element.contains(document.activeElement))){event.preventDefault();last!.focus();}
        else if(!event.shiftKey&&(document.activeElement===last||!element.contains(document.activeElement))){event.preventDefault();first.focus();}
      }
    };
    const focusin=()=>{if(topmost()&&!element.contains(document.activeElement))focus()};
    document.addEventListener('keydown',keydown);document.addEventListener('focusin',focusin);
    return()=>{cancelAnimationFrame(frame);document.removeEventListener('keydown',keydown);document.removeEventListener('focusin',focusin);document.body.style.overflow=overflow;
      if(!website){if(previous?.isConnected)previous.focus();return;}
      const parent=Array.from(document.querySelectorAll<HTMLElement>('[aria-modal=true]')).at(-1);
      const target=previous?.isConnected && previous.offsetWidth && previous!==document.body
        ? previous : parent?.querySelector('button') ?? document.querySelector<HTMLElement>('.d17-link[data-current=true] a');
      target?.focus({preventScroll:true});
    };
  },[]);
  return <div className="modal-backdrop" onMouseDown={e=>{if(e.target===e.currentTarget)onClose()}}><section ref={dialog} tabIndex={-1} className={'modal '+(wide?'modal-wide':'')} role="dialog" aria-modal="true" aria-label={title}><header><h2>{title}</h2><button className="icon-btn" title={t('关闭','Close')} aria-label={t('关闭','Close')} onClick={onClose}><X size={18}/></button></header>{children}</section></div>;
}
export function Empty({title,description,action}:{title:string;description?:string;action?:ReactNode}){return <div className="empty"><Inbox size={32} strokeWidth={1.2}/><h3>{title}</h3>{description&&<p>{description}</p>}{action}</div>}
export function Spinner(){return <LoaderCircle size={16} className="spin"/>}
export function ResearchDates({caption,start,end,from,to,onFrom,onTo}:{caption:string;start:string;end:string;from:string;to:string;onFrom:(date:string)=>void;onTo:(date:string)=>void}){
  const t=useText();
  return <div className="research-date-filter" role="group" aria-label={caption}>
    <span>{caption}</span>
    <input aria-label={start} type="date" value={from} max={to||undefined} onChange={e=>onFrom(e.target.value)}/>
    <span>{t('至','to')}</span>
    <input aria-label={end} type="date" value={to} min={from||undefined} onChange={e=>onTo(e.target.value)}/>
  </div>;
}
export function Field({label,children,hint}:{label:string;children:ReactNode;hint?:string}){const control=isValidElement<Record<string,unknown>>(children)&&typeof children.type==='string'&&['input','select','textarea'].includes(children.type)?cloneElement(children,{'aria-label':children.props['aria-label']??label}):children;return <label className="field"><span>{label}</span>{control}{hint&&<small>{hint}</small>}</label>}
export function Stat({label,value,sub,positive}:{label:string;value:ReactNode;sub?:ReactNode;positive?:boolean}){return <div className="stat"><span>{label}</span><strong className={positive===true?'positive':positive===false?'negative':''}>{value}</strong>{sub&&<small>{sub}</small>}</div>}
