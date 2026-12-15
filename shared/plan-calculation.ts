import { z } from 'zod';

export type PlanParameters = { direction: 'long' | 'short'; entry: number; stopLoss: number; takeProfit: number; takeProfits?: { price: number; allocation: number }[]; quantity: number; roundTripCostBps?: number | null };
const positive = (n: number) => Number.isFinite(n) && n > 0;
export const samePlanNumber = (a: number, b: number) => Number.isFinite(a) && Number.isFinite(b)
  && Math.abs(a - b) <= Number.EPSILON * Math.max(Math.abs(a), Math.abs(b)) * 16;
const finite = z.number().finite(), pos = finite.positive();
export const planCalculationSchema = z.object({
  schema: z.literal(1), costBasis: z.enum(['entry-notional-estimate', 'not-provided']), roundTripCostBps: finite.min(0).max(200).nullable(),
  notional: pos, unitCost: finite.nonnegative().nullable(), grossRisk: pos, netRisk: pos.nullable(),
  grossReward: pos, netReward: finite.nullable(), grossRiskReward: pos, netRiskReward: finite.nullable(),
  referenceGrossRiskReward: pos, referenceNetRiskReward: finite.nullable(),
  targets: z.array(z.object({ price: pos, allocation: pos.max(1), quantity: pos, grossReward: pos, netReward: finite.nullable(), grossR: pos, netR: finite.nullable() }).strict()).min(1).max(3),
}).strict();
export type PlanCalculation = z.infer<typeof planCalculationSchema>;

/** Preserve the arithmetic even when a known cost makes a target unusable. */
export function planCostIssue(calculation: PlanCalculation): string | undefined {
  const invalid = calculation.targets.findIndex(target => target.netReward !== null && target.netReward <= 0);
  return invalid < 0 ? undefined : `目标${invalid + 1}扣除往返费用与滑点后的收益不大于零，不能作为有效计划保存；请调整价位或核对成本。`;
}

/** All targets close their assigned part of the ORIGINAL opening quantity.
 * Costs are one fixed round-trip estimate per unit of opening size, not an
 * extra full-position cost at every target. Funding/gaps/fills are unknown. */
export function calculatePlan(plan: PlanParameters): PlanCalculation | null {
  if (!['long', 'short'].includes(plan.direction) || ![plan.entry, plan.stopLoss, plan.takeProfit, plan.quantity].every(positive)) return null;
  const sign = plan.direction === 'long' ? 1 : -1, gap = sign * (plan.entry - plan.stopLoss);
  const targets = plan.takeProfits ?? [{ price: plan.takeProfit, allocation: 1 }];
  if (!positive(gap) || targets.length < 1 || targets.length > 3
    || Math.abs(targets.reduce((sum, tp) => sum + tp.allocation, 0) - 1) >= 1e-6
    || !targets.every((tp, i) => positive(tp.price) && positive(tp.allocation) && tp.allocation <= 1
      && sign * (tp.price - plan.entry) > 0 && (!i || sign * (tp.price - targets[i - 1].price) > 0))
    || !samePlanNumber(plan.takeProfit, (targets[1] ?? targets[0]).price)) return null;
  const bps = plan.roundTripCostBps ?? null;
  if (bps !== null && (!Number.isFinite(bps) || bps < 0 || bps > 200)) return null;
  const unitCost = bps === null ? null : plan.entry * bps / 10000, grossRisk = gap * plan.quantity;
  const unitRisk = unitCost === null ? null : gap + unitCost;
  const rows = targets.map(tp => {
    const quantity = plan.quantity * tp.allocation, distance = sign * (tp.price - plan.entry);
    return { ...tp, quantity, grossReward: distance * quantity, netReward: unitCost === null ? null : (distance - unitCost) * quantity,
      grossR: distance / gap, netR: unitRisk === null ? null : (distance - unitCost!) / unitRisk };
  });
  const grossReward = rows.reduce((sum, tp) => sum + tp.grossReward, 0);
  const netRisk = unitRisk === null ? null : unitRisk * plan.quantity;
  const netReward = unitCost === null ? null : rows.reduce((sum, tp) => sum + tp.netReward!, 0);
  const result = { schema: 1 as const, costBasis: bps === null ? 'not-provided' as const : 'entry-notional-estimate' as const, roundTripCostBps: bps,
    notional: plan.entry * plan.quantity, unitCost, grossRisk, netRisk, grossReward, netReward, grossRiskReward: grossReward / grossRisk,
    netRiskReward: netRisk === null ? null : netReward! / netRisk, referenceGrossRiskReward: (rows[1] ?? rows[0]).grossR,
    referenceNetRiskReward: (rows[1] ?? rows[0]).netR, targets: rows };
  const parsed = planCalculationSchema.safeParse(result);
  return parsed.success ? parsed.data : null;
}

export function planCalculationMatches(plan: PlanParameters, saved: unknown): boolean {
  const parsed = planCalculationSchema.safeParse(saved), expected = calculatePlan(plan);
  if (!parsed.success || !expected) return false;
  const equal = (a: unknown, b: unknown): boolean => typeof a === 'number' && typeof b === 'number' ? samePlanNumber(a, b)
    : Array.isArray(a) && Array.isArray(b) ? a.length === b.length && a.every((v, i) => equal(v, b[i]))
    : a !== null && b !== null && typeof a === 'object' && typeof b === 'object'
      ? Object.keys(a).length === Object.keys(b).length && Object.entries(a).every(([k, v]) => equal(v, (b as Record<string, unknown>)[k])) : a === b;
  return equal(parsed.data, expected);
}

export function planNumbersChanged(a: PlanParameters, b: PlanParameters): boolean {
  return (['direction','entry','stopLoss','takeProfit','quantity','roundTripCostBps'] as const).some(k => (a[k] ?? null) !== (b[k] ?? null))
    || JSON.stringify(a.takeProfits ?? [{price:a.takeProfit,allocation:1}]) !== JSON.stringify(b.takeProfits ?? [{price:b.takeProfit,allocation:1}]);
}
