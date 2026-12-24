import './desk.css';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { ArrowUpRight, Check, Crosshair, Sparkles, Star } from 'lucide-react';
import { api } from '../../src/api';
import { useLanguage, useText } from '../../src/language';
import { getScopedItem, scopedStorageKey, setScopedItem } from '../../src/storage';
import { storyText } from './MarketNews';
import { matches } from './library';
import type { DeskSource } from './desk-window';
import { buildDesk, isKey, isKoreanTransfer, leading, type Action, type DeskItem, type Reason } from './desk';
import { excessAt, nextRead, readReaction, type Market, type MarketReaction, type Point } from './reaction';
import { signed, toneOf } from './returns';

const koreaKey = 'news.desk.hide-korean-transfers', seenKey = 'news.desk.seen', favoritesKey = 'coink:market-favorites';
type Scope = 'key' | 'watch' | 'exchange' | 'all';
type Props = { active: boolean; query: string; analyze: (s: string) => void; locate: (time: number, pair?: string, market?: Market) => void; readStory: (key: string, button: HTMLButtonElement) => void; onLatest: (text: string) => void };

/** Bases of the markets already starred in the market picker. The desk has no second watchlist to maintain. */
function starred(): string[] {
  try {
    const saved = JSON.parse(getScopedItem(favoritesKey) || '[]');
    const items: unknown[] = Array.isArray(saved) ? [] : saved?.items ?? [];
    return [...new Set(items.map(i => (i as { base?: unknown })?.base).filter((b): b is string => typeof b === 'string'))];
  } catch { return []; }
}
const readSeen = () => { try { const n = Number(getScopedItem(seenKey)); return Number.isFinite(n) && n > 0 ? n : 0; } catch { return 0; } };

