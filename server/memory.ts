import express, { type Express } from 'express';
import { createHash } from 'node:crypto';
import { mkdirSync, readFileSync, renameSync, writeFileSync, rmSync } from './platform-storage.ts';
import { Buffer } from 'node:buffer';
import { dirname, resolve } from 'node:path';
import { z, ZodError } from 'zod';
import { assertUniqueStoredIds, parseStoredObject, serializeStoredObject, PersistenceError, type Store } from './store.ts';
import { researchPreferencesSchema as preferencesSchema } from '../shared/preferences.ts';
import { interpretPreferences } from '../shared/preference-interpretation.ts';
export { interpretPreferences } from '../shared/preference-interpretation.ts';
import { selectMemoryContext, type MemoryContextOptions } from './memory-context.ts';
import type { ResearchMemoryContext } from '../shared/memory.ts';
import { memoryProvenanceSchema } from '../shared/memory-provenance.ts';
import { assertMemoryStorageCandidate, memoryStorageUsage, MemoryStorageLimitError } from './storage-budget.ts';
import { StorageReadLimitError } from './storage-read-limit.ts';
import { createSynchronousResourceCache } from './synchronous-resource-cache.ts';
import { createWorkspaceRouter } from './workspace-handler-leases.ts';
import {RuntimeError} from './runtime-error.ts';
import { assertRequestAccess } from './request-access.ts';
import { applyMemoryImport, parseMemoryImport, previewMemoryImport, memoryImportReceiptSchema, MemoryImportError } from './memory-import.ts';
import { memoryPriorityDecisionSchema, memoryPriorityConfirmSchema, evaluateMemoryPriority, memoryPriorityScopeAllowed, memoryPriorityScopesOverlap, type MemoryPriorityDecision } from '../shared/memory-priority.ts';
import { findMemoryConflicts } from '../shared/memory-conflicts.ts';
import { memoryEntryExpired } from '../shared/memory-lifecycle.ts';

const revisionSchema = z.number().int().nonnegative().max(Number.MAX_SAFE_INTEGER - 1);
const entryFieldsSchema = z.object({ kind: z.enum(['lesson', 'decision', 'observation']), title: z.string().trim().min(1).max(160), body: z.string().trim().min(1).max(10000), symbol: z.string().trim().max(41), tags: z.array(z.string().trim().min(1).max(40)).max(20), occurredAt: z.number().int().positive().optional(),
  importance: z.enum(['normal', 'important']).optional(), status: z.enum(['active', 'archived']).optional(), validUntil: z.number().int().positive().nullable().optional(),
  provenance: memoryProvenanceSchema.nullable().optional(), ruleTopic: z.string().trim().max(80).optional() });
const entrySchema = entryFieldsSchema.extend({ symbol: entryFieldsSchema.shape.symbol.default(''), tags: entryFieldsSchema.shape.tags.default([]) });
const editableEntrySchema = entryFieldsSchema.extend({
  symbol: z.string().trim().max(41).toUpperCase().transform(value => value.replace(/[-/]/g, '')).refine(value => !value || /^[\p{L}\p{N}]{2,40}$/u.test(value), '交易对须为2到40位字母或数字，支持中文；可留空表示通用，此处仅验证格式，不验证市场是否存在'),
  tags: entryFieldsSchema.shape.tags.transform(values => [...new Set(values)]),
  occurredAt: z.number().int().positive().refine(value => value <= Math.floor(Date.now() / 1000) + 60, '记录时间不能在未来').optional(),
});
const createEntrySchema = editableEntrySchema.extend({ symbol: editableEntrySchema.shape.symbol.default(''), tags: editableEntrySchema.shape.tags.default([]), requestId: z.string().uuid() }).strict();
const patchEntrySchema = editableEntrySchema.partial().extend({ expectedRevision: revisionSchema }).strict()
  .refine(value => Object.keys(value).some(key => key !== 'expectedRevision'), '请提供要修改的笔记字段');
