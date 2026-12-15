import { z } from 'zod';
import { reportMemoryOptionsSchema, reportMemoryOptions, type ReportPersonalContext } from '../shared/report-memory';
import { readMemoryContext } from './memory-responses';

const memory = z.unknown().transform((value, ctx) => {
  try { return readMemoryContext(value); }
  catch { ctx.addIssue({ code: 'custom', message: '记忆快照无效' }); return z.NEVER; }
});
export const reportPersonalContextSchema = z.object({
  schema: z.literal('coink-report-personal-v1'), version: z.string().regex(/^[a-f0-9]{64}$/), options: reportMemoryOptionsSchema, memory,
  sources: z.object({ manualJournal: z.boolean(), manualPositions: z.boolean(), accountBudget: z.literal(false), chatHistory: z.literal(false), sessionInstructions: z.literal(false) }).strict(),
  boundary: z.literal('research-reference-only'),
}).strict().refine(row => {
  const s = row.memory.selection, o = reportMemoryOptions(row.options);
  return JSON.stringify(o) === JSON.stringify(row.options) && s.personalDataMode === o.personalDataMode
    && (!s.requestOptions || JSON.stringify(s.requestOptions) === JSON.stringify(o))
    && s.notesEnabled === o.notesEnabled && !s.executionPolicyAlwaysIncluded
    && (o.personalDataMode !== 'exclude-all' || !row.sources.manualJournal && !row.sources.manualPositions)
    && s.selected.every(entry => !o.excludeEntryIds.includes(entry.id));
});
export function readReportPersonalContext(value: unknown): ReportPersonalContext {
  const result = reportPersonalContextSchema.safeParse(value);
  if (!result.success) throw new Error('报告个人资料回执不完整或范围不一致，请保留原结果并重新核对。');
  return result.data;
}
