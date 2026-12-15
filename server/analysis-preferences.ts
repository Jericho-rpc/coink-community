import { executionPolicySchema, prohibitsNewTradePlans, researchOnlyPlanReason } from '../shared/preferences.ts';
import type { Analysis, Settings } from '../shared/types.ts';
import { availableAnalysisTrade } from '../shared/analysis-plan.ts';
import { calculatePlan } from '../shared/plan-calculation.ts';
import { sizePlanRisk } from '../shared/plan-figures.ts';
import { formatPrice } from '../shared/price-format.ts';
import {createRiskSelection} from '../shared/analysis-authority.ts';

/** Apply confirmed risk budgets independently of whether a trade is available. */
export function applyExecutionPreferences(analysis: Analysis, settings: Pick<Settings, 'accountBalance'|'riskPercent'|'revision'|'budgetConfirmed'>): Analysis {
  if (analysis.context?.marketEvidence?.valuationAvailable === false) {
    delete analysis.trade; delete analysis.policyEvaluation;
    analysis.limitations.push('本轮报价币未取得同一时点的USDT换算依据，或行情来自未验证副本；保留原报价币的结构观察，不生成USDT仓位、止损金额或持仓估值。');
  }
  const trade = availableAnalysisTrade(analysis);
  if (!trade) {
    delete analysis.trade;
    delete analysis.policyEvaluation;
  }
  const memory = analysis.context?.researchMemory;
  if(analysis.context?.account)analysis.context.account.riskSelection=createRiskSelection(settings,memory);
  if (!memory?.preferencesConfirmed || !memory.preferences?.executionPolicy) return analysis;
  const parsed = executionPolicySchema.safeParse(memory.preferences.executionPolicy);
  if (!parsed.success) throw new Error('已保存的结构化交易规则无效');
  const policy = parsed.data;
  const riskBudgetUsdt = settings.accountBalance * policy.riskPercent / 100;
  if (!Number.isFinite(settings.accountBalance) || settings.accountBalance <= 0 || !Number.isFinite(riskBudgetUsdt) || riskBudgetUsdt <= 0)
    throw new Error('风险测算缺少有效参考预算');
  if (analysis.context?.account) Object.assign(analysis.context.account, {
    riskPercent: policy.riskPercent, riskBudgetUsdt, source: 'confirmed-execution-policy' as const,
  });
  if (prohibitsNewTradePlans(memory)) {
    delete analysis.trade;
    delete analysis.policyEvaluation;
    analysis.limitations.push(researchOnlyPlanReason);
    return analysis;
  }
  if (!trade) return analysis;
  const sign = trade.direction === 'long' ? 1 : -1;
  const unitCostUsdt = trade.entry * policy.roundTripCostBps / 10000;
  const unitRiskUsdt = Math.abs(trade.entry - trade.stopLoss) + unitCostUsdt;
  if (!Number.isFinite(unitRiskUsdt) || unitRiskUsdt <= 0)
    throw new Error('风险测算缺少有效预算或止损距离');
  const sized = sizePlanRisk(trade, settings.accountBalance, policy.riskPercent, policy.roundTripCostBps);
  const calculation = sized && calculatePlan({...trade,quantity:sized.quantity,roundTripCostBps:policy.roundTripCostBps});
  if (!sized || !calculation) throw new Error('交易计划超出有效数值范围，未生成执行参考');
  const quantity = sized.quantity, targetNetRiskRewards = calculation.targets.map(tp=>tp.netR!);
  const netRiskReward = calculation.referenceNetRiskReward!;
  Object.assign(trade, { quantity, riskAmount: calculation.netRisk!, notional: calculation.notional, riskReward: netRiskReward, roundTripCostBps:policy.roundTripCostBps, calculation });
  const checks: NonNullable<Analysis['policyEvaluation']>['checks'] = [
    { code: 'risk_budget', label: '含成本风险预算', status: 'passed', detail: `按本地预算的 ${policy.riskPercent}% 限制止损风险，并限制名义金额不超过本地预算；不是交易所净值。` },
    { code: 'minimum_net_reward', label: `目标${trade.takeProfits.length>1?2:1}净盈亏比`, status: netRiskReward >= policy.minNetRiskReward ? 'passed' : 'failed', detail: `目标${trade.takeProfits.length>1?2:1}净盈亏比 ${netRiskReward.toFixed(3)}R，已保存最低要求 ${policy.minNetRiskReward}R（仅一档时采用目标1）。逐档净R另列，未将目标概率计入。` },
    { code: 'entry_mode', label: policy.entryMode === 'left' ? '左侧入场' : '右侧入场', status: 'unknown', detail: policy.entryMode === 'left'
      ? '偏好在执行周期结构反应区提前参与；当前有限规则没有验证可执行反应区，未据此修改入场价。'
      : '偏好等待执行周期确认；当前有限规则没有定义并验证可执行确认触发器，不能视为已经入场确认。' },
  ];
  const disciplineCopy = {
    no_loss_add: ['不允许亏损加仓', '只掌握当前币种手动台账，缺少完整账户、加仓关联和实际委托，不能证明没有亏损加仓。'],
    no_countertrend: ['不做逆势交易', '当前周期规则倾向不等于多周期趋势与用户的逆势定义，尚未验证。'],
    no_major_event: ['重大数据前不开仓', '当前未接入宏观数据日历与禁止开仓时间窗，尚未验证。'],
    no_chasing: ['不追涨杀跌', '没有用户确认的追涨杀跌量化阈值与完整成交行为，尚未验证。'],
  } as const;
  for (const discipline of policy.disciplines) {
    const [label, detail] = disciplineCopy[discipline];
    const losingSameDirection = discipline === 'no_loss_add'
      && analysis.context?.manualLedger?.positions.some(position => position.direction === trade.direction && position.unrealizedPnlUsdt < 0);
    checks.push({ code: discipline, label, status: losingSameDirection ? 'failed' : 'unknown', detail: losingSameDirection
      ? '当前币种的手动台账存在同方向浮亏记录；此计划若增加该方向敞口，会与禁止亏损加仓偏好冲突。未读取实际委托。' : detail });
  }
  let breakEven: NonNullable<Analysis['policyEvaluation']>['breakEven'] = null;
  if (policy.breakEvenTriggerR !== null) {
    // Cost is a fixed estimate based on entry notional, never a realized fill fee.
    const triggerPrice = trade.entry + sign * (policy.breakEvenTriggerR * unitRiskUsdt + unitCostUsdt);
    const stopPrice = trade.entry + sign * unitCostUsdt;
    if (triggerPrice > 0 && stopPrice > 0 && Number.isFinite(triggerPrice))
      breakEven = { triggerR: policy.breakEvenTriggerR, triggerPrice, stopPrice, advisoryOnly: true };
    else checks.push({ code: 'break_even_range', label: '保本参考', status: 'unknown', detail: '当前止损距离和自定义R对应的触发价非正，未生成保本参考。' });
  }
  analysis.policyEvaluation = {
    source: 'user-confirmed-execution-policy', policy, status: checks.some(check => check.status === 'failed') ? 'not_recommended' : 'within_limits',
    riskBudgetUsdt, unitCostUsdt, unitRiskUsdt, targetNetRiskRewards, netRiskReward, breakEven, checks,
  };
  analysis.limitations.push(`结构化交易规则已按用户明确保存的配置应用。往返手续费与预估滑点合计 ${policy.roundTripCostBps} bps，固定按入场价估算；未含资金费、市场冲击、跳空和实际成交费用。`);
  analysis.limitations.push('保本触发价按扣除预估往返成本后的净浮盈计算，仅为研究参考；不会自动移动止损、执行委托或修改已保存计划。数值通过不代表入场与交易纪律已验证。');
  return analysis;
}

