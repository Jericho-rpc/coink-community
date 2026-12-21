import {useEffect,useRef,useState,type ReactNode} from 'react';
import {send} from '../../src/api';
import {useText} from '../../src/language';
import {price402} from '../../shared/data-market';
import type {DataOffer} from '../../shared/providers17';
import type {Coverage} from './coverage';
import './orders.css';

export type Order={created:number; id:string; amount:string; state:string; tx?:string; route?:string; params?:string; recoverable?:number; saved?:number; cachedUntil?:number; recipient?:string; waitingSince?:number; reference?:string; resolved?:number};
export function Sample({value:c}:{value?:Coverage}){
  const t=useText();
  if(!c)return null;
  return <details className="market-sample"><summary>{t('AI 可读数据','AI sample')} · {c.rows} {t('行','rows')}
    {c.truncated&&t(' · 已截断',' · truncated')}{c.omitted&&t(' · 部分字段未纳入',' · some fields omitted')}</summary>
    {c.fields.join(' · ')}<p>{c.fromMs&&c.toMs?`${new Date(c.fromMs).toLocaleString()} — ${new Date(c.toMs).toLocaleString()} (${c.timedRows}/${c.rows})`:t('无可核实的时间范围','Time range unknown')}</p>
    {t('仅说明返回样本，不能据此推断整个区间。','Returned sample only. Full interval coverage is not established.')}
  </details>;
}
export function StorageNote({saved,cachedUntil,recoverable}:{saved?:boolean|number;cachedUntil?:number|null;recoverable?:number|boolean}){
  const t=useText(),[now,tick]=useState(Date.now);
  useEffect(()=>{if(cachedUntil&&cachedUntil>now){const id=setTimeout(()=>tick(Date.now()),cachedUntil-now+5);return()=>clearTimeout(id)}},[cachedUntil,now]);
  return <small>{saved?t('已保存到原单','Saved with order'):cachedUntil&&cachedUntil>now?
    t('临时缓存至 ','Cached until ')+new Date(cachedUntil).toLocaleTimeString()+t('，服务重启后可能提前失效',' · may expire on restart'):
    recoverable?t('未缓存，可尝试向供应商补取','Not cached. Provider retrieval available.'):t('未缓存且没有补取链接，离开后可能无法再次查看。','No cache or retrieval link. This may be your only view.')}</small>;
}
export function OrderDetails({order:o,route,label,render,refresh,focus}:{order:Order;route?:DataOffer;label:string;render:(data:unknown)=>ReactNode;refresh:(state:string)=>Promise<void>;focus?:boolean}) {
  const t=useText(),lock=useRef(false);
  const [tx,setTx]=useState(''), [busy,setBusy]=useState(false),[note,setNote]=useState(''),[result,setResult]=useState<unknown>(),[coverage,setCoverage]=useState<Coverage>();
  const pending=o.state==='pending';
  async function check(action:'retrieve'|'redeliver'|'received'|'refund_reported'='retrieve',reference=''){
    if(lock.current)return;
    const closing=action==='received'||action==='refund_reported';
    if(closing&&!confirm(t('确认已实际收到补发数据或退款？仅记录你的确认，不代办退款。结案后允许再次付费查询。','Already received the data or refund? This only records your acknowledgement. A new paid query becomes possible.')))return;
    const redeliver=action==='redeliver';
    if(redeliver&&!confirm(t('重新将原单许可的数据交给 ','Resend licensed data to ')+o.recipient+'?'))return;
    lock.current=true;setBusy(true);setNote('');
    try{
      const r=closing?await send('/data-market/resolve',{id:o.id,outcome:action,reference}):await send('/data-market/recover',{id:o.id,redeliver,...(pending&&tx.trim()?{tx:tx.trim()}:{})});
      if(r.json){setResult(r.json);setCoverage(r.coverage);if(redeliver)setNote(r.delivered?t('已交付原应用','Delivered to original app'):t('未交付应用，请检查许可、授权或数据范围。','App delivery unavailable. Check permissions and data.'))}
      else if(r.processing)setNote(t('供应商仍在处理中，请稍后补取，无需再次付款。','Still processing. Retrieve later without a new payment.'));
      else if(r.manual)setNote(t('请凭订单号和交易记录联系原供应商补发，不要再次付款。','Contact the provider with the order and transaction IDs. Do not pay again.'));
      else if(r.state==='pending')setNote(t('尚未确认。等待 Base 最终确认，或填写钱包中的交易哈希再核对。','Awaiting Base finality. Check later or supply your transaction hash.'));
      else if(r.state==='expired')setNote(t('原授权已过期且未使用，可以重新报价。','Expired and unused. You can request another quote.'));
      else if(r.state==='paid_no_data')setNote(t('已确认付款，请补取结果。','Payment confirmed. Retrieve the result.'));
      await refresh(r.state);
    }catch(e){setNote((e as Error).message)}finally{setBusy(false);lock.current=false}
  }
  const provider=route?.source==='SiftingIO'?'https://x402.sifting.io':route?.source==='x402 Financial Data'?'https://www.x402financialdata.com':'https://claw402.ai';
  return <details open={focus||undefined} className="market-order">
    <summary><time>{new Date(o.created).toLocaleString()}</time><span>{route?`${route.source} · ${route.title}`:o.id.slice(0,8)} · {label}</span><strong>{o.amount?price402(o.amount)+' USDC':t('待核对','Unverified')}</strong></summary>
    <p>{t('订单编号','Order')} · {o.id}</p>
    {!o.route&&<p>{t('旧版订单没有保存查询参数和授权期限。有交易记录时可凭交易哈希核对。','Legacy order without parameters or expiry. Check with a transaction hash.')}</p>}
    {o.params&&<p>{t('查询参数','Parameters')} · {o.params}</p>}
    {o.tx&&<p><a href={'https://basescan.org/tx/'+o.tx} target="_blank" rel="noreferrer">{t('查看 Base 交易','Base transaction')} · {o.tx}</a></p>}
    {o.state==='paid_no_data'&&o.waitingSince&&<p>{t('供应商上次反馈：处理中。请稍后核对原单。','Last provider status: processing. Check this order later.')}</p>}
    {o.resolved&&<p>{new Date(o.resolved).toLocaleString()} · {o.reference}</p>}
    {pending&&<label>{t('交易哈希（如有）','Transaction hash (if available)')} <input autoComplete="off" value={tx} onChange={e=>setTx(e.target.value)} placeholder="0x…"/></label>}
    {o.state==='confirmed'&&<StorageNote {...o}/>}
    {['pending','paid_no_data','confirmed'].includes(o.state)&&<div className="market-actions"><button disabled={busy||pending&&!!tx.trim()&&!/^0x[0-9a-f]{64}$/i.test(tx.trim())} onClick={()=>void check()}>{busy?t('核对中…','Checking…'):pending?t('核对原订单','Check order'):t('查看或补取结果','Retrieve result')}</button>
      {o.recipient&&!pending&&<button disabled={busy} onClick={()=>void check('redeliver')}>{t('重新交付给 ','Resend to ')}{o.recipient}</button>}
      {route&&<a href={provider} target="_blank" rel="noreferrer">{t('联系供应商','Provider')}</a>}<a href={__COINK_BUILD_EDITION__==='commercial'?'/guide#wallet':'/guide.html#orders'} target="_blank" rel="noreferrer">{t('异常订单说明','Order help')}</a></div>}
    {o.state==='paid_no_data'&&o.tx&&<details><summary>{t('供应商已线下处理','Resolved with provider')}</summary>
      <form className="market-actions" onSubmit={e=>{e.preventDefault();const form=new FormData(e.currentTarget);void check(form.get('kind')==='received'?'received':'refund_reported',String(form.get('reference')).trim())}}>
        <select name="kind" required defaultValue=""><option value="" disabled>{t('选择处理结果','Select resolution')}</option><option value="received">{t('已收到补发数据','Data received')}</option><option value="refund_reported">{t('已收到退款','Refund received')}</option></select>
        <input required name="reference" autoComplete="off" minLength={3} maxLength={100} placeholder={t('供应商工单号或退款交易号','Case ID or refund transaction')}/>
        <button disabled={busy}>{t('确认并结案','Acknowledge and close')}</button>
      </form></details>}
    {note&&<p role="status">{note}</p>}<Sample value={coverage}/>{result!=null&&render(result)}
  </details>;
}
