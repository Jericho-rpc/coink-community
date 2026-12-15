import type {Express} from 'express';
import {z} from 'zod';
import type {Store} from './store.ts';
import {RuntimeError} from './runtime-error.ts';
import {journalReviewFields,journalLessonRequestSchema,journalLessonSource,journalLessonMemory} from '../shared/journal-review.ts';

export function attachJournalReviewRoutes(app:Express,store:Store){
 const current=(id:string)=>{const item=store.data.journal.find(row=>row.id===id);if(!item)throw new RuntimeError(404,'journal_missing','复盘记录不存在，请重新核对。');if(item.settlement?.reversedAt)throw new RuntimeError(409,'journal_reversed','此平仓已撤销，仅保留核对历史，不能生成新的经验。');return item;};
 app.get('/api/journal/:id/reflection', (req,res)=>res.json({item:current(req.params.id),lessonLanguages:['zh','en']}));
 app.post('/api/journal/:id/review',(req,res)=>{
  const {expectedRevision,...fields}=journalReviewFields.extend({expectedRevision:z.number().int().nonnegative()}).strict().parse(req.body),entry=current(req.params.id);
  if((entry.revision??0)!==expectedRevision)throw new RuntimeError(409,'journal_changed','复盘已经变化，请保留当前输入，重新读取后核对。');
  const item={...entry,review:{...fields,sourceRevision:expectedRevision,reviewedAt:Math.floor(Date.now()/1000),basis:'user-assessment' as const},revision:expectedRevision+1,updatedAt:Math.floor(Date.now()/1000)};
  store.data.journal[store.data.journal.findIndex(row=>row.id===entry.id)]=item;store.save();res.json({item});
 });
 app.post('/api/journal/:id/memory',(req,res)=>{
  const input=journalLessonRequestSchema.parse(req.body);
  if(input.source.id!==req.params.id)throw new RuntimeError(400,'journal_source_mismatch','经验草稿来源与复盘编号不符。');
  if(!input.source.review||input.source.review.sourceRevision+1!==input.source.revision||input.source.reversed)throw new RuntimeError(400,'journal_review_required','请先保存针对当前复盘版本的研究与执行评估，再审阅经验草稿。');
  // Existing memory receipts authenticate the original frozen payload on replay,
  // even after the journal changes or either source record is deleted.
  if(!app.locals.hasResearchMemoryRequest(input.requestId)){
   const entry=current(req.params.id);
   if(JSON.stringify(journalLessonSource(entry))!==JSON.stringify(input.source))throw new RuntimeError(409,'journal_changed','来源复盘或评估已经变化，本次未保存经验；请保留草稿并重新读取核对。');
  }
  const result=app.locals.saveResearchMemoryEntry(journalLessonMemory(input),{kind:'journal-lesson-v1',request:input});res.status(result.status).json({...result.body,source:{id:input.source.id,revision:input.source.revision}});
 });
}
