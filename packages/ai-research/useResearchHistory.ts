import { useEffect, useRef, useState } from 'react';
import { api, type Item } from '../../src/api';
import { readAnalysisRecords } from '../../src/analysis-record-responses';
import { compareSessions, type SessionSummary } from '../../shared/sessions';

const pageSize = 30;
type Results = { term: string; page: number; pages: number; items: SessionSummary[] };

// Keep the last successful result and its query together. A page request never
// appends to a different query, even if a previous fetch ignores cancellation.
export function useResearchHistory(query: string, sessions: Item[] = []) {
  const term = query.trim();
  const [result, setResult] = useState<Results>();
  const [request, setRequest] = useState({ page: 1, revision: 0 });
  const [busy, setBusy] = useState(true);
  const [failed, setFailed] = useState(false);
  const stamp = sessions.map(s => [s.id, s.updatedAt, s.metadataRevision, s.messageCount].join(':')).join(',');
  const last = useRef({ term, stamp });
  const failedPage = useRef(1);
  useEffect(() => {
    const page = last.current.term === term && last.current.stamp === stamp ? request.page : 1;
    last.current = { term, stamp };
    const controller = new AbortController();
    const { signal } = controller;
    setBusy(true);
    setFailed(false);
    const load = async () => {
      try {
        const params = new URLSearchParams({ query: term, page: String(page), pageSize: String(pageSize) });
        const response = await api(`/sessions?${params}`, { signal });
        const data = readAnalysisRecords(response, { query: term, symbol: '', method: '', pinned: false, page, pageSize });
        if (signal.aborted) return;
        setResult(old => {
          const rows = new Map<string, SessionSummary>();
          if (old?.term === term && data.page > 1) {
            for (const item of old.items.slice(0, (data.page - 1) * pageSize)) rows.set(item.id, item);
          }
          for (const item of data.items) rows.set(item.id, item);
          return { term, page: data.page, pages: data.pageCount, items: [...rows.values()] };
        });
      } catch {
        if (!signal.aborted) { failedPage.current = page; setFailed(true); }
      } finally {
        if (!signal.aborted) setBusy(false);
      }
    };
    const timer = setTimeout(load, term && page === 1 ? 180 : 0);
    return () => { controller.abort(); clearTimeout(timer); };
  }, [term, stamp, request]);
  const fetchPage = (page: number) => setRequest(old => ({ page, revision: old.revision + 1 }));
  return {
    result, busy, failed,
    stale: result ? result.term !== term : Boolean(term && sessions.length),
    more: Boolean(result && result.term === term && result.page < result.pages),
    next: () => { if (result && !busy) fetchPage(result.page + 1); },
    retry: () => fetchPage(failedPage.current),
    refresh: () => fetchPage(1),
    remove: (id: string) => setResult(old => old && { ...old, items: old.items.filter(item => item.id !== id) }),
    update: (item: SessionSummary) => setResult(old => old && { ...old, items: old.items.map(row => row.id === item.id ? item : row).sort(compareSessions) }),
  };
}
