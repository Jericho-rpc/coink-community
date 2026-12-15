import { createHash } from 'node:crypto';
export { evaluateRules, ruleWarmup } from '../shared/strategy-evaluation.ts';
import type { StrategySpec } from '../shared/runtime.ts';
export { strategyRuleSchema, strategySpecSchema } from '../shared/strategy-rule-schema.ts';

export const fingerprint = (value: unknown) => createHash('sha256').update(JSON.stringify(value)).digest('hex');
export function strategyHash(strategy: { symbol: string; interval: string; revision: number; spec: StrategySpec }) { return fingerprint({ symbol: strategy.symbol, interval: strategy.interval, revision: strategy.revision, spec: strategy.spec }); }

export { compileStrategyText } from '../shared/strategy-compiler.ts';
export { simulateRules } from '../shared/strategy-backtest.ts';
