import { z } from 'zod';
import type { MemoryConflict, MemoryEntry, MemorySelection } from './memory.ts';
import { findMemoryConflicts, memoryScopeKey } from './memory-conflicts.ts';
import { memoryEntryExpired } from './memory-lifecycle.ts';
import { MEMORY_PRIORITY_REASON_POLICY } from './memory-scope.ts';

const ref = z.object({ id: z.string().min(1).max(200), revision: z.number().int().nonnegative().safe() }).strict();
const time = z.number().int().positive().max(8_640_000_000_000);
export const memoryPriorityScopeSchema = z.string().trim().max(41).transform(memoryScopeKey)
  .refine(value => !value || /^[\p{L}\p{N}]{2,40}$/u.test(value));
export const memoryPriorityDecisionSchema = z.object({
  id: z.string().uuid(), winner: ref, loser: ref, scope: memoryPriorityScopeSchema,
  reason: z.string().trim().min(1).max(1000), confirmedAt: time,
  status: z.enum(['confirmed', 'needs-review']), revokedAt: time.optional(),
}).strict().refine(row => row.winner.id !== row.loser.id && (!row.revokedAt || row.revokedAt >= row.confirmedAt));
export type MemoryPriorityDecision = z.infer<typeof memoryPriorityDecisionSchema>;
export const memoryPriorityConfirmSchema = z.object({ requestId: z.string().uuid(), winner: ref, loser: ref,
  scope: memoryPriorityScopeSchema, reason: z.string().trim().min(1).max(1000), confirm: z.literal(true) }).strict();
export const MEMORY_PRIORITY_POLICY = 'explicit-version-scope-v1' as const;
export const memoryPriorityStateSchema = z.enum(['applied', 'winner-not-delivered', 'stale', 'needs-review', 'revoked', 'inactive', 'other-scope', 'ambiguous']);
export type MemoryPriorityRow = MemoryPriorityDecision & { state: z.infer<typeof memoryPriorityStateSchema> };
export type MemoryPriorityReceipt = { policy: typeof MEMORY_PRIORITY_POLICY; decisions: MemoryPriorityRow[]; blocked: boolean };
export const memoryPriorityReceiptSchema = z.object({ policy: z.literal(MEMORY_PRIORITY_POLICY),
  decisions: z.array(memoryPriorityDecisionSchema.safeExtend({ state: memoryPriorityStateSchema })), blocked: z.boolean() });
export const memoryPriorityStateNames: Record<MemoryPriorityRow['state'], string> = {
  applied: '已按用户决定替代，仅作研究参考', 'winner-not-delivered': '替代正文未提供，计划暂停',
  stale: '绑定版本已变，需重新核对', 'needs-review': '导入决定待重新确认', revoked: '已撤销',
  inactive: '相关笔记已停用、到期或删除', 'other-scope': '不适用本次交易对', ambiguous: '存在多级或重叠决定，需人工整理',
};
const active = (entry: MemoryEntry | undefined, at: number): entry is MemoryEntry => Boolean(entry && entry.status !== 'archived' && !memoryEntryExpired(entry, at));
const inScope = (entry: MemoryEntry, scope: string) => !entry.symbol || memoryScopeKey(entry.symbol) === scope;
export const memoryPriorityScopesOverlap = (a: string, b: string) => !a || !b || a === b;
export function memoryPriorityScopeAllowed(winner: MemoryEntry, loser: MemoryEntry, scope: string) {
  return inScope(winner, scope) && inScope(loser, scope);
}
/** No timestamps or importance ranks choose a winner. Only direct, current,
 * explicit relations can suppress a conflicting entry in their exact scope. */
