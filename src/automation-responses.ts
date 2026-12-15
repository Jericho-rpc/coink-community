import { z } from 'zod';
import { automationMissedPolicySchema, automationMissedPolicy } from '../shared/automation-policy';
import type { AutomationJob, AutomationRun, PersonalStrategy } from '../shared/runtime';
import type { AutomationInput, PendingRun } from './automation-recovery';
import { reportMemoryOptionsSchema, reportMemoryOptions } from '../shared/report-memory';
import { reportPersonalContextSchema } from './report-memory-responses';

const text = z.string().refine(value => Boolean(value.trim()));
const id = text.max(200), time = z.number().int().positive().max(8640000000000);
const interval = z.enum(['1m', '5m', '15m', '1h', '4h', '1d', '1w', '1M']);
export const automationJobSchema = z.object({
  id, name: text, action: z.enum(['market_report', 'strategy_check', 'reminder']), prompt: z.string(), symbol: text, interval,
  strategyId: id.optional(), schedule: z.object({ type: z.enum(['manual', 'once', 'interval', 'daily', 'weekly', 'cron']), timezone: text, value: z.string() }),
  missedPolicy: automationMissedPolicySchema.optional(),
  reportMemoryOptions: reportMemoryOptionsSchema.optional(), reportMemoryConfirmedAt: time.optional(),
  enabled: z.boolean(), revision: z.number().int().positive().max(Number.MAX_SAFE_INTEGER - 1), nextRunAt: time.nullable(), lastRunAt: time.nullable(), createdAt: time, updatedAt: time,
});
export const automationRunSchema = z.object({
  id, jobId: id, jobName: text, trigger: z.enum(['manual', 'schedule']), scheduledFor: time.optional(),
  status: z.enum(['running', 'succeeded', 'failed', 'cancelled', 'interrupted', 'skipped']), createdAt: time, startedAt: time, completedAt: time.nullable(),
  output: z.string(), reportId: id.optional(), error: z.string().optional(), jobSnapshot: automationJobSchema.optional(),
  personalContext: reportPersonalContextSchema.optional(),
  errorCode: z.string().regex(/^[a-z][a-z0-9_]{0,99}$/).optional(), errorStatus: z.number().int().min(400).max(599).optional(),
  retryAfterSeconds: z.number().int().nonnegative().max(366 * 86400).optional(),
}).refine(run => (!run.jobSnapshot || run.jobSnapshot.id === run.jobId && run.jobSnapshot.name === run.jobName)
  && run.startedAt >= run.createdAt && (run.status === 'running' ? run.completedAt === null : run.completedAt !== null && run.completedAt >= run.startedAt)
  && (run.errorCode === undefined) === (run.errorStatus === undefined)
  && (run.errorStatus === undefined || ['failed', 'cancelled', 'interrupted', 'skipped'].includes(run.status) && Boolean(run.error))
  && (run.status === 'succeeded' || !run.output && !run.reportId)
  && (!run.personalContext || run.jobSnapshot?.action === 'market_report' && !run.personalContext.sources.manualJournal && !run.personalContext.sources.manualPositions
    && JSON.stringify(run.personalContext.options) === JSON.stringify(reportMemoryOptions(run.jobSnapshot.reportMemoryOptions)))
  && (run.retryAfterSeconds === undefined || run.errorStatus !== undefined));
const unique = (rows: { id: string }[]) => new Set(rows.map(row => row.id)).size === rows.length;
const responseError = () => new Error('任务响应不完整或与原请求不一致，原请求已保留，请核对原结果。');

