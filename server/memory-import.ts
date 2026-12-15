import { createHash } from 'node:crypto';
import { Buffer } from 'node:buffer';
import { z } from 'zod';
import { MEMORY_IMPORT_MAX_BYTES, memoryImportCommitSchema, memoryImportDocumentSchema, memoryImportContent, memoryImportTitleKey, validateImportChoices, memoryImportOutcomeSchema,
  type MemoryImportDocument, type MemoryImportPreview, type MemoryImportResult, type MemoryImportRow } from '../shared/memory-import.ts';
import type { MemoryEntry } from '../shared/memory.ts';
import type { ResearchPreferences } from '../shared/preferences.ts';
import type { MemoryPriorityDecision } from '../shared/memory-priority.ts';
import { memoryImportPriorityOutcomeSchema, memoryImportPrioritySummarySchema, planMemoryPriorityImport, importPrioritySummary } from '../shared/memory-import-priority.ts';

const sha = (s: string) => createHash('sha256').update(s).digest('hex');
const uuidFrom = (text: string) => { const h = sha(text); return `${h.slice(0,8)}-${h.slice(8,12)}-5${h.slice(13,16)}-a${h.slice(17,20)}-${h.slice(20,32)}`; };
const localId = (id: string) => z.string().uuid().safeParse(id).success ? id : uuidFrom('coink-import-source:'+id);
export const memoryImportReceiptSchema = z.object({ id: z.string().uuid(), fingerprint: z.string().regex(/^[a-f0-9]{64}$/),
  result: z.object({ added: z.number().int().nonnegative(), replaced: z.number().int().nonnegative(), skipped: z.number().int().nonnegative(), preferencesChanged: z.boolean() }).strict(),
  outcomes:z.array(memoryImportOutcomeSchema).max(1000).optional(), priorityOutcomes:z.array(memoryImportPriorityOutcomeSchema).max(1000).optional(), prioritySummary:memoryImportPrioritySummarySchema.optional() }).strict();
export type MemoryImportState = { preferences: ResearchPreferences; preferencesConfirmed: boolean; preferencesRevision: number; entries: MemoryEntry[];
  priorityDecisions?: MemoryPriorityDecision[];
  entryRequests?: { id: string; fingerprint: string }[]; importRequests?: z.infer<typeof memoryImportReceiptSchema>[] };
