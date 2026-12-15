import { z } from 'zod';
import type { MemoryEntry } from './memory.ts';
import { memoryProvenanceSchema } from './memory-provenance.ts';

export const memoryCandidateSourceSchema = z.object({
  id: z.string().min(1).max(200), createdAt: z.number().int().positive(), text: z.string().min(1).max(4000),
}).strict();
export const memoryCandidateRequestSchema = z.object({
  sessionId: z.string().uuid(), sources: z.array(memoryCandidateSourceSchema).min(1).max(12), confirmed: z.literal(true),
}).strict().refine(value => new Set(value.sources.map(row => row.id)).size === value.sources.length && value.sources.reduce((n, row) => n + row.text.length, 0) <= 16000, '请选择不重复且合计不超过16000字符的消息');
export const memoryCandidateDraftSchema = z.object({
  kind: z.enum(['lesson', 'decision', 'observation']), title: z.string().trim().min(1).max(160),
  body: z.string().trim().min(1).max(2000), assertion: z.enum(['user-statement', 'observation', 'hypothesis']),
  sourceMessageId: z.string().min(1).max(200), quote: z.string().min(1).max(650), reason: z.string().min(1).max(300),
}).strict();
export const memoryCandidateModelSchema = z.object({ candidates: z.array(memoryCandidateDraftSchema).max(5) }).strict();
export const memoryCandidateResponseSchema = z.object({
  schema: z.literal('coink-memory-candidates-v1'), batchId: z.string().uuid(), sessionId: z.string().uuid(),
  symbol: z.string().min(1).max(41), capturedAt: z.number().int().positive(), sources: z.array(memoryCandidateSourceSchema).min(1).max(12),
  candidates: z.array(memoryCandidateDraftSchema.extend({ id: z.string().uuid() })).max(5),
  requiresReview: z.literal(true), saved: z.literal(false),
}).strict();
export type MemoryCandidateRequest = z.infer<typeof memoryCandidateRequestSchema>;
export type MemoryCandidateResponse = z.infer<typeof memoryCandidateResponseSchema>;
export type MemoryCandidate = MemoryCandidateResponse['candidates'][number];
export function validMemoryCandidateSources(value: Pick<MemoryCandidateResponse, 'sources' | 'candidates'>): boolean {
  const sources = new Map(value.sources.map(row => [row.id, row.text]));
  return new Set(value.sources.map(row => row.id)).size === value.sources.length
    && new Set(value.candidates.map(row => row.id)).size === value.candidates.length
    && value.candidates.every(row => Boolean(row.quote.trim()) && sources.get(row.sourceMessageId)?.includes(row.quote));
}

/** AI prose is a proposal, not an account of the user's actions. The save
 * editor starts with the complete, validated user message, never the model's
 * rewritten body, title or epistemic label. Classification still needs review.
 */
export function memoryCandidateSaveInitial(value: MemoryCandidateResponse, candidateId: string): Pick<MemoryEntry, 'kind' | 'title' | 'body' | 'symbol' | 'provenance' | 'occurredAt'> {
  const parsed = memoryCandidateResponseSchema.parse(value);
  if (!validMemoryCandidateSources(parsed)) throw new Error('候选引用与原消息不一致，不能打开保存草稿。');
  const candidate = parsed.candidates.find(row => row.id === candidateId);
  const source = parsed.sources.find(row => row.id === candidate?.sourceMessageId);
  if (!candidate || !source) throw new Error('候选的完整原消息不可用，不能打开保存草稿。');
  const provenance = memoryProvenanceSchema.parse({ assertion: 'user-statement', source:
    `用户原消息（通过AI候选定位；模型改写未自动采纳）。\n会话：${parsed.sessionId}\n消息：${source.id}\n原消息时间（Unix秒）：${source.createdAt}\n完整原文：\n${source.text}` });
  return { kind: 'observation', title: '会话原话摘录 · 待核对', body: source.text, symbol: parsed.symbol, occurredAt: source.createdAt, provenance };
}
