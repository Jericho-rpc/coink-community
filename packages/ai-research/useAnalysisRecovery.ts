import { useEffect, useRef, useState } from 'react';
import { api, readSavedAnalysis, type AnalysisEvent } from '../../src/api';
import { scopedStorageKey } from '../../src/storage';
import { ANALYSIS_FLIGHT_EVENT, clearPendingAnalysis, localAnalysisFlight, pendingAnalysisBlocks, readPendingAnalyses, savePendingAnalysis, type PendingAnalysis, type AnalysisRecoveryRequest } from '../../src/analysis-recovery';

export type AnalysisRecoveryState = { draft?:string;canResume?:boolean; status: 'unknown' | 'running' | 'saved' | 'not_found' | 'deleted' | 'failed' | 'interrupted'; result?: AnalysisEvent; error?: string; operation?: 'chart-undo' | 'chart-redo' };
const storageMessage = '无法读取本机分析恢复记录。请恢复浏览器存储后重新读取，核对原结果后再发送。';
export function useAnalysisRecovery(busy: boolean, owner?: string, sessionId?: string, draftId?: string) {
  const [prefix] = useState(() => scopedStorageKey('coink:pending-analysis:'));
  const [restored] = useState(() => { try { return { requests: readPendingAnalyses(prefix), error: '' }; } catch { return { requests: [], error: storageMessage }; } });
  const [requests, setRequests] = useState<AnalysisRecoveryRequest[]>(restored.requests), [storageError, setStorageError] = useState(restored.error);
  const [states, setStates] = useState<Record<string, AnalysisRecoveryState>>({}), [poll, setPoll] = useState(0);
  const [checking, setChecking] = useState(false), [notice, setNotice] = useState('');
  const current = useRef(states); current.current = states;
  const refresh = () => {
    try { const value = readPendingAnalyses(prefix); setRequests(old => JSON.stringify(old) === JSON.stringify(value) ? old : value); setStorageError(''); return true; }
    catch { setStorageError(storageMessage); return false; }
  };
  useEffect(() => {
    const change = (event: StorageEvent) => { if (event.key === null || event.key.startsWith(prefix)) refresh(); };
    const flightChange = () => { refresh(); setPoll(value => value + 1); };
    window.addEventListener('storage', change); window.addEventListener(ANALYSIS_FLIGHT_EVENT, flightChange);
    return () => { window.removeEventListener('storage', change); window.removeEventListener(ANALYSIS_FLIGHT_EVENT, flightChange); };
  }, [prefix]);
  const signature = JSON.stringify(requests);
  useEffect(() => {
    if (!requests.length) { setChecking(false); setStates({}); return; }
    const ids = new Set(requests.map(row => row.requestId));
    setStates(old => Object.fromEntries(Object.entries(old).filter(([id]) => ids.has(id))));
    const controller = new AbortController(); let inFlight = false;
    const check = async (all = false) => {
      if (inFlight) return;
      const pending = requests.filter(row => !localAnalysisFlight(row.requestId) && (all || !current.current[row.requestId] || ['unknown', 'running'].includes(current.current[row.requestId].status)));
      if (!pending.length) { setChecking(false); return; }
      inFlight = true; setChecking(true);
      const read = async (row: AnalysisRecoveryRequest) => {
        if (controller.signal.aborted) return;
        let next: AnalysisRecoveryState;
        try {
          const value = await api(`/analysis-requests/${row.requestId}`, { signal: AbortSignal.any([controller.signal, AbortSignal.timeout(8000)]) });
          if (value.requestId !== row.requestId || !['running', 'saved', 'not_found', 'deleted', 'failed', 'interrupted'].includes(value.status)) throw new Error('恢复响应与原分析不一致，请重新核对。');
          next = { status: value.status, draft:typeof value.draft==='string'?value.draft:undefined,canResume:value.canResume===true, ...(value.status === 'saved' ? { result: readSavedAnalysis(value, row) } : {}), ...(typeof value.error === 'string' ? { error: value.error } : {}), ...(value.operation === 'chart-undo' || value.operation === 'chart-redo' ? {operation:value.operation} : {}) };
        } catch (cause) { next = { status: 'unknown', error: (cause as Error).message }; }
        // A live stream can precede creation of its server receipt. Do not unlock
        // duplicate dispatch or auto-open a result until that stream detaches.
        if (localAnalysisFlight(row.requestId)) next = { status: 'running' };
        else if (next.status === 'not_found' && 'createdAt' in row && Date.now() - row.createdAt * 1000 < 15000) next = { status: 'unknown' };
        if (!controller.signal.aborted) setStates(old => ({ ...old, [row.requestId]: next }));
      };
      for (let index = 0; index < pending.length && !controller.signal.aborted; index += 3) {
        await Promise.all(pending.slice(index, index + 3).map(read));
      }
      inFlight = false; if (!controller.signal.aborted) setChecking(false);
    };
    const tick = () => { if (!document.hidden && navigator.onLine !== false) void check(); };
    void check(true); const timer = setInterval(tick, 3000);
    document.addEventListener('visibilitychange', tick);
    window.addEventListener('online', tick);
    return () => { controller.abort(); clearInterval(timer); document.removeEventListener('visibilitychange', tick); window.removeEventListener('online', tick); };
  }, [signature, busy, poll, prefix]);
  // A validated saved result is a link to history, not an in-flight request.
  // Use one decision for rendering and the final storage check immediately before dispatch.
  const relevant = (request: AnalysisRecoveryRequest) =>
    !('metadataMissing' in request) && request.sessionId === sessionId &&
    (Boolean(sessionId) || request.draftId === draftId);
  const ended = (request: AnalysisRecoveryRequest) => {
    const state = states[request.requestId];
    return !localAnalysisFlight(request.requestId) && Boolean(state && (['failed','interrupted','deleted','not_found'].includes(state.status) || state.status === 'saved' && state.result));
  };
  const blocks = (request: AnalysisRecoveryRequest) => {
    if (!relevant(request) || ended(request)) return false;
    return pendingAnalysisBlocks(request, prefix, owner, sessionId);
  };
  const begin = (request: PendingAnalysis, replacing?:string) => {
    let existing: AnalysisRecoveryRequest[];
    try { existing = readPendingAnalyses(prefix); } catch { setStorageError(storageMessage); throw new Error(storageMessage); }
    if (!request.sessionId) request = { ...request, draftId };
    const prior = existing.find(row => row.requestId === replacing);
    if (replacing && (!prior || !('message' in prior) || !ended(prior) || !states[replacing]?.canResume ||
      prior.sessionId !== request.sessionId || prior.symbol !== request.symbol || prior.interval !== request.interval || prior.message !== request.message)) {
      throw new Error('原任务已变化，请重新核对断点。');
    }
    // A fresh draft is independent, except that a matching unanswered prompt
    // must be reconciled rather than submitted again under a new request ID.
    const duplicate = (row: AnalysisRecoveryRequest) => 'message' in row && !row.sessionId && !request.sessionId &&
      row.symbol === request.symbol && row.interval === request.interval && row.message.trim() === request.message.trim() && !ended(row);
    if (existing.some(row => row.requestId !== replacing && (blocks(row) || duplicate(row)))) { setRequests(existing); setStorageError(''); throw new Error('正在同步上一条研究结果，请稍后发送。'); }
    try { savePendingAnalysis(prefix, request); } catch { setStorageError('本机无法保存分析恢复信息，本次尚未发送。请检查浏览器存储后重新读取。'); throw new Error('本机无法保存分析恢复信息，本次尚未发送。请检查浏览器存储后重新读取。'); }
    setRequests([...existing,request]); setStorageError(''); setNotice('');
  };
  const complete = (id: string) => {
    try { clearPendingAnalysis(prefix, id); const restored = refresh(); setNotice(''); return restored; }
    catch { setNotice('本机恢复记录暂时无法清除，请重新核对结果。'); return false; }
  };
  return { requests: requests.filter(relevant), allRequests: requests, states, checking, notice, storageError, locked: requests.some(request => blocks(request)) || Boolean(storageError), begin, complete, verify: () => { refresh(); setPoll(value => value + 1); } };
}
