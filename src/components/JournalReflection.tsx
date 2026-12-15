import {useEffect,useRef,useState} from 'react';
import {formatMarketEvidenceTime} from '../../shared/market-time';
import {Modal,Field,Spinner} from './UI';
import {api,send,download,money} from '../api';
import {readRecord} from '../record-responses';
import {readMemoryEntrySaved} from '../memory-responses';
import {getScopedItem,setScopedItem,removeScopedItem,storageScopeVersion} from '../storage';
import {journalReviewFields,journalReviewNames,journalReviewEnglish,journalLessonSource,journalLessonRequestSchema,journalLessonMemory,type JournalLessonSource,type JournalLessonRequest} from '../../shared/journal-review';
import {useLanguage,useText} from '../language';
import type {JournalEntry} from '../../shared/types';

export default function JournalReflection({item,onClose,onChanged,onSaved}:{item:JournalEntry;onClose:()=>void;onChanged:()=>void;onSaved:(message:string)=>void}){
 const t=useText(),english=useLanguage()==='en';
 const names=english?journalReviewEnglish:journalReviewNames;
 const labels={planAdherence:t('是否按计划','Plan'),evidenceQuality:t('证据质量','Evidence'),riskExecution:t('风险执行','Risk limits')};
 const key='coink:journal-lesson:'+item.id;
 const [recovered]=useState(()=>{let raw:string|null=null;try{raw=getScopedItem(key);const request=raw===null?null:journalLessonRequestSchema.parse(JSON.parse(raw));if(request&&request.source.id!==item.id)throw Error('source mismatch');return {raw,request,error:''};}catch{return {raw,request:null,error:t('本机草稿损坏或存储不可用。原文保留，请导出后核对个人记忆。','Draft or storage unavailable. Export the preserved draft and check Memory.')};}});
 const [englishDraft,setEnglishDraft]=useState(recovered.request?.lessonLanguage==='en');
 const [source,setSource]=useState<JournalLessonSource>(recovered.request?.source??journalLessonSource(item));
 const [review,setReview]=useState(()=>{const r=recovered.request?.source.review??item.review;return r?{planAdherence:r.planAdherence,evidenceQuality:r.evidenceQuality,riskExecution:r.riskExecution,notes:r.notes}:journalReviewFields.parse({planAdherence:'unknown',evidenceQuality:'unknown',riskExecution:'unknown',notes:''});});
 const [draft,setDraft]=useState(()=>({title:recovered.request?.title??item.symbol+t(' 单笔复盘待验证经验',' · Journal hypothesis'),reflection:recovered.request?.reflection??'',hypothesis:recovered.request?.hypothesis??''}));
 const [pending,setPending]=useState(recovered.request),[confirmed,setConfirmed]=useState(false),[busy,setBusy]=useState(false),[error,setError]=useState(recovered.error),[ready,setReady]=useState(Boolean(recovered.request)),[done,setDone]=useState(false);
 const raw=useRef(recovered.raw),scope=useRef(storageScopeVersion()),mounted=useRef(true),requestId=useRef(recovered.request?.requestId??crypto.randomUUID());
 const current=()=>mounted.current&&scope.current===storageScopeVersion();
 const load=async()=>{setBusy(true);setError('');try{const result=await api('/journal/'+item.id+'/reflection'),entry=readRecord('journal',result.item) as JournalEntry;
  if(entry.id!==item.id)throw Error(t('复盘来源编号不符','Journal entry mismatch.'));
  if(current()){
   setEnglishDraft(english&&Array.isArray(result.lessonLanguages)&&result.lessonLanguages.includes('en'));
   setSource(journalLessonSource(entry));const r=entry.review;
   setReview(r?{planAdherence:r.planAdherence,evidenceQuality:r.evidenceQuality,riskExecution:r.riskExecution,notes:r.notes}:{planAdherence:'unknown',evidenceQuality:'unknown',riskExecution:'unknown',notes:''});setReady(true);setConfirmed(false);
  }
 }catch(cause){if(current())setError((cause as Error).message);}finally{if(current())setBusy(false);}};
 useEffect(()=>{mounted.current=true;if(!recovered.error&&!recovered.request)void load();return()=>{mounted.current=false;};},[]);
 const original=source.review?{planAdherence:source.review.planAdherence,evidenceQuality:source.review.evidenceQuality,riskExecution:source.review.riskExecution,notes:source.review.notes}:null;
 const reviewed=!!original&&JSON.stringify(original)===JSON.stringify(review)&&source.review!.sourceRevision+1===source.revision;
 const frozen=Boolean(pending)||done;
 const changeDraft=(value:Partial<typeof draft>)=>{setDraft(old=>({...old,...value}));setConfirmed(false);};
 const saveReview=async()=>{if(busy||frozen)return;setBusy(true);setError('');setConfirmed(false);try{const fields=journalReviewFields.parse(review),result=await send('/journal/'+item.id+'/review',{...fields,expectedRevision:source.revision}),entry=readRecord('journal',result.item) as JournalEntry;
  if(entry.id!==item.id||entry.revision!==source.revision+1||!entry.review||Object.entries(fields).some(([k,v])=>entry.review![k as keyof typeof fields]!==v))throw Error(t('评估保存响应不符，请保留输入并重新读取核对。','Unexpected assessment receipt. Keep your input and reload the entry.'));
  if(current()){setSource(journalLessonSource(entry));onChanged();}
 }catch(cause){if(current())setError((cause as Error).message);}finally{if(current())setBusy(false);}};
 const buildRequest=(approved:boolean)=>journalLessonRequestSchema.parse({...draft,source,confirmed:approved,requestId:requestId.current,...(englishDraft?{lessonLanguage:'en'}:{})});
 const saveLesson=async()=>{if(busy||done||recovered.error)return;setBusy(true);setError('');try{
  const request:JournalLessonRequest=pending??buildRequest(confirmed);
  if(!pending){if(!reviewed)throw Error(t('请先保存当前评估。','Save this assessment first.'));const next=JSON.stringify(request);if(getScopedItem(key)!==raw.current)throw Error(t('另一页面的草稿已变化，未覆盖原文。','Draft changed in another tab. Nothing overwritten.'));setScopedItem(key,next);if(getScopedItem(key)!==next)throw Error(t('浏览器未能保存恢复草稿，本次未提交。','Could not store recovery draft. Nothing submitted.'));raw.current=next;setPending(request);}
  const result=await send('/journal/'+item.id+'/memory',request),entry=readMemoryEntrySaved(result,journalLessonMemory(request));
  if(result.source?.id!==request.source.id||result.source?.revision!==request.source.revision)throw Error(t('经验来源回执不符，请保留草稿核对。','Source mismatch. Keep the draft for review.'));
  if(!current())return;
  if(getScopedItem(key)!==raw.current)throw Error(t('本机草稿已在其他页面变化；未清除原文，请核对个人记忆。','Draft changed in another tab. Check Memory before clearing it.'));removeScopedItem(key);if(getScopedItem(key)!==null)throw Error(t('本机恢复草稿未清除，请核对个人记忆。','Recovery draft remains on this device. Check Memory.'));
  raw.current=null;setPending(null);setDone(true);onSaved(entry?t('已保存到个人记忆，标为待验证','Saved to Memory as unverified'):t('此前保存的经验已删除，本次未重新创建','Previously deleted lesson was not recreated.'));
 }catch(cause){if(current())setError((cause as Error).message);}finally{if(current())setBusy(false);}};
 let body='';try{body=journalLessonMemory(pending??buildRequest(true)).body;}catch{/* Invalid titles stay editable. */}
 return <Modal title={t('复盘与经验草稿','Trade review')} wide onClose={()=>{if(!busy)onClose();}}><div className="deep-form journal-reflection">
  <section aria-label={t('本笔财务结果','Trade result')} className="review-source">
   <div><b>{source.symbol} · {source.direction==='long'?t('做多','Long'):t('做空','Short')}</b><span>{t('净盈亏','Net P&L')} <b className={source.pnl<0?'negative':'positive'}>{money(source.pnl)} USDT</b></span></div>
   <div><span>{t('入场','Entry')} {source.entry} → {t('出场','Exit')} {source.exit}</span><span>{t('数量','Qty')} {source.quantity} · {t('费用','Fees')} {source.fees} USDT</span></div>
   <details className="form-hint"><summary>{formatMarketEvidenceTime(source.closedAt)}</summary>{t('来源复盘','Journal ID')} {source.id} · v{source.revision} · {new Date(source.closedAt*1000).toISOString()}</details>
   <small>{t('手工台账，未经交易所核验。单笔盈亏不代表策略胜率。','Manual entry, not verified by an exchange. One trade cannot establish a win rate.')}</small>
  </section>
  {pending&&<p className="note" role="status">{t('保存结果待核对。来源和输入已冻结，可先导出草稿。重试只核对原请求，不会重复新增。','Pending confirmation. The source and draft are frozen. You can export a copy. Retrying the original request will not add a duplicate.')}</p>}
  <fieldset disabled={busy||frozen||!ready||!!recovered.error}><legend>{t('研究与执行评估','Self-assessment')}</legend>
   <div className="review-fields">{(['planAdherence','evidenceQuality','riskExecution'] as const).map(field=><Field key={field} label={labels[field]}><select aria-label={labels[field]} value={review[field]} onChange={e=>{setReview(old=>({...old,[field]:e.target.value}));setConfirmed(false);}}>{Object.entries(names[field]).map(([value,label])=><option key={value} value={value}>{label}</option>)}</select></Field>)}</div>
   <Field label={t('评估依据或缺失信息','Evidence or missing information')}><textarea maxLength={2000} value={review.notes} onChange={e=>{setReview(old=>({...old,notes:e.target.value}));setConfirmed(false);}}/></Field>
   <button className="button" type="button" disabled={reviewed} onClick={()=>void saveReview()}>{reviewed?t('已保存评估','Assessment saved'):t('保存研究与执行评估','Save assessment')}</button>
  </fieldset>
  {!reviewed&&!pending&&<p className="muted">{t('请先保存本次评估。不确定的选项可以保留「尚不清楚」。','Save your assessment first. Leave uncertain items as Unknown.')}</p>}
  <fieldset disabled={busy||frozen||!ready||!!recovered.error}><legend>{t('待验证经验','Proposed lesson')}</legend>
   <Field label={t('经验标题','Title')}><input maxLength={160} value={draft.title} onChange={e=>changeDraft({title:e.target.value})}/></Field>
   <Field label={t('我的主观反思','Personal reflection')} hint={t('没有依据的盈亏原因请保留为未知','Leave unsupported causes unknown.')}><textarea maxLength={2000} value={draft.reflection} onChange={e=>changeDraft({reflection:e.target.value})}/></Field>
   <Field label={t('待验证假设','Hypothesis')} hint={t('一笔成交不能证明规律，可以留空','Optional. A single trade cannot establish a pattern.')}><textarea maxLength={2000} value={draft.hypothesis} onChange={e=>changeDraft({hypothesis:e.target.value})}/></Field>
  </fieldset>
  <details open><summary>{t('完整经验草稿','Lesson preview')}{ready&&english!==englishDraft&&(english?' · Chinese text':' · 英文原稿')}</summary><pre>{body||t('请填写有效的经验标题。','Enter a valid title.')}</pre></details>
  <label className="checkbox-field"><input type="checkbox" checked={confirmed} disabled={busy||frozen||!reviewed||!ready||!body} onChange={e=>setConfirmed(e.target.checked)}/>{t('我已核对事实、反思与假设，同意将草稿作为待验证经验加入个人记忆。','I reviewed the facts, reflection and hypothesis. Save as an unverified lesson in Memory.')}</label>
  {error&&<p className="negative" role="alert">{error}</p>}{done&&<p role="status">{t('已核对。后续修改复盘不会改写保存的经验。','Verified. Later journal edits will not change the saved lesson.')}</p>}
  <div className="deep-actions">
   <button className="button" disabled={busy} onClick={onClose}>{t('关闭','Close')}</button>
   <button className="button" disabled={busy} onClick={()=>download('Coink-journal-lesson-draft.json',raw.current??JSON.stringify({...draft,source},null,2),'application/json')}>{t('导出草稿','Export draft')}</button>
   {!pending&&!done&&!recovered.error&&<button className="button" disabled={busy} onClick={()=>void load()}>{t('重读来源','Reload entry')}</button>}
   {!done&&<button className="button primary" disabled={busy||!!recovered.error||!ready||(!pending&&(!reviewed||!confirmed||!body))} onClick={()=>void saveLesson()}>{busy&&<Spinner/>}{pending?t('核对原保存结果','Check receipt'):t('保存到个人记忆','Save to Memory')}</button>}
  </div>
 </div></Modal>;
}
