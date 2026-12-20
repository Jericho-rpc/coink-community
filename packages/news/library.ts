import { wireKey, type Story, type WireFeed } from './wire';
import { getScopedItem, setScopedItem } from '../../src/storage';

export const savedKey = 'news17.saved.v1';
export type Saved = Record<string, { feed: WireFeed; story: Story }>;
export type Marks = Record<string, number>;
const validKey = (key: string) => wireKey.test(key) || /^push-[\w.-]{1,180}$/.test(key);

export function loadLibrary() {
  const marks: Marks = {}, saved: Saved = {};
  try {
    for (const [key, bits] of Object.entries(JSON.parse(getScopedItem('news17') || '{}'))) {
      if (validKey(key) && typeof bits === 'number' && bits & 3) marks[key] = bits & 3;
    }
    const entries = JSON.parse(getScopedItem(savedKey) || '{}') as Saved;
    for (const [key, item] of Object.entries(entries)) {
      const s = item?.story;
      if (!validKey(key) || !['latest','important','equation'].includes(item?.feed) || s?.key !== key ||
        !Number.isFinite(new Date(s.time).getTime()) || typeof s.title !== 'string' || typeof s.source !== 'string' ||
        !Array.isArray(s.symbols) || !s.symbols.every(v => typeof v === 'string') ||
        ![s.summary,s.en,s.original,s.originalEn,s.summaryEn,s.url].every(v => v == null || typeof v === 'string')) continue;
      saved[key] = item;
      marks[key] = (marks[key] || 0) | 1;
    }
  } catch { /* Preserve readable flags when browser storage or a snapshot is unavailable. */ }
  return { marks, saved };
}

// Never evict a bookmark to make room for automatic read receipts.
export function persistMarks(marks: Marks) {
  const entries = Object.entries(marks);
  const keep = entries.filter(([,v]) => v & 1).concat(entries.filter(([,v]) => v === 2).slice(-3000));
  setScopedItem('news17', JSON.stringify(Object.fromEntries(keep)));
}

export function matches(s: Story, query: string) {
  const body = [s.title, s.en, s.summary, s.summaryEn, s.original, s.originalEn, s.source, ...s.symbols].join(' ').toLowerCase();
  return query.trim().toLowerCase().split(/\s+/).every(word => body.includes(word));
}

export function savedStories(feed: WireFeed, saved: Saved, marks: Marks, current: Story[]) {
  const stories = new Map<string, Story>();
  for (const { feed: source, story } of Object.values(saved)) {
    if (source === feed) stories.set(story.key,story);
  }
  for (const s of current) if (marks[s.key] & 1 && !saved[s.key]) stories.set(s.key,s);
  return [...stories.values()];
}