type Preferences = z.infer<typeof preferencesSchema>;
type Entry = z.infer<typeof entrySchema> & { id: string; createdAt: number; updatedAt: number; revision: number; occurredAt: number };
type MemoryData = { preferences: Preferences; preferencesConfirmed: boolean; preferencesRevision: number; entries: Entry[]; priorityDecisions?: MemoryPriorityDecision[]; entryRequests?: { id: string; fingerprint: string }[]; importRequests?: z.infer<typeof memoryImportReceiptSchema>[] };
const empty = (): MemoryData => ({ preferences: preferencesSchema.parse({}), preferencesConfirmed: false, preferencesRevision: 0, entries: [] });
const sortEntries = (entries: Entry[]) => [...entries].sort((a, b) => b.updatedAt - a.updatedAt || b.createdAt - a.createdAt || a.id.localeCompare(b.id));


function readData(path: string): MemoryData {
  try {
    const raw = parseStoredObject(readFileSync(path, 'utf8'));
    const preferences = preferencesSchema.parse(raw.preferences === undefined ? {} : raw.preferences);
    // Older files did not record confirmation. Only actual non-default preferences
    // provide evidence of a prior save; an untouched default is still unknown.
    const preferencesConfirmed = raw.preferencesConfirmed === undefined
      ? JSON.stringify(preferences) !== JSON.stringify(preferencesSchema.parse({}))
      : z.boolean().parse(raw.preferencesConfirmed);
    const data = { preferences, preferencesConfirmed, preferencesRevision: revisionSchema.default(0).parse(raw.preferencesRevision),
      entries: z.array(entrySchema.extend({ id: z.string().min(1), createdAt: z.number().finite().positive(), updatedAt: z.number().finite().positive(), revision: revisionSchema.default(0) })).parse(raw.entries === undefined ? [] : raw.entries).map(entry => ({ ...entry, occurredAt: entry.occurredAt ?? entry.createdAt })),
      ...(raw.entryRequests === undefined ? {} : { entryRequests: z.array(z.object({ id: z.string().uuid(), fingerprint: z.string().regex(/^[a-f0-9]{64}$/) })).parse(raw.entryRequests) }),
      ...(raw.importRequests === undefined ? {} : { importRequests: z.array(memoryImportReceiptSchema).parse(raw.importRequests) }),
      ...(raw.priorityDecisions === undefined ? {} : { priorityDecisions: z.array(memoryPriorityDecisionSchema).parse(raw.priorityDecisions) }),
    };
    assertUniqueStoredIds(data.entries);
    if (data.entryRequests !== undefined) assertUniqueStoredIds(data.entryRequests);
    if (data.importRequests !== undefined) assertUniqueStoredIds(data.importRequests);
    if (data.priorityDecisions !== undefined) assertUniqueStoredIds(data.priorityDecisions);
    return data;
  } catch (error) {
    if (error instanceof StorageReadLimitError) throw error;
    if ((error as NodeJS.ErrnoException).code === 'ENOENT') return empty();
    throw new Error('本地研究记忆文件损坏或不可读，请备份后修复；Coink 未覆盖原文件。');
  }
}

function saveData(path: string, data: MemoryData, serialized = serializeStoredObject(data, 2)) {
  assertRequestAccess();
  assertUniqueStoredIds(data.entries);
  if (data.entryRequests !== undefined) assertUniqueStoredIds(data.entryRequests);
  if (data.importRequests !== undefined) assertUniqueStoredIds(data.importRequests);
  if (data.priorityDecisions !== undefined) assertUniqueStoredIds(data.priorityDecisions);
  mkdirSync(dirname(path), { recursive: true });
  const temp = `${path}.${process.pid}.tmp`;
  try {
    writeFileSync(temp, serialized, { encoding: 'utf8', mode: 0o600, flush: true });
    renameSync(temp, path);
  } catch (error) {
    try { rmSync(temp, { force: true }); } catch { /* The committed file is never removed. */ }
    throw error;
  }
}

