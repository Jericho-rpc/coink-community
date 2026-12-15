import { useCallback, useEffect, useRef, useState } from 'react';
import { currentStorageKey } from '../../shared/legacy-coink';
import { api, send } from '../api';
import { scopedStorageKey } from '../storage';
import { clearResearchRequest, discardDamagedResearchRecord, readResearchRequests, saveResearchRequest,
  type ReportInput, type ReportRequest, type ResearchRecoveryRecords, type ResearchRecoveryRequest } from '../research-recovery';
import type { PublicResearchReport } from './ResearchLibrary';
import { readResearchCreationResult, readResearchRequestResult, type ResearchRequestResult } from '../research-responses';

type Status = 'unknown' | 'running' | 'retryable' | 'deleted' | 'failed' | 'interrupted';
const storageError = '本机报告恢复记录暂时无法读取或保存，未发起新的生成。请恢复浏览器存储后重新读取，并核对报告库与模型用量。';
export function useResearchGeneration(onComplete: (report: PublicResearchReport) => void) {
  const [storageKey] = useState(() => scopedStorageKey('coink:pending-research-report'));
  const [restored] = useState(() => {
    try { return { ...readResearchRequests(storageKey), notice: '' }; }
    catch { return { requests: [] as ResearchRecoveryRequest[], damagedLegacy: null, notice: storageError }; }
  });
  const [requests, setRequests] = useState(restored.requests), [request, setRequest] = useState<ResearchRecoveryRequest | null>(restored.requests[0] ?? null);
  const [damagedRecord, setDamagedRecord] = useState(restored.damagedLegacy);
  const [status, setStatus] = useState<Status>('unknown'), [busy, setBusy] = useState(false), [error, setError] = useState('');
  const [storageNotice, setStorageNotice] = useState(restored.notice), [poll, setPoll] = useState(0), [checking, setChecking] = useState(false);
  const mounted = useRef(true), pending = useRef(false), current = useRef(request);
  const applyRecords = useCallback((snapshot: ResearchRecoveryRecords, preferred = current.current?.requestId, keepCurrent = true) => {
    const records = [...snapshot.requests];
    if (keepCurrent && current.current && !records.some(row => row.requestId === current.current?.requestId)) records.push(current.current);
    const selected = records.find(row => row.requestId === preferred) ?? records[0] ?? null;
    if (selected?.requestId !== current.current?.requestId) { setStatus('unknown'); setError(''); }
    current.current = selected; setRequest(selected); setRequests(records); setDamagedRecord(snapshot.damagedLegacy); setStorageNotice('');
    return selected;
  }, []);
  const loadRecords = useCallback((preferred?: string, keepCurrent = true) => applyRecords(readResearchRequests(storageKey), preferred, keepCurrent), [applyRecords, storageKey]);
  const complete = useCallback((report: PublicResearchReport) => {
    if (current.current?.requestId !== report.id) return;
    try { clearResearchRequest(storageKey, report.id); loadRecords(undefined, false); }
    catch { setStorageNotice('报告已保存，但本机恢复记录尚未清除，请重新读取后核对原结果。'); }
    setError(''); setStatus('unknown'); onComplete(report);
  }, [onComplete, storageKey, loadRecords]);
  const accept = useCallback((result: ResearchRequestResult) => {
    if (result.status === 'saved') { complete(result.report); return true; }
    if (['deleted', 'failed', 'interrupted'].includes(result.status)) {
      setStatus(result.status as Status);
      setError(result.error || (result.status === 'deleted' ? '这次请求生成的报告已删除，未再次调用模型。' : '原报告没有可用结果，请核对报告库与模型用量后再决定是否新建。'));
      return true;
    }
    if (result.status === 'not_found') { setStatus('retryable'); return false; }
    setStatus('running'); return true;
  }, [complete]);
  useEffect(() => { mounted.current = true; return () => { mounted.current = false; }; }, []);
  useEffect(() => {
    const changed = (event: StorageEvent) => {
      const key = event.key === null ? null : currentStorageKey(event.key);
      if (pending.current || event.storageArea !== window.localStorage || key !== null && key !== storageKey && !key.startsWith(storageKey + ':')) return;
      try { loadRecords(); } catch { setStorageNotice(storageError); }
    };
    window.addEventListener('storage', changed);
    return () => window.removeEventListener('storage', changed);
  }, [loadRecords, storageKey]);
  useEffect(() => {
    if (!request || busy) return;
    const controller = new AbortController(); let inFlight = false;
    const check = async () => {
      if (inFlight) return; inFlight = true; setChecking(true);
      try {
        const result = readResearchRequestResult(await api(`/research/requests/${request.requestId}`, { signal: controller.signal }), request);
        if (!controller.signal.aborted && current.current?.requestId === request.requestId) accept(result);
      } catch (cause) {
        if (!controller.signal.aborted) { setStatus('unknown'); setError((cause as Error).message); }
      } finally { inFlight = false; if (!controller.signal.aborted) setChecking(false); }
    };
    void check(); const timer = setInterval(() => { if (status === 'running') void check(); }, 3000);
    return () => { controller.abort(); clearInterval(timer); };
  }, [request, busy, status, accept, poll]);
  const generate = async (input: ReportInput) => {
    if (pending.current || checking || ['deleted', 'failed', 'interrupted'].includes(status)) return;
    pending.current = true; setBusy(true); setError('');
    let body: ReportRequest, previous: ResearchRecoveryRequest | null, prepared = false;
    try {
      const snapshot = readResearchRequests(storageKey), selected = snapshot.requests.find(row => row.requestId === current.current?.requestId) ?? current.current ?? snapshot.requests[0] ?? null;
      if (snapshot.damagedLegacy) { applyRecords(snapshot); return; }
      previous = selected;
      if (selected && (!current.current || selected.requestId !== current.current.requestId || status !== 'retryable' || 'metadataMissing' in selected)) {
        applyRecords(snapshot, selected.requestId); setPoll(value => value + 1); return;
      }
      body = selected && !('metadataMissing' in selected) ? selected : { ...input, requestId: crypto.randomUUID() };
      saveResearchRequest(storageKey, body);
      current.current = body; setRequest(body);
      const saved = readResearchRequests(storageKey); applyRecords(saved, body.requestId);
      if (saved.damagedLegacy) return;
      prepared = true;
    } catch { setStorageNotice(storageError); return; }
    finally { if (!prepared) { pending.current = false; setBusy(false); } }
    try {
      if (previous) {
        const result = readResearchRequestResult(await api(`/research/requests/${body.requestId}`), body);
        if (!mounted.current) return;
        if (accept(result)) return;
      }
      const result = readResearchCreationResult(await send('/research/reports', body), body);
      if (!mounted.current) return;
      accept(result);
    } catch (cause) {
      if (mounted.current) {
        setError((cause as Error).message);
        try { const result = readResearchRequestResult(await api(`/research/requests/${body.requestId}`), body); if (mounted.current) accept(result); }
        catch { if (mounted.current) setStatus('unknown'); }
      }
    } finally { pending.current = false; if (mounted.current) setBusy(false); }
  };
  const forget = () => {
    if (pending.current || checking || !['retryable', 'deleted', 'failed', 'interrupted'].includes(status)) return;
    try { if (current.current) clearResearchRequest(storageKey, current.current.requestId); loadRecords(undefined, false); }
    catch { setError('本机恢复记录暂时无法清除，请保持原请求并核对浏览器存储。'); return; }
    setStatus('unknown'); setError('');
  };
  const verify = () => {
    if (pending.current) return;
    try { loadRecords(); setPoll(value => value + 1); } catch { setStorageNotice(storageError); }
  };
  const selectRequest = (id: string) => {
    if (pending.current || checking) return;
    try { loadRecords(id); setPoll(value => value + 1); } catch { setStorageNotice(storageError); }
  };
  const discardDamaged = () => {
    if (pending.current || checking || !damagedRecord) return;
    try { discardDamagedResearchRecord(storageKey, damagedRecord.raw); loadRecords(); }
    catch { setStorageNotice('旧报告记录尚未清理，可能已变化或浏览器存储不可用。请重新读取后核对。'); }
  };
  return { request, requests, damagedRecord, status, busy, checking, error, storageNotice,
    locked: busy || Boolean(request) || Boolean(damagedRecord) || Boolean(storageNotice), generate, forget, verify, selectRequest, discardDamaged };
}
