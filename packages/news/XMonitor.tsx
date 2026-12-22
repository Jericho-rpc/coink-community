import './x-monitor.css';
import { useCallback, useEffect, useId, useRef, useState, type FormEvent, type KeyboardEvent } from 'react';
import { ChevronDown, Copy, Crosshair, Eye, Heart, Pause, Play, Plus, Repeat2, Sparkles, Users, X } from 'lucide-react';
import { useWire } from '../../src/ui/terminal/MarketNews';
import { useLanguage, useText } from '../../src/language';
import { getScopedItem, setScopedItem } from '../../src/storage';
import type { WireResult } from '../../shared/wire';
import { fastestRtt, formatAgo, formatMs, maxAccounts, parseHandles, scanHandles, speedTone, successfulRtt, xPollMs, xReadState, type XAccount, type XPost } from './x-wire';

const accountsKey = 'news.x.accounts.v1', repliesKey = 'news.x.replies.v1';
type Controls = {
  active: boolean; visible: boolean; label: string;
  onLatest?: (text: string) => void;
  analyze: (s: string) => void; locate: (t: number, pair?: string) => void;
  /** The page search box and the saved-only switch, shared with the other columns. */
  query: string; only: boolean;
};
type Result = WireResult<XPost[]> & { accounts?: XAccount[] };

function loadAccounts() {
  try {
    const saved: unknown = JSON.parse(getScopedItem(accountsKey) || '[]');
    return Array.isArray(saved) ? parseHandles(saved.filter(v => typeof v === 'string').join(' ')).slice(0, maxAccounts) : [];
  } catch { return []; }
}
function loadReplies() {
  try { return getScopedItem(repliesKey) === '1'; } catch { return false; }
}

function Avatar({ src, name }: { src: string; name: string }) {
  const [failed, fail] = useState(false);
  return src && !failed
    ? <img className="x17-av" src={src} alt="" loading="lazy" referrerPolicy="no-referrer" onError={() => fail(true)} />
    : <span className="x17-av" aria-hidden="true">{(name.replace(/^@/, '')[0] || '?').toUpperCase()}</span>;
}

