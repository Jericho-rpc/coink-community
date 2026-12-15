import { z } from 'zod';
import { closePositionFigures } from '../shared/ledger';
import { planCalculationSchema } from '../shared/plan-calculation';
import { planAnalysisReferenceSchema, planResearchReviewSchema } from '../shared/plan-record';
import {planPolicyReceiptSchema} from '../shared/plan-policy';
import {journalReviewSchema} from '../shared/journal-review';
import type { PendingLedgerAction } from './ledger-recovery';

const positive = z.number().finite().positive(), fee = z.number().finite().nonnegative();
const revision = z.number().int().nonnegative(), timestamp = z.number().int().positive();
const identity = { id: z.string().uuid(), symbol: z.string().min(1).max(30), direction: z.enum(['long', 'short']), entry: positive, quantity: positive };
const metadata = { createdAt: timestamp, updatedAt: timestamp, revision: revision.optional() };
const takeProfits = z.array(z.object({ price: positive, allocation: positive.max(1) })).min(1).max(3).optional();
const calculationFields={roundTripCostBps:fee.max(200).nullable().optional(),calculation:planCalculationSchema.optional(),analysisReference:planAnalysisReferenceSchema.optional(),policyReceipt:planPolicyReceiptSchema.optional()};
const snapshot = z.object({ id: z.string().uuid(), entry: positive, stopLoss: positive, takeProfit: positive, takeProfits, quantity: positive, method: z.string(), ...calculationFields });
const execution = z.object({ requestId: z.string().uuid(), requestKey: z.string().regex(/^[a-f0-9]{64}$/), positionId: z.string().uuid(), entry: positive, quantity: positive, leverage: positive.min(1).max(125), entryFees: fee, openedAt: timestamp, recordedAt: timestamp });
const planSchema = z.object({ ...identity, ...metadata, stopLoss: positive, takeProfit: positive, takeProfits, status: z.enum(['watching', 'active', 'completed', 'cancelled']), notes: z.string(), method: z.string(), execution: execution.optional(), researchReview:planResearchReviewSchema.optional(), ...calculationFields }).refine(row=>!row.researchReview||row.analysisReference?.requestId===row.researchReview.sourceRequestId);
const positionSchema = z.object({ ...identity, ...metadata, leverage: positive.min(1).max(125), notes: z.string(), openedAt: timestamp.optional(), entryFees: fee.optional(), remainingEntryFees: fee.optional(), planId: z.string().uuid().optional(), planSnapshot: snapshot.optional() });
const settlementSchema = z.object({ requestId: z.string().uuid(), requestKey: z.string().regex(/^[a-f0-9]{64}$/), positionId: z.string().uuid(), planId: z.string().uuid().optional(), entryFees: fee, exitFees: fee, closedAt: timestamp, recordedAt: timestamp, remainingQuantity: fee, remainingEntryFees: fee, positionBefore: positionSchema, reversedAt: timestamp.optional() });
const journalSchema = z.object({ ...identity, ...metadata, exit: positive, fees: fee, pnl: z.number().finite(), pnlPercent: z.number().finite(), notes: z.string(), tags: z.array(z.string()), settlement: settlementSchema,review:journalReviewSchema.optional() });
export const planRecordSchema = planSchema;
export const positionRecordSchema = positionSchema;
export const journalRecordSchema = journalSchema.extend({ settlement: settlementSchema.optional() });
const openingReceipt = z.object({ requestId: z.string().uuid(), expectedRevision: revision, planId: z.string().uuid(), positionId: z.string().uuid(), entry: positive, quantity: positive, leverage: positive.min(1).max(125), entryFees: fee, openedAt: timestamp, notes: z.string() });
const invalid = (): never => { throw new Error('成交响应不完整或与原请求不符，原记录已保留，请继续核对。'); };
const requireMatch = (valid: boolean) => { if (!valid) invalid(); };
const matchesTarget = (row: z.infer<typeof positionSchema> | z.infer<typeof journalSchema> | z.infer<typeof planSchema>, request: PendingLedgerAction) => row.id === request.target.id && row.symbol === request.target.symbol && row.direction === request.target.direction && row.entry === request.target.entry && row.quantity === request.target.quantity;
const feeBalance = (row: z.infer<typeof positionSchema>) => row.remainingEntryFees ?? row.entryFees ?? 0;

export function checkSettlement(journal: z.infer<typeof journalSchema>) {
  const s = journal.settlement, before = s.positionBefore;
  requireMatch(s.positionId === before.id && s.planId === before.planId && journal.symbol === before.symbol && journal.direction === before.direction && journal.entry === before.entry
    && journal.quantity <= before.quantity && journal.createdAt === s.closedAt && (!before.openedAt || s.closedAt >= before.openedAt));
  const figures = closePositionFigures(before, journal.quantity, journal.exit, s.exitFees);
  requireMatch(Object.values(figures).every(Number.isFinite) && figures.remainingQuantity >= 0 && figures.remainingEntryFees >= 0);
  for (const field of ['entryFees', 'exitFees', 'remainingQuantity', 'remainingEntryFees'] as const) requireMatch(s[field] === figures[field]);
  for (const field of ['fees', 'pnl', 'pnlPercent'] as const) requireMatch(journal[field] === figures[field]);
}

