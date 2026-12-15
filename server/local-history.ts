import type { Application } from 'express';
import { MAP_TUNNEL } from '../shared/liquidity-map.ts';

// Only check the identity of the process on the local forwarding port. The
// original LiquidityMapperFast server serves its own page, history and socket.
export function mountLocalHistory(app: Application) {
  app.get('/api/market-archive/health', async (req, res) => {
    if (!['127.0.0.1', '::1', '::ffff:127.0.0.1'].includes(req.socket.remoteAddress ?? '') ||
        req.get('X-Coink-History') !== '1') { res.sendStatus(403); return; }
    try {
      const response = await fetch(`${MAP_TUNNEL}/api/health`, {
        signal: AbortSignal.timeout(4000), redirect: 'error', credentials: 'omit',
      });
      if (!response.ok || !response.body || !response.headers.get('content-type')?.startsWith('application/json')) {
        await response.body?.cancel(); throw new Error();
      }
      const reader = response.body.getReader();
      let body = '';
      try {
        for (;;) {
          const { value, done } = await reader.read();
          if (done) break;
          body += Buffer.from(value).toString('utf8');
          if (body.length > 8192) throw new Error();
        }
      } finally { await reader.cancel(); }
      const health = JSON.parse(body);
      if (health?.ok !== true || health.service !== 'liquidity-mapper-fast-local' || health.mode !== 'live-capable') throw new Error();
      res.json({ok:true});
    } catch { res.status(503).json({ok:false}); }
  });
}
