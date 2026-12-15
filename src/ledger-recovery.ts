import { coinkStorage } from './storage';
import {z} from 'zod';
import {send} from './api';
import {verifyLedgerResponse} from './ledger-responses';

const positive=z.number().finite().positive(),fee=z.number().finite().nonnegative();
const revision=z.number().int().nonnegative().max(Number.MAX_SAFE_INTEGER-1),timestamp=z.number().int().positive();
const target=z.object({id:z.string().uuid(),symbol:z.string().min(1).max(30),direction:z.enum(['long','short']),entry:positive,quantity:positive}).strict();
const common={id:z.string().uuid(),target,createdAt:timestamp};
const pendingSchema=z.discriminatedUnion('kind',[
 z.object({...common,kind:z.literal('open'),body:z.object({requestId:z.string().uuid(),expectedRevision:revision,entry:positive,quantity:positive,leverage:z.number().min(1).max(125),entryFees:fee,openedAt:timestamp,notes:z.string().max(10000)}).strict()}).strict(),
 z.object({...common,kind:z.literal('close'),body:z.object({requestId:z.string().uuid(),expectedRevision:revision,quantity:positive,exit:positive,exitFees:fee,closedAt:timestamp,notes:z.string().max(10000),tags:z.array(z.string().min(1).max(50)).max(20)}).strict()}).strict(),
 z.object({...common,kind:z.literal('reverse'),body:z.object({expectedRevision:revision}).strict()}).strict()
]).refine(value=>value.kind==='reverse'||value.id===value.body.requestId,'成交请求编号不一致');
export type PendingLedgerAction=z.infer<typeof pendingSchema>;
export const ledgerActionLabel={open:'开仓',close:'平仓',reverse:'撤销平仓'};
export const ledgerRecoveryKey='coink:pending-ledger-action:';
export const ledgerRecoveryEvent='coink:ledger-recovery-changed';
export type DamagedLedgerAction={key:string;raw:string};
export function readLedgerRecovery(prefix:string){
 const requests:PendingLedgerAction[]=[];
 const damaged:DamagedLedgerAction[]=[];
 for (const key of coinkStorage.keys()) {
  if(!key?.startsWith(prefix))continue;
  const raw=coinkStorage.getItem(key);
  if(raw===null)continue;
  try{
   if(!raw||raw.length>100000)throw new Error('invalid');
   const value=pendingSchema.parse(JSON.parse(raw));
   if(key!==prefix+value.id)throw new Error('invalid');
   requests.push(value);
  }catch{damaged.push({key,raw})}
 }
 return{requests:requests.sort((a,b)=>a.createdAt-b.createdAt||a.id.localeCompare(b.id)),damaged};
}
export function readLedgerActions(prefix:string):PendingLedgerAction[]{
 const result=readLedgerRecovery(prefix);
 if(result.damaged.length)throw new Error('本机成交恢复记录已损坏，请先在台账上方导出原文并核对。');
 return result.requests;
}
export function saveLedgerAction(prefix:string,value:unknown){
 const request=pendingSchema.parse(value),key=prefix+request.id,raw=JSON.stringify(request);
 const previous=coinkStorage.getItem(key);
 if(previous!==null){
  let same=false;try{same=JSON.stringify(pendingSchema.parse(JSON.parse(previous)))===raw}catch{/* Preserve damaged originals. */}
  if(!same)throw new Error('不能覆盖待核对的成交记录，请先核对原请求。');
 }
 coinkStorage.setItem(key,raw);
 if(coinkStorage.getItem(key)!==raw)throw new Error('浏览器未保存成交恢复记录，本次未提交，请保留表单并恢复浏览器存储后重试。');
 window.dispatchEvent(new Event(ledgerRecoveryEvent));
 return request;
}
export function clearLedgerAction(prefix:string,id:string,expected?:PendingLedgerAction){
 const key=prefix+z.string().uuid().parse(id),raw=coinkStorage.getItem(key);
 if(expected&&raw!==null){
  let same=false;try{same=JSON.stringify(pendingSchema.parse(JSON.parse(raw)))===JSON.stringify(pendingSchema.parse(expected))}catch{/* Never discard an unrecognized record. */}
  if(!same)throw new Error('本机成交恢复记录已变化，请重新读取后核对。');
 }
 coinkStorage.removeItem(key);
 if(coinkStorage.getItem(key)!==null)throw new Error('浏览器未清除成交恢复记录，请恢复浏览器存储后继续核对。');
 window.dispatchEvent(new Event(ledgerRecoveryEvent));
}
export function clearDamagedLedgerAction(prefix:string,record:DamagedLedgerAction){
 const current=readLedgerRecovery(prefix).damaged.find(row=>row.key===record.key);
 if(!current||current.raw!==record.raw)throw new Error('本机成交恢复记录已变化，请重新读取后核对。');
 coinkStorage.removeItem(record.key);
 if(coinkStorage.getItem(record.key)!==null)throw new Error('浏览器未清除成交恢复记录。');
 window.dispatchEvent(new Event(ledgerRecoveryEvent));
}
export const ledgerActionPath=(request:PendingLedgerAction)=>request.kind==='open'?`/plans/${request.target.id}/open-position`:request.kind==='close'?`/positions/${request.target.id}/close`:`/journal/${request.target.id}/reverse-close`;
export function verifyLedgerActionResult(request:PendingLedgerAction,result:unknown){
 verifyLedgerResponse(request,result);
}
export async function confirmLedgerAction(prefix:string,request:PendingLedgerAction){
 saveLedgerAction(prefix,request);
 const result=await send(ledgerActionPath(request),request.body);
 verifyLedgerActionResult(request,result);
 clearLedgerAction(prefix,request.id,request);
}
