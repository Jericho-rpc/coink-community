import {z} from 'zod';
import type {JournalEntry} from './types';

export const journalReviewFields=z.object({
 planAdherence:z.enum(['followed','deviated','unknown']),
 evidenceQuality:z.enum(['sufficient','limited','unknown']),
 riskExecution:z.enum(['within-plan','breached','unknown']),
 notes:z.string().max(2000).default(''),
}).strict();
export const journalReviewSchema=journalReviewFields.extend({reviewedAt:z.number().int().positive(),sourceRevision:z.number().int().nonnegative(),basis:z.literal('user-assessment')}).strict();
export type JournalReview=z.infer<typeof journalReviewSchema>;
export const journalReviewNames={planAdherence:{followed:'按计划',deviated:'偏离计划',unknown:'尚不清楚'},evidenceQuality:{sufficient:'用户认为证据充分',limited:'证据有限',unknown:'尚不清楚'},riskExecution:{'within-plan':'遵守风险计划',breached:'违反风险计划',unknown:'尚不清楚'}};
export const journalReviewEnglish:typeof journalReviewNames={
 planAdherence:{followed:'Followed plan',deviated:'Off plan',unknown:'Unknown'},
 evidenceQuality:{sufficient:'Sufficient',limited:'Limited',unknown:'Unknown'},
 riskExecution:{'within-plan':'Within limits',breached:'Limit breached',unknown:'Unknown'},
};
const positive=z.number().finite().positive();
export const journalLessonSourceSchema=z.object({id:z.string().uuid(),revision:z.number().int().nonnegative(),symbol:z.string().min(1).max(30),direction:z.enum(['long','short']),entry:positive,exit:positive,quantity:positive,fees:z.number().finite().nonnegative(),pnl:z.number().finite(),closedAt:z.number().int().positive(),notes:z.string().max(10000),review:journalReviewSchema.nullable(),reversed:z.boolean()}).strict().refine(s=>s.pnl===(s.exit-s.entry)*s.quantity*(s.direction==='short'?-1:1)-s.fees,'复盘来源数值不一致');
export type JournalLessonSource=z.infer<typeof journalLessonSourceSchema>;
export const journalLessonDraftSchema=z.object({title:z.string().trim().min(1).max(160),reflection:z.string().max(2000),hypothesis:z.string().max(2000)}).strict();
// Absence preserves the original payload, including the receipts of pending Chinese drafts.
export const journalLessonRequestSchema=journalLessonDraftSchema.extend({source:journalLessonSourceSchema,requestId:z.string().uuid(),confirmed:z.literal(true),lessonLanguage:z.literal('en').optional()}).strict();
export type JournalLessonRequest=z.infer<typeof journalLessonRequestSchema>;
export function journalLessonSource(entry:JournalEntry):JournalLessonSource{
 return journalLessonSourceSchema.parse({id:entry.id,revision:entry.revision??0,symbol:entry.symbol,direction:entry.direction,entry:entry.entry,exit:entry.exit,quantity:entry.quantity,fees:entry.fees,pnl:entry.pnl,closedAt:entry.createdAt,notes:entry.notes,review:entry.review??null,reversed:Boolean(entry.settlement?.reversedAt)});
}
export function journalLessonMemory(input:JournalLessonRequest){
 const {source:s}=input,r=s.review;
 if(input.lessonLanguage==='en'){
  const body=[
   '[Manual journal] One user-entered trade, not verified by the exchange.',
   `Journal ${s.id} · v${s.revision} · ${new Date(s.closedAt*1000).toISOString()} · ${s.symbol} ${s.direction}.`,
   `Entry ${s.entry}; exit ${s.exit}; base quantity ${s.quantity}; fees ${s.fees} USDT; net P&L ${s.pnl} USDT.`,
   '[Research and execution] Self-assessed independently of P&L.',
   r?`Plan: ${journalReviewEnglish.planAdherence[r.planAdherence]}; evidence: ${journalReviewEnglish.evidenceQuality[r.evidenceQuality]}; risk: ${journalReviewEnglish.riskExecution[r.riskExecution]}.`:'Not assessed.',
   `Notes: ${r?.notes||'None.'}`,
   '[Personal reflection] Unverified. No cause inferred.',input.reflection.trim()||'Cause unknown.',
   '[Hypothesis] For review only, not an execution rule.',input.hypothesis.trim()||'None.',
   `[Journal notes] Context only. ${s.notes.length>1000?'First 1,000 characters. See journal for full text.':'Full note.'}`,s.notes.slice(0,1000)||'None.',
   '[Limits] One trade cannot establish a pattern, win rate, cause or future return. Saving does not verify this hypothesis.',
  ].join('\n');
  return {requestId:input.requestId,kind:'lesson' as const,title:input.title.trim(),body,symbol:s.symbol,tags:['Journal','Unverified'],occurredAt:s.closedAt,provenance:{assertion:'hypothesis' as const,source:`User-reviewed manual journal ${s.id} v${s.revision}. Trade and assessment recorded separately. No exchange verification or statistical conclusion.`}};
 }
 const body=[
  '【手工台账事实】仅为用户录入的单笔成交，未经交易所核验。',
  `来源复盘 ${s.id} · v${s.revision} · ${new Date(s.closedAt*1000).toISOString()}；${s.symbol} ${s.direction==='long'?'做多':'做空'}。`,
  `入场 ${s.entry}；出场 ${s.exit}；基础资产数量 ${s.quantity}；总费用 ${s.fees} USDT；净盈亏 ${s.pnl} USDT。`,
  '【研究与执行评估】由用户填写，与盈亏分别记录，不由赚钱或亏钱自动判定。',
  r?`是否按计划：${journalReviewNames.planAdherence[r.planAdherence]}；证据质量：${journalReviewNames.evidenceQuality[r.evidenceQuality]}；风险执行：${journalReviewNames.riskExecution[r.riskExecution]}。`:'尚未评估。',
  r?.notes?`用户评估补充：${r.notes}`:'评估补充：未填写。',
  '【用户主观反思】未经验证，不自动推断盈亏原因。',input.reflection.trim()||'未填写；原因未知。',
  '【待验证假设】仅供后续核对，不是执行规则。',input.hypothesis.trim()||'未提出假设。',
  '【原笔记摘录】用户原文，仅作背景；'+(s.notes.length>1000?'前1000字，完整原文保留于来源复盘。':'完整原笔记。'),s.notes.slice(0,1000)||'未填写。',
  '【证据范围】只有这一笔手工成交。不能据此推断统计规律、策略胜率、因果关系或未来收益；保存确认不代表假设已验证。',
 ].join('\n');
 return {requestId:input.requestId,kind:'lesson' as const,title:input.title.trim(),body,symbol:s.symbol,tags:['复盘候选','待验证'],occurredAt:s.closedAt,provenance:{assertion:'hypothesis' as const,source:`用户审阅确认的单笔手工复盘 ${s.id} v${s.revision}；成交与评估分别保存；不代表交易所核验或统计结论。`}};
}
