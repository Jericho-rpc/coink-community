import {z} from 'zod';
import {executionPolicySchema,researchOnlyPlanReason} from './preferences.ts';
import {calculatePlan,planCostIssue,samePlanNumber,type PlanParameters} from './plan-calculation.ts';

const finite=z.number().finite(),positive=finite.positive(),revision=z.number().int().nonnegative().safe();
export const planPolicyReceiptSchema=z.object({
  schema:z.literal(1),rule:z.literal('confirmed-plan-numerics-v1'),checkedAt:z.number().int().positive(),
  settingsRevision:revision,preferencesRevision:revision,referenceBalanceUsdt:positive,
  policy:executionPolicySchema.nullable(),riskBudgetUsdt:positive.nullable(),
  status:z.enum(['no-confirmed-policy','numerical-rules-passed']),
  unknown:z.array(z.string()),
}).strict();
export type PlanPolicyReceipt=z.infer<typeof planPolicyReceiptSchema>;

/** Synchronous, deterministic gate for proposed plans; actual ledger fills are facts. */
export function planPolicyIssue(plan:PlanParameters,balance:number,policy:z.infer<typeof executionPolicySchema>|null):string|undefined {
  if(policy?.allowNewTradePlans===false)return researchOnlyPlanReason;
  const calculation=calculatePlan(plan);
  if(!calculation)return '计划的方向、价量或目标分配无效。';
  const costIssue=planCostIssue(calculation);if(costIssue)return costIssue;
  if(!policy)return;
  if(!Number.isFinite(balance)||balance<=0)return '缺少有效参考余额，不能校验已确认的风险规则。';
  if(calculation.roundTripCostBps===null||calculation.roundTripCostBps<policy.roundTripCostBps)return `计划成本须明确提供，且不低于已确认的 ${policy.roundTripCostBps} bps 估计。`;
  const budget=balance*policy.riskPercent/100;
  if(!Number.isFinite(budget)||budget<=0)return '已确认风险预算超出有效范围。';
  if(calculation.netRisk===null||calculation.netRisk>budget&&!samePlanNumber(calculation.netRisk,budget))return `计划含成本止损风险超过已确认预算 ${budget} USDT（参考余额的 ${policy.riskPercent}%）。`;
  if(calculation.notional>balance&&!samePlanNumber(calculation.notional,balance))return '本研究计划的名义金额不能超过参考余额；当前没有杠杆下单或借贷模型。';
  if(calculation.referenceNetRiskReward===null||calculation.referenceNetRiskReward<policy.minNetRiskReward&&!samePlanNumber(calculation.referenceNetRiskReward,policy.minNetRiskReward))return `目标${calculation.targets.length>1?2:1}净盈亏比低于已确认的 ${policy.minNetRiskReward}R。`;
}

export function savedPlanPolicyIssue(plan:PlanParameters,raw:unknown):string|undefined {
  const parsed=planPolicyReceiptSchema.safeParse(raw);if(!parsed.success)return '计划规则回执格式无效。';
  const r=parsed.data,budget=r.policy?r.referenceBalanceUsdt*r.policy.riskPercent/100:null;
  if(r.status!==(r.policy?'numerical-rules-passed':'no-confirmed-policy')
    ||(budget===null?r.riskBudgetUsdt!==null:r.riskBudgetUsdt===null||!samePlanNumber(budget,r.riskBudgetUsdt)))return '计划规则回执的状态或预算不一致。';
  return planPolicyIssue(plan,r.referenceBalanceUsdt,r.policy);
}
