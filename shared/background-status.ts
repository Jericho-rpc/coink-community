import { z } from 'zod';
const time = z.number().int().safe().positive().max(8_640_000_000_000_000).nullable();
export const backgroundStatusSchema = z.object({
  mode: z.literal('cloud-batched'), paused: z.boolean(), failures: z.number().int().safe().nonnegative(),
  retryAt: time, lastCheckedAt: time, lastErrorCode: z.string().regex(/^[a-z][a-z0-9_]{0,99}$/).nullable(),
  notice: z.string().min(1).max(4000).regex(/\S/),
}).strict().superRefine((value, ctx) => {
  if (value.paused && value.retryAt !== null) {
    ctx.addIssue({ code: 'custom', path: ['retryAt'], message: '已暂停的后台不能同时安排自动重试' });
  }
});
export type BackgroundStatus = z.infer<typeof backgroundStatusSchema>;
