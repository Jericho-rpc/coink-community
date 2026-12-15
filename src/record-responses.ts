import { LEGACY_PRODUCT_NAME } from '../shared/legacy-coink';
import { z } from 'zod';
import { savedPlanCalculationIssue } from '../shared/plan-record';
import { samePlanNumber } from '../shared/plan-calculation';
import { planRecordSchema, positionRecordSchema, journalRecordSchema, checkSettlement } from './ledger-responses';
import { alertConsistencyIssue } from '../shared/alert-consistency';
import { readAlertTrigger } from './result-responses';
import { notificationSchema } from './notification-responses';
import type { PendingLedgerImport } from './import-recovery';
import { publicSettingsSchema } from './settings-responses';
import { savedMarketIdentitySchema } from '../shared/market-metadata';
import {marketRequestMatches} from '../shared/market-symbol';
import { alertTrendlineSchema } from '../shared/line-geometry';

export const recordKinds = ['plans', 'positions', 'journal', 'alerts'] as const;
export type RecordKind = typeof recordKinds[number];
const id = z.string().uuid(), timestamp = z.number().int().positive(), revision = z.number().int().nonnegative();
const finite = z.number().finite();
const condition = z.enum(['above', 'below', 'cross_above', 'cross_below', 'rsi_above', 'rsi_below', 'change_above', 'macd_cross_above', 'macd_cross_below', 'volume_breakout', 'trendline_cross_above', 'trendline_cross_below']);
const point = z.object({ time: finite.positive().max(1e11), price: finite.positive() });
const line = alertTrendlineSchema;
const clause = z.object({ condition, value: finite.optional(), trendline: line.optional() }).superRefine((row, ctx) => {
  if (['above', 'below', 'cross_above', 'cross_below', 'rsi_above', 'rsi_below', 'change_above'].includes(row.condition)
    && (row.value === undefined || (row.condition.startsWith('rsi_') ? row.value < 0 || row.value > 100 : row.condition !== 'change_above' && row.value <= 0))
    || row.condition.startsWith('trendline_') && !row.trendline) ctx.addIssue({ code: 'custom', message: '预警条件无效' });
});
const alertSchema = z.object({ id, symbol: z.string().min(1), condition, value: finite, trendline: line.optional(), conditions: z.array(clause).min(1).max(4).optional(),
  source:z.enum(['binance','okx','bybit']).optional(),market:savedMarketIdentitySchema.optional(),
  interval: z.enum(['1m', '5m', '15m', '1h', '4h', '1d', '1w', '1M']).optional(), enabled: z.boolean(), title: z.string(), revision: revision.optional(), createdAt: timestamp, updatedAt: timestamp,
  baseline: finite.nullable(), triggeredAt: timestamp.nullable(), monitoringGap: z.boolean().optional(), lastCheckedAt: timestamp.optional(), lastError: z.string().optional(), lastTrigger: z.unknown().optional(),
}).passthrough().superRefine((row, ctx) => {
  const clauses = row.conditions ?? [{ condition: row.condition, value: row.value, trendline: row.trendline }];
  if(row.market&&(!marketRequestMatches({symbol:row.market.base+row.market.quote,market:row.market},row.symbol)||row.source&&row.market.exchange!==row.source))ctx.addIssue({code:'custom',message:'预警市场身份不一致'});
  if (!clauses.every(c => clause.safeParse(c).success) || alertConsistencyIssue(clauses)
    || row.conditions && (row.condition !== row.conditions[0].condition || row.value !== (row.conditions[0].value ?? 0) || JSON.stringify(row.trendline) !== JSON.stringify(row.conditions[0].trendline))) ctx.addIssue({ code: 'custom', message: '预警条件不一致' });
});
const schemas = { plans: planRecordSchema, positions: positionRecordSchema, journal: journalRecordSchema, alerts: alertSchema };
const fail = (): never => { throw new Error('记录响应不完整或与原操作不符，请保留草稿并刷新核对。'); };
const same = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b);
const required = (ok: boolean) => { if (!ok) fail(); };
export function readRecord(kind: RecordKind, value: unknown): Record<string, any> {
  const parsed = schemas[kind].safeParse(value); if (!parsed.success) return fail();
  const row: Record<string, any> = parsed.data;
  if (kind === 'journal') {
    const journal = journalRecordSchema.parse(row), pnl = (journal.exit - journal.entry) * journal.quantity * (journal.direction === 'short' ? -1 : 1) - journal.fees;
    required(Number.isFinite(pnl) && journal.pnl === pnl && journal.pnlPercent === pnl / (journal.entry * journal.quantity) * 100);
    if (journal.settlement) checkSettlement(journal as Parameters<typeof checkSettlement>[0]);
  }
  if (kind === 'positions') required(Number.isFinite(row.entry * row.quantity) && row.entry * row.quantity > 0 && (row.remainingEntryFees ?? row.entryFees ?? 0) <= (row.entryFees ?? 0));
  if (kind === 'plans') {
    required(row.direction === 'long' ? row.stopLoss < row.entry && row.takeProfit > row.entry : row.stopLoss > row.entry && row.takeProfit < row.entry);
    const targets = row.takeProfits as {price:number;allocation:number}[] | undefined;
    if (targets) required(Math.abs(targets.reduce((sum, tp) => sum + tp.allocation, 0) - 1) < .000001
      && targets.every((tp, index) => row.direction === 'long' ? tp.price > row.entry && (!index || tp.price > targets[index - 1].price) : tp.price < row.entry && (!index || tp.price < targets[index - 1].price))
      && samePlanNumber(row.takeProfit, (targets[1] ?? targets[0]).price));
    required(!savedPlanCalculationIssue(row as import('../shared/plan-calculation').PlanParameters));
    required([row.entry * row.quantity, Math.abs(row.entry - row.stopLoss) * row.quantity, ...[row.takeProfit, ...(targets?.map(tp => tp.price) ?? [])].flatMap(target => [Math.abs(target - row.entry) * row.quantity, Math.abs(target - row.entry) / Math.abs(row.entry - row.stopLoss)])].every(value => Number.isFinite(value) && value > 0));
  }
  if (kind === 'alerts' && row.lastTrigger !== undefined) row.lastTrigger = readAlertTrigger(row.lastTrigger, row.id);
  return row;
}
const fields: Record<RecordKind, string[]> = {
  plans: ['symbol', 'direction', 'entry', 'stopLoss', 'takeProfit', 'takeProfits', 'quantity', 'status', 'notes', 'method', 'roundTripCostBps'],
  positions: ['symbol', 'direction', 'entry', 'quantity', 'leverage', 'entryFees', 'openedAt', 'notes'],
  journal: ['symbol', 'direction', 'entry', 'exit', 'quantity', 'fees', 'notes', 'tags'],
  alerts: ['symbol', 'source', 'condition', 'value', 'trendline', 'conditions', 'interval', 'enabled', 'title'],
};
const numeric = new Set(['entry', 'stopLoss', 'takeProfit', 'quantity', 'leverage', 'entryFees', 'exit', 'fees', 'value']);
function compareInput(kind: RecordKind, row: Record<string, any>, input: Record<string, any>) {
  if(kind==='plans'&&input.sourceRequestId!==undefined) required(row.analysisReference?.requestId===input.sourceRequestId);
  for (const field of fields[kind]) {
    if (!(field in input)) continue;
    let expected = input[field];
    if (field === 'symbol') {
      expected = String(expected).trim().toUpperCase().replace(/[-/]/g, '');
      required(String(row.symbol).trim().toUpperCase().replace(/[-/]/g, '') === expected);
      continue;
    }
    else if (field === 'takeProfits') expected = expected == null ? undefined : expected.map((x: any) => ({ price: Number(x.price), allocation: Number(x.allocation) }));
    else if (kind === 'positions' && field === 'openedAt') expected = expected ?? undefined;
    else if (numeric.has(field)) expected = Number(expected);
    required(same(row[field], expected));
  }
  if (kind === 'journal' && input.createdAt !== undefined) required(row.createdAt === input.createdAt);
}
const mutationSchema = z.object({ kind: z.enum(recordKinds), id, operation: z.enum(['create', 'update']), requestId: id.optional(), expectedRevision: revision.optional(), replayed: z.boolean() });
export function readRecordSaved(kind: RecordKind, input: Record<string, any>, value: unknown) {
  const envelope = z.object({ mutation: mutationSchema }).safeParse(value); if (!envelope.success) return fail();
  const row = readRecord(kind, value), m = envelope.data.mutation, editing = Boolean(input.id);
  required(m.kind === kind && m.id === row.id && row.id === (input.id ?? input.requestId) && m.operation === (editing ? 'update' : 'create'));
  if (editing) required(!m.replayed && m.expectedRevision === input.expectedRevision && row.revision === input.expectedRevision + 1);
  else required(m.requestId === input.requestId && row.revision >= 1 && (m.replayed || row.revision === 1));
  if (!m.replayed) compareInput(kind, row, input);
  return row;
}
export function readRecordDeleted(kind: RecordKind, recordId: string, expectedRevision: number, value: unknown) {
  const result = z.object({ ok: z.literal(true), kind: z.enum(recordKinds), id, revision }).safeParse(value);
  if (!result.success || result.data.kind !== kind || result.data.id !== recordId || result.data.revision !== expectedRevision) fail();
}
function readRecords(kind: RecordKind, values: unknown) {
  if (!Array.isArray(values)) return fail();
  const rows = values.map(value => readRecord(kind, value));
  required(new Set(rows.map(row => row.id)).size === rows.length); return rows;
}
export function readRecordExport(kind: 'plans' | 'alerts', value: unknown) {
  const result = z.object({ product: z.enum(['Coink', LEGACY_PRODUCT_NAME]), exportedAt: timestamp }).passthrough().safeParse(value); if (!result.success) return fail();
  const data = result.data;
  if (kind === 'plans') {
    const plans = readRecords('plans', data.plans), positions = readRecords('positions', data.positions), journal = readRecords('journal', data.journal), ids = new Set(plans.map(row => row.id));
    required(positions.every(row => ids.has(row.planId)) && journal.every(row => row.settlement && ids.has(row.settlement.planId)));
    return { ...data, plans, positions, journal };
  }
  const alerts = readRecords('alerts', data.alerts), notifications = z.array(notificationSchema.extend({ alertTrigger: z.unknown().optional() }).passthrough()).safeParse(data.notifications);
  if (!notifications.success) return fail();
  required(notifications.data.every(row => row.kind === 'alert'));
  for (const row of notifications.data) if (row.alertTrigger !== undefined) readAlertTrigger(row.alertTrigger, row.alertId);
  return { ...data, alerts, notifications: notifications.data };
}
export function readRecordWorkspace(value: unknown) {
  const result = z.object({ settings: publicSettingsSchema,
    sessions: z.array(z.object({ id, title: z.string(), symbol: z.string().min(1), interval: z.string().min(1), method: z.string(), createdAt: timestamp, updatedAt: timestamp, messageCount: revision, pinnedAt: timestamp.nullable().optional(), metadataRevision: revision.optional() }).passthrough()),
  }).passthrough().safeParse(value); if (!result.success) return fail();
  const data = result.data;
  required(new Set(data.sessions.map(row => row.id)).size === data.sessions.length);
  return { ...data, plans: readRecords('plans', data.plans), positions: readRecords('positions', data.positions), journal: readRecords('journal', data.journal), alerts: readRecords('alerts', data.alerts) };
}
export function readLedgerImportResult(request: PendingLedgerImport, value: unknown) {
  const result = z.object({ items: z.array(z.unknown()), imported: z.number().int().positive(), replayed: z.boolean(), missing: revision.optional(), receipt: z.object({ id, kind: z.enum(['positions', 'journal']), recordIds: z.array(id) }) }).safeParse(value);
  if (!result.success) return fail();
  const r = result.data, missing = r.missing ?? 0;
  required(r.receipt.id === request.requestId && r.receipt.kind === request.kind && r.imported === request.rows.length && r.receipt.recordIds.length === r.imported
    && new Set(r.receipt.recordIds).size === r.imported && missing <= r.imported && r.items.length === r.imported - missing && (r.replayed || missing === 0));
  const items = readRecords(request.kind, r.items), ids = new Set(r.receipt.recordIds);
  required(items.every(row => ids.has(row.id)));
  request.rows.forEach((input, index) => {
    const recordId = r.receipt.recordIds[index]; if (input.id) required(input.id === recordId);
    if (!r.replayed) { const row = items.find(item => item.id === recordId); if (!row) return fail(); compareInput(request.kind, row, input); required(row.revision === 1 && !row.planId && !row.settlement); }
  });
  return { ...r, items, missing };
}
