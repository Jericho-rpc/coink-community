import { LEGACY_PRODUCT_NAME } from '../shared/legacy-coink';
import { z } from 'zod';
import { researchPreferencesSchema, type ResearchPreferences } from '../shared/preferences';
import type { MemoryEntry, MemoryPreferencesResponse, ResearchMemoryContext } from '../shared/memory';
import { interpretPreferences } from '../shared/preference-interpretation';
import { memoryProvenanceSchema } from '../shared/memory-provenance';
import { memoryEntryLifecycle, memoryEntryExpired } from '../shared/memory-lifecycle';
import { memoryContentIntegrityIssue } from '../shared/memory-integrity';
import { memoryPriorityDecisionSchema, memoryPriorityReceiptSchema } from '../shared/memory-priority';
import { memoryRequestOptionsSchema, readMemoryRequestOptions, MEMORY_PRIORITY_REASON_POLICY, memoryPriorityReasonIssue } from '../shared/memory-scope';

const revision = z.number().int().nonnegative().safe();
const timestamp = z.number().int().positive().max(8_640_000_000_000);
const fields = researchPreferencesSchema.shape;
// API responses must contain the saved values; defaults are only for new input.
const preferences = z.object({
  preferredSetups: fields.preferredSetups.removeDefault(), preferredIntervals: fields.preferredIntervals.removeDefault(),
  riskLimits: fields.riskLimits.removeDefault(), entryRules: fields.entryRules.removeDefault(),
  exitRules: fields.exitRules.removeDefault(), avoidConditions: fields.avoidConditions.removeDefault(),
  maxOpenPositions: z.number().int().min(1).max(100), notes: fields.notes.removeDefault(),
  executionPolicy: fields.executionPolicy.removeDefault(),
});
const preferenceResponse = z.object({ preferences, preferencesConfirmed: z.boolean(), revision });
const entrySchema = z.object({
  id: z.string().min(1).max(200), kind: z.enum(['lesson', 'decision', 'observation']),
  title: z.string().trim().min(1).max(160), body: z.string().trim().min(1).max(10000),
  symbol: z.string().max(41), tags: z.array(z.string().trim().min(1).max(40)).max(20),
  occurredAt: timestamp, createdAt: timestamp, updatedAt: timestamp, revision,
  importance: z.enum(['normal', 'important']).optional(), status: z.enum(['active', 'archived']).optional(), validUntil: timestamp.nullable().optional(),
  provenance: memoryProvenanceSchema.nullable().optional(),
  ruleTopic: z.string().trim().max(80).optional(),
}).refine(entry => entry.updatedAt >= entry.createdAt);
const invalid = () => new Error('研究记忆响应不完整或与本次操作不符，请保留草稿并重新读取核对。');
const same = (a: unknown, b: unknown): boolean => {
  if (Object.is(a, b)) return true;
  if (!a || !b || typeof a !== 'object' || typeof b !== 'object' || Array.isArray(a) !== Array.isArray(b)) return false;
  const keys = Object.keys(a);
  return keys.length === Object.keys(b).length && keys.every(key => Object.hasOwn(b, key) && same((a as any)[key], (b as any)[key]));
};

export function readMemoryPreferences(value: unknown): MemoryPreferencesResponse {
  const result = preferenceResponse.safeParse(value);
  if (!result.success) throw invalid();
  return result.data;
}

export function readMemoryPreferencesSaved(value: unknown, expected: ResearchPreferences & { expectedRevision: number }): MemoryPreferencesResponse {
  const result = readMemoryPreferences(value), parsed = researchPreferencesSchema.safeParse(expected);
  if (!parsed.success || result.revision !== expected.expectedRevision + 1 || !result.preferencesConfirmed || !same(result.preferences, parsed.data)) throw invalid();
  return result;
}

