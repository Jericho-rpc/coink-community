import { z } from 'zod';
import { researchPreferenceDraftSchema } from '../shared/preferences';
import { getScopedItem, setScopedItem, removeScopedItem } from './storage';

const key = 'coink:memory-preferences-draft';
const schema = z.object({ schema: z.literal(1), revision: z.number().int().nonnegative().safe(), preferences: researchPreferenceDraftSchema }).strict();
export type MemoryPreferenceDraft = z.infer<typeof schema>;

export function readMemoryDraft() {
  const raw = getScopedItem(key);
  if (raw === null) return { raw, draft: null, damaged: false };
  try { return { raw, draft: schema.parse(JSON.parse(raw)), damaged: false }; }
  catch { return { raw, draft: null, damaged: true }; }
}

export function saveMemoryDraft(value: MemoryPreferenceDraft, expectedRaw: string | null) {
  const raw = JSON.stringify(schema.parse(value));
  if (getScopedItem(key) !== expectedRaw) throw new Error('本机偏好草稿已在另一页面变化，未覆盖原文。请导出当前草稿后重新读取核对。');
  setScopedItem(key, raw);
  if (getScopedItem(key) !== raw) throw new Error('浏览器未能保存偏好草稿，离开页面前请导出草稿或保存到服务器。');
  return raw;
}

export function clearMemoryDraft(expectedRaw: string | null) {
  if (getScopedItem(key) !== expectedRaw) throw new Error('本机偏好草稿已变化，未清除原文。请重新读取并核对。');
  removeScopedItem(key);
  if (getScopedItem(key) !== null) throw new Error('浏览器未清除偏好草稿，请恢复存储后重试。');
}
