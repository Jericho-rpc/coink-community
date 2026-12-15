import { z } from 'zod';
import { API_CONTRACT_VERSION } from '../shared/api-contract';
import { readMemoryEntries, readMemoryPreferences } from './memory-responses';

const record = z.record(z.string(), z.unknown());
const records = z.array(record);
const payload = z.object({
  apiContract: z.literal(API_CONTRACT_VERSION), exportedAt: z.number().int().positive(),
  settings: record,
  research: z.object({
    plans: records, alerts: records, positions: records, journal: records,
    sessions: z.array(z.object({ id: z.string().min(1), messages: records }).passthrough()),
    strategies: records, strategyEvents: records, automations: records, automationRuns: records, notifications: records, reports: records,
  }).passthrough(),
  memory: z.object({ preferences: record, preferencesConfirmed: z.boolean(), preferencesRevision: z.number().int().nonnegative().safe(), entries: records }),
}).passthrough();
const archiveSchema = z.object({
  product: z.literal('Coink'), schema: z.literal(1), format: z.literal('research-archive'), payload,
  digest: z.object({ algorithm: z.literal('sha256'), value: z.string().regex(/^[a-f0-9]{64}$/), scope: z.literal('JSON.stringify(payload)') }),
  boundaries: z.object({ includes: z.array(z.string().min(1)).min(1), excludes: z.array(z.string().min(1)).min(1), restore: z.string().min(1) }),
});

/** Structural validation precedes integrity checks; a valid hash alone proves no completeness. */
export function readResearchArchive(value: unknown) {
  const parsed = archiveSchema.safeParse(value);
  if (!parsed.success) throw new Error('导出资料格式不完整，未下载。请重新尝试。');
  const archive = parsed.data;
  readMemoryEntries({ entries: archive.payload.memory.entries });
  readMemoryPreferences({ ...archive.payload.memory, revision: archive.payload.memory.preferencesRevision });
  for (const list of Object.values(archive.payload.research)) {
    if (!Array.isArray(list)) continue;
    const ids = list.map(row => row && typeof row === 'object' ? row.id : undefined);
    if (ids.some(id => typeof id !== 'string' || !id) || new Set(ids).size !== ids.length) throw new Error('导出资料包含不完整或重复记录，未下载。');
  }
  // Return the original object: parsing/reordering must never change the hashed bytes.
  return value as z.infer<typeof archiveSchema>;
}
