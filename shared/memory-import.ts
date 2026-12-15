import { LEGACY_PRODUCT_NAME } from './legacy-coink.ts';
import { z } from 'zod';
import { researchPreferencesSchema } from './preferences.ts';
import type { MemoryEntry } from './memory.ts';
import { memoryProvenanceSchema } from './memory-provenance.ts';
import { memoryPriorityDecisionSchema } from './memory-priority.ts';
import { memoryImportPriorityOutcomeSchema, memoryImportPrioritySummarySchema, planMemoryPriorityImport, importPrioritySummary } from './memory-import-priority.ts';

export const MEMORY_IMPORT_MAX_BYTES = 4 * 1024 * 1024;
export const MEMORY_IMPORT_MAX_ENTRIES = 1000;
const time = z.number().int().positive().max(8_640_000_000_000);
const revision = z.number().int().nonnegative().max(Number.MAX_SAFE_INTEGER - 1);
const fields = researchPreferencesSchema.shape;
export const memoryImportPreferencesSchema = z.object({
  preferredSetups: fields.preferredSetups.removeDefault(), preferredIntervals: fields.preferredIntervals.removeDefault(),
  riskLimits: fields.riskLimits.removeDefault(), entryRules: fields.entryRules.removeDefault(), exitRules: fields.exitRules.removeDefault(),
  avoidConditions: fields.avoidConditions.removeDefault(), maxOpenPositions: z.number().int().min(1).max(100),
  notes: fields.notes.removeDefault(), executionPolicy: fields.executionPolicy,
}).strict();
export const memoryImportEntrySchema = z.object({
  id: z.string().min(1).max(200), kind: z.enum(['lesson', 'decision', 'observation']), title: z.string().trim().min(1).max(160),
  body: z.string().trim().min(1).max(10000), symbol: z.string().trim().max(41).toUpperCase().transform(v => v.replace(/[-/]/g, ''))
    .refine(v => !v || /^[\p{L}\p{N}]{2,40}$/u.test(v)),
  tags: z.array(z.string().trim().min(1).max(40)).max(20).transform(v => [...new Set(v)]),
  occurredAt: time.optional(), createdAt: time, updatedAt: time, revision,
  importance: z.enum(['normal', 'important']).optional(), status: z.enum(['active', 'archived']).optional(), validUntil: time.nullable().optional(),
  provenance: memoryProvenanceSchema.nullable().optional(),
  ruleTopic: z.string().trim().max(80).optional(),
}).strict().refine(v => v.updatedAt >= v.createdAt, '笔记更新时间不能早于创建时间')
  .transform(v => ({ ...v, occurredAt: v.occurredAt ?? v.createdAt }));
export const memoryImportDocumentSchema = z.object({
  product: z.enum(['Coink', LEGACY_PRODUCT_NAME]), schema: z.literal(1), exportedAt: time,
  preferences: memoryImportPreferencesSchema, preferencesConfirmed: z.boolean(),
  entries: z.array(memoryImportEntrySchema).max(MEMORY_IMPORT_MAX_ENTRIES),
  priorityDecisions: z.array(memoryPriorityDecisionSchema).max(MEMORY_IMPORT_MAX_ENTRIES).optional(),
}).strict().superRefine((v, ctx) => {
  if (new Set(v.entries.map(e => e.id)).size !== v.entries.length) ctx.addIssue({ code: 'custom', message: '备份包含重复笔记编号' });
  if (v.priorityDecisions && new Set(v.priorityDecisions.map(row => row.id)).size !== v.priorityDecisions.length) ctx.addIssue({ code: 'custom', message: '备份包含重复替代决定编号' });
  const now = Math.floor(Date.now() / 1000) + 60;
  if (v.exportedAt > now || v.entries.some(e => e.createdAt > now || e.updatedAt > now || e.occurredAt > now))
    ctx.addIssue({ code: 'custom', message: '备份包含未来的导出或记录时间，请核对设备时钟' });
});
export type MemoryImportDocument = z.infer<typeof memoryImportDocumentSchema>;
export const memoryImportChoiceSchema = z.object({ id: z.string().min(1).max(200), action: z.enum(['skip', 'add', 'replace', 'copy']), targetId: z.string().min(1).max(200).optional() }).strict();
export type MemoryImportChoice = z.infer<typeof memoryImportChoiceSchema>;
const hash = z.string().regex(/^[a-f0-9]{64}$/);
export const memoryImportCommitSchema = z.object({ document: memoryImportDocumentSchema, baseVersion: hash, requestId: z.string().uuid(),
  choices: z.array(memoryImportChoiceSchema).max(MEMORY_IMPORT_MAX_ENTRIES), preferencesMode: z.enum(['keep', 'replace']), confirm: z.literal(true) }).strict();