export function executionPreferencesMarkdown(analysis: Analysis): string {
  if (prohibitsNewTradePlans(analysis.context?.researchMemory)) return '### 已确认交易规则\n' + researchOnlyPlanReason;
  const evaluation = analysis.policyEvaluation;
  if (!evaluation) return '';
  const { policy, checks, breakEven } = evaluation;
  const detailed = policy.analysisStyle === 'detailed' || policy.analysisSections === 'full' || evaluation.status === 'not_recommended';
  const lines = [
    '### 已确认交易规则检查',
    evaluation.status === 'not_recommended' ? '**不建议按当前测算执行：存在未满足的已保存规则。计划保留供研究。**' : '已满足当前数值限制；入场和缺少证据的交易纪律仍未验证。',
    `偏好${policy.entryMode === 'left' ? '左侧' : '右侧'}入场；单笔含成本风险上限 ${policy.riskPercent}%；目标${analysis.trade?.takeProfits.length===1?1:2}最低净盈亏比 ${policy.minNetRiskReward}R（仅一档时采用目标1）。`,
    `往返费用与滑点估计 ${policy.roundTripCostBps} bps；逐档净盈亏比 ${evaluation.targetNetRiskRewards.map(value => `${value.toFixed(2)}R`).join(' / ')}。`,
  ];
  if (detailed) lines.push(...checks.map(check => `- ${check.status === 'passed' ? '数值通过' : check.status === 'failed' ? '未满足' : '未验证'} · ${check.label}：${check.detail}`));
  else lines.push(`未验证项目：${checks.filter(check => check.status === 'unknown').map(check => check.label).join('、') || '无'}。`);
  lines.push(breakEven
    ? `保本参考（仅建议）：净浮盈达到 ${breakEven.triggerR}R 时，参考触发价 ${formatPrice(breakEven.triggerPrice)}、含成本保本止损价 ${formatPrice(breakEven.stopPrice)}。不会自动修改止损或下单。`
    : policy.breakEvenTriggerR === null ? '已选择不生成自动移动保本的参考；系统仍不会操作实际止损。' : '当前未生成有效保本参考。');
  return lines.join('\n\n');
}
