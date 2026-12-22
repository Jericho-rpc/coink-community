import { xHandle, type XAccount, type XKind, type XMedia, type XPost, type XQuote, type XResult } from './x-wire.ts';

// FxEmbed's public instance. Only validated screen names and numeric ids reach the path.
const upstream = 'https://api.fxtwitter.com';
// FxEmbed requires callers to identify their application. Worker fetch has no default User-Agent.
const userAgent = 'CoinK (+https://coink.si)';
const ttl = 25_000;              // just under the 30s poll and FxEmbed's own 30s timeline cache
const idTtl = 86_400_000;
const staleAfter = 1_800_000;    // same bound as WireService.maxSnapshotAge
const parallel = 3, keep = 40, listed = 120, tracked = 200;
const unresolvableAfter = 6, unresolvableWait = 30 * 60_000;
const deadline = 8000;

type Row = Record<string, unknown>;
const row = (v: unknown): Row => v && typeof v === 'object' && !Array.isArray(v) ? v as Row : {};
const text = (v: unknown, max = Infinity) => typeof v === 'string' ? v.trim().slice(0, max) : '';
const count = (v: unknown) => typeof v === 'number' && Number.isFinite(v) && v >= 0 ? v : 0;
const digits = (v: unknown) => typeof v === 'string' && /^[1-9]\d{0,24}$/.test(v) ? v : '';

function twimg(value: unknown, size?: 'medium') {
  try {
    const url = new URL(text(value, 2048));
    if (url.protocol !== 'https:' || url.username || url.password || !/(?:^|\.)twimg\.com$/.test(url.hostname)) return '';
    if (size && url.hostname === 'pbs.twimg.com' && url.searchParams.has('name')) url.searchParams.set('name', size);
    return url.href;
  } catch { return ''; }
}
const statusUrl = (handle: string, id: string) => `https://x.com/${handle}/status/${id}`;

function media(value: unknown): XMedia[] {
  const found: XMedia[] = [], all = row(value);
  for (const item of Array.isArray(all.photos) ? all.photos : []) {
    const url = twimg(row(item).url, 'medium');
    if (url) found.push({ kind: 'photo', url, thumb: url });
  }
  for (const item of Array.isArray(all.videos) ? all.videos : []) {
    const thumb = twimg(row(item).thumbnail_url, 'medium');
    if (thumb) found.push({ kind: 'video', url: thumb, thumb });
  }
  return found.slice(0, 4);
}
function quote(value: unknown): XQuote | undefined {
  const q = row(value), author = row(q.author), id = digits(q.id), handle = text(author.screen_name, 15);
  if (!id || !xHandle.test(handle) || !text(q.text)) return;
  return { id, url: statusUrl(handle, id), text: text(q.text, 600), handle, name: text(author.name, 80) };
}
/** Keeps only what the column renders. Nothing from upstream is trusted as markup or as a link. */
export function xPost(value: unknown, account: string): XPost | undefined {
  const s = row(value), author = row(s.author), id = digits(s.id), handle = text(author.screen_name, 15);
  const seconds = typeof s.created_timestamp === 'number' ? s.created_timestamp : NaN;
  if (!id || !xHandle.test(handle) || !(seconds > 0) || !Number.isFinite(seconds)) return;
  const body = text(s.text, 4000);
  return {
    id, url: statusUrl(handle, id), text: body, time: Math.round(seconds * 1000), account,
    author: { handle, name: text(author.name, 80), avatar: twimg(author.avatar_url) },
    media: media(s.media), quote: quote(s.quote),
    isReply: !!s.replying_to, isRepost: !!s.reposted_by,
    metrics: { replies: count(s.replies), reposts: count(s.reposts), likes: count(s.likes), views: count(s.views) },
  };
}

