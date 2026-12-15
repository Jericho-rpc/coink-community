import { coinkStorage } from './storage';
import { marketSymbolSchema } from '../shared/market-symbol';
import { reportMemoryOptionsSchema, type ReportMemoryOptions } from '../shared/report-memory';
import { reportFollowupSchema, type ReportFollowup } from '../shared/report-followup';

export type ReportInput = { kind: 'multi-timeframe' | 'review' | 'news-signals' | 'market-observation'; symbol: string; days: number; focus: string; memoryOptions?: ReportMemoryOptions; expectedMemoryVersion?: string; followup?: ReportFollowup };
export type ReportRequest = ReportInput & { requestId: string };
export type ResearchRecoveryRequest = ReportRequest | { requestId: string; metadataMissing: true };
export type ResearchRecoveryRecords = { requests: ResearchRecoveryRequest[]; damagedLegacy: { raw: string } | null };
const uuid = (value: unknown): value is string => typeof value === 'string' && /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(value);
function validRequest(value: unknown): value is ReportRequest {
  if (!value || typeof value !== 'object' || Array.isArray(value) || 'metadataMissing' in value) return false;
  const row = value as ReportRequest;
  return uuid(row.requestId) && ['multi-timeframe', 'review', 'news-signals', 'market-observation'].includes(row.kind) && marketSymbolSchema.safeParse(row.symbol).success
    && (row.followup === undefined ? row.kind !== 'market-observation' : reportFollowupSchema.safeParse(row.followup).success && row.memoryOptions !== undefined && row.expectedMemoryVersion !== undefined)
    && Number.isInteger(row.days) && row.days >= 1 && row.days <= 3650 && typeof row.focus === 'string' && row.focus.length <= 2000
    && (row.memoryOptions === undefined || reportMemoryOptionsSchema.safeParse(row.memoryOptions).success)
    && (row.expectedMemoryVersion === undefined || typeof row.expectedMemoryVersion === 'string' && /^[a-f0-9]{64}$/.test(row.expectedMemoryVersion));
}
const serialized = (row: ReportRequest) => JSON.stringify({ requestId: row.requestId, kind: row.kind, symbol: row.symbol, days: row.days, focus: row.focus, ...(row.memoryOptions === undefined ? {} : {memoryOptions:row.memoryOptions}), ...(row.expectedMemoryVersion === undefined ? {} : {expectedMemoryVersion:row.expectedMemoryVersion}), ...(row.followup ? {followup:row.followup} : {}) });
function parse(raw: string): unknown { try { return JSON.parse(raw); } catch { return null; } }
function requestId(value: unknown): string | undefined {
  if (value && typeof value === 'object' && !Array.isArray(value) && 'requestId' in value && uuid(value.requestId)) return value.requestId;
}
export function readResearchRequests(key: string): ResearchRecoveryRecords {
  const records = new Map<string, ResearchRecoveryRequest>(), legacy = coinkStorage.getItem(key);
  let damagedLegacy: ResearchRecoveryRecords['damagedLegacy'] = null;
  const add = (id: string, value: unknown) => {
    const candidate: ResearchRecoveryRequest = validRequest(value) && value.requestId === id ? JSON.parse(serialized(value)) : { requestId: id, metadataMissing: true };
    const previous = records.get(id);
    records.set(id, !previous ? candidate : 'metadataMissing' in previous || 'metadataMissing' in candidate || serialized(previous) !== serialized(candidate)
      ? { requestId: id, metadataMissing: true } : previous);
  };
  if (legacy !== null) {
    const value = parse(legacy), id = requestId(value);
    if (id) add(id, value); else damagedLegacy = { raw: legacy };
  }
  const prefix = key + ':';
  for (const name of coinkStorage.keys()) {
    if (!name?.startsWith(prefix)) continue;
    const id = name.slice(prefix.length);
    if (!uuid(id)) continue;
    // Access failures must never be interpreted as an empty recovery list.
    const raw = coinkStorage.getItem(name);
    if (raw !== null) add(id, parse(raw));
  }
  return { requests: [...records.values()], damagedLegacy };
}
export function saveResearchRequest(key: string, request: ReportRequest) {
  if (!validRequest(request)) throw new Error('报告恢复信息不完整，本次尚未发送。');
  const records = readResearchRequests(key), previous = records.requests.find(row => row.requestId === request.requestId), raw = serialized(request);
  if (records.damagedLegacy) throw new Error('有一份无法识别编号的旧报告记录，请先核对并清理。');
  if (previous && ('metadataMissing' in previous || serialized(previous) !== raw)) throw new Error('不能更改待核对的报告请求。');
  const name = key + ':' + request.requestId;
  coinkStorage.setItem(name, raw);
  if (coinkStorage.getItem(name) !== raw) throw new Error('报告恢复信息尚未保存。');
}
export function clearResearchRequest(key: string, id: string) {
  if (!uuid(id)) throw new Error('报告请求编号无效。');
  const legacy = coinkStorage.getItem(key);
  if (legacy !== null && requestId(parse(legacy)) === id) {
    coinkStorage.removeItem(key);
    if (coinkStorage.getItem(key) !== null) throw new Error('旧报告恢复记录尚未清除。');
  }
  const name = key + ':' + id;
  coinkStorage.removeItem(name);
  if (coinkStorage.getItem(name) !== null) throw new Error('报告恢复记录尚未清除。');
}
export function discardDamagedResearchRecord(key: string, expectedRaw: string) {
  const raw = coinkStorage.getItem(key);
  if (raw === null) return;
  if (raw !== expectedRaw || requestId(parse(raw))) throw new Error('旧报告恢复记录已变化，请重新读取后核对。');
  coinkStorage.removeItem(key);
  if (coinkStorage.getItem(key) !== null) throw new Error('损坏的旧报告记录尚未清除。');
}
