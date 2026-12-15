import { z } from 'zod';
import { strategySignalSnapshotSchema } from '../shared/strategy-signal';
import type { AlertTrigger } from '../shared/types';
import type { LocalNotification, NotificationDetails, RunDetails } from '../shared/runtime';
import { isCandleTimeAligned, nextCandleTime } from '../shared/market-intervals';
import { alertConsistencyIssue } from '../shared/alert-consistency';
import { strategyRuleSchema } from '../shared/strategy-rule-schema';
import { STRATEGY_RULE_COUNT } from '../shared/strategy-material';
import { readResearchReport } from './research-responses';
import { notificationSchema as messageSchema } from './notification-responses';
import { automationRunSchema as runSchema } from './automation-responses';
import { alertEvidenceIssue, alertEvidenceSchema, alertPreviousEvidenceSchema } from '../shared/alert-evidence';
import { alertTrendlineSchema, lineDomainContains } from '../shared/line-geometry';

const text = z.string().refine(value => Boolean(value.trim()));
const id = text.max(200);
const time = z.number().int().positive().max(8640000000000);
const interval = z.enum(['1m', '5m', '15m', '1h', '4h', '1d', '1w', '1M']);
const source = z.enum(['binance', 'okx', 'bybit']);
const point = z.object({ time:z.number().finite().positive().max(1e11), price: z.number().positive() });
const conditionSchema = z.object({
  condition: z.enum(['above', 'below', 'cross_above', 'cross_below', 'rsi_above', 'rsi_below', 'change_above', 'macd_cross_above', 'macd_cross_below', 'volume_breakout', 'trendline_cross_above', 'trendline_cross_below']),
  value: z.number().optional(), trendline: alertTrendlineSchema.optional(),
  previousValue: z.number(), sampleValue: z.number(), previousSampleTime: time, sampleTime: time,
  sampleKind: z.enum(['candle', 'quote']), matched: z.literal(true),
  sampleBasis:z.enum(['exchange-quote','forming-rsi','closed-candle','ticker-24h']).optional(),
  previousEvidence:alertPreviousEvidenceSchema.optional(),
}).refine(row => {
  const kind = row.condition, threshold = row.value, previous = row.previousValue, current = row.sampleValue;
  if (['above', 'below', 'cross_above', 'cross_below', 'rsi_above', 'rsi_below', 'change_above'].includes(kind)) {
    if (threshold === undefined) return false;
    if (kind.startsWith('rsi_')) { if (threshold < 0 || threshold > 100 || previous < 0 || previous > 100 || current < 0 || current > 100) return false; }
    else if (kind !== 'change_above' && (threshold <= 0 || previous <= 0 || current <= 0)) return false;
  }
  if (kind.startsWith('trendline_') && (!row.trendline || !lineDomainContains(row.trendline,row.previousSampleTime,'infinite') || !lineDomainContains(row.trendline,row.sampleTime,'infinite'))) return false;
  if (row.sampleKind !== (kind.startsWith('macd_') || kind === 'volume_breakout' ? 'candle' : 'quote')) return false;
  if (kind === 'volume_breakout') return current > 0;
  if (kind === 'macd_cross_above' || kind === 'trendline_cross_above') return previous < 0 && current >= 0;
  if (kind === 'macd_cross_below' || kind === 'trendline_cross_below') return previous > 0 && current <= 0;
  if (kind === 'above' || kind === 'rsi_above' || kind === 'change_above') return current > threshold!;
  if (kind === 'below' || kind === 'rsi_below') return current < threshold!;
  return kind === 'cross_above' ? previous < threshold! && current >= threshold! : previous > threshold! && current <= threshold!;
});
const triggerSchema = z.object({
  alertId: id, revision: z.number().int().nonnegative().optional(), title: z.string(), symbol: text, interval, source,
  checkedAt: time, capturedAt: time, marketPrice: z.number().positive().optional(), conditions: z.array(conditionSchema).min(1).max(4),
  evidence:alertEvidenceSchema.optional(),
}).refine(trigger => {
  const observedAt = Math.min(trigger.checkedAt, trigger.capturedAt);
  return trigger.capturedAt <= trigger.checkedAt + 60 && trigger.checkedAt - trigger.capturedAt <= 90
    && !alertConsistencyIssue(trigger.conditions) && !alertEvidenceIssue(trigger)
    && trigger.conditions.every(row => row.sampleTime > row.previousSampleTime && (row.sampleKind === 'candle'
      ? isCandleTimeAligned(row.sampleTime, trigger.interval) && isCandleTimeAligned(row.previousSampleTime, trigger.interval)
        && row.sampleTime === nextCandleTime(row.previousSampleTime, trigger.interval)
        && nextCandleTime(row.sampleTime, trigger.interval) <= observedAt && nextCandleTime(nextCandleTime(row.sampleTime, trigger.interval), trigger.interval) > observedAt
      : (row.sampleBasis==='exchange-quote'||row.sampleBasis==='ticker-24h')&&trigger.evidence
        ? row.sampleTime===trigger.evidence.quality.ticker.exchangeTime&&row.sampleTime<=observedAt&&observedAt-row.sampleTime<=90&&row.sampleTime-row.previousSampleTime<=90
        : row.sampleTime === observedAt && row.sampleTime - row.previousSampleTime <= 90));
});
export function readAlertTrigger(value: unknown, expectedId?: string): AlertTrigger {
  const result = triggerSchema.safeParse(value);
  if (!result.success || expectedId !== undefined && result.data.alertId !== expectedId) throw new Error('预警触发依据不完整，或采样值与条件不一致，暂不展示为已满足。请重新读取。');
  return result.data;
}