export type MemoryImportCommit = z.infer<typeof memoryImportCommitSchema>;
export const memoryImportRowSchema = z.object({ id: z.string().min(1).max(200), status: z.enum(['new', 'duplicate', 'duplicate-file', 'conflict', 'source-conflict', 'deleted']),
  targetIds: z.array(z.string().min(1).max(200)), defaultAction: z.enum(['skip', 'add']), relatedSourceId: z.string().optional() }).strict();
export type MemoryImportRow = z.infer<typeof memoryImportRowSchema>;
export const memoryImportPreviewSchema = z.object({ baseVersion: hash, documentHash: hash, rows: z.array(memoryImportRowSchema).max(MEMORY_IMPORT_MAX_ENTRIES),
  currentPriorityDecisions: z.array(memoryPriorityDecisionSchema).optional(), priorityImportRequestIds: z.array(z.string().uuid()).optional(), priorityRows: z.array(memoryImportPriorityOutcomeSchema).max(MEMORY_IMPORT_MAX_ENTRIES).optional(),
  currentEntries: z.array(memoryImportEntrySchema), currentPreferences: memoryImportPreferencesSchema, preferencesConfirmed: z.boolean(), preferencesRevision: revision,
  preferencesDiffer: z.boolean(), sourcePreferencesConfirmed: z.boolean(), storage: z.object({ usedBytes: z.number().int().nonnegative(), limitBytes: z.literal(2097152) }).strict(),
}).strict();
export type MemoryImportPreview = z.infer<typeof memoryImportPreviewSchema>;
export const memoryImportOutcomeSchema=z.object({sourceId:z.string().min(1).max(200),action:memoryImportChoiceSchema.shape.action,
 reason:memoryImportRowSchema.shape.status,targetId:z.string().min(1).max(200).nullable(),savedRevision:revision.nullable()}).strict();
export const memoryImportOutcomeStateSchema=memoryImportOutcomeSchema.extend({currentState:z.enum(['unchanged','edited','missing','not-written']),currentRevision:revision.nullable()}).strict();
export const memoryImportResultSchema = z.object({ ok: z.literal(true), requestId: z.string().uuid(), fingerprint: hash, replayed: z.boolean(),
  result: z.object({ added: z.number().int().nonnegative(), replaced: z.number().int().nonnegative(), skipped: z.number().int().nonnegative(), preferencesChanged: z.boolean() }).strict(),
  outcomes:z.array(memoryImportOutcomeStateSchema).max(MEMORY_IMPORT_MAX_ENTRIES).optional(),
  priorityOutcomes: z.array(memoryImportPriorityOutcomeSchema).max(MEMORY_IMPORT_MAX_ENTRIES).optional(), prioritySummary: memoryImportPrioritySummarySchema.optional(),
}).strict();
export type MemoryImportResult = z.infer<typeof memoryImportResultSchema>;

