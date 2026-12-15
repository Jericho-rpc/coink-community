import { prohibitsNewTradePlans, researchOnlyPlanReason } from './preferences.ts';
import type { ExecutionPolicy } from './preferences.ts';

export const noTradePlanReason = '当前流派没有明确的单向依据，暂不生成入场、止损、止盈和仓位。可以继续观察结构，或明确指定做多或做空方向，请求假设条件测算。';

export function analysisTradeUnavailableReason(analysis: { context?: { researchMemory?: { selection?: { personalDataMode?: string }; preferencesConfirmed?: boolean; preferences?: { executionPolicy?: Pick<ExecutionPolicy, 'allowNewTradePlans'> | null } | null } } }): string {
  return analysis.context?.researchMemory?.selection?.personalDataMode === 'exclude-all'
    ? '本次未使用任何已保存个人资料，不计算个性化仓位、风险校验或已有持仓复盘。客观行情研究可继续；需要基于已保存规则的计划时，请另次明确恢复个人资料。'
    : prohibitsNewTradePlans(analysis.context?.researchMemory) ? researchOnlyPlanReason : noTradePlanReason;
}

/** Old neutral records may contain an implicit EMA-directed estimate. */
export function availableAnalysisTrade<T extends { direction: string; directionSource?: 'method-bias' | 'user-request' }>(analysis: { bias: string; trade?: T }): T | undefined {
  const trade = analysis.trade;
  if (!trade || !['long', 'short'].includes(trade.direction)) return undefined;
  if (trade.directionSource === 'user-request') return trade;
  return analysis.bias === 'bullish' && trade.direction === 'long' || analysis.bias === 'bearish' && trade.direction === 'short' ? trade : undefined;
}