export function NewsDesk({ active, query, analyze, locate, readStory, onLatest }: Props) {
  const t = useText(), en = useLanguage() === 'en';
  const [sources, setSources] = useState<DeskSource[]>(), [failed, setFailed] = useState(false), [version, retry] = useState(0);
  const [scope, setScope] = useState<Scope>('key'), [asset, setAsset] = useState(''), [open, setOpen] = useState(''), [shown, show] = useState(60);
  const [seen, setSeen] = useState(readSeen), [stars, setStars] = useState(starred);
  useEffect(() => {
    if (!active) return;
    setStars(starred());
    const controller = new AbortController();
    let busy = false;
    const load = () => {
      if (document.hidden || busy) return;
      busy = true;
      api<{ sources: DeskSource[] }>('/news/desk', { signal: controller.signal })
        .then(r => { setSources(r.sources); setFailed(false); })
        .catch(() => { if (!controller.signal.aborted) setFailed(true); })
        .finally(() => { busy = false; });
    };
    load();
    const timer = setInterval(load, 30_000);
    document.addEventListener('visibilitychange', load);
    return () => { controller.abort(); clearInterval(timer); document.removeEventListener('visibilitychange', load); };
  }, [active, version]);
  useEffect(() => {
    const sync = (e: StorageEvent) => {
      if (e.key === scopedStorageKey(seenKey)) setSeen(readSeen());
      if (e.key === scopedStorageKey(favoritesKey)) setStars(starred());
    };
    window.addEventListener('storage', sync);
    return () => window.removeEventListener('storage', sync);
  }, []);
  useEffect(() => show(60), [scope, asset, query]);

  const [quiet, setQuiet] = useState(() => { try { return getScopedItem(koreaKey) === '1'; } catch { return false; } });
  const hush = () => { setQuiet(!quiet); try { setScopedItem(koreaKey, quiet ? '0' : '1'); } catch { /* This view still changes. */ } };
  const markets = useRef(new Map<string, Market>());
  const all = useMemo(() => leading(buildDesk((sources ?? []).flatMap(s => s.data.map(story => ({ ...story, feed: s.feed }))), stars)), [sources, stars]);
  // Starred assets stay whatever the filter says.
  const routine = useMemo(() => all.filter(i => isKoreanTransfer(i) && !i.reasons.includes('watch')), [all]);
  const items = useMemo(() => quiet ? all.filter(i => !routine.includes(i)) : all, [all, routine, quiet]);
  const inScope = useCallback((i: DeskItem, s: Scope) => s === 'all' || (s === 'key' ? isKey(i) : i.reasons.includes(s)), []);
  const rows = items.filter(i => inScope(i, scope) && (!asset || i.assets.some(a => a.code === asset)) && (!query.trim() || [i.story, ...i.related].some(s => matches(s, query))));
  const fresh = items.filter(i => i.story.time > seen), freshKey = fresh.filter(isKey).length;
  const gaps = (sources ?? []).filter(s => !s.complete || s.failed);
  const name = (feed: string) => feed === 'equation' ? t('方程式新闻', 'Equation News') : '1ms';
  const clock = (n: number) => new Date(n).toLocaleTimeString([], { hour12: false, hour: '2-digit', minute: '2-digit' });
  const REASONS: Record<Reason, string> = { watch: t('自选', 'Watchlist'), major: t('重大', 'Major'), important: t('重要', 'Important'), exchange: t('交易所公告', 'Exchange notice'), security: t('安全事件', 'Security'), sources: t('多家报道', 'Widely reported') };
  const ACTIONS: Record<Action, string> = { list: t('上线', 'Listing'), delist: t('下架/终止支持', 'Delisting'), halt: t('暂停', 'Halt'), resume: t('恢复', 'Resume'), security: t('安全', 'Security'), regulation: t('监管', 'Regulation'), macro: t('宏观', 'Macro'), move: t('异动', 'Move') };
  const scopes: [Scope, string][] = [['key', t('要点', 'Key')], ['watch', t('自选', 'Watchlist')], ['exchange', t('交易所公告', 'Exchanges')], ['all', t('全部', 'All')]];
  const newestKey = items.find(isKey) ?? items[0];
  const brief = newestKey ? newestKey.story.eventTitle || storyText(newestKey.story, en).title : '';
  useEffect(() => onLatest(brief), [brief, onLatest]);
  const markSeen = () => { const newest = items[0]?.story.time ?? 0; setSeen(newest); try { setScopedItem(seenKey, String(newest)); } catch { /* This view still advances. */ } };
  const divider = seen ? rows.findIndex(i => i.story.time <= seen) : -1;

  return <section className="desk18" aria-label={t('新闻要点', 'News desk')}>
    <div className="desk18-top">
      <div role="status">
        {!sources ? failed ? t('暂时无法读取快讯', 'Feed unavailable') : t('正在读取近 24 小时快讯…', 'Loading the last 24 hours…') : <>
          <strong>{seen ? t(`上次查看后 ${freshKey} 条要点`, `${freshKey} key since you last looked`) : t(`近 24 小时 ${freshKey} 条要点`, `${freshKey} key in 24 hours`)}</strong>
          <small>{t(`从 ${fresh.length} 条快讯中筛出`, `out of ${fresh.length} reports`)}{seen > 0 && ` · ${clock(seen)}`}</small>
        </>}
      </div>
      {!sources && failed && <button onClick={() => retry(n => n + 1)}>{t('重试', 'Retry')}</button>}
      {!!fresh.length && <button className="desk18-seen" onClick={markSeen}><Check size={14}/>{t('标记已看', 'Mark as seen')}</button>}
    </div>
    <div className="desk18-scopes">
      {scopes.map(([id, label]) => <button key={id} aria-pressed={scope === id} onClick={() => setScope(id)}>{label}<small>{items.filter(i => inScope(i, id)).length}</small></button>)}
      {!!routine.length && <button className="desk18-quiet" aria-pressed={quiet} onClick={hush} title={t('只影响 Upbit、Bithumb 的充值与提现公告；下架、交易暂停和自选币种始终显示', 'Upbit and Bithumb deposit and withdrawal notices only. Delistings, trading halts and starred assets always show')}>{quiet ? t('已隐藏韩所充提', 'Korean transfers hidden') : t('隐藏韩所充提', 'Hide Korean transfers')}<small>{routine.length}</small></button>}
      {asset && <button aria-pressed onClick={() => setAsset('')} aria-label={t(`取消 ${asset} 筛选`, `Clear ${asset} filter`)}>{asset} ×</button>}
    </div>
    {(!!gaps.length || failed && !!sources) && <p className="desk18-gap" role="status">{failed ? t('更新失败，显示上次结果。', 'Update failed. Showing the previous result.') : gaps.map(s => t(`${name(s.feed)} 只覆盖到 ${clock(s.from)}，更早的可能缺失。`, `${name(s.feed)} covers back to ${clock(s.from)} only.`)).join(' ')}</p>}
    <div className="desk18-list">
      {sources && !rows.length && <p>{scope === 'watch' && !stars.length ? t('在行情列表里收藏币种后，相关快讯会出现在这里。', 'Star markets in the market list to see their news here.') : t('没有符合条件的快讯', 'No matching reports')}</p>}
      {rows.slice(0, shown).map((i, n) => {
        const s = i.story, copy = storyText(s, en), title = s.feed === 'latest' ? s.eventTitle || s.title : copy.title, expanded = open === s.key;
        return <div key={s.key}>
          {n === divider && n > 0 && <div className="desk18-divider">{t('以下是上次已看过的', 'Seen last time')}</div>}
          <article data-open={expanded}>
            <button className="desk18-row" aria-expanded={expanded} onClick={() => setOpen(expanded ? '' : s.key)}>
              <time dateTime={new Date(s.time).toISOString()}>{clock(s.time)}</time>
              <span>
                <b>{title}</b>
                <small>
                  {i.reasons.map(r => <i key={r} data-reason={r}>{r === 'watch' && <Star size={11}/>}{r === 'sources' ? t(`${s.sources} 家报道`, `${s.sources} outlets`) : REASONS[r]}</i>)}
                  {i.action && i.action !== 'security' && <i>{ACTIONS[i.action]}</i>}
                  {s.source}{i.related.length > 0 && t(` · 另有 ${i.related.length} 条相关`, ` · ${i.related.length} related`)}
                </small>
              </span>
            </button>
            <div className="desk18-assets">{i.assets.slice(0, 4).map(a => <button key={a.code} aria-pressed={asset === a.code} data-inferred={a.inferred} title={a.inferred ? t('代码由标题识别，非来源标注', 'Read from the headline, not tagged by the source') : t('只看这个币种', 'Filter by asset')} onClick={() => setAsset(asset === a.code ? '' : a.code)}>{a.code}</button>)}</div>
            {expanded && <div className="desk18-body">
              <p>{(s.feed === 'latest' ? s.summary || s.original : copy.body) || t('来源没有提供正文，请打开原文。', 'No body text from the source. Open the original.')}</p>
              {i.related.map(r => <p key={r.key} className="desk18-related"><small>{clock(r.time)} · {name(r.feed)} · {r.source}</small>{storyText(r, en).title} <button onClick={e => readStory(r.key, e.currentTarget)}>{t('查看这条', 'Open this report')}</button></p>)}
              {i.assets.slice(0, 3).map(a => <Moves key={a.code + s.time} code={a.code} time={s.time} found={market => markets.current.set(a.code, market)}/>)}
              <div className="desk18-actions">
                <button onClick={() => locate(s.time, i.assets[0] && i.assets[0].code + 'USDT', markets.current.get(i.assets[0]?.code))}><Crosshair size={14}/>{t('定位 K 线', 'Show on chart')}</button>
                <button onClick={e => readStory(s.key, e.currentTarget)}>{t('详情', 'Details')}</button>
                {/^https?:\/\//i.test(s.url) && <a href={s.url} target="_blank" rel="noopener noreferrer">{t('原文', 'Source')}<ArrowUpRight size={13}/></a>}
                <button onClick={() => analyze(`${t('解读新闻', 'Analyze news')} · ${new Date(s.time).toISOString()} · ${s.source}\n${title}\n${s.summary || s.original}`)}><Sparkles size={14}/>{t('AI 解读', 'Analyze')}</button>
              </div>
            </div>}
          </article>
        </div>;
      })}
      {rows.length > shown && <button className="desk18-more" onClick={() => show(n => n + 60)}>{t('显示更多', 'Show more')} · {rows.length - shown}</button>}
    </div>
  </section>;
}

function Moves({ code, time, found }: { code: string; time: number; found: (market: Market) => void }) {
  const t = useText();
  const [value, set] = useState<MarketReaction | 'none' | 'error'>();
  const [attempt, again] = useState(0);
  useEffect(() => {
    const controller = new AbortController();
    let timer: ReturnType<typeof setTimeout> | undefined, retries = 0, held: MarketReaction | 'none' | undefined;
    const settle = (result: MarketReaction | 'none' | undefined) => {
      if (controller.signal.aborted) return;
      if (typeof result === 'object') found(result.market);
      held = result ?? held;                                     // a failed refresh keeps the last good reading
      set(held ?? 'error');
      const now = Date.now(), wait = nextRead(result, code, time, now, retries);
      if (wait === undefined) return;
      retries = wait === 30_000 ? retries + 1 : 0;
      timer = setTimeout(read, wait);
    };
    const read = () => void readReaction(code, time, controller.signal).then(r => settle(r ?? 'none'), () => settle(undefined));
    read();
    return () => { controller.abort(); clearTimeout(timer); };
  }, [code, time, attempt]);
  if (value === 'none') return <p className="desk18-moves-note">{code} · {t('Binance 现货与 OKX 永续均无该时刻行情', 'No Binance spot or OKX perpetual price at that minute')}</p>;
  if (value === 'error') return <p className="desk18-moves-note">{code} · {t('行情读取失败', 'Price unavailable')} <button onClick={() => again(n => n + 1)}>{t('重试', 'Retry')}</button></p>;
  const blank = [-15, 5, 15, 60];
  const cell = (key: number, p?: Point) => p?.status === 'ready' ? <td key={key} data-tone={toneOf(p.percent)}>{signed(p.percent)}</td> :
    <td key={key} data-tone="pending">{!value ? '…' : p?.status === 'pending' ? t('未到', 'Pending') : '—'}</td>;
  const line = (label: string, r?: { before: Point; points: Point[] }) => <tr><th scope="row">{label}</th>{r ? [r.before, ...r.points].map(p => cell(p.minutes, p)) : blank.map(m => cell(m))}</tr>;
  return <figure className="desk18-moves">
    <table>
      <thead><tr><th scope="col">{t('价格变动', 'Price change')}</th><th scope="col">{t('报道前 15 分', '15m before')}</th><th scope="col">{t('后 5 分', '5m after')}</th><th scope="col">{t('后 15 分', '15m after')}</th><th scope="col">{t('后 1 小时', '1h after')}</th></tr></thead>
      <tbody>{line(code, value)}{code !== 'BTC' && line('BTC', value?.btc)}
        {code !== 'BTC' && <tr className="desk18-excess"><th scope="row">{t('超额', 'vs BTC')}</th>{blank.map(m => { const x = value && excessAt(value, m); return <td key={m} data-tone={x === undefined ? 'pending' : toneOf(x)}>{x === undefined ? '—' : signed(x).replace('%', ' pp')}</td>; })}</tr>}</tbody>
    </table>
    {value && <figcaption>{value.symbol} · {t('基准为报道前最后一根已收盘 1 分钟线；超额为同一市场、同一时段减去 BTC。仅为时间先后，不代表由该新闻引起。', 'Base: last 1m close before the report; vs BTC uses the same market and window. Timing only, not proof of cause.')}</figcaption>}
  </figure>;
}
