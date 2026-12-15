import { activeJournalEntries } from './ledger';
import type { JournalEntry } from './types';
import { isUsdtLedgerSymbol } from './market-symbol';

export type JournalFilterValues = {
  query: string; direction: 'all' | 'long' | 'short'; status: 'all' | 'active' | 'reversed'; from: string; to: string;
};
export const emptyJournalFilters = (): JournalFilterValues => ({ query: '', direction: 'all', status: 'all', from: '', to: '' });

function dateBoundary(value: string, nextDay = false): number | null {
  if (!value) return null;
  const parts = /^(\d{4})-(\d{2})-(\d{2})$/.exec(value);
  if (!parts) return NaN;
  const [, y, m, d] = parts, year = Number(y), month = Number(m) - 1, day = Number(d);
  const instant = new Date(0);
  instant.setHours(0, 0, 0, 0); instant.setFullYear(year, month, day);
  if (!year || instant.getFullYear() !== year || instant.getMonth() !== month || instant.getDate() !== day) return NaN;
  // Calendar boundaries follow the user's local timezone, including 23/25-hour days.
  if (nextDay) { instant.setDate(instant.getDate() + 1); instant.setHours(0, 0, 0, 0); }
  return instant.getTime() / 1000;
}

export function selectJournalEntries(entries: JournalEntry[], filters: JournalFilterValues) {
  const from = dateBoundary(filters.from), to = dateBoundary(filters.to, true);
  const error = from !== null && !Number.isFinite(from) || to !== null && !Number.isFinite(to) ? '请选择有效的开始和结束日期。'
    : from !== null && to !== null && from >= to ? '开始日期不能晚于结束日期。' : '';
  const terms = filters.query.trim().toLocaleLowerCase().split(/\s+/).filter(Boolean);
  const filtered = Boolean(terms.length || filters.direction !== 'all' || filters.status !== 'all' || filters.from || filters.to);
  const selected = error ? [] : entries.filter(entry => {
    if (filters.direction !== 'all' && entry.direction !== filters.direction) return false;
    const reversed = Boolean(entry.settlement?.reversedAt);
    if (filters.status === 'active' && reversed || filters.status === 'reversed' && !reversed) return false;
    if (from !== null && entry.createdAt < from || to !== null && entry.createdAt >= to) return false;
    const content = `${entry.symbol} ${entry.notes} ${(entry.tags ?? []).join(' ')}`.toLocaleLowerCase();
    return terms.every(term => content.includes(term));
  }).sort((a, b) => b.createdAt - a.createdAt || a.id.localeCompare(b.id));
  const active = activeJournalEntries(selected), wins = active.filter(entry => entry.pnl > 0).length;
  const unsupportedCount = active.filter(entry => !isUsdtLedgerSymbol(entry.symbol)).length;
  const netPnl = active.reduce((sum, entry) => sum + entry.pnl, 0), fees = active.reduce((sum, entry) => sum + entry.fees, 0);
  return { entries: selected, active, wins, unsupportedCount, netPnl: !unsupportedCount && Number.isFinite(netPnl) ? netPnl : null,
    fees: !unsupportedCount && Number.isFinite(fees) ? fees : null, error, filtered };
}
