import {loadLibrary} from './library';
import {Brand} from '../../src/ui/Brand';
import { useEffect, useRef, useState } from 'react';
import { ArrowLeft, ArrowUpRight, Check, Link2, MessageSquareText, RefreshCw, Trash2 } from 'lucide-react';
import { api, ApiError, send } from '../../src/api';
import { setLanguage, useLanguage, useText } from '../../src/language';
import { terminalThemes, useTerminalTheme } from '../../src/terminal-theme';
import {
  storyPath,
  wireKey,
  type EventDetail,
  type Story,
  type WireFeed,
  type WireResult,
} from '../../shared/wire';
import { ArticleDesk } from '../../src/components/NewsArticles';
import '../../src/components/MarketNews.css';

const current = () => new URLSearchParams(location.search);
export function storyText(story: Story, en: boolean) {
  const preferred = (s: string) => {
    if (!en) return /\p{Script=Han}/u.test(s);
    const latin = s.match(/[A-Za-z]/g)?.length || 0;
    const letters = s.match(/\p{L}/gu)?.length || 0;
    return latin > 0 && latin >= letters * 0.85 && !/\p{Script=Han}/u.test(s);
  };
  function order(...items: (string | undefined)[]) {
    const values = Array.from(new Set(items.map((v) => v?.trim()).filter((v): v is string => !!v)));
    return values.sort((a, b) => Number(preferred(b)) - Number(preferred(a)));
  }
  const titles = en ? order(story.en, story.title) : order(story.title, story.en);
  const texts = en
    ? order(story.originalEn, story.summaryEn, story.original, story.summary)
    : order(story.original, story.summary, story.originalEn, story.summaryEn);
  const headline = titles.find(preferred) || texts.find(preferred) || titles[0] || texts[0] || '';
  const original =
    texts.find(preferred) ||
    (!preferred(headline)
      ? texts.find((x) => /\p{Script=Han}/u.test(x) === /\p{Script=Han}/u.test(headline))
      : '') ||
    '';
  // A wire can repeat its headline on the first line of the original.
  const normalize = (v: string) =>
    v
      .normalize('NFKC')
      .replace(/\s+/gu, '')
      .replace(/(?<=\d),(?=\d{3}(?:\D|$))/g, '')
      .replace(/^【(.+)】$/u, '$1')
      .replace(/[。.!！]+$/u, '');
  const [lead, ...rest] = original.split(/\r?\n/);
  const firstLine = normalize(lead);
  const short = normalize(headline);
  const sourceHeading =
    rest.length > 0 &&
    lead.length <= 96 &&
    short.length >= 6 &&
    (firstLine.startsWith(short) || firstLine.replace('宣布', '') === short);
  // Without a translated title the feed may use the entire multiline story as the headline.
  const sharedText = !!original && normalize(original) === short;
  const title = sharedText || (sourceHeading && firstLine !== short) ? lead : headline;
  const remainder = firstLine === normalize(title) ? rest.join('\n').trim() : original;
  const body = normalize(remainder) === normalize(title) ? '' : remainder;
  const seen = new Set([normalize(title), normalize(original), normalize(body)]);
  const alternate = order(...titles, ...texts).filter((text) => {
    const key = normalize(text);
    if (!key || seen.has(key) || normalize(original).includes(key)) return false;
    seen.add(key);
    return true;
  });
  return { title, body, alternate };
}
function displaySource(source: string, en: boolean) {
  if (source === 'Price Monitor') return en ? source : '价格监测';
  if (source === '价格与OI异动') return en ? 'Price & OI monitor' : '价格与持仓异动';
  return source;
}
function dateOf(value: number, short = false) {
  const date = new Date(value + 8 * 3600000).toISOString();
  return date.slice(short ? 11 : 5, 19).replace('T', ' ');
}
type Outage = { reason?: string; next?: number };
export function useWire<T>(url: string, version = 0, interval = 30000) {
  const [result, update] = useState<
    { url: string; value?: WireResult<T>; error?: boolean; busy?: boolean } & Outage
  >({ url: '' });
  useEffect(() => {
    if (!url) return;
    let timer: number | undefined, request: AbortController | undefined;
    const cancel = () => {
      clearTimeout(timer);
      request?.abort();
    };
    const refresh = async () => {
      cancel();
      if (document.hidden) return;
      const ctrl = (request = new AbortController());
      let delay = interval;
      update((old) =>
        old.url !== url || (old.value && !old.value.archived && Date.now() - old.value.checked > 1800000)
          ? { url, busy: true }
          : { ...old, busy: true },
      );
      try {
        const value = await api<WireResult<T>>(url, { signal: ctrl.signal });
        if (!ctrl.signal.aborted) update({ url, value });
      } catch (cause) {
        const data = cause instanceof ApiError ? cause.data : undefined;
        if (Number.isFinite(data?.retryAfter)) delay = Math.max(delay, Math.min(86400, data.retryAfter) * 1000);
        if (!ctrl.signal.aborted)
          update((old) => ({
            url,
            error: true,
            reason: data?.reason,
            next: interval ? Date.now() + delay : undefined,
            value:
              old.url === url && old.value && (old.value.archived || Date.now() - old.value.checked <= 1800000)
                ? { ...old.value, stale: true }
                : undefined,
          }));
      } finally {
        if (interval && !ctrl.signal.aborted) timer = window.setTimeout(refresh, delay);
      }
    };
    void refresh();
    document.addEventListener('visibilitychange', refresh);
    window.addEventListener('online',refresh);
    return () => {
      cancel();
      document.removeEventListener('visibilitychange', refresh);
      window.removeEventListener('online',refresh);
    };
  }, [url, version, interval]);
  useEffect(() => {
    const value = result.value;
    if (!value?.stale || value.archived) return;
    const timer = window.setTimeout(
      () => update((old) => (old.value === value ? { ...old, error: true, value: undefined } : old)),
      Math.max(0, value.checked + 1800000 - Date.now()),
    );
    return () => clearTimeout(timer);
  }, [result.value]);
  return url && url === result.url
    ? result
    : { url, busy: true, value: undefined, error: false, reason: undefined, next: undefined };
}
export function WireStatus({ failed, retry, reason, next }: { failed?: boolean; retry: () => void } & Outage) {
  const t = useText();
  const labels: Record<string, string> = {
    limited: t('访问频繁，稍后重试', 'Rate limited'),
    missing: t('未找到报道', 'Story not found'),
    format: t('报道格式异常', 'Invalid news format'),
    network: t('资讯源连接失败', 'News connection failed'),
    timeout: t('资讯请求超时', 'News timed out'),
  };
  return (
    <div className="wire-status" role="status">
      {failed ? (
        <>
          <span>
            {labels[reason ?? ''] ?? t('资讯暂不可用', 'News unavailable')}
            {!!next && (
              <small>
                {' '}
                · {dateOf(next, true)} {t('自动重试', 'retry')} (UTC+8)
              </small>
            )}
          </span>{' '}
          <button onClick={retry}>{t('重试', 'Retry')}</button>
        </>
      ) : (
        t('加载中…', 'Loading…')
      )}
    </div>
  );
}
function Annotation({ id, admin }: { id: string; admin: boolean }) {
  const t = useText();
  const [open, toggle] = useState(false),
    [saved, setSaved] = useState<string>(),
    [body, edit] = useState('');
  const [busy, setBusy] = useState(false),
    [error, fail] = useState(false);
  async function change(method: 'GET' | 'PUT' | 'DELETE') {
    setBusy(true);
    fail(false);
    try {
      const item =
        method === 'GET'
          ? await api('/news/notes/' + id)
          : await send('/news/admin/notes/' + id, { body }, method);
      setSaved(item.body);
      edit(item.body);
    } catch {
      fail(true);
    } finally {
      setBusy(false);
    }
  }
  return (
    <div className="wire-note">
      <button
        aria-expanded={open}
        onClick={() => {
          if (!open && saved === undefined) void change('GET');
          toggle(!open);
        }}
      >
        <MessageSquareText size={14} />
        {t('站长批注', 'Editor’s note')}
      </button>
      {open && (
        <div>
          {saved !== undefined &&
            (admin ? (
              <>
                <textarea
                  rows={4}
                  value={body}
                  disabled={busy}
                  maxLength={5000}
                  aria-label={t('批注', 'Note')}
                  onChange={(e) => edit(e.target.value)}
                />
                <button disabled={!body.trim() || busy || body === saved} onClick={() => void change('PUT')}>
                  {t('保存', 'Save')}
                </button>
                {saved && (
                  <button disabled={busy} onClick={() => void change('DELETE')}>
                    <Trash2 size={13} />
                    {t('删除', 'Delete')}
                  </button>
                )}
              </>
            ) : (
              <p>{saved || t('暂无批注', 'No note yet')}</p>
            ))}
          {busy
            ? '…'
            : error && <span role="alert">{t('操作失败，请重试', 'Could not update. Try again.')}</span>}
        </div>
      )}
    </div>
  );
}
export function EventView({
  id,
  admin,
  version,
  retry,
  back,
  saved,
  locate,
}: {
  id: string;
  admin: boolean;
  version: number;
  retry: () => void;
  back: () => void;
  saved?: Story;
  locate?: (time: number) => void;
}) {
  const t = useText(),
    en = useLanguage() === 'en';
  const { value, error, reason, next } = useWire<EventDetail>('/news/events/' + id, version);
  const [selected, pick] = useState(''),
    [copied, setCopied] = useState(false),
    [manual, showLink] = useState(false);
  const panel = useRef<HTMLElement>(null);
  const data = value?.data,
    link = new URL(storyPath(id), location.origin).href;
  const snapshot = saved && error && !data ? saved : undefined;
  const item = data?.reports.find((i) => i.id === selected) ?? data?.reports[0] ?? snapshot;
  const content = item && storyText(item, en);
  return (
    <article ref={panel} className="wire-story">
      <div className="wire-tools">
        <button className="wire-back" onClick={back}>
          <ArrowLeft size={14} />
          {t('时间线', 'Timeline')}
        </button>
        {item && locate && <button onClick={() => locate(item.time)}>{t('定位主图', 'Show on chart')}</button>}
        <button
          onClick={async () => {
            try {
              await navigator.clipboard.writeText(link);
              setCopied(true);
            } catch {
              showLink(true);
            }
          }}
        >
          {copied ? <Check size={14} /> : <Link2 size={14} />}
          {copied ? t('已复制', 'Copied') : t('复制链接', 'Copy link')}
        </button>
      </div>
      {manual && <input readOnly value={link} onFocus={(e) => e.target.select()} />}
      {!item ? (
        <WireStatus failed={error} reason={reason} next={next} retry={retry} />
      ) : (
        <>
          {snapshot && (
            <div className="wire-stale">
              {admin?t('详情未更新 · 批注存档', 'Details unavailable · Saved note summary'):t('原报道暂不可用 · 正在阅读本地收藏','Original unavailable · Saved copy') }
            </div>
          )}
          {value?.stale && (
            <div className="wire-stale">
              {value.archived ? t('文章存档', 'Article snapshot') : t('详情未更新', 'Details not updated')} ·{' '}
              {dateOf(value.checked)}
            </div>
          )}
          {data && (
            <div className="wire-meta">
              {t('首发', 'First reported')} · {dateOf(data.first)} ·{' '}
              {displaySource(data.firstSource, en) || '—'}
            </div>
          )}
          <h1>{content?.title}</h1>
          <div className="wire-tags">
            <b>{displaySource(item.source, en) || '—'}</b>
            <time>{dateOf(item.time)}</time>
            {item.symbols.map((s) => (
              <span key={s}>{s}</span>
            ))}
          </div>
          {content?.body && <p>{content.body}</p>}
          {!!content?.alternate.length && (
            <details>
              <summary>{t('其他版本与摘要', 'Other versions & summaries')}</summary>
              {content.alternate.map((s) => (
                <p key={s}>{s}</p>
              ))}
            </details>
          )}
          {item.url && /^https?:\/\//i.test(item.url) && (
            <a href={item.url} rel="noopener noreferrer" target="_blank">
              {t('阅读原文', 'Read original')}
              <ArrowUpRight size={14} />
            </a>
          )}
          <Annotation id={id} admin={admin} />
          {data && data.reports.length > 1 && (
            <h3>
              {t('事件进展', 'Event timeline')} <small>{data.reports.length}</small>
            </h3>
          )}
          {data &&
            data.reports.length > 1 &&
            data.reports.map((r, i) => (
              <button
                key={r.id}
                className="wire-update"
                aria-pressed={item.id === r.id}
                onClick={() => {
                  pick(i ? r.id : '');
                  panel.current?.scrollTo(0, 0);
                }}
              >
                <span>
                  {dateOf(r.time)} · {displaySource(r.source, en)}
                </span>
                {storyText(r, en).title}
              </button>
            ))}
        </>
      )}
    </article>
  );
}

