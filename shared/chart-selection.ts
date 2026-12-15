import { z } from 'zod';

export const chartSelectionReceiptSchema = z.object({
  schema: z.literal(1), runId: z.string().uuid(), snapshotId: z.string().regex(/^[a-f0-9]{64}$/),
  source: z.enum(['model', 'local-rule']), method: z.string().trim().min(1).max(80),
  selectedIds: z.array(z.string().min(1).max(200)).max(12), replace: z.boolean(),
  objectIds: z.array(z.string().min(1).max(200)).max(48),
  reasonStatus: z.enum(['provided', 'not-provided', 'rule-policy']),
  reason: z.string().trim().min(1).max(2000).nullable(),
}).strict().superRefine((value, ctx) => {
  if (new Set(value.selectedIds).size !== value.selectedIds.length || new Set(value.objectIds).size !== value.objectIds.length)
    ctx.addIssue({ code: 'custom', message: '选择回执包含重复标识' });
  if (value.source === 'local-rule' ? value.reasonStatus !== 'rule-policy' || value.reason === null
    : value.reasonStatus === 'rule-policy' || (value.reasonStatus === 'provided') !== (value.reason !== null))
    ctx.addIssue({ code: 'custom', message: '选择来源与理由状态不一致' });
});
export const chartSelectionReceiptsSchema = z.array(chartSelectionReceiptSchema).max(80);
export type ChartSelectionReceipt = z.infer<typeof chartSelectionReceiptSchema>;
