import { coinkStorage } from './storage';
import { z } from 'zod';
import { automationMissedPolicySchema } from '../shared/automation-policy';
import type { AutomationJob } from '../shared/runtime';
import { reportMemoryOptionsSchema } from '../shared/report-memory';

export type AutomationInput = Pick<AutomationJob, 'name' | 'action' | 'prompt' | 'symbol' | 'interval' | 'schedule' | 'enabled' | 'missedPolicy' | 'reportMemoryOptions'> & { strategyId?: string; requestId?: string; expectedRevision?: number; reportMemoryConfirmed?: boolean };
export type PendingAutomation = AutomationInput & { requestId: string };
export type PendingRun = { id: string; revision: number };
const requestSchema = z.object({
  requestId: z.string().uuid(), name: z.string().trim().min(1).max(120), action: z.enum(['market_report', 'strategy_check', 'reminder']),
  prompt: z.string().max(8000), symbol: z.string().min(1).max(41), interval: z.enum(['1m', '5m', '15m', '1h', '4h', '1d', '1w', '1M']),
  schedule: z.object({ type: z.enum(['manual', 'once', 'interval', 'daily', 'weekly', 'cron']), timezone: z.string().min(1).max(100), value: z.string().max(120) }).strict(),
  enabled: z.boolean(), missedPolicy: automationMissedPolicySchema.optional(), strategyId: z.string().uuid().optional(),
  reportMemoryOptions: reportMemoryOptionsSchema.optional(), reportMemoryConfirmed: z.boolean().optional(),
}).strict();
const runSchema = z.object({ id: z.string().uuid(), revision: z.number().int().positive().max(Number.MAX_SAFE_INTEGER - 1) }).strict();
const uuid = z.string().uuid();
const createKey = (key: string) => key + ':create';
const runKey = (key: string, jobId: string) => key + ':run:' + jobId;
export type CreateRecovery = PendingAutomation | { requestId: string; metadataMissing: true };
export type RunRecovery = { jobId: string } & (PendingRun | { id: string; metadataMissing: true });
export type DamagedAutomationRecord = { key: string; raw: string; kind: 'create' | 'run' };
export type AutomationRecovery = { creates: CreateRecovery[]; runs: RunRecovery[]; damaged: DamagedAutomationRecord[] };
const parse = (raw: string): unknown => { try { return JSON.parse(raw); } catch { return null; } };
const fieldId = (value: unknown, field: 'id' | 'requestId') => value && typeof value === 'object' && field in value && uuid.safeParse((value as Record<string, unknown>)[field]).success ? (value as Record<string, string>)[field] : undefined;

