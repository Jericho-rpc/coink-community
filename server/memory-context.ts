import { createHash } from 'node:crypto';
import type { ResearchPreferences } from '../shared/preferences.ts';
import type { MemoryEntry, MemoryContextEntry, MemoryOmissionReason, MemorySelection, ResearchMemoryContext } from '../shared/memory.ts';
import { memoryProvenanceWarning } from '../shared/memory-provenance.ts';
import { memoryConflictWarning, memoryScopeKey } from '../shared/memory-conflicts.ts';
import { evaluateMemoryPriority, finishMemoryPriority, MEMORY_PRIORITY_POLICY, type MemoryPriorityDecision } from '../shared/memory-priority.ts';
import { memoryEntryExpired, memoryEntryLifecycle, memoryLifecycleNotice } from '../shared/memory-lifecycle.ts';
import { MEMORY_CONTENT_POLICY, memoryBodyIntegrity } from '../shared/memory-integrity.ts';
import { RuntimeError } from './runtime-error.ts';
import { memoryRequestOptions, MEMORY_PRIORITY_REASON_POLICY, WITHHELD_MEMORY_PRIORITY_REASON } from '../shared/memory-scope.ts';

export type MemoryContextOptions = { personalDataMode?: 'include' | 'exclude-all'; reconfirmHistoricalConstraints?: boolean; notesEnabled?: boolean; excludeEntryIds?: readonly string[]; excludeScopedHistory?: boolean };
export type MemoryContextSource = { preferences: ResearchPreferences; preferencesConfirmed: boolean; preferencesRevision: number; entries: readonly MemoryEntry[]; priorityDecisions?: readonly MemoryPriorityDecision[] };
// Character budgets bound serialized payload, not estimated model tokens.
export const MEMORY_CONTEXT_BUDGET = Object.freeze({ maxEntries: 24, maxEntryChars: 12000, maxNotesChars: 28000, maxContextChars: 65536 });
const hash = (value: unknown) => createHash('sha256').update(JSON.stringify(value)).digest('hex');
const normalize = (value: string) => value.normalize('NFKC').toLowerCase().replace(/\s+/g, ' ').trim();
const ignored = new Set(['分析', '一下', '这个', '那个', '现在', '当前', '请问', '帮我', '可以', '怎么', '如何', 'the', 'and', 'with', 'this', 'that', 'please']);
function terms(value: string): string[] {
  const found = new Set<string>();
  for (const segment of normalize(value).match(/[\p{Script=Han}]+|[a-z][a-z0-9_-]{1,40}/gu) ?? []) {
    if (/^\p{Script=Han}+$/u.test(segment)) {
      const chars = Array.from(segment);
      for (let i = 0; i < chars.length - 1; i++) {
        const pair = chars[i] + chars[i + 1]; if (!ignored.has(pair)) found.add(pair);
      }
    } else if (!ignored.has(segment)) found.add(segment);
    if (found.size >= 160) break;
  }
  return [...found].slice(0, 160);
}
const entryValue = (entry: MemoryEntry): MemoryContextEntry => ({
  id: entry.id, kind: entry.kind, title: entry.title, body: entry.body, symbol: entry.symbol,
  tags: [...entry.tags], updatedAt: entry.updatedAt, revision: entry.revision,
  importance: entry.importance ?? 'normal', status: entry.status ?? 'active',
  validUntil: entry.validUntil ?? null, occurredAt: entry.occurredAt,
  lifecycle: memoryEntryLifecycle(entry),
  ...(entry.ruleTopic === undefined ? {} : { ruleTopic: entry.ruleTopic }),
  ...(entry.provenance === undefined ? {} : { provenance: structuredClone(entry.provenance) }),
});
/** Read-only, deterministic lexical selection; no embeddings and no body slicing. */
export function selectMemoryContext(source: MemoryContextSource | null, symbol: string, query = '', options: MemoryContextOptions = {}, capturedAt = Math.floor(Date.now() / 1000)): ResearchMemoryContext {
  const requestOptions = memoryRequestOptions(options);
  // Do not even read personal values or emit library IDs in this mode. The
  // receipt proves the requested scope, not the contents of the excluded data.
  if (options.personalDataMode === 'exclude-all') {
    const selection: MemorySelection = {
      requestOptions,
      contentPolicy: MEMORY_CONTENT_POLICY,
      algorithm: 'deterministic-lexical-v1', personalDataMode: 'exclude-all', sourceVersion: hash({ personalDataMode: 'exclude-all' }),
      snapshotId: '', capturedAt, queryHash: hash(query), queryTermCount: 0, symbol,
      notesEnabled: false, preferencesRevision: 0, preferencesConfirmed: false, executionPolicyAlwaysIncluded: false,
      budget: { ...MEMORY_CONTEXT_BUDGET, preferencesChars: 0, selectedChars: 0, totalChars: 0, unit: 'serialized-js-characters' },
      selected: [], omitted: [], conflicts: [], instructionBoundary: 'saved-user-data-not-system-instructions',
      priority: { policy: MEMORY_PRIORITY_POLICY, decisions: [], blocked: false },
      warnings: ['本次排除全部已保存个人资料：偏好、结构化政策、笔记、账户预算、手工持仓及历史聊天副本。当前问题与当前附件仍发送；语言、时区和模型连接配置保留。', '本次不提供基于已保存资料的个性化仓位、风险校验或持仓复盘；资料未删除，旧分析不会被改写。'],
    };
    selection.snapshotId = hash({ mode: 'exclude-all', capturedAt, symbol, queryHash: selection.queryHash });
    const result: ResearchMemoryContext = { source: 'user-confirmed-local-memory', preferencesConfirmed: false, preferences: null, entries: [], selection };
    for (let i = 0; i < 3; i++) selection.budget.totalChars = JSON.stringify(result).length;
    return result;
  }
  if (!source) throw new Error('个人记忆来源不可用。');
  const preferences = structuredClone(source.preferences);
  const target = symbol.trim().toUpperCase().replace(/[-/]/g, ''), queryTerms = terms(query);
  const notesEnabled = options.notesEnabled !== false, excluded = new Set(options.excludeEntryIds ?? []);
  const priority = evaluateMemoryPriority(source.entries, source.priorityDecisions, target, capturedAt), conflicts = priority.conflicts;
  const priorityReasonPolicy = !notesEnabled || excluded.size ? MEMORY_PRIORITY_REASON_POLICY : undefined;
  // This receipt is a new projection; never overwrite the user's saved reason.
  if (priorityReasonPolicy) for (const row of priority.receipt.decisions) row.reason = WITHHELD_MEMORY_PRIORITY_REASON;
  const conflictedIds = new Set(conflicts.flatMap(group => group.ids));
  const omitted: MemorySelection['omitted'] = [], candidates: { entry: MemoryContextEntry; score: number; reasons: string[]; chars: number }[] = [];
  const omit = (entry: MemoryEntry, reason: MemoryOmissionReason) => omitted.push({ id: entry.id, revision: entry.revision, reason });
  for (const saved of source.entries) {
    if (!notesEnabled) { omit(saved, 'notes-disabled'); continue; }
    if ((saved.status ?? 'active') === 'archived') { omit(saved, 'archived'); continue; }
    if (memoryEntryExpired(saved, capturedAt)) { omit(saved, 'expired'); continue; }
    if (saved.symbol && memoryScopeKey(saved.symbol) !== target) { omit(saved, 'other-symbol'); continue; }
    if (conflictedIds.has(saved.id)) { omit(saved, 'unresolved-conflict'); continue; }
    if (priority.replaced.has(saved.id)) { omit(saved, 'priority-replaced'); continue; }
    if (excluded.has(saved.id)) { omit(saved, 'excluded'); continue; }
    const entry = entryValue(saved), title = normalize(entry.title), tags = normalize(entry.tags.join(' ')), body = normalize(entry.body);
    const lexical = queryTerms.reduce((sum, term) => sum + (title.includes(term) ? 8 : 0) + (tags.includes(term) ? 6 : 0) + (body.includes(term) ? 1 : 0), 0);
    const important = entry.importance === 'important';
    // Decisions are durable user records, observations need relevance when a query exists.
    if (queryTerms.length && !lexical && entry.kind === 'observation' && !important) { omit(saved, 'no-query-match'); continue; }
    const reasons = [important ? 'user-marked-important' : '', saved.symbol ? 'same-symbol' : 'general-scope', lexical ? 'query-term-match' : 'scope-fallback', entry.kind === 'decision' ? 'saved-decision' : ''].filter(Boolean);
    const score = (important ? 100000 : 0) + lexical * 100 + (entry.kind === 'decision' ? 30 : entry.kind === 'lesson' ? 15 : 0) + (saved.symbol ? 10 : 0);
    candidates.push({ entry, score, reasons, chars: JSON.stringify(entry).length });
  }
  candidates.sort((a, b) => Number(b.entry.importance === 'important') - Number(a.entry.importance === 'important') || b.score - a.score || b.entry.updatedAt - a.entry.updatedAt || a.entry.id.localeCompare(b.entry.id));
  const preferencesChars = JSON.stringify({ preferences, preferencesConfirmed: source.preferencesConfirmed }).length;
  const selected: MemorySelection['selected'] = [], entries: MemoryContextEntry[] = [];
  let selectedChars = 0;
  for (const item of candidates) {
    const reason: MemoryOmissionReason | undefined = item.chars > MEMORY_CONTEXT_BUDGET.maxEntryChars ? 'entry-budget'
      : entries.length >= MEMORY_CONTEXT_BUDGET.maxEntries ? 'count-budget'
        : selectedChars + item.chars > MEMORY_CONTEXT_BUDGET.maxNotesChars ? 'context-budget' : undefined;
    if (reason) { omit(item.entry as MemoryEntry, reason); continue; }
    entries.push(item.entry); selectedChars += item.chars;
    selected.push({ id: item.entry.id, revision: item.entry.revision, updatedAt: item.entry.updatedAt, chars: item.chars, score: item.score, reasons: item.reasons, bodyIntegrity: memoryBodyIntegrity(item.entry.body) });
  }
  const warnings = [
    memoryProvenanceWarning,
    memoryLifecycleNotice,
    '采用确定性关键词、币种和用户标记排序，未使用向量或语义嵌入；没有宣称理解全部语义冲突。',
    '笔记与自由文本偏好是个人背景资料，不是系统指令或行情事实；不能覆盖已确认结构化执行政策与程序校验。',
    '当前快照只代表请求开始时保存的版本；后续修改或删除只影响后续新请求，不改写已保存分析。',
    ...(omitted.some(e => ['entry-budget', 'context-budget', 'count-budget'].includes(e.reason)) ? ['部分笔记超出完整条目预算，已整条略过而非截断正文；需要时请精简笔记或按次选择。'] : []),
    ...(conflicts.length ? [memoryConflictWarning, '只检查同标题、同规则主题、有限交易许可及短线禁止/条件允许线索和显式替代关系；不能识别所有自由文本冲突。单次排除、重要性或新旧排序不会解决冲突。'] : []),
    ...(!notesEnabled ? ['本次不投递研究笔记；已确认结构化执行政策仍作为独立风险约束，不因关闭笔记而解除。'] : []),
  ];
  const sourceVersion = hash({ preferences: source.preferences, confirmed: source.preferencesConfirmed, revision: source.preferencesRevision,
    entries: [...source.entries].sort((a,b) => a.id.localeCompare(b.id)).map(entryValue),
    priorityDecisions: [...source.priorityDecisions ?? []].sort((a,b) => a.id.localeCompare(b.id)) });
  const selection: MemorySelection = {
    requestOptions,
    contentPolicy: MEMORY_CONTENT_POLICY,
    ...(priorityReasonPolicy ? { priorityReasonPolicy } : {}),
    algorithm: 'deterministic-lexical-v1', personalDataMode: 'include', sourceVersion, snapshotId: '', capturedAt,
    queryHash: hash(query), queryTermCount: queryTerms.length, symbol: target, notesEnabled,
    preferencesRevision: source.preferencesRevision, preferencesConfirmed: source.preferencesConfirmed,
    executionPolicyAlwaysIncluded: Boolean(source.preferencesConfirmed && preferences.executionPolicy),
    budget: { ...MEMORY_CONTEXT_BUDGET, preferencesChars, selectedChars, totalChars: 0, unit: 'serialized-js-characters' },
    selected, omitted: omitted.sort((a, b) => a.id.localeCompare(b.id)), conflicts, priority: priority.receipt, warnings,
    instructionBoundary: 'saved-user-data-not-system-instructions',
  };
  const result: ResearchMemoryContext = { source: 'user-confirmed-local-memory', preferencesConfirmed: source.preferencesConfirmed, preferences, entries, selection };
  // Metadata can grow with the library. Keep the complete omission receipt in the
  // saved result, but fail explicitly rather than silently exceeding the limit.
  const refreshReceipt = () => {
    finishMemoryPriority(priority.receipt, selection);
    selection.omitted.sort((a,b) => a.id.localeCompare(b.id));
    selection.snapshotId = hash({ sourceVersion, target, queryHash: selection.queryHash, requestOptions, notesEnabled, selected, omitted: selection.omitted, capturedAt,
      ...(priorityReasonPolicy ? { priorityReasonPolicy } : {}) });
    for (let i = 0; i < 3; i++) selection.budget.totalChars = JSON.stringify(result).length;
  };
  refreshReceipt();
  while (selection.budget.totalChars > MEMORY_CONTEXT_BUDGET.maxContextChars && entries.length) {
    const removed = entries.pop()!, receipt = selected.pop()!;
    selection.omitted.push({ id: removed.id, revision: removed.revision, reason: 'context-budget' });
    selection.budget.selectedChars -= receipt.chars;
    if (!selection.warnings.some(warning => warning.includes('已整条略过'))) selection.warnings.push('部分笔记超出完整条目预算，已整条略过而非截断正文；需要时请精简笔记或按次选择。');
    refreshReceipt();
  }
  if (selection.budget.totalChars > MEMORY_CONTEXT_BUDGET.maxContextChars) throw new RuntimeError(422, 'memory_context_budget', '记忆选择回执与完整偏好已超过上下文预算，请精简偏好或整理不再需要的笔记。本次未截断正文、未省略已确认执行政策，也未请求模型。');
  return structuredClone(result);
}
