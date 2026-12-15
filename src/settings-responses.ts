import { z } from 'zod';
import {displayLocales,validTimeZone} from '../shared/market-time';
import { modelEndpointScope, sameModelEndpoint } from '../shared/model-endpoint';
import { modelCapabilitySchema } from '../shared/model-capability';
import { modelConnectionSchema, modelCredentialSchema } from '../shared/model-connection';
import { modelDestination, modelDestinationSchema } from '../shared/model-destination';

export const publicSettingsSchema = z.object({
  provider: z.enum(['local', 'openai-compatible']),
  baseUrl: z.string().max(2048).refine(value => value === '' || modelEndpointScope(value) !== null),
  model: z.string().max(200),
  accountBalance: z.number().finite().min(1).max(1e12),
  riskPercent: z.number().finite().min(.1).max(20),
  budgetConfirmed:z.boolean().optional(),
  theme: z.enum(['light', 'dark']),
  revision: z.number().int().nonnegative().max(Number.MAX_SAFE_INTEGER),
  hasApiKey: z.boolean(),
  modelCapability: modelCapabilitySchema.optional(),
  modelCredential: modelCredentialSchema.optional(),
  modelDestination: modelDestinationSchema.optional(),
  displayLocale: z.enum(displayLocales).optional(), timeZone: z.string().refine(value => value === 'auto' || validTimeZone(value)).optional(),
  modelPolicy: z.literal('hosted').optional(), modelConfigured: z.boolean().optional(), modelAvailable: z.boolean().optional(), billingMode: z.literal('invitation-preview').optional(),
}).strict().refine(row => row.modelPolicy === 'hosted' ? row.provider === 'openai-compatible' && row.baseUrl === '' && row.model === 'Coink AI' && !row.hasApiKey && typeof row.modelConfigured === 'boolean' && typeof row.modelAvailable === 'boolean' && row.billingMode === 'invitation-preview' : row.provider === 'local' ? !row.hasApiKey : Boolean(row.baseUrl && row.model.trim()))
  .refine(row => !row.modelDestination || (row.modelPolicy === 'hosted'
    ? row.modelDestination.kind === (row.modelConfigured ? 'remote' : 'unconfigured')
    : JSON.stringify(row.modelDestination) === JSON.stringify(modelDestination(row))));

const fail = (): never => { throw new Error('设置响应不完整或与本次操作不符，请重新打开设置核对。'); };

export function readPublicSettings(value: unknown) {
  const result = publicSettingsSchema.safeParse(value);
  if (!result.success) return fail();
  return result.data;
}

export function readSettingsSaved(input: Record<string, any>, value: unknown) {
  const row = readPublicSettings(value), expected = input.expectedRevision;
  if (!Number.isSafeInteger(expected) || expected < 0 || expected >= Number.MAX_SAFE_INTEGER || row.revision !== expected + 1) return fail();
  for (const field of ['provider', 'model', 'theme', 'accountBalance', 'riskPercent', 'budgetConfirmed', 'displayLocale', 'timeZone'] as const) {
    if (!(field in input)) continue;
    const submitted = field === 'model' ? String(input[field]).trim() : field === 'accountBalance' || field === 'riskPercent' ? Number(input[field]) : input[field];
    if (row[field] !== submitted) return fail();
  }
  if ('baseUrl' in input && !(input.baseUrl === '' && row.baseUrl === '') && !sameModelEndpoint(input.baseUrl, row.baseUrl)) return fail();
  if (row.provider === 'openai-compatible' && input.apiKey && !input.clearApiKey && !row.hasApiKey) return fail();
  if (input.clearApiKey && row.modelCredential?.stored) return fail();
  return row;
}

export function readModelTest(input: Record<string, any>, value: unknown) {
  const result = z.object({ ok: z.literal(true), model: z.string(), capability: modelCapabilitySchema, diagnostic: modelConnectionSchema, message: z.string().trim().min(1) }).strict().safeParse(value);
  if (!result.success || result.data.model !== String(input.model ?? '').trim() || result.data.capability.status !== 'available' || result.data.capability.evidence !== 'tool-roundtrip' || result.data.capability.version < 1 || result.data.capability.reason !== 'verified' || result.data.capability.checkedAt === undefined) return fail();
  const diagnostic = result.data.diagnostic;
  if (diagnostic.requestedModel !== result.data.model || !sameModelEndpoint(String(input.baseUrl ?? ''), diagnostic.endpoint)) return fail();
  const expectedProtocol = /\/chat\/completions\/?$/.test(String(input.baseUrl)) ? 'chat-completions' : /\/responses\/?$/.test(String(input.baseUrl)) || /^gpt-6(?:\.1-sol|-astra)(?:-|$)/i.test(result.data.model) ? 'responses' : 'chat-completions';
  if (diagnostic.protocol !== expectedProtocol || diagnostic.checkedAt < result.data.capability.checkedAt) return fail();
  return result.data;
}