export function createMemoryRouter(path = resolve(process.env.DATA_DIR ?? 'data', 'memory.json')) {
  const router = createWorkspaceRouter();
  let data = readData(path);
  let serializedBytes = Buffer.byteLength(serializeStoredObject(data, 2), 'utf8');
  const storageOf = (value: MemoryData, serialized = serializeStoredObject(value, 2)) => memoryStorageUsage(serialized,
    { entries: value.entries.length, archivedEntries: value.entries.filter(entry => entry.status === 'archived').length, idempotencyReceipts: (value.entryRequests?.length ?? 0) + (value.importRequests?.length ?? 0) });
  const persist = (candidate = data) => {
    assertRequestAccess();
    const serialized = serializeStoredObject(candidate, 2);
    // Candidates are immutable. A quota refusal never replaces live objects,
    // changes committed data, or marks persistent storage as failed.
    assertMemoryStorageCandidate(storageOf(candidate, serialized), storageOf(data).usedBytes);
    try { saveData(path, candidate, serialized); }
    catch { throw new PersistenceError('研究记忆保存失败，修改未保存；请检查磁盘空间、目录权限及数据有效性后重试。'); }
    // All write routes construct immutable candidates. Keep the last live value
    // on failure; retaining and reparsing a second full JSON copy is unnecessary.
    data = candidate; serializedBytes = Buffer.byteLength(serialized, 'utf8');
  };
  const getContext = (symbol: string, query = '', options: MemoryContextOptions = {}) => selectMemoryContext(data as Parameters<typeof selectMemoryContext>[0], symbol, query, options);
  const exportData = () => structuredClone({ preferences: data.preferences, preferencesConfirmed: data.preferencesConfirmed, preferencesRevision: data.preferencesRevision, entries: data.entries, priorityDecisions: data.priorityDecisions ?? [] });
  const exportStorage = () => storageOf(data);
  const retainedSerializedBytes = () => serializedBytes;
  const hasEntryRequest=(requestId:string)=>Boolean(data.entryRequests?.some(item=>item.id===requestId));
  const createConfirmedEntry=(input:unknown,receiptContext?:unknown)=>{
    const {requestId,...value}=createEntrySchema.parse(input),fingerprint=createHash('sha256').update(JSON.stringify(receiptContext===undefined?value:{entry:value,context:receiptContext})).digest('hex');
    const previous=data.entryRequests?.find(item=>item.id===requestId);
    if(previous){
      if(previous.fingerprint!==fingerprint)throw new RuntimeError(409,'memory_request_changed','此保存请求已用于另一份内容，请重新打开新增笔记。');
      const entry=data.entries.find(item=>item.id===requestId)??null;return {status:200,body:{entry,replayed:true,missing:entry===null}};
    }
    if(data.entries.some(item=>item.id===requestId))throw new RuntimeError(409,'memory_id_exists','笔记编号已存在，请重新打开新增笔记。');
    const at=Math.floor(Date.now()/1000),entry={...value,id:requestId,occurredAt:value.occurredAt??at,createdAt:at,updatedAt:at,revision:0};
    persist({...data,entries:[entry,...data.entries],entryRequests:[{id:requestId,fingerprint},...data.entryRequests??[]]});
    return {status:201,body:{entry}};
  };
  Object.assign(router, { getContext, exportData, exportStorage, retainedSerializedBytes,hasEntryRequest,createConfirmedEntry });
  router.get('/storage', (_req, res) => { res.setHeader('Cache-Control', 'no-store'); res.json(exportStorage()); });
  router.get('/context', (req, res) => {
    const input = z.object({ symbol: editableEntrySchema.shape.symbol.default(''), query: z.string().max(20000).default(''), personalDataMode: z.enum(['include', 'exclude-all']).default('include'), notesEnabled: z.enum(['true', 'false']).default('true'), exclude: z.union([z.string(), z.array(z.string())]).optional() }).parse(req.query);
    const excludeEntryIds = input.exclude === undefined ? [] : Array.isArray(input.exclude) ? input.exclude : [input.exclude];
    if (excludeEntryIds.length > 100 || excludeEntryIds.some(id => id.length > 200)) throw new Error('排除记忆过多或编号无效');
    res.setHeader('Cache-Control', 'no-store');
    res.json(getContext(input.symbol, input.query, { personalDataMode: input.personalDataMode, notesEnabled: input.notesEnabled === 'true', excludeEntryIds }));
  });
  router.get('/preferences', (_req, res) => res.json({ preferences: data.preferences, preferencesConfirmed: data.preferencesConfirmed, revision: data.preferencesRevision }));
  router.put('/preferences', (req, res) => {
    const { expectedRevision } = z.object({ expectedRevision: revisionSchema }).parse(req.body);
    if (expectedRevision !== data.preferencesRevision) { res.status(409).json({ error: '偏好已在其他页面更新，未覆盖已保存内容。请保留草稿并重新读取最新偏好。', code: 'memory_conflict' }); return; }
    // Older clients know only the free-text fields. Omission preserves the saved
    // structured rule; explicit null is the deliberate way to disable it.
    const body = req.body && typeof req.body === 'object' && !Array.isArray(req.body)
      ? { ...req.body, executionPolicy: Object.hasOwn(req.body, 'executionPolicy') ? req.body.executionPolicy : data.preferences.executionPolicy }
      : req.body;
    // Clients predating this field must not silently lift an existing ban while
    // editing another rule. Explicit true or disabling the policy is deliberate.
    if (body?.executionPolicy && typeof body.executionPolicy === 'object' && !Array.isArray(body.executionPolicy)
      && !Object.hasOwn(body.executionPolicy, 'allowNewTradePlans') && data.preferences.executionPolicy?.allowNewTradePlans !== undefined)
      body.executionPolicy = { ...body.executionPolicy, allowNewTradePlans: data.preferences.executionPolicy.allowNewTradePlans };
    const candidate = { ...data, preferences: preferencesSchema.parse(body), preferencesConfirmed: true, preferencesRevision: data.preferencesRevision + 1 };
    persist(candidate);
    res.json({ preferences: data.preferences, preferencesConfirmed: data.preferencesConfirmed, revision: data.preferencesRevision });
  });
  router.post('/preferences/interpret', (req, res) => {
    const source = z.object({ text: z.string().min(1).max(20000).refine(text=>Boolean(text.trim()),'偏好原文不能为空') }).parse(req.body).text;
    res.json(interpretPreferences(source));
  });
  router.get('/entries', (_req, res) => { res.setHeader('Cache-Control', 'no-store'); res.json({ entries: sortEntries(data.entries), priorityDecisions: data.priorityDecisions ?? [] }); });
  router.post('/priority-decisions', (req, res) => {
    const input = memoryPriorityConfirmSchema.parse(req.body), previous = data.priorityDecisions?.find(row => row.id === input.requestId);
    if (previous) {
      if (JSON.stringify([previous.winner, previous.loser, previous.scope, previous.reason]) !== JSON.stringify([input.winner, input.loser, input.scope, input.reason]))
        throw new RuntimeError(409, 'memory_priority_request_changed', '此请求已用于另一份替代决定，请重新核对。');
      res.json({ decision: previous, replayed: true }); return;
    }
    const at = Math.floor(Date.now() / 1000), winner = data.entries.find(entry => entry.id === input.winner.id), loser = data.entries.find(entry => entry.id === input.loser.id);
    if (!winner || !loser || winner.id === loser.id || winner.revision !== input.winner.revision || loser.revision !== input.loser.revision)
      throw new RuntimeError(409, 'memory_priority_stale', '笔记不存在或版本已变化，没有确认替代决定。请重新读取两条完整内容。');
    if ([winner, loser].some(entry => entry.status === 'archived' || memoryEntryExpired(entry, at)) || !memoryPriorityScopeAllowed(winner, loser, input.scope))
      throw new RuntimeError(409, 'memory_priority_scope', '笔记当前无效或适用范围不重叠，不能确认此范围的替代决定。');
    const group = findMemoryConflicts(data.entries, input.scope, at).find(group => group.ids.includes(winner.id) && group.ids.includes(loser.id));
    if (!group || group.ids.length !== 2)
      throw new RuntimeError(409, 'memory_priority_group', '请先关联两条规则的主题；本版本只支持两条规则的直接替代，多条或多级关系需先人工合并整理。');
    const existing = (data.priorityDecisions ?? []).flatMap(row => evaluateMemoryPriority(data.entries, data.priorityDecisions, row.scope, at).receipt.decisions.filter(item => item.id === row.id));
    if (existing.some(row => ['applied', 'ambiguous'].includes(row.state) && memoryPriorityScopesOverlap(row.scope, input.scope) && [winner.id, loser.id].some(id => row.winner.id === id || row.loser.id === id)))
      throw new RuntimeError(409, 'memory_priority_overlap', '已有重叠的有效替代决定；请先撤销并重新核对，不能自动选最新决定或建立替代链。');
    if (existing.some(row => ['stale', 'needs-review'].includes(row.state) && memoryPriorityScopesOverlap(row.scope, input.scope)
      && [winner.id, loser.id].some(id => row.winner.id === id || row.loser.id === id)
      && !(row.scope === input.scope && [row.winner.id, row.loser.id].every(id => id === winner.id || id === loser.id))))
      throw new RuntimeError(409, 'memory_priority_review', '还有其他范围或条目的替代决定待核对，请先撤销或整理后再确认。');
    // A previous stale/imported relation remains an audit record. Explicit fresh
    // confirmation supersedes that pending review, without upgrading the record.
    const decisions = (data.priorityDecisions ?? []).map(row => !row.revokedAt && row.scope === input.scope
      && [row.winner.id, row.loser.id].every(id => id === winner.id || id === loser.id) ? { ...row, revokedAt: Math.max(at, row.confirmedAt) } : row);
    const decision: MemoryPriorityDecision = { id: input.requestId, winner: input.winner, loser: input.loser, scope: input.scope, reason: input.reason, confirmedAt: at, status: 'confirmed' };
    persist({ ...data, priorityDecisions: [...decisions, decision] }); res.status(201).json({ decision });
  });
  router.post('/priority-decisions/:id/revoke', (req, res) => {
    z.object({ confirm: z.literal(true) }).strict().parse(req.body);
    const previous = data.priorityDecisions?.find(row => row.id === req.params.id);
    if (!previous) throw new RuntimeError(404, 'memory_priority_missing', '替代决定不存在，请刷新核对。');
    const decision = previous.revokedAt ? previous : { ...previous, revokedAt: Math.max(previous.confirmedAt, Math.floor(Date.now() / 1000)) };
    if (!previous.revokedAt) persist({ ...data, priorityDecisions: data.priorityDecisions!.map(row => row.id === decision.id ? decision : row) });
    res.json({ decision });
  });
  router.get('/export', (_req, res) => res.json({ product: 'Coink', schema: 1, exportedAt: Math.floor(Date.now() / 1000), preferences: data.preferences, preferencesConfirmed: data.preferencesConfirmed, entries: sortEntries(data.entries), priorityDecisions: data.priorityDecisions ?? [] }));
  router.post('/imports/preview', (req, res) => {
    const document=parseMemoryImport(z.object({document:z.unknown()}).strict().parse(req.body).document);
    res.setHeader('Cache-Control','no-store');res.json(previewMemoryImport(data,document,serializedBytes,path));
  });
  router.post('/imports', (req, res) => {
    const applied=applyMemoryImport(data,req.body,serializedBytes,path);
    if(!applied.replayed)persist(applied.candidate);
    res.setHeader('Cache-Control','no-store');res.json(applied.response);
  });
  router.post('/entries', (req, res) => {
    const result=createConfirmedEntry(req.body);res.status(result.status).json(result.body);
  });
  router.patch('/entries/:id', (req, res) => {
    const { expectedRevision, ...value } = patchEntrySchema.parse(req.body), index = data.entries.findIndex(entry => entry.id === req.params.id);
    if (index < 0) { res.status(404).json({ error: '记忆记录不存在' }); return; }
    if (data.entries[index].revision !== expectedRevision) { res.status(409).json({ error: '笔记已在其他页面更新，未覆盖已保存内容。请保留草稿并重新打开笔记。', code: 'memory_conflict' }); return; }
    const entry = { ...data.entries[index], ...value, revision: expectedRevision + 1, updatedAt: Math.floor(Date.now() / 1000) }, entries = [...data.entries]; entries[index] = entry;
    persist({ ...data, entries }); res.json({ entry });
  });
  router.delete('/entries/:id', (req, res) => {
    const { expectedRevision } = z.object({ expectedRevision: revisionSchema }).strict().parse(req.body), index = data.entries.findIndex(entry => entry.id === req.params.id);
    // A lost acknowledgement must be safely retryable. Absence confirms the
    // current state, without claiming which request removed the entry. Do not
    // erase creation receipts or write a new record for this no-op.
    if (index < 0) { res.json({ ok: true, id: req.params.id, revision: expectedRevision, missing: true }); return; }
    if (data.entries[index].revision !== expectedRevision) { res.status(409).json({ error: '笔记已更新，未删除。请刷新并核对后再删除。', code: 'memory_conflict' }); return; }
    persist({ ...data, entries: data.entries.filter((_, itemIndex) => itemIndex !== index) }); res.json({ ok: true, id: req.params.id, revision: expectedRevision });
  });
  router.use((error: unknown, _req: express.Request, res: express.Response, _next: express.NextFunction) => { if (error instanceof MemoryImportError) { res.status(error.status).json({error:error.message,code:error.code});return; } if (error instanceof MemoryStorageLimitError) { res.status(error.status).json({ error: error.message, code: error.code, usage: error.usage }); return; } if(error instanceof RuntimeError){res.status(error.status).json({error:error.message,code:error.code});return;} if (error instanceof PersistenceError) { res.status(503).json({ error: error.message, code: 'storage_unavailable' }); return; } if (error instanceof ZodError) { res.status(400).json({ error: '输入参数无效', details: error.issues }); return; } res.status(400).json({ error: error instanceof Error ? error.message : '本地记忆操作失败' }); });
  return router as typeof router & { getContext: (symbol: string, query?: string, options?: MemoryContextOptions) => ResearchMemoryContext; exportData: typeof exportData; exportStorage: typeof exportStorage; retainedSerializedBytes: typeof retainedSerializedBytes;hasEntryRequest:typeof hasEntryRequest;createConfirmedEntry:typeof createConfirmedEntry };
}

