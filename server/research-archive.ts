import { createHash } from 'node:crypto';
import type { Application } from 'express';
import type { Store } from './store.ts';
import { serializeStoredObject } from './store.ts';
import { API_CONTRACT_VERSION } from '../shared/api-contract.ts';
import { workspaceStorageUsage } from './storage-budget.ts';
import { storageUsageSchema } from '../shared/storage-budget.ts';

/** A user's research export; deliberately not an authentication or site disaster backup. */
export function attachResearchArchive(app: Application, store: Store) {
  app.get('/api/data/storage', (_req, res) => {
    store.assertAvailable();
    const memory = storageUsageSchema.parse(app.locals.exportResearchMemoryStorage());
    res.set('Cache-Control', 'no-store').json({ workspace: workspaceStorageUsage(store), memory });
  });
  app.get('/api/data/export', (_req, res) => {
    store.assertAvailable();
    const { settings: _settings, exchangeConfig: _exchange, ...research } = structuredClone(store.data);
    const payload = { settings: store.publicSettings(), research, memory: app.locals.exportResearchMemory(),
      exportedAt: Math.floor(Date.now() / 1000), apiContract: API_CONTRACT_VERSION };
    // Public community settings may include a model URL; its credentials are never part of an archive.
    payload.settings = { ...payload.settings, baseUrl: '', apiKey: undefined, hasApiKey: false } as typeof payload.settings;
    const body = serializeStoredObject(payload);
    res.set({ 'Cache-Control': 'no-store', 'Content-Disposition': 'attachment; filename="coink-research-archive.json"' });
    res.json({ product: 'Coink', format: 'research-archive', schema: 1, digest: { algorithm: 'sha256', value: createHash('sha256').update(body).digest('hex'), scope: 'JSON.stringify(payload)' },
      payload,
      boundaries: { includes: ['saved chats and chart snapshots', 'plans, manual ledger and reviews', 'reports, alerts, strategies and task records', 'all research memory entries and preferences'],
        excludes: ['system login sessions and credentials', 'configured API keys and exchange secrets; user-authored content is preserved as saved', 'credits and payment ledger', 'browser-only favorites, drawings, chart settings and unsaved drafts'],
        restore: 'No online import or overwrite. Site account and disaster recovery backups require a separate operator workflow.' } });
  });
}
