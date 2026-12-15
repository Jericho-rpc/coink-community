import { z } from 'zod';
import { STRATEGY_RULE_COUNT, STRATEGY_QUESTION_COUNT } from './strategy-material.ts';

const period = z.number().int().min(2).max(500);
const average = z.enum(['sma', 'ema']);
export const strategyRuleSchema = z.union([
  z.object({ type: z.enum(['price_above_ma', 'price_below_ma', 'cross_above_ma', 'cross_below_ma']), period, average }),
  z.object({ type: z.enum(['ma_above_ma', 'ma_below_ma', 'ma_cross_above_ma', 'ma_cross_below_ma']), leftPeriod: period, leftAverage: average, rightPeriod: period, rightAverage: average }).refine(rule => rule.leftPeriod !== rule.rightPeriod || rule.leftAverage !== rule.rightAverage, '两条均线不能完全相同'),
  z.object({ type: z.enum(['rsi_above', 'rsi_below']), period, value: z.number().min(0).max(100) }),
  z.object({ type: z.enum(['breakout_high', 'breakdown_low']), lookback: period }),
  z.object({ type: z.literal('volume_expansion'), period, multiplier: z.number().min(1).max(100), comparison: z.enum(['gt','gte']).optional() }),
]);

export const strategySpecSchema = z.object({ direction: z.enum(['long', 'short']), entryRules: z.array(strategyRuleSchema).min(1).max(STRATEGY_RULE_COUNT), exitRules: z.array(strategyRuleSchema).max(STRATEGY_RULE_COUNT).default([]), stopLossPercent: z.number().positive().max(50), takeProfitPercent: z.number().positive().max(200), maxHoldBars: z.number().int().min(1).max(1000), description: z.string().max(8000), questions: z.array(z.string().max(500)).max(STRATEGY_QUESTION_COUNT).default([]), provenance: z.enum(['local-rules', 'model', 'manual']).default('manual') });
