import assert from 'node:assert/strict';
import test from 'node:test';
import type { Application } from 'express';
import { mountHealth } from '../../server/health.ts';
import { Store, defaultSettings } from '../../server/store.ts';
import type { createDiagnostics } from '../../server/diagnostics.ts';

// Probes run every minute. The writable path serializes the whole workspace when
// the request ends, so a health check must only read the settings snapshot.
test('health reads the settings snapshot and never opens the workspace for writing', () => {
  let handler: ((req: unknown, res: unknown) => void) | undefined;
  const app = { locals: {}, get: (_path: string, fn: typeof handler) => { handler = fn; } } as unknown as Application;
  const store = {
    get data(): never { throw new Error('writable workspace access'); },
    settingsSnapshot: () => ({ ...defaultSettings }),
  } as unknown as Store;
  const diagnostics = { observation: () => ({ status: 'available' }) } as unknown as ReturnType<typeof createDiagnostics>;
  mountHealth(app, store, diagnostics, undefined, undefined, false);
  let body: any;
  handler!({}, { json: (value: unknown) => { body = value; } });
  assert.equal(body.ok, true);
  assert.equal(typeof body.layers.model.status, 'string');
});
