import { memoryEntryNames, type MemoryEntry } from '../shared/memory';
import { memoryEntryExpired } from '../shared/memory-lifecycle';

export type MemoryListFilters = {
  query: string;
  symbol: string;
  kind: '' | MemoryEntry['kind'];
  tag: string;
  status: 'all' | 'active' | 'archived' | 'expired';
  order: 'important' | 'updated' | 'occurred';
};
export const emptyMemoryFilters: MemoryListFilters = { query: '', symbol: '', kind: '', tag: '', status: 'all', order: 'important' };
export const memorySymbolKey = (symbol: string) => symbol.trim().toUpperCase().replace(/[-/]/g, '');
// Match the existing API's exact, case-sensitive tag identity. Keep the first
// spelling and order; reading or filtering never rewrites saved notes/receipts.
export const uniqueMemoryTags = (tags: readonly string[]) => [...new Set(tags.map(tag => tag.trim()).filter(Boolean))];

export function filterMemoryEntries(entries: readonly MemoryEntry[], filters: MemoryListFilters, now = Date.now() / 1000): MemoryEntry[] {
  const terms = filters.query.trim().toLowerCase().split(/\s+/u).filter(Boolean);
  const selectedSymbol = filters.symbol.startsWith('symbol:') ? filters.symbol.slice(7) : '';
  return entries.filter(entry => {
    const symbol = memorySymbolKey(entry.symbol), archived = entry.status === 'archived';
    const expired = memoryEntryExpired(entry, now);
    if (filters.symbol === 'general' ? Boolean(symbol) : selectedSymbol && symbol !== selectedSymbol) return false;
    if (filters.kind && entry.kind !== filters.kind || filters.tag && !uniqueMemoryTags(entry.tags).includes(filters.tag)) return false;
    if (filters.status === 'active' && (archived || expired) || filters.status === 'archived' && !archived || filters.status === 'expired' && (archived || !expired)) return false;
    const text = `${entry.title} ${entry.body} ${entry.symbol} ${symbol} ${memoryEntryNames[entry.kind]} ${entry.tags.join(' ')} ${entry.provenance?.source ?? ''} ${entry.provenance?.verification ?? ''}`.toLowerCase();
    return terms.every(term => text.includes(term) || Boolean(symbol) && symbol === memorySymbolKey(term));
  }).sort((a, b) => {
    const important = filters.order === 'important' ? Number(b.importance === 'important') - Number(a.importance === 'important') : 0;
    const time = filters.order === 'occurred' ? (b.occurredAt ?? b.createdAt) - (a.occurredAt ?? a.createdAt) : b.updatedAt - a.updatedAt;
    return important || time || b.createdAt - a.createdAt || a.id.localeCompare(b.id);
  });
}
