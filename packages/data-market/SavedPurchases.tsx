import type { OriginalPayload } from './interpretation/types';
import { formatParameters } from './result-insights';
import {useEffect,useState,type ReactNode} from 'react';
import {coinkStorage,scopedStorageKey,getScopedItem,setScopedItem,removeScopedItem} from '../../src/storage';
import {useText} from '../../src/language';
import type {DataOffer} from '../../shared/providers17';

const prefix='coink:purchase:v2:', legacy='coink:last-purchase';
const budget=4*1024*1024;
type Entry={original?:OriginalPayload;expires:number;value:unknown;route?:string;title?:string;params?:Record<string,string>};
function entries(){
  const items:{key:string;entry:Entry;size:number}[]=[];
  for(const full of coinkStorage.keys()){
    if(!full.startsWith(scopedStorageKey(prefix))&&full!==scopedStorageKey(legacy))continue;
    const key=full.slice(scopedStorageKey('').length);
    const raw=getScopedItem(key);
    if(!raw)continue;
    try{
      const entry:Entry=JSON.parse(raw);
      if(!Number.isFinite(entry.expires))continue;
      if(entry.expires>Date.now())items.push({key,entry,size:raw.length*2});
    }catch{/* Keep malformed records for manual recovery. */}
  }
  return items.sort((a,b)=>b.entry.expires-a.entry.expires);
}
export function savePurchase(id:string,entry:Omit<Entry,'expires'>){
  const key=prefix+id;
  const raw=JSON.stringify({...entry,expires:Date.now()+86400000});
  for(const full of coinkStorage.keys()){
    if(!full.startsWith(scopedStorageKey(prefix))&&full!==scopedStorageKey(legacy))continue;
    const item=full.slice(scopedStorageKey('').length);
    try{const v=JSON.parse(getScopedItem(item)||'null');if(Number.isFinite(v?.expires)&&v.expires<=Date.now())removeScopedItem(item)}catch{/* Ignore unreadable records. */}
  }
  if(entries().reduce((n,v)=>v.key===key?n:n+v.size,raw.length*2)>budget)throw Error('Result budget exceeded');
  setScopedItem(key,raw);
}
export function SavedPurchases({catalog,render}:{catalog:DataOffer[];render:(v:unknown,route?:string,original?:OriginalPayload)=>ReactNode}){
  const t=useText(),[revision,change]=useState(0),[error,warn]=useState(false);
  const [items,set]=useState<ReturnType<typeof entries>>([]);
  useEffect(()=>{
    const update=()=>{try{set(entries());warn(false)}catch{warn(true)}};
    update();const timer=setInterval(update,30000);window.addEventListener('storage',update);
    return()=>{clearInterval(timer);window.removeEventListener('storage',update)};
  },[revision]);
  return <section className="market-saved"><h3>{t('本机保存 · 24 小时','Saved locally · 24h')}</h3>
    <small>{error?t('浏览器存储不可用','Browser storage unavailable'):t('结果配额剩余（浏览器空间可能更少）','Remaining result budget (browser limits may be lower)')+' '+Math.max(0,(budget-items.reduce((n,v)=>n+v.size,0))/1048576).toFixed(2)+' MiB'}</small>
    {items.map(({entry,key})=><details key={key}>
      <summary>{entry.title??t('旧版保存结果','Legacy result')} · {t('到期 ','Expires ')}{new Date(entry.expires).toLocaleString()}</summary>
      {entry.params&&<small>{formatParameters(entry.params,t)}</small>}
      <button onClick={()=>{if(confirm(t('删除这份本机副本？','Remove this local copy?')))try{removeScopedItem(key);change(v=>v+1)}catch{warn(true)}}}>{t('删除本机副本','Remove copy')}</button>
      {(!entry.route||catalog.some(v=>v.id===entry.route&&v.save&&v.status!=='paused'))?render(entry.value,entry.route,entry.original):t('请检查目录与保存许可','Check current catalog permissions')}
    </details>)}
  </section>;
}
