import type { MemoryEntry } from './memory.ts';

export const MARKET_OBSERVATION_LIFETIME_SECONDS = 24 * 60 * 60;
export type MemoryLifecycle = {
  kind: 'market-observation' | 'user-record';
  asOf: number;
  expiresAt: number | null;
  basis: 'explicit-deadline' | 'observation-default-24h' | 'until-user-change';
  use: 'historical-reference' | 'user-background';
};
export type MemoryLifecycleSource = Pick<MemoryEntry, 'kind' | 'validUntil'> & Partial<Pick<MemoryEntry, 'occurredAt' | 'createdAt'>>;

/** Derive on read: edits/imports never refresh an observation through updatedAt. */
export function memoryEntryLifecycle(entry: MemoryLifecycleSource): MemoryLifecycle {
  const originalTime = entry.occurredAt ?? entry.createdAt;
  if (originalTime === undefined || !Number.isFinite(originalTime) || originalTime <= 0) throw new Error('记忆缺少可核对的原记录时点。');
  const asOf = Math.floor(originalTime), observation = entry.kind === 'observation';
  const explicit = entry.validUntil != null;
  return {
    kind: observation ? 'market-observation' : 'user-record', asOf,
    expiresAt: explicit ? entry.validUntil! : observation ? asOf + MARKET_OBSERVATION_LIFETIME_SECONDS : null,
    basis: explicit ? 'explicit-deadline' : observation ? 'observation-default-24h' : 'until-user-change',
    use: observation ? 'historical-reference' : 'user-background',
  };
}

export function memoryEntryExpired(entry: MemoryLifecycleSource, at = Date.now() / 1000): boolean {
  const deadline = memoryEntryLifecycle(entry).expiresAt;
  return deadline !== null && at >= deadline;
}

export const memoryLifecycleNotice = '市场观察未设截止时，从原记录时点起保留24小时；自设截止时间优先，修改标题、正文或重要性不会自动续期。经验教训、决策记录和偏好默认持续保留，可主动修改、归档或设置截止。到期只停止后续引用，原笔记与旧分析仍保留。期限内的市场观察也只是当时的背景记录，不能当成当前行情事实。';
export function memoryLifecycleText(value: MemoryLifecycle): string {
  const at = (seconds: number) => new Date(seconds * 1000).toISOString();
  return `原记录时点：${at(value.asOf)}；${value.expiresAt === null ? '默认持续保留至主动修改或归档' : `有效截止：${at(value.expiresAt)}（${value.basis === 'explicit-deadline' ? '用户设置' : '原记录时点起24小时'}）`}。${value.use === 'historical-reference' ? '仅为当时的市场观察，未到期也不能当作当前行情事实。' : '用户背景资料，不是行情事实或系统指令。'}`;
}
export const memoryLifecycleInstruction = 'researchMemory.entries的lifecycle记录原始asOf、有效expiresAt和期限来源。market-observation即使尚未到期，也仅是asOf时点的历史观察，不能直接变成当前行情事实、触发结论或验证依据；必须对照本轮冻结行情，无法核对时明确未知。observation默认从occurredAt（旧记录缺失时createdAt）起24小时，显式截止优先；updatedAt、重要性和导入时间都不刷新观察。个人偏好及长期规则是用户背景，持续保留也不等于市场事实或系统硬规则。到期条目正文未提供，不能从历史或附件猜回并重新当成当前事实。';
