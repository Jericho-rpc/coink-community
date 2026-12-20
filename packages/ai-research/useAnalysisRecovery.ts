import { useEffect, useRef, useState } from 'react';
import { api, readSavedAnalysis, type AnalysisEvent } from '../../src/api';
import { scopedStorageKey } from '../../src/storage';
import { ANALYSIS_FLIGHT_EVENT, clearPendingAnalysis, pendingAnalysisBlocks, readPendingAnalyses, savePendingAnalysis, type PendingAnalysis, type AnalysisRecoveryRequest } from '../../src/analysis-recovery';

export type AnalysisRecoveryState = { draft?:string;canResume?:boolean; status: 'unknown' | 'running' | 'saved' | 'not_found' | 'deleted' | 'failed' | 'interrupted'; result?: AnalysisEvent; error?: string; operation?: 'chart-undo' | 'chart-redo' };
const storageMessage = '无法读取本机分析恢复记录。请恢复浏览器存储后重新读取，核对原结果后再发送。';
export function useAnalysisRecovery(busy: boolean, owner?: string, sessionId?: string) {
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
    if (busy || !requests.length) { setChecking(false); return; }
    const controller = new AbortController(); let inFlight = false;
    const check = async (all = false) => {
      if (inFlight) return;
      const pending = requests.filter(row => all || !current.current[row.requestId] || ['unknown', 'running'].includes(current.current[row.requestId].status));
      if (!pending.length) return;
      inFlight = true; setChecking(true);
      for (const row of pending) {
        if (controller.signal.aborted) break;
        let next: AnalysisRecoveryState;
        try {
          const value = await api(`/analysis-requests/${row.requestId}`, { signal: controller.signal });
          if (value.requestId !== row.requestId || !['running', 'saved', 'not_found', 'deleted', 'failed', 'interrupted'].includes(value.status)) throw new Error('恢复响应与原分析不一致，请重新核对。');
          next = { status: value.status, draft:typeof value.draft==='string'?value.draft:undefined,canResume:value.canResume===true, ...(value.status === 'saved' ? { result: readSavedAnalysis(value, row) } : {}), ...(typeof value.error === 'string' ? { error: value.error } : {}), ...(value.operation === 'chart-undo' || value.operation === 'chart-redo' ? {operation:value.operation} : {}) };
        } catch (cause) { next = { status: 'unknown', error: (cause as Error).message }; }
        if (!controller.signal.aborted) setStates(old => ({ ...old, [row.requestId]: next }));
      }
      inFlight = false; if (!controller.signal.aborted) setChecking(false);
    };
    void check(true); const timer = setInterval(() => { void check(); }, 3000);
    return () => { controller.abort(); clearInterval(timer); };
  }, [signature, busy, poll, prefix]);
  // A validated saved result is a link to history, not an in-flight request.
  // Use one decision for rendering and the final storage check immediately before dispatch.
  const relevant = (request: AnalysisRecoveryRequest) =>
    'metadataMissing' in request || request.sessionId === sessionId;
  const blocks = (request: AnalysisRecoveryRequest) => {
    const state = states[request.requestId];
    if (!relevant(request)) return false;
    if (state && ['failed','interrupted','deleted','not_found'].includes(state.status)) return false;
    if (state?.status === 'saved' && state.result) return false;
    return pendingAnalysisBlocks(request, prefix, owner, sessionId);
  };
  const begin = (request: PendingAnalysis, replacing?:string) => {
    let existing: AnalysisRecoveryRequest[];
    try { existing = readPendingAnalyses(prefix); } catch { setStorageError(storageMessage); throw new Error(storageMessage); }
    if ((replacing && !existing.some(row=>row.requestId===replacing)) || existing.some(request => request.requestId!==replacing && blocks(request))) { setRequests(existing); setStorageError(''); throw new Error('正在同步上一条研究结果，请稍后发送。'); }
    try { savePendingAnalysis(prefix, request); } catch { setStorageError('本机无法保存分析恢复信息，本次尚未发送。请检查浏览器存储后重新读取。'); throw new Error('本机无法保存分析恢复信息，本次尚未发送。请检查浏览器存储后重新读取。'); }
    setRequests([...existing,request]); setStorageError(''); setNotice('');
  };
  const complete = (id: string) => {
    try { clearPendingAnalysis(prefix, id); const restored = refresh(); setNotice(''); return restored; }
    catch { setNotice('本机恢复记录暂时无法清除，请重新核对结果。'); return false; }
  };
  return { requests: requests.filter(relevant), states, checking, notice, storageError, locked: requests.some(request => blocks(request)) || Boolean(storageError), begin, complete, verify: () => { refresh(); setPoll(value => value + 1); } };
}
