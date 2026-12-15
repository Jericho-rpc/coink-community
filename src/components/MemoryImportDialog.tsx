import { useEffect, useRef, useState } from 'react';
import { ApiError, send, download, date } from '../api';
import { storageScopeVersion } from '../storage';
import { MEMORY_IMPORT_MAX_BYTES, MEMORY_IMPORT_MAX_ENTRIES, memoryImportCommitSchema, importChoices, validateImportChoices,
 type MemoryImportDocument, type MemoryImportPreview, type MemoryImportChoice, type MemoryImportResult } from '../../shared/memory-import';
import { readMemoryImportFile, readVerifiedMemoryImportPreview, readMemoryImportPending, prepareMemoryImportPending, saveMemoryImportPending, clearMemoryImportPending, readMemoryImportReceipt, importFingerprint, type MemoryImportPending } from '../memory-import-recovery';
import {memoryEntryNames,type MemoryEntry} from '../../shared/memory';
import { Field, Modal, Spinner } from './UI';
import { useLanguage, useText } from '../language';
import './MemoryImportDialog.css';
import MemoryProvenance from './MemoryProvenance';
import MemoryLifetime from './MemoryLifetime';
import { memoryEntryExpired, memoryEntryLifecycle } from '../../shared/memory-lifecycle';
import { planMemoryPriorityImport, importPrioritySummary, type MemoryImportPriorityOutcome } from '../../shared/memory-import-priority';
const namesZh={new:'新增',duplicate:'与已保存笔记重复','duplicate-file':'备份内重复',conflict:'与已保存笔记冲突','source-conflict':'备份内同名冲突',deleted:'此编号曾被删除'};
const namesEn:typeof namesZh={new:'New',duplicate:'Already saved','duplicate-file':'Duplicate in backup',conflict:'Conflict with saved note','source-conflict':'Matching title in backup',deleted:'Previously deleted ID'};
const prefsZh={preferredSetups:'偏好策略',preferredIntervals:'常用周期',riskLimits:'风险限制',entryRules:'入场规则',exitRules:'离场规则',avoidConditions:'避免条件',maxOpenPositions:'最多持仓数',notes:'其他说明',executionPolicy:'结构化研究与风险政策'};
const prefsEn:typeof prefsZh={preferredSetups:'Setups',preferredIntervals:'Intervals',riskLimits:'Risk limits',entryRules:'Entry rules',exitRules:'Exit rules',avoidConditions:'Conditions to avoid',maxOpenPositions:'Maximum positions',notes:'Other notes',executionPolicy:'Research and risk policy'};
const message=(e:unknown)=>e instanceof Error?e.message:'导入未完成';
const out=(name:string,value:unknown)=>download(name,JSON.stringify(value,null,2),'application/json');
export default function MemoryImportDialog({onClose,onSaved}:{onClose:()=>void;onSaved:()=>void}){
 const t=useText(),english=useLanguage()==='en';
 const names=english?namesEn:namesZh,prefNames=english?prefsEn:prefsZh;
 const actions={add:t('新增','Add'),copy:t('另存副本','Save a copy'),replace:t('替换','Replace'),skip:t('保留现有，跳过此条','Skip and keep existing')};
 const [document,setDocument]=useState<MemoryImportDocument|null>(null),[filename,setFilename]=useState(''),[preview,setPreview]=useState<MemoryImportPreview|null>(null);
 const [choices,setChoices]=useState<MemoryImportChoice[]>([]),[preferencesMode,setPreferencesMode]=useState<'keep'|'replace'>('keep'),[confirmed,setConfirmed]=useState(false);
 const [receipt,setReceipt]=useState<MemoryImportResult|null>(null);
 const [busy,setBusy]=useState(false),[error,setError]=useState(''),[notice,setNotice]=useState(''),[pending,setPending]=useState<MemoryImportPending|null>(null),[damaged,setDamaged]=useState(false),[storageError,setStorageError]=useState(false),[removeDamaged,setRemoveDamaged]=useState(false),[done,setDone]=useState(false);
 const raw=useRef<string|null>(null),scope=useRef(storageScopeVersion()),mounted=useRef(true),epoch=useRef(0),pendingRef=useRef<MemoryImportPending|null>(null);
 const reviewDraft=useRef<{choices:MemoryImportChoice[];preferencesMode:'keep'|'replace'}|null>(null);
 const importRequestId=useRef(crypto.randomUUID());
 const current=()=>mounted.current&&scope.current===storageScopeVersion();
 useEffect(()=>{mounted.current=true;try{const saved=readMemoryImportPending();raw.current=saved.raw;setDamaged(saved.damaged);setPending(saved.pending);pendingRef.current=saved.pending;if(saved.pending){setDocument(saved.pending.request.document);setNotice(t('检测到待核对导入，选择已冻结。请重试原请求核对；即使服务器已保存，也不会重复新增。','Unconfirmed import. Choices are locked. Retry the original request to verify it without adding duplicates.'));}}
 catch(cause){setStorageError(true);setError(message(cause));}return()=>{mounted.current=false;epoch.current++;};},[]);
 useEffect(()=>{if(!busy)return;const guard=(event:BeforeUnloadEvent)=>{event.preventDefault();event.returnValue='';};window.addEventListener('beforeunload',guard);return()=>window.removeEventListener('beforeunload',guard);},[busy]);
 const clearPending=()=>{clearMemoryImportPending(raw.current);raw.current=null;pendingRef.current=null;setPending(null);};
 const getPreview=async(doc:MemoryImportDocument,preserve=true)=>{
   if(!current()||pendingRef.current)return;const request=++epoch.current,draft=preserve?(reviewDraft.current??{choices,preferencesMode}):null;setBusy(true);setError('');setNotice('');setDone(false);setReceipt(null);setPreview(null);setConfirmed(false);
   try{const result=await readVerifiedMemoryImportPreview(await send('/memory/imports/preview',{document:doc}),doc);if(current()&&request===epoch.current){
    let retained=0;const targets=new Set<string>(),next=importChoices(result).map((fallback,index)=>{const previous=draft?.choices.find(c=>c.id===fallback.id);if(!previous)return fallback;
     try{validateImportChoices([result.rows[index]],[previous]);if(previous.action==='replace'&&targets.has(previous.targetId!))return fallback;if(previous.action==='replace')targets.add(previous.targetId!);retained++;return previous;}catch{return fallback;}});
    importRequestId.current=crypto.randomUUID();setPreview(result);setChoices(next);setPreferencesMode(draft?.preferencesMode==='replace'&&doc.preferencesConfirmed?'replace':'keep');reviewDraft.current=null;
    if(draft?.choices.length)setNotice(t(`已保留 ${retained} 条仍适用的原选择；其余按新差异恢复默认。请重新审阅全部差异并勾选确认，尚未保存。`,`Kept ${retained} valid choices. Other choices reset. Review and confirm again. Nothing saved yet.`));
   }}
   catch(cause){if(current()&&request===epoch.current)setError(message(cause));}finally{if(current()&&request===epoch.current)setBusy(false);}
 };
 const chooseFile=async(file?:File)=>{
  if(!file||busy||pendingRef.current)return;const request=++epoch.current;reviewDraft.current=null;setReceipt(null);setPreview(null);setDocument(null);setError('');setNotice('');setDone(false);setConfirmed(false);setFilename(file.name);
  try{if(file.size>MEMORY_IMPORT_MAX_BYTES)throw Error(t('文件超过4MiB上限，请拆分后导入；没有上传任何内容','File exceeds 4 MiB. Split the backup first. Nothing uploaded.'));
   let text:string;try{text=new TextDecoder('utf-8',{fatal:true}).decode(await file.arrayBuffer()).replace(/^\uFEFF/,'');}catch{throw Error(t('文件不是有效 UTF-8 文本，没有上传或导入任何内容。请使用原始 JSON 备份。','Invalid UTF-8. Choose the original JSON backup. Nothing uploaded or imported.'));}const doc=readMemoryImportFile(text);
   if(!current()||request!==epoch.current)return;setDocument(doc);await getPreview(doc,false);
  }catch(cause){if(current()&&request===epoch.current)setError(cause instanceof SyntaxError?t('文件不是有效JSON，没有导入任何内容','Invalid JSON. Nothing imported.'):message(cause));}
 };
 const submit=async()=>{
  if(busy||damaged||storageError||!current())return;setBusy(true);setError('');setNotice('');
  try{
   let saved=pendingRef.current;
   if(!saved){if(!document||!preview||!confirmed)throw Error(t('请预览并确认本次选择','Preview and confirm your choices.'));
    const request=memoryImportCommitSchema.parse({document,baseVersion:preview.baseVersion,requestId:importRequestId.current,choices:validateImportChoices(preview.rows,choices),preferencesMode,confirm:true});
    saved=await prepareMemoryImportPending(request,preview);if(!current())return;
    raw.current=saveMemoryImportPending(saved,raw.current);pendingRef.current=saved;setPending(saved);
   }
   if(await importFingerprint(saved.request)!==saved.fingerprint)throw Error(t('本机恢复请求校验不一致，请导出记录后核对','Recovery data mismatch. Export the record for review.'));if(!current())return;
   const result=await readMemoryImportReceipt(await send('/memory/imports',saved.request),saved);if(!current())return;
   const copies=result.outcomes?.filter(r=>r.action==='copy').length;
   const counts=result.result;
   setReceipt(result);setNotice(t(`导入已核对：新增 ${result.result.added} 条${copies===undefined?'':`（其中另存副本 ${copies} 条）`}、替换 ${result.result.replaced} 条、保留/跳过 ${result.result.skipped} 条；${result.result.preferencesChanged?'偏好已按确认覆盖':'原偏好保持不变'}。${result.prioritySummary?`替代决定新增 ${result.prioritySummary.added} 条、跳过 ${result.prioritySummary.skipped} 条。`:''}${result.replayed?'这是原请求的保存回执，不会重新应用；下方当前状态仅表示本次核对时的情况，之后的编辑和删除仍保留。':''}`,`Verified: ${counts.added} added${copies===undefined?'':` (${copies} copies)`}, ${counts.replaced} replaced, ${counts.skipped} skipped. Preferences ${counts.preferencesChanged?'replaced':'unchanged'}. ${result.prioritySummary?`Overrides: ${result.prioritySummary.added} added, ${result.prioritySummary.skipped} skipped. `:''}${result.replayed?'Original receipt. Later edits and deletions are preserved.':''}`));
   setDone(true);setPreview(null);setConfirmed(false);onSaved();
   try{clearPending();}catch(cause){setError(t('服务器已保存，但本机恢复记录未清除。','Saved, but the local recovery record remains. ')+message(cause));}
  }catch(cause){if(!current())return;
   const refused=cause instanceof ApiError&&([400,409,422].includes(cause.status)||cause.status===413&&['memory_storage_limit','memory_import_too_large','request_too_large'].includes(cause.data?.code??''));
   if(refused){try{if(pendingRef.current)reviewDraft.current={choices:pendingRef.current.request.choices,preferencesMode:pendingRef.current.request.preferencesMode};clearPending();setPreview(null);setConfirmed(false);}catch(clearError){setStorageError(true);setError(message(clearError));return;}}
   setError(message(cause)+(pendingRef.current?t(' 本次结果尚未核对，选择已冻结；请重试原请求。',' Choices are locked until verified. Retry the original request.'):''));
  }finally{if(current())setBusy(false);}
 };
 const change=(id:string,patch:Partial<MemoryImportChoice>)=>{setChoices(old=>old.map(c=>c.id===id?{id,action:patch.action??c.action,...(patch.targetId?{targetId:patch.targetId}:{})}:c));setConfirmed(false);};
 let selectionError='';if(preview)try{validateImportChoices(preview.rows,choices);}catch(cause){selectionError=message(cause);}
 const added=choices.filter(c=>c.action==='add'||c.action==='copy').length,replaced=choices.filter(c=>c.action==='replace').length;
 const totals=(plus:number,changes:number,skipped:number)=>[
  t('新增','Add')+' '+plus,t('替换','Replace')+' '+changes,t('跳过','Skip')+' '+skipped,
 ].join(' · ');
 const priorityRows=document&&preview?planMemoryPriorityImport(document,preview.rows,choices,preview.currentEntries,preview.currentPriorityDecisions??[],importRequestId.current,preview.priorityImportRequestIds):[],prioritySummary=importPrioritySummary(priorityRows);
 const duplicates=priorityRows.filter(row=>row.reason==='duplicate').length;
 return <Modal title={t('导入研究记忆','Import memory')} wide onClose={()=>{if(!busy)onClose();}}><div className="deep-form memory-import">
  <p>{t('预览会将备份发送到当前 Coink 服务，确认后才保存偏好和笔记。不会自动删除当前笔记，也不调用模型。','Preview sends the backup to the current Coink service. Preferences and notes are saved only after confirmation. No automatic deletion or model calls.')}</p>
  <p className="muted">{t(`Coink 记忆 JSON · 最多 ${MEMORY_IMPORT_MAX_ENTRIES} 条 · 文件上限 4 MiB`,`Coink memory JSON · Up to ${MEMORY_IMPORT_MAX_ENTRIES} entries · 4 MiB file limit`)}</p>
  <details className="form-hint"><summary>{t('备份内容、容量与有效期','Contents, storage and expiry')}</summary>
    <p>{t('支持 schema 1，不包含聊天、手绘、账户、密钥或未保存草稿。保存上限为 2 MiB，含回执。可跳过部分笔记，不会截断正文。','Schema 1 excludes chat, drawings, accounts, keys and drafts. Storage is limited to 2 MiB including receipts. You can skip notes. Their contents are never truncated.')}</p>
    <p>{t('导入不延长有效期。未设截止的市场观察从原记录起 24 小时有效，过期后仍保留，但不参与新分析。','Imports preserve expiry. Observations without an expiry are valid for 24 hours from the original entry. Expired notes are retained but not used for new analyses.')}</p>
    <p>{t('替代决定需回到个人记忆核对正文和适用范围，不恢复引用或交易授权。已撤销决定仍保持撤销。','Recheck imported overrides in Memory. They do not restore authorization to cite or trade. Revoked overrides remain revoked.')}</p>
  </details>
  {error&&<p className="negative" role="alert">{error}</p>}{storageError&&<p>{t('本机恢复存储暂不可用，已暂停发送新请求。请恢复浏览器存储权限或可用空间，关闭后重新打开此窗口核对原请求。','Local recovery unavailable. Allow storage or free up space, then reopen this window to check the original request.')}</p>}{notice&&<div className="deep-callout" role="status">{notice}</div>}
  {receipt&&<section aria-label={t('逐条导入结果','Import results')}><h3>{t('逐条保存结果','Saved notes')}</h3><p>{t('“保存时版本”是本次导入写入的版本；当前状态是本次响应核对时的状态，后续变化不会重新应用备份。','Saved versions reflect this import. Current versions reflect the last check. Later edits are preserved.')}</p>{receipt.outcomes?receipt.outcomes.map(row=><article className="memory-import-row" key={row.sourceId}><h3>{document?.entries.find(e=>e.id===row.sourceId)?.title??row.sourceId}</h3><p>{actions[row.action]}{t(' · 预览原因：',' · Preview: ')}{names[row.reason]}</p><p>{t('备份编号：','Backup ID: ')}{row.sourceId}</p>{row.targetId&&<p>{t('结果编号：','Result ID: ')}{row.targetId}{t(' · 保存时 v',' · Saved v')}{row.savedRevision}</p>}<p>{row.currentState==='unchanged'?t(`核对时仍为 v${row.currentRevision}`,`Still v${row.currentRevision}`):row.currentState==='edited'?t(`核对时已改为 v${row.currentRevision}，保留后续编辑`,`Edited to v${row.currentRevision}. Changes kept.`):row.currentState==='missing'?t('核对时笔记已删除或不存在，没有恢复正文','Note missing or deleted. Contents not restored.'):t('本次没有写入此条；现有记录保持不变','Skipped. Existing notes unchanged.')}</p></article>):<p>{t('这是早期版本的总数回执，没有逐条编号和当前状态信息；请结合已保存笔记核对，本次不会重新执行。','This older receipt has totals only. Check saved notes. The import will not run again.')}</p>}</section>}
  {receipt?.priorityOutcomes&&receipt.priorityOutcomes.length>0&&<section aria-label={t('替代决定导入结果','Imported overrides')}><h3>{t('替代决定保存结果','Override results')}</h3><p>{t('以下为本次保存或跳过时的绑定和状态；重试只读取原回执，不重新应用，也不撤销后续编辑。','Original bindings and status. Retrying reads the receipt without undoing later edits.')}</p><PriorityImportRows rows={receipt.priorityOutcomes} sources={document?.priorityDecisions}/></section>}
  {receipt&&!receipt.priorityOutcomes&&Boolean(document?.priorityDecisions?.length)&&<p>{t('此旧回执没有替代决定的逐条结果，不能据此认定关系范围已核对；请在个人记忆中查看已保存关系。','This older receipt lacks override details. Verify the saved relationships in Memory.')}</p>}
  {damaged&&<div className="deep-callout"><p>{t('本机导入恢复记录损坏，已暂停新导入，原文未覆盖。请先导出原文；移除本机记录不会撤销可能已提交的服务端操作。','Local recovery data is damaged. Imports paused. Export the original first. Removing it cannot undo server-side changes.')}</p><button className="button" onClick={()=>out('Coink-import-recovery-raw.json',{raw:raw.current})}>{t('导出损坏记录原文','Export original data')}</button><label className="deep-checkbox"><input type="checkbox" checked={removeDamaged} onChange={e=>setRemoveDamaged(e.target.checked)}/>{t('我已保留原文，并会核对已保存记忆','I kept a copy and will verify my saved notes')}</label><button className="button" disabled={!removeDamaged} onClick={()=>{try{clearPending();setDamaged(false);setError('');setRemoveDamaged(false);}catch(cause){setError(message(cause));}}}>{t('移除本机损坏记录','Remove damaged local record')}</button></div>}
  {!pending&&!damaged&&!storageError&&<label className="button csv-picker">{t('选择记忆备份 JSON','Choose JSON backup')}<input aria-label={t('选择记忆备份 JSON','Choose JSON backup')} type="file" accept=".json,application/json" disabled={busy} onChange={event=>{void chooseFile(event.target.files?.[0]);event.target.value='';}}/></label>}
  {filename&&<small>{t('已选文件：','Selected file: ')}{filename}</small>}
  {pending&&<div className="deep-callout"><b>{t('待核对请求 ','Pending request ')}{pending.request.requestId}</b><p>{totals(pending.expected.added,pending.expected.replaced,pending.expected.skipped)} · {pending.expected.preferencesChanged?t('覆盖已确认偏好','replace confirmed preferences'):t('保留当前偏好','keep current preferences')}{t('。恢复记录含备份正文，仅限本机当前浏览器和账户。','. Recovery data includes the backup and stays in this browser for this account.')}</p><button className="button" onClick={()=>out('Coink-import-request.json',pending)}>{t('导出本机导入恢复记录','Export recovery data')}</button></div>}
  {pending?.priorityOutcomes&&pending.priorityOutcomes.length>0&&<section aria-label={t('待核对替代决定','Pending overrides')}><h3>{t('已确认的替代决定范围','Confirmed override scope')}</h3><PriorityImportRows rows={pending.priorityOutcomes} sources={pending.request.document.priorityDecisions}/></section>}
  {pending&&!pending.priorityOutcomes&&Boolean(pending.request.document.priorityDecisions?.length)&&<p>{t('这是旧版恢复记录，未冻结替代决定的逐条预期；原请求可核对，但不能据此认定当时已核过关系范围。请结合已保存记忆中的关系核对。','Older recovery record. Check the original request and verify individual overrides in Memory.')}</p>}
  {document&&!pending&&!damaged&&<button className="button" disabled={busy||storageError} onClick={()=>void getPreview(document)}>{busy&&<Spinner/>}{preview?t('重新预览最新资料（保留可用选择）','Refresh preview and keep valid choices'):t('预览最新资料','Refresh preview')}</button>}
  {preview&&document&&!pending&&<>
   <div className="deep-callout">
    <b>{t('备份','Backup')} {document.entries.length} · {t('新增','New')} {preview.rows.filter(r=>r.status==='new').length} · {t('重复','Duplicates')} {preview.rows.filter(r=>r.status==='duplicate'||r.status==='duplicate-file').length} · {t('冲突','Conflicts')} {preview.rows.filter(r=>r.status==='conflict'||r.status==='source-conflict').length} · {t('曾删除','Deleted')} {preview.rows.filter(r=>r.status==='deleted').length}</b>
    <p>{t('当前用量','Storage')} {(preview.storage.usedBytes/1048576).toFixed(2)} / 2.00 MiB · {t('相同内容以首条为准。同名不一定冲突，请核对原文。','Identical entries use the first copy. Compare notes with matching titles.')}</p>
    <details className="form-hint"><summary>{t('版本和时间如何保留','Versions and timestamps')}</summary>
     {t('新增保留原时间和标签，版本从 v0 开始。副本使用新编号及导入时间。替换保留原编号和创建时间，更新编辑时间并升版。跳过不改动原笔记。','New notes keep their dates and tags, starting at v0. Copies get a new ID and import date. Replacements keep the ID and creation time, update the edit time and increment the version. Skips leave notes unchanged.')}
    </details>
   </div>
   <section><h3>{t('偏好恢复范围','Preferences')}</h3><p>{t('当前','Current')} · {preview.preferencesConfirmed?t('已确认','Confirmed'):t('未确认','Unconfirmed')} · v{preview.preferencesRevision} · {t('备份','Backup')} · {document.preferencesConfirmed?t('源用户曾确认','Confirmed by original user'):t('未确认，不可激活为政策','Unconfirmed; cannot be applied')}</p><p>{t('未保存的本机偏好不会合并，请先处理草稿。','Resolve unsaved preferences first. Local drafts are not merged.')}</p>
    <Field label={t('偏好处理方式','Import preferences')}><select value={preferencesMode} onChange={e=>{setPreferencesMode(e.target.value as 'keep'|'replace');setConfirmed(false);}}><option value="keep">{t('保留当前偏好（默认）','Keep current preferences (default)')}</option><option value="replace" disabled={!document.preferencesConfirmed}>{t('用备份覆盖全部偏好并确认为后续分析政策','Replace all preferences and apply to future analyses')}</option></select></Field>
    {!preview.preferencesDiffer?<p>{t('偏好内容相同。选择保留不会改变当前确认状态。','No preference changes. Keeping them preserves the confirmation status.')}</p>:Object.entries(prefNames).filter(([k])=>JSON.stringify(preview.currentPreferences[k as keyof typeof prefNames])!==JSON.stringify(document.preferences[k as keyof typeof prefNames])).map(([key,label])=><details key={key} className="memory-import-diff"><summary>{label}{t('有差异',' differs')}</summary><div><section><b>{t('当前已保存','Currently saved')}</b><pre>{JSON.stringify(preview.currentPreferences[key as keyof typeof prefNames],null,2)}</pre></section><section><b>{t('备份内容','Backup')}</b><pre>{JSON.stringify(document.preferences[key as keyof typeof prefNames],null,2)}</pre></section></div></details>)}
   </section>
   <section aria-label={t('逐条导入选择','Choose per note')}>{preview.rows.map((row,index)=>{const incoming=document.entries[index],choice=choices[index];return <article className="memory-import-row" key={row.id}><h3>{index+1}. {incoming.title}</h3><p>{names[row.status]} · {incoming.symbol||t('通用','All markets')}{row.relatedSourceId?t(' · 关联备份编号 ',' · Related backup ID ')+row.relatedSourceId:''}</p><Field label={t(`第${index+1}条处理方式`,`Action for note ${index+1}`)}><select value={choice.action} onChange={e=>change(row.id,{action:e.target.value as MemoryImportChoice['action'],...(e.target.value==='replace'?{targetId:row.targetIds[0]}:{})})}><option value="skip">{t('保留现有，跳过此条','Skip and keep existing')}</option>{row.status==='new'&&<option value="add">{t('新增此条','Add this note')}</option>}{row.status==='conflict'&&<option value="replace">{t('替换选定现有笔记','Replace selected note')}</option>}{['conflict','source-conflict','deleted'].includes(row.status)&&<option value="copy">{t('保留现有，另存此条为新副本','Keep existing and save a new copy')}</option>}</select></Field>
    {choice.action==='replace'&&<Field label={t(`第${index+1}条替换目标`,`Replace note ${index+1} with backup`)}><select value={choice.targetId} onChange={e=>change(row.id,{targetId:e.target.value})}>{row.targetIds.map(id=><option key={id} value={id}>{preview.currentEntries.find(e=>e.id===id)?.title} · {id}</option>)}</select></Field>}
    <details className="memory-import-diff"><summary>{t('审阅备份与现有原文','Compare backup and saved notes')}</summary><div><section><b>{t('备份内容','Backup')} · v{incoming.revision}</b><ImportEntry entry={incoming}/></section><section><b>{t('当前已保存','Currently saved')}</b>{row.targetIds.length?row.targetIds.map(id=><ImportEntry key={id} entry={preview.currentEntries.find(e=>e.id===id)!}/>):<p>{row.status==='deleted'?t('原笔记已删除，只有明确另存副本才会恢复正文。','Original deleted. Choose Save a copy to restore the text.'):t('没有直接匹配的已保存笔记。','No matching saved note.')}</p>}</section></div></details>
   </article>;})}</section>
   {priorityRows.length>0&&<section aria-label={t('替代决定恢复范围','Overrides')}><h3>{t('替代决定恢复范围','Overrides')}</h3><p>{t('新增','Added')} {prioritySummary.added} · {t('重复','Duplicates')} {duplicates} · {t('其他跳过','Other skips')} {prioritySummary.skipped-duplicates}</p>
    <p>{t('新增关系待核对，不恢复授权。重复项保留本地状态。缺少任一笔记时不恢复关系。','New overrides need review and restore no permissions. Duplicates keep their current status. Both notes must be present.')}</p><PriorityImportRows rows={priorityRows} sources={document.priorityDecisions}/></section>}
   {selectionError&&<p className="negative" role="alert">{selectionError}</p>}
   <label className="deep-checkbox"><input type="checkbox" checked={confirmed} disabled={Boolean(selectionError)} onChange={e=>setConfirmed(e.target.checked)}/><span>
    {t('已核对：','Reviewed: ')}{totals(added,replaced,choices.length-added-replaced)} · {preferencesMode==='replace'?t('覆盖全部偏好并确认为后续分析政策','replace and confirm all preferences for future analyses'):t('保留当前偏好','keep current preferences')}.
    {priorityRows.length>0&&<> {t('替代决定','Overrides')} · {t('新增待核对','Pending review')} {prioritySummary.added} · {t('跳过','Skipped')} {prioritySummary.skipped}. </>}
    {t('其余记录不变。',' Other saved notes are unchanged.')}
   </span></label>
  </>}
  <div className="deep-actions">{pending?<button className="button primary" disabled={busy||damaged||storageError} onClick={()=>void submit()}>{busy&&<Spinner/>}{t('重试原请求并核对','Retry and verify')}</button>:preview&&<button className="button primary" disabled={busy||!confirmed||Boolean(selectionError)||storageError} onClick={()=>void submit()}>{busy&&<Spinner/>}{t('确认并保存本次导入','Confirm import')}</button>}<button className="button" disabled={busy} onClick={onClose}>{done?t('完成','Done'):t('取消','Cancel')}</button></div>
 </div></Modal>;
}
function ImportEntry({entry}:{entry:MemoryEntry}){
 const t=useText();
 const kind={lesson:'Lesson',decision:'Decision',observation:'Observation'};
 return <div><p>{t(memoryEntryNames[entry.kind],kind[entry.kind])} · {entry.symbol||t('通用','All markets')} · v{entry.revision} · {entry.importance==='important'?t('重要','Important'):t('普通','Normal')} · {entry.status==='archived'?t('归档','Archived'):memoryEntryExpired(entry)?t('已过期','Expired'):t('有效','Active')}</p>
  <p>{t('规则主题：','Rule topic: ')}{entry.ruleTopic||t('未设置','None')}</p>
  <p>{t('记录','Recorded')} {date(entry.occurredAt)} · {t('创建','Created')} {date(entry.createdAt)} · {t('更新','Updated')} {date(entry.updatedAt)}</p>
  <MemoryLifetime value={memoryEntryLifecycle(entry)}/><MemoryProvenance value={entry.provenance}/><pre>{entry.body}</pre><p>{entry.tags.map(tag=>'#'+tag).join(' ')}</p></div>;
}
const priorityReasons:Record<MemoryImportPriorityOutcome['reason'],string>={new:'新增待核对历史关系',duplicate:'重复，保留已有关系','missing-entry':'跳过，关联笔记未恢复或不存在','same-entry':'跳过，两侧映射到同一笔记','identity-conflict':'跳过，源编号与本地关系冲突','copy-pending':'待选择副本编号'};
function PriorityImportRows({rows,sources}:{rows:readonly MemoryImportPriorityOutcome[];sources?:MemoryImportDocument['priorityDecisions']}){
 const t=useText(),general=t('通用','All markets');
 const reasons:typeof priorityReasons={new:'New · review required',duplicate:'Duplicate · kept saved override','missing-entry':'Skipped · missing note','same-entry':'Skipped · both refer to one note','identity-conflict':'Skipped · override ID conflict','copy-pending':'Choose a copy ID'};
 const ref=(note?:{id:string;revision:number}|null)=>note?note.id+' · v'+note.revision:t('未绑定','Unlinked');
 return <>{rows.map(row=>{const source=sources?.find(source=>source.id===row.sourceId);return <article className="memory-import-row" key={row.sourceId}>
  <h4>{t(priorityReasons[row.reason],reasons[row.reason])}</h4><p>{t('源关系编号：','Source ID: ')}{row.sourceId}</p>
  {source&&<details><summary>{t('审阅备份关系原文','Compare original override')}</summary>
   <p>{t('源替代方：','Original priority: ')}{ref(source.winner)}<br/>{t('源被替代方：','Superseded: ')}{ref(source.loser)}</p>
   <p>{source.scope||general} · {date(source.confirmedAt)} · {source.revokedAt?t('已撤销','Revoked'):source.status==='confirmed'?t('源用户曾确认','Confirmed by original user'):t('待核对','Needs review')}</p><pre>{source.reason}</pre></details>}
  <p>{t('本次适用范围：','Scope: ')}{row.scope||general} · {row.revokedAt?t('已撤销 ','Revoked ')+date(row.revokedAt):row.status==='confirmed'?t('保留本地已确认状态','Local confirmation kept'):row.status==='needs-review'?t('待重新核对，未恢复授权','Review required. No permissions restored.'):t('本次不保存','Not saved')}</p>
  <p>{t('本次替代方：','New priority: ')}{ref(row.winner)}<br/>{t('被替代方：','Superseded: ')}{ref(row.loser)}</p>{row.targetId&&<p>{t('本地关系编号：','Local ID: ')}{row.targetId}</p>}
 </article>;})}</>;
}