export function attachMemoryRoutes(app: Express, store?: Store) {
  const routers = createSynchronousResourceCache<ReturnType<typeof createMemoryRouter>>({
    maxEntries: 8, maxSerializedBytes: 8 * 1024 * 1024, serializedBytes: router => router.retainedSerializedBytes(),
  });
  // Every memory route and accessor is synchronous and returns copies. Do not
  // expose a raw router or add asynchronous handlers without a lifetime lease.
  const useRouter = <T>(action: (router: ReturnType<typeof createMemoryRouter>) => T) => {
    const memoryPath = store ? resolve(dirname(store.path), 'memory.json') : resolve(process.env.DATA_DIR ?? 'data', 'memory.json');
    return routers.use(memoryPath, () => createMemoryRouter(memoryPath), action);
  };
  app.locals.memoryCacheStats = () => routers.stats(); // Internal diagnostics; no identities or content.
  app.locals.researchMemory = (symbol: string, query?: string, options?: MemoryContextOptions) => useRouter(router => router.getContext(symbol, query, options));
  app.locals.exportResearchMemory = () => useRouter(router => router.exportData());
  app.locals.exportResearchMemoryStorage = () => useRouter(router => router.exportStorage());
  app.locals.hasResearchMemoryRequest=(requestId:string)=>useRouter(router=>router.hasEntryRequest(requestId));
  app.locals.saveResearchMemoryEntry=(input:unknown,receiptContext?:unknown)=>useRouter(router=>router.createConfirmedEntry(input,receiptContext));
  app.use('/api/memory', (request, response, next) => useRouter(router => router(request, response, next)));
}
