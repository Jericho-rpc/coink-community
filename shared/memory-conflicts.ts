import type { MemoryEntry, MemoryConflict, MemorySelection } from './memory.ts';
import { memoryEntryExpired } from './memory-lifecycle.ts';

const textKey = (text: string) => text.normalize('NFKC').toLowerCase().replace(/\s+/g, ' ').trim();
// Body case is meaningful, e.g. 1M (month) versus 1m (minute).
const bodyKey = (text: string) => text.normalize('NFKC').replace(/\s+/g, ' ').trim();
export const memoryScopeKey = (symbol: string) => symbol.trim().toUpperCase().replace(/[-/]/g, '');
const assetKey = (symbol: string) => memoryScopeKey(symbol).replace(/(?:USDT|USDC|BUSD|USD)$/, '');
const overlaps = (a: MemoryEntry, b: MemoryEntry) => !a.symbol || !b.symbol || memoryScopeKey(a.symbol) === memoryScopeKey(b.symbol);
export const memoryConflictNames: Record<MemoryConflict['reason'], string> = {
  'same-title-different-content': '同标题不同内容', 'same-rule-topic': '同规则主题不同内容',
  'opposing-trade-permission': '明确允许与禁止交易的表达', 'multiple-signals': '多种冲突线索',
  'self-opposing-trade-permission': '同一条记忆内的允许与禁止交易表达',
  'short-term-rule-review': '短线禁止与条件允许需要核对', 'priority-needs-review': '替代决定需要重新核对',
};
export const memoryConflictWarning = '记忆规则优先级尚未确定，或替代规则的完整正文未提供，本轮不能据此解除限制。请在个人记忆核对完整内容、适用范围和有效期，明确确认替代关系或编辑、归档相关记录，再发起新请求。';

// A review signal, never an executable conditional permission. This finite
// vocabulary covers the original short-term example without guessing triggers.
function shortTermSignals(entry: MemoryEntry): Set<'ban' | 'allow'> {
  const text = entry.body.normalize('NFKC');
  if (/[“”"'「」『』]|曾经|过去|历史|以前|例如|假设|并非|不再|不是/u.test(text)) return new Set();
  const signals = new Set<'ban' | 'allow'>();
  if (/(?:禁止|不允许|不得|不做|不进行)[^。；;\n]{0,45}(?:短线|日内)(?:交易|操作)?/u.test(text)) signals.add('ban');
  if (/(?<!不)(?:允许|可以)[^。；;\n]{0,45}(?:短线|日内)(?:交易|操作)?/u.test(text)) signals.add('allow');
  return signals;
}

// Deliberately narrow: only complete, unconditional clauses. Negation, quotes,
// history and conditional prose are not interpreted as trading permission.
// Different wording can be linked explicitly with ruleTopic instead.
function permissions(entry: MemoryEntry): { asset: string; allow: boolean }[] {
  if (/[“”"'「」『』]|并非|不再|不是|如果|只有|除非|当|曾经|过去|历史|之前|以前|例如|假设|若|待|后|时|前|才能|仅在|除外/u.test(entry.body)) return [];
  const result: { asset: string; allow: boolean }[] = [];
  for (const clause of entry.body.normalize('NFKC').split(/[，,。.;；!！?？\n]/u)) {
    const match = clause.trim().match(/^(禁止|不允许|不得|不|允许|可以)\s*(?:交易\s*([A-Za-z][A-Za-z0-9/-]{1,40})?|开立\s*([A-Za-z][A-Za-z0-9/-]{1,40})\s*交易|([A-Za-z][A-Za-z0-9/-]{1,40})\s*交易)$/u);
    if (!match) continue;
    const named = match[2] || match[3] || match[4];
    const asset = named ? assetKey(named) : entry.symbol ? assetKey(entry.symbol) : '*';
    if (asset) result.push({ asset, allow: match[1] === '允许' || match[1] === '可以' });
  }
  return result;
}

/** Full applicable library, before query, priority, exclusions and budgets. */
export function findMemoryConflicts(entries: readonly MemoryEntry[], symbol?: string, at = Math.floor(Date.now() / 1000)): MemoryConflict[] {
  const target = symbol === undefined ? undefined : memoryScopeKey(symbol);
  const active = entries.filter(e => e.status !== 'archived' && !memoryEntryExpired(e, at)
    && (target === undefined || !e.symbol || memoryScopeKey(e.symbol) === target)).sort((a, b) => a.id.localeCompare(b.id));
  const parsed = new Map(active.map(e => [e.id, permissions(e)]));
  const shortTerm = new Map(active.map(e => [e.id, shortTermSignals(e)]));
  const opposite = (x: { asset: string; allow: boolean }, y: { asset: string; allow: boolean }) => x.allow !== y.allow && (x.asset === '*' || y.asset === '*' || x.asset === y.asset);
  const links: { a: string; b: string; reason: MemoryConflict['reason'] }[] = [];
  for (const entry of active) if (parsed.get(entry.id)!.some(x => parsed.get(entry.id)!.some(y => opposite(x, y)))) {
    links.push({ a: entry.id, b: entry.id, reason: 'self-opposing-trade-permission' });
  }
  for (let i = 0; i < active.length; i++) for (let j = i + 1; j < active.length; j++) {
    const a = active[i], b = active[j];
    if (!overlaps(a, b) || bodyKey(a.body) === bodyKey(b.body)) continue;
    const reason: MemoryConflict['reason'] | undefined = a.ruleTopic?.trim() && b.ruleTopic?.trim() && textKey(a.ruleTopic) === textKey(b.ruleTopic) ? 'same-rule-topic'
      : textKey(a.title) === textKey(b.title) ? 'same-title-different-content'
        : parsed.get(a.id)!.some(x => parsed.get(b.id)!.some(y => opposite(x, y))) ? 'opposing-trade-permission'
          : (shortTerm.get(a.id)!.has('ban') && shortTerm.get(b.id)!.has('allow') || shortTerm.get(b.id)!.has('ban') && shortTerm.get(a.id)!.has('allow')) ? 'short-term-rule-review' : undefined;
    if (reason) links.push({ a: a.id, b: b.id, reason });
  }
  const groups: MemoryConflict[] = [], visited = new Set<string>();
  for (const link of links) {
    if (visited.has(link.a)) continue;
    const ids = new Set([link.a]), reasons = new Set<MemoryConflict['reason']>();
    let growing = true;
    while (growing) { growing = false; for (const edge of links) if (ids.has(edge.a) || ids.has(edge.b)) {
      if (!ids.has(edge.a) || !ids.has(edge.b)) growing = true;
      ids.add(edge.a); ids.add(edge.b); reasons.add(edge.reason);
    } }
    ids.forEach(id => visited.add(id));
    groups.push({ ids: [...ids].sort(), reason: reasons.size === 1 ? [...reasons][0] : 'multiple-signals', state: 'unresolved-withheld' });
  }
  return groups;
}

export function hasUnresolvedMemoryConflicts(memory?: { selection?: Pick<MemorySelection, 'personalDataMode' | 'conflicts' | 'priority'> }): boolean {
  return memory?.selection?.personalDataMode !== 'exclude-all' && Boolean(memory?.selection?.conflicts.length || memory?.selection?.priority?.blocked);
}
