import { z } from 'zod';
import { displayLocales, validTimeZone } from './market-time.ts';

// A revision-bound overlay. Never duplicate model credentials or routing here.
export const workspacePreferencesSchema = z.object({
  schema: z.literal(1),
  baseRevision: z.number().int().safe().nonnegative(),
  preferences: z.object({
    revision: z.number().int().safe().positive(),
    theme: z.enum(['dark', 'light']),
    displayLocale: z.enum(displayLocales).optional(),
    timeZone: z.string().max(80).refine(value => value === 'auto' || validTimeZone(value)).optional(),
    budgetConfirmed: z.boolean().optional(),
    riskPercent: z.number().min(0.1).max(20),
    accountBalance: z.number().positive().max(1e12),
  }).strict(),
}).strict().refine(v => v.preferences.revision > v.baseRevision);
