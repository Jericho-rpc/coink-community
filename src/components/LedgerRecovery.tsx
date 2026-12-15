import {useEffect,useRef,useState} from 'react';
import {CheckCircle2,Download} from 'lucide-react';
import {download,price,date} from '../api';
import {scopedStorageKey} from '../storage';
import {clearDamagedLedgerAction,clearLedgerAction,confirmLedgerAction,ledgerActionLabel,ledgerRecoveryEvent,ledgerRecoveryKey,readLedgerRecovery,type PendingLedgerAction,type DamagedLedgerAction} from '../ledger-recovery';
import {Modal,Spinner} from './UI';

export default function LedgerRecovery({request,prefix,onClose,onSaved,initialError=''}:{request:PendingLedgerAction;prefix:string;onClose:()=>void;onSaved:(message:string)=>void;initialError?:string}){
 const [busy,setBusy]=useState(false),[error,setError]=useState(initialError),[reviewed,setReviewed]=useState(false);
 const pending=useRef(false),label=ledgerActionLabel[request.kind];
 const confirm=async()=>{
  if(pending.current)return;pending.current=true;setBusy(true);setError('');setReviewed(false);
  try{await confirmLedgerAction(prefix,request);onSaved(`已核对${label}结果，本次未重复记账`)}catch(cause){setError((cause as Error).message)}finally{pending.current=false;setBusy(false)}
 };
 return <Modal title={`核对${label}结果`} onClose={()=>{if(!pending.current)onClose()}}><div className="deep-form">
  <p className="note" role="status">这笔{label}的保存结果尚未确认。原成交内容已保留；确认时核对同一次请求，避免重复记账。关闭或刷新后仍可继续核对。</p>
  <div className="info-strip">{request.target.symbol} · {request.target.direction==='long'?'做多':'做空'} · {label}</div>
  <dl className="form-grid">
   <div><dt>记录编号</dt><dd style={{overflowWrap:'anywhere'}}>{request.target.id}</dd></div>
   <div><dt>提交时间</dt><dd>{date(request.createdAt)}</dd></div>
   {request.kind!=='reverse'&&<>
    <div><dt>实际成交价</dt><dd>{price(request.kind==='open'?request.body.entry:request.body.exit)} USDT</dd></div>
    <div><dt>本次数量</dt><dd>{request.body.quantity}</dd></div>
    <div><dt>本次{request.kind==='open'?'开仓':'平仓'}费用</dt><dd>{request.kind==='open'?request.body.entryFees:request.body.exitFees} USDT</dd></div>
    <div><dt>成交时间</dt><dd>{date(request.kind==='open'?request.body.openedAt:request.body.closedAt)}</dd></div>
   </>}
  </dl>
  {request.kind!=='reverse'&&request.body.notes&&<p style={{whiteSpace:'pre-wrap',overflowWrap:'anywhere'}}>备注：{request.body.notes}</p>}
  {error&&<p role="alert" className="negative">{error}</p>}
  <details><summary>已经在台账核对过这笔记录？</summary><p className="note">结束恢复只清除本机待核对记录，不会撤销或更改成交。请先核对计划、持仓和复盘中的实际记录。</p><label className="checkbox-field"><input type="checkbox" disabled={busy} checked={reviewed} onChange={event=>setReviewed(event.target.checked)}/>我已核对台账，确认不再提交这笔请求</label><button className="button small" disabled={busy||!reviewed} onClick={()=>{try{clearLedgerAction(prefix,request.id,request);onSaved('已结束本机成交恢复，台账未更改')}catch(cause){setError((cause as Error).message)}}}>结束这次成交恢复</button></details>
  <div className="deep-actions"><button className="button" disabled={busy} onClick={onClose}>稍后核对</button><button className="button" disabled={busy} onClick={()=>download(`Coink-${request.kind}-pending.json`,JSON.stringify({product:'Coink',...request},null,2),'application/json')}><Download size={13}/>导出原成交内容</button><button className="button primary" disabled={busy} onClick={()=>void confirm()}>{busy?<Spinner/>:<CheckCircle2 size={13}/>}确认{label}结果</button></div>
 </div></Modal>;
}

function DamagedRecovery({record,prefix,onCleared}:{record:DamagedLedgerAction;prefix:string;onCleared:()=>void}){
 const [reviewed,setReviewed]=useState(false),[error,setError]=useState('');
 return <article className="deep-callout" aria-label="损坏的成交恢复记录"><p>本机成交恢复记录损坏，已保留原文。请先导出，再核对计划、持仓及复盘；此记录无法自动重提。</p><p style={{overflowWrap:'anywhere'}}>{record.key.slice(prefix.length)}</p><button className="button small" onClick={()=>download('Coink-damaged-ledger.json',JSON.stringify({product:'Coink',key:record.key,raw:record.raw},null,2),'application/json')}><Download size={13}/>导出成交恢复原文</button><label className="checkbox-field"><input type="checkbox" checked={reviewed} onChange={event=>setReviewed(event.target.checked)}/>我已保存原文并核对台账，只清除此条本机损坏记录</label><button className="button small" disabled={!reviewed} onClick={()=>{try{clearDamagedLedgerAction(prefix,record);onCleared()}catch(cause){setError((cause as Error).message)}}}>清除此条损坏记录</button>{error&&<p role="alert" className="negative">{error}</p>}</article>;
}

export function LedgerRecoveryNotice({onSaved}:{onSaved:(message:string)=>void}){
 const prefix=scopedStorageKey(ledgerRecoveryKey);
 const [requests,setRequests]=useState<PendingLedgerAction[]>([]),[damaged,setDamaged]=useState<DamagedLedgerAction[]>([]),[error,setError]=useState(''),[selected,setSelected]=useState<PendingLedgerAction|null>(null);
 useEffect(()=>{
  const load=()=>{try{const next=readLedgerRecovery(prefix);setRequests(next.requests);setDamaged(next.damaged);setError('');setSelected(current=>current?next.requests.find(row=>row.id===current.id)??null:null)}catch{setSelected(null);setError('无法读取本机成交恢复记录，请恢复浏览器存储并核对台账后刷新。')}};
  const storage=(event:StorageEvent)=>{if(event.key===null||event.key.startsWith(prefix))load()};
  load();window.addEventListener(ledgerRecoveryEvent,load);window.addEventListener('storage',storage);
  return()=>{window.removeEventListener(ledgerRecoveryEvent,load);window.removeEventListener('storage',storage)};
 },[prefix]);
 return <>{error?<p role="alert" className="negative">{error}</p>:<>{requests.length>0&&<div className="deep-callout" role="status"><p>有 {requests.length} 笔成交结果待确认，请先核对原记录。</p>{requests.map(request=><div className="info-strip" key={request.id}><span>{request.target.symbol} · {ledgerActionLabel[request.kind]} · {date(request.createdAt)}</span><button className="button small" onClick={()=>setSelected(request)}>核对成交结果</button></div>)}</div>}{damaged.map(record=><DamagedRecovery key={record.key+record.raw} record={record} prefix={prefix} onCleared={()=>onSaved('已清除本机损坏恢复记录，台账未更改')}/>)}</>}{selected&&<LedgerRecovery key={selected.id} request={selected} prefix={prefix} onClose={()=>setSelected(null)} onSaved={message=>{setSelected(null);onSaved(message)}}/>}</>;
}