// The component captures its account-scoped key on mount. Late responses cannot
// write a recovery record into the next account's storage scope.
export function readAutomationRecovery(key: string): AutomationRecovery {
  const storage = coinkStorage, creates = new Map<string, CreateRecovery>(), runs = new Map<string, RunRecovery>(), damaged: DamagedAutomationRecord[] = [];
  const addCreate = (name: string, raw: string, expectedId?: string) => {
    const value = parse(raw), id = expectedId ?? fieldId(value, 'requestId');
    if (!id) { damaged.push({ key: name, raw, kind: 'create' }); return; }
    const parsed = requestSchema.safeParse(value), candidate: CreateRecovery = parsed.success && parsed.data.requestId === id ? parsed.data : { requestId: id, metadataMissing: true }, previous = creates.get(id);
    creates.set(id, previous && JSON.stringify(previous) !== JSON.stringify(candidate) ? { requestId: id, metadataMissing: true } : candidate);
  };
  const addRun = (name: string, raw: string, jobId: string, expectedId?: string) => {
    const value = parse(raw), id = expectedId ?? fieldId(value, 'id');
    if (!id) { damaged.push({ key: name, raw, kind: 'run' }); return; }
    const parsed = runSchema.safeParse(value), candidate: RunRecovery = parsed.success && parsed.data.id === id ? { jobId, ...parsed.data } : { jobId, id, metadataMissing: true }, identity = jobId + ':' + id, previous = runs.get(identity);
    runs.set(identity, previous && JSON.stringify(previous) !== JSON.stringify(candidate) ? { jobId, id, metadataMissing: true } : candidate);
  };
  const legacy = storage.getItem(createKey(key));
  if (legacy !== null) addCreate(createKey(key), legacy);
  const names = storage.keys();
  for (const name of names) {
    if (name.startsWith(createKey(key) + ':')) {
      const id = name.slice(createKey(key).length + 1), raw = storage.getItem(name);
      if (raw === null) continue;
      if (uuid.safeParse(id).success) addCreate(name, raw, id); else damaged.push({ key: name, raw, kind: 'create' });
    } else if (name.startsWith(key + ':run:')) {
      const [jobId, id, extra] = name.slice((key + ':run:').length).split(':'), raw = storage.getItem(name);
      if (raw === null) continue;
      if (uuid.safeParse(jobId).success && (id === undefined || uuid.safeParse(id).success && extra === undefined)) addRun(name, raw, jobId, id);
      else damaged.push({ key: name, raw, kind: 'run' });
    }
  }
  return { creates: [...creates.values()], runs: [...runs.values()], damaged };
}
export function saveAutomationRequest(key: string, request: PendingAutomation) {
  const parsed = requestSchema.parse(request), records = readAutomationRecovery(key), previous = records.creates.find(row => row.requestId === parsed.requestId), raw = JSON.stringify(parsed);
  if (previous && ('metadataMissing' in previous || JSON.stringify(previous) !== raw)) throw new Error('不能改写待核对的任务请求');
  if (!previous && records.damaged.length) throw new Error('请先核对损坏的任务恢复记录');
  const name = createKey(key) + ':' + parsed.requestId;
  coinkStorage.setItem(name, raw);
  if (coinkStorage.getItem(name) !== raw) throw new Error('浏览器未保存任务恢复记录');
}
export function clearAutomationRequest(key: string, requestId: string) {
  uuid.parse(requestId);
  const legacy = coinkStorage.getItem(createKey(key));
  if (legacy !== null && fieldId(parse(legacy), 'requestId') === requestId) remove(createKey(key));
  remove(createKey(key) + ':' + requestId);
}
export function saveAutomationRun(key: string, jobId: string, request: PendingRun) {
  uuid.parse(jobId); const parsed = runSchema.parse(request), records = readAutomationRecovery(key), previous = records.runs.find(row => row.jobId === jobId && row.id === parsed.id), raw = JSON.stringify(parsed);
  if (previous && ('metadataMissing' in previous || previous.revision !== parsed.revision)) throw new Error('不能改写待核对的执行请求');
  if (!previous && records.damaged.length) throw new Error('请先核对损坏的任务恢复记录');
  const name = runKey(key, jobId) + ':' + parsed.id;
  coinkStorage.setItem(name, raw);
  if (coinkStorage.getItem(name) !== raw) throw new Error('浏览器未保存执行恢复记录');
}
export function clearAutomationRun(key: string, jobId: string, requestId: string) {
  uuid.parse(jobId); uuid.parse(requestId);
  const legacy = coinkStorage.getItem(runKey(key, jobId));
  if (legacy !== null && fieldId(parse(legacy), 'id') === requestId) remove(runKey(key, jobId));
  remove(runKey(key, jobId) + ':' + requestId);
}
function remove(name: string) {
  coinkStorage.removeItem(name);
  if (coinkStorage.getItem(name) !== null) throw new Error('任务恢复记录尚未清除');
}
export function discardDamagedAutomationRecord(key: string, record: DamagedAutomationRecord) {
  const current = readAutomationRecovery(key).damaged.find(row => row.key === record.key);
  if (!current || current.raw !== record.raw) throw new Error('损坏记录已变化，请重新读取后核对');
  remove(record.key);
}
export async function reserveAutomationRun(key: string, jobId: string, revision: number, preferred?: RunRecovery, onSelected?: (request: RunRecovery) => void): Promise<RunRecovery> {
  uuid.parse(jobId);
  const reserve = () => {
    const records = readAutomationRecovery(key), selected = preferred ?? records.runs.find(row => row.jobId === jobId) ?? { jobId, id: crypto.randomUUID(), revision };
    if (selected.jobId !== jobId) throw new Error('执行恢复记录与任务不一致');
    const stored = records.runs.find(row => row.jobId === jobId && row.id === selected.id);
    if ('metadataMissing' in selected || stored && 'metadataMissing' in stored) {
      const request = { jobId, id: selected.id, metadataMissing: true as const };
      onSelected?.(request); return request;
    }
    onSelected?.(selected);
    saveAutomationRun(key, jobId, { id: selected.id, revision: selected.revision });
    return selected;
  };
  return typeof navigator !== 'undefined' && navigator.locks ? navigator.locks.request('coink-automation:' + key, reserve) : reserve();
}
