import type { Application } from 'express';
import { z } from 'zod';
import { XService } from './x-source.ts';
import { maxAccounts, xHandle } from './x-wire.ts';

const handles = z.string().max(400)
  .transform(value => [...new Set(value.split(',').map(v => v.trim().toLowerCase()).filter(Boolean))])
  .pipe(z.array(z.string().regex(xHandle)).min(1).max(maxAccounts));

/** Read-only and stateless: the account list lives in the browser, the server only caches upstream results. */
export function mountX(app: Application, service = new XService()) {
  app.get('/api/news/x', async (req, res) => {
    const parsed = handles.safeParse(req.query.handles);
    if (!parsed.success) { res.status(400).json({ error: '账号无效' }); return; }
    res.json(await service.poll(parsed.data));
  });
}
