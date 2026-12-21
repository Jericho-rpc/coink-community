import { sameEquationStory, temporaryStoryKey, wireKey, type Story, type WireFeed } from './wire';
import { getScopedItem, setScopedItem } from '../../src/storage';

export const savedKey = 'news17.saved.v1';
export type Saved = Record<string, { feed: WireFeed; story: Story }>;
export type Marks = Record<string, number>;
type Library = {marks: Marks; saved: Saved};
// Older feeds used the first 40 characters of the headline verbatim, including
// spaces, newlines and non-ASCII characters. Preserve their snapshots on upgrade.
const validKey = (key: string) => wireKey.test(key) || /^push-(?:[\w.-]{1,180}|\d{1,16}-[\s\S]{1,40})$/.test(key);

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
      const target = key.startsWith('push-') ? temporaryStoryKey(s) : key;
      saved[target] = {...item, story:{...s,key:target}};
      marks[target] = (marks[target] || 0) | (marks[key] || 0) | 1;
      if (target !== key) delete marks[key];
    }
  } catch { /* Preserve readable flags when browser storage or a snapshot is unavailable. */ }
  return { marks, saved };
}

// Replace a saved live snapshot only when there is one unambiguous official
// match. Many stories can arrive during a single second; time alone is not an ID.
export function reconcileBookmarks(library: Library, stories: Story[]): Library {
  const official = stories.filter(s => s.key.startsWith('eq-') && wireKey.test(s.key));
  if (!official.length) return library;
  let next = library;
  for (const [key, item] of Object.entries(library.saved)) {
    if (item.feed !== 'equation' || !key.startsWith('push-')) continue;
    const matches = official.filter(s => sameEquationStory(item.story, s));
    if (matches.length !== 1) continue;
    const story = matches[0];
    if (next === library) next = {marks:{...library.marks}, saved:{...library.saved}};
    next.saved[story.key] = {feed:item.feed, story};
    next.marks[story.key] = (next.marks[story.key] || 0) | (next.marks[key] || 0) | 1;
    delete next.saved[key];
    delete next.marks[key];
  }
  return next;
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
