import { z } from 'zod';
import type { NewsResult } from './news';

const text = z.string().refine(value => Boolean(value.trim()));
const timestamp = z.number().int().positive().max(8_640_000_000_000);
export const newsWebUrl = z.string().url().refine(value => {
  try { const url = new URL(value); return ['https:', 'http:'].includes(url.protocol) && !url.username && !url.password; }
  catch { return false; }
});
export const newsItemSchema = z.object({
  id: text, title: text, url: newsWebUrl, source: text, author: z.string().optional(),
  publishedAt: z.number().int().min(-8_640_000_000_000).max(8_640_000_000_000).nullable(),
  description: z.string(), image: newsWebUrl.optional(), categories: z.array(z.string()),
  capturedAt: timestamp.optional(),
  publication: z.object({ raw: text.nullable(), status: z.enum(['known', 'missing', 'invalid', 'future']) }).optional(),
  reading: z.object({ kind: z.enum(['title-only', 'rss-summary', 'rss-content']), availableCharacters: z.number().int().nonnegative(), retainedCharacters: z.number().int().nonnegative().max(1400), truncated: z.boolean(), linkedPageRead: z.literal(false), translated: z.literal(false) }).optional(),
});
export const newsFeedSchema = z.object({
  source: text, status: z.enum(['fresh', 'stale', 'unavailable']), checkedAt: timestamp, lastSuccessAt: timestamp.nullable(),
});
export const newsResponseShape = {
  items: z.array(newsItemSchema).max(100), updatedAt: timestamp, sources: z.array(text), warnings: z.array(text),
  feeds: z.array(newsFeedSchema).optional(),
};
export function consistentNews(data: NewsResult): boolean {
  if (data.updatedAt > Math.floor(Date.now() / 1000) + 60
    || new Set(data.items.map(item => item.id)).size !== data.items.length
    || new Set(data.items.map(item => item.url)).size !== data.items.length
    || new Set(data.sources).size !== data.sources.length) return false;
  if (data.items.some(item => {
    const { publication, reading, capturedAt } = item;
    if (capturedAt !== undefined && capturedAt > data.updatedAt) return true;
    if (publication) {
      const parsed = publication.raw === null ? NaN : Date.parse(publication.raw);
      if (item.publishedAt !== (Number.isFinite(parsed) ? Math.floor(parsed / 1000) : null)) return true;
      const status = item.publishedAt === null ? publication.raw === null ? 'missing' : 'invalid' : item.publishedAt > (capturedAt ?? data.updatedAt) ? 'future' : 'known';
      if (publication.status !== status) return true;
    }
    return reading && (reading.retainedCharacters !== item.description.length
      || reading.retainedCharacters > reading.availableCharacters
      || reading.truncated !== (reading.retainedCharacters < reading.availableCharacters)
      || (reading.kind === 'title-only') !== (reading.availableCharacters === 0));
  })) return false;
  if (!data.feeds) return data.items.every(item => data.sources.includes(item.source));
  const feeds = new Map(data.feeds.map(feed => [feed.source, feed]));
  return feeds.size === data.feeds.length
    && data.feeds.every(feed => feed.checkedAt <= data.updatedAt
      && (feed.status === 'unavailable' ? feed.lastSuccessAt === null : feed.lastSuccessAt !== null && feed.lastSuccessAt <= feed.checkedAt)
      && (feed.status === 'fresh') === data.sources.includes(feed.source))
    && data.sources.every(source => feeds.get(source)?.status === 'fresh')
    && data.items.every(item => { const feed = feeds.get(item.source); return feed && feed.status !== 'unavailable'
      && (item.capturedAt === undefined || item.capturedAt === feed.lastSuccessAt); });
}
const schema = z.object(newsResponseShape).refine(consistentNews);
export function readNewsResponse(value: unknown): NewsResult {
  const result = schema.safeParse(value);
  if (!result.success) throw new Error('资讯响应不完整，或来源、采集时间与文章不一致，请刷新重试。');
  return result.data;
}
