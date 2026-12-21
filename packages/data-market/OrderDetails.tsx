import type { OriginalPayload } from './interpretation/types';
import { formatParameters } from './result-insights';
import {useEffect,useRef,useState,type ReactNode} from 'react';
import {send} from '../../src/api';
import {useText} from '../../src/language';
import {price402} from '../../shared/data-market';
import type {DataOffer} from '../../shared/providers17';
import type {Coverage} from './coverage';
import './orders.css';

export type Order={issue?:string;reason?:string;lastCheck?:number;retryAt?:number;created:number; id:string; amount:string; state:string; tx?:string; route?:string; params?:string; recoverable?:number; saved?:number; cachedUntil?:number; recipient?:string; waitingSince?:number; reference?:string; resolved?:number};
export function Sample({value:c, licensed}:{value?:Coverage; licensed?:boolean}){
  const t=useText();
  if(!c)return null;
  if(licensed===false) return <small>{t('此数据源未授权 AI 解读。','AI interpretation is not licensed for this source.')}</small>;
  if(!c.rows) return <small>{t('本次没有可供 AI 解读的数值样本。实际查询结果见上方。',
    'No numeric sample for AI. See the provider results above.')}</small>;
  return <details className="market-sample"><summary>{t('AI 数值样本','Numeric sample for AI')} · {c.rows} {t('行','rows')}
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
export function OrderDetails({order:o,route,label,render,refresh,focus}:{order:Order;route?:DataOffer;label:string;render:(data:unknown,original?:OriginalPayload)=>ReactNode;refresh:(state:string)=>Promise<void>;focus?:boolean}) {
  const t=useText(),lock=useRef(false);
  const [tx,setTx]=useState(''), [busy,setBusy]=useState(false),[note,setNote]=useState(''),[result,setResult]=useState<{json:unknown;original?:OriginalPayload}>(),[coverage,setCoverage]=useState<Coverage>();
  const statusText=(reason?:string)=>reason?.startsWith('check_')?
    t('核对暂未完成，系统会重试。诊断：','Check deferred. Diagnostic: ')+reason:({
    finalizing:t('等待 Base 最终确认，暂时无法判断是否扣款。','Waiting for Base finality. Payment is uncertain.'),
    rpc_unavailable:t('链上节点暂时无法提供足够的核对结果。','Not enough Base nodes responded.'),
    conflict:t('链上核对结果不一致，已保留订单。','Conflicting chain evidence. Order retained.'),
    legacy:t('旧订单缺少授权信息，请使用交易哈希核对。','Check this legacy order with its transaction hash.'),
    unmatched:t('尚未匹配到本单的完整转账凭证。','No matching transfer receipt yet.'),
    provider_timeout:t('供应商响应超时。','The provider timed out.'),
    missing_receipt:t('供应商未返回结算回执。','No settlement receipt from provider.'),
    invalid_receipt:t('供应商回执未通过核验。','The settlement receipt could not be verified.'),
    request_interrupted:t('未能确认请求结果。','The request outcome is unknown.'),
    response_unusable:t('暂未取得可用数据。','No usable data received.'),
  } as Record<string,string>)[reason??'']??(reason?.startsWith('provider_http_')?t('供应商返回 HTTP ','Provider HTTP ')+reason.slice(14):'');
  const pending=o.state==='pending';
  const denied=o.issue==='provider_http_401'||o.issue==='provider_http_403';
  const expiredText=t('原付款授权已过期且未使用，本次没有扣款。','The original authorization expired unused. No charge.');
  useEffect(()=>{if(!pending)setNote('')},[pending]);
  async function check(action:'retrieve'|'redeliver'|'received'|'refund_reported'='retrieve',reference=''){
    if(lock.current)return;
    const closing=action==='received'||action==='refund_reported';
    if(closing&&!confirm(t('确认已实际收到补发数据或退款？仅记录你的确认，不代办退款。结案后允许再次付费查询。','Already received the data or refund? This only records your acknowledgement. A new paid query becomes possible.')))return;
    const redeliver=action==='redeliver';
    if(redeliver&&!confirm(t('重新将原单许可的数据交给 ','Resend licensed data to ')+o.recipient+'?'))return;
    lock.current=true;setBusy(true);setNote('');
    try{
      const r=closing?await send('/data-market/resolve',{id:o.id,outcome:action,reference}):await send('/data-market/recover',{id:o.id,redeliver,...(pending&&tx.trim()?{tx:tx.trim()}:{})});
      if(r.json != null){setResult({json:r.json,original:r.original});setCoverage(r.coverage);if(redeliver)setNote(r.delivered?t('已交付原应用','Delivered to original app'):t('未交付应用，请检查许可、授权或数据范围。','App delivery unavailable. Check permissions and data.'))}
      else if(r.processing)setNote(t('供应商仍在处理中，请稍后补取，无需再次付款。','Still processing. Retrieve later without a new payment.'));
      else if(r.manual)setNote(t('请凭订单号和交易记录联系原供应商补发，不要再次付款。','Contact the provider with the order and transaction IDs. Do not pay again.'));
      else if(r.state==='pending')setNote('');
      else if(r.state==='expired')setNote(expiredText);
      else if(r.state==='paid_no_data')setNote(t('已确认付款，请补取结果。','Payment confirmed. Retrieve the result.'));
      await refresh(r.state);
    }catch(e){setNote((e as Error).message)}finally{setBusy(false);lock.current=false}
  }
  const provider=route?.source==='SiftingIO'?'https://x402.sifting.io':route?.source==='x402 Financial Data'?'https://www.x402financialdata.com':'https://claw402.ai';
  return <details open={focus||undefined} className="market-order">
    <summary><time>{new Date(o.created).toLocaleString()}</time><span>{route?`${route.source} · ${route.title}`:o.id.slice(0,8)} · {label}</span><strong>{o.amount?price402(o.amount)+' USDC':t('待核对','Unverified')}</strong></summary>
    <p>{t('订单编号','Order')} · {o.id}</p>
    {!o.route&&<p>{t('旧版订单没有保存查询参数和授权期限。有交易记录时可凭交易哈希核对。','Legacy order without parameters or expiry. Check with a transaction hash.')}</p>}
    {o.params&&<p>{t('查询参数','Parameters')} · {formatParameters(o.params,t)}</p>}
    {o.tx&&<p><a href={'https://basescan.org/tx/'+o.tx} target="_blank" rel="noreferrer">{t('查看 Base 交易','Base transaction')} · {o.tx}</a></p>}
    {o.state==='paid_no_data'&&o.waitingSince&&<p>{t('供应商上次反馈：处理中。请稍后核对原单。','Last provider status: processing. Check this order later.')}</p>}
    {o.resolved&&<p>{new Date(o.resolved).toLocaleString()} · {o.reference}</p>}
    {denied&&<p role="status">{statusText(o.issue)}{t('：供应商拒绝访问，未取得数据。请勿重复签名，等待供应商确认恢复。',': Provider denied access. No data received. Do not sign again until service is restored.')}
      {route?.source==='CoinAnk'&&t(' 此按次付费接口无需填写个人 API Key。',' This pay-per-request endpoint does not require a personal API key.')}</p>}
    {pending&&<div role="status">
      <p>{!denied&&statusText(o.issue)} {statusText(o.reason)||t('暂未确认是否扣款。','Payment not yet verified.')}</p>
      <p>{o.route&&o.reason!=='legacy'&&t('系统会自动核对。','Automatic checks are enabled. ')}{t('无需再次签名或付款。','Do not sign or pay again.')}</p>
      {o.lastCheck&&<small>{t('上次核对：','Last checked: ')}{new Date(o.lastCheck).toLocaleString()}</small>}
    </div>}
    {o.state==='expired'&&<p>{expiredText}</p>}
    {o.state==='paid_no_data'&&!o.recoverable&&!o.saved&&!o.cachedUntil&&<p>{t('已确认付款，供应商未提供补取链接。请凭交易记录联系供应商补发，不要重复购买。','Payment confirmed. No retrieval link. Contact the provider with your receipt; do not pay again.')}</p>}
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
    {note&&<p role="status">{note}</p>}{result!=null&&render(result.json,result.original)}<Sample value={coverage} licensed={route?.ai} />
  </details>;
}