export class MemoryImportError extends Error {
  constructor(public status: number, public code: string, message: string) { super(message); }
}
const versionOf = (data: MemoryImportState, scope: string, document: MemoryImportDocument) => sha(JSON.stringify([scope,data,document]));
function outcomeStates(outcomes:z.infer<typeof memoryImportOutcomeSchema>[]|undefined,entries:MemoryEntry[]){
 return outcomes?.map(row=>{const current=row.targetId?entries.find(e=>e.id===row.targetId):undefined;return {...row,currentState:row.action==='skip'?'not-written' as const:!current?'missing' as const:current.revision===row.savedRevision?'unchanged' as const:'edited' as const,currentRevision:current?.revision??null};});
}
export function parseMemoryImport(value: unknown): MemoryImportDocument {
  if (Buffer.byteLength(JSON.stringify(value) ?? '', 'utf8') > MEMORY_IMPORT_MAX_BYTES) throw new MemoryImportError(413, 'memory_import_too_large', '记忆备份超过4MiB导入上限，请拆分文件；没有导入任何内容');
  return memoryImportDocumentSchema.parse(value);
}
export function previewMemoryImport(data: MemoryImportState, document: MemoryImportDocument, usedBytes: number, scope: string): MemoryImportPreview {
  const ids = new Map(data.entries.map(e => [e.id, e])), receipts = new Set(data.entryRequests?.map(r => r.id)), content = new Map<string,string[]>(), titles = new Map<string,string[]>();
  for (const e of data.entries) { const c=memoryImportContent(e),t=memoryImportTitleKey(e); content.set(c,[...content.get(c)??[],e.id]); titles.set(t,[...titles.get(t)??[],e.id]); }
  const seenContent = new Map<string,string>(),seenTitle = new Map<string,string>(),seenIds = new Map<string,string>(),rows: MemoryImportRow[]=[];
  for (const e of document.entries) {
    const c=memoryImportContent(e),t=memoryImportTitleKey(e),current=ids.get(e.id)??ids.get(localId(e.id));
    let row: MemoryImportRow;
    if (seenContent.has(c)) row={id:e.id,status:'duplicate-file',defaultAction:'skip',targetIds:[],relatedSourceId:seenContent.get(c)};
    else if (current) row={id:e.id,status:memoryImportContent(current)===c?'duplicate':'conflict',defaultAction:'skip',targetIds:[current.id]};
    else if (content.has(c)) row={id:e.id,status:'duplicate',defaultAction:'skip',targetIds:content.get(c)!};
    else if (receipts.has(localId(e.id))) row={id:e.id,status:'deleted',defaultAction:'skip',targetIds:[]};
    else if (titles.has(t)) row={id:e.id,status:'conflict',defaultAction:'skip',targetIds:titles.get(t)!};
    else if (seenTitle.has(t)||seenIds.has(localId(e.id))) row={id:e.id,status:'source-conflict',defaultAction:'skip',targetIds:[],relatedSourceId:seenTitle.get(t)??seenIds.get(localId(e.id))};
    else row={id:e.id,status:'new',defaultAction:'add',targetIds:[]};
    rows.push(row); if(!seenContent.has(c))seenContent.set(c,e.id); if(!seenTitle.has(t))seenTitle.set(t,e.id);seenIds.set(localId(e.id),e.id);
  }
  const targetIds=new Set(rows.flatMap(r=>r.targetIds));
  for (const relation of document.priorityDecisions ?? []) for (const ref of [relation.winner, relation.loser]) { targetIds.add(ref.id); targetIds.add(localId(ref.id)); }
  const currentEntries=data.entries.filter(e=>targetIds.has(e.id)),currentPriorityDecisions=data.priorityDecisions??[],priorityImportRequestIds=(data.importRequests??[]).map(row=>row.id);
  const priorityRows=planMemoryPriorityImport(document,rows,rows.map(row=>({id:row.id,action:row.defaultAction})),currentEntries,currentPriorityDecisions,undefined,priorityImportRequestIds);
  return {baseVersion:versionOf(data,scope,document),documentHash:sha(JSON.stringify(document)),rows,currentEntries,currentPriorityDecisions,priorityImportRequestIds,priorityRows,currentPreferences:data.preferences,
    preferencesConfirmed:data.preferencesConfirmed,preferencesRevision:data.preferencesRevision,preferencesDiffer:JSON.stringify(data.preferences)!==JSON.stringify(document.preferences),
    sourcePreferencesConfirmed:document.preferencesConfirmed,storage:{usedBytes,limitBytes:2097152}};
}
export function applyMemoryImport(data: MemoryImportState, value: unknown, usedBytes: number, scope: string): {candidate:MemoryImportState;response:MemoryImportResult;replayed:boolean} {
  // Check size before schema parsing and normalizing a potentially large input.
  const raw=z.object({document:z.unknown()}).parse(value); parseMemoryImport(raw.document);
  const input=memoryImportCommitSchema.parse(value),fingerprint=sha(JSON.stringify(input)),previous=data.importRequests?.find(r=>r.id===input.requestId);
  if(previous){if(previous.fingerprint!==fingerprint)throw new MemoryImportError(409,'memory_import_request_conflict','此请求编号已用于另一份导入，请核对原请求');
    return {candidate:data,replayed:true,response:{ok:true,requestId:input.requestId,fingerprint,replayed:true,result:previous.result,...(previous.outcomes?{outcomes:outcomeStates(previous.outcomes,data.entries)}:{}),...(previous.priorityOutcomes?{priorityOutcomes:previous.priorityOutcomes,prioritySummary:previous.prioritySummary}:{})}};}
  if(versionOf(data,scope,input.document)!==input.baseVersion)throw new MemoryImportError(409,'memory_import_stale','已保存记忆、账户或备份在预览后发生变化；没有覆盖任何记录，请重新预览并确认');
  if(input.preferencesMode==='replace'&&!input.document.preferencesConfirmed)throw new MemoryImportError(400,'memory_import_unconfirmed_preferences','备份中的偏好尚未确认，不能作为已确认政策导入；可保留当前偏好，仅导入笔记');
  const preview=previewMemoryImport(data,input.document,usedBytes,scope);let choices;
  try{choices=validateImportChoices(preview.rows,input.choices);}catch(error){throw new MemoryImportError(400,'memory_import_choices',error instanceof Error?error.message:'导入选择无效');}
  const now=Math.floor(Date.now()/1000),incoming=new Map(input.document.entries.map(e=>[e.id,e])),entries=[...data.entries],entryRequests=[...data.entryRequests??[]],outcomes:z.infer<typeof memoryImportOutcomeSchema>[]=[];
  for(const choice of choices){
    const reason=preview.rows.find(row=>row.id===choice.id)!.status;
    if(choice.action==='skip'){outcomes.push({sourceId:choice.id,action:choice.action,reason,targetId:null,savedRevision:null});continue;}
    const source=incoming.get(choice.id)!;
    if(choice.action==='replace'){
      const index=entries.findIndex(e=>e.id===choice.targetId),current=entries[index];
      if(!current||current.revision>=Number.MAX_SAFE_INTEGER-1)throw new MemoryImportError(409,'memory_import_revision','笔记版本不可继续递增，请重新核对');
      entries[index]={...source,id:current.id,createdAt:current.createdAt,updatedAt:Math.max(now,current.updatedAt),revision:current.revision+1};
      outcomes.push({sourceId:choice.id,action:choice.action,reason,targetId:current.id,savedRevision:current.revision+1});
    }else{
      const id=choice.action==='copy'?uuidFrom('coink-import-copy:'+input.requestId+':'+source.id):localId(source.id);
      if(entries.some(e=>e.id===id)||entryRequests.some(r=>r.id===id))throw new MemoryImportError(409,'memory_import_id_conflict','导入编号已存在或已删除，请重新预览');
      // Restoring a new note preserves its source editing time. An explicit
      // copy is a new local operation; neither imports source revision authority.
      entries.push({...source,id,revision:0,updatedAt:choice.action==='add'?source.updatedAt:Math.max(now,source.updatedAt)});
      entryRequests.push({id,fingerprint:sha(JSON.stringify(source))});
      outcomes.push({sourceId:choice.id,action:choice.action,reason,targetId:id,savedRevision:0});
    }
  }
  const preferencesChanged=input.preferencesMode==='replace'&&(preview.preferencesDiffer||!data.preferencesConfirmed);
  if(preferencesChanged&&data.preferencesRevision>=Number.MAX_SAFE_INTEGER-1)throw new MemoryImportError(409,'memory_import_revision','偏好版本不可继续递增');
  const result={added:choices.filter(c=>c.action==='add'||c.action==='copy').length,replaced:choices.filter(c=>c.action==='replace').length,skipped:choices.filter(c=>c.action==='skip').length,preferencesChanged};
  const priorityDecisions = [...data.priorityDecisions ?? []];
  const priorityOutcomes=planMemoryPriorityImport(input.document,preview.rows,choices,preview.currentEntries,data.priorityDecisions??[],input.requestId,preview.priorityImportRequestIds),prioritySummary=importPrioritySummary(priorityOutcomes);
  for(const row of priorityOutcomes) if(row.action==='add') {
    const source=input.document.priorityDecisions!.find(source=>source.id===row.sourceId)!;
    priorityDecisions.push({...source,id:row.targetId!,winner:row.winner!,loser:row.loser!,status:'needs-review'});
  }
  const candidate={...data,entries,entryRequests,priorityDecisions,...(preferencesChanged?{preferences:input.document.preferences,preferencesConfirmed:true,preferencesRevision:data.preferencesRevision+1}:{}),
    importRequests:[...data.importRequests??[],{id:input.requestId,fingerprint,result,outcomes,priorityOutcomes,prioritySummary}]};
  return {candidate,response:{ok:true,requestId:input.requestId,fingerprint,replayed:false,result,outcomes:outcomeStates(outcomes,entries),priorityOutcomes,prioritySummary},replayed:false};
}
