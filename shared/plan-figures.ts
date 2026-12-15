import type { TakeProfit } from './types';
import { calculatePlan } from './plan-calculation.ts';

type PlanPrices = { direction: 'long' | 'short'; entry: number; stopLoss: number };
type PlanPayoff = PlanPrices & { quantity: number; takeProfit: number; takeProfits?: TakeProfit[] };
const positive = (value: number) => Number.isFinite(value) && value > 0;
const validStop = (plan: PlanPrices) => positive(plan.entry) && positive(plan.stopLoss)
  && (plan.direction === 'long' ? plan.stopLoss < plan.entry : plan.direction === 'short' && plan.stopLoss > plan.entry);
const amount = (value: number) => positive(value) ? value : null;

/** Gross payoff assumes each target closes its assigned share of the opening size. */
export function planPayoff(plan: PlanPayoff) {
  const result = calculatePlan(plan);
  return { risk:result?.grossRisk ?? null, reward:result?.grossReward ?? null, riskReward:result?.grossRiskReward ?? null };
}

/** Size a manual plan within both the default risk budget and unleveraged balance. */
export function sizePlanRisk(plan: PlanPrices, accountBalance: number, riskPercent: number, roundTripCostBps: number | null = null) {
  if (!validStop(plan) || !positive(accountBalance) || accountBalance > 1e12
    || !Number.isFinite(riskPercent) || riskPercent < 0.1 || riskPercent > 20) return null;
  if (roundTripCostBps !== null && (!Number.isFinite(roundTripCostBps) || roundTripCostBps < 0 || roundTripCostBps > 200)) return null;
  const gap = Math.abs(plan.entry - plan.stopLoss) + plan.entry * (roundTripCostBps ?? 0) / 10000, budget = accountBalance * riskPercent / 100;
  let quantity = Math.min(budget / gap, accountBalance / plan.entry);
  // Avoid rounding the chosen quantity upward past either limit.
  if (quantity * gap > budget || quantity * plan.entry > accountBalance) quantity *= 1 - Number.EPSILON;
  const risk = quantity * gap, notional = quantity * plan.entry;
  return [quantity, risk, notional].every(positive) && risk <= budget && notional <= accountBalance
    ? { quantity, risk, notional, budget } : null;
}

export const allocationPercent = (allocation: number) => Number.isFinite(allocation * 100)
  ? (allocation * 100).toLocaleString('en-US', { maximumSignificantDigits: 10 }) : '—';
