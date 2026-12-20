import {useRef,useState, type ReactNode} from 'react';
import {send} from '../../src/api';
import {useText} from '../../src/language';
import {price402} from '../../shared/data-market';
import type {DataOffer} from '../../shared/providers17';

export type Order={created:number; id:string; amount:string; state:string; tx?:string; route?:string; params?:string; recoverable?:number; saved?:number};
export function OrderDetails({order:o,route,label,render,refresh}:{order:Order;route?:DataOffer;label:string;render:(data:unknown)=>ReactNode;refresh:(state:string)=>Promise<void>}) {
  const t=useText(),lock=useRef(false);
  const [tx,setTx]=useState(''), [busy,setBusy]=useState(false),[note,setNote]=useState(''),[result,setResult]=useState<unknown>();
  const pending=o.state==='pending';
  async function check(){
    if(lock.current)return;
    lock.current=true; setBusy(true);setNote('');
    try{
      const r=await send('/data-market/recover',{id:o.id,...(pending&&tx.trim()?{tx:tx.trim()}:{})});
      if(r.json)setResult(r.json);
      else if(r.manual)setNote(t('供应商没有提供自动补取链接。请凭订单号和交易记录联系原供应商补发，不要再次付款。','No automatic retrieval. Request delivery from the provider using the order and transaction IDs.'));
      else if(r.state==='pending')setNote(t('尚未确认。等待 Base 最终确认，或填写钱包中的交易哈希再核对。','Awaiting Base finality. Check later or supply your transaction hash.'));
      else if(r.state==='expired')setNote(t('原授权已过期且未使用，可以重新报价。','Expired and unused. You can request another quote.'));
      else if(r.state==='paid_no_data')setNote(t('已确认付款，请补取结果。','Payment confirmed. Retrieve the result.'));
      await refresh(r.state);
    }catch(e){setNote((e as Error).message)}finally{setBusy(false);lock.current=false}
  }
  const provider=route?.source==='SiftingIO'?'https://x402.sifting.io':route?.source==='x402 Financial Data'?'https://www.x402financialdata.com':'https://claw402.ai';
  return <details style={{overflowWrap:'anywhere'}}>
    <summary><time>{new Date(o.created).toLocaleString()}</time><span>{route?`${route.source} · ${route.title}`:o.id.slice(0,8)} · {label}</span><strong>{o.amount?price402(o.amount)+' USDC':t('待核对','Unverified')}</strong></summary>
    <p>{t('订单编号','Order')} · {o.id}</p>
    {!o.route&&<p>{t('旧版订单没有保存查询参数和授权期限。有交易记录时可凭交易哈希核对；无法确认时请联系供应商。','Legacy order without parameters or expiry. Check with a transaction hash or contact the provider.')}</p>}
    {o.params&&<p>{t('查询参数','Parameters')} · {o.params}</p>}
    {o.tx&&<p><a href={'https://basescan.org/tx/'+o.tx} target="_blank" rel="noreferrer">{t('查看 Base 交易','Base transaction')} · {o.tx}</a></p>}
    {pending&&<label>{t('交易哈希（如有）','Transaction hash (if available)')} <input autoComplete="off" value={tx} onChange={e=>setTx(e.target.value)} placeholder="0x…"/></label>}
    {o.state==='confirmed'&&!o.saved&&!o.recoverable&&<p>{t('结果仅短时缓存，重启后不可用。','Temporary result only. Cleared on restart.')}</p>}
    {['pending','paid_no_data','confirmed'].includes(o.state)&&<p><button disabled={busy||pending&&!!tx.trim()&&!/^0x[0-9a-f]{64}$/i.test(tx.trim())} onClick={()=>void check()}>{busy?t('核对中…','Checking…'):pending?t('核对原订单','Check order'):t('查看或补取结果','Retrieve result')}</button> {route&&<a href={provider} target="_blank" rel="noreferrer">{t('联系供应商','Provider')}</a>} · <a href={__COINK_BUILD_EDITION__==='commercial'?'/guide#wallet':'/guide.html#orders'} target="_blank" rel="noreferrer">{t('异常订单说明','Order help')}</a></p>}
    {note&&<p role="status">{note}</p>}{result!=null&&render(result)}
  </details>;
}
