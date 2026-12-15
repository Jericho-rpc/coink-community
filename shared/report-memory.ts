import { z } from 'zod';
import type { ResearchMemoryContext } from './memory.ts';
import { memoryLifecycleText } from './memory-lifecycle.ts';
import { memoryContentNotice } from './memory-integrity.ts';
import { memoryPriorityNotice } from './memory-priority.ts';

export const reportMemoryOptionsSchema = z.object({
  personalDataMode: z.enum(['include', 'exclude-all']),
  notesEnabled: z.boolean(),
  excludeEntryIds: z.array(z.string().min(1).max(200)).max(1000).refine(ids => new Set(ids).size === ids.length),
}).strict();
export type ReportMemoryOptions = z.infer<typeof reportMemoryOptionsSchema>;
export const publicReportMemory = (): ReportMemoryOptions => ({ personalDataMode: 'exclude-all', notesEnabled: false, excludeEntryIds: [] });
export function reportMemoryOptions(value?: ReportMemoryOptions): ReportMemoryOptions {
  if (!value) return publicReportMemory();
  const parsed = reportMemoryOptionsSchema.parse(value);
  return parsed.personalDataMode === 'exclude-all' ? publicReportMemory() : { ...parsed, excludeEntryIds: [...parsed.excludeEntryIds].sort() };
}
export type ReportPersonalContext = {
  schema: 'coink-report-personal-v1';
  version: string;
  options: ReportMemoryOptions;
  memory: ResearchMemoryContext;
  sources: { manualJournal: boolean; manualPositions: boolean; accountBudget: false; chatHistory: false; sessionInstructions: false };
  boundary: 'research-reference-only';
};
export const reportMemoryNotice = '报告中的偏好与笔记只作研究参考，不构成程序强制风控，也不证明模型采用。不会继承聊天记录、会话说明、账户预算或当前聊天的一次性说明。运行期间记忆库变化或所选笔记到期会使本次结果作废；已保存报告保留原快照。';

/** Private, complete export. The caller must identify it as private before downloading. */
export function reportPersonalMarkdown(context?: ReportPersonalContext): string[] {
  if (!context) return ['## 个人资料范围', '', '旧报告未保存范围回执，当时是否读取或投递个人资料未知；不按当前记忆补写。', ''];
  const { memory, options, sources } = context, s = memory.selection;
  return ['## 个人资料范围（私有导出）', '',
    options.personalDataMode === 'exclude-all' ? '全部已保存个人资料已排除。' : '已明确允许本报告读取偏好与所选研究笔记。',
    reportMemoryNotice, `快照时间：${new Date(s.capturedAt * 1000).toISOString()}；源版本：${s.sourceVersion}。`,
    `投递回执：${s.delivery?.model ?? 'not-recorded'}（提交不代表采用）。`,
    memoryContentNotice(memory),
    memoryPriorityNotice(memory),
    `手动复盘台账：${sources.manualJournal ? '已纳入' : '未纳入'}；手工持仓条数：${sources.manualPositions ? '已纳入' : '未纳入'}。`,
    ...(memory.preferences ? ['', `当时偏好（确认状态：${memory.preferencesConfirmed ? '已确认' : '未确认默认值'}）：`, JSON.stringify(memory.preferences, null, 2)] : []),
    ...memory.entries.flatMap(entry => ['', `### ${entry.title} · v${entry.revision} · ${entry.id}`, entry.body,
      entry.lifecycle ? memoryLifecycleText(entry.lifecycle) : '此旧快照未记录生命周期，未按今天的规则补写。',
      ...(entry.lifecycle ? [`原始生命周期回执：${JSON.stringify(entry.lifecycle)}`] : []),
      `来源与认识状态：${entry.provenance ? JSON.stringify(entry.provenance) : '未知'}`]),
    '', `选择与遗漏回执：${JSON.stringify(s)}`, ''];
}