const signalSchema = strategySignalSnapshotSchema;
const notices = z.array(z.string());
const reportValue = z.unknown().refine(value => value !== undefined);
const resultError = () => new Error('结果响应不完整，或与所选消息、执行记录不一致，请重新读取。');

function linkedReport(value: unknown, expected: string | undefined, run: RunDetails['run'] | null, jobId = run?.jobId): RunDetails['report'] {
  if (value === null) return null;
  if (!expected) throw resultError();
  const report = readResearchReport({ report: value }, expected);
  if (jobId && (report.origin.type !== 'automation' || report.origin.jobId !== jobId)) throw resultError();
  if (run && (report.origin.type !== 'automation' || report.origin.jobId !== run.jobId
    || report.origin.jobName !== undefined && report.origin.jobName !== run.jobName
    || report.kind !== 'market-observation' || run.jobSnapshot && (run.jobSnapshot.action !== 'market_report'
      || report.symbol !== run.jobSnapshot.symbol || report.focus !== run.jobSnapshot.prompt.replace(/\u0000/g, '').trim().slice(0, 8000)))) throw resultError();
  if (run?.personalContext && JSON.stringify(run.personalContext) !== JSON.stringify(report.personalContext)) throw resultError();
  return report;
}
export function readRunDetails(value: unknown, expectedId: string): RunDetails {
  const parsed = z.object({ run: runSchema, report: reportValue, notices }).safeParse(value);
  if (!parsed.success || parsed.data.run.id !== expectedId) throw resultError();
  const data = parsed.data;
  return { ...data, report: linkedReport(data.report, data.run.reportId, data.run) };
}
export function readNotificationDetails(value: unknown, expectedId: string): NotificationDetails {
  const parsed = z.object({ notification: messageSchema.extend({ alertTrigger: z.unknown().optional(), strategySignal: z.unknown().optional() }), run: runSchema.nullable(), report: reportValue, notices }).safeParse(value);
  if (!parsed.success || parsed.data.notification.id !== expectedId) throw resultError();
  const data = parsed.data, message = data.notification, run = data.run;
  if (run && (message.runId !== run.id || message.jobId !== undefined && message.jobId !== run.jobId
    || message.reportId !== undefined && message.reportId !== run.reportId)) throw resultError();
  const notification: LocalNotification = { ...messageSchema.parse(message) };
  if (message.alertTrigger !== undefined) {
    const trigger = readAlertTrigger(message.alertTrigger);
    if (message.kind !== 'alert' || message.alertId !== trigger.alertId) throw resultError();
    notification.alertTrigger = trigger;
  }
  if (message.strategySignal !== undefined) {
    const signal = signalSchema.safeParse(message.strategySignal);
    if (!signal.success || message.kind !== 'strategy' || message.strategyId !== signal.data.event.strategyId) throw resultError();
    notification.strategySignal = signal.data;
  }
  return { notification, run, report: linkedReport(data.report, message.reportId ?? run?.reportId, run, message.jobId ?? run?.jobId), notices: data.notices };
}
