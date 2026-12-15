import type { Express } from 'express';
import { createHash, randomUUID } from 'node:crypto';
import { memoryCandidateRequestSchema, memoryCandidateModelSchema, memoryCandidateResponseSchema, validMemoryCandidateSources } from '../shared/memory-candidates.ts';
import type { Store } from './store.ts';
import { draftMemoryCandidatesWithModel } from './model.ts';
import { modelApiKey, resolveModelSettings } from './model-config.ts';
import { assertRequestAccess } from './request-access.ts';
import { RuntimeError } from './runtime-error.ts';

/** Separate from the synchronous memory-router cache: this handler owns its
 * workspace lease across the model await, and never writes candidates. */
export function attachMemoryCandidateRoutes(app: Express, store: Store) {
  app.post('/api/memory/candidates', async (req, res) => {
    const input = memoryCandidateRequestSchema.parse(req.body);
    const session = store.data.sessions.find(row => row.id === input.sessionId);
    if (!session) throw new RuntimeError(404, 'memory_source_missing', '原会话不存在，请重新选择消息。');
    const symbol = session.symbol, settings = { ...resolveModelSettings(store.data.settings) };
    if (settings.provider === 'local' || !settings.baseUrl || !settings.model)
      throw new RuntimeError(409, 'memory_model_required', 'AI提炼需要已连接的模型。本地规则不会冒充AI提炼；你仍可手动编辑记忆。');
    const config = () => { const s = resolveModelSettings(store.data.settings); return createHash('sha256').update(JSON.stringify([s.provider, s.baseUrl, s.model, modelApiKey(s)])).digest('hex'); };
    const initialConfig = config();
    const validate = () => {
      assertRequestAccess();
      const current = store.data.sessions.find(row => row.id === input.sessionId);
      if (!current || current.symbol !== symbol || input.sources.some(source => !current.messages.some(message => message.id === source.id && message.role === 'user' && message.createdAt === source.createdAt && message.content === source.text)))
        throw new RuntimeError(409, 'memory_source_changed', '所选原消息已变化或删除，未采用候选；请重新选择。');
      if (config() !== initialConfig) throw new RuntimeError(409, 'memory_model_changed', '模型配置已变化，未发送旧配置或采用旧候选；请重新生成。');
    };
    const controller = new AbortController(), stop = () => { if (!res.writableEnded) controller.abort(); };
    res.on('close', stop);
    try {
      validate();
      const raw = await draftMemoryCandidatesWithModel(settings, input.sources, controller.signal, validate);
      validate();
      const parsed = memoryCandidateModelSchema.safeParse(raw);
      if (!parsed.success) throw new RuntimeError(502, 'memory_candidates_invalid', '模型候选格式无效，未保存；请重新生成或手动编辑。');
      const result = memoryCandidateResponseSchema.parse({ schema: 'coink-memory-candidates-v1', batchId: randomUUID(), sessionId: input.sessionId, symbol, capturedAt: Math.floor(Date.now() / 1000), sources: input.sources,
        candidates: parsed.data.candidates.map(row => ({ ...row, id: randomUUID() })), requiresReview: true, saved: false });
      if (!validMemoryCandidateSources(result)) throw new RuntimeError(502, 'memory_candidates_source_invalid', '候选引用不属于所选用户原文，未采用或保存。');
      res.setHeader('Cache-Control', 'no-store'); res.json(result);
    } finally { res.off('close', stop); }
  });
}
