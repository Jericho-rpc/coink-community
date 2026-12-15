import { z } from 'zod';
import { sha256 } from '@noble/hashes/sha2.js';
import { bytesToHex, utf8ToBytes } from '@noble/hashes/utils.js';
import type { MemoryEntry } from './memory.ts';
import type { MemoryPriorityDecision } from './memory-priority.ts';
import type { MemoryImportChoice, MemoryImportDocument, MemoryImportRow } from './memory-import.ts';

const ref = z.object({ id: z.string().min(1).max(200), revision: z.number().int().nonnegative().safe() }).strict();
export const memoryImportPriorityOutcomeSchema = z.object({
  sourceId: z.string().uuid(), action: z.enum(['add', 'skip']),
  reason: z.enum(['new', 'duplicate', 'missing-entry', 'same-entry', 'identity-conflict', 'copy-pending']),
  targetId: z.string().uuid().nullable(), winner: ref.nullable(), loser: ref.nullable(),
  scope: z.string().max(41), status: z.enum(['confirmed', 'needs-review']).nullable(),
  revokedAt: z.number().int().positive().nullable(),
}).strict();
export type MemoryImportPriorityOutcome = z.infer<typeof memoryImportPriorityOutcomeSchema>;
export const memoryImportPrioritySummarySchema = z.object({ added: z.number().int().nonnegative(), skipped: z.number().int().nonnegative() }).strict();
export const importPrioritySummary = (rows: readonly MemoryImportPriorityOutcome[]) => ({ added: rows.filter(row => row.action === 'add').length, skipped: rows.filter(row => row.action === 'skip').length });
export function memoryImportUuid(text: string) {
  const h = bytesToHex(sha256(utf8ToBytes(text)));
  return `${h.slice(0, 8)}-${h.slice(8, 12)}-5${h.slice(13, 16)}-a${h.slice(17, 20)}-${h.slice(20, 32)}`;
}
export const memoryImportLocalId = (id: string) => z.string().uuid().safeParse(id).success ? id : memoryImportUuid('coink-import-source:' + id);
export function memoryImportTargetId(choice: MemoryImportChoice, requestId?: string): string | null {
  if (choice.action === 'skip') return null;
  if (choice.action === 'replace') return choice.targetId!;
  return choice.action === 'copy' ? requestId ? memoryImportUuid('coink-import-copy:' + requestId + ':' + choice.id) : null : memoryImportLocalId(choice.id);
}
/** The same source event has a stable identity across requests and local edits.
 * Import never upgrades or overwrites a local confirmation or revocation. */
export function planMemoryPriorityImport(document: MemoryImportDocument, rows: readonly MemoryImportRow[], choices: readonly MemoryImportChoice[],
  currentEntries: readonly MemoryEntry[], currentDecisions: readonly MemoryPriorityDecision[], requestId?: string, previousImportIds: readonly string[] = []): MemoryImportPriorityOutcome[] {
  const projected = new Map(currentEntries.map(entry => [entry.id, entry.revision]));
  const bySource = new Map<string, MemoryPriorityDecision['winner']>();
  for (const choice of choices) {
    const id = memoryImportTargetId(choice, requestId);
    if (id) { const revision = choice.action === 'replace' ? (projected.get(id) ?? -1) + 1 : 0; projected.set(id, revision); bySource.set(choice.id, { id, revision }); }
  }
  const resolveRef = (source: MemoryPriorityDecision['winner'], seen = new Set<string>()): MemoryPriorityDecision['winner'] | null => {
    if (seen.has(source.id)) return null;
    seen.add(source.id);
    if (bySource.has(source.id)) return bySource.get(source.id)!;
    const row = rows.find(row => row.id === source.id), choice = choices.find(choice => choice.id === source.id);
    if (choice?.action === 'copy') return null;
    if (row?.status === 'duplicate-file' && row.relatedSourceId) return resolveRef({ ...source, id: row.relatedSourceId }, seen);
    const exact = [source.id, memoryImportLocalId(source.id)].find(id => projected.has(id));
    const id = exact ?? (row?.status === 'duplicate' && row.targetIds.length === 1 ? row.targetIds[0] : undefined);
    if (!id) return null;
    const revision = projected.get(id);
    return revision === undefined ? null : { id, revision };
  };
  const known = [...currentDecisions];
  return (document.priorityDecisions ?? []).map(source => {
    const winner = resolveRef(source.winner), loser = resolveRef(source.loser);
    // Status is local authority, not source-event identity. Source revocation,
    // reason, time and bindings remain part of the imported historical event.
    const targetId = memoryImportUuid('coink-priority-import-v2:' + JSON.stringify([source.id, source.winner, source.loser, source.scope, source.reason, source.confirmedAt, source.revokedAt ?? null, winner?.id ?? null, loser?.id ?? null]));
    const stable = known.find(row => row.id === targetId);
    const sameMetadata = (row: MemoryPriorityDecision) => row.scope === source.scope && row.reason === source.reason && row.confirmedAt === source.confirmedAt
      && (source.revokedAt === undefined || row.revokedAt === source.revokedAt);
    const sameBinding = (row: MemoryPriorityDecision) => Boolean(winner && loser && row.winner.id === winner.id && row.loser.id === loser.id);
    // Legacy imports stored a request-derived id, but not the original payload.
    // Persisted receipt ids prove that source-id derivation, not full payload identity.
    const legacyIds = new Set(previousImportIds.map(id => memoryImportUuid('coink-priority-import:' + id + ':' + source.id)));
    const proven = known.filter(row => row.id === source.id || legacyIds.has(row.id));
    const existing = stable ?? proven.find(row => sameMetadata(row) && sameBinding(row));
    if (existing) return { sourceId: source.id, action: 'skip', reason: 'duplicate', targetId: existing.id, winner: existing.winner, loser: existing.loser,
      scope: existing.scope, status: existing.status, revokedAt: existing.revokedAt ?? null };
    const copying = [source.winner.id, source.loser.id].some(id => choices.some(choice => choice.id === id && choice.action === 'copy'));
    const identityConflict = proven.some(row => !sameMetadata(row) || !sameBinding(row) && !copying);
    const copyPending = !requestId && [source.winner.id, source.loser.id].some(id => choices.some(choice => choice.id === id && choice.action === 'copy'));
    const reason = identityConflict ? 'identity-conflict' : copyPending ? 'copy-pending' : !winner || !loser ? 'missing-entry' : winner.id === loser.id ? 'same-entry' : 'new';
    const outcome: MemoryImportPriorityOutcome = { sourceId: source.id, action: reason === 'new' ? 'add' : 'skip', reason,
      targetId: reason === 'new' ? targetId : null, winner, loser, scope: source.scope, status: reason === 'new' ? 'needs-review' : null, revokedAt: source.revokedAt ?? null };
    if (outcome.action === 'add') known.push({ ...source, id: targetId, winner: winner!, loser: loser!, status: 'needs-review' });
    return outcome;
  });
}
