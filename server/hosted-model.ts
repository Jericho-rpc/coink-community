import {chosenRoute} from './model-routing.ts';
import { coinkEnv } from '../shared/legacy-coink.ts';
import type { PublicSettings, Settings } from '../shared/types.ts';
import { HOSTED_MODEL_INPUT_FIELDS, HOSTED_MODEL_LABEL, type HostedModelPolicy } from '../shared/edition-policy.ts';
import { modelEndpointScope } from '../shared/model-endpoint.ts';
import { modelDestination } from '../shared/model-destination.ts';
import { RuntimeError } from './runtime-error.ts';
import { capabilityBinding, capabilitySnapshot } from './model-capabilities.ts';

type Environment = Record<string, string | undefined>;
const environmentModel = (environment: Environment) => {
  const selected = chosenRoute();
  if(selected)return {baseUrl:selected.baseUrl, model:selected.model, configured:true};
  const baseUrl = (coinkEnv(environment, 'COINK_MODEL_BASE_URL') ?? '').trim().replace(/\/+$/, '');
  const model = (coinkEnv(environment, 'COINK_MODEL_ID') ?? '').trim();
  const configured = Boolean(baseUrl && model && modelEndpointScope(baseUrl) && modelDestination({ provider: 'openai-compatible', baseUrl, model }).kind === 'remote');
  return { baseUrl, model, configured };
};

/** An operator switch stops all new remote calls, including background work. */
export function hostedModelPolicy(environment: Environment = process.env): HostedModelPolicy {
  const { configured } = environmentModel(environment);
  return { mode: 'hosted', canEdit: false, configured, available: configured && coinkEnv(environment, 'COINK_AI_ENABLED') !== '0' };
}

/** Persist/export only personal preferences. Never persist the hosted config. */
export function hostedStoredSettings(settings: Settings): Settings {
  return { provider: 'local', baseUrl: '', model: '', apiKey: '', theme: settings.theme,
    accountBalance: settings.accountBalance, riskPercent: settings.riskPercent, budgetConfirmed:settings.budgetConfirmed===true,
    ...(settings.displayLocale !== undefined ? { displayLocale: settings.displayLocale } : {}),
    ...(settings.timeZone !== undefined ? { timeZone: settings.timeZone } : {}),
    ...(settings.revision !== undefined ? { revision: settings.revision } : {}) };
}

/** The returned runtime value is ephemeral; the credential stays in env. */
export function hostedRuntimeSettings(settings: Settings, environment: Environment = process.env): Settings {
  const policy = hostedModelPolicy(environment);
  if (!policy.available) throw new RuntimeError(503, policy.configured ? 'hosted_ai_paused' : 'hosted_model_unavailable',
    policy.configured ? 'Coink AI 暂停新分析，请稍后重试；历史记录仍可查看。' : 'Coink AI 暂未配置完成，请稍后重试。');
  const { baseUrl, model } = environmentModel(environment);
  return { ...hostedStoredSettings(settings), provider: 'openai-compatible', baseUrl, model, apiKey: '' };
}

export function hostedPublicSettings(settings: Settings, environment: Environment = process.env): PublicSettings & {
  modelPolicy: 'hosted'; modelConfigured: boolean; modelAvailable: boolean; billingMode: 'invitation-preview';
} {
  const { apiKey: _key, ...preferences } = hostedStoredSettings(settings);
  const policy = hostedModelPolicy(environment);
  const { baseUrl, model } = environmentModel(environment);
  const capability = !policy.configured ? { status: 'unconfigured' as const, version: 0, evidence: 'none' as const, reason: 'not-configured' as const }
    : !policy.available ? { status: 'paused' as const, version: 0, evidence: 'none' as const, reason: 'paused' as const }
    : capabilitySnapshot(capabilityBinding(baseUrl, model, chosenRoute()?.key() ?? (coinkEnv(environment, 'COINK_MODEL_API_KEY') ?? '').trim()));
  return { ...preferences, provider: 'openai-compatible', baseUrl: '', model: HOSTED_MODEL_LABEL,
    revision: settings.revision ?? 0, hasApiKey: false, modelPolicy: 'hosted', modelConfigured: policy.configured,
    modelAvailable: policy.available && capability.status !== 'unavailable', modelCapability: capability,
    modelDestination: modelDestination({ provider: 'openai-compatible', baseUrl, model }), billingMode: 'invitation-preview' };
}

/** Reject fields before parsing, so stripped/empty fields cannot bypass policy. */
export function assertHostedSettingsInput(payload: unknown): void {
  if (payload && typeof payload === 'object' && HOSTED_MODEL_INPUT_FIELDS.some(field => Object.prototype.hasOwnProperty.call(payload, field)))
    throw new RuntimeError(403, 'hosted_model_managed', '请在 AI 模型设置中单独保存模型信息。');
}
