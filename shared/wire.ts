export type WireFeed = 'latest' | 'important' | 'equation';
// IDs from different endpoints are not interchangeable, even when their numbers match.
export const wireKey = /^(?:event|report|eq)-[1-9]\d{0,15}$/;
export type Story = {
  key: string; id: string; title: string; en?: string; time: number; summary: string; summaryEn?: string;
  original: string; originalEn?: string; source: string; url: string; symbols: string[]; sources: number; importance?: number;
};
export type EventDetail = { key: string; title: string; first: number; firstSource: string; reports: Story[] };
export type WireResult<T> = { data: T; checked: number; stale: boolean; archived?: boolean };
export type NewsArticle = { id: string; title: string; text: string; updated: number; references: {key:string; title:string}[] };
export const storyPath = (key: string) => `/?view=news&event=${encodeURIComponent(key)}`;
export const articlePath = (id: string) => `/?view=news&article=${encodeURIComponent(id)}`;
export function referenceKey(input: string, origin: string) {
  try {
    const url = new URL(input, origin);
    if (url.username || url.password) return;
    const key = url.searchParams.get('event') || '';
    if (url.origin === origin && url.pathname === '/' && url.searchParams.get('view') === 'news' && wireKey.test(key)) return key;
    if (!['https://1ms.news','https://www.1ms.news','https://api.1ms.news'].includes(url.origin)) return;
    const match = /^\/(?:v1\/)?(events|news)\/([1-9]\d{0,15})\/?$/.exec(url.pathname);
    if (match) return (match[1] === 'events' ? 'event-' : 'report-') + match[2];
  } catch { /* not a supported link */ }
}
export const citation = /\[\[(event|report|eq)-([1-9]\d{0,15})\]\]/g;
export const citedKeys = (text: string) => [...new Set(Array.from(text.matchAll(citation), m => `${m[1]}-${m[2]}`))];

export type WireSort = 'importance' | 'time';
export const compareStories = (sort: WireSort) => (a: Story, b: Story) =>
  (sort === 'importance' ? (b.importance ?? 0) - (a.importance ?? 0) || b.sources - a.sources : 0)
  || b.time - a.time || a.key.localeCompare(b.key);
