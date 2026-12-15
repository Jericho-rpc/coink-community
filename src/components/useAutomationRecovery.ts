import { useCallback, useEffect, useRef, useState } from 'react';
import { readAutomationRecovery, clearAutomationRequest, clearAutomationRun, discardDamagedAutomationRecord,
  type AutomationRecovery, type CreateRecovery, type RunRecovery, type DamagedAutomationRecord } from '../automation-recovery';

const empty = (): AutomationRecovery => ({ creates: [], runs: [], damaged: [] });
const storageError = '任务恢复记录暂时无法读取或清理。已保留当前页面的原请求；恢复浏览器存储后请重新读取。';
const signature = (row: unknown) => JSON.stringify(row, (_key, value) => value && typeof value === 'object' && !Array.isArray(value) ? Object.fromEntries(Object.keys(value).sort().map(key => [key, value[key]])) : value);
function combine(snapshot: AutomationRecovery, previous: AutomationRecovery): AutomationRecovery {
  const creates = new Map(previous.creates.map(row => [row.requestId, row]));
  for (const row of snapshot.creates) {
    const old = creates.get(row.requestId);
    creates.set(row.requestId, old && signature(old) !== signature(row) ? { requestId: row.requestId, metadataMissing: true } : row);
  }
  const runs = new Map(previous.runs.map(row => [row.jobId + ':' + row.id, row]));
  for (const row of snapshot.runs) {
    const identity = row.jobId + ':' + row.id, old = runs.get(identity);
    runs.set(identity, old && signature(old) !== signature(row) ? { jobId: row.jobId, id: row.id, metadataMissing: true } : row);
  }
  return { creates: [...creates.values()], runs: [...runs.values()], damaged: snapshot.damaged };
}
export function useAutomationRecovery(key: string) {
  const [initial] = useState(() => { try { return { records: readAutomationRecovery(key), notice: '' }; } catch { return { records: empty(), notice: storageError }; } });
  const [records, setRecords] = useState(initial.records), [notice, setNotice] = useState(initial.notice);
  const current = useRef(records);
  const apply = useCallback((next: AutomationRecovery) => { current.current = next; setRecords(next); }, []);
  const reload = useCallback(() => {
    try { const next = combine(readAutomationRecovery(key), current.current); apply(next); setNotice(''); return next; }
    catch { setNotice(storageError); return null; }
  }, [key, apply]);
  useEffect(() => {
    const changed = (event: StorageEvent) => { if (event.key === null || event.key.startsWith(key + ':')) reload(); };
    window.addEventListener('storage', changed);
    return () => window.removeEventListener('storage', changed);
  }, [key, reload]);
  const rememberCreate = (row: CreateRecovery) => apply(combine({ creates: [row], runs: [], damaged: current.current.damaged }, current.current));
  const rememberRun = (row: RunRecovery) => apply(combine({ creates: [], runs: [row], damaged: current.current.damaged }, current.current));
  const forgetCreate = (id: string) => {
    try {
      clearAutomationRequest(key, id);
      apply(combine(readAutomationRecovery(key), { ...current.current, creates: current.current.creates.filter(row => row.requestId !== id) })); setNotice(''); return true;
    } catch { setNotice(storageError); return false; }
  };
  const forgetRun = (jobId: string, id: string) => {
    try {
      clearAutomationRun(key, jobId, id);
      apply(combine(readAutomationRecovery(key), { ...current.current, runs: current.current.runs.filter(row => row.jobId !== jobId || row.id !== id) })); setNotice(''); return true;
    } catch { setNotice(storageError); return false; }
  };
  const discard = (row: DamagedAutomationRecord) => {
    try { discardDamagedAutomationRecord(key, row); reload(); }
    catch { setNotice('损坏记录尚未清理，可能已变化或浏览器存储不可用。请重新读取后核对。'); }
  };
  return { ...records, notice, blocked: Boolean(notice || records.damaged.length), reload, rememberCreate, rememberRun, forgetCreate, forgetRun, discard };
}
