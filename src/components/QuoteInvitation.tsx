import {useEffect,useState} from 'react';
import {getScopedItem,setScopedItem} from '../storage';
import {useText} from '../language';
import {steps,type MarketStudy} from '../../shared/market-study';
import './QuoteInvitation.css';

type Offer=NonNullable<MarketStudy['offer']>;
export function QuerySpan({params}:{params:Record<string,string>}){
 const t=useText();
 const count=Number(params.size),unit=steps[params.interval as keyof typeof steps];
 if(!Number.isSafeInteger(count)||count<1||!Number.isFinite(unit)||!unit)return null;
 const minutes=count*unit/60000;
 const span=minutes>=1440?(minutes/1440).toFixed(2).replace(/\.00$/,'')+t(' 天',' days'):minutes+t(' 分钟',' min');
 return <small>{t('查询参数','Query')}: {params.interval} × {count} · {t('约','about ')}{span}{t('，实际覆盖以返回数据为准。','. Actual coverage may vary.')}</small>;
}
export function QuoteInvitation({offer,id}:{offer:Offer;id:string}){
 const t=useText(),key='coink:declined-quotes';
 function declines():Record<string,number>{try{return JSON.parse(getScopedItem(key)||'{}')||{}}catch{return {}}}
 const [hidden,hide]=useState(()=>offer.expires<=Date.now()||declines()[id]===offer.expires);
 useEffect(()=>{if(hidden)return;const timer=setTimeout(()=>hide(true),Math.max(0,offer.expires-Date.now()));return()=>clearTimeout(timer)},[hidden,offer.expires]);
 if(hidden||!offer.path.startsWith('v17-'))return null;
 function decline(){
   hide(true);
   try{const active=Object.entries(declines()).filter(([,exp])=>exp>Date.now()).slice(-49);setScopedItem(key,JSON.stringify({...Object.fromEntries(active),[id]:offer.expires}))}catch{/* still dismissed in this view */}
 }
 return <section className="quote-invitation">
   <strong>{t('付费数据申请 · 未付款','Data request · unpaid')}</strong>
   <p>{offer.purpose}</p><small>{['v17-586','v17-578'].includes(offer.path)?'SiftingIO':'x402 Financial Data'} · Base USDC</small>
   <QuerySpan params={offer.params}/>
   <small>{t('可在报价页调整参数。钱包签名前不会扣款。','Review parameters before signing. No charge to view a quote.')}</small>
   <div><button type="button" onClick={decline}>{t('本次不购买','Decline')}</button>
   <button type="button" onClick={()=>{if(offer.expires>Date.now())window.dispatchEvent(new CustomEvent('coink:offer',{detail:offer}));else hide(true)}}>{t('查看报价并授权','Review quote & authorize')}</button></div>
 </section>;
}