export function evaluateMemoryPriority(entries: readonly MemoryEntry[], decisions: readonly MemoryPriorityDecision[] = [], symbol = '', at = Math.floor(Date.now() / 1000)) {
  const scope = memoryScopeKey(symbol), byId = new Map(entries.map(entry => [entry.id, entry]));
  const rows: MemoryPriorityRow[] = decisions.map(decision => {
    const winner = byId.get(decision.winner.id), loser = byId.get(decision.loser.id);
    const state: MemoryPriorityRow['state'] = decision.scope && decision.scope !== scope ? 'other-scope'
      : decision.revokedAt ? 'revoked'
        : !active(winner, at) || !active(loser, at) || !inScope(winner, scope) || !inScope(loser, scope) ? 'inactive'
          : decision.status !== 'confirmed' ? 'needs-review'
            : winner.revision !== decision.winner.revision || loser.revision !== decision.loser.revision || !memoryPriorityScopeAllowed(winner, loser, decision.scope) ? 'stale' : 'applied';
    return { ...decision, state };
  });
  const candidates = rows.filter(row => row.state === 'applied');
  for (const row of candidates) if (candidates.some(other => other.id !== row.id && [row.winner.id, row.loser.id].some(id => other.winner.id === id || other.loser.id === id))) row.state = 'ambiguous';
  const replaced = new Set(rows.filter(row => row.state === 'applied').map(row => row.loser.id));
  let conflicts = findMemoryConflicts(entries.filter(entry => !replaced.has(entry.id)), scope, at);
  for (const row of rows.filter(item => ['stale', 'needs-review', 'ambiguous'].includes(item.state))) {
    const ids = [row.winner.id, row.loser.id].sort();
    conflicts.push({ ids, reason: 'priority-needs-review', state: 'unresolved-withheld' });
  }
  // A remaining conflict involving a winner cannot be removed via another edge.
  // Merge linked groups so the entire uncertain component stays withheld.
  conflicts = mergeGroups(conflicts);
  for (const row of rows) if (row.state === 'applied' && conflicts.some(group => group.ids.includes(row.winner.id))) {
    row.state = 'ambiguous'; replaced.delete(row.loser.id);
    conflicts = mergeGroups([...conflicts, { ids: [row.winner.id, row.loser.id], reason: 'priority-needs-review', state: 'unresolved-withheld' }]);
  }
  return { replaced, conflicts, receipt: { policy: MEMORY_PRIORITY_POLICY, decisions: rows, blocked: conflicts.length > 0 } satisfies MemoryPriorityReceipt };
}
function mergeGroups(groups: MemoryConflict[]): MemoryConflict[] {
  const result: MemoryConflict[] = [];
  for (const group of groups) {
    const ids = new Set(group.ids), reasons = new Set([group.reason]);
    for (let i = 0; i < result.length;) {
      if (result[i].ids.some(id => ids.has(id))) { result[i].ids.forEach(id => ids.add(id)); reasons.add(result[i].reason); result.splice(i, 1); i = 0; }
      else i++;
    }
    result.push({ ids: [...ids].sort(), reason: reasons.size === 1 ? [...reasons][0] : 'multiple-signals', state: 'unresolved-withheld' });
  }
  return result.sort((a, b) => a.ids.join(':').localeCompare(b.ids.join(':')));
}
export function finishMemoryPriority(receipt: MemoryPriorityReceipt, selection: Pick<MemorySelection, 'selected' | 'conflicts'>) {
  for (const row of receipt.decisions) if (row.state === 'applied' && !selection.selected.some(entry => entry.id === row.winner.id && entry.revision === row.winner.revision)) row.state = 'winner-not-delivered';
  receipt.blocked = selection.conflicts.length > 0 || receipt.decisions.some(row => ['winner-not-delivered', 'stale', 'needs-review', 'ambiguous'].includes(row.state));
}
type MemoryPriorityContext = { selection?: Pick<MemorySelection, 'personalDataMode' | 'conflicts' | 'priority' | 'priorityReasonPolicy'> };
export function memoryPriorityNotice(memory?: MemoryPriorityContext): string {
  const selection = memory?.selection;
  if (selection?.personalDataMode === 'exclude-all') return '本次未读取已保存规则或替代决定。';
  if (!selection?.priority) return '此旧快照未记录显式替代决定，不能按当前规则补认当时的优先级。';
  const rows = selection.priority.decisions.filter(row => row.state !== 'other-scope');
  return ['记忆优先级：先核对币种、原记录时点与有效期；更新更晚或标为重要不会自动胜出。',
    ...(selection.conflicts.length ? [`仍有 ${selection.conflicts.length} 组未确定优先级，整组正文未采用，请先核对；未据此允许交易。`] : []),
    ...rows.map(row => `${row.scope || '通用'}：${row.winner.id} v${row.winner.revision} 替代 ${row.loser.id} v${row.loser.revision}；${memoryPriorityStateNames[row.state]}；用户决定时间 ${new Date(row.confirmedAt * 1000).toISOString()}；${selection.priorityReasonPolicy === MEMORY_PRIORITY_REASON_POLICY ? row.reason : `理由（用户提供）：${row.reason}`}。`),
    '替代只决定研究参考文本，不证明正文中的入场条件已满足，也不能覆盖已确认结构化政策；未提供正文不表示旧禁令解除。'].join('\n');
}
export const memoryPriorityInstruction = '记忆优先级仅依researchMemory.selection.priority显式回执；不能因新旧、重要性或检索得分自动解除旧规则。applied只决定本次研究引用版本，限scope及绑定revision，不证明有条件许可的条件已满足，不提升为程序交易授权或覆盖结构化政策。conflicts、stale、needs-review、ambiguous或winner-not-delivered必须先核对，不得宣称冲突已解决或交易禁令已解除。缺少priority的旧快照优先级未知。';
/** Finite misleading claims are refused; this is not general semantic proof. */
export function memoryPriorityNarrativeIssues(content: string, memory?: MemoryPriorityContext): string[] {
  const text = content.normalize('NFKC').replace(/“[^”]*”|「[^」]*」|『[^』]*』|"[^"\n]*"|`[^`\n]*`/g, '').replace(/[*_]/g, '');
  for (const clause of text.split(/[。！？!?；;\n]|[，,](?!\d)|但(?:是)?|然而|\bbut\b/i)) {
    if (/^\s*(?:如果|若|假如|假设|例如|if\b)/i.test(clause)) continue;
    const unresolved = !memory?.selection?.priority || memory.selection.priority.blocked || memory.selection.conflicts.length > 0;
    const match = /(?:新(?:的)?规则|最新(?:规则|笔记)|更新(?:得)?(?:更)?晚|重要(?:性|标记)).{0,12}(?:自动优先|自动(?:覆盖|替代|胜出)|优先于旧)|(?:替代(?:决定|关系)|优先级确认).{0,12}(?:证明|代表|保证).{0,12}(?:条件已满足|允许交易|解除(?:旧)?禁令)|(?:旧禁令|交易禁令).{0,5}(?:已|已经).{0,5}解除/u.exec(clause)
      ?? (unresolved ? /(?:记忆|规则).{0,8}冲突.{0,8}(?:已经|已|均已).{0,5}解决/u.exec(clause) : null);
    if (match && !/(?:不能|不会|不应|不得|并非|不代表|没有|未).{0,12}$/u.test(clause.slice(0, match.index)) && !/(?:不能|不会|不得|不代表)/u.test(match[0]))
      return ['不能以更新更晚、重要性或替代决定声称自动优先、条件已满足或交易禁令解除；请说明显式版本、范围与条件仍待核对。'];
  }
  return [];
}
