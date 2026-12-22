import { useEffect, useMemo, useRef, useState, useSyncExternalStore, type ReactNode } from 'react';
import { Bell, BookOpen, Brain, Cable, CalendarClock, CandlestickChart, ChevronDown, ChevronLeft, ChevronRight, CircleUserRound, ClipboardList, Database, Ellipsis, FileText, FlaskConical, Globe, History, KeyRound, Layers, type LucideIcon, Newspaper, NotebookPen, Search, Settings, Sparkles, SunMoon, UserRound, Wallet, X } from 'lucide-react';
import { workspaceMode } from '@coink/edition';
import { groups } from '../../../packages/terminal/navigation';
import { pathRoute } from '../../../packages/terminal/Desk17';
import { ThemeToggle } from '../../../packages/ui/ThemeToggle';
import { api } from '../../api';
import { setLanguage, useLanguage, useText } from '../../language';
import { readNotificationList } from '../../notification-responses';
import { change, chartButton, chartFrame, useChart } from './chart-frame';
import { useShell } from './shell';
import './mobile.css';

type Tab = 'chart' | 'data' | 'ai' | 'news' | 'menu' | 'view';
const phone = matchMedia('(max-width: 768px)');
const onPhone = (listener: () => void) => { phone.addEventListener('change', listener); return () => phone.removeEventListener('change', listener); };
const pages = groups.flatMap(group => group.pages).filter(([id]) => !['workspace', 'news'].includes(id) && (workspaceMode.hosted || id !== 'developer'));
// Two more pages open from inside others, so the menu does not list them.
const titles = [...pages, ['alerts', '条件预警', 'Alerts'], ['backtest', '策略实验室', 'Strategies']];
const icons: Record<string, LucideIcon> = { history: History, reports: FileText, memory: Brain, account: Layers, plans: ClipboardList, strategies: FlaskConical, journal: NotebookPen, inbox: Bell, automations: CalendarClock, developer: Cable };
const view = () => { const id = new URLSearchParams(location.search).get('view'); return titles.some(page => page[0] === id) ? id! : ''; };
const here = (): Tab => location.hash === '#menu' ? 'menu' : view() ? 'view' : pathRoute();

/** The workspace already follows the address bar, so the tab bar moves it the same way Back and Forward do. */
function visit(path: string) {
  if (location.pathname + location.search + location.hash !== path) history.pushState(null, '', path);
  window.dispatchEvent(new PopStateEvent('popstate'));
}
const menu = () => visit(location.pathname + location.search + '#menu');
const top = (selector: string) => document.querySelector<HTMLElement>('.d17-top ' + selector);

function useAddress() {
  const [address, set] = useState(() => location.href);
  useEffect(() => {
    const sync = () => set(location.href);
    window.addEventListener('popstate', sync);
    // The workspace also moves by itself, for example from a story to its candle.
    const watch = new MutationObserver(sync);
    const start = window.setInterval(() => {
      const nav = document.querySelector('.d17-top nav'), stack = document.querySelector('.d17-stack');
      if (!nav || !stack) return;
      clearInterval(start);
      watch.observe(nav, { subtree: true, attributes: true, attributeFilter: ['data-current'] });
      watch.observe(stack, { attributes: true, attributeFilter: ['hidden'] });
      sync();
    }, 200);
    return () => { clearInterval(start); watch.disconnect(); window.removeEventListener('popstate', sync); };
  }, []);
  return address;
}
function useTerminalName() {
  const [name, set] = useState(() => document.documentElement.dataset.terminal ?? 'dark');
  useEffect(() => {
    const watch = new MutationObserver(() => set(document.documentElement.dataset.terminal ?? 'dark'));
    watch.observe(document.documentElement, { attributes: true, attributeFilter: ['data-terminal'] });
    return () => watch.disconnect();
  }, []);
  return name;
}

export function MobileShell() {
  const next = useShell() === 'next', small = useSyncExternalStore(onPhone, () => phone.matches);
  return next && small ? <Phone /> : <Off />;
}
/** Give the chart its own bars back. */
function Off() { useChart(false); return null; }

