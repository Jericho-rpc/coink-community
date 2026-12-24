import type {Application} from 'express';
import type {Store} from './store.ts';
import type {ProductEdition} from './edition.ts';
import type {createDiagnostics} from './diagnostics.ts';
import {modelCapabilityStatus} from './model-config.ts';
import {marketCapabilities} from '../packages/market-data/capabilities.ts';
import {API_CONTRACT_VERSION} from '../shared/api-contract.ts';
import {coinkEnv} from '../shared/legacy-coink.ts';
import productPackage from '../package.json' with {type:'json'};

export function mountHealth(app:Application, store:Store, diagnostics:ReturnType<typeof createDiagnostics>, edition:ProductEdition|undefined, publicOrigin:URL|undefined, proxies:boolean){
  const now=()=>Math.floor(Date.now()/1000);
  app.get('/api/health', (_req, res) => res.json({ ok: true, version: edition?.version??productPackage.version, apiContract: API_CONTRACT_VERSION, time: now(), mode: coinkEnv(process.env, 'COINK_CLOUDFLARE') === '1' ? 'cloud-research' : 'local-research', executionEnabled: false,
    capabilities: marketCapabilities(edition ? app.locals.researchMarketEnabled?.() === true : !publicOrigin && !proxies, !edition && !publicOrigin),
    layers: { http: { status: 'available' }, authentication: { status: edition ? 'not-verified-by-this-probe' : 'local-only' },
      storage: { ...diagnostics.observation('storage'), validation: 'current-workspace-readability; not backup or recovery proof' },
      market: { status: 'unavailable', code: 'server_market_disabled', validation: 'browser-provided-chart-snapshots', scope: 'legacy-routes-only', replacement: '/api/v1/market' },
      model: { ...modelCapabilityStatus(store.settingsSnapshot()), validation: 'last versioned capability observation; health never calls a model' },
      email: { status: edition ? 'not-probed' : 'not-applicable' }, scheduler: diagnostics.observation('scheduler') }, externalCalls: 0 }));
}
