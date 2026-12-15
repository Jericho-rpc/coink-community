import { createHash, randomUUID } from 'node:crypto';
import type { Express } from 'express';
import { z } from 'zod';
import { numberInput } from '../shared/number-input.ts';
import { activeJournalEntries, closePositionFigures, hasPlanTradeHistory, hasPositionSettlements } from '../shared/ledger.ts';
import type { JournalEntry, Plan, PlanSnapshot, Position } from '../shared/types.ts';
import type { Store } from './store.ts';
import { RuntimeError } from './runtime-error.ts';
import { isUsdtLedgerSymbol } from '../shared/market-symbol.ts';

const now = () => Math.floor(Date.now() / 1000), positive = numberInput(z.number().finite().positive()), fee = numberInput(z.number().finite().nonnegative());
const revision = z.number().int().nonnegative(), timestamp = z.number().int().positive();
const key = (value: unknown) => createHash('sha256').update(JSON.stringify(value)).digest('hex');
const changed = () => new RuntimeError(409, 'ledger_changed', '记录已变化，请刷新后核对最新数量及状态。');
const finitePositive = (value: number) => Number.isFinite(value) && value > 0;
const requireUsdt = (symbol: string) => { if (!isUsdtLedgerSymbol(symbol)) throw new RuntimeError(400, 'ledger_quote_unsupported', '此旧记录不是 USDT 报价，已暂停成交操作。原记录保留，请导出后核对报价单位。'); };