export function readAutomationList(value: unknown) {
  const parsed = z.object({ jobs: z.array(automationJobSchema), runs: z.array(automationRunSchema), runtime: z.object({ running: z.boolean(), notice: z.string().optional() }) }).safeParse(value);
  if (!parsed.success || !unique(parsed.data.jobs) || !unique(parsed.data.runs) || parsed.data.runs.filter(run => run.status !== 'running').length > 100) throw new Error('任务或执行历史列表响应不完整，请刷新重试。');
  return parsed.data;
}
export function readAutomationHistory(value: unknown, jobId: string): { runs: AutomationRun[] } {
  const parsed = z.object({ runs: z.array(automationRunSchema).max(500) }).safeParse(value);
  if (!parsed.success || !unique(parsed.data.runs) || parsed.data.runs.some(run => run.jobId !== jobId)) throw new Error('执行历史与所选任务不一致或响应不完整，请重新读取。');
  return parsed.data;
}
export type AutomationStrategyOption = Pick<PersonalStrategy, 'id' | 'name' | 'status'>;
export function readAutomationStrategies(value: unknown): { strategies: AutomationStrategyOption[] } {
  const parsed = z.object({ strategies: z.array(z.object({ id, name: text, status: z.enum(['draft', 'active', 'paused']) })) }).safeParse(value);
  if (!parsed.success || !unique(parsed.data.strategies)) throw new Error('关联策略列表响应不完整，请重新读取。');
  return parsed.data;
}
const scheduleValue = (schedule: AutomationJob['schedule']) => schedule.type === 'once' && Number.isFinite(Date.parse(schedule.value)) ? new Date(schedule.value).toISOString() : schedule.value.trim();
function sameInput(job: AutomationJob, input: AutomationInput) {
  return job.name === input.name.trim() && job.action === input.action && job.prompt === input.prompt.trim()
    && job.symbol === input.symbol.trim().toUpperCase() && job.interval === input.interval && job.enabled === input.enabled
    && JSON.stringify(automationMissedPolicy(job.missedPolicy)) === JSON.stringify(automationMissedPolicy(input.missedPolicy))
    && (input.action !== 'market_report' || JSON.stringify(reportMemoryOptions(job.reportMemoryOptions)) === JSON.stringify(reportMemoryOptions(input.reportMemoryOptions)))
    && (job.reportMemoryOptions?.personalDataMode !== 'include' || Boolean(job.reportMemoryConfirmedAt))
    && job.strategyId === (input.action === 'strategy_check' ? input.strategyId : undefined)
    && job.schedule.type === input.schedule.type && job.schedule.timezone === input.schedule.timezone.trim() && scheduleValue(job.schedule) === scheduleValue(input.schedule);
}
export function readAutomationSave(value: unknown, input: AutomationInput, editing?: Pick<AutomationJob, 'id' | 'revision'>): { job: AutomationJob; replayed: boolean } {
  const parsed = z.object({ job: automationJobSchema, replayed: z.boolean().optional() }).safeParse(value);
  if (!parsed.success) throw responseError();
  const { job, replayed = false } = parsed.data, expectedId = editing?.id ?? input.requestId;
  if (!expectedId || job.id !== expectedId || editing && (replayed || job.revision !== editing.revision + 1)
    || !editing && (!replayed && job.revision !== 1)
    || (!replayed || job.revision === 1) && !sameInput(job, input)) throw responseError();
  return { job, replayed };
}
export function readAutomationExecution(value: unknown, jobId: string, request: PendingRun): { run: AutomationRun } {
  const parsed = z.object({ run: automationRunSchema }).safeParse(value);
  if (!parsed.success || parsed.data.run.id !== request.id || parsed.data.run.jobId !== jobId || parsed.data.run.trigger !== 'manual'
    || parsed.data.run.jobSnapshot?.revision !== request.revision) throw responseError();
  return parsed.data;
}
export function readAutomationToggle(value: unknown, original: AutomationJob, enabled: boolean) {
  const parsed = z.object({ job: automationJobSchema }).safeParse(value);
  if (!parsed.success || parsed.data.job.id !== original.id || !sameInput(parsed.data.job, { ...original, enabled })
    || parsed.data.job.revision !== original.revision + (original.enabled === enabled ? 0 : 1)) throw new Error('尚未确认任务状态是否已更新，请刷新列表核对。');
  return parsed.data;
}
export function readAutomationDeleted(value: unknown) {
  if (!z.object({ ok: z.literal(true) }).safeParse(value).success) throw new Error('尚未确认删除结果，请刷新列表核对。');
}

export function readAutomationCancellation(value: unknown, runId: string) {
  const parsed = z.object({ run: automationRunSchema, replayed: z.boolean() }).safeParse(value);
  if (!parsed.success || parsed.data.run.id !== runId || parsed.data.run.status === 'running') throw new Error('尚未确认取消结果，请重新读取同一次执行；不要重复启动任务。');
  return parsed.data;
}
export function readAutomationPreview(value: unknown, input: {schedule: AutomationJob['schedule'];enabled:boolean;missedPolicy?:AutomationJob['missedPolicy']}) {
  const parsed = z.object({schedule:automationJobSchema.shape.schedule,enabled:z.boolean(),missedPolicy:automationMissedPolicySchema,evaluatedAt:time,description:text,nextRunAt:time.nullable(),upcoming:z.array(time).max(3),notice:text}).safeParse(value);
  if (!parsed.success) throw new Error('计划预览响应不完整，请重试。');
  const row=parsed.data;
  if(row.enabled!==input.enabled || row.schedule.type!==input.schedule.type || row.schedule.timezone!==input.schedule.timezone.trim() || scheduleValue(row.schedule)!==scheduleValue(input.schedule)
    || JSON.stringify(row.missedPolicy)!==JSON.stringify(automationMissedPolicy(input.missedPolicy)) || row.nextRunAt!==(row.upcoming[0]??null)
    || row.upcoming.some((at,i)=>at<=row.evaluatedAt || i>0&&at<=row.upcoming[i-1]) || !row.enabled&&row.upcoming.length>0) throw new Error('计划预览与当前表单不一致，请重新核对。');
  if (row.schedule.type==='manual' && row.upcoming.length!==0
    || row.enabled && row.schedule.type==='once' && (row.upcoming.length!==1 || row.nextRunAt!==Math.ceil(Date.parse(row.schedule.value)/1000))
    || row.enabled && !['manual','once'].includes(row.schedule.type) && row.upcoming.length!==3)
    throw new Error('计划预览的执行点与计划类型不一致，请重新核对。');
  return row;
}
