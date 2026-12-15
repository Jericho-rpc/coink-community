import { z } from 'zod';
import { numberInput } from './number-input.ts';

export const executionPolicySchema = z.object({
  // Absent on legacy records; only an explicit saved false prohibits new plans.
  allowNewTradePlans: z.boolean().optional(),
  entryMode: z.enum(['left', 'right']),
  riskPercent: z.number().finite().min(0.1).max(10),
  roundTripCostBps: z.number().finite().min(0).max(200),
  breakEvenTriggerR: z.number().finite().min(0.1).max(10).nullable(),
  minNetRiskReward: z.number().finite().min(0.1).max(20),
  analysisStyle: z.enum(['adaptive', 'detailed']),
  analysisSections: z.enum(['full', 'adaptive']),
  disciplines: z.array(z.enum(['no_loss_add', 'no_countertrend', 'no_major_event', 'no_chasing'])).max(4)
    .refine(values => new Set(values).size === values.length, '交易纪律不能重复'),
}).strict();
export type ExecutionPolicy = z.infer<typeof executionPolicySchema>;

export const researchOnlyPlanReason = '已确认规则：只作行情研究，禁止生成和采用新的个性化交易计划。本轮不提供新计划的入场、止损、止盈、仓位或保本参数。客观行情和已有持仓事实仍可研究；恢复新计划须先修改并确认保存这项规则。';
type PolicyMemory = { preferencesConfirmed?: boolean; preferences?: { executionPolicy?: Pick<ExecutionPolicy, 'allowNewTradePlans'> | null } | null };
export function prohibitsNewTradePlans(memory?: PolicyMemory): boolean {
  return memory?.preferencesConfirmed === true && memory.preferences?.executionPolicy?.allowNewTradePlans === false;
}

// Form suggestions only. An absent policy must never become an implicit saved rule.
export const defaultExecutionPolicy: ExecutionPolicy = {
  entryMode: 'right', riskPercent: 2, roundTripCostBps: 10, breakEvenTriggerR: 1,
  minNetRiskReward: 0.4, analysisStyle: 'adaptive', analysisSections: 'full', disciplines: [],
};

export const researchPreferencesSchema = z.object({
  preferredSetups: z.array(z.string().trim().min(1).max(160)).max(30).default([]),
  preferredIntervals: z.array(z.enum(['1m', '5m', '15m', '1h', '4h', '1d', '1w', '1M'])).max(8).default([]),
  riskLimits: z.string().max(5000).default(''),
  entryRules: z.string().max(5000).default(''),
  exitRules: z.string().max(5000).default(''),
  avoidConditions: z.string().max(5000).default(''),
  maxOpenPositions: numberInput(z.number().int().min(1).max(100)).default(5),
  notes: z.string().max(10000).default(''),
  executionPolicy: executionPolicySchema.nullable().default(null),
});
export type ResearchPreferences = z.infer<typeof researchPreferencesSchema>;

// Drafts may contain unfinished numeric fields or empty setup lines. They are
// restored locally and must still pass researchPreferencesSchema before saving.
export const researchPreferenceDraftSchema = researchPreferencesSchema.extend({
  preferredSetups: z.array(z.string().max(4800)).max(4801),
  maxOpenPositions: z.number().finite(),
  executionPolicy: executionPolicySchema.extend({
    riskPercent: z.number().finite(), roundTripCostBps: z.number().finite(),
    breakEvenTriggerR: z.number().finite().nullable(), minNetRiskReward: z.number().finite(),
  }).nullable(),
}).strict();

export type ResearchPreferencePatch = Partial<Omit<ResearchPreferences, 'executionPolicy'>>;
export type PreferenceInterpretation = {
  source: string;
  draft: ResearchPreferences;
  patch: ResearchPreferencePatch;
  accepted: string[];
  unresolved: string[];
  lines: { line: number; original: string; field: keyof ResearchPreferencePatch | null; interpretation: 'field-text' | 'validated-value' | 'unresolved' }[];
  requiresReview: true;
};
