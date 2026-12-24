import type { Story } from './wire.ts';
import type { DeskFeed } from './desk.ts';
import { newsList } from './service.ts';

export type DeskSource = { feed: DeskFeed; data: Story[]; checked: number; complete: boolean; from: number; failed: boolean };
const HOUR = 3_600_000, FRESH_MS = 29_000, MAX_PAGES = 8, MAX_BYTES = 1_500_000, DEADLINE_MS = 20_000;
const FEEDS = {
  latest: { url: 'https://api.1ms.news/v1/news', size: 100 },
  equation: { url: 'https://api.eqn.news/public/v1/news', size: 50 },
} as const;
type Cursor = { name: 'cursor' | 'before' | 'before_id'; value: string };

/** Where the next page starts. `end` needs the provider to say so: a missing cursor alone, or a short page, does not. */
export function nextPage(feed: DeskFeed, json: { next_cursor?: unknown; next_before_id?: unknown; has_more?: unknown }, ids: number[], size: number): { next?: Cursor; end: boolean } {
  if (json.has_more === false) return { end: true };
  if (typeof json.next_cursor === 'string' && json.next_cursor && json.next_cursor.length <= 512)
    return { next: { name: feed === 'equation' ? 'before' : 'cursor', value: json.next_cursor }, end: false };
  const stated = Number(json.next_before_id), id = Number.isSafeInteger(stated) && stated > 0 ? stated : json.has_more === true && ids.length ? Math.min(...ids) : 0;
  if (feed === 'latest' && id) return { next: { name: 'before_id', value: String(id) }, end: false };
  // Without any paging fields only a page below the limit can be the last one.
  return { end: json.has_more === undefined && !json.next_cursor && ids.length < size };
}

/** A shared, bounded 24h snapshot of one public feed. The first read pages back; later reads fetch only
 * until they meet what is already held. Tabs and filters trim it locally and add no upstream requests. */
export class DeskWindow {
  private held = new Map<string, Story>();
  // Continuity is judged on raw report ids: a story key can reappear on page one with a newer report.
  private ids = new Set<number>();
  private checked = 0;
  private attempted = 0;
  private retryAt = 0;
  private complete = false;
  private failed = false;
  private pending?: Promise<void>;
  constructor(private feed: DeskFeed, private http: typeof fetch = (i, o) => globalThis.fetch(i, o), private clock = Date.now, private hours = 24) {}

  async read(): Promise<DeskSource> {
    const now = this.clock();
    if (now - this.attempted >= FRESH_MS && now >= this.retryAt) this.pending ??= this.refresh().finally(() => { this.pending = undefined; });
    await this.pending;
    const start = this.clock() - this.hours * HOUR;
    for (const [key, s] of this.held) if (s.time < start) this.held.delete(key);
    const data = [...this.held.values()].sort((a, b) => b.time - a.time || a.key.localeCompare(b.key));
    return { feed: this.feed, data, checked: this.checked, complete: this.complete, failed: this.failed, from: this.complete ? start : data.at(-1)?.time ?? this.clock() };
  }

  private async refresh() {
    this.attempted = this.clock();
    const start = this.attempted - this.hours * HOUR, fetched: Story[] = [], ids: number[] = [], deadline = AbortSignal.timeout(DEADLINE_MS);
    let cursor: Cursor | undefined, joined = false;
    const visited = new Set<string>();
    try {
      for (let i = 0; i < MAX_PAGES && !joined; i++) {
        const { rows, next, end, raw } = await this.page(cursor, deadline);
        fetched.push(...rows); ids.push(...raw);
        const last = rows.at(-1);
        joined = end || !!last && last.time < start || this.complete && raw.some(id => this.ids.has(id));
        // No way on, or a cursor already used: stop without claiming the window is covered.
        if (!next || visited.has(next.name + next.value)) break;
        visited.add(next.name + next.value);
        cursor = next;
      }
      this.failed = false;
    } catch { this.failed = true; }
    // A partial refresh that did not reach the held reports leaves a gap: say so rather than hide it.
    if (fetched.length) { this.checked = this.attempted; this.complete = joined; this.ids = new Set([...ids, ...this.ids].slice(0, 2000)); }
    for (const s of fetched) { const old = this.held.get(s.key); if (s.time >= start && (!old || s.time >= old.time)) this.held.set(s.key, s); }
  }

  private async page(cursor: Cursor | undefined, deadline: AbortSignal) {
    const { url: base, size } = FEEDS[this.feed], url = new URL(base);
    url.searchParams.set('limit', String(size));
    if (cursor) url.searchParams.set(cursor.name, cursor.value);
    const res = await this.http(url.href, { headers: { Accept: 'application/json' }, redirect: 'manual', signal: AbortSignal.any([deadline, AbortSignal.timeout(8000)]) });
    if (!res.ok) {
      await res.body?.cancel();
      if (res.status === 429 || res.status === 503) {
        const wait = Number(res.headers.get('retry-after'));
        this.retryAt = this.clock() + Math.min(3600, Number.isFinite(wait) && wait > 0 ? wait : 30) * 1000;
      }
      throw Error('HTTP ' + res.status);
    }
    const body = await res.text();
    if (body.length > MAX_BYTES) throw Error('Response too large');
    const json = JSON.parse(body) as { next_cursor?: unknown; next_before_id?: unknown; has_more?: unknown; data?: unknown; items?: unknown };
    const list = this.feed === 'equation' ? json.items : json.data;
    const raw = (Array.isArray(list) ? list : []).map(r => Number(this.feed === 'equation' ? r?.no : r?.id)).filter(Number.isSafeInteger);
    return { rows: newsList(json, this.feed, this.clock(), 'time', size), raw, ...nextPage(this.feed, json, raw, size) };
  }
}
