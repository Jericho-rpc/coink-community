/** Search only saved research fields supplied by the caller, never account settings. */
export const researchSearchTokens = (query: string) => [...new Set(query.normalize('NFKC').toLowerCase().trim().split(/\s+/u).filter(Boolean))];
export const matchesResearchSearch = (sections: string[], query: string) => {
  const text = sections.join('\n').normalize('NFKC').toLowerCase();
  return researchSearchTokens(query).every(token => text.includes(token));
};
export function researchSearchPreview(sections: string[], query: string, fallback = '') {
  const tokens = researchSearchTokens(query);
  const matched = tokens.length ? sections.filter(section => tokens.some(token => section.normalize('NFKC').toLowerCase().includes(token)))
    .sort((a,b) => tokens.filter(token => b.normalize('NFKC').toLowerCase().includes(token)).length - tokens.filter(token => a.normalize('NFKC').toLowerCase().includes(token)).length || b.length - a.length)[0] : undefined;
  // Locate and display the same Unicode normalization; width/ligature changes
  // otherwise move a late match outside the preview. Saved text is unchanged.
  const text = (matched ?? fallback).normalize('NFKC').replace(/\s+/g, ' ').trim();
  const index = matched ? Math.min(...tokens.map(token => text.toLowerCase().indexOf(token)).filter(index => index >= 0)) : 0;
  const start = Number.isFinite(index) ? Math.max(0, index - 45) : 0;
  return `${start ? '…' : ''}${text.slice(start, start + 240)}${text.length > start + 240 ? '…' : ''}`;
}
export const researchDateText = (seconds: number) => Number.isFinite(seconds) && Math.abs(seconds * 1000) <= 8.64e15 ? new Date(seconds * 1000).toISOString().slice(0, 10) : '';
export const isResearchDate = (value: string) => !value || /^\d{4}-\d{2}-\d{2}$/.test(value) && researchDateText(Date.parse(value + 'T00:00:00Z') / 1000) === value;
export const inResearchDateRange = (seconds: number, from = '', to = '') => {
  const date = researchDateText(seconds);
  return Boolean(date) && (!from || date >= from) && (!to || date <= to);
};
