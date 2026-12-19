import type { Application } from 'express';
import { z } from 'zod';
import { compareSessions, summarizeSession, sessionSearchSections } from '../shared/sessions.ts';
import { matchesResearchSearch, isResearchDate, inResearchDateRange } from '../shared/research-search.ts';
import type { Store } from './store.ts';
import { instructionTextSchema } from '../shared/instruction-scope.ts';
import { readSessionInstructions } from './instruction-scope.ts';

const revision = z.number().int().nonnegative();
const querySchema = z.object({
  query: z.string().trim().max(200).default(''), symbol: z.string().trim().max(30).default(''),
  method: z.string().trim().max(50).default(''), pinned: z.enum(['true', 'false']).optional(),
  interval: z.string().trim().max(10).default(''), from: z.string().refine(isResearchDate, '开始日期无效').default(''), to: z.string().refine(isResearchDate, '结束日期无效').default(''),
  page: z.coerce.number().int().min(1).max(1000000).default(1), pageSize: z.coerce.number().int().min(1).max(100).default(30),
}).strict().refine(value => !value.from || !value.to || value.from <= value.to, '开始日期不能晚于结束日期');
const patchSchema = z.object({
  title: z.string().trim().min(1).max(160).refine(value => !/[\r\n\x00-\x1f\x7f]/.test(value), '标题不能包含换行或控制字符').optional(),
  archived:z.boolean().optional(),favorite:z.boolean().optional(),pinned: z.boolean().optional(), expectedRevision: revision,
}).strict().refine(value => value.archived!==undefined||value.favorite!==undefined||value.title !== undefined || value.pinned !== undefined, '请选择要修改的标题或置顶状态');
const deleteSchema = z.object({ expectedRevision: revision, expectedUpdatedAt: z.number().int().positive(), expectedMessageCount: revision }).strict();

export function attachSessionRoutes(app: Application, store: Store) {
  app.get('/api/sessions/:id/instructions', (request, response) => {
    const id = z.string().uuid().parse(request.params.id), session = store.data.sessions.find(row => row.id === id);
    if (!session) { response.status(404).json({ error: '会话不存在，未读取其他会话说明。' }); return; }
    response.setHeader('Cache-Control', 'no-store'); response.json({ sessionId: id, state: readSessionInstructions(session) });
  });
  app.put('/api/sessions/:id/instructions', (request, response) => {
    const id = z.string().uuid().parse(request.params.id);
    const input = z.object({ expectedRevision: revision.max(Number.MAX_SAFE_INTEGER - 2), text: instructionTextSchema.nullable(), expiresAt: z.number().int().positive().max(8_640_000_000_000).nullable(), confirmed: z.literal(true) }).strict().parse(request.body);
    const session = store.data.sessions.find(row => row.id === id);
    if (!session) { response.status(404).json({ error: '会话不存在，补充说明未保存。' }); return; }
    const current = readSessionInstructions(session), at = Math.floor(Date.now() / 1000);
    if (current.revision !== input.expectedRevision) { response.status(409).json({ error: '会话说明已在其他页面变化，未覆盖新版本。请保留草稿并重新读取。', code: 'instruction_scope_revision_conflict' }); return; }
    if (input.text === null && input.expiresAt !== null || input.expiresAt !== null && input.expiresAt <= at) { response.status(400).json({ error: '截止时间须在未来；撤回时截止时间必须为空。' }); return; }
    const previous = session.instructionState;
    session.instructionState = { revision: current.revision + 1, note: input.text === null ? null : { text: input.text, expiresAt: input.expiresAt, confirmedAt: at } };
    try { store.save(); } catch (error) { if (previous === undefined) delete session.instructionState; else session.instructionState = previous; throw error; }
    response.setHeader('Cache-Control', 'no-store'); response.json({ sessionId: id, state: readSessionInstructions(session) });
  });
  app.get('/api/sessions', (request, response) => {
    const input = querySchema.parse(request.query), sessions = store.data.sessions;
    const filtered = sessions.filter(session => (!input.symbol || session.symbol === input.symbol)
      && (!input.method || session.method === input.method) && (input.pinned === undefined || Boolean(session.pinnedAt) === (input.pinned === 'true'))
      && (!input.interval || session.interval === input.interval) && inResearchDateRange(session.createdAt, input.from, input.to)
      && matchesResearchSearch(sessionSearchSections(session), input.query)).sort(compareSessions);
    const pageCount = Math.max(1, Math.ceil(filtered.length / input.pageSize)), page = Math.min(input.page, pageCount);
    response.json({
      items: filtered.slice((page - 1) * input.pageSize, page * input.pageSize).map(session => summarizeSession(session, input.query)),
      total: filtered.length, allCount: sessions.length, page, pageSize: input.pageSize, pageCount,
      search: { query: input.query, symbol: input.symbol, method: input.method, interval: input.interval, from: input.from, to: input.to, pinned: input.pinned === 'true' },
      facets: { symbols: [...new Set(sessions.map(session => session.symbol))].sort(), methods: [...new Set(sessions.map(session => session.method))].sort() },
    });
  });
  app.get('/api/sessions/:id', (request, response) => {
    const id = z.string().uuid().parse(request.params.id), session = store.data.sessions.find(item => item.id === id);
    if (!session) { response.status(404).json({ error: '分析记录不存在，可能已被删除。' }); return; }
    response.json(session);
  });
  app.patch('/api/sessions/:id', (request, response) => {
    const id = z.string().uuid().parse(request.params.id), input = patchSchema.parse(request.body);
    const session = store.data.sessions.find(item => item.id === id);
    if (!session) { response.status(404).json({ error: '分析记录不存在，可能已被删除。' }); return; }
    if ((session.metadataRevision ?? 0) !== input.expectedRevision) { response.status(409).json({ error: '标题或置顶状态已在其他页面修改，请刷新列表后重试。' }); return; }
    if (input.title !== undefined) session.title = input.title;
    if(input.archived!==undefined)session.archived=input.archived;
    if(input.favorite!==undefined)session.favorite=input.favorite;
    if (input.pinned !== undefined) session.pinnedAt = input.pinned ? session.pinnedAt || Math.floor(Date.now() / 1000) : null;
    session.metadataRevision = (session.metadataRevision ?? 0) + 1;
    store.save(); response.json(summarizeSession(session));
  });
  app.delete('/api/sessions/:id', (request, response) => {
    const id = z.string().uuid().parse(request.params.id), input = deleteSchema.parse(request.body);
    const index = store.data.sessions.findIndex(item => item.id === id);
    if (index < 0) { response.status(404).json({ error: '分析记录不存在，可能已被删除。' }); return; }
    const session = store.data.sessions[index];
    if ((session.metadataRevision ?? 0) !== input.expectedRevision || session.updatedAt !== input.expectedUpdatedAt || session.messages.length !== input.expectedMessageCount) {
      response.status(409).json({ error: '分析记录已更新，未删除。请关闭窗口并重新核对。' }); return;
    }
    // Preserve IDs from older saved analyses as well as new requests, so deleting
    // a conversation can never turn a prior paid request into a fresh one.
    for (const message of session.messages) {
      const id = message.analysis?.chart?.runId;
      if (id && z.string().uuid().safeParse(id).success && !store.data.analysisRequests?.some(row => row.id === id))
        (store.data.analysisRequests ??= []).push({ id, status: 'completed', createdAt: Math.floor(Date.now() / 1000) });
    }
    store.data.sessions.splice(index, 1); store.save(); response.json({ ok: true, id, metadataRevision: session.metadataRevision ?? 0, updatedAt: session.updatedAt, messageCount: session.messages.length });
  });
}