function Phone() {
  const t = useText(), address = useAddress();
  const tab = useMemo(here, [address]);
  const chart = useChart(true);
  const [ready, begin] = useState(false);
  useEffect(() => {
    const root = document.getElementById('root')!;
    root.dataset.tab = tab;
    return () => { delete root.dataset.tab; };
  }, [tab]);
  useEffect(() => {
    const root = document.getElementById('root')!;
    root.toggleAttribute('data-phone', ready);
    return () => root.removeAttribute('data-phone');
  }, [ready]);
  useEffect(() => {
    if (ready) return;
    const timer = window.setInterval(() => { if (document.querySelector('.app17')) { clearInterval(timer); begin(true); } }, 100);
    return () => clearInterval(timer);
  }, [ready]);
  useEffect(() => {
    // A tap on the dimmed page closes the tool sheet and returns to its button.
    const shade = (event: MouseEvent) => { if (event.target instanceof HTMLDetailsElement && event.target.matches('.d17-link > details')) event.target.open = false; };
    const closed = (event: Event) => {
      const el = event.target;
      if (el instanceof HTMLDetailsElement && el.matches('.d17-link > details') && !el.open && (!document.activeElement || document.activeElement === document.body || el.contains(document.activeElement)))
        document.querySelector<HTMLElement>('.sh-tools')?.focus();
    };
    document.addEventListener('click', shade);
    document.addEventListener('toggle', closed, true);
    return () => { document.removeEventListener('click', shade); document.removeEventListener('toggle', closed, true); };
  }, []);
  useEffect(() => {
    // iOS zooms into any field below 16px. This stops only that: a pinch still zooms there.
    const meta = document.querySelector<HTMLMetaElement>('meta[name=viewport]');
    if (!meta || !CSS.supports('-webkit-touch-callout', 'none')) return;
    const before = meta.content;
    meta.content = before + ',maximum-scale=1';
    return () => { meta.content = before; };
  }, []);
  if (!ready) return null;
  const items: [Tab, string, LucideIcon, () => void][] = [
    ['chart', t('首页', 'Home'), CandlestickChart, () => visit('/chart')],
    ['data', t('数据', 'Data'), Database, () => visit('/data')],
    ['ai', 'AI', Sparkles, () => visit('/ai')],
    ['news', t('资讯', 'News'), Newspaper, () => visit('/news')],
    ['menu', t('我的', 'Me'), CircleUserRound, menu],
  ];
  const lit: Tab = tab === 'view' ? 'menu' : tab;
  return <>
    {tab === 'chart' && <ChartHead frame={chart.frame} covered={chart.covered} />}
    {tab === 'data' && <PageHead title={t('数据市场', 'Data market')}><WalletButton /></PageHead>}
    {tab === 'news' && <PageHead title={t('新闻资讯', 'News')} />}
    {tab === 'view' && <PageHead title={(([, zh, en]) => t(zh, en))(titles.find(page => page[0] === view())!)} back={menu} />}
    {tab === 'menu' && <MenuPage />}
    <nav className="sh-tabs" aria-label={t('主导航', 'Main navigation')}>
      {items.map(([id, label, Icon, go]) => <button key={id} type="button" aria-current={lit === id ? 'page' : undefined} onClick={go}>
        <Icon size={22} strokeWidth={lit === id ? 2 : 1.6} aria-hidden="true" /><span>{label}</span>
      </button>)}
    </nav>
  </>;
}

function PageHead({ title, back, children }: { title: string; back?: () => void; children?: ReactNode }) {
  const t = useText();
  return <header className="sh-head sh-head-page" data-root={back ? undefined : true}>
    {back && <button type="button" className="sh-round" aria-label={t('返回', 'Back')} onClick={back}><ChevronLeft size={21} aria-hidden="true" /></button>}
    <h1>{title}</h1>
    {children}
  </header>;
}
function useWallet() {
  const [wallet, set] = useState('');
  useEffect(() => {
    const el = top('.wallet2');
    if (!el) return;
    const read = () => set(/0x/.test(el.textContent ?? '') ? el.textContent!.trim() : '');
    read();
    const watch = new MutationObserver(read);
    watch.observe(el, { childList: true, subtree: true, characterData: true });
    return () => watch.disconnect();
  }, []);
  return wallet;
}
function WalletButton() {
  const t = useText(), wallet = useWallet();
  return <button type="button" className="sh-wallet" onClick={() => top('.wallet2')?.click()}><Wallet size={16} aria-hidden="true" />{wallet || t('连接钱包', 'Connect')}</button>;
}

