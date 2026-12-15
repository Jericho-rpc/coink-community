import { z } from 'zod';
import type { AnalysisContext } from './types.ts';
import type { MemorySelection } from './memory.ts';

/** The requested exclusions survive even when a note is missing or out of scope. */
export const memoryRequestOptionsSchema = z.object({
  personalDataMode: z.enum(['include', 'exclude-all']), notesEnabled: z.boolean(),
  excludeEntryIds: z.array(z.string().min(1).max(200)).max(1000),
}).strict().refine(row => new Set(row.excludeEntryIds).size === row.excludeEntryIds.length);
export type MemoryRequestOptions = z.infer<typeof memoryRequestOptionsSchema>;
export function memoryRequestOptions(value: { personalDataMode?: 'include' | 'exclude-all'; notesEnabled?: boolean; excludeEntryIds?: readonly string[] } = {}): MemoryRequestOptions {
  return value.personalDataMode === 'exclude-all' ? { personalDataMode: 'exclude-all', notesEnabled: false, excludeEntryIds: [] }
    : memoryRequestOptionsSchema.parse({ personalDataMode: 'include', notesEnabled: value.notesEnabled !== false, excludeEntryIds: [...new Set(value.excludeEntryIds ?? [])].sort() });
}
export const publicAnalysisMemory = (): MemoryRequestOptions => memoryRequestOptions({ personalDataMode: 'exclude-all' });
export function readMemoryRequestOptions(value: unknown): MemoryRequestOptions | null {
  const parsed = memoryRequestOptionsSchema.safeParse(value);
  return parsed.success && JSON.stringify(parsed.data) === JSON.stringify(memoryRequestOptions(parsed.data)) ? parsed.data : null;
}
export const MEMORY_PRIORITY_REASON_POLICY = 'withheld-under-note-exclusions-v1' as const;
export const WITHHELD_MEMORY_PRIORITY_REASON = '本次排除了研究笔记，未提供用户填写的替代理由；原理由仍保留在记忆库。';
/** Reasons are arbitrary prose and may quote any excluded note, even one
 * unrelated to the winning/losing pair. Do not infer safety from those IDs. */
export function memoryPriorityReasonIssue(selection: Pick<MemorySelection, 'priority' | 'priorityReasonPolicy'>, options: MemoryRequestOptions): string | undefined {
  const restricted = options.personalDataMode === 'include' && (!options.notesEnabled || options.excludeEntryIds.length > 0);
  if ((restricted && selection.priority?.decisions.length || selection.priorityReasonPolicy)
    && (selection.priorityReasonPolicy !== MEMORY_PRIORITY_REASON_POLICY
      || selection.priority?.decisions.some(row => row.reason !== WITHHELD_MEMORY_PRIORITY_REASON)))
    return '旧快照的替代理由可能包含已排除笔记的副本，请按本次范围重新生成；原记录保留供查阅。';
}
export const memoryLineageSchema = z.object({ schema: z.literal('coink-memory-lineage-v1'), sourceRunIds: z.array(z.string().min(1).max(200)).max(1000) }).strict();
export type MemoryLineage = z.infer<typeof memoryLineageSchema>;
type ScopedAnalysis = { context?: AnalysisContext; memoryLineage?: MemoryLineage };
export function analysisMemoryOptions(analysis?: ScopedAnalysis | null): MemoryRequestOptions | null {
  if (!analysis || !memoryLineageSchema.safeParse(analysis.memoryLineage).success) return null;
  const s = analysis.context?.researchMemory?.selection, options = readMemoryRequestOptions(s?.requestOptions);
  if (!options || !s || !Array.isArray(s.selected) || s.selected.some(entry => !entry || typeof entry.id !== 'string' || !Number.isSafeInteger(entry.revision))
    || !/^[a-f0-9]{64}$/.test(s.sourceVersion) || options.personalDataMode !== s.personalDataMode || options.notesEnabled !== s.notesEnabled
    || s.selected.some(entry => options.excludeEntryIds.includes(entry.id)) || !options.notesEnabled && s.selected.length
    || memoryPriorityReasonIssue(s, options)) return null;
  return options;
}
export function memoryScopeText(options?: MemoryRequestOptions | null): string {
  return !options ? '原个人资料选择未知；请明确核对后再发送。' : options.personalDataMode === 'exclude-all' ? '排除全部已保存个人资料；当前问题和当前附件单独提交。'
    : `${options.notesEnabled ? '允许偏好与所选笔记' : '排除全部研究笔记，允许其他个人背景'}${options.excludeEntryIds.length ? `；明确排除 ${options.excludeEntryIds.length} 条（保留原编号）` : ''}。`;
}

/** Saved prose and graphics are inseparable copies. Unknown lineage is never certified. */
export function savedMemoryScopeIssue(source: ScopedAnalysis, current: NonNullable<AnalysisContext['researchMemory']>, options: MemoryRequestOptions): string | undefined {
  const prior = analysisMemoryOptions(source), previous = source.context?.researchMemory;
  if (!prior || !previous?.selection || !Array.isArray(previous.entries)) return '旧图缺少可核对的个人资料范围与来源回执';
  if (JSON.stringify(prior) !== JSON.stringify(options)) return '旧图与本次个人资料选择不同，旧文字或标注可能带回已排除内容';
  if (prior.personalDataMode === 'exclude-all') {
    if (previous.preferences || previous.entries.length || previous.selection.selected.length || source.context?.account || source.context?.manualLedger)
      return '旧图的公开范围回执与保存内容不一致';
    return;
  }
  if (previous.selection.sourceVersion !== current.selection?.sourceVersion
    || previous.selection.selected.some(entry => !current.selection?.selected.some(row => row.id === entry.id && row.revision === entry.revision)))
    return '旧图引用的个人资料已改变或不在本次所选条目内';
}