// Compare semantic fields only. Imported revisions/timestamps never win over
// the current revision; they are source metadata, not merge authority.
export const memoryImportContent = (e: MemoryEntry) => JSON.stringify([e.kind, e.title, e.body, e.symbol, [...e.tags].sort(), e.occurredAt, e.importance ?? 'normal', e.status ?? 'active', e.validUntil ?? null, e.provenance ?? null, e.ruleTopic ?? '']);
export const memoryImportTitleKey = (e: MemoryEntry) => JSON.stringify([e.kind, e.symbol, e.title.normalize('NFKC').toLocaleLowerCase('en-US')]);
export function importChoices(preview: MemoryImportPreview): MemoryImportChoice[] { return preview.rows.map(r => ({ id: r.id, action: r.defaultAction })); }
export function validateImportChoices(rows: MemoryImportRow[], choices: MemoryImportChoice[]) {
  const byId = new Map(choices.map(c => [c.id, c]));
  if (byId.size !== rows.length || choices.length !== rows.length) throw new Error('请为每条备份笔记确认且只确认一个操作');
  const replaced = new Set<string>();
  for (const row of rows) {
    const c = byId.get(row.id); if (!c) throw new Error('导入选择与备份不一致');
    const allowed = row.status === 'new' ? ['skip', 'add'] : row.status === 'duplicate' || row.status === 'duplicate-file' ? ['skip']
      : row.status === 'conflict' ? ['skip', 'replace', 'copy'] : ['skip', 'copy'];
    if (!allowed.includes(c.action) || c.action !== 'replace' && c.targetId !== undefined || c.action === 'replace' && (!c.targetId || !row.targetIds.includes(c.targetId) || replaced.has(c.targetId)))
      throw new Error('导入操作无效，或多条备份同时覆盖同一笔记；请重新选择');
    if (c.action === 'replace') replaced.add(c.targetId!);
  }
  return rows.map(r => byId.get(r.id)!);
}
export function readMemoryImportPreview(value: unknown, doc: MemoryImportDocument): MemoryImportPreview {
  const p = memoryImportPreviewSchema.parse(value);
  if (p.rows.length !== doc.entries.length || new Set(p.rows.map(r => r.id)).size !== p.rows.length || p.rows.some((r, i) => r.id !== doc.entries[i].id)
    || p.sourcePreferencesConfirmed !== doc.preferencesConfirmed || new Set(p.currentEntries.map(e => e.id)).size !== p.currentEntries.length
    || p.rows.some(r => r.targetIds.some(id => !p.currentEntries.some(e => e.id === id)))
    || p.preferencesDiffer !== (JSON.stringify(p.currentPreferences) !== JSON.stringify(doc.preferences))) throw new Error('导入预览与备份不一致，请重新预览');
  validateImportChoices(p.rows, importChoices(p));
  if (doc.priorityDecisions?.length && (!p.currentPriorityDecisions || !p.priorityRows)) throw new Error('导入预览缺少替代决定范围，请更新服务后重新预览');
  if (p.priorityRows && JSON.stringify(p.priorityRows) !== JSON.stringify(planMemoryPriorityImport(doc, p.rows, importChoices(p), p.currentEntries, p.currentPriorityDecisions ?? [], undefined, p.priorityImportRequestIds)))
    throw new Error('替代决定预览与备份或当前记录不一致，请重新预览');
  return p;
}
export function readMemoryImportResult(value: unknown, request: MemoryImportCommit, preview: MemoryImportPreview): MemoryImportResult {
  const r = memoryImportResultSchema.parse(value), choices = validateImportChoices(preview.rows, request.choices);
  if (r.requestId !== request.requestId || r.result.added !== choices.filter(c => c.action === 'add' || c.action === 'copy').length
    || r.result.replaced !== choices.filter(c => c.action === 'replace').length || r.result.skipped !== choices.filter(c => c.action === 'skip').length
    || r.result.preferencesChanged !== (request.preferencesMode === 'replace' && (preview.preferencesDiffer || !preview.preferencesConfirmed)))
    throw new Error('导入回执与本次选择不一致，请保留原请求重试核对');
  if (request.document.priorityDecisions?.length) {
    const expected = planMemoryPriorityImport(request.document, preview.rows, choices, preview.currentEntries, preview.currentPriorityDecisions ?? [], request.requestId, preview.priorityImportRequestIds);
    if (JSON.stringify(r.priorityOutcomes) !== JSON.stringify(expected) || JSON.stringify(r.prioritySummary) !== JSON.stringify(importPrioritySummary(expected)))
      throw new Error('替代决定回执与确认范围不一致，请保留原请求核对');
  }
  return r;
}