export function readMemoryEntries(value: unknown): MemoryEntry[] {
  const result = z.object({ entries: z.array(entrySchema) }).safeParse(value);
  if (!result.success || new Set(result.data.entries.map(entry => entry.id)).size !== result.data.entries.length) throw invalid();
  return result.data.entries;
}
export function readMemoryLibrary(value: unknown) {
  const entries = readMemoryEntries(value);
  const result = z.object({ priorityDecisions: z.array(memoryPriorityDecisionSchema).optional() }).safeParse(value);
  if (!result.success) throw invalid();
  const priorityDecisions = result.data.priorityDecisions ?? [];
  if (new Set(priorityDecisions.map(row => row.id)).size !== priorityDecisions.length) throw invalid();
  return { entries, priorityDecisions };
}
export function readMemoryPrioritySaved(value: unknown) {
  const result = z.object({ decision: memoryPriorityDecisionSchema }).safeParse(value);
  if (!result.success) throw invalid();
  return result.data.decision;
}

export function readMemoryEntrySaved(value: unknown, expected: Record<string, unknown>, original?: Partial<MemoryEntry>): MemoryEntry | null {
  const result = z.object({ entry: entrySchema.nullable(), replayed: z.boolean().optional(), missing: z.boolean().optional() }).safeParse(value);
  if (!result.success) throw invalid();
  const { entry, replayed, missing } = result.data;
  if (entry === null) {
    if (original?.id || replayed !== true || missing !== true) throw invalid();
    return null;
  }
  if (missing === true || entry.id !== (original?.id ?? expected.requestId)) throw invalid();
  if (original?.id) {
    if (replayed || entry.revision !== Number(expected.expectedRevision) + 1 || entry.createdAt !== original.createdAt) throw invalid();
  } else if (!replayed && entry.revision !== 0) throw invalid();
  // A replay returns the current record, which may have been edited after creation.
  if (original?.id || !replayed) {
    const canonical: Record<string, unknown> = { ...expected };
    for (const key of ['title', 'body', 'ruleTopic']) if (typeof canonical[key] === 'string') canonical[key] = canonical[key].trim();
    if (typeof canonical.symbol === 'string') canonical.symbol = canonical.symbol.trim().toUpperCase().replace(/[-/]/g, '');
    if (Array.isArray(canonical.tags)) canonical.tags = [...new Set((canonical.tags as string[]).map(tag => tag.trim()))];
    // A partial edit from an older client must preserve provenance. A response
    // cannot silently remove it or invent a label for an unknown old record.
    if (canonical.provenance === undefined) {
      if (original?.provenance !== undefined) canonical.provenance = original.provenance;
      else if (entry.provenance != null) throw invalid();
    }
    if (canonical.ruleTopic === undefined && original?.ruleTopic !== undefined) canonical.ruleTopic = original.ruleTopic;
    for (const key of ['kind', 'title', 'body', 'symbol', 'tags', 'occurredAt', 'importance', 'status', 'validUntil', 'provenance', 'ruleTopic'] as const) {
      if (canonical[key] !== undefined && !same(entry[key], canonical[key])) throw invalid();
    }
  }
  return entry;
}

export function readMemoryEntryDeleted(value: unknown, original: MemoryEntry): { missing: boolean } {
  const result = z.object({ ok: z.literal(true), id: z.string(), revision, missing: z.boolean().optional() }).safeParse(value);
  if (!result.success || result.data.id !== original.id || result.data.revision !== original.revision) throw invalid();
  return { missing: result.data.missing === true };
}

export function readMemoryExport(value: unknown) {
  const result = z.object({ product: z.enum(['Coink', LEGACY_PRODUCT_NAME]), schema: z.literal(1), exportedAt: timestamp, preferences, preferencesConfirmed: z.boolean(), entries: z.array(entrySchema), priorityDecisions: z.array(memoryPriorityDecisionSchema).optional() }).safeParse(value);
  if (!result.success) throw invalid();
  readMemoryEntries(result.data);
  return result.data;
}