/** `ms` is the round trip of this request, 0 when no response arrived (timeout, network error). */
type Call = { kind: XKind; status: number; body: Row; retry: number; ms: number };
async function readJson(response: Response) {
  const reader = response.body?.getReader();
  if (!reader) throw Error('No content');
  let size = 0, value = '';
  const decoder = new TextDecoder();
  for (;;) {
    const part = await reader.read();
    if (part.done) return JSON.parse(value + decoder.decode()) as unknown;
    if ((size += part.value.length) > 1_500_000) { await reader.cancel(); throw Error('Response too large'); }
    value += decoder.decode(part.value, { stream: true });
  }
}
/** HTTP 200 can wrap a failure, so the body's own code decides. */
export function classify(status: number, body: Row): XKind {
  if (status === 204) return 'none';
  const code = status === 200 ? Number(body.code) : status;
  if (code === 200) return 'ok';
  if (code === 404) return 'not_found';
  if (code === 429) return 'limited';
  return 'upstream';
}
export const backoff = (fails: number, jitter = Math.random()) =>
  Math.min(600_000, 20_000 * 2 ** Math.max(0, fails - 1)) * (0.8 + 0.4 * jitter);
// Alternating the upstream timeline source on consecutive failures rescued stalled accounts in testing.
export const withReplies = (fails: number) => !(fails > 0 && fails % 2 === 1);

type State = {
  handle: string; id: string; idAt: number; name: string; avatar: string;
  fails: number; resolveFails: number; nextAt: number; fetchedAt: number; lastOk: number; kind: XKind;
  newestSec: number; baseline: boolean; lastPostAt: number; touched: number;
  /** Round trip of the most recent request that got a response, and when it finished. */
  rtt: number | null; rttAt: number;
  posts: Map<string, XPost>; job?: Promise<void>;
};

/** Per-process monitor of public X timelines. Request-driven like WireService: no background timers. */
export class XService {
  private accounts = new Map<string, State>();
  private active = 0;
  private waiting: (() => void)[] = [];
  constructor(
    private http: typeof fetch = (input, init) => globalThis.fetch(input, init),
    private clock = Date.now,
    private base = upstream,
  ) {}

  async poll(handles: string[]): Promise<XResult> {
    const states = handles.map(h => this.state(h));
    let timer: ReturnType<typeof setTimeout> | undefined;
    await Promise.race([
      Promise.allSettled(states.map(s => this.refresh(s))),
      new Promise(done => { timer = setTimeout(done, deadline); }),
    ]);
    clearTimeout(timer);
    const now = this.clock();
    const live = states.filter(s => s.lastOk && now - s.lastOk <= staleAfter);
    const data = live.flatMap(s => [...s.posts.values()]).sort((a, b) => b.time - a.time || b.id.localeCompare(a.id)).slice(0, listed);
    const accounts = states.map(s => this.summary(s));
    return {
      data, accounts,
      checked: Math.max(0, ...states.map(s => s.lastOk)),
      stale: states.some(s => s.fails > 0 && s.posts.size > 0 && !this.blocked(s)),
    };
  }

