import { coinkStorage } from './storage';
import { METHODS } from './api';
import { marketSymbolSchema } from '../shared/market-symbol';
import { onStorageScopeChange, scopedStorageKey, storageScopeVersion } from './storage';
import { readMemoryRequestOptions, type MemoryRequestOptions } from '../shared/memory-scope';

export type PendingAnalysis = { requestId: string; symbol: string; interval: string; method: string; message: string; sessionId?: string; draftId?: string; createdAt: number; attachmentName?: string; memoryOptions?: MemoryRequestOptions };
export type AnalysisRecoveryRequest = PendingAnalysis | { requestId: string; metadataMissing: true };
export const ANALYSIS_FLIGHT_EVENT = 'coink:analysis-flight-change';
type AnalysisFlight = { prefix: string; owner: string; sessionId?: string; version: number; controller: AbortController };
const flights = new Map<string, AnalysisFlight>();
export function localAnalysisFlight(requestId: string) {
  const flight = flights.get(requestId);
  if (flight && flight.version === storageScopeVersion() && !flight.controller.signal.aborted) return flight.controller;
}
const changed = () => { if (typeof window !== 'undefined') window.dispatchEvent(new Event(ANALYSIS_FLIGHT_EVENT)); };

onStorageScopeChange(() => {
  for (const [id, flight] of flights) {
    if (flight.version === storageScopeVersion()) continue;
    flight.controller.abort();
    flights.delete(id);
  }
  changed();
});

/** Only a request still owned by this tab may run beside another task.
 * Unknown or interrupted requests retain the original recovery gate. */
export function pendingAnalysisBlocks(request: AnalysisRecoveryRequest, prefix: string, owner?: string, sessionId?: string) {
  const flight = flights.get(request.requestId);
  if (!owner || !flight || flight.prefix !== prefix || flight.version !== storageScopeVersion() || flight.controller.signal.aborted) return true;
  return flight.owner === owner || Boolean(sessionId && flight.sessionId === sessionId);
}

export function startAnalysisFlight(requestId: string, owner: string, sessionId: string | undefined, controller: AbortController) {
  if (flights.has(requestId)) throw new Error('此分析请求已在处理。');
  const flight: AnalysisFlight = { prefix: scopedStorageKey('coink:pending-analysis:'), owner, sessionId, version: storageScopeVersion(), controller };
  flights.set(requestId, flight); changed();
  return {
    current: () => flight.version === storageScopeVersion(),
    complete: () => {
      if (flight.version !== storageScopeVersion()) return;
      clearPendingAnalysis(flight.prefix, requestId); changed();
    },
    finish: () => { if (flights.get(requestId) === flight) { flights.delete(requestId); changed(); } },
  };
}
const uuid = (value: unknown): value is string => typeof value === 'string' && /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(value);
function validRequest(value: unknown): value is PendingAnalysis {
  if (!value || typeof value !== 'object' || Array.isArray(value) || 'metadataMissing' in value) return false;
  const row = value as PendingAnalysis;
  return uuid(row.requestId) && marketSymbolSchema.safeParse(row.symbol).success
    && ['1m', '5m', '15m', '1h', '4h', '1d', '1w', '1M'].includes(row.interval) && METHODS.some(method => method === row.method)
    && typeof row.message === 'string' && row.message.length <= 20000 && (row.sessionId === undefined || uuid(row.sessionId))
    && (row.draftId === undefined || uuid(row.draftId))
    && Number.isSafeInteger(row.createdAt) && row.createdAt > 0 && (row.attachmentName === undefined || typeof row.attachmentName === 'string')
    && (row.memoryOptions === undefined || Boolean(readMemoryRequestOptions(row.memoryOptions)));
}
export function readPendingAnalyses(prefix: string): AnalysisRecoveryRequest[] {
  const requests: AnalysisRecoveryRequest[] = [];
  for (const key of coinkStorage.keys()) {
    if (!key?.startsWith(prefix)) continue;
    const requestId = key.slice(prefix.length);
    if (!uuid(requestId)) continue;
    // A storage access failure must reach the caller: it cannot mean there is no pending request.
    const raw = coinkStorage.getItem(key);
    if (raw === null) continue;
    let value: unknown;
    try {
      value = JSON.parse(raw);
    } catch { /* The storage key still identifies the original request. */ }
    requests.push(validRequest(value) && value.requestId === requestId ? value : { requestId, metadataMissing: true });
  }
  return requests.sort((a, b) => ('createdAt' in a ? a.createdAt : 0) - ('createdAt' in b ? b.createdAt : 0) || a.requestId.localeCompare(b.requestId));
}
export function savePendingAnalysis(prefix: string, request: PendingAnalysis) {
  if (!validRequest(request)) throw new Error('分析恢复信息不完整，本次尚未发送。');
  const key = prefix + request.requestId, raw = JSON.stringify(request), existing = coinkStorage.getItem(key);
  if (existing !== null && existing !== raw) throw new Error('不能更改待核对的分析请求。');
  coinkStorage.setItem(key, raw);
  if (coinkStorage.getItem(key) !== raw) throw new Error('分析恢复信息未保存，本次尚未发送。');
}
export function clearPendingAnalysis(prefix: string, id: string) {
  if (!uuid(id)) throw new Error('分析请求编号无效。');
  const key = prefix + id;
  coinkStorage.removeItem(key);
  if (coinkStorage.getItem(key) !== null) throw new Error('分析恢复信息尚未清除。');
}