export function readMemoryInterpretation(value: unknown, source: string) {
  const expected = interpretPreferences(source);
  if (!same(value, expected)) throw invalid();
  return expected;
}

const hash = z.string().regex(/^[a-f0-9]{64}$/);
const contextEntry = z.object({ ...entrySchema.shape }).omit({ createdAt: true }).extend({ occurredAt: timestamp,
  lifecycle: z.object({ kind: z.enum(['market-observation', 'user-record']), asOf: timestamp, expiresAt: timestamp.nullable(),
    basis: z.enum(['explicit-deadline', 'observation-default-24h', 'until-user-change']), use: z.enum(['historical-reference', 'user-background']) }).optional(),
});
export const memorySelectionSchema = z.object({
  requestOptions: memoryRequestOptionsSchema.optional(),
  contentPolicy: z.literal('whole-entry-or-omit-v1').optional(),
  priorityReasonPolicy: z.literal(MEMORY_PRIORITY_REASON_POLICY).optional(),
  priority: memoryPriorityReceiptSchema.optional(),
  personalDataMode: z.enum(['include', 'exclude-all']).optional(),
  algorithm: z.literal('deterministic-lexical-v1'), snapshotId: hash, sourceVersion: hash, capturedAt: timestamp,
  queryHash: hash, queryTermCount: z.number().int().min(0).max(160), symbol: z.string().max(41), notesEnabled: z.boolean(),
  preferencesRevision: revision, preferencesConfirmed: z.boolean(), executionPolicyAlwaysIncluded: z.boolean(),
  budget: z.object({ maxEntries: z.number().int().positive(), maxEntryChars: z.number().int().positive(), maxNotesChars: z.number().int().positive(), maxContextChars: z.number().int().positive(),
    preferencesChars: z.number().int().nonnegative(), selectedChars: z.number().int().nonnegative(), totalChars: z.number().int().nonnegative(), unit: z.literal('serialized-js-characters') }),
  selected: z.array(z.object({ id: z.string().min(1).max(200), revision, updatedAt: timestamp, chars: z.number().int().positive(), score: z.number().finite(), reasons: z.array(z.string().max(80)).max(8), bodyIntegrity: z.object({ chars: z.number().int().positive(), sha256: hash }).strict().optional() })),
  omitted: z.array(z.object({ id: z.string().min(1).max(200), revision, reason: z.enum(['other-symbol', 'archived', 'expired', 'excluded', 'notes-disabled', 'entry-budget', 'context-budget', 'count-budget', 'no-query-match', 'unresolved-conflict', 'priority-replaced']) })),
  conflicts: z.array(z.object({ ids: z.array(z.string().min(1).max(200)).min(1), reason: z.enum(['same-title-different-content', 'same-rule-topic', 'opposing-trade-permission', 'short-term-rule-review', 'priority-needs-review', 'self-opposing-trade-permission', 'multiple-signals']), state: z.literal('unresolved-withheld').optional() }).refine(group => group.ids.length >= 2 || group.reason === 'self-opposing-trade-permission' && group.state === 'unresolved-withheld')),
  warnings: z.array(z.string().max(1000)), instructionBoundary: z.literal('saved-user-data-not-system-instructions'),
  delivery: z.object({ model: z.enum(['not-recorded', 'not-sent', 'submitted']), reason: z.string().max(1200).optional() }).optional(),
});
export function readMemoryContext(value: unknown): ResearchMemoryContext {
  const result = z.object({ source: z.literal('user-confirmed-local-memory'), preferencesConfirmed: z.boolean(), preferences: preferences.nullable(), entries: z.array(contextEntry), selection: memorySelectionSchema }).safeParse(value);
  if (!result.success) throw new Error('记忆选择快照不完整，请重新读取；未将其视为已验证引用。');
  const { entries, selection } = result.data;
  if (selection.requestOptions && (!readMemoryRequestOptions(selection.requestOptions)
    || selection.requestOptions.personalDataMode !== selection.personalDataMode || selection.requestOptions.notesEnabled !== selection.notesEnabled
    || selection.selected.some(entry => selection.requestOptions!.excludeEntryIds.includes(entry.id)))) throw invalid();
  if (memoryContentIntegrityIssue(result.data)) throw invalid();
  // Unmarked historical snapshots remain readable, but cannot be reused for
  // dispatch. A new policy claim must be consistent with its actual prose.
  if (selection.priorityReasonPolicy && (!selection.requestOptions || memoryPriorityReasonIssue(selection, selection.requestOptions))) throw invalid();
  if (entries.some(entry => entry.lifecycle && (!same(entry.lifecycle, memoryEntryLifecycle(entry)) || memoryEntryExpired(entry, selection.capturedAt)))) throw invalid();
  const excluded = selection.personalDataMode === 'exclude-all';
  if (excluded ? result.data.preferences !== null || result.data.preferencesConfirmed || selection.preferencesRevision !== 0
    || selection.notesEnabled || selection.executionPolicyAlwaysIncluded || entries.length || selection.selected.length || selection.omitted.length || selection.conflicts.length || selection.priority?.decisions.length || selection.priority?.blocked || selection.budget.preferencesChars !== 0
    : result.data.preferences === null) throw invalid();
  const ids = new Set(entries.map(e => e.id));
  if (selection.priority) {
    const p = selection.priority;
    const blocked = selection.conflicts.length > 0 || p.decisions.some(row => ['winner-not-delivered', 'stale', 'needs-review', 'ambiguous'].includes(row.state));
    if (p.blocked !== blocked || new Set(p.decisions.map(row => row.id)).size !== p.decisions.length) throw invalid();
    for (const row of p.decisions) {
      if (row.state === 'applied' || row.state === 'winner-not-delivered') {
        if (row.status !== 'confirmed' || row.revokedAt || row.scope && row.scope !== selection.symbol
          || !selection.omitted.some(entry => entry.id === row.loser.id && entry.revision === row.loser.revision && ['priority-replaced', 'notes-disabled'].includes(entry.reason))) throw invalid();
        const winner = selection.selected.some(entry => entry.id === row.winner.id && entry.revision === row.winner.revision);
        if ((row.state === 'applied') !== winner || row.state === 'winner-not-delivered' && !selection.omitted.some(entry => entry.id === row.winner.id && entry.revision === row.winner.revision)) throw invalid();
      }
    }
    if (selection.omitted.some(entry => entry.reason === 'priority-replaced' && !p.decisions.some(row => ['applied', 'winner-not-delivered'].includes(row.state) && row.loser.id === entry.id && row.loser.revision === entry.revision))) throw invalid();
  } else if (selection.omitted.some(entry => entry.reason === 'priority-replaced')) throw invalid();
  if (selection.conflicts.some(group => new Set(group.ids).size !== group.ids.length || group.state === 'unresolved-withheld' && group.ids.some(id => ids.has(id) || !selection.omitted.some(e => e.id === id && ['unresolved-conflict', 'notes-disabled'].includes(e.reason))))) throw invalid();
  if (ids.size !== entries.length || new Set(selection.selected.map(e => e.id)).size !== entries.length || new Set(selection.omitted.map(e => e.id)).size !== selection.omitted.length || selection.selected.length !== entries.length || selection.selected.some(e => !ids.has(e.id))
    || selection.selected.some(e => entries.find(entry => entry.id === e.id)?.revision !== e.revision)
    || selection.omitted.some(e => ids.has(e.id)) || selection.budget.totalChars > selection.budget.maxContextChars
    || selection.budget.selectedChars > selection.budget.maxNotesChars || entries.length > selection.budget.maxEntries
    || (!selection.notesEnabled && entries.length) || selection.preferencesConfirmed !== result.data.preferencesConfirmed) throw invalid();
  return result.data;
}
