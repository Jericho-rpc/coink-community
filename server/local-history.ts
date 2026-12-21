import type { Application, Request } from 'express';
import { MAP_TUNNEL } from '../shared/liquidity-map.ts';
import { parseCoverage } from '../third-party/liquidity-mapper-fast/src/shared/coverage.ts';

const local = (req: Request) => ['127.0.0.1', '::1', '::ffff:127.0.0.1'].includes(req.socket.remoteAddress ?? '') && req.get('X-Coink-History') === '1';
async function readRecorder(route: string, limit = 8192) {
  const response = await fetch(`${MAP_TUNNEL}${route}`, { signal: AbortSignal.timeout(4000), redirect: 'error', credentials: 'omit' });
  if (!response.ok || !response.body || !response.headers.get('content-type')?.startsWith('application/json')) {
    await response.body?.cancel(); throw new Error();
  }
  const reader = response.body.getReader();
  const chunks: Uint8Array[] = [];
  let size = 0;
  try {
    for (;;) {
      const { value, done } = await reader.read();
      if (done) break;
      if ((size += value.length) > limit) throw new Error();
      chunks.push(value);
    }
  } finally { await reader.cancel(); }
  return JSON.parse(Buffer.concat(chunks).toString('utf8'));
}
async function ready() {
  const health = await readRecorder('/api/health');
  if (health?.ok !== true || health.service !== 'liquidity-mapper-fast-local' || health.mode !== 'live-capable') throw new Error();
  return (await readRecorder('/api/v2/ready'))?.ready === true;
}

// The recorder retains its own page and socket. Expose only minute coverage, never a free-form proxy.
export function mountLocalHistory(app: Application) {
  app.get('/api/market-archive/health', async (req, res) => {
    if (!local(req)) return void res.sendStatus(403);
    try {
      const available = await ready();
      res.status(available ? 200 : 503).json({ok:available});
    } catch { res.status(503).json({ok:false}); }
  });
  app.get('/api/market-archive/coverage', async (req, res) => {
    if (!local(req)) return void res.sendStatus(403);
    const { inst } = req.query, to = Number(req.query.to), from = Number(req.query.from);
    const now = Date.now();
    if (typeof inst !== 'string' || !/^[\w.-]{1,50}:[\w.:-]{1,100}$/.test(inst) ||
        !Number.isSafeInteger(to) || !Number.isSafeInteger(from) || from%60000 || to%60000 ||
        to <= from || to-from > 86400000 || to > now+60000 || from < now-8*86400000) return void res.sendStatus(400);
    try {
      if (!await ready()) throw Error();
      const read = async (metric: 'depth'|'trades') => {
        const query = new URLSearchParams({ inst, metric, from:String(from), to:String(to) });
        const data = await readRecorder(`/api/v2/coverage?${query}`, 524288);
        return parseCoverage(data,[inst],metric,from,to);
      };
      const [depth,trades] = await Promise.all([read('depth').catch(()=>null),read('trades').catch(()=>null)]);
      if (!depth && !trades) throw Error();
      res.set('Cache-Control','no-store').json({depth,trades});
    } catch { res.status(503).json({ok:false}); }
  });
}
