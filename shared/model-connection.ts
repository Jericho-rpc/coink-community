import { z } from 'zod';
import { modelEndpointScope } from './model-endpoint.ts';

export const modelCredentialSchema = z.object({
  source: z.enum(['none', 'stored', 'server']), stored: z.boolean(), serverAvailable: z.boolean(),
}).strict();
export type ModelCredential = z.infer<typeof modelCredentialSchema>;

const modelLabel = z.string().trim().min(1).max(200);
export const modelConnectionSchema = z.object({
  protocol: z.enum(['responses', 'chat-completions']),
  endpoint: z.string().max(2048).refine(value => value === '站方托管端点' || modelEndpointScope(value) !== null),
  requestedModel: modelLabel,
  reportedModels: z.tuple([modelLabel.nullable(), modelLabel.nullable()]),
  identity: z.enum(['same', 'different', 'not-reported', 'managed']),
  credentialSource: z.enum(['none', 'stored', 'server']),
  checkedAt: z.number().int().nonnegative(),
  requests: z.literal(2), evidence: z.literal('chart-tool-roundtrip'),
  routingVerified: z.literal(false), settingsSaved: z.literal(false),
}).strict().superRefine((row, context) => {
  const expected = row.endpoint === '站方托管端点' ? 'managed'
    : row.reportedModels.some(value => value === null) ? 'not-reported'
    : row.reportedModels.every(value => value === row.requestedModel) ? 'same' : 'different';
  if (row.identity !== expected) context.addIssue({ code: 'custom', message: '模型标识回执不一致' });
  if (row.identity === 'managed' && (row.requestedModel !== 'Coink AI' || row.reportedModels.some(value => value !== null)))
    context.addIssue({ code: 'custom', message: '托管模型信息不得公开' });
});
export type ModelConnection = z.infer<typeof modelConnectionSchema>;
