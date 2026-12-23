import { sameEquationStory, compareStories, type HistoryResult, type WireSort, wireKey, type EventDetail, type Story, type WireFeed, type WireResult } from '../../shared/wire.ts';

const news = 'https://api.1ms.news/v1/';
const equation = 'https://api.eqn.news/public/v1/news';
const limit = 24;
export const maxSnapshotAge = 30 * 60_000;
const text = (v: unknown, max = Infinity) => typeof v === 'string' ? v.trim().slice(0,max) : '';
const numberId = (v: unknown) => typeof v === 'number' && Number.isSafeInteger(v) && v > 0 ? String(v) : '';
// 1ms returns UTC ISO timestamps on reports, but SQL UTC strings without a
// zone on event.first_at. Parsing the latter as server local time shifts it 8h.
function stamp(v:unknown) {
  const value=text(v,45);
  return Date.parse(/^\d{4}-\d\d-\d\d[ T]\d\d:\d\d:\d\d(?:\.\d+)?$/.test(value)?value.replace(' ','T')+'Z':value);
}
function link(value: unknown) {
  try {
    const u = new URL(text(value, 2048));
    if (['https:', 'http:'].includes(u.protocol) && !u.username && !u.password) return u.href;
  } catch { /* source without an original link */ }
  return '';
}
type Row = Record<string, unknown>;
const row = (v: unknown): Row => v && typeof v === 'object' && !Array.isArray(v) ? v as Row : {};
function equationSummary(ai:Row,lang:'zh'|'en') {
  const summary=row(ai.summary), points=summary.points;
  const lines=Array.isArray(points)?points.map(p=>text(row(p)[lang])).filter(Boolean).join('\n'):'';
  return text(lines)||text(summary[lang])||text(row(ai.overview)[lang])||(lang==='zh'?text(ai.summary):'');
}
function story(value: unknown, eq: boolean): Story | undefined {
  const item = row(value), event = row(item.event), eventId = numberId(event.id);
  const id = numberId(eq ? item.no : item.id), time = stamp(item.time);
  const title = eq ? text(item.zh) || text(item.en) : text(item.title) || text(event.title);
  if (!id || !title || !Number.isFinite(time)) return;
  const symbols = eq ? item.coins : item.symbols, ai = row(item.ai);
  return {
    key: eq ? `eq-${id}` : eventId ? `event-${eventId}` : `report-${id}`, id, time, title,
    en: eq ? text(item.en) : undefined,
    source: text(eq ? item.source : row(item.source).name, 120),
    sources: Number(numberId(event.sources)) || 1,
    summary: eq ? equationSummary(ai,'zh') : text(item.summary),
    summaryEn: eq ? equationSummary(ai,'en') || undefined : undefined,
    original: eq ? text(item.body) || text(row(item.body).zh) : text(item.original),
    originalEn: eq ? text(row(item.body).en) || undefined : undefined,
    url: (eq && link(item.source_url)) || link(item.url),
    symbols: Array.isArray(symbols) ? [...new Set(symbols.map(v=>text(v,40)).filter(Boolean))].slice(0,16) : [],
    ...(!eq && {
      sentiment: item.ai !== false && (item.sentiment === 'up' || item.sentiment === 'down' || item.sentiment === 'neutral') ? item.sentiment : undefined,
      category: text(item.category, 48), truncated: item.original_truncated === true,
      eventTitle: text(event.title, 360), whatsNew: text(event.whats_new, 600),
    }),
    importance: typeof item.importance === 'number' ? item.importance : undefined,
  };
}
function reports(rows: unknown, eq = false) {
  if (!Array.isArray(rows)) throw Error('Invalid feed');
  const found = new Map<string, Story>();
  for (const raw of rows) {
    const item = story(raw,eq);
    if (item) found.set(item.id, item);
  }
  if (rows.length && !found.size) throw Error('Invalid reports');
  return [...found.values()].sort((a,b)=>b.time-a.time || Number(b.id)-Number(a.id));
}
export function newsList(json:unknown, feed:WireFeed, now:number, sort:WireSort='importance', size = limit) {
  const eq = feed === 'equation', items = reports(row(json)[eq?'items':'data'],eq);
  const unique = new Map<string,Story>();
  for (const item of items) {
    if (feed === 'important' && ((item.importance ?? 0) < 2 || item.time < now-86400000 || item.time > now)) continue;
    const previous = unique.get(item.key);
    if (!previous) unique.set(item.key,item);
    else {
      const newest = item.time > previous.time ? item : previous;
      unique.set(item.key,{...newest,sources:Math.max(item.sources,previous.sources),importance:Math.max(item.importance??0,previous.importance??0)});
    }
  }
  const list = [...unique.values()];
  if (feed === 'important') list.sort(compareStories(sort));
  return list.slice(0,size);
}
function newsDetail(json:unknown,key:string):EventDetail {
  const [type,id] = key.split('-'), eq = type==='eq', grouped = type==='event';
  const data = row(eq ? json : row(json).data);
  if (numberId(eq ? data.no : data.id) !== id) throw Error('Unexpected item');
  const items = reports(grouped ? data.items : [data],eq).filter(r=>!grouped || r.key===key || r.key===`report-${r.id}`);
  if (!items.length) throw Error('No reports');
  const first = items[items.length-1];
  return { key, title: text(data.title) || items[0].title, first: stamp(data.first_at) || first.time,
    firstSource: text(data.first_source,120) || first.source, reports:items.map(r=>({...r,key})) };
}

