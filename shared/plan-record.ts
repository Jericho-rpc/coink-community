import { z } from 'zod';
import { marketObservationSchema } from './market-observation.ts';
import { calculatePlan, planCalculationSchema, planCalculationMatches, samePlanNumber, planNumbersChanged, type PlanParameters } from './plan-calculation.ts';
import {planChartEvidenceSchema} from './plan-evidence.ts';
import {savedPlanPolicyIssue} from './plan-policy.ts';

const positive=z.number().finite().positive(), finite=z.number().finite();
export const planResearchReviewSchema=z.object({status:z.literal('needs-review'),sourceRequestId:z.string().uuid(),correctedRequestId:z.string().uuid(),at:z.number().int().positive(),reason:z.string().min(1)}).strict();
const target=z.object({price:positive,allocation:positive.max(1)}).strict();
export const tradeAssumptionsSchema=z.object({direction:z.enum(['long','short']).optional(),entry:positive.optional(),stopLoss:positive.optional(),takeProfits:z.array(target).min(1).max(3).optional(),allocationSource:z.enum(['user','default']).optional()}).strict();
export const analysisTradeSchema=z.object({direction:z.enum(['long','short']),directionSource:z.enum(['method-bias','user-request']).optional(),entry:positive,stopLoss:positive,takeProfit:positive,takeProfits:z.array(target).min(1).max(3),quantity:positive,riskAmount:positive,notional:positive,riskReward:finite,basis:z.string().optional(),roundTripCostBps:finite.min(0).max(200).nullable().optional(),calculation:planCalculationSchema.optional(),assumptions:tradeAssumptionsSchema.optional()}).strict();
export const planAnalysisReferenceSchema=z.object({requestId:z.string().uuid(),method:z.string(),bias:z.enum(['bullish','bearish','neutral']),original:analysisTradeSchema,adjusted:z.boolean(),observation:marketObservationSchema.optional(),chart:planChartEvidenceSchema.optional()}).strict();

export function analysisTradeIssue(analysis:{trade?:unknown;policyEvaluation?:unknown;chart?:unknown}): string | undefined {
  const chart=analysis.chart as import('./chart.ts').ChartState | undefined;
  for (const drawing of chart?.objects??[]) if (drawing.planLevel) {
    const p=drawing.planLevel;
    if (p.schema!==1||p.requestId!==drawing.originRunId||drawing.type!=='horizontal'||drawing.points.length!==1||!samePlanNumber(drawing.points[0].price,p.price)) return '计划图形与绑定计算价位不符';
    if(p.requestId===chart!.runId){
      const trade=analysis.trade as z.infer<typeof analysisTradeSchema>|undefined;
      const expected=p.role==='entry'?trade?.entry:p.role==='stop'?trade?.stopLoss:p.role==='target'&&Number.isInteger(p.targetIndex)?trade?.takeProfits?.[p.targetIndex!]?.price:undefined;
      if(expected===undefined||!samePlanNumber(p.price,expected))return '本轮计划图形与结构化计划不符';
    }
  }
  if (!analysis.trade || typeof analysis.trade!=='object' || !('calculation' in analysis.trade)) return;
  const parsed=analysisTradeSchema.safeParse(analysis.trade);
  if (!parsed.success || !parsed.data.calculation || !planCalculationMatches(parsed.data,parsed.data.calculation)) return '计划计算记录无效或与价量参数不符';
  const t=parsed.data,c=t.calculation!;
  if (!samePlanNumber(t.riskAmount,c.netRisk??c.grossRisk)||!samePlanNumber(t.notional,c.notional)||!samePlanNumber(t.riskReward,c.referenceNetRiskReward??c.referenceGrossRiskReward)) return '计划风险或盈亏比与唯一计算记录不符';
  if (analysis.policyEvaluation && typeof analysis.policyEvaluation==='object') {
    const p=analysis.policyEvaluation as {unitCostUsdt?:number;unitRiskUsdt?:number;netRiskReward?:number;targetNetRiskRewards?:number[]};
    if (c.unitCost===null || !samePlanNumber(p.unitCostUsdt!,c.unitCost)||!samePlanNumber(p.unitRiskUsdt!,Math.abs(t.entry-t.stopLoss)+c.unitCost)
      || !samePlanNumber(p.netRiskReward!,c.referenceNetRiskReward!)||p.targetNetRiskRewards?.length!==c.targets.length
      || !c.targets.every((tp,i)=>samePlanNumber(tp.netR!,p.targetNetRiskRewards![i]))) return '规则评估与计划计算口径不符';
  }
}

export function savedPlanCalculationIssue(plan: PlanParameters & {symbol?:string;calculation?:unknown;analysisReference?:unknown;policyReceipt?:unknown}): string | undefined {
  if (plan.calculation!==undefined && !planCalculationMatches(plan,plan.calculation)) return '保存计划计算记录与参数不符';
  if (!calculatePlan(plan)) return '保存计划的价量或目标分配无效';
  if (plan.analysisReference!==undefined) {
    const reference=planAnalysisReferenceSchema.safeParse(plan.analysisReference);
    if (!reference.success || analysisTradeIssue({trade:reference.data.original})) return '保存计划原分析引用无效';
    if (reference.data.adjusted!==planNumbersChanged(plan,reference.data.original)) return '人工调整标识与原分析参数不符';
    if(reference.data.chart&&(reference.data.chart.runId!==reference.data.requestId||plan.symbol&&reference.data.chart.symbol!==plan.symbol
      ||reference.data.observation&&(reference.data.chart.symbol!==reference.data.observation.symbol||reference.data.chart.interval!==reference.data.observation.interval||reference.data.chart.snapshot.capturedAt!==reference.data.observation.capturedAt)))return '计划原分析图表副本与来源身份不符';
  }
  if(plan.policyReceipt!==undefined)return savedPlanPolicyIssue(plan,plan.policyReceipt);
}