type Tab = WireFeed | 'notes' | 'articles';
type Topic = 'all' | 'asset' | 'macro' | 'exchange';
function matchesTopic(story: Story, topic: Topic, base: string, hideSocial: boolean) {
  const text = [story.title, story.en, story.source].join(' ');
  if (hideSocial && /\[(?:reply|retweet|quote|回复|转发)\]/i.test(text)) return false;
  if (topic === 'macro')
    return /美联储|非农|通胀|利率|央行|加息|降息|宏观|美债|欧央行|\b(Fed|FOMC|CPI|PPI|PCE|GDP|ECB|inflation|treasury|payrolls)\b/i.test(
      text,
    );
  if (topic === 'exchange')
    return /交易所|上币|下架|充提|币安|欧易|\b(binance|coinbase|okx|bybit|gate|kraken|bitget|deribit|htx|kucoin|hyperliquid|exchange|delisting)\b/i.test(
      text,
    );
  if (topic !== 'asset') return true;
  if (!/^[A-Z0-9]{1,25}$/.test(base)) return false;
  return (
    story.symbols.some((s) =>
      [base, base + 'USDT', base + 'USD', base + 'USDC'].includes(s.replace(/[-/_]/g, '').toUpperCase()),
    ) ||
    new RegExp(`(?:^|[^a-z0-9])${base}(?:USDT|USDC|USD)?(?![a-z0-9])`, 'i').test(text) ||
    (base === 'BTC' && /比特币|\bBitcoin\b/i.test(text)) ||
    (base === 'ETH' && /以太坊|\bEthereum\b/i.test(text))
  );
}
export function MarketNews({
  guest = false,
  panel = false,
  base = '',
  locate,
}: {
  guest?: boolean;
  panel?: boolean;
  base?: string;
  locate?: (time: number) => void;
}) {
  const t = useText(),
    en = useLanguage() === 'en';
  const [topic, filter] = useState<Topic>('all'),
    [hideSocial, hide] = useState(false);
  const [admin, manage] = useState(false),
    [version, setVersion] = useState(0);
  const [tab, select] = useState<Tab>(
    current().has('article') ? 'articles' : current().get('event')?.startsWith('eq-') ? 'equation' : 'latest',
  );
  const [choice, pick] = useState(() =>
    wireKey.test(current().get('event') ?? '') ? current().get('event')! : '',
  );
  const [notes, setNotes] = useState<Story[]>(),
    [failed, setFailed] = useState(false);
  const list = useWire<Story[]>(tab === 'articles' || tab === 'notes' ? '' : '/news?feed=' + tab, version);
  const rows =
    tab === 'notes' ? notes : list.value?.data.filter((r) => matchesTopic(r, topic, base, hideSocial));
  const region = useRef<HTMLElement>(null),
    [wide, setWide] = useState(false);
  useEffect(() => {
    const resize = new ResizeObserver(([e]) => setWide(e.contentRect.width > 760));
    resize.observe(region.current!);
    return () => resize.disconnect();
  }, []);
  const key = choice || (wide ? rows?.[0]?.key : undefined);
  useEffect(() => {
    if (topic === 'asset') pick('');
  }, [base]);
  const retry = () => setVersion((v) => v + 1);
  useEffect(() => {
    if (guest || panel) return;
    const c = new AbortController();
    void api('/news/admin/access', { signal: c.signal })
      .then((v) => manage(v.allowed))
      .catch(() => {});
    return () => c.abort();
  }, [guest, panel]);
  useEffect(() => {
    if (tab !== 'notes' || !admin) return;
    const c = new AbortController();
    setFailed(false);
    void api('/news/admin/notes', { signal: c.signal })
      .then(setNotes)
      .catch(() => {
        if (!c.signal.aborted) setFailed(true);
      });
    return () => c.abort();
  }, [tab, admin, version]);
  function choose(id: string) {
    pick(id);
    if (guest && !panel) history.replaceState(null, '', id ? storyPath(id) : '/?view=news');
  }
  const tabs: [Tab, string][] = [
    ['latest', t('最新', 'Latest')],
    ['important', t('重要', 'Important')],
    ['equation', t('只看方程式新闻', 'Equation News only')],
  ];
  if (!panel) tabs.push(['articles', t('文章', 'Articles')]);
  if (admin) tabs.push(['notes', t('批注记录', 'Saved notes')]);
  return (
    <section
      ref={region}
      className={`wire${panel ? ' wire-mini' : ''}`}
      aria-label={t('市场资讯', 'Market news')}
    >
      <header className="wire-head">
        <strong>{t('市场资讯', 'Market news')}</strong>
        <nav>
          {tabs.map(([id, label]) => (
            <button
              key={id}
              aria-pressed={tab === id}
              onClick={() => {
                choose('');
                select(id);
              }}
            >
              {label}
            </button>
          ))}
        </nav>
        <small>
          {list.value && tab !== 'notes' && dateOf(list.value.checked, true)} {t('北京时间', 'UTC+8')}
        </small>
        <button
          disabled={tab !== 'notes' && tab !== 'articles' && list.busy}
          onClick={retry}
          aria-label={t('刷新', 'Refresh')}
        >
          <RefreshCw size={14} />
        </button>
      </header>
      {tab !== 'notes' && tab !== 'articles' && (
        <div className="wire-filters">
          <select
            aria-label={t('筛选主题', 'Filter topic')}
            value={topic}
            onChange={(e) => {
              choose('');
              filter(e.target.value as Topic);
            }}
          >
            <option value="all">{t('全部主题', 'All topics')}</option>
            {base && (
              <option value="asset">
                {t('当前币种', 'Current asset')} · {base}
              </option>
            )}
            <option value="macro">{t('宏观', 'Macro')}</option>
            <option value="exchange">{t('交易所', 'Exchanges')}</option>
          </select>
          <button
            aria-pressed={hideSocial}
            onClick={() => {
              choose('');
              hide(!hideSocial);
            }}
          >
            {t('隐藏回复和转发', 'Hide replies & reposts')}
          </button>
          {rows && (
            <small>
              {rows.length} / {list.value?.data.length}
            </small>
          )}
          {panel && (
            <a href="/?view=news" aria-label={t('独立资讯页', 'News page')}>
              <ArrowUpRight size={14} />
            </a>
          )}
        </div>
      )}
      {tab === 'articles' ? (
        <ArticleDesk admin={admin} version={version} />
      ) : (
        <div className={'wire-body' + (choice ? ' picked' : '')}>
          <div className="wire-list" key={tab}>
            {list.value?.stale && (
              <div className="wire-stale" role="status">
                {t('列表未更新', 'List not updated')} · {dateOf(list.value.checked)}
              </div>
            )}
            {!rows ? (
              <WireStatus
                failed={tab === 'notes' ? failed : list.error}
                reason={list.reason}
                next={list.next}
                retry={retry}
              />
            ) : !rows.length ? (
              <div className="wire-status">
                {list.value?.data.length
                  ? t('当前列表无匹配快讯', 'No matches in this list')
                  : t('暂无记录', 'No entries')}
              </div>
            ) : (
              rows.map((r, i) => (
                <button
                  key={r.key}
                  aria-pressed={key === r.key}
                  className="wire-row"
                  onClick={() => choose(r.key)}
                >
                  <time title={dateOf(r.time)}>{dateOf(r.time, true)}</time>
                  <span>
                    {(!i || dateOf(rows[i - 1].time).slice(0, 5) !== dateOf(r.time).slice(0, 5)) && (
                      <small>{dateOf(r.time).slice(0, 5)} · </small>
                    )}
                    {storyText(r, en).title}
                    <small>
                      {displaySource(r.source, en)}{' '}
                      {r.sources > 1 && ` · ${r.sources} ${t('个来源', 'sources')}`}{' '}
                      {r.symbols.slice(0, 3).join('  ')}
                    </small>
                  </span>
                </button>
              ))
            )}
          </div>
          {key ? (
            <EventView
              key={key}
              id={key}
              admin={admin}
              locate={locate}
              saved={tab === 'notes' ? notes?.find((r) => r.key === key) : undefined}
              version={version}
              retry={retry}
              back={() => choose('')}
            />
          ) : (
            <div className="wire-no-selection" />
          )}
        </div>
      )}
    </section>
  );
}

export default function PublicNews() {
  const id = current().get('event') || '';
  const [bookmarks]=useState(loadLibrary);
  const [version, retry] = useState(0);
  const t = useText(),
    lang = useLanguage(),
    { theme, select } = useTerminalTheme('dark');
  return (
    <main className="wire-public">
      <header>
        <a href="/">
          <Brand size={26}/>
        </a>
        <select value={theme} aria-label={t('主题', 'Theme')} onChange={(e) => select(e.target.value)}>
          {terminalThemes.map((o) => (
            <option key={o.value} value={o.value}>
              {t(o.zh, o.label)}
            </option>
          ))}
        </select>
        <button onClick={() => setLanguage(lang === 'zh' ? 'en' : 'zh')}>{t('EN', '中文')}</button>
      </header>
      {wireKey.test(id) && !current().has('article') ? (
        <div className="wire reader3">
          <EventView
            id={id}
            saved={bookmarks.saved[id]?.story}
            admin={false}
            version={version}
            retry={() => retry((v) => v + 1)}
            back={() => location.assign('/news')}
          />
        </div>
      ) : (
        <MarketNews guest />
      )}
    </main>
  );
}
