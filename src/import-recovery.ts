import { coinkStorage } from './storage';
import {z} from 'zod';
import type {LedgerImportKind,LedgerImportRow} from '../shared/ledger-csv';

const row=z.object({symbol:z.string().max(30),direction:z.enum(['long','short']),entry:z.number().finite().positive(),quantity:z.number().finite().positive(),notes:z.string().max(10000),id:z.string().uuid().optional(),leverage:z.number().min(1).max(125).optional(),entryFees:z.number().finite().nonnegative().optional(),openedAt:z.number().int().positive().optional(),exit:z.number().finite().positive().optional(),fees:z.number().finite().nonnegative().optional(),createdAt:z.number().int().positive().optional(),tags:z.array(z.string().max(50)).max(20).optional()}).strict();
const pendingSchema=z.object({requestId:z.string().uuid(),kind:z.enum(['positions','journal']),filename:z.string().max(250),rows:z.array(row).min(1).max(200),createdAt:z.number().int().positive()}).strict();
export type PendingLedgerImport={requestId:string;kind:LedgerImportKind;filename:string;rows:LedgerImportRow[];createdAt:number};
export type DamagedLedgerImport={key:string;raw:string};

export function readLedgerImportRecovery(prefix:string,kind:LedgerImportKind){
 const records:PendingLedgerImport[]=[];
 const damaged:DamagedLedgerImport[]=[];
 for (const key of coinkStorage.keys()) {
  if(!key?.startsWith(prefix))continue;
  const raw=coinkStorage.getItem(key);
  if(raw===null)continue;
  try{
   if(!raw||raw.length>2_200_000)throw new Error('invalid');
   const parsed=pendingSchema.parse(JSON.parse(raw));
   if(parsed.kind!==kind||key!==prefix+parsed.requestId)throw new Error('invalid');
   records.push(parsed);
  }catch{damaged.push({key,raw})}
 }
 return{records:records.sort((a,b)=>a.createdAt-b.createdAt||a.requestId.localeCompare(b.requestId)),damaged};
}
export function readLedgerImport(prefix:string,kind:LedgerImportKind):PendingLedgerImport|null{
 const result=readLedgerImportRecovery(prefix,kind);
 if(result.damaged.length)throw new Error('本机导入恢复记录损坏，请先导出原文并核对台账。');
 return result.records[0]??null;
}
export function saveLedgerImport(prefix:string,request:PendingLedgerImport){
 const parsed=pendingSchema.parse(request),key=prefix+parsed.requestId,raw=JSON.stringify(parsed),prior=coinkStorage.getItem(key);
 if(prior!==null){let same=false;try{same=JSON.stringify(pendingSchema.parse(JSON.parse(prior)))===raw}catch{/* Preserve unrecognized originals. */}if(!same)throw new Error('不能覆盖待核对的导入，请先确认原批次。')}
 coinkStorage.setItem(key,raw);
 if(coinkStorage.getItem(key)!==raw)throw new Error('浏览器未保存导入恢复记录，本次未提交，请恢复浏览器存储后重试。');
 return parsed;
}
export function clearLedgerImport(prefix:string,requestId:string,expected?:PendingLedgerImport){
 const key=prefix+z.string().uuid().parse(requestId),raw=coinkStorage.getItem(key);
 if(expected&&raw!==null){let same=false;try{same=JSON.stringify(pendingSchema.parse(JSON.parse(raw)))===JSON.stringify(pendingSchema.parse(expected))}catch{/* Keep a changed original. */}if(!same)throw new Error('本机导入恢复记录已变化，请重新读取并核对。')}
 coinkStorage.removeItem(key);
 if(coinkStorage.getItem(key)!==null)throw new Error('浏览器未清除导入恢复记录，请恢复浏览器存储后继续核对。');
}
export function clearDamagedLedgerImport(prefix:string,kind:LedgerImportKind,record:DamagedLedgerImport){
 const current=readLedgerImportRecovery(prefix,kind).damaged.find(row=>row.key===record.key);
 if(!current||current.raw!==record.raw)throw new Error('本机导入恢复记录已变化，请重新读取并核对。');
 coinkStorage.removeItem(record.key);
 if(coinkStorage.getItem(record.key)!==null)throw new Error('浏览器未清除导入恢复记录。');
}