export function validateLedgerEdit(store: Store, collection: string, previous: Plan | Position | JournalEntry, next: Plan | Position | JournalEntry) {
  if (collection === 'plans' && (previous as Plan).execution) {
    for (const field of ['symbol', 'direction', 'entry', 'stopLoss', 'takeProfit', 'takeProfits', 'quantity', 'method', 'status', 'roundTripCostBps'] as const)
      if (JSON.stringify((previous as Plan)[field]) !== JSON.stringify((next as Plan)[field])) throw new RuntimeError(409, 'linked_plan_locked', '计划已关联开仓记录，参数及状态由成交记录保留；可修改备注。平仓后会自动更新计划状态。');
  }
  if (collection === 'positions') {
    const prior = previous as Position, updated = next as Position;
    const fields = hasPositionSettlements(store.data.journal, prior.id) ? ['symbol', 'direction', 'entry', 'quantity', 'leverage', 'openedAt', 'entryFees'] as const : prior.planId ? ['symbol', 'direction'] as const : [];
    if (fields.some(field => field === 'entryFees' ? (prior.entryFees ?? 0) !== (updated.entryFees ?? 0) : prior[field] !== updated[field])) throw new RuntimeError(409, 'settled_position_locked', '持仓已有平仓记录或关联计划，不能直接修改这些成交字段；可修改备注。需更正时先撤销最近的平仓记录。');
    if (prior.planId && prior.openedAt !== undefined && updated.openedAt === undefined) throw new RuntimeError(400, 'ledger_time_required', '关联计划的实际开仓时间不能清空；尚未平仓时可更正为实际成交时间。');
  }
  if (collection === 'journal' && (previous as JournalEntry).settlement) {
    for (const field of ['symbol', 'direction', 'entry', 'exit', 'quantity', 'fees', 'createdAt'] as const)
      if ((previous as JournalEntry)[field] !== (next as JournalEntry)[field]) throw new RuntimeError(409, 'settlement_locked', '此记录来自持仓平仓，只能编辑笔记及标签；更正成交请先撤销该次平仓，再重新录入。');
  }
}
export function prepareLedgerDelete(store: Store, collection: string, item: Plan | Position | JournalEntry) {
  if (collection === 'plans' && (item as Plan).execution) throw new RuntimeError(409, 'linked_plan_locked', '计划已关联成交记录，请保留原始计划；尚未平仓时可先删除关联持仓以撤销开仓。');
  if (collection === 'plans' && hasPlanTradeHistory(store.data.positions, store.data.journal, item.id)) throw new RuntimeError(409, 'plan_history_locked', '计划存在关联持仓或平仓历史（含已撤销记录），需保留原计划供核对与导出，不能删除。');
  if (collection === 'journal' && (item as JournalEntry).settlement) throw new RuntimeError(409, 'settlement_locked', '请使用“撤销平仓”恢复持仓；撤销记录保留以便核对。');
  if (collection === 'positions') {
    if (hasPositionSettlements(store.data.journal, item.id)) throw new RuntimeError(409, 'settled_position_locked', '此持仓已有平仓记录，不能直接删除剩余数量；请记录平仓或先撤销相关平仓。');
    const plan = store.data.plans.find(row => row.execution?.positionId === item.id);
    if (plan) { delete plan.execution; plan.status = 'watching'; plan.revision = (plan.revision ?? 0) + 1; plan.updatedAt = now(); }
  }
}
export function syncEditedPosition(store: Store, position: Position) {
  // After a partial close, the remaining position no longer describes the
  // opening fill. Note edits must preserve that fill and its allocated fees.
  if (hasPositionSettlements(store.data.journal, position.id)) return;
  position.remainingEntryFees = position.entryFees ?? 0;
  const plan = store.data.plans.find(row => row.execution?.positionId === position.id);
  if (plan?.execution) {
    Object.assign(plan.execution, { entry: position.entry, quantity: position.quantity, leverage: position.leverage, entryFees: position.entryFees ?? 0, openedAt: position.openedAt ?? plan.execution.openedAt });
    plan.revision = (plan.revision ?? 0) + 1; plan.updatedAt = now();
  }
}
export function attachLedgerRoutes(app: Express, store: Store) {
  app.post('/api/plans/:id/open-position', (req, res) => {
    const body = z.object({ requestId: z.string().uuid(), expectedRevision: revision, entry: positive, quantity: positive, leverage: numberInput(z.number().min(1).max(125)), entryFees: fee.default(0), openedAt: timestamp, notes: z.string().max(10000).default('') }).strict().parse(req.body);
    const plan = store.data.plans.find(row => row.id === req.params.id);
    if (!plan) throw new RuntimeError(404, 'plan_not_found', '计划不存在。');
    requireUsdt(plan.symbol);
    const { requestId, ...values } = body, requestKey = key(values);
    if (plan.execution?.requestId === requestId) {
      if (plan.execution.requestKey !== requestKey) throw changed();
      res.json({ plan, position: store.data.positions.find(row => row.id === plan.execution!.positionId) ?? null,
        receipt: { ...body, planId: plan.id, positionId: plan.execution.positionId }, replayed: true }); return;
    }
    if (plan.execution || (plan.revision ?? 0) !== body.expectedRevision || !['watching', 'active'].includes(plan.status)) throw changed();
    if(plan.researchReview)throw new RuntimeError(409,'plan_source_corrected','原计划引用的图形已纠正，请核对新研究后另建计划；原成交与台账保留。');
    if (body.openedAt > now() + 60) throw new RuntimeError(400, 'ledger_time_invalid', '开仓时间不能在未来。');
    if (![body.entry * body.quantity, body.entry * body.quantity / body.leverage].every(finitePositive)) throw new RuntimeError(400, 'ledger_amount_invalid', '持仓金额超出可计算范围。');
    const planSnapshot: PlanSnapshot = { id: plan.id, entry: plan.entry, stopLoss: plan.stopLoss, takeProfit: plan.takeProfit, takeProfits: plan.takeProfits ? structuredClone(plan.takeProfits) : undefined, quantity: plan.quantity, method: plan.method,
      roundTripCostBps:plan.roundTripCostBps,calculation:structuredClone(plan.calculation),analysisReference:structuredClone(plan.analysisReference),policyReceipt:structuredClone(plan.policyReceipt) };
    const at = now(), position: Position = { id: randomUUID(), symbol: plan.symbol, direction: plan.direction, entry: body.entry, quantity: body.quantity, leverage: body.leverage,
      openedAt: body.openedAt, entryFees: body.entryFees, remainingEntryFees: body.entryFees, notes: body.notes, revision: 1, planId: plan.id, planSnapshot, createdAt: at, updatedAt: at };
    plan.execution = { requestId, requestKey, positionId: position.id, entry: body.entry, quantity: body.quantity, leverage: body.leverage, entryFees: body.entryFees, openedAt: body.openedAt, recordedAt: at };
    plan.status = 'active'; plan.revision = (plan.revision ?? 0) + 1; plan.updatedAt = at;
    store.data.positions.unshift(position); store.save(); res.status(201).json({ plan, position, receipt: { ...body, planId: plan.id, positionId: position.id } });
  });
  app.post('/api/positions/:id/close', (req, res) => {
    const body = z.object({ requestId: z.string().uuid(), expectedRevision: revision, quantity: positive, exit: positive, exitFees: fee.default(0), closedAt: timestamp, notes: z.string().max(10000).default(''), tags: z.array(z.string().trim().min(1).max(50)).max(20).default([]) }).strict().parse(req.body);
    const { requestId, ...values } = body, requestKey = key(values);
    const existing = store.data.journal.find(row => row.settlement?.requestId === requestId);
    if (existing) {
      if (existing.settlement!.positionId !== req.params.id || existing.settlement!.requestKey !== requestKey || existing.settlement!.reversedAt) throw changed();
      res.json({ journal: existing, position: store.data.positions.find(row => row.id === req.params.id) ?? null, replayed: true }); return;
    }
    const index = store.data.positions.findIndex(row => row.id === req.params.id), position = store.data.positions[index];
    if (!position) throw new RuntimeError(404, 'position_not_found', '持仓不存在或已全部平仓。');
    requireUsdt(position.symbol);
    if ((position.revision ?? 0) !== body.expectedRevision || body.quantity > position.quantity) throw changed();
    const active = activeJournalEntries(store.data.journal).filter(row => row.settlement?.positionId === position.id);
    if (body.closedAt > now() + 60 || position.openedAt && body.closedAt < position.openedAt || active.some(row => row.createdAt > body.closedAt))
      throw new RuntimeError(400, 'ledger_time_invalid', '平仓时间不能早于开仓或此前分批平仓时间，也不能在未来。');
    const figures = closePositionFigures(position, body.quantity, body.exit, body.exitFees);
    if (!Object.values(figures).every(Number.isFinite) || figures.remainingQuantity < 0 || figures.remainingEntryFees < 0 || !finitePositive(body.exit * body.quantity) || !finitePositive(position.entry * body.quantity))
      throw new RuntimeError(400, 'ledger_amount_invalid', '平仓金额或数量超出可计算范围。');
    const at = now(), journal: JournalEntry = { id: randomUUID(), symbol: position.symbol, direction: position.direction, entry: position.entry, exit: body.exit, quantity: body.quantity,
      fees: figures.fees, pnl: figures.pnl, pnlPercent: figures.pnlPercent, notes: body.notes, tags: [...new Set(body.tags)], createdAt: body.closedAt, updatedAt: at, revision: 1,
      settlement: { requestId, requestKey, positionId: position.id, planId: position.planId, entryFees: figures.entryFees, exitFees: body.exitFees, closedAt: body.closedAt, recordedAt: at,
        remainingQuantity: figures.remainingQuantity, remainingEntryFees: figures.remainingEntryFees, positionBefore: structuredClone(position) } };
    if (figures.remainingQuantity === 0) store.data.positions.splice(index, 1);
    else { position.quantity = figures.remainingQuantity; position.remainingEntryFees = figures.remainingEntryFees; position.revision = (position.revision ?? 0) + 1; position.updatedAt = at; }
    const plan = store.data.plans.find(row => row.id === position.planId);
    if (plan) { plan.status = figures.remainingQuantity === 0 ? 'completed' : 'active'; plan.revision = (plan.revision ?? 0) + 1; plan.updatedAt = at; }
    store.data.journal.unshift(journal); store.save(); res.status(201).json({ journal, position: figures.remainingQuantity ? position : null, plan: plan ?? null });
  });
  app.post('/api/journal/:id/reverse-close', (req, res) => {
    const body = z.object({ expectedRevision: revision }).strict().parse(req.body), entry = store.data.journal.find(row => row.id === req.params.id);
    if (!entry?.settlement) throw new RuntimeError(404, 'settlement_not_found', '未找到关联平仓记录。');
    requireUsdt(entry.symbol);
    const settlement = entry.settlement;
    if (settlement.reversedAt) {
      res.json({ journal: entry, position: store.data.positions.find(row => row.id === settlement.positionId) ?? null, replayed: true }); return;
    }
    if ((entry.revision ?? 0) !== body.expectedRevision) throw changed();
    const before = settlement.positionBefore, current = store.data.positions.find(row => row.id === settlement.positionId);
    if (activeJournalEntries(store.data.journal).some(row => row.settlement?.positionId === settlement.positionId && row.id !== entry.id && (row.settlement.positionBefore.revision ?? 0) >= (before.revision ?? 0)))
      throw new RuntimeError(409, 'settlement_not_latest', '请从最近一次平仓开始依次撤销，避免覆盖后续成交。');
    if (settlement.remainingQuantity ? !current || current.quantity !== settlement.remainingQuantity || (current.remainingEntryFees ?? current.entryFees ?? 0) !== settlement.remainingEntryFees : Boolean(current)) throw changed();
    const at = now(), restored = { ...structuredClone(before), notes: current?.notes ?? before.notes, revision: Math.max(before.revision ?? 0, current?.revision ?? 0) + 2, updatedAt: at };
    if (current) store.data.positions[store.data.positions.indexOf(current)] = restored; else store.data.positions.unshift(restored);
    settlement.reversedAt = at; entry.revision = (entry.revision ?? 0) + 1; entry.updatedAt = at;
    const plan = store.data.plans.find(row => row.id === settlement.planId);
    if (plan) { plan.status = 'active'; plan.revision = (plan.revision ?? 0) + 1; plan.updatedAt = at; }
    store.save(); res.json({ journal: entry, position: restored, plan: plan ?? null });
  });
}
