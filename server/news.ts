import { createHash } from 'node:crypto';
import { XMLParser, XMLValidator } from 'fast-xml-parser';
import type { NewsItem, NewsResult, NewsFeedState } from '../shared/news.ts';
import { sortNewsItems } from '../shared/news.ts';
import { responseText } from './http.ts';

export const NEWS_FEEDS = [
  { source: 'CoinDesk', url: 'https://www.coindesk.com/arc/outboundfeeds/rss/' },
  { source: 'Cointelegraph', url: 'https://cointelegraph.com/rss' },
] as const;
export const NEWS_TIMEOUT_MS = 8000;
export const NEWS_CACHE_MS = 5 * 60 * 1000;
const parser = new XMLParser({ ignoreAttributes: false, attributeNamePrefix: '@_', htmlEntities: true, trimValues: true });
const list = (value: unknown): unknown[] => value == null ? [] : Array.isArray(value) ? value : [value];
const record = (value: unknown): Record<string, unknown> => value !== null && typeof value === 'object' ? value as Record<string, unknown> : {};
function text(value: unknown): string {
  if (Array.isArray(value)) return text(value[0]);
  if (typeof value === 'string' || typeof value === 'number') return String(value);
  return value && typeof value === 'object' ? text(record(value)['#text'] ?? record(value)['__cdata']) : '';
}
function plain(value: unknown): string {
  return text(value).replace(/<script\b[^>]*>[\s\S]*?<\/script\s*>/gi, '').replace(/<style\b[^>]*>[\s\S]*?<\/style\s*>/gi, '').replace(/<[^>]*>/g, ' ').replace(/&nbsp;|&#160;/gi, ' ').replace(/&amp;/gi, '&').replace(/&quot;/gi, '"').replace(/&#39;|&apos;/gi, "'").replace(/&lt;/gi, '<').replace(/&gt;/gi, '>').replace(/\s+/g, ' ').trim();
}
function webUrl(value: unknown, base: string): string | undefined {
  try { const url = new URL(text(value), base); return ['http:', 'https:'].includes(url.protocol) && !url.username && !url.password && text(value).trim() ? url.href : undefined; } catch { return undefined; }
}
function canonicalUrl(value: unknown, base: string): string | undefined {
  const valid = webUrl(value, base); if (!valid) return;
  const url = new URL(valid); url.hash = '';
  for (const key of [...url.searchParams.keys()]) if (/^(utm_|fbclid$|gclid$)/i.test(key)) url.searchParams.delete(key);
  return url.href;
}
export function parseNewsFeed(xml: string, feed: { source: string; url: string }, capturedAt = Math.floor(Date.now() / 1000)): NewsItem[] {
  if (xml.length > 4_000_000 || XMLValidator.validate(xml) !== true) throw new Error('RSS 格式无效');
  const document = record(parser.parse(xml)), channel = record(record(document.rss).channel);
  if (!document.rss || !record(document.rss).channel) throw new Error('未返回 RSS 频道');
  return list(channel.item).flatMap(raw => {
    const item = record(raw), title = plain(item.title), link = text(item.link).trim(), guid = text(item.guid).trim();
    // An opaque RSS GUID is an identifier, not an article path.
    const permalink = link || (String(record(item.guid)['@_isPermaLink']).toLowerCase() !== 'false' && /^https?:\/\//i.test(guid) ? guid : '');
    const url = canonicalUrl(permalink, feed.url);
    if (!title || !url) return [];
    const rawDate = text(item.pubDate ?? item['dc:date']).trim(), timestamp = Date.parse(rawDate);
    const publishedAt = Number.isFinite(timestamp) ? Math.floor(timestamp / 1000) : null;
    const summary = plain(item.description), content = plain(item['content:encoded']);
    const supplied = summary || content, description = supplied.slice(0, 1400);
    const media = [...list(item['media:content']), ...list(item['media:thumbnail']), ...list(item.enclosure)].map(record);
    const embeddedImage = text(item['content:encoded'] ?? item.description).match(/<img\b[^>]*\bsrc=["']([^"']+)["']/i)?.[1];
    const image = media.map(value => webUrl(value['@_url'], feed.url)).find(Boolean) ?? webUrl(embeddedImage, feed.url);
    const author = plain(item['dc:creator'] ?? item.author);
    return [{ id: createHash('sha256').update(url).digest('hex').slice(0, 20), title, url, source: feed.source, ...(author ? { author } : {}), publishedAt, description,
      capturedAt, publication: { raw: rawDate || null, status: publishedAt === null ? rawDate ? 'invalid' : 'missing' : publishedAt > capturedAt ? 'future' : 'known' },
      reading: { kind: !supplied ? 'title-only' : summary ? 'rss-summary' : 'rss-content', availableCharacters: supplied.length, retainedCharacters: description.length, truncated: description.length < supplied.length, linkedPageRead: false, translated: false },
      ...(image ? { image } : {}), categories: [...new Set(list(item.category).map(plain).filter(Boolean))] }];
  });
}

/** Injectable dependencies keep normalization, failure and cache behavior testable without network. */
export function createNewsService(deps: { fetch?: typeof fetch; clock?: () => number } = {}) {
  const fetcher = deps.fetch ?? fetch, clock = deps.clock ?? Date.now;
  const saved = new Map<string, { items: NewsItem[]; fetchedAt: number; expires: number }>();
  let pending: Promise<NewsResult> | undefined;
  return async (): Promise<NewsResult> => {
    if (pending) return pending;
    pending = (async () => {
      const results = await Promise.allSettled(NEWS_FEEDS.map(async feed => {
        const previous = saved.get(feed.source);
        if (previous && previous.expires > clock()) return previous;
        const response = await fetcher(feed.url, { signal: AbortSignal.timeout(NEWS_TIMEOUT_MS), headers: { Accept: 'application/rss+xml, application/xml, text/xml', 'User-Agent': 'LocalMarketResearch/1.0' } });
        if (!response.ok) throw new Error(`HTTP ${response.status}`);
        const xml = await responseText(response, 4_000_000);
        const fetchedAt = Math.floor(clock() / 1000);
        const snapshot = { items: parseNewsFeed(xml, feed, fetchedAt), fetchedAt, expires: clock() + NEWS_CACHE_MS };
        saved.set(feed.source, snapshot);
        return snapshot;
      }));
      const sources: string[] = [], warnings: string[] = [], items: NewsItem[] = [], feeds: NewsFeedState[] = [], seenUrls = new Set<string>();
      const checkedAt = Math.floor(clock() / 1000);
      for (const [index, result] of results.entries()) {
        const source = NEWS_FEEDS[index].source, snapshot = result.status === 'fulfilled' ? result.value : saved.get(source);
        if (result.status === 'rejected') {
          warnings.push(`${source} 新闻源暂不可用${snapshot ? '，保留上次成功获取的文章；其采集时间未更新。' : '，尚无可保留文章。'}`);
          feeds.push({ source, status: snapshot ? 'stale' : 'unavailable', checkedAt, lastSuccessAt: snapshot?.fetchedAt ?? null });
        } else {
          sources.push(source);
          feeds.push({ source, status: 'fresh', checkedAt: result.value.fetchedAt, lastSuccessAt: result.value.fetchedAt });
        }
        for (const item of snapshot?.items ?? []) {
          if (seenUrls.has(item.url)) continue;
          seenUrls.add(item.url); items.push(item);
        }
      }
      if (!items.length) warnings.push('当前没有可用新闻，未生成替代文章。');
      // Failed feeds are never cached as successful: a refresh can retry them
      // immediately while successful feeds retain their own five-minute cache.
      return { items: sortNewsItems(items, checkedAt).slice(0, 100), sources, warnings, feeds, updatedAt: Math.max(...feeds.map(feed => feed.checkedAt)) };
    })();
    try { return await pending; } finally { pending = undefined; }
  };
}

export const getNews = createNewsService();
