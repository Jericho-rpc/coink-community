import { Buffer } from 'node:buffer';
import { MEMORY_LIMIT_BYTES, WORKSPACE_LIMIT_BYTES, type StorageUsage } from '../shared/storage-budget.ts';
import { serializeStoredObject, type Store } from './store.ts';
import { RuntimeError } from './runtime-error.ts';

export function memoryStorageUsage(serialized: string, counts: Record<string, number>): StorageUsage {
  const usedBytes = Buffer.byteLength(serialized, 'utf8');
  return { kind: 'memory', unit: 'utf8-bytes', usedBytes, limitBytes: MEMORY_LIMIT_BYTES,
    enforcement: 'hard-limit', overLimit: usedBytes > MEMORY_LIMIT_BYTES, counts,
    notice: '个人记忆按保存后的 UTF-8 JSON 字节计量，上限2MiB，包含偏好、笔记和幂等回执。超限修改在写入前拒绝；既有超限资料仍可读取、导出和逐步缩减。这不是模型上下文用量或整个站点的存储额度。' };
}
export class MemoryStorageLimitError extends RuntimeError {
  constructor(readonly usage: StorageUsage) {
    super(413, 'memory_storage_limit', '个人记忆超过2MiB保存上限，本次修改未保存。请先导出并缩减笔记；已保存资料保持可读。');
  }
}
export function assertMemoryStorageCandidate(candidate: StorageUsage, currentBytes: number) {
  // Existing oversized files remain exportable and can shrink in several edits.
  if (candidate.overLimit && candidate.usedBytes >= currentBytes) throw new MemoryStorageLimitError(candidate);
}
export function workspaceStorageUsage(store: Store): StorageUsage {
  const data = store.data, usedBytes = Buffer.byteLength(serializeStoredObject(data, 2), 'utf8');
  const counts = Object.fromEntries(Object.entries(data).filter(([, value]) => Array.isArray(value)).map(([key, value]) => [key, (value as unknown[]).length]));
  counts.messages = data.sessions.reduce((sum, session) => sum + session.messages.length, 0);
  return { kind: 'workspace', unit: 'utf8-bytes', usedBytes, limitBytes: WORKSPACE_LIMIT_BYTES,
    enforcement: 'hard-limit', overLimit: usedBytes > WORKSPACE_LIMIT_BYTES, counts,
    notice: '工作区按保存后的 UTF-8 JSON 字节计量，上限16MiB；超限增长在写文件前拒绝，既有超限资料仍可读取、导出及分步缩减。新保存文件同时不得超过24MiB安全读取边界。当前统计不包含个人记忆、订单流、账户数据库、临时文件和其他用户，也不代表整个Cloudflare的总容量验收。' };
}
