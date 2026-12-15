import { useText } from '../language';
import {useRef,useState,type FormEvent} from 'react';
import {CheckCircle2,Undo2} from 'lucide-react';
import {ApiError,coin,date} from '../api';
import NumericValue from './NumericValue';
import {scopedStorageKey} from '../storage';
import {clearLedgerAction,confirmLedgerAction,ledgerRecoveryKey,readLedgerActions,saveLedgerAction,type PendingLedgerAction} from '../ledger-recovery';
import LedgerRecovery from './LedgerRecovery';
import {closePositionFigures} from '../../shared/ledger';
import type {JournalEntry,Plan,Position} from '../../shared/types';
import {Field,Modal,Spinner} from './UI';

export type LedgerAction = {kind:'open';item:Plan}|{kind:'close';item:Position}|{kind:'reverse';item:JournalEntry};
export const localTradeTime = (seconds=Date.now()/1000) => {
 const instant=new Date(seconds*1000);
 return new Date(instant.getTime()-instant.getTimezoneOffset()*60000).toISOString().slice(0,19);
};
const secondsFromLocal = (value:string) => Math.floor(new Date(value).getTime()/1000);

export default function TradeLifecycle({action,onClose,onSaved}:{action:LedgerAction;onClose:()=>void;onSaved:(message:string)=>void}){ const tr=useText();
 const [prefix]=useState(()=>scopedStorageKey(ledgerRecoveryKey));
 const [restored]=useState(()=>{try{return{request:readLedgerActions(prefix)[0]??null,error:''}}catch(cause){return{request:null,error:'无法读取本机成交恢复记录。请关闭此窗口，在台账上方核对或导出恢复记录后重新打开。'+(cause as Error).message}}});
 const [unconfirmed,setUnconfirmed]=useState<PendingLedgerAction|null>(restored.request);
 const [busy,setBusy]=useState(false),[error,setError]=useState(restored.error);
 const [v,setV]=useState({entry:String(action.item.entry),quantity:String(action.item.quantity),leverage:String(action.kind==='close'?action.item.leverage:1),fees:'0',exit:'',time:localTradeTime(),notes:'',tags:''});
 const pending=useRef(false);
 const set=(name:keyof typeof v,value:string)=>setV(previous=>({...previous,[name]:value}));
 const input=(name:keyof typeof v,label:string,min=0)=><Field label={label}><input type="number" step="any" min={min} required value={v[name]} onChange={e=>set(name,e.target.value)}/></Field>;
 const position=action.kind==='close'?action.item:null;
 const closeQuantity=Number(v.quantity),exit=Number(v.exit),fees=Number(v.fees);
 const validClose=position&&[closeQuantity,exit,fees].every(Number.isFinite)&&closeQuantity>0&&closeQuantity<=position.quantity&&exit>0&&fees>=0;
 const figures=validClose?closePositionFigures(position,closeQuantity,exit,fees):null;
 const submit=async(event:FormEvent)=>{
  event.preventDefault();if(pending.current||restored.error)return;setError('');
  let body:Record<string,unknown>;
  const requestId=crypto.randomUUID();
  if(action.kind==='reverse'){
   body={expectedRevision:action.item.revision??0};
  }else{
   const at=secondsFromLocal(v.time),quantity=Number(v.quantity),entry=Number(v.entry),leverage=Number(v.leverage);
   if(!Number.isFinite(at)||at<=0||at>Date.now()/1000+60){setError('请选择有效且不在未来的成交时间');return}
   if(!(quantity>0)||!Number.isFinite(quantity)||!Number.isFinite(fees)||fees<0){setError('数量须大于零，费用须为非负数');return}
   if(action.kind==='open'){
    if(!(entry>0)||!Number.isFinite(entry)||!(leverage>=1&&leverage<=125)){setError('请填写有效的成交价和 1–125 倍杠杆');return}
    body={requestId,expectedRevision:action.item.revision??0,entry,quantity,leverage,entryFees:fees,openedAt:at,notes:v.notes};
   }else{
    if(!validClose){setError('平仓数量不能超过剩余持仓，成交价须大于零');return}
    if(action.item.openedAt&&at<action.item.openedAt){setError('平仓时间不能早于开仓时间');return}
    const tags=v.tags.split(/[,，]/).map(tag=>tag.trim()).filter(Boolean);
    if(tags.length>20||tags.some(tag=>tag.length>50)){setError('复盘标签最多 20 个，每个最多 50 个字符');return}
    body={requestId,expectedRevision:action.item.revision??0,quantity,exit,exitFees:fees,closedAt:at,notes:v.notes,tags};
   }
  }
  pending.current=true;setBusy(true);
  let request:PendingLedgerAction|undefined;
  try{
   const prior=readLedgerActions(prefix)[0];
   if(prior){setUnconfirmed(prior);return}
   request=saveLedgerAction(prefix,{id:requestId,kind:action.kind,target:{id:action.item.id,symbol:action.item.symbol,direction:action.item.direction,entry:action.item.entry,quantity:action.item.quantity},body,createdAt:Math.floor(Date.now()/1000)});
   await confirmLedgerAction(prefix,request);
   onSaved(action.kind==='open'?'已记录开仓，关联持仓已建立':action.kind==='close'?'已记录平仓，持仓与复盘已同步':'已撤销平仓，持仓及费用余额已恢复');
  }catch(cause){
   if(request){
    if(cause instanceof ApiError&&cause.status>=400&&cause.status<500&&cause.status!==408){try{clearLedgerAction(prefix,request.id,request)}catch{setUnconfirmed(request)}}
    else setUnconfirmed(request);
   }
   setError((cause as Error).message);
  }finally{pending.current=false;setBusy(false)}
 };
 if(unconfirmed)return <LedgerRecovery request={unconfirmed} prefix={prefix} onClose={onClose} onSaved={onSaved} initialError={error}/>;
 return <Modal title={action.kind==='open'?tr('从计划记录开仓',"Log entry from plan"):action.kind==='close'?tr('记录持仓平仓',"Log close"):tr('撤销本次平仓',"Undo close")} onClose={()=>{if(!pending.current)onClose()}}>
  <form className="record-form" onSubmit={submit}>
   <p className="note">{tr("本操作仅修改手工台账，不会向交易所提交订单或交易指令；请按你已发生的成交填写。记录实际成交不表示当前计划规则通过，也不会改写原计划的数值回执。","Manual ledger only. Enter actual fills. Nothing is sent to the exchange.")}</p>
   <div className="info-strip">{action.item.symbol} · {action.item.direction==='long'?tr('做多',"Long"):tr('做空',"Short")} · {action.kind==='open'?tr('填写实际成交，本操作只更新手动台账。',"Log an actual fill in the manual ledger."):action.kind==='close'?<>{tr("剩余持仓","Open quantity")} <NumericValue value={action.item.quantity} unit={coin(action.item.symbol)} label={tr("剩余持仓数量","Remaining quantity")}/>{tr("；可分批或全部平仓。","; close some or all.")}</>:tr('撤销后恢复本批数量，并从业绩统计中排除本条记录。',"Restores the closed quantity and removes this entry from performance statistics.")}</div>
   <fieldset disabled={busy||!!restored.error} style={{border:0,padding:0,margin:0,minWidth:0}}>
    {action.kind==='reverse'?<>
     <p>{tr("成交时间：","Fill time: ")}{date(action.item.createdAt)}</p><p>{tr("本批数量：","Quantity: ")}<NumericValue value={action.item.quantity} unit={coin(action.item.symbol)} label={tr("撤销批次数量","Reversed quantity")}/> {tr("· 出场价格：","· Exit: ")}<NumericValue value={action.item.exit} unit="USDT" label={tr("撤销批次出场价","Reversed exit price")}/></p>
     <p>{tr("净盈亏：","Net P&L: ")}<NumericValue value={action.item.pnl} unit="USDT" label={tr("撤销批次净盈亏","Reversed net P&L")}/> {tr("· 费用：","· Fees: ")}<NumericValue value={action.item.fees} unit="USDT" label={tr("撤销批次费用","Reversed fees")}/></p>
     <p className="note">{tr("需从同一持仓的最近一笔平仓开始撤销。笔记和原始记录会保留。","Undo the latest close first. Notes and original records are retained.")}</p>
    </>:<>
     <div className="form-grid">
      {action.kind==='open'?input('entry','实际开仓价 (USDT)'):input('exit','实际平仓价 (USDT)')}
      {input('quantity',`${action.kind==='open'?'开仓数量':'本批平仓数量'} (${coin(action.item.symbol)})`)}
      {action.kind==='open'&&<Field label={tr("杠杆倍数（保证金参考）","Leverage (margin estimate)")}><input type="number" min="1" max="125" step="any" required value={v.leverage} onChange={e=>set('leverage',e.target.value)}/></Field>}
      {input('fees',action.kind==='open'?'开仓总费用 (USDT)':'本批平仓费用 (USDT)')}
      <Field label={action.kind==='open'?tr('实际开仓时间（本机时区）',"Entry time (local)"):tr('实际平仓时间（本机时区）',"Close time (local)")}><input type="datetime-local" step="1" required value={v.time} onChange={e=>set('time',e.target.value)}/></Field>
     </div>
     {action.kind==='open'&&<p className="note">{tr("数量是基础资产数量；名义金额 = 成交价 × 数量，保证金参考 = 名义金额 ÷ 记录杠杆。台账是线性价差参考，不包含借贷、资金费、维持保证金或清算模型；改变杠杆不改变相同数量的价差盈亏。","Quantity in base units. Notional = price × quantity. Estimated margin = notional ÷ leverage.")}</p>}
     {action.kind==='close'&&<><button type="button" className="link-button" onClick={()=>set('quantity',String(action.item.quantity))}>{tr("填入全部剩余数量","Use all remaining")}</button>{figures&&<div className="risk-preview"><div><small>{tr("本批净盈亏","Net P&L")}</small><b className={figures.pnl>=0?'positive':'negative'}><NumericValue value={figures.pnl} unit="USDT" label={tr("本批平仓净盈亏","Net P&L for this close")}/></b></div><div><small>{tr("分摊开仓费用","Entry fees")}</small><b><NumericValue value={figures.entryFees} unit="USDT" label={tr("本批分摊开仓费","Allocated entry fees")}/></b></div><div><small>{tr("平仓后剩余数量","Remaining quantity")}</small><b><NumericValue value={figures.remainingQuantity} unit={coin(action.item.symbol)} label={tr("平仓后剩余数量","Remaining quantity")}/></b></div></div>}<p className="note">{tr("净盈亏 = 价差 × 本批基础资产数量 − 分摊开仓费用 − 本批平仓费用。杠杆不重复乘入盈亏；全部平仓后关联计划自动完成。","Net P&L = price difference × closed quantity − allocated entry fees − exit fees. Leverage is not applied twice.")}</p><Field label={tr("复盘标签（逗号分隔）","Review tags (comma separated)")}><input value={v.tags} maxLength={1000} onChange={e=>set('tags',e.target.value)} placeholder={tr("例如 纪律执行, 突破交易","e.g. Discipline, Breakout")}/></Field></>}
     <Field label={action.kind==='close'?tr('本批复盘笔记',"Review notes"):tr('开仓备注',"Entry notes")}><textarea rows={3} maxLength={10000} value={v.notes} onChange={e=>set('notes',e.target.value)}/></Field>
    </>}
   </fieldset>
   {error&&<p role="alert" className="form-error">{error}</p>}
   <div className="form-footer"><button type="button" className="button" disabled={busy} onClick={onClose}>{tr("取消","Cancel")}</button><button className="button primary" disabled={busy||!!restored.error}>{busy?<Spinner/>:action.kind==='reverse'?<Undo2 size={14}/>:<CheckCircle2 size={14}/ >}{action.kind==='open'?tr('确认记录开仓',"Log entry"):action.kind==='close'?tr('确认平仓并生成复盘',"Log close and review"):tr('确认撤销平仓',"Undo close")}</button></div>
  </form>
 </Modal>;
}
