import { z } from 'zod';

export const modelCapabilitySchema = z.object({
  status: z.enum(['unconfigured', 'unprobed', 'available', 'unavailable', 'paused']),
  version: z.number().int().nonnegative(),
  evidence: z.enum(['none', 'forced-tool-observed', 'tool-roundtrip']),
  reason: z.enum(['not-configured', 'not-probed', 'verified', 'forced-tool-missing', 'invalid-tool-envelope', 'protocol-changed', 'probe-mismatch', 'state-unavailable', 'paused']),
  checkedAt: z.number().int().nonnegative().optional(),
}).strict();
export type ModelCapability = z.infer<typeof modelCapabilitySchema>;
