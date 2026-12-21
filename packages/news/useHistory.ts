import {useEffect, useState} from 'react';
import {api} from '../../src/api';
import type {HistoryResult, Story} from './wire';

type Page = {cursor: string; result: HistoryResult};
type Search = {url: string; pages: Page[]; cursor: string; busy: boolean; failed: boolean};
const empty = (url: string): Search => ({url, pages: [], cursor: '', busy: true, failed: false});

// Keep previous pages when a later request fails, the user reads a story or the
// tab goes offline. New keywords / sort order get a separate result set.
export function useHistory(url: string, active: boolean, seed?: {next?:string}) {
  const [search, set] = useState(() => ({...empty(url),busy:!seed}));
  const state = search.url === url ? search : empty(url);
  const {busy, cursor, pages, failed} = state;
  useEffect(() => { set({...empty(url),busy:!seed}); }, [url, !!seed]);
  useEffect(() => {
    if (!active || !url || !busy) return;
    const controller = new AbortController();
    const signal = controller.signal;
    const timer = window.setTimeout(async () => {
      try {
        const suffix = cursor ? '&before=' + encodeURIComponent(cursor) : '';
        const result = await api<HistoryResult>(url + '&history=1' + suffix, {signal});
        if (signal.aborted) return;
        set(old => {
          if (old.url !== url || old.cursor !== cursor) return old;
          // Retrying the last (cached) page replaces it, never appends it twice.
          const previous = old.pages.filter(p => p.cursor !== cursor);
          if (result.next && (cursor === result.next || previous.some(p => p.cursor === result.next))) {
            return {...old, busy:false, failed:true};
          }
          return {...old, busy:false, failed:result.stale, pages:[...previous, {cursor,result}]};
        });
      } catch {
        if (!signal.aborted) set(old => ({...old, busy:false, failed:true}));
      }
    }, cursor ? 0 : 400);
    return () => { clearTimeout(timer); controller.abort(); };
  }, [url, active, busy, cursor]);
  useEffect(() => {
    if (!active || !failed) return;
    const resume = () => set(old => ({...old, busy:true, failed:false}));
    window.addEventListener('online', resume);
    return () => window.removeEventListener('online', resume);
  }, [active, failed]);

  const last = pages.at(-1)?.result;
  const next = last ? last.next : seed?.next;
  const stories = new Map<string,Story>();
  for (const page of pages) for (const s of page.result.data) if (!stories.has(s.key)) stories.set(s.key, s);
  return {
    pages, busy, failed, stories, capped:last?.capped, next,
    load: () => set(old => {
      if (old.busy || (!old.failed && !next)) return old;
      return {...old, cursor:old.failed ? old.cursor : next!, busy:true, failed:false};
    }),
  };
}