type Entry = { data: unknown; checked: number; etag: string };
export class WireUnavailable extends Error {
  constructor(readonly retry = 30, readonly status = 503, readonly reason:'network'|'timeout'|'format'|'upstream'|'limited'|'missing'='upstream') { super('News unavailable'); }
}
async function readJson(response:Response) {
  const reader = response.body?.getReader();
  if (!reader) throw Error('No content');
  let size = 0, value = '';
  const decoder = new TextDecoder();
  for (;;) {
    const part = await reader.read();
    if (part.done) return JSON.parse(value+decoder.decode()) as unknown;
    if ((size += part.value.length) > 1_500_000) { await reader.cancel(); throw Error('Response too large'); }
    value += decoder.decode(part.value,{stream:true});
  }
}

/** Per-app bounded cache. Only list/search may use a key; anonymous details have a separate quota. */
export class WireService {
  // Short live window, not a durable archive. Keep report versions separate for historical cutoffs.
  private active=false;
  connected(on:boolean){this.active=on}
  private recent = new Map<string, Story>();
  ingest(rows: Story[]) {
    for (const s of rows) {
      if (s.key.startsWith('eq-')) for (const [key,old] of this.recent) {
        if (key.startsWith('push-') && sameEquationStory(old,s)) this.recent.delete(key);
      }
      const key = s.key.startsWith('report-') || s.key.startsWith('event-') ? 'one:'+s.id : s.key;
      this.recent.set(key,s);
    }
    while (this.recent.size>512) this.recent.delete(this.recent.keys().next().value!);
  }
  revise(key:string, sources?:number, title?:string) {
    for (const [id,s] of this.recent) if(s.key===key) this.recent.set(id,{...s,sources:sources??s.sources,eventTitle:title||s.eventTitle});
    this.cache.delete(news+'events/'+key.slice(6));
  }
  private combine(feed:WireFeed, rows:Story[], sort:WireSort, size:number) {
    const now=this.clock(), out=new Map<string,Story>();
    for(const item of [...rows,...this.recent.values()]) {
      if((feed==='equation') !== /^(eq|push)-/.test(item.key))continue;
      if(feed==='important' && ((item.importance??0)<2 || item.time<now-86400000 || item.time>now))continue;
      const prev=out.get(item.key);
      if(!prev || item.time>=prev.time)out.set(item.key,item);
    }
    return [...out.values()].sort(compareStories(feed==='important'?sort:'time')).slice(0,size);
  }
  async page(feed:WireFeed,sort:WireSort,before?:string):Promise<HistoryResult> {
    const eq=feed==='equation', important=feed==='important';
    const ranked=important && sort==='importance' && !before;
    const url=new URL(eq?equation:news+'news');
    const count=ranked?100:limit;
    url.searchParams.set('limit',String(count));
    if(important) { url.searchParams.set('hours','24');url.searchParams.set('importance','2'); }
    if(ranked) url.searchParams.set('sort','sources');
    if(before && before!=='rank:more') {
      if(eq) url.searchParams.set('before',before);
      else if(!important && /^older:[1-9][0-9]{0,15}$/.test(before))url.searchParams.set('before_id',before.slice(6));
      else if(before.startsWith('time:'))url.searchParams.set('cursor',before.slice(5));
      else throw new WireUnavailable(0,400);
    }
    const {data:page,...meta}=await this.request(url,!eq,json=>{
      const raw=row(json), rows=newsList(json,feed,this.clock(),sort,count);
      const cursor=text(raw.next_cursor,512);
      const boundary=numberId(raw.next_before_id) || rows.map(s=>s.id).sort((a,b)=>Number(a)-Number(b))[0];
      const next=eq ? cursor : ranked ? (rows.length===100?'rank:more':'') :
        cursor && !url.searchParams.has('before_id') ? 'time:'+cursor :
        !important && boundary && (!before?.startsWith('older:') || raw.has_more===true) ? 'older:'+boundary : '';
      return {rows,next:next||undefined};
    });
    const data=before?page.rows:this.combine(feed,page.rows,sort,count);
    return {...meta,next:page.next,data:important?data.filter(s=>s.time>=this.clock()-86400000):data};
  }
  private equationHead='';
  async equationChanges() {
    const rows:Story[]=[];
    let cursor='',done=false;
    for(let i=0;i<8;i++){
      const url=new URL(equation);url.searchParams.set('limit','50');
      if(cursor)url.searchParams.set('before',cursor);
      const result=await this.request(url,false,json=>({items:reports(row(json).items,true),next:text(row(json).next_cursor,512)}));
      if(result.stale)throw new WireUnavailable();
      const {items,next}=result.data;
      for(const s of items){
        if(s.key===this.equationHead){done=true;break}
        rows.push(s);
      }
      if(!this.equationHead || done || !next || cursor===next)break;
      cursor=next;
    }
    if(rows.length)this.equationHead=rows[0].key;
    return rows;
  }
  async catchUp(id:string) {
    const url=new URL(news+'news'); url.searchParams.set('since_id',id);url.searchParams.set('limit','200');
    return this.request(url,true,json=>reports(row(json).data),true);
  }
  private cache = new Map<string,Entry>();
  private inflight = new Map<string,Promise<WireResult<unknown>>>();
  private retryAt = new Map<string,number>();
  // Workers' native fetch needs its global receiver, not the WireService instance.
  constructor(private token = '', private http:typeof fetch = (input,init)=>globalThis.fetch(input,init), private clock = Date.now) {}
  async search(feed: WireFeed, query: string, sort: WireSort = 'importance', before?: string): Promise<HistoryResult> {
    // 1ms /v1/search has a 100-item ceiling but no cursor (unlike /v1/news).
    // Keep those results together so a changing first page cannot shift offsets.
    const eq = feed === 'equation', size = eq ? limit : 100;
    const url = new URL(eq ? equation : news + 'search');
    url.searchParams.set('limit', String(size));
    url.searchParams.set(eq ? 'query' : 'q', query);
    if (eq && before) url.searchParams.set('before', before);
    if (feed === 'important') {
      url.searchParams.set('hours', '24');
      url.searchParams.set('importance', '2');
    }
    const {data, ...meta} = await this.request(url, !eq, json => {
      const raw = row(json);
      const stories = newsList(raw, feed, this.clock(), 'time', size);
      const next = eq && typeof raw.next_cursor === 'string' ? raw.next_cursor : '';
      if (eq && raw.next_cursor != null && (!next || next.length > 512 || next === before)) throw Error('Invalid cursor');
      return {stories, next, capped: !eq && Array.isArray(raw.data) && raw.data.length >= size};
    });
    const now = this.clock(), start = now - (eq ? 30 : feed === 'important' ? 1 : 14) * 86400000;
    const stories = data.stories.filter(s => s.time >= start && s.time <= now);
    if (feed === 'important') stories.sort(compareStories(sort));
    return {...meta, data:stories, capped:data.capped, next:data.next || undefined};
  }
  async list(feed:WireFeed, query?:string, sort:WireSort='importance') {
    if (query) {
      const page = await this.search(feed, query, sort);
      return {checked:page.checked, stale:page.stale, data:page.data.slice(0,limit)};
    }
    const result=await this.page(feed,sort);
    return {data:result.data.slice(0,limit),checked:result.checked,stale:result.stale};
  }
  detail(key:string) {
    if (!wireKey.test(key)) throw new WireUnavailable(0,400);
    const [type,id] = key.split('-');
    const url = new URL(type==='eq' ? `${equation}/${id}` : news+(type==='event'?'events/':'news/')+id);
    return this.request(url,false,json=>newsDetail(json,key));
  }
  // The upstream timeline only supports backward pagination, not an arbitrary end time.
  // Never send the question, account context or an administrator search key here.
  async around(asset:string,from:number,to:number, incomplete?:()=>void){
    if(!/^[A-Z0-9]{1,20}$/.test(asset)||!Number.isSafeInteger(from)||from>=to)return [];
    const hours=Math.min(336,Math.ceil((this.clock()-from)/3600000)+24);
    if(hours<1||from<this.clock()-336*3600000){incomplete?.();return [];}
    if(from-86400000<this.clock()-336*3600000)incomplete?.();
    const items:Story[]=[];
    let cursor='';
    for(let page=0;page<3;page++){
      const url=new URL(news+'news');
      url.searchParams.set('symbol',asset);url.searchParams.set('limit',String(limit));url.searchParams.set('hours',String(hours));
      if(cursor)url.searchParams.set('cursor',cursor);
      const result=await this.request(url,true,json=>({rows:reports(row(json).data).slice(0,limit),next:text(row(json).next_cursor,512)}),!this.active && page===0).catch(()=>undefined);
      if(!result||result.stale){incomplete?.();break;}
      const {rows,next}=result.data;
      items.push(...rows.filter(r=>r.time>=from-86400000&&r.time<=to+3600000));
      if(!next||rows.length && rows.at(-1)!.time<=from-86400000)break;
      if(!rows.length||cursor===next||page===2){incomplete?.();break;}
      cursor=next;
    }
    // Include Equation as well as reports that arrived after the last REST cache fill.
    const eq=new URL(equation);
    eq.searchParams.set('coin',asset);
    eq.searchParams.set('limit','50');
    const seen=new Set<string>();
    for(let page=0;page<3;page++){
      const extra=await this.request(eq,false,json=>{
        const body=row(json), rawItems=body.items;
        return {
          rows:reports(rawItems,true),
          full:Array.isArray(rawItems) && rawItems.length>=50,
          hasCursor:Object.hasOwn(body,'next_cursor'),
          cursor:body.next_cursor,
        };
      },true).catch(()=>undefined);
      if(!extra || extra.stale){incomplete?.();break;}
      const {rows,full,hasCursor,cursor:raw}=extra.data;
      items.push(...rows);
      if(rows.length && rows.at(-1)!.time<=from-86400000)break;
      if(!hasCursor){
        if(full)incomplete?.();
        break;
      }
      if(raw===null || raw==='')break;
      const next=text(raw);
      if(!rows.length || !next || next.length>512 || seen.has(next) || page===2){
        incomplete?.();
        break;
      }
      seen.add(next);
      eq.searchParams.set('before',next);
    }
    const unique=new Map<string,Story>();
    for(const s of [...items,...this.recent.values()]) {
      if(s.time<from-86400000 || s.time>to+3600000)continue;
      if(!items.includes(s) && !s.symbols.some(v=>[asset,asset+'USDT'].includes(v.toUpperCase())))continue;
      if(s.key.startsWith('push-') && items.some(x=>sameEquationStory(s,x)))continue;
      unique.set(s.key+':'+s.id,s);
    }
    return [...unique.values()].sort(compareStories('time'));
  }
  private async request<T>(url:URL, keyed:boolean, parse:(input:unknown)=>T, refresh=false):Promise<WireResult<T>> {
    const key = url.href, cached = this.cache.get(key), now = this.clock();
    if (!refresh && cached && now-cached.checked < 29_000) return {data:cached.data as T,checked:cached.checked,stale:false};
    const pending = this.inflight.get(key);
    if (pending) return pending as Promise<WireResult<T>>;
    const auth = keyed && this.token.trim(), pool = url.host+(auth?':private':':public');
    const load = async () => {
      const ctl=new AbortController(), timer=setTimeout(()=>ctl.abort(),8000);
      let reading=false;
      try {
        const wait = (this.retryAt.get(pool)??0)-now;
        if (wait > 0 || this.inflight.size >= 12) throw new WireUnavailable(Math.max(1, Math.ceil(wait/1000)),503,'limited');
        const headers = new Headers({Accept:'application/json'});
        if (cached?.etag) headers.set('If-None-Match',cached.etag);
        if (auth) headers.set('Authorization','Bearer '+auth);
        // Workers supports manual/follow, not RequestRedirect.error. Never follow
        // external locations with the feed key. The only accepted 3xx is a cached 304.
        const res = await this.http(url.href,{headers,redirect:'manual',signal:ctl.signal});
        if (!res.ok && !(res.status===304 && cached)) {
          await res.body?.cancel();
          if ([429,503].includes(res.status)) {
            const raw = res.headers.get('retry-after') || '30';
            const seconds = /^\d+$/.test(raw) ? Number(raw) : Math.ceil((Date.parse(raw)-now)/1000);
            const delay = Math.max(1,Number.isFinite(seconds) ? seconds : 30);
            this.retryAt.set(pool,Math.max(this.retryAt.get(pool)??0,this.clock()+delay*1000));
            throw new WireUnavailable(delay,res.status,res.status===429?'limited':'upstream');
          }
          throw new WireUnavailable(30,res.status===404?404:503,res.status===404?'missing':'upstream');
        }
        reading=true;
        const data = res.status===304 ? cached!.data as T : parse(await readJson(res));
        const checked = this.clock();
        this.cache.delete(key);
        if (this.cache.size >= 128) this.cache.delete(this.cache.keys().next().value!);
        this.cache.set(key,{data,checked,etag:res.headers.get('etag') || (res.status===304 ? cached!.etag : '')});
        return {data,checked,stale:false};
      } catch (error) {
        if (cached && this.clock()-cached.checked <= maxSnapshotAge) return {data:cached.data as T,checked:cached.checked,stale:true};
        throw error instanceof WireUnavailable ? error : new WireUnavailable(30,503,ctl.signal.aborted?'timeout':reading?'format':'network');
      } finally { clearTimeout(timer); }
    };
    const task = load(); this.inflight.set(key,task);
    try { return await task; } finally { this.inflight.delete(key); }
  }
}
