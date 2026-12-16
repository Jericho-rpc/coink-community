import { chosenRoute } from './model-routing.ts';
import { coinkEnv } from '../shared/legacy-coink.ts';
import type { Settings } from '../shared/types.ts';
import { modelEndpointScope } from '../shared/model-endpoint.ts';
import { hostedRuntimeSettings } from './hosted-model.ts';
import { capabilityBinding, capabilitySnapshot } from './model-capabilities.ts';
import type { ModelCapability } from '../shared/model-capability.ts';
import type { ModelCredential } from '../shared/model-connection.ts';
import {studyOverride} from './study-models.ts';

const configuredBaseUrl = () => (coinkEnv(process.env, 'COINK_MODEL_BASE_URL') ?? '').trim().replace(/\/+$/, '');

export function assertModelDestination(value: string, website = coinkEnv(process.env, 'COINK_EDITION') === 'commercial'): void {
  const override=studyOverride();
  if(override){if(value!==override.baseUrl)throw new Error('研究模型地址已变更');return;}
  const route=chosenRoute();
  if(route){if(value!==route.baseUrl)throw new Error('所选模型服务已变化。');return;}
  if (!website) return;
  let destination: URL;
  try { destination = new URL(value); } catch { throw new Error('模型地址无效'); }
  const configured = modelEndpointScope(configuredBaseUrl());
  if (!configured || modelEndpointScope(destination.href) !== configured) throw new Error('网站版仅允许使用站方配置的模型端点');
}
export function resolveModelSettings(settings: Settings): Settings {
  const override=studyOverride();if(override)return {...settings,...override};
  return coinkEnv(process.env, 'COINK_EDITION') === 'commercial' ? hostedRuntimeSettings(settings) : settings;
}
export function modelDefaults(): Pick<Settings, 'provider' | 'baseUrl' | 'model' | 'apiKey'> {
  if (coinkEnv(process.env, 'COINK_EDITION') === 'commercial') return { provider: 'local', baseUrl: '', model: '', apiKey: '' };
  const baseUrl = configuredBaseUrl(), model = (coinkEnv(process.env, 'COINK_MODEL_ID') ?? '').trim();
  return baseUrl && model && modelEndpointScope(baseUrl)
    ? { provider: 'openai-compatible', baseUrl, model, apiKey: '' }
    : { provider: 'local', baseUrl: '', model: '', apiKey: '' };
}
export function modelApiKey(settings: Settings): string {
  const override=studyOverride();if(override){if(settings.baseUrl!==override.baseUrl||settings.model!==override.model)throw new Error('研究模型配置已变更');return override.apiKey;}
  const route=chosenRoute();
  if(route){if(settings.model!==route.model||settings.baseUrl!==route.baseUrl)throw new Error('所选模型已变化。');return route.key();}
  if (settings.provider === 'local') return '';
  if (coinkEnv(process.env, 'COINK_EDITION') !== 'commercial' && settings.apiKey) return settings.apiKey;
  // A server credential is inherited only by requests to its configured endpoint.
  const scope = modelEndpointScope(configuredBaseUrl());
  return scope && modelEndpointScope(settings.baseUrl) === scope ? (coinkEnv(process.env, 'COINK_MODEL_API_KEY') ?? '').trim() : '';
}

export function modelCredentialStatus(settings: Settings): ModelCredential {
  const scope = modelEndpointScope(configuredBaseUrl());
  const route=chosenRoute();
  if(route)return {source:'server',stored:false,serverAvailable:true};
  const serverAvailable = Boolean(scope && modelEndpointScope(settings.baseUrl) === scope && (coinkEnv(process.env, 'COINK_MODEL_API_KEY') ?? '').trim());
  const stored = Boolean(settings.apiKey);
  return { source: settings.provider === 'local' ? 'none' : stored ? 'stored' : serverAvailable ? 'server' : 'none', stored, serverAvailable };
}

/** Passive, redacted observation. A health/settings read never probes a model. */
export function modelCapabilityStatus(settings: Settings): ModelCapability {
  if (coinkEnv(process.env, 'COINK_AI_ENABLED') === '0') return { status: 'paused', version: 0, evidence: 'none', reason: 'paused' };
  try {
    const effective = resolveModelSettings(settings);
    if (effective.provider === 'local' || !effective.baseUrl || !effective.model) return { status: 'unconfigured', version: 0, evidence: 'none', reason: 'not-configured' };
    return capabilitySnapshot(capabilityBinding(effective.baseUrl, effective.model, modelApiKey(effective)));
  } catch { return { status: 'unavailable', version: 0, evidence: 'none', reason: 'state-unavailable' }; }
}
