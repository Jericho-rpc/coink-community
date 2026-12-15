import { z } from 'zod';
import { modelEndpointScope } from './model-endpoint.ts';

/** Public routing metadata only. Never include endpoint paths or credentials. */
export const modelDestinationSchema = z.discriminatedUnion('kind', [
  z.object({ kind: z.literal('local') }).strict(),
  z.object({ kind: z.literal('unconfigured') }).strict(),
  z.object({ kind: z.literal('remote'), serviceOrigin: z.string().max(2048).refine(value => {
    try { return modelEndpointScope(value) !== null && new URL(value).origin === value; } catch { return false; }
  }), requestedModel: z.string().trim().min(1).max(200).refine(value => !/[\u0000-\u001f\u007f]/.test(value)) }).strict(),
]);
export type ModelDestination = z.infer<typeof modelDestinationSchema>;

export function modelDestination(settings: { provider: 'local' | 'openai-compatible'; baseUrl: string; model: string }): ModelDestination {
  if (settings.provider === 'local') return { kind: 'local' };
  if (!modelEndpointScope(settings.baseUrl) || !settings.model.trim()) return { kind: 'unconfigured' };
  const result = modelDestinationSchema.safeParse({ kind: 'remote', serviceOrigin: new URL(settings.baseUrl).origin, requestedModel: settings.model.trim() });
  return result.success ? result.data : { kind: 'unconfigured' };
}