export default function XMonitor({ active, visible, label, analyze, locate, query, only, onLatest }: Controls) {
  const t = useText(), en = useLanguage() === 'en', panelId = useId();
  const [accounts, setAccounts] = useState(loadAccounts);
  const [replies, setReplies] = useState(loadReplies);
  const [focus, setFocus] = useState('');
  const [open, setOpen] = useState(false);
  const [draft, setDraft] = useState('');
  const [problem, setProblem] = useState('');
  const [paused, pause] = useState(false);
  const [copied, confirmCopy] = useState('');
  const [current, set] = useState<XPost[]>([]);
  const [pending, count] = useState(0);
  const [last, stamp] = useState(0);
  const [version, retry] = useState(0);
  const [now, tick] = useState(Date.now);
  const [online, network] = useState(navigator.onLine);
  const ref = useRef<HTMLDivElement>(null), trigger = useRef<HTMLButtonElement>(null), panel = useRef<HTMLElement>(null);

  const live = active && !paused && accounts.length > 0;
  const { value: raw, error, busy } = useWire<XPost[]>(live ? '/news/x?handles=' + accounts.join(',') : '', version, xPollMs);
  const value = raw as Result | undefined;
  const info = new Map((value?.accounts ?? []).map(a => [a.handle, a]));
  const previewable = (p: XPost) => accounts.includes(p.account) && (replies || !p.isReply) && (!focus || p.account === focus);
  const latest = (value?.data ?? current).reduce<XPost | undefined>((newest, post) => previewable(post) && (!newest || post.time > newest.time) ? post : newest, undefined);
  const mediaPost = t('媒体动态', 'Media post');
  useEffect(() => {
    const text = latest && (latest.text || latest.quote?.text || mediaPost).replace(/\s+/g, ' ').trim();
    onLatest?.(text && latest ? '@' + latest.account + ' · ' + text : '');
  }, [latest, mediaPost, onLatest]);
  const words = query.trim().toLowerCase().split(/\s+/).filter(Boolean);
  const shows = useCallback((p: XPost) => {
    if (only || !accounts.includes(p.account) || (!replies && p.isReply) || (focus && p.account !== focus)) return false;
    const body = (p.text + " " + p.account + " " + p.author.handle + " " + (p.quote?.text ?? "")).toLowerCase();
    return words.every(w => body.includes(w));
  }, [accounts, replies, focus, only, query]);

  useEffect(() => {
    if (!active || paused) return;
    tick(Date.now());
    const timer = setInterval(() => tick(Date.now()), 15000);
    return () => clearInterval(timer);
  }, [active, paused]);
  useEffect(() => {
    const update = () => network(navigator.onLine);
    window.addEventListener('online', update);
    window.addEventListener('offline', update);
    return () => { window.removeEventListener('online', update); window.removeEventListener('offline', update); };
  }, []);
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
    // Do not move the page while someone is reading further down.
    if (current.length && (ref.current?.scrollTop ?? 0) > 12) {
      const old = new Set(current.map(p => p.account + p.id));
      count(value.data.filter(p => !old.has(p.account + p.id) && shows(p)).length);
    } else merge();
  }, [value]);
  useEffect(() => {
    if (!open) return;
    panel.current?.querySelector<HTMLInputElement>('.x17-input')?.focus({ preventScroll: true });
    const close = (e: globalThis.KeyboardEvent) => {
      if (e.key !== 'Escape' || e.defaultPrevented) return;
      e.preventDefault();
      e.stopImmediatePropagation();
      setOpen(false);
      trigger.current?.focus({ preventScroll: true });
    };
    const outside = (e: MouseEvent) => {
      const target = e.target as Node;
      if (!panel.current?.contains(target) && !trigger.current?.contains(target)) setOpen(false);
    };
    document.addEventListener('keydown', close);
    document.addEventListener('mousedown', outside);
    return () => { document.removeEventListener('keydown', close); document.removeEventListener('mousedown', outside); };
  }, [open]);

  function save(next: string[]) {
    setAccounts(next);
    try { setScopedItem(accountsKey, JSON.stringify(next)); setProblem(''); }
    catch { setProblem(t('无法保存，请检查浏览器存储空间', 'Could not save. Check browser storage.')); }
  }
  function add(e: FormEvent) {
    e.preventDefault();
    const { handles: found, rejected } = scanHandles(draft);
    if (!found.length) { setProblem(t('请输入有效的 X 用户名', 'Enter a valid X username')); return; }
    const merged = [...new Set([...accounts, ...found])];
    if (merged.length > maxAccounts) { setProblem(t(`最多监控 ${maxAccounts} 个账号`, `Up to ${maxAccounts} accounts`)); return; }
    save(merged);
    if (merged.length === accounts.length) setProblem(t('已在监控列表中', 'Already monitored'));
    else {
      setDraft('');
      // Keep the valid names, but do not drop the others silently.
      if (rejected.length) setProblem(t('已忽略无效项：', 'Ignored: ') + rejected.join(' '));
    }
  }
  function remove(handle: string) {
    save(accounts.filter(h => h !== handle));
    if (focus === handle) setFocus('');
  }
  function toggleReplies(next: boolean) {
    setReplies(next);
    try { setScopedItem(repliesKey, next ? '1' : '0'); } catch { /* the choice still applies to this session */ }
  }
  function step(e: KeyboardEvent) {
    if (e.key !== 'ArrowDown' && e.key !== 'ArrowUp') return;
    const items = [...(panel.current?.querySelectorAll<HTMLElement>('.x17-input,.x17-row,.x17-reply input') ?? [])];
    if (!items.length) return;
    const i = items.indexOf(document.activeElement as HTMLElement), dir = e.key === 'ArrowDown' ? 1 : -1;
    items[(i + dir + items.length) % items.length].focus();
    e.preventDefault();
  }

  const fastest = error ? null : fastestRtt(accounts.flatMap(h => info.get(h) ?? []), now);
  const readState = xReadState((focus ? [focus] : accounts).map(h => info.get(h)), !!error);
  const rows = current.filter(shows);
  const checked = paused ? last : value?.checked || last;
  const delayed = !!checked && (now - checked > 90000 || !!value?.stale);
  const status = paused ? t('已暂停', 'Paused') : !online ? t('离线', 'Offline') : delayed ? t('数据延迟', 'Delayed') : '';
  const number = new Intl.NumberFormat(en ? 'en' : 'zh-CN', { notation: 'compact' });
  const when = (ms: number) => new Date(ms).toLocaleString(en ? 'en-GB' : 'zh-CN', {
    month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', second: '2-digit', hour12: false,
  });

  const form = (
    <form className="x17-add" onSubmit={add}>
      <div>
        <input className="x17-input" value={draft} maxLength={200} autoComplete="off" spellCheck={false}
          aria-label={t('添加 X 账号', 'Add an X account')} aria-invalid={!!problem}
          placeholder={t('@用户名 或 x.com 链接', '@username or x.com link')}
          onChange={e => { setDraft(e.target.value); setProblem(''); }} />
        <button type="submit" disabled={!draft.trim()}><Plus size={14} />{t('添加', 'Add')}</button>
      </div>
      {problem && <small role="alert">{problem}</small>}
    </form>
  );

  function line(handle: string) {
    const a = info.get(handle);
    if (!a || a.kind === 'pending') return { tone: 'wait', text: t('等待首次检查', 'Waiting for first check') };
    if (a.unresolvable) return { tone: 'off', text: t('暂时无法解析，稍后自动重试', 'Unavailable, will retry later') };
    if (!a.ok) {
      const reason = a.kind === 'limited' ? t('数据源限流', 'Source rate limited')
        : a.kind === 'not_found' ? t('数据源未找到账号或时间线', 'Account or timeline not found')
        : a.kind === 'timeout' ? t('数据源请求超时', 'Source timed out')
        : a.kind === 'network' ? t('无法连接数据源', 'Source unreachable')
        : a.kind === 'format' ? t('数据源响应格式异常', 'Unexpected source response')
        : t('数据源返回错误', 'Source returned an error');
      return { tone: 'retry', text: reason + t(' · 等待重试', ' · Waiting to retry') };
    }
    return { tone: 'ok', text: a.lastPostAt ? t('最近发推 ', 'Last post ') + formatAgo(a.lastPostAt, now, en) : t('暂无推文', 'No posts yet') };
  }

  return (
    <section className={'x17' + (visible ? ' chosen' : '')}>
      <header>
        <div>
          <strong>{label}</strong>
          {fastest !== null && (
            <small className="x17-speed" data-tone={speedTone(fastest)}
              title={t('最近成功检查中最快的往返耗时', 'Fastest round trip among successful checks')}>
              {t('最快 ', 'Fastest ')}{formatMs(fastest)}
            </small>
          )}
          <small title={t('定时更新 · 每 30 秒', 'Periodic refresh · every 30 seconds')}>
            {status} {checked ? new Date(checked).toLocaleTimeString([], { hour12: false }) : '—'}
          </small>
        </div>
        <button ref={trigger} className="x17-menu" aria-expanded={open} aria-haspopup="dialog" aria-controls={panelId}
          title={t('监控账号', 'Monitored accounts')} onClick={() => setOpen(v => !v)}>
          <Users size={15} />
          <span>{accounts.length}</span>
          <ChevronDown size={13} aria-hidden="true" />
        </button>
        <button title={paused ? t('继续', 'Resume') : t('暂停', 'Pause')} onClick={() => pause(!paused)}>
          {paused ? <Play size={15} /> : <Pause size={15} />}
        </button>
        {open && (
          <aside id={panelId} ref={panel} className="x17-panel" role="dialog" aria-label={t('监控账号', 'Monitored accounts')} onKeyDown={step}>
            {form}
            {accounts.length > 0 && (
              <ul>
                <li>
                  <button className="x17-row x17-all" aria-pressed={!focus} onClick={() => setFocus('')}>
                    <span className="x17-av" aria-hidden="true"><Users size={14} /></span>
                    <span className="x17-who"><b>{t('全部账号', 'All accounts')}</b><small>{accounts.length} / {maxAccounts}</small></span>
                  </button>
                </li>
                {accounts.map(h => {
                  const a = info.get(h), state = line(h);
                  const rtt = error ? null : successfulRtt(a, now);
                  return (
                    <li key={h}>
                      <button className="x17-row" aria-pressed={focus === h} onClick={() => setFocus(focus === h ? '' : h)}
                        title={a?.lastPostAt ? when(a.lastPostAt) : undefined}>
                        <Avatar src={a?.avatar ?? ''} name={h} />
                        <span className="x17-who">
                          <b><i className="x17-dot" data-tone={state.tone} />@{h}</b>
                          <small>{state.text}</small>
                        </span>
                        {rtt !== null && (
                          <span className="x17-lat" data-tone={speedTone(rtt)}
                            title={t('最近一次成功检查的往返耗时', 'Round trip of the latest successful check')}>
                            {formatMs(rtt)}
                          </span>
                        )}
                      </button>
                      <button className="x17-drop" aria-label={t('移除 @', 'Remove @') + h} title={t('移除', 'Remove')} onClick={() => remove(h)}>
                        <X size={14} />
                      </button>
                    </li>
                  );
                })}
              </ul>
            )}
            <label className="x17-reply">
              <input type="checkbox" checked={replies} onChange={e => toggleReplies(e.target.checked)} />
              {t('显示回复', 'Show replies')}
            </label>
          </aside>
        )}
      </header>
      {!paused && online && (delayed || readState === 'failed') ? (
        <button onClick={() => retry(v => v + 1)}>{rows.length
          ? t('部分动态未能更新，保留已读取内容 · 重试', 'Some posts could not refresh · Retry')
          : t('更新异常 · 重试', 'Update issue · Retry')}</button>
      ) : pending > 0 ? (
        <button onClick={() => { merge(); ref.current?.scrollTo(0, 0); }}>{pending} {t('条新推文', 'new posts')}</button>
      ) : null}
      <div ref={ref} onScroll={e => { if (!paused && e.currentTarget.scrollTop <= 1 && value && current !== value.data) merge(); }}>
        {!accounts.length ? (
          <div className="x17-empty">
            <Users size={22} aria-hidden="true" />
            <b>{t('添加要监控的 X 账号', 'Add X accounts to monitor')}</b>
            <small>{t('新推文每 30 秒检查一次，并显示各账号的请求耗时。', 'New posts are checked every 30 seconds, with the request time of each account.')}</small>
            {form}
          </div>
        ) : !rows.length ? (
          busy && !paused && !current.length
            ? <div className="wire-loading" role="status" aria-label={t('正在读取', 'Loading')} />
            : <p>{only ? t('推文暂不支持收藏', 'Saving posts is not supported') : readState === 'failed' ? t('暂时无法确认是否有推文', 'Could not check for posts') : readState === 'pending' ? t('等待首次检查', 'Waiting for first check') : words.length ? t('暂无匹配推文', 'No matching posts') : focus ? t('该账号暂无推文', 'No posts from this account') : t('暂无推文', 'No posts')}</p>
        ) : null}
        {rows.map(p => {
          const link = p.url, quoted = p.quote, text = p.text;
          return (
            <article key={p.account + p.id}>
              <small>
                <time title={new Date(p.time).toISOString()}>{when(p.time)}</time>
                {' · '}@{p.account}
                {p.isRepost && <span className="x17-tag"><Repeat2 size={11} />{t('转推 @', 'Repost @')}{p.author.handle}</span>}
                {p.isReply && <span className="x17-tag">{t('回复', 'Reply')}</span>}
              </small>
              {text && <p>{text}</p>}
              {quoted && (
                <a className="x17-quote" href={quoted.url} target="_blank" rel="noopener noreferrer">
                  <b>{quoted.name || '@' + quoted.handle}</b> <small>@{quoted.handle}</small>
                  <span>{quoted.text}</span>
                </a>
              )}
              {p.media.length > 0 && (
                <div className="x17-media" data-count={p.media.length}>
                  {p.media.map(m => (
                    <a key={m.url} href={link} target="_blank" rel="noopener noreferrer" aria-label={m.kind === 'video' ? t('在 X 打开视频', 'Open video on X') : t('在 X 打开图片', 'Open image on X')}>
                      <img src={m.thumb} alt="" loading="lazy" referrerPolicy="no-referrer" />
                      {m.kind === 'video' && <span aria-hidden="true"><Play size={16} /></span>}
                    </a>
                  ))}
                </div>
              )}
              <small className="x17-stats">
                <span title={t('点赞', 'Likes')}><Heart size={12} />{number.format(p.metrics.likes)}</span>
                <span title={t('转推', 'Reposts')}><Repeat2 size={12} />{number.format(p.metrics.reposts)}</span>
                <span title={t('浏览', 'Views')}><Eye size={12} />{number.format(p.metrics.views)}</span>
              </small>
              <div className="line17">
                <a href={link} target="_blank" rel="noopener noreferrer">{t('原文', 'Source')} ↗</a>
                <button title={t('复制链接', 'Copy link')}
                  onClick={() => navigator.clipboard.writeText(link).then(() => confirmCopy(p.account + p.id)).catch(() => window.prompt('URL', link))}>
                  {copied === p.account + p.id ? <span role="status">{t('已复制', 'Copied')}</span> : <Copy size={15} />}
                </button>
                <button title={t('定位图表', 'Locate')} onClick={() => locate(p.time)}><Crosshair size={14} /></button>
                <button aria-label={t('AI 解读', 'Analyze')} title={t('AI 解读', 'Analyze')}
                  onClick={() => analyze(`${t('解读推文', 'Analyze post')} · ${new Date(p.time).toLocaleString(en ? 'en-GB' : 'zh-CN', { dateStyle: 'medium', timeStyle: 'long' })} · @${p.account}\n${text}\n${link}`)}>
                  <Sparkles size={14} />{t('AI 解读', 'Analyze')}
                </button>
              </div>
            </article>
          );
        })}
      </div>
    </section>
  );
}