const money = (value: number) => value.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: value < 1 ? 6 : value < 10 ? 4 : 2 });
const signed = (value: number) => (value > 0 ? '+' : value < 0 ? '−' : '') + Math.abs(value).toFixed(2) + '%';

function ChartHead({ frame, covered }: { frame?: ReturnType<typeof useChart>['frame']; covered: boolean }) {
  const t = useText(), quote = change(frame);
  const [picking, pick] = useState(false);
  const opener = useRef<HTMLButtonElement>(null);
  const status = !frame ? t('连接中', 'Connecting') : frame.replay ? t('回放中', 'Replay') : frame.connected ? (frame.rtt ? Math.round(frame.rtt) + ' ms' : t('在线', 'Online')) : t('离线', 'Offline');
  return <header className="sh-head sh-head-chart" data-covered={covered || undefined}>
    <button ref={opener} type="button" className="sh-market" aria-haspopup="dialog" aria-label={t('切换币种', 'Change market') + (frame ? ' · ' + frame.symbol : '')} onClick={() => pick(true)}>
      <strong>{frame?.base ?? '—'}{frame && <span>/{frame.symbol.slice(frame.base.length).replace(/^[-/_]/, '')}</span>}<ChevronDown size={16} aria-hidden="true" /></strong>
      <small><i data-live={!!frame?.connected && !frame.replay} />{frame && exchange(frame.venue) + ' ' + (frame.kind === 'spot' ? t('现货', 'Spot') : t('永续', 'Perp')) + ' · '}{status}</small>
    </button>
    <div className="sh-price">{quote && <><strong data-move={quote.percent < 0 ? 'down' : 'up'}>{money(quote.price)}</strong><small data-move={quote.percent < 0 ? 'down' : 'up'}>{signed(quote.percent)} <em>{quote.span}</em></small></>}</div>
    <button type="button" className="sh-round sh-tools" aria-haspopup="true" aria-label={t('看盘工具', 'Chart tools')} onClick={event => {
      event.stopPropagation();
      const sheet = document.querySelector<HTMLDetailsElement>('.d17-link > details');
      if (!sheet) return;
      sheet.querySelector<HTMLElement>('.d17-pop')!.dataset.title = t('看盘工具', 'Chart tools');
      sheet.open = true;
      // The first two entries only move desktop windows; this layout leaves them out.
      requestAnimationFrame(() => sheet.querySelector<HTMLElement>('.d17-pop > button:nth-child(n+3)')?.focus({ preventScroll: true }));
    }}><Ellipsis size={20} aria-hidden="true" /></button>
    {picking && <Markets current={frame?.base} close={() => { pick(false); opener.current?.focus({ preventScroll: true }); }} />}
  </header>;
}
const exchange = (venue: string) => { const name = venue.replace(/spot$/, ''); return { okx: 'OKX', mexc: 'MEXC', htx: 'HTX' }[name] ?? name.charAt(0).toUpperCase() + name.slice(1); };

type Quote = { id: string; name: string; symbol: string; price: number; change: number };
const pegged = new Set(['USDT', 'USDC', 'DAI', 'USDE', 'USDS', 'FDUSD', 'PYUSD', 'USD1', 'TUSD']);
/** The chart's own list of every coin it can draw. */
const everyCoin = () => chartButton('.coin-btn')?.click();
function showCoin(symbol: string) {
  const frame = chartFrame()?.contentWindow;
  if (!frame) return void location.assign(`/?view=workspace&symbol=${symbol}USDT&interval=1h`);
  // The same address change the chart's own market picker makes.
  const url = new URL(frame.location.href);
  url.searchParams.set('coin', symbol);
  url.searchParams.delete('instrument');
  frame.location.assign(url.href);
}