  private blocked = (s: State) => s.resolveFails >= unresolvableAfter;
  private summary(s: State): XAccount {
    return {
      handle: s.handle, name: s.name, avatar: s.avatar, ok: s.fails === 0 && s.lastOk > 0, kind: s.kind,
      checked: s.lastOk, lastPostAt: s.lastPostAt, unresolvable: this.blocked(s), rtt: s.rtt, rttAt: s.rttAt,
      retryAt: s.nextAt > this.clock() ? s.nextAt : 0,
    };
  }
  private state(handle: string) {
    const key = handle.toLowerCase();
    let s = this.accounts.get(key);
    if (!s) {
      if (this.accounts.size >= tracked) {
        const idle = [...this.accounts.values()].filter(v => !v.job).sort((a, b) => a.touched - b.touched)[0];
        if (idle) this.accounts.delete(idle.handle);
      }
      s = { handle: key, id: '', idAt: 0, name: '', avatar: '', fails: 0, resolveFails: 0, nextAt: 0, fetchedAt: 0, lastOk: 0,
        kind: 'pending', newestSec: 0, baseline: false, lastPostAt: 0, touched: 0, rtt: null, rttAt: 0, posts: new Map() };
      this.accounts.set(key, s);
    }
    s.touched = this.clock();
    return s;
  }
  private refresh(s: State) {
    const now = this.clock();
    if (now < s.nextAt || (s.fetchedAt && now - s.fetchedAt < ttl)) return s.job;
    return s.job ??= this.slot(() => this.step(s)).finally(() => { s.job = undefined; });
  }
  private async slot<T>(work: () => Promise<T>) {
    // A finished job hands its slot straight to the next waiter, so the limit is never exceeded.
    if (this.active >= parallel) await new Promise<void>(go => this.waiting.push(go));
    else this.active++;
    try { return await work(); }
    finally {
      const next = this.waiting.shift();
      if (next) next(); else this.active--;
    }
  }
  private async call(path: string): Promise<Call> {
    const ctl = new AbortController(), timer = setTimeout(() => ctl.abort(), 8000), began = this.clock();
    // Includes reading the body, so it is what the caller actually waited for.
    const took = () => Math.max(0, this.clock() - began);
    try {
      // A plain GET: Cache-Control, Pragma or lang would bypass or split the upstream cache.
      const res = await this.http(this.base + path, { headers: { Accept: 'application/json', 'User-Agent': userAgent }, redirect: 'manual', signal: ctl.signal });
      if (res.status === 204) { await res.body?.cancel(); return { kind: 'none', status: 204, body: {}, retry: 0, ms: took() }; }
      const raw = res.headers.get('retry-after') ?? '', retry = /^\d+$/.test(raw) ? Number(raw) * 1000 : 0;
      let body: Row = {};
      try { body = row(await readJson(res)); }
      catch {
        await res.body?.cancel().catch(() => undefined);
        return { kind: res.ok ? 'format' : classify(res.status, {}), status: res.status, body, retry, ms: took() };
      }
      return { kind: classify(res.status, body), status: res.status, body, retry, ms: took() };
    } catch {
      return { kind: ctl.signal.aborted ? 'timeout' : 'network', status: 0, body: {}, retry: 0, ms: 0 };
    } finally { clearTimeout(timer); }
  }
  private timed(s: State, call: Call) {
    if (call.status > 0) { s.rtt = Math.round(call.ms); s.rttAt = this.clock(); }
    return call;
  }
  private fail(s: State, kind: XKind, retry = 0) {
    s.fails++; s.kind = kind;
    s.nextAt = this.clock() + (this.blocked(s) ? unresolvableWait : Math.max(retry, backoff(s.fails)));
  }
  private async step(s: State) {
    const now = this.clock();
    if (s.fails > 0 && s.fails % 5 === 0) s.id = '';   // the id itself may be stale; look the account up again
    if (!s.id || now - s.idAt > idTtl) {
      const found = this.timed(s, await this.call('/2/profile/' + encodeURIComponent(s.handle)));
      const user = row(found.body.user), id = digits(user.id);
      // Reject a response that describes another account.
      if (found.kind !== 'ok' || !id || text(user.screen_name, 15).toLowerCase() !== s.handle) {
        if (found.kind === 'not_found') s.resolveFails++;
        return this.fail(s, found.kind === 'ok' ? 'format' : found.kind, found.retry);
      }
      Object.assign(s, { id, idAt: now, resolveFails: 0, name: text(user.name, 80), avatar: twimg(user.avatar_url) });
    }
    const query = new URLSearchParams({ count: '20' });
    if (withReplies(s.fails)) query.set('with_replies', 'true');
    if (s.baseline && s.newestSec) query.set('since', String(s.newestSec));
    const got = this.timed(s, await this.call(`/2/profile/id:${s.id}/statuses?${query}`));
    if (got.kind === 'none' || got.kind === 'ok') {
      const results = got.kind === 'ok' && Array.isArray(got.body.results) ? got.body.results : [];
      if (got.kind === 'ok' && !Array.isArray(got.body.results)) return this.fail(s, 'format');
      this.accept(s, results, now);
      Object.assign(s, { fails: 0, resolveFails: 0, nextAt: 0, fetchedAt: this.clock(), kind: got.kind });
      return;
    }
    this.fail(s, got.kind, got.retry);
  }
  private accept(s: State, results: unknown[], now: number) {
    for (const p of results.map(r => xPost(r, s.handle)).filter((v): v is XPost => !!v)) {
      s.posts.set(p.id, p);   // a full page also refreshes counters and edited text
      if (!p.isRepost) s.lastPostAt = Math.max(s.lastPostAt, p.time);
      s.newestSec = Math.max(s.newestSec, Math.min(Math.floor(p.time / 1000), Math.floor(now / 1000) + 60));
    }
    if (s.posts.size > keep) {
      for (const p of [...s.posts.values()].sort((a, b) => b.time - a.time).slice(keep)) s.posts.delete(p.id);
    }
    s.baseline = true;
    s.lastOk = this.clock();
  }
}
