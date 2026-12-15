import type { ResearchMemoryContext } from '../shared/memory.ts';
import { reportMemoryOptions, reportMemoryNotice, type ReportMemoryOptions, type ReportPersonalContext } from '../shared/report-memory.ts';
import { selectMemoryContext, type MemoryContextOptions } from './memory-context.ts';
import { RuntimeError } from './runtime-error.ts';
import { createHash } from 'node:crypto';
import { memoryEntryExpired } from '../shared/memory-lifecycle.ts';
import { memoryContentIntegrityIssue } from '../shared/memory-integrity.ts';
import { memoryPriorityReasonIssue } from '../shared/memory-scope.ts';

export type ReportMemoryReader = (symbol: string, query?: string, options?: MemoryContextOptions) => ResearchMemoryContext;
export function requireReportScope(kind: string, options: ReportMemoryOptions) {
  if (kind === 'review' && options.personalDataMode === 'exclude-all')
    throw new RuntimeError(409, 'report_review_personal_required', '阶段复盘需要读取已保存的手动复盘台账和持仓条数。请明确允许本报告使用个人资料并预览确认，或选择多周期/资讯公开研究；本次尚未读取台账或请求模型。');
}
/** The exclude path never calls the saved-memory reader, including preview. */
export function captureReportMemory(input: { kind: string; symbol: string; focus: string; options?: ReportMemoryOptions; expectedVersion?: string; automatic?: boolean }, read?: ReportMemoryReader) {
  const options = reportMemoryOptions(input.options);
  requireReportScope(input.kind, options);
  if (options.personalDataMode === 'include' && !read) throw new RuntimeError(503, 'report_memory_unavailable', '个人记忆暂时无法读取，未改为默认资料或继续请求模型。');
  const memory = options.personalDataMode === 'exclude-all'
    ? selectMemoryContext(null, input.symbol, input.focus, options)
    : read!(input.symbol, input.focus, options);
  if (memoryPriorityReasonIssue(memory.selection, options))
    throw new RuntimeError(409, 'report_memory_reason_scope', '本次资料快照尚未保护已排除笔记的替代理由，未请求模型。请重新预览资料。');
  const version = createHash('sha256').update(JSON.stringify({ kind: input.kind, options, sourceVersion: memory.selection.sourceVersion, symbol: memory.selection.symbol, queryHash: memory.selection.queryHash, selected: memory.selection.selected.map(row=>({id:row.id,revision:row.revision})),
    ...(memory.selection.priorityReasonPolicy ? { priorityReasonPolicy: memory.selection.priorityReasonPolicy } : {}) })).digest('hex');
  if (!input.automatic && options.personalDataMode === 'include' && (!input.expectedVersion || version !== input.expectedVersion))
    throw new RuntimeError(409, 'report_memory_changed', '个人资料尚未确认或已变化。请保留研究重点，重新预览并确认后新建报告；本次未请求模型。');
  const context: ReportPersonalContext = { schema: 'coink-report-personal-v1', version, options, memory: structuredClone(memory),
    sources: { manualJournal: input.kind === 'review', manualPositions: input.kind === 'review', accountBudget: false, chatHistory: false, sessionInstructions: false }, boundary: 'research-reference-only' };
  context.memory.selection.executionPolicyAlwaysIncluded = false;
  context.memory.selection.warnings = [reportMemoryNotice, ...context.memory.selection.warnings.filter(warning => !warning.includes('独立风险约束') && !warning.includes('程序校验') && !warning.includes('账户预算') && !warning.includes('后续修改或删除'))];
  context.memory.selection.delivery = { model: 'not-sent', reason: '尚未到达模型出站边界。' };
  for (let i = 0; i < 3; i++) context.memory.selection.budget.totalChars = JSON.stringify(context.memory).length;
  if (context.memory.selection.budget.totalChars > context.memory.selection.budget.maxContextChars - 512) throw new RuntimeError(422, 'report_memory_budget', '完整资料与范围回执超过报告上下文预算，请精简笔记或排除部分条目；本次未截断或请求模型。');
  let submitted = false;
  const validate = () => {
    if (options.personalDataMode === 'exclude-all') return;
    const latest = read!(input.symbol, input.focus, options);
    if (latest.selection.sourceVersion !== context.memory.selection.sourceVersion
      || context.memory.entries.some(entry => memoryEntryExpired(entry, Math.floor(Date.now() / 1000))))
      throw new RuntimeError(409, 'report_memory_changed', `执行期间个人记忆已修改、撤回或到期，本次结果不再提交。${submitted ? '模型请求已经尝试发出，处理结果和用量可能无法撤回。' : '尚未发出模型请求。'}请重新预览后另建报告；不会自动重试原请求。`);
  };
  return { context, validate, beforeDispatch() { validate(); submitted = true; context.memory.selection.delivery = { model: 'submitted', reason: '已到达模型请求出站边界；不证明供应商收到、逐条采用或完成。' }; for (let i=0;i<3;i++) context.memory.selection.budget.totalChars=JSON.stringify(context.memory).length; } };
}

/** Followups retain report-only authorization, including the original frozen ledger sample. */
export function captureReportFollowup(original: ReportPersonalContext | undefined, symbol: string, query: string, options: ReportMemoryOptions | undefined, expectedVersion: string | undefined, read?: ReportMemoryReader) {
  if (!original || !options || original.schema !== 'coink-report-personal-v1' || original.boundary !== 'research-reference-only'
    || original.version !== expectedVersion || JSON.stringify(reportMemoryOptions(options)) !== JSON.stringify(original.options)
    || original.memory.selection.personalDataMode !== original.options.personalDataMode || original.memory.selection.notesEnabled !== original.options.notesEnabled
    || original.memory.selection.executionPolicyAlwaysIncluded || original.sources.accountBudget || original.sources.chatHistory || original.sources.sessionInstructions
    || original.memory.selection.selected.some(row => original.options.excludeEntryIds.includes(row.id)) || memoryContentIntegrityIssue(original.memory)
    || memoryPriorityReasonIssue(original.memory.selection, original.options)
    || original.options.personalDataMode === 'exclude-all' && (original.memory.preferences || original.memory.entries.length || original.sources.manualJournal || original.sources.manualPositions))
    throw new RuntimeError(409, 'report_followup_scope', '原报告的资料范围未知、不完整或与本次选择不一致，未读取其他个人来源或请求模型。请另建报告并明确预览范围。');
  const context = structuredClone(original);
  context.memory.selection.delivery = { model: 'not-sent', reason: '本次追问沿用原报告的冻结资料，尚未向模型投递。' };
  let submitted = false;
  const validate = () => {
    if (context.options.personalDataMode === 'exclude-all') return;
    if (!read || read(symbol, query, context.options).selection.sourceVersion !== context.memory.selection.sourceVersion
      || context.memory.entries.some(entry => memoryEntryExpired(entry, Math.floor(Date.now() / 1000))))
      throw new RuntimeError(409, 'report_memory_changed', '原报告所选个人资料已变化、撤回或到期，未继续提交追问。' + (submitted ? '此前模型处理和用量可能已发生。' : '尚未发出模型请求。') + '请另建报告并重新预览确认；原报告保留。');
  };
  validate();
  const refresh = () => { for (let i = 0; i < 3; i++) context.memory.selection.budget.totalChars = JSON.stringify(context.memory).length; };
  refresh();
  return { context, validate, beforeDispatch() { validate(); submitted = true; context.memory.selection.delivery = { model: 'submitted', reason: '原报告的冻结资料已到达本次追问出站边界；不证明收到、完成或逐条采用。' }; refresh(); } };
}