function Markets({ current, close }: { current?: string; close: () => void }) {
  const t = useText(), box = useRef<HTMLDialogElement>(null);
  const [rows, setRows] = useState<Quote[]>(), [query, search] = useState(''), [order, sort] = useState<'cap' | 'up' | 'down'>('cap');
  useEffect(() => {
    let active = true;
    const load = () => api<{ rows: Quote[] }>('/public/tape').then(({ rows: list }) => { if (active) setRows(list.filter(row => !pegged.has(row.symbol) && row.price > 0)); })
      // Without quotes there is nothing this list adds to the chart's own.
      .catch(() => { if (active && !rows) { close(); everyCoin(); } });
    void load();
    const timer = setInterval(() => { if (!document.hidden) void load(); }, 30000);
    return () => { active = false; clearInterval(timer); };
  }, []);
  useEffect(() => { box.current?.showModal(); }, []);
  const q = query.trim().toUpperCase();
  const shown = useMemo(() => {
    const list = (rows ?? []).filter(row => !q || row.symbol.includes(q) || row.name.toUpperCase().includes(q));
    return order === 'cap' ? list : [...list].sort((a, b) => order === 'up' ? b.change - a.change : a.change - b.change);
  }, [rows, q, order]);
  return <dialog ref={box} className="sh-sheet" aria-label={t('选择币种', 'Choose a market')} onClose={close} onClick={event => { if (event.target === event.currentTarget) event.currentTarget.close(); }}>
    <div className="sh-sheet-body">
      <header><h2>{t('选择币种', 'Markets')}</h2><button type="button" className="sh-round" aria-label={t('关闭', 'Close')} onClick={() => box.current?.close()}><X size={19} aria-hidden="true" /></button></header>
      <label className="sh-search"><Search size={18} aria-hidden="true" /><input type="search" value={query} onChange={event => search(event.target.value)} enterKeyHint="search" autoComplete="off" spellCheck={false} aria-label={t('搜索币种', 'Search coins')} placeholder={t('搜索币种', 'Search coins')} /></label>
      <div className="sh-sort" role="group" aria-label={t('排序', 'Sort')}>
        {([['cap', t('主流', 'Major')], ['up', t('涨幅', 'Gainers')], ['down', t('跌幅', 'Losers')]] as const).map(([id, label]) => <button key={id} type="button" aria-pressed={order === id} onClick={() => sort(id)}>{label}</button>)}
      </div>
      <ul>
        {shown.map(row => <li key={row.id}><button type="button" aria-current={row.symbol === current || undefined} onClick={() => { box.current?.close(); if (row.symbol !== current) showCoin(row.symbol); }}>
          <img src={`/order-flow-assets/coins/${row.symbol.toLowerCase()}.svg`} alt="" width={32} height={32} onError={event => { event.currentTarget.style.visibility = 'hidden'; }} />
          <span><b>{row.symbol}</b><small>{row.name}</small></span>
          <span><b>{money(row.price)}</b><small data-move={row.change < 0 ? 'down' : 'up'}>{signed(row.change)}</small></span>
        </button></li>)}
        <li><button type="button" className="sh-every" onClick={() => { box.current?.close(); everyCoin(); }}>{t('查看全部可看盘币种', 'All chart markets')}<ChevronRight size={17} aria-hidden="true" /></button></li>
      </ul>
    </div>
  </dialog>;
}

type Person = { displayName: string; email?: string };
function usePerson() {
  const [person, set] = useState<Person>();
  useEffect(() => {
    if (!workspaceMode.hosted) return;
    let active = true;
    const load = () => api<{ user: Person }>('/auth/me').then(({ user }) => { if (active) set(user); }).catch(() => {});
    void load();
    window.addEventListener('focus', load);
    return () => { active = false; window.removeEventListener('focus', load); };
  }, []);
  return person;
}
const initial = (name: string) => (Array.from(name.trim())[0] ?? 'C').toUpperCase();

