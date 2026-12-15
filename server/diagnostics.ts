import { randomUUID } from 'node:crypto';
import type { RequestHandler } from 'express';
import { API_CONTRACT_HEADER, API_CONTRACT_VERSION, DIAGNOSTIC_HEADER } from '../shared/api-contract.ts';

type Observation = { status: 'available' | 'unavailable' | 'not-observed'; observedAt: number | null; code?: string };
/** Observations are passive: health checks never spend model credit or send mail. */
export function createDiagnostics(now = Date.now) {
  const dependencies = new Map<string, Observation>();
  const allowed = new Set(['market', 'storage', 'scheduler']);
  const observe = (name: string, available: boolean, code?: string) => {
    if (allowed.has(name)) dependencies.set(name, { status: available ? 'available' : 'unavailable', observedAt: Math.floor(now() / 1000), ...(code && /^[a-z0-9_]{1,80}$/.test(code) ? { code } : {}) });
  };
  const observation = (name: string): Observation => dependencies.get(name) ?? { status: 'not-observed', observedAt: null };
  const middleware: RequestHandler = (req, res, next) => {
    const diagnosticId = randomUUID();
    res.locals.diagnosticId = diagnosticId;
    res.setHeader(DIAGNOSTIC_HEADER, diagnosticId);
    res.setHeader(API_CONTRACT_HEADER, API_CONTRACT_VERSION);
    const began = now(), original = res.json.bind(res);
    res.json = value => original(res.statusCode >= 400 && value && typeof value === 'object' && !Array.isArray(value)
      ? { ...value, diagnosticId, retryable: [429, 502, 503, 504].includes(res.statusCode) } : value);
    res.once('finish', () => {
      // A safe correlation line has no URL, request body, email, key, or cookie.
      if (res.statusCode >= 500) console.error('Coink API failure', { diagnosticId, status: res.statusCode, durationMs: Math.max(0, now() - began) });
    });
    const requested = req.get(API_CONTRACT_HEADER);
    if (requested && requested !== API_CONTRACT_VERSION) {
      res.status(409).json({ code: 'client_contract_mismatch', error: '页面版本与服务端不兼容。请先保留草稿，再重新加载页面；本次操作未执行。', apiContract: API_CONTRACT_VERSION }); return;
    }
    next();
  };
  return { middleware, observe, observation };
}
