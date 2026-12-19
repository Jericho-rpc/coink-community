import { z } from 'zod';

const id = z.string().max(200).refine(value => Boolean(value.trim()));
export const notificationSchema = z.object({
  id, path:z.string().optional(),button:z.string().optional(),kind: z.enum(['announcement','strategy', 'automation', 'error', 'alert']), title: z.string().refine(value => Boolean(value.trim())),
  body: z.string(), createdAt: z.number().int().positive().max(8640000000000), read: z.boolean(),
  strategyId: id.optional(), jobId: id.optional(), runId: id.optional(), reportId: id.optional(), alertId: id.optional(),
});
export type NotificationSummary = z.infer<typeof notificationSchema>;
export function readNotificationList(value: unknown): { notifications: NotificationSummary[]; unreadCount: number } {
  const result = z.object({ notifications: z.array(notificationSchema).max(2000), unreadCount: z.number().int().nonnegative() }).safeParse(value);
  if (!result.success || new Set(result.data.notifications.map(row => row.id)).size !== result.data.notifications.length
    || result.data.unreadCount !== result.data.notifications.filter(row => !row.read).length) throw new Error('消息列表响应不完整或未读数量不一致，请刷新重试。');
  return result.data;
}

const mutationError = () => new Error('尚未确认消息操作结果，请刷新列表核对。');
export function readNotificationSaved(value: unknown, original: NotificationSummary, read: boolean) {
  const parsed = z.object({notification: notificationSchema}).safeParse(value);
  if (!parsed.success) throw mutationError();
  const saved = parsed.data.notification;
  if (saved.read !== read || (['id','kind','title','body','createdAt','strategyId','jobId','runId','reportId','alertId'] as const).some(key => saved[key] !== original[key])) throw mutationError();
  return parsed.data;
}
export function readNotificationDeleted(value: unknown, expectedId: string) {
  const parsed = z.object({ok:z.literal(true),id}).safeParse(value);
  if (!parsed.success || parsed.data.id !== expectedId) throw mutationError();
  return parsed.data;
}
export function readNotificationsRead(value: unknown, expectedIds: string[]) {
  const parsed = z.object({ok:z.literal(true),read:z.literal(true),requestedIds:z.array(id).max(2000),ids:z.array(id).max(2000)}).safeParse(value);
  const expected = new Set(expectedIds);
  if (!parsed.success || expected.size !== expectedIds.length
    || parsed.data.requestedIds.length !== expected.size || new Set(parsed.data.requestedIds).size !== expected.size
    || parsed.data.requestedIds.some(value=>!expected.has(value))
    || new Set(parsed.data.ids).size !== parsed.data.ids.length || parsed.data.ids.some(value=>!expected.has(value))) throw mutationError();
  return parsed.data;
}
