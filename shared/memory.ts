import type { ResearchPreferences } from './preferences.ts';
import { memoryAssertionNames, type MemoryProvenance } from './memory-provenance.ts';
import { memoryEntryLifecycle, memoryLifecycleText, type MemoryLifecycle } from './memory-lifecycle.ts';

export type MemoryEntry = {
  id: string; kind: 'lesson' | 'decision' | 'observation'; title: string; body: string; symbol: string; tags: string[];
  occurredAt: number; createdAt: number; updatedAt: number; revision: number;
  importance?: 'normal' | 'important'; status?: 'active' | 'archived'; validUntil?: number | null;
  ruleTopic?: string;
  provenance?: MemoryProvenance | null;
};
export type MemoryOmissionReason = 'other-symbol' | 'archived' | 'expired' | 'excluded' | 'notes-disabled' | 'entry-budget' | 'context-budget' | 'count-budget' | 'no-query-match' | 'unresolved-conflict' | 'priority-replaced';
export type MemoryConflict = { ids: string[]; reason: 'same-title-different-content' | 'same-rule-topic' | 'opposing-trade-permission' | 'short-term-rule-review' | 'priority-needs-review' | 'self-opposing-trade-permission' | 'multiple-signals'; state?: 'unresolved-withheld' };
export type MemorySelection = {
  requestOptions?: import('./memory-scope.ts').MemoryRequestOptions;
  contentPolicy?: 'whole-entry-or-omit-v1';
  priorityReasonPolicy?: 'withheld-under-note-exclusions-v1';
  personalDataMode?: 'include' | 'exclude-all';
  algorithm: 'deterministic-lexical-v1'; snapshotId: string; sourceVersion: string; capturedAt: number;
  queryHash: string; queryTermCount: number; symbol: string; notesEnabled: boolean; preferencesRevision: number;
  preferencesConfirmed: boolean; executionPolicyAlwaysIncluded: boolean;
  budget: { maxEntries: number; maxEntryChars: number; maxNotesChars: number; maxContextChars: number; preferencesChars: number; selectedChars: number; totalChars: number; unit: 'serialized-js-characters' };
  selected: { id: string; revision: number; updatedAt: number; chars: number; score: number; reasons: string[]; bodyIntegrity?: { chars: number; sha256: string } }[];
  omitted: { id: string; revision: number; reason: MemoryOmissionReason }[];
  conflicts: MemoryConflict[];
  priority?: import('./memory-priority.ts').MemoryPriorityReceipt;
  warnings: string[];
  instructionBoundary: 'saved-user-data-not-system-instructions';
  delivery?: { model: 'not-recorded' | 'not-sent' | 'submitted'; reason?: string };
};
export type MemoryContextEntry = Pick<MemoryEntry, 'id' | 'kind' | 'title' | 'body' | 'symbol' | 'tags' | 'updatedAt' | 'revision' | 'importance' | 'status' | 'validUntil' | 'occurredAt' | 'provenance' | 'ruleTopic'> & { lifecycle?: MemoryLifecycle };
export type ResearchMemoryContext = {
  source: 'user-confirmed-local-memory'; preferencesConfirmed: boolean; preferences: ResearchPreferences | null;
  entries: MemoryContextEntry[]; selection: MemorySelection;
};
export type MemoryPreferencesResponse = { preferences: ResearchPreferences; preferencesConfirmed: boolean; revision: number };
export const memoryEntryNames: Record<MemoryEntry['kind'], string> = { lesson: '经验教训', decision: '决策记录', observation: '市场观察' };
export function memoryEntriesMarkdown(entries: MemoryEntry[]): string {
  return ['# Coink 研究记忆', '', ...entries.flatMap(entry => [
    `## ${entry.title}`, '', `${memoryEntryNames[entry.kind]} · ${entry.symbol || '通用'} · ${new Date((entry.occurredAt ?? entry.createdAt) * 1000).toISOString()}`, '',
    memoryLifecycleText(memoryEntryLifecycle(entry)), '',
    ...(entry.ruleTopic ? [`规则主题：${entry.ruleTopic}`, ''] : []),
    ...(entry.provenance ? [`性质：${memoryAssertionNames[entry.provenance.assertion]}`, '', `原来源（用户提供）：${entry.provenance.source}`, '', ...(entry.provenance.verification ? [`验证依据（用户提供，未经系统认证）：${entry.provenance.verification}`, ''] : [])] : ['来源与认识状态：未知', '']),
    entry.body, '', entry.tags.map(tag => `#${tag}`).join(' '), '', '---', '',
  ])].join('\n');
}