export function verifyLedgerResponse(request: PendingLedgerAction, value: unknown) {
  if (request.kind === 'open') {
    const parsed = z.object({ plan: planSchema, position: positionSchema.nullable(), receipt: openingReceipt, replayed: z.literal(true).optional() }).safeParse(value);
    if (!parsed.success) return invalid();
    const { plan, position, receipt, replayed } = parsed.data, e = plan.execution, body = request.body;
    requireMatch(matchesTarget(plan, request) && !!e && e.requestId === request.id && receipt.planId === plan.id && receipt.positionId === e.positionId);
    for (const field of Object.keys(body) as (keyof typeof body)[]) requireMatch(receipt[field] === body[field]);
    if (position) {
      requireMatch(position.id === receipt.positionId && position.planId === plan.id && position.symbol === plan.symbol && position.direction === plan.direction && plan.status === 'active'
        && position.quantity <= e!.quantity && feeBalance(position) <= e!.entryFees);
      for (const field of ['entry', 'leverage', 'entryFees', 'openedAt'] as const) requireMatch(position[field] === e![field]);
    } else requireMatch(replayed === true && plan.status === 'completed');
    if (!replayed) {
      requireMatch(!!position && plan.status === 'active' && plan.revision === body.expectedRevision + 1);
      for (const field of ['entry', 'quantity', 'leverage', 'entryFees', 'openedAt'] as const) requireMatch(e![field] === body[field] && position![field] === body[field]);
      requireMatch(position!.remainingEntryFees === body.entryFees && position!.notes === body.notes && position!.planSnapshot?.id === plan.id);
    }
    // A replay returns today's mutable position; the receipt confirms the original fill.
    return;
  }
  const parsed = z.object({ journal: journalSchema, position: positionSchema.nullable(), plan: planSchema.nullable().optional(), replayed: z.literal(true).optional() }).safeParse(value);
  if (!parsed.success) return invalid();
  const { journal, position, plan, replayed } = parsed.data, s = journal.settlement, before = s.positionBefore;
  checkSettlement(journal);
  if (request.kind === 'close') {
    const body = request.body;
    requireMatch(!s.reversedAt && s.requestId === request.id && matchesTarget(before, request) && (before.revision ?? 0) === body.expectedRevision
      && journal.quantity === body.quantity && journal.exit === body.exit && s.exitFees === body.exitFees && s.closedAt === body.closedAt);
    if (position) requireMatch(position.id === before.id && position.symbol === before.symbol && position.direction === before.direction && position.planId === before.planId
      && position.entry === before.entry && position.leverage === before.leverage && position.openedAt === before.openedAt && (position.entryFees ?? 0) === (before.entryFees ?? 0)
      && position.quantity <= s.remainingQuantity && feeBalance(position) <= s.remainingEntryFees && (position.revision ?? 0) > (before.revision ?? 0));
    if (!replayed) {
      requireMatch(journal.revision === 1 && journal.notes === body.notes && JSON.stringify(journal.tags) === JSON.stringify([...new Set(body.tags.map(tag => tag.trim()))]));
      if (s.remainingQuantity === 0) requireMatch(position === null);
      else requireMatch(!!position && position.quantity === s.remainingQuantity && feeBalance(position) === s.remainingEntryFees && position.entry === before.entry && position.leverage === before.leverage && position.revision === body.expectedRevision + 1);
      requireMatch(before.planId ? !!plan && plan.id === before.planId && plan.execution?.positionId === before.id && plan.status === (s.remainingQuantity ? 'active' : 'completed') : plan === null);
    }
    return;
  }
  requireMatch(matchesTarget(journal, request) && !!s.reversedAt && (journal.revision ?? 0) >= request.body.expectedRevision + 1);
  if (position) requireMatch(position.id === before.id);
  if (!replayed) {
    requireMatch(journal.revision === request.body.expectedRevision + 1 && !!position && position.symbol === before.symbol && position.direction === before.direction
      && position.entry === before.entry && position.quantity === before.quantity && position.leverage === before.leverage && position.entryFees === before.entryFees
      && feeBalance(position) === feeBalance(before) && position.openedAt === before.openedAt && position.planId === before.planId
      && JSON.stringify(position.planSnapshot) === JSON.stringify(before.planSnapshot) && (position.revision ?? 0) >= (before.revision ?? 0) + 2);
    requireMatch(s.planId ? !!plan && plan.id === s.planId && plan.status === 'active' && plan.execution?.positionId === before.id : plan === null);
  }
}
