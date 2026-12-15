export type NewsItem = {
  id: string;
  title: string;
  url: string;
  source: string;
  author?: string;
  publishedAt: number | null;
  description: string;
  image?: string;
  categories: string[];
  /** Absent only on historical responses; never infer a new fetch from a check. */
  capturedAt?: number;
  publication?: { raw: string | null; status: 'known' | 'missing' | 'invalid' | 'future' };
  reading?: {
    kind: 'title-only' | 'rss-summary' | 'rss-content';
    availableCharacters: number;
    retainedCharacters: number;
    truncated: boolean;
    linkedPageRead: false;
    translated: false;
  };
};

export type NewsResult = {
  items: NewsItem[];
  /** Unix seconds at which the feeds were checked, including an empty result. */
  updatedAt: number;
  /** Names of feeds that returned valid RSS, even when a feed contained no items. */
  sources: string[];
  warnings: string[];
  /** Per-feed retrieval times distinguish retained articles from a new fetch. */
  feeds?: NewsFeedState[];
};

export type NewsFeedState = {
  source: string;
  status: 'fresh' | 'stale' | 'unavailable';
  checkedAt: number;
  lastSuccessAt: number | null;
};

export function newsSampleAt(news: NewsResult, items: NewsItem[] = news.items): number {
  const times = items.map(item => newsCapturedAt(news, item)).filter((time): time is number => time !== null);
  return times.length ? Math.min(...times) : news.updatedAt;
}

export function newsCapturedAt(news: NewsResult, item: NewsItem): number | null {
  return item.capturedAt ?? news.feeds?.find(feed => feed.source === item.source)?.lastSuccessAt ?? null;
}

export function newsPublicationStatus(item: NewsItem, checkedAt: number): 'known' | 'missing' | 'invalid' | 'future' {
  if (item.publishedAt === null) return item.publication?.status === 'invalid' ? 'invalid' : 'missing';
  return item.publication?.status === 'future' || item.publishedAt > (item.capturedAt ?? checkedAt) ? 'future' : 'known';
}

/** Known publication dates first; unknown/future dates cannot masquerade as latest news. */
export function sortNewsItems<T extends NewsItem>(items: readonly T[], checkedAt: number): T[] {
  const rank = (item: NewsItem) => ({ known: 0, missing: 1, invalid: 1, future: 2 })[newsPublicationStatus(item, checkedAt)];
  return [...items].sort((a, b) => rank(a) - rank(b) || (rank(a) === 0 ? b.publishedAt! - a.publishedAt! : 0));
}

export function newsReadingLabel(item: NewsItem): string {
  const reading = item.reading;
  if (!reading) return '历史条目未记录读取范围；仅可引用现存标题与摘要，不能认定已读全文';
  if (reading.kind === 'title-only') return '仅读到标题；未取得摘要；未读取链接全文；原文未翻译';
  return `${reading.kind === 'rss-content' ? 'RSS 源内正文' : 'RSS 摘要'}：保留 ${reading.retainedCharacters}/${reading.availableCharacters} 字符${reading.truncated ? '，已截断，省略部分未提供给 AI' : ''}；未读取链接全文；原文未翻译`;
}