function Row({ Icon, label, note, go, href, children }: { Icon?: LucideIcon; label: string; note?: string; go?: () => void; href?: string; children?: ReactNode }) {
  const body = <>{Icon && <Icon size={21} strokeWidth={1.7} aria-hidden="true" />}<span>{label}</span>{note && <small>{note}</small>}</>;
  if (children) return <div className="sh-row">{body}{children}</div>;
  return href ? <a className="sh-row" href={href}>{body}<ChevronRight size={18} aria-hidden="true" /></a>
    : <button type="button" className="sh-row" onClick={go}>{body}<ChevronRight size={18} aria-hidden="true" /></button>;
}

function MenuPage() {
  const t = useText(), lang = useLanguage(), person = usePerson(), theme = useTerminalName();
  const wallet = useWallet(), [unread, setUnread] = useState(0);
  useEffect(() => { let active = true; void api('/notifications').then(readNotificationList).then(list => { if (active) setUnread(list.unreadCount); }).catch(() => {}); return () => { active = false; }; }, []);
  // These three actions live in the workspace's own account menu.
  const account = (match: RegExp) => [...document.querySelectorAll<HTMLElement>('.d17-top > details:last-of-type .d17-pop button')].find(el => match.test(el.textContent ?? ''))?.click();
  const preferences = () => account(/偏好、模型|Preferences & models/);
  const settings = () => { if (workspaceMode.hosted) window.dispatchEvent(new Event('coink:account-settings')); else preferences(); };
  return <section className="sh-page" aria-label={t('我的', 'Me')}>
    <header className="sh-mine"><h1>{t('我的', 'Me')}</h1><button type="button" className="sh-round" aria-label={t('消息中心', 'Inbox') + (unread ? ' · ' + unread : '')} onClick={() => visit('/?view=inbox')}><Bell size={21} aria-hidden="true" />{unread > 0 && <i className="sh-dot" />}</button></header>
    <button type="button" className="sh-profile" onClick={settings}>
      <span className="sh-avatar" aria-hidden="true">{initial(person?.displayName ?? 'C')}</span>
      <span><strong>{person?.displayName ?? t('本地工作区', 'Local workspace')}</strong><small>{workspaceMode.hosted ? t('邀请内测', 'Invite beta') : t('社区版', 'Community')}</small></span>
      <ChevronRight size={20} aria-hidden="true" />
    </button>
    <div className="sh-card">
      {workspaceMode.hosted && <Row Icon={UserRound} label={t('账户设置', 'Account settings')} go={settings} />}
      <Row Icon={Settings} label={t('偏好、模型与用量', 'Preferences & models')} go={preferences} />
      <Row Icon={Wallet} label={t('钱包', 'Wallet')} note={wallet || t('未连接', 'Not connected')} go={() => top('.wallet2')?.click()} />
      <Row Icon={KeyRound} label={t('我的资产与数据源密钥', 'Assets & data keys')} go={() => { visit('/data'); account(/我的资产|My assets/); }} />
    </div>
    {groups.map(({ label, pages: rows }) => {
      const shown = rows.filter(([id]) => pages.some(page => page[0] === id));
      return shown.length > 0 && <div key={label[0]}>
        <h2>{t(label[0], label[1])}</h2>
        <div className="sh-card">{shown.map(([id, zh, en]) => <Row key={id} Icon={icons[id]} label={t(zh, en)} go={() => visit('/?view=' + id)} />)}</div>
      </div>;
    })}
    <h2>{t('界面', 'Interface')}</h2>
    <div className="sh-card">
      <Row Icon={SunMoon} label={t('外观', 'Appearance')} note={theme === 'dark' ? t('曜石黑', 'Obsidian') : t('纸白', 'Paper')}>
        <ThemeToggle theme={theme} select={() => top('.theme-toggle')?.click()} />
      </Row>
      <button type="button" className="sh-row" onClick={() => setLanguage(lang === 'zh' ? 'en' : 'zh')}><Globe size={21} strokeWidth={1.7} aria-hidden="true" /><span>{t('语言', 'Language')}</span><small>{lang === 'zh' ? '简体中文' : 'English'}</small><kbd>{lang.toUpperCase()}</kbd></button>
      <Row Icon={BookOpen} label={t('使用指南', 'Guide')} href={workspaceMode.guide(lang)} />
    </div>
  </section>;
}
