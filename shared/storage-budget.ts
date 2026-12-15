import { z } from 'zod';

export const WORKSPACE_LIMIT_BYTES = 16 * 1024 * 1024;
export const MEMORY_LIMIT_BYTES = 2 * 1024 * 1024;
export const storageUsageSchema = z.object({
  kind: z.enum(['workspace', 'memory']), unit: z.literal('utf8-bytes'),
  usedBytes: z.number().int().safe().nonnegative(), limitBytes: z.number().int().safe().positive(),
  enforcement: z.enum(['warning', 'hard-limit']), overLimit: z.boolean(),
  counts: z.record(z.string(), z.number().int().safe().nonnegative()), notice: z.string().min(1).max(4000).regex(/\S/),
}).strict().superRefine((value, ctx) => {
  if (value.overLimit !== (value.usedBytes > value.limitBytes)) {
    ctx.addIssue({ code: 'custom', path: ['overLimit'], message: '保存用量与超限标记不一致' });
  }
  const memory = value.kind === 'memory';
  if (value.enforcement !== 'hard-limit') {
    ctx.addIssue({ code: 'custom', path: ['enforcement'], message: '保存用量限制策略不匹配' });
  }
  if (value.limitBytes !== (memory ? MEMORY_LIMIT_BYTES : WORKSPACE_LIMIT_BYTES)) {
    ctx.addIssue({ code: 'custom', path: ['limitBytes'], message: '保存用量限制值不匹配' });
  }
});
export type StorageUsage = z.infer<typeof storageUsageSchema>;
