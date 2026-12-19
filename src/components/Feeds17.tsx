import { useCallback, useEffect, useRef, useState } from 'react';
import { Bookmark, Copy, Crosshair, Pause, Play, Sparkles } from 'lucide-react';
import { useWire } from './MarketNews';
import type { Story, WireFeed } from '../../shared/wire';
import { storyPath } from '../../shared/wire';
import { useText, useLanguage } from '../language';
import { getScopedItem, setScopedItem } from '../storage';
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
    [tab, choose] = useState(0),
    [single, one] = useState(false);
  const names = [t('实时快讯', 'Latest'), t('重要快讯', 'Important'), t('方程式新闻', 'Equation News')];
  const mark = useCallback((k: string, n: number) => {
    set((old) => (n === 2 && old[k] & 2 ? old : { ...old, [k]: n === 2 ? (old[k] || 0) | 2 : (old[k] || 0) ^ 1 }));
  }, []);
  useEffect(() => {
    try {
      setScopedItem('news17', JSON.stringify(marks));
    } catch {}
  }, [marks]);
  return (
    <div className={'n17' + (single ? ' single' : '')}>
      <div className="line17">
        <input
          type="search"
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
      <div className="n17grid">
        {feeds.map((id, i) => (
          <Column key={id} {...props} {...{ query, marks, only, mark, id }} visible={tab === i} label={names[i]} />
        ))}
      </div>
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
}: Controls & {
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
    [current, set] = useState<Story[]>([]),
    [pending, count] = useState(0),
    [last, stamp] = useState(0),
    [version, retry] = useState(0),
    ref = useRef<HTMLDivElement>(null);
  const { value, error, busy } = useWire<Story[]>(active && !paused ? '/news?feed=' + id : '', version);
  const merge = () => {
    if (!value) return;
    set(value.data);
    stamp(value.checked);
    count(0);
  };
  useEffect(() => {
    if (!value || paused) return;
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
      if (!document.hidden) root.querySelectorAll('article[data-story]').forEach((node) => observer.observe(node));
    };
    document.addEventListener('visibilitychange', reset);
    reset();
    return () => {
      document.removeEventListener('visibilitychange', reset);
      observer.disconnect();
      timers.forEach(clearTimeout);
    };
  }, [active, current, query, only, visible, mark]);
  const rows = current.filter(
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
          <small>
            {id === 'equation' ? 'Equation News' : id === 'important' ? '1ms · 24h' : '1ms'} ·{' '}
            {last ? new Date(last).toLocaleTimeString() : '—'}
          </small>
        </div>
        <button title={paused ? t('继续', 'Resume') : t('暂停', 'Pause')} onClick={() => pause(!paused)}>
          {paused ? <Play size={15} /> : <Pause size={15} />}
        </button>
      </header>
      {error || value?.stale ? (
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
      <div ref={ref}>
        {!rows.length && <p>{busy && !paused ? t('正在读取…', 'Loading…') : t('暂无匹配快讯', 'No stories')}</p>}
        {rows.map((s) => {
          const title = (en && s.en) || s.title,
            original = en ? s.originalEn : s.original,
            summary = (en && s.summaryEn) || s.summary,
            body = original || (en && s.summaryEn) || s.original || s.originalEn || s.summary,
            link = new URL(storyPath(s.key), location.origin).href;
          return (
            <article key={s.key} data-story={s.key} data-read={!!(marks[s.key] & 2)}>
              <small>
                {new Date(s.time).toLocaleString()} · {s.source}{' '}
                {s.sources > 1 ? ' · ' + s.sources + t(' 家来源', ' sources') : ''}
              </small>
              <h3>{title}</h3>
              {summary && summary !== body && summary !== title && !body.includes(summary) && (
                <p>
                  <small>{t('来源摘要', 'Source summary')} · </small>
                  {summary}
                </p>
              )}
              {body && body !== title && (
                <p>
                  {!original && (body === s.summary || body === s.summaryEn) && (
                    <small>{t('来源摘要', 'Source summary')} · </small>
                  )}
                  {body}
                </p>
              )}
              <a href={link} target="_blank" rel="noreferrer">
                {t('查看报道与原文', 'Sources')} ↗
              </a>

              <div className="line17">
                <button
                  title={t('收藏', 'Save')}
                  aria-pressed={!!(marks[s.key] & 1)}
                  onClick={() => mark(s.key, 1)}
                >
                  <Bookmark size={14} />
                </button>
                <button
                  title={t('复制链接', 'Copy link')}
                  onClick={() => navigator.clipboard.writeText(link).catch(() => window.prompt('URL', link))}
                >
                  <Copy size={14} />
                </button>
                <button title={t('定位图表', 'Locate')} onClick={() => locate(s.time)}>
                  <Crosshair size={14} />
                </button>
                <button
                  onClick={() =>
                    analyze(
                      `${t('解读新闻', 'Analyze news')} · ${new Date(s.time).toISOString()} · ${s.source}\n${title}\n${body}\n${link}`,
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
