import { useCallback, useEffect, useRef, useState } from 'react';
import { Bookmark, Copy, Crosshair, Pause, Play, Sparkles } from 'lucide-react';
import { EventView, useWire, storyText } from './MarketNews';
import type { Story, WireFeed } from '../../../shared/wire';
import { storyPath, compareStories, type WireSort } from '../../../shared/wire';
import { useText, useLanguage } from '../../../src/language';
import { getScopedItem, setScopedItem } from '../../../src/storage';
const feeds: WireFeed[] = ['latest', 'important', 'equation'];
function restore() {
  try {
    return JSON.parse(getScopedItem('news17') || '{}') as Record<string, number>;
  } catch {
    return {};
  }
}
type Controls = { active: boolean; analyze: (s: string) => void; locate: (t: number) => void };
export default function Feeds17(props: Controls) {
  const t = useText(),
    [query, search] = useState(''),
    [only, filter] = useState(false),
    [marks, set] = useState(restore),
    [story, openStory] = useState(''),
    [version, retry] = useState(0),
    [tab, choose] = useState(0),
    [single, one] = useState(false);
  const names = [t('实时快讯', 'Latest'), t('重要快讯', 'Important'), t('方程式新闻', 'Equation News')];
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
  const mark = useCallback((k: string, n: number) => {
    set((old) =>
      n === 2 && old[k] & 2 ? old : { ...old, [k]: n === 2 ? (old[k] || 0) | 2 : (old[k] || 0) ^ 1 },
    );
  }, []);
  useEffect(() => {
    try {
      setScopedItem('news17', JSON.stringify(marks));
    } catch {}
  }, [marks]);
  return (
    <div className={'n17' + (single ? ' single' : '')} data-reading={!!story}>
      <div className="line17">
        <input
          type="search"
          aria-label={t('搜索币种、关键词', 'Symbol or keyword')}
          placeholder={t('搜索币种、关键词', 'Symbol or keyword')}
          value={query}
          onChange={(e) => search(e.target.value)}
        />
        <button aria-pressed={only} onClick={() => filter(!only)}>
          <Bookmark size={14} />
          {t('收藏', 'Saved')}
        </button>
        <button className="d17-wide" onClick={() => one(!single)}>
          {single ? t('三列', 'Three columns') : t('单列', 'Single column')}
        </button>
      </div>
      <div className="line17 n17tabs">
        {names.map((n, i) => (
          <button key={n} aria-pressed={tab === i} onClick={() => choose(i)}>
            {n}
          </button>
        ))}
      </div>
      <div className="n17grid" inert={!!story}>
        {feeds.map((id, i) => (
          <Column
            key={id}
            {...props}
            active={props.active && !story}
            readStory={(key, button) => {
              trigger.current = button;
              openStory(key);
              mark(key, 2);
            }}
            {...{ query, marks, only, mark, id }}
            visible={tab === i}
            label={names[i]}
          />
        ))}
      </div>
      {story && props.active && (
        <div className="reader3" ref={reader}>
          <EventView
            key={story}
            id={story}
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
  query,
  marks,
  only,
  mark,
  id,
  label,
  visible,
  analyze,
  locate,
  readStory,
}: Controls & {
  readStory: (key: string, button: HTMLButtonElement) => void;
  query: string;
  marks: Record<string, number>;
  only: boolean;
  mark: (k: string, v: number) => void;
  id: WireFeed;
  label: string;
  visible: boolean;
}) {
  const t = useText(),
    en = useLanguage() === 'en',
    [paused, pause] = useState(false),
    [copied, confirmCopy] = useState(''),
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
  const { value, error, busy } = useWire<Story[]>(active && !paused ? '/news?feed=' + id + (id === 'important' ? '&sort='+sort : '') : '', version);
  const [online, setOnline] = useState(navigator.onLine);
  useEffect(() => {
    const update = () => {
      setOnline(navigator.onLine);
      if (navigator.onLine && active && !paused) retry(n => n + 1);
    };
    window.addEventListener('online', update);
    window.addEventListener('offline', update);
    return () => {
      window.removeEventListener('online', update);
      window.removeEventListener('offline', update);
    };
  }, [active, paused]);
  const checked = paused ? last : value?.checked || last;
  const delayed = !!checked && (now - checked > 90000 || !!value?.stale);
  const status = paused ? t('已暂停','Paused') : !online ? t('离线','Offline') : delayed ? t('数据延迟','Delayed') : '';
  const channel = id==='equation' ? 'Equation News' : '1ms';
  useEffect(() => {
    if (!copied) return;
    const timer = setTimeout(() => confirmCopy(''), 1600);
    return () => clearTimeout(timer);
  }, [copied]);
  const merge = () => {
    if (!value) return;
    set(value.data);
    stamp(value.checked);
    count(0);
  };
  useEffect(() => {
    if (!value || paused) return;
    stamp(value.checked);
    if (current.length && (ref.current?.scrollTop ?? 0) > 12) {
      const old = new Set(current.map((s) => s.key));
      count(value.data.filter((s) => !old.has(s.key)).length);
    } else merge();
  }, [value]);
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
                if (!document.hidden && el.getClientRects().length) mark(el.dataset.story!, 2);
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
  }, [active, current, query, only, visible, mark]);
  const rows = current.filter(s => id!=='important' || (s.time >= now - 86400000 && (s.importance??0)>=2)).sort(compareStories(sort)).filter(
    (s) =>
      (!only || marks[s.key] & 1) &&
      [s.title, s.summary, s.original, s.originalEn, s.summaryEn, s.en, s.symbols.join(' '), s.source]
        .join(' ')
        .toLowerCase()
        .includes(query.trim().toLowerCase()),
  );
  return (
    <section className={visible ? 'chosen' : ''}>
      <header>
        <div>
          <strong>{label}</strong>
          <small title={channel + ' · ' + (t('定时更新','Periodic refresh'))}>
            {id==='important' && '24h · '}{status} {checked ? new Date(checked).toLocaleTimeString([], {hour12:false}) : '—'}
          </small>
        </div>
        {id==='important' && <select className="wire-sort" aria-label={t('重要快讯排序','Order important news')} value={sort} onChange={e=>{
          const next=e.target.value as WireSort;
          setSort(next); ref.current?.scrollTo(0,0);
          try { setScopedItem('news.sort',next); } catch { /* storage restricted */ }
        }}><option value="importance">{t('重要度排序','Importance')}</option><option value="time">{t('时间排序','Newest')}</option></select>}
        <button title={paused ? t('继续', 'Resume') : t('暂停', 'Pause')} onClick={() => pause(!paused)}>
          {paused ? <Play size={15} /> : <Pause size={15} />}
        </button>
      </header>
      {!paused && online && (delayed || (error && !checked)) ? (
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
        {!rows.length && (
          busy && !paused ? <div className="wire-loading" role="status" aria-label={t('正在读取','Loading')}/> : <p>{error?t('暂时无法读取快讯','Feed unavailable'):only?t('暂无匹配的收藏','No saved stories'):t('暂无匹配快讯', 'No stories')}</p>
        )}
        {rows.map((s) => {
          const { title, body, alternate } = storyText(s, en),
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
                    · {t('重要度', 'Importance')} {s.importance}
                  </span>
                )}
              </small>
              <h3>{title}</h3>
              {body && <p>{body}</p>}
              {!!alternate.length && (
                <details>
                  <summary>{t('其他版本与摘要', 'Other versions & summaries')}</summary>
                  {alternate.map((v) => (
                    <p key={v}>{v}</p>
                  ))}
                </details>
              )}
              <div className="line17">
                <button className="reports3" disabled={s.key.startsWith("push-")} onClick={(e) => readStory(s.key, e.currentTarget)}>
                  {t('详情', 'Details')}
                </button>
                {s.url && /^https?:\/\//i.test(s.url) && (
                  <a href={s.url} target="_blank" rel="noopener noreferrer">
                    {t('原文', 'Source')} ↗
                  </a>
                )}

                <button
                  title={t('收藏', 'Save')}
                  aria-pressed={!!(marks[s.key] & 1)}
                  onClick={() => mark(s.key, 1)}
                >
                  <Bookmark size={14} />
                </button>
                <button
                  title={t('复制链接', 'Copy link')}
                  onClick={() =>
                    navigator.clipboard
                      .writeText(link)
                      .then(() => confirmCopy(s.key))
                      .catch(() => window.prompt('URL', link))
                  }
                >
                  {copied === s.key ? <span role="status">{t('已复制', 'Copied')}</span> : <Copy size={15} />}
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
      </div>
    </section>
  );
}
