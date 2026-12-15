import { coinkStorage } from './storage';
import { strategyCreationSchema, type PendingStrategyCreation } from '../shared/strategy-material';

export function readStrategyCreation(key: string): PendingStrategyCreation | null {
  const recovery = readStrategyRecovery(key);
  if (recovery && 'damaged' in recovery) throw new Error('策略恢复记录已损坏，请保留原文并核对策略列表。');
  return recovery;
}
export function readStrategyRecovery(key: string): PendingStrategyCreation | { damaged: true; raw: string } | null {
  const raw = coinkStorage.getItem(key); if (raw === null) return null;
  try { const parsed = strategyCreationSchema.safeParse(JSON.parse(raw)); return parsed.success ? parsed.data : { damaged: true, raw }; }
  catch { return { damaged: true, raw }; }
}
export function saveStrategyCreation(key: string, request: PendingStrategyCreation) {
  const parsed = strategyCreationSchema.parse(request), raw = JSON.stringify(parsed), previous = readStrategyCreation(key);
  if (previous && JSON.stringify(previous) !== raw) throw new Error('不能覆盖待核对的策略创建，请先核对原请求。');
  coinkStorage.setItem(key, raw);
  if (coinkStorage.getItem(key) !== raw) throw new Error('浏览器未保存策略恢复记录。');
}
export function clearStrategyCreation(key: string, requestId: string) {
  if (readStrategyCreation(key)?.requestId === requestId) {
    coinkStorage.removeItem(key);
    if (coinkStorage.getItem(key) !== null) throw new Error('浏览器未清除策略恢复记录。');
  }
}
export function clearDamagedStrategyCreation(key: string, raw: string) {
  const current = readStrategyRecovery(key);
  if (!current || !('damaged' in current) || current.raw !== raw) throw new Error('策略恢复记录已变化，请重新读取后核对。');
  coinkStorage.removeItem(key);
  if (coinkStorage.getItem(key) !== null) throw new Error('浏览器未清除策略恢复记录。');
}
export async function reserveStrategyCreation(key: string, request: PendingStrategyCreation) {
  const reserve = () => saveStrategyCreation(key, request);
  if (typeof navigator !== 'undefined' && navigator.locks) await navigator.locks.request('coink-strategy:' + key, reserve);
  else reserve();
}
