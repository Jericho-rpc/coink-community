import { z } from 'zod';

const count = z.number().int().nonnegative().safe();
const item = z.object({ id: z.string().min(1).max(200), role: z.enum(['user', 'assistant']), chars: count });
export const historyContextSchema = z.object({
  algorithm: z.literal('whole-messages-v1'), capturedAt: z.number().int().positive(),
  scope: z.enum(['recent-history', 'excluded-all-personal', 'excluded-notes-selection', 'excluded-scoped-history', 'excluded-memory-changed']),
  delivery: z.enum(['prepared', 'submitted', 'not-sent', 'unknown']),
  constraintsReconfirmed: z.boolean(),
  budget: z.object({ maxMessages: z.literal(6), maxMessageChars: z.literal(10000), maxHistoryChars: z.literal(30000), selectedChars: count, unit: z.literal('js-characters-with-text-attachments') }),
  selected: z.array(item.extend({ contentHash: z.string().regex(/^[a-f0-9]{64}$/), attachment: z.enum(['none', 'text-submitted', 'image-submitted', 'image-omitted']) })).max(6),
  omitted: z.array(item.extend({ reason: z.enum(['outside-recent-window', 'message-budget', 'history-budget']) })).max(200),
  omittedCount: count, unlistedOmittedCount: count,
  warnings: z.array(z.string().max(1000)),
}).superRefine((receipt, ctx) => {
  if (receipt.omitted.length + receipt.unlistedOmittedCount !== receipt.omittedCount
    || receipt.selected.length > receipt.budget.maxMessages || receipt.budget.selectedChars > receipt.budget.maxHistoryChars
    || receipt.selected.reduce((sum,row) => sum + row.chars,0) !== receipt.budget.selectedChars
    || receipt.selected.some(row => row.chars > receipt.budget.maxMessageChars)
    || new Set([...receipt.selected, ...receipt.omitted].map(row => row.id)).size !== receipt.selected.length + receipt.omitted.length
    || receipt.scope !== 'recent-history' && (receipt.selected.length || receipt.omitted.length)) ctx.addIssue({code:'custom',message:'历史上下文回执不一致'});
});
export type HistoryContextReceipt = z.infer<typeof historyContextSchema>;
