import './news-tags.css';
import {useNewsUpdates} from '@coink/edition';
import { useCallback, useEffect, useRef, useState } from 'react';
import { Bookmark, Copy, Crosshair, Pause, Play, Sparkles } from 'lucide-react';
import { EventView, useWire, storyText } from '../../src/ui/terminal/MarketNews';
import type { Story, WireFeed } from '../../shared/wire';
import { storyPath, compareStories, sameEquationStory, wireKey, type WireSort } from '../../shared/wire';
import { useText, useLanguage } from '../../src/language';
import { getScopedItem, setScopedItem, scopedStorageKey } from '../../src/storage';
import { loadLibrary, matches, persistMarks, reconcileBookmarks, savedKey, savedStories, type Saved } from './library';
import {useHistory} from './useHistory';
import XMonitor from './XMonitor';
import {NewsDesk} from './NewsDesk';
import type {Market} from './reaction';
const feeds: WireFeed[] = ['latest', 'important', 'equation'];
export type NewsWindowSummary = { label: string; text: string };
type Controls = { minimized?: boolean; toast: (message:string, kind:'success') => void; active: boolean; analyze: (s: string) => void; locate: (t: number, pair?:string, market?:Market) => void };
export default function Feeds17(props: Controls & { onSummary?: (summary: NewsWindowSummary) => void }) {
  const t = useText(),
    [query, search] = useState(''),
    [only, filter] = useState(false),
    [{marks,saved}, set] = useState(loadLibrary),
    [storageError, warn] = useState(false),
    [story, openStory] = useState(''),
    [version, retry] = useState(0),
    [tab, choose] = useState(0),
    [single, one] = useState(false),
    [desk, setDesk] = useState(() => { try { return getScopedItem('news.view') !== 'feeds'; } catch { return true; } });
  const view = (next: boolean) => { setDesk(next); try { setScopedItem('news.view', next ? 'desk' : 'feeds'); } catch { /* storage restricted */ } };
  const names = [t('实时快讯', 'Latest'), t('重要快讯', 'Important'), t('方程式新闻', 'Equation News'), t('推特监控', 'X Monitor')];
  const [briefs, setBriefs] = useState<Partial<Record<WireFeed | 'x', string>>>({});
  const reportLatest = useCallback((feed: WireFeed | 'x', text: string) => {
    setBriefs(old => (old[feed] ?? '') === text ? old : { ...old, [feed]: text });
  }, []);
  const [deskText, setDeskText] = useState('');
  const reportX = useCallback((text: string) => reportLatest('x', text), [reportLatest]);
  const selected: WireFeed | 'x' = tab === feeds.length ? 'x' : feeds[tab];
  const selectedLabel = names[tab], selectedText = briefs[selected] ?? '';
  const onSummary = props.onSummary;
  useEffect(() => { onSummary?.(desk ? { label: t('要点', 'Key news'), text: deskText } : { label: selectedLabel, text: selectedText }); }, [onSummary, selectedLabel, selectedText, desk, deskText]);
  const trigger = useRef<HTMLButtonElement | null>(null);
  const reader = useRef<HTMLDivElement>(null);
  const back = useCallback(() => {
    openStory('');
    requestAnimationFrame(() => trigger.current?.focus({ preventScroll: true }));
  }, []);
  useEffect(() => {
    if (!story || !props.active) return;
    reader.current?.querySelector<HTMLButtonElement>('.wire-back')?.focus({ preventScroll: true });
    const dismiss = (e: KeyboardEvent) => {
      if (
        e.key !== 'Escape' ||
        e.defaultPrevented ||
        e.repeat ||
        document.querySelector('[aria-modal=true],details[name=desk17][open]')
      )
        return;
      if (!reader.current?.getClientRects().length) return;
      const expanded = reader.current.querySelector<HTMLDetailsElement>('details[open]');
      if (expanded) expanded.open = false;
      else back();
      e.preventDefault();
      e.stopImmediatePropagation();
    };
    document.addEventListener('keydown', dismiss);
    return () => document.removeEventListener('keydown', dismiss);
  }, [story, props.active, back]);
  const mark = useCallback((k: string) => {
    set(old => old.marks[k] & 2 ? old : {...old, marks:{...old.marks,[k]:(old.marks[k] || 0) | 2}});
  }, []);
  function bookmark(key:string, item?:Saved[string]) {
    const next = {...saved};
    const flags = {...marks};
    if (flags[key] & 1) { delete next[key]; flags[key] &= 2; }
    else if (item) { next[key] = item; flags[key] = (flags[key] || 0) | 1; }
    try {
      setScopedItem(savedKey, JSON.stringify(next));
      set({saved:next,marks:flags});
      warn(false);
    } catch { warn(true); }
  }
  const adopt = useCallback((stories: Story[]) => {
    if (!Object.keys(saved).some(key => key.startsWith('push-'))) return;
    const current = {saved, marks};
    const updated = reconcileBookmarks(current, stories);
    if (updated === current) return;
    try {
      setScopedItem(savedKey, JSON.stringify(updated.saved));
      set(updated);
    } catch { warn(true); }
  }, [marks,saved]);
  useEffect(() => {
    try { persistMarks(marks); } catch { warn(true); }
  }, [marks]);
  useEffect(()=>{
    function sync(e:StorageEvent) {
      if (e.key===null || e.key===scopedStorageKey(savedKey)) set(loadLibrary());
    }
    window.addEventListener('storage',sync);
    return ()=>window.removeEventListener('storage',sync);
  },[]);
  return (
    <div className={'n17' + (single ? ' single' : '')} data-reading={!!story}>
      <div className="line17">
        <button className="desk18-view" aria-pressed={desk} onClick={() => view(true)}>{t('要点', 'Key news')}</button>
        <button className="desk18-view" aria-pressed={!desk} onClick={() => view(false)}>{t('分栏快讯', 'Feeds')}</button>
        <input
          type="search"
          maxLength={80}
          title={only?t('搜索已收藏的报道','Search saved stories'):t('历史搜索：1ms 近 14 天、重要快讯 24 小时、方程式近 30 天','Search: 1ms 14 days, important 24 hours, Equation 30 days')}
          aria-label={t('搜索币种、关键词', 'Symbol or keyword')}
          placeholder={t('搜索币种、关键词', 'Symbol or keyword')}
          value={query}
          onChange={(e) => search(e.target.value)}
        />
        {!desk && <button aria-pressed={only} onClick={() => filter(!only)}>
          <Bookmark size={14} />
          {t('收藏', 'Saved')}
        </button>}
        {!desk && <button className="d17-wide" onClick={() => one(!single)}>
          {single ? t('多列', 'Multi-column') : t('单列', 'Single column')}
        </button>}
        {storageError && <small role="alert">{t('无法保存，请检查浏览器存储空间','Could not save. Check browser storage.')}</small>}
      </div>
      {desk && <div className="desk18-host" inert={!!story}><NewsDesk onLatest={setDeskText} active={props.active && (props.minimized || !story)} query={query} analyze={props.analyze} locate={props.locate}
        readStory={(key, button) => { trigger.current = button; openStory(key); mark(key); }}/></div>}
      <div className="line17 n17tabs" hidden={desk}>
        {names.map((n, i) => (
          <button key={n} aria-pressed={tab === i} onClick={() => choose(i)}>
            {n}
          </button>
        ))}
      </div>
      <div className="n17grid" hidden={desk} inert={!!story}>
        {feeds.map((id, i) => (
          <Column
            key={id}
            {...props}
            active={props.active && !desk && (props.minimized ? selected === id : !story)}
            onLatest={reportLatest}
            readStory={(key, button) => {
              trigger.current = button;
              openStory(key);
              mark(key);
            }}
            {...{ query, marks, saved, only, mark, bookmark, adopt, id }}
            visible={tab === i}
            label={names[i]}
          />
        ))}
        <XMonitor
          active={props.active && !desk && (props.minimized ? selected === 'x' : !story)}
          onLatest={reportX}
          visible={tab === feeds.length}
          label={names[feeds.length]}
          analyze={props.analyze}
          locate={props.locate}
          query={query}
          only={only}
        />
      </div>
      {story && props.active && !props.minimized && (
        <div className="reader3" ref={reader}>
          <EventView
            key={story}
            id={story}
            saved={saved[story]?.story}
            onLinkCopied={() => props.toast(t('已复制','Copied'),'success')}
            admin={false}
            version={version}
            retry={() => retry((v) => v + 1)}
            back={back}
            locate={props.locate}
          />
        </div>
      )}
    </div>
  );
}
function Column({
  active,
  minimized,
  onLatest,
  query,
  marks,
  saved,
  bookmark,
  adopt,
  only,
  mark,
  id,
  label,
  visible,
  analyze,
  toast,
  locate,
  readStory,
}: Controls & {
  onLatest: (feed: WireFeed, text: string) => void;
  readStory: (key: string, button: HTMLButtonElement) => void;
  query: string;
  marks: Record<string, number>;
  only: boolean;
  mark: (k: string) => void;
  saved: Saved;
  bookmark: (key:string, item?:Saved[string])=>void;
  adopt: (stories:Story[])=>void;
  id: WireFeed;
  label: string;
  visible: boolean;
}) {
  const t = useText(),
    en = useLanguage() === 'en',
    [paused, pause] = useState(false),
    [current, set] = useState<Story[]>([]),
    [pending, count] = useState(0),
    [last, stamp] = useState(0),
    [version, retry] = useState(0),
    ref = useRef<HTMLDivElement>(null);
  const [sort, setSort] = useState<WireSort>(() => {
    try { return id === 'important' && getScopedItem('news.sort') !== 'time' ? 'importance' : 'time'; }
    catch { return id === 'important' ? 'importance' : 'time'; }
  });
  const [now, tick] = useState(Date.now);
  useEffect(() => {
    if (!active || paused) return;
    tick(Date.now());
    const timer = setInterval(() => tick(Date.now()), 15000);
    return () => clearInterval(timer);
  }, [active, paused]);
  const term = only ? '' : query.trim();
  // The compact view shows the most recent story even if the full list is ranked by importance.
  const requestSort: WireSort = minimized ? 'time' : sort;
  const url = '/news?feed=' + id + (id === 'important' ? '&sort='+requestSort : '');
  const live = active && !paused && (minimized || (!term && !only));
  const { value:rest, error, busy } = useWire<Story[]>(live ? url+'&history=1' : '', version, 0);
  const {value,state}=useNewsUpdates(id,live,rest,requestSort,retry);
  const latest = (value?.data ?? current).reduce<Story | undefined>((newest, row) => !newest || row.time > newest.time ? row : newest, undefined);
  useEffect(() => {
    const copy = latest && storyText(latest, en);
    onLatest(id, (copy ? copy.title || copy.body : '').replace(/\s+/g, ' ').trim());
  }, [latest, id, en, onLatest]);
  const history = useHistory(term ? url + '&q=' + encodeURIComponent(term) : url, active && !minimized && !only && !paused, term ? undefined : rest || {});
  const [shown, show] = useState(24);
  useEffect(() => {
    show(24);
    ref.current?.scrollTo(0,0);
  }, [term, sort, only]);
  useEffect(() => {
    if (id !== 'equation') return;
    const official = new Map<string, Story>();
    for (const s of value?.data ?? []) official.set(s.key, s);
    for (const page of history.pages) for (const s of page.result.data) official.set(s.key, s);
    if (official.size) adopt([...official.values()]);
  }, [id, value, history.pages, adopt]);
  const checked = paused ? last : value?.checked || last;
  const delayed = !!checked && (state!=='live' && (now - checked > 90000 || !!value?.stale));
  const status = paused ? t('已暂停','Paused') : state==='offline' ? t('离线','Offline') : delayed ? t('数据延迟','Delayed') : state==='recovering' ? t('重新连接','Reconnecting') : '';
  const channel = id==='equation' ? 'Equation News' : '1ms';
  const merge = () => {
    if (!value) return;
    set(value.data);
    stamp(value.checked);
    count(0);
  };
  useEffect(() => {
    if (!value || paused || minimized) return;
    stamp(value.checked);
    if (current.length && (ref.current?.scrollTop ?? 0) > 12) {
      const old = new Set(current.map((s) => s.key));
      count(value.data.filter((s) => !old.has(s.key)).length);
    } else merge();
  }, [value, minimized, paused]);
  useEffect(() => {
    const root = ref.current;
    if (!root || !active) return;
    const timers = new Map<Element, number>();
    const stop = (node: Element) => {
      clearTimeout(timers.get(node));
      timers.delete(node);
    };
    const observer = new IntersectionObserver(
      (entries) => {
        for (const entry of entries) {
          const el = entry.target as HTMLElement;
          stop(el);
          if (!document.hidden && entry.isIntersecting && entry.intersectionRect.height >= 40)
            timers.set(
              el,
              window.setTimeout(() => {
                if (!document.hidden && el.getClientRects().length) mark(el.dataset.story!);
                observer.unobserve(el);
                stop(el);
              }, 1500),
            );
        }
      },
      { root, threshold: [0, 0.05, 0.15, 0.25, 0.5, 1] },
    );
    const reset = () => {
      timers.forEach((_, node) => stop(node));
      observer.disconnect();
      if (!document.hidden)
        root.querySelectorAll('article[data-story]').forEach((node) => observer.observe(node));
    };
    document.addEventListener('visibilitychange', reset);
    reset();
    return () => {
      document.removeEventListener('visibilitychange', reset);
      observer.disconnect();
      timers.forEach(clearTimeout);
    };
  }, [active, current, query, only, visible, mark, saved, history.pages, shown]);
  const candidates = only ? savedStories(id,saved,marks,current) : current;
  const local = candidates.filter(s=>matches(s,query));
  const combined = new Map(local.map(s=>[s.key,s]));
  if(!term && !only) for(const s of history.stories.values()) if(!combined.has(s.key))combined.set(s.key,s);
  if (term) {
    for (const s of history.stories.values()) combined.set(s.key,s);
    // A search can find the official story before it reaches the live column.
    if (id === 'equation') for (const s of local) {
      if (s.key.startsWith('push-') && [...history.stories.values()].some(v => sameEquationStory(s, v))) combined.delete(s.key);
    }
  }
  const results = [...combined.values()].filter(s => {
    if (only) return true;
    if (id === 'important') return s.time >= now - 86400000 && (s.importance??0)>=2;
    return !term || s.time >= now - (id === 'equation' ? 30 : 14) * 86400000;
  }).sort(compareStories(sort));
  const rows = !only && id !== 'equation' ? results.slice(0, shown) : results;
  // Older versions kept only IDs. Keep those links accessible after they leave the live feed.
  const legacy = only && !query.trim() ? Object.keys(marks).filter(key=>marks[key]&1 && !saved[key] && !combined.has(key) &&
    (key.startsWith('eq-') ? id==='equation' : id==='latest')) : [];
  return (
    <section className={visible ? 'chosen' : ''}>
      <header>
        <div>
          <strong>{label}</strong>
          <small title={channel + ' · ' + (state==='live'?t('实时推送','Live stream'):t('定时更新','Periodic refresh'))}>
            {only ? t('已收藏','Saved') : term ? (id==='important' ? '24h' : id==='equation' ? '30d' : '14d') : <>{id==='important' && '24h · '}{status || (state==='live' && <i className="wire-live"/>)} {checked ? new Date(checked).toLocaleTimeString([], {hour12:false}) : '—'}</>}
          </small>
        </div>
        {id==='important' && <select className="wire-sort" aria-label={t('重要快讯排序','Order important news')} value={sort} onChange={e=>{
          const next=e.target.value as WireSort;
          setSort(next); ref.current?.scrollTo(0,0);
          try { setScopedItem('news.sort',next); } catch { /* storage restricted */ }
        }}><option value="importance">{t('重要度排序','Importance')}</option><option value="time">{t('时间排序','Newest')}</option></select>}
        {!term && !only && <button title={paused ? t('继续', 'Resume') : t('暂停', 'Pause')} onClick={() => pause(!paused)}>
          {paused ? <Play size={15} /> : <Pause size={15} />}
        </button>}
      </header>
      {only || term ? null : !paused && state!=='offline' && (delayed || (error && !checked)) ? (
        <button onClick={() => retry((v) => v + 1)}>{t('更新失败，保留旧内容 · 重试', 'Stale · Retry')}</button>
      ) : pending > 0 ? (
        <button
          onClick={() => {
            merge();
            ref.current?.scrollTo(0, 0);
          }}
        >
          {pending} {t('条新快讯', 'new stories')}
        </button>
      ) : null}
      <div ref={ref} onScroll={e=>{if(!paused && e.currentTarget.scrollTop<=1 && value && current!==value.data)merge()}}>
        {legacy.map(key=><article key={key}>
          <small>{t('旧版收藏','Legacy bookmark')} · {key}</small>
          <div className="line17">
            {wireKey.test(key) && <button onClick={e=>readStory(key,e.currentTarget)}>{t('查看报道','Read report')}</button>}
            <button onClick={()=>bookmark(key)}>{t('取消收藏','Remove bookmark')}</button>
          </div>
        </article>)}
        {!rows.length && !legacy.length && !(term && (history.failed || history.next)) && (
          !only && (term ? history.busy : busy && !paused) ? <div className="wire-loading" role="status" aria-label={t('正在读取','Loading')}/> : <p>{!term && error?t('暂时无法读取快讯','Feed unavailable'):only?t('暂无匹配的收藏','No saved stories'):t('暂无匹配快讯', 'No stories')}</p>
        )}
        {rows.map((s) => {
          const display = storyText(s, en), one = id!=='equation',
            title=one ? s.eventTitle || s.title : display.title,
            body=one ? s.summary || s.original : display.body,
            alternate=one ? [...new Set([s.original,s.whatsNew,s.title].filter((v):v is string=>!!v && v!==body && v!==title))] : display.alternate,
            link = s.key.startsWith("push-") ? s.url||s.title : new URL(storyPath(s.key), location.origin).href;
          return (
            <article key={s.key} data-story={s.key} data-read={!!(marks[s.key] & 2)}>
              <small>
                <time title={[s.time,(s as any).received,(s as any).displayed].filter(Boolean).map(n=>new Date(n).toISOString()).join(" → ")}>
                  {new Date(s.time).toLocaleString(en ? 'en-GB' : 'zh-CN', {
                    month: '2-digit',
                    day: '2-digit',
                    hour: '2-digit',
                    minute: '2-digit',
                    second: '2-digit',
                    hour12: false,
                  })}
                </time>{' '}
                · {s.source} {s.sources > 1 ? ' · ' + s.sources + t(' 家来源', ' sources') : ''}
                {s.importance != null && (
                  <span>
                    {' '}
                    · {one ? [t('一般','General'),t('一般','General'),t('重要','Important'),t('重大','Major')][s.importance] : s.importance}
                  </span>
                )}
              </small>
              <h3>{title}</h3>
              {one && (s.sentiment || s.symbols.length>0 || s.category) && <div className="news-facts">
                {s.sentiment && <span data-tone={s.sentiment} title={t('1ms AI 情绪判断','1ms AI sentiment')}>{s.sentiment==='up'?t('利多','Bullish'):s.sentiment==='down'?t('利空','Bearish'):t('中性','Neutral')}</span>}
                {s.symbols.map(pair=>/^[A-Z0-9]{1,18}USDT$/.test(pair) ? <button key={pair} type="button" title={t('定位永续合约','Show perpetual')} onClick={()=>locate(s.time,pair)}>{pair}</button> : <span key={pair}>{pair}</span>)}
                {s.category && <span>{s.category}</span>}
              </div>}
              {body && body!==title && <p>{body}</p>}
              {!!alternate.length && (
                <details>
                  <summary>{one ? s.truncated?t('原文节选 · 完整内容请打开原文','Excerpt · open source for full text'):t('原文与进展','Original & updates') : t('其他版本与摘要', 'Other versions & summaries')}</summary>
                  {alternate.map((v) => (
                    <p key={v}>{v}</p>
                  ))}
                </details>
              )}
              <div className="line17">
                <button className="reports3" disabled={s.key.startsWith("push-")} onClick={(e) => readStory(s.key, e.currentTarget)}>
                  {one && s.sources>1?t('展开报道','Reports'):t('详情', 'Details')}
                </button>
                {s.url && /^https?:\/\//i.test(s.url) && (
                  <a href={s.url} target="_blank" rel="noopener noreferrer">
                    {t('原文', 'Source')} ↗
                  </a>
                )}

                <button
                  title={t('收藏', 'Save')}
                  aria-pressed={!!(marks[s.key] & 1)}
                  onClick={() => bookmark(s.key,{feed:id, story:s})}
                >
                  <Bookmark size={14} />
                </button>
                <button
                  title={t('复制链接', 'Copy link')}
                  onClick={() =>
                    navigator.clipboard
                      .writeText(link)
                      .then(() => toast(t('已复制','Copied'),'success'))
                      .catch(() => window.prompt('URL', link))
                  }
                >
                  <Copy size={15} />
                </button>
                <button title={t('定位图表', 'Locate')} onClick={() => locate(s.time)}>
                  <Crosshair size={14} />
                </button>
                <button
                  aria-label={t('AI 解读', 'Analyze')}
                  title={t('AI 解读', 'Analyze')}
                  onClick={() =>
                    analyze(
                      `${t('解读新闻', 'Analyze news')} · ${new Date(s.time).toLocaleString(en ? 'en-GB' : 'zh-CN', { dateStyle: 'medium', timeStyle: 'long' })} · ${s.source}\n${title}\n${body}\n${link}`,
                    )
                  }
                >
                  <Sparkles size={14} />
                  {t('AI 解读', 'Analyze')}
                </button>
              </div>
            </article>
          );
        })}
        {!term && !only && !paused && <div className="news-older">
          {rows.length<results.length ? <button onClick={()=>show(n=>n+24)}>{t('显示更多','Show more')}</button> :
           history.busy ? <small role="status">{t('正在加载…','Loading…')}</small> :
           history.failed || history.next ? <button onClick={()=>{show(n=>n+24);history.load()}}>{history.failed?t('加载失败 · 重试','Retry'):t('加载更早快讯','Load older stories')}</button> : rows.length>0 && <small>{id==='important'?t('已到 24 小时边界','End of 24h window'):t('没有更早的可用记录','No earlier stories available')}</small>}
        </div>}
        {term && <p role="status">
          {rows.length > 0 && <small>{t(`已显示 ${rows.length} 条`, `Showing ${rows.length}`)} </small>}
          {history.capped && <small>{t('1ms 搜索只返回最新 100 条匹配，请细化关键词。','1ms search returns only the latest 100 matches. Narrow your search.')} </small>}
          {rows.length < results.length && <button onClick={()=>show(n=>n+24)}>{t('显示更多','Show more')}</button>}
          {history.busy ? rows.length > 0 && t('正在查询…','Searching…') : history.failed ? <>
            {rows.length ? t('更新失败，保留已有结果。','Update failed. Previous results kept.') : t('历史搜索暂不可用。','Search unavailable.')}
            <button onClick={history.load}>{t('重试','Retry')}</button>
          </> : history.next && <button onClick={history.load}>{t('加载更早快讯','Load older stories')}</button>}
        </p>}
      </div>
    </section>
  );
}
