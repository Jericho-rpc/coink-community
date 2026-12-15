import { z } from 'zod';
import { memoryImportCommitSchema, memoryImportDocumentSchema, memoryImportResultSchema, memoryImportOutcomeSchema, readMemoryImportPreview, type MemoryImportCommit, type MemoryImportPreview, type MemoryImportDocument } from '../shared/memory-import';
import { getScopedItem, setScopedItem, removeScopedItem } from './storage';
import { memoryImportPriorityOutcomeSchema, planMemoryPriorityImport, importPrioritySummary } from '../shared/memory-import-priority';
const key='coink:memory-import-pending';
export const memoryImportPendingSchema=z.object({schema:z.literal(1),request:memoryImportCommitSchema,expected:memoryImportResultSchema.shape.result,fingerprint:z.string().regex(/^[a-f0-9]{64}$/),outcomes:z.array(memoryImportOutcomeSchema).optional(),priorityOutcomes:z.array(memoryImportPriorityOutcomeSchema).max(1000).optional()}).strict();
export type MemoryImportPending=z.infer<typeof memoryImportPendingSchema>;
export function readMemoryImportFile(text:string):MemoryImportDocument {
 let value:unknown;try{value=JSON.parse(text);}catch{throw Error('文件不是有效 JSON，没有导入任何内容。请使用 Coink 导出的（支持旧版）记忆备份。');}
 const result=memoryImportDocumentSchema.safeParse(value);if(result.success)return result.data;
 const labels:Record<string,string>={product:'产品标记',schema:'备份格式版本',exportedAt:'导出时间',preferences:'偏好',preferencesConfirmed:'偏好确认状态',entries:'笔记',id:'编号',kind:'类型',title:'标题',body:'正文',symbol:'交易对',tags:'标签',occurredAt:'记录时间',createdAt:'创建时间',updatedAt:'更新时间',revision:'版本',importance:'重要程度',status:'状态',validUntil:'有效期',executionPolicy:'研究与风险政策',provenance:'来源与认识状态',assertion:'认识状态',source:'原来源',verification:'验证依据'};
 const problems=result.error.issues.slice(0,3).map(issue=>{
  const place=issue.path.map((part,i)=>typeof part==='number'&&issue.path[i-1]==='entries'?`第 ${part+1} 条`:labels[String(part)]??String(part)).join(' · ');
  const reason=issue.code==='custom'?issue.message:issue.code==='unrecognized_keys'?'含有当前版本不支持的字段':issue.code==='too_big'?'超过允许的数量或长度':issue.code==='too_small'?'缺少必填内容或内容过短':'格式或取值不受支持';
  return `${place||'备份'}：${reason}`;
 });
 throw Error('备份校验未通过，没有上传或导入任何内容。'+problems.join('；')+'。请核对备份格式，保留原文件后重试。');
}
export async function readVerifiedMemoryImportPreview(value:unknown,document:MemoryImportDocument):Promise<MemoryImportPreview>{
 const result=readMemoryImportPreview(value,document);
 const bytes=await crypto.subtle.digest('SHA-256',new TextEncoder().encode(JSON.stringify(memoryImportDocumentSchema.parse(document))));
 const hash=[...new Uint8Array(bytes)].map(v=>v.toString(16).padStart(2,'0')).join('');
 if(result.documentHash!==hash)throw Error('预览对应的备份内容不一致，没有发送保存请求。请重新预览。');
 return result;
}
export async function importFingerprint(request:MemoryImportCommit){
 const bytes=await crypto.subtle.digest('SHA-256',new TextEncoder().encode(JSON.stringify(memoryImportCommitSchema.parse(request))));
 return [...new Uint8Array(bytes)].map(v=>v.toString(16).padStart(2,'0')).join('');
}
export async function prepareMemoryImportPending(request:MemoryImportCommit,preview:MemoryImportPreview):Promise<MemoryImportPending>{
 const outcomes=await Promise.all(request.choices.map(async c=>({sourceId:c.id,action:c.action,reason:preview.rows.find(row=>row.id===c.id)!.status,targetId:await expectedImportTarget(c,request.requestId),savedRevision:c.action==='skip'?null:c.action==='replace'?preview.currentEntries.find(e=>e.id===c.targetId)!.revision+1:0})));
 const priorityOutcomes=planMemoryPriorityImport(request.document,preview.rows,request.choices,preview.currentEntries,preview.currentPriorityDecisions??[],request.requestId,preview.priorityImportRequestIds);
 return {schema:1,request,outcomes,...(request.document.priorityDecisions?.length?{priorityOutcomes}:{}),expected:{added:request.choices.filter(c=>c.action==='add'||c.action==='copy').length,replaced:request.choices.filter(c=>c.action==='replace').length,
 skipped:request.choices.filter(c=>c.action==='skip').length,preferencesChanged:request.preferencesMode==='replace'&&(preview.preferencesDiffer||!preview.preferencesConfirmed)},fingerprint:await importFingerprint(request)};
}
async function expectedImportTarget(choice:MemoryImportCommit['choices'][number],requestId:string){
 if(choice.action==='skip')return null;if(choice.action==='replace')return choice.targetId!;
 if(choice.action==='add'&&z.string().uuid().safeParse(choice.id).success)return choice.id;
 const source=choice.action==='copy'?'coink-import-copy:'+requestId+':'+choice.id:'coink-import-source:'+choice.id;
 const bytes=await crypto.subtle.digest('SHA-256',new TextEncoder().encode(source)),h=[...new Uint8Array(bytes)].map(v=>v.toString(16).padStart(2,'0')).join('');
 return `${h.slice(0,8)}-${h.slice(8,12)}-5${h.slice(13,16)}-a${h.slice(17,20)}-${h.slice(20,32)}`;
}
export function readMemoryImportPending(){
 const raw=getScopedItem(key);if(raw===null)return {raw,pending:null,damaged:false};
 try{if(raw.length>5*1024*1024)throw Error('oversize');return {raw,pending:memoryImportPendingSchema.parse(JSON.parse(raw)),damaged:false};}
 catch{return {raw,pending:null,damaged:true};}
}
export function saveMemoryImportPending(pending:MemoryImportPending,expectedRaw:string|null){
 if(getScopedItem(key)!==expectedRaw)throw Error('本机导入恢复记录已被另一页面修改，请关闭后重新打开核对');
 const raw=JSON.stringify(memoryImportPendingSchema.parse(pending));setScopedItem(key,raw);
 if(getScopedItem(key)!==raw)throw Error('浏览器未保存恢复记录，本次未发送导入请求；可导出选择后检查浏览器空间');return raw;
}
export function clearMemoryImportPending(expectedRaw:string|null){
 if(getScopedItem(key)!==expectedRaw)throw Error('本机导入恢复记录已变化，未清除原文；请重新打开核对');
 removeScopedItem(key);if(getScopedItem(key)!==null)throw Error('浏览器未清除恢复记录，请恢复存储后重试');
}
export async function readMemoryImportReceipt(value:unknown,pending:MemoryImportPending){
 const result=memoryImportResultSchema.parse(value);
 if(await importFingerprint(pending.request)!==pending.fingerprint||result.requestId!==pending.request.requestId||result.fingerprint!==pending.fingerprint
 ||JSON.stringify(result.result)!==JSON.stringify(pending.expected))throw Error('导入回执与原请求不一致，请保留恢复记录并重新核对');
 if(pending.outcomes&&!result.outcomes)throw Error('导入回执缺少逐条结果，请保留恢复记录并重新核对');
 if(pending.priorityOutcomes && (JSON.stringify(result.priorityOutcomes)!==JSON.stringify(pending.priorityOutcomes)
  ||JSON.stringify(result.prioritySummary)!==JSON.stringify(importPrioritySummary(pending.priorityOutcomes))))throw Error('替代决定回执与原确认范围不一致，请保留恢复记录并重新核对');
 if(result.outcomes){
  if(result.outcomes.length!==pending.request.choices.length||new Set(result.outcomes.map(r=>r.sourceId)).size!==result.outcomes.length)throw Error('导入回执的条目集合不一致，请重试原请求核对');
  for(const row of result.outcomes){const c=pending.request.choices.find(c=>c.id===row.sourceId),expected=pending.outcomes?.find(e=>e.sourceId===row.sourceId);
   if(!c||c.action!==row.action||row.targetId!==await expectedImportTarget(c,pending.request.requestId)
    ||(expected&&JSON.stringify({sourceId:row.sourceId,action:row.action,reason:row.reason,targetId:row.targetId,savedRevision:row.savedRevision})!==JSON.stringify(expected))
    ||row.action==='skip'&&(row.savedRevision!==null||row.currentRevision!==null||row.currentState!=='not-written')
    ||row.action!=='skip'&&(row.savedRevision===null||row.currentState==='not-written'||row.currentState==='missing'&&row.currentRevision!==null||row.currentState==='unchanged'&&row.currentRevision!==row.savedRevision||row.currentState==='edited'&&(row.currentRevision===null||row.currentRevision<=row.savedRevision)))throw Error('逐条导入结果与所选动作或版本不一致，请保留原请求核对');
  }
 }
 return result;
}
