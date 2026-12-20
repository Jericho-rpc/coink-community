import {Placeholder} from '../../src/ui/Loading';
import {Brand} from '../../src/ui/Brand';
import { CitationContext } from '../../src/ui/terminal/Citation';
import { THEMES } from '../../third-party/order-flow-screener/lib/theme';
import type { WalletSession } from '../../src/feeds/wallet';
import '../../src/terminal-ui.css';
import { AccountMenu, SettingsForm } from '@coink/edition';
import { configureTimeDisplay, formatMarketEvidenceTime } from '../../shared/market-time';
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import {
  Plus,
  Globe,
  Sun,
  Wallet,
  Bell,
  BookOpen,
  Settings,
  HelpCircle,
  ChevronRight,
  ChevronLeft,
  Check,
  X,
  Menu,
  ExternalLink,
  ChartNoAxesCombined,
  Cable,
} from 'lucide-react';
import Workspace from '../../src/components/Workspace';
import { ModelSettingsContext } from '../../src/components/ModelDestination';
import type { InstructionCandidate } from '../../src/components/ScopedInstructionControls';
import type { MemoryCorrectionRequest, MemoryCorrectionTarget } from '../../src/memory-correction';
import MarketPicker from '../../src/components/MarketPicker';
import { api, send, coin, type Item, type Market } from '../../src/api';
import { Modal, Spinner } from '../../src/components/UI';
import { loadFeature } from '../../src/components/LoadFeature';
import {
  getScopedItem,
  setScopedItem,
  storageScopeVersion,
  isGuestWorkspace,
  requestWorkspaceId,
} from '../../src/storage';
import { useLanguage, setLanguage, useText } from '../../src/language';
import '../../src/shell.css';
import '../../src/secondary.css';
import { readNotificationList } from '../../src/notification-responses';
import { readRecordSaved, readRecordWorkspace, type RecordKind } from '../../src/record-responses';
import { readAnalysisRecord } from '../../src/analysis-record-responses';
import { readPublicSettings, readSettingsSaved } from '../../src/settings-responses';
import { MarketContext } from '../../src/components/useLiveMarket';
import { defaultChoice, type MarketChoice } from '../../src/feeds/mapper';
import { bindStatePolling, createStatePolling, STATE_POLL_MS } from '../../src/state-polling';
import { initialResearchTarget } from '../../src/entry-context';
import { MARKET_INTERVALS, intervalDurationHint, chartInterval } from '../../shared/market-intervals';
import { PriceWatch } from '../../src/components/PriceWatch';
import { terminalThemes, useTerminalTheme } from '../../src/terminal-theme';
import { DeskLink, Surface, useDesk, routes } from '../../src/ui/terminal/Desk17';
import '../../src/desk17.css';
const ResearchDesk=loadFeature(async()=>({default:(await import('../../src/ui/terminal/ResearchDesk')).ResearchDesk}),'AI 研究');
const LiveResearch=loadFeature(async()=>({default:(await import('../../src/ui/terminal/ResearchDesk')).LiveResearch}),'AI 研究');
const ResearchStart=loadFeature(async()=>({default:(await import('../../src/ui/terminal/ResearchDesk')).ResearchStart}),'AI 研究');
import '../../src/ui/terminal/research.css';
import '../../src/ui/terminal/v18.css';
const Feeds17 = loadFeature(() => import('../../src/ui/terminal/Feeds17'), '新闻资讯');
import type { TerminalFrame, TerminalEvents } from '../../shared/terminal-feed';
import OrderFlowTerminal, { sharedSelection } from '../../src/components/OrderFlowTerminal';
import type { MapSend, MapSelection } from '../../src/components/LiquidityMap';
import { terminalTarget, readTerminalMarket } from '../../src/feeds/terminal';
import TerminalStats, { VenueTable } from '../../src/components/TerminalStats';

const GuestCharts = loadFeature(() => import('../../src/components/MultiChart'), '多图与指标');
const BrowserBacktest = loadFeature(() => import('../../src/components/BrowserBacktest'), '浏览器回测');
const MarketNews = loadFeature(
  async () => ({ default: (await import('../../src/ui/terminal/MarketNews')).MarketNews }),
  '市场资讯',
);
const AlertForm = loadFeature(() => import('../../src/components/AlertForm'), '条件预警');
const Management = loadFeature(() => import('../../src/components/Management'), '账户与交易记录');
const RecordForm = loadFeature(
  async () => ({ default: (await import('../../src/components/Management')).RecordForm }),
  '交易记录表单',
);
const StrategyStudio = loadFeature(() => import('../../src/components/StrategyStudio'), '策略实验室');
const AutomationCenter = loadFeature(
  () => import('../../src/components/AutomationCenter'),
  '自动任务与消息',
);
const MemoryWorkspace = loadFeature(() => import('../../src/components/MemoryWorkspace'), '个人记忆');
const ResearchReports = loadFeature(() => import('../../src/components/ResearchReports'), '研究报告');
const WalletHost = loadFeature(() => import('../../src/ui/terminal/WalletConnection'), '钱包');
const DataMarket = loadFeature(() => import('../../src/ui/terminal/DataMarket'), '数据市场');
const LiquidityMap = loadFeature(() => import('../../src/components/LiquidityMap'), '专业看盘');

const DeveloperCenter = loadFeature(() => import('../../src/components/DeveloperCenter'), 'API 与智能体');
const SessionLibrary = loadFeature(() => import('../../src/components/SessionLibrary'), '分析记录');
const SessionRemoval = loadFeature(
  async () => ({ default: (await import('../../src/components/SessionLibrary')).SessionRemoval }),
  '删除分析记录',
);

const groups = [
  { icon: ChartNoAxesCombined, label: ['行情', 'Markets'], pages: [['workspace', '专业看盘', 'Pro terminal']] },
  {
    icon: BookOpen,
    label: ['研究', 'Research'],
    pages: [
      ['history', '分析记录', 'Analysis'],
      ['reports', '研究报告', 'Reports'],
      ['news', '市场资讯', 'News'],
      ['memory', '个人记忆', 'Memory'],
    ],
  },
  {
    icon: Wallet,
    label: ['交易', 'Trading'],
    pages: [
      ['account', '持仓台账', 'Positions'],
      ['plans', '交易计划', 'Plans'],
      ['strategies', '策略实验室', 'Strategies'],
      ['journal', '交易复盘', 'Journal'],
    ],
  },
  {
    icon: Bell,
    label: ['消息', 'Messages'],
    pages: [
      ['inbox', '消息中心', 'Inbox'],
      ['automations', '定时提醒', 'Reminders'],
    ],
  },
  { icon: Cable, label: ['工具', 'Tools'], pages: [['developer', 'API 与智能体', 'API & agents']] },
];
function savedChoice(session: Item): MarketChoice {
  const snapshot = [...(session.messages ?? [])]
    .reverse()
    .find((m) => m.analysis?.chart?.symbol === session.symbol && m.analysis.chart.interval === session.interval)
    ?.analysis.chart.snapshot;
  const source = snapshot?.market?.exchange ?? snapshot?.source;
  return {
    source: ['binance', 'bybit', 'okx'].includes(source) ? source : 'auto',
    type: snapshot?.market?.type === 'perpetual' ? 'perpetual' : 'spot',
  };
}
function savedStudyMap(session: Item): MapSelection | undefined {
  const entries = session.messages ?? [];
  const item = entries.findLast((m: Item) => m.analysis?.chart || m.agent?.market || m.study);
  const chart = item?.analysis?.chart,
    market = chart?.snapshot?.market;
  const venue = market?.exchange + (market?.type === 'spot' ? 'spot' : '');
  const instrument = chart
    ? market?.exchangeSymbol
      ? venue + ':' + market.exchangeSymbol
      : undefined
    : (item?.agent?.market ?? item?.study?.market?.id);
  const tf = chart?.interval ?? item?.agent?.interval ?? item?.study?.tf ?? session.interval;
  const base = market?.base ?? item?.study?.market?.base ?? session.symbol.replace(/\/?(?:USDT|USD)$/, '');
  if (!base || !instrument || !instrument.includes(':') || ['1w', '1M'].includes(tf)) return;
  return { symbol: base + 'USDT', interval: tf, venue: instrument.split(':')[0], instrument };
}
function Toolbar({ label, page, children }: { label: string; page: string; children: ReactNode }) {
  const root = useRef<HTMLDivElement>(null),
    tabs = useRef<HTMLElement>(null),
    [compact, collapse] = useState(false),
    [open, expand] = useState(false),
    t = useText();
  useLayoutEffect(() => {
    const box = root.current!,
      nav = tabs.current!;
    const measure = () => {
      if (open) return;
      collapse(nav.scrollWidth > box.clientWidth + 1);
    };
    const watch = new ResizeObserver(measure);
    watch.observe(box);
    watch.observe(nav);
    measure();
    return () => watch.disconnect();
  }, [page, label, open]);
  useEffect(() => {
    const box = root.current!;
    const close = () => {
      expand(false);
      box.querySelectorAll<HTMLDetailsElement>('details[open]').forEach((el) => (el.open = false));
    };
    const outside = (e: Event) => {
      if (!box.contains(e.target as Node)) close();
    };
    const keys = (e: KeyboardEvent) => {
      const target = e.target;
      if (!(target instanceof HTMLElement) || target.matches('input,select,textarea')) return;
      const group = target.closest<HTMLDetailsElement>('details.terminal-group');
      if (!group || !['ArrowDown', 'ArrowUp', 'Home', 'End'].includes(e.key)) return;
      e.preventDefault();
      group.open = true;
      const items = Array.from(
        group.querySelectorAll<HTMLElement>('button:not(:disabled),select:not(:disabled),details>summary'),
      ).filter((el) => el.offsetWidth && el !== group.firstElementChild);
      const i = items.indexOf(target);
      const index =
        e.key === 'Home'
          ? 0
          : e.key === 'End'
            ? items.length - 1
            : e.key === 'ArrowDown'
              ? (i + 1) % items.length
              : i < 1
                ? items.length - 1
                : i - 1;
      items[index]?.focus();
    };
    box.addEventListener('keydown', keys);
    document.addEventListener('focusin', outside);
    const esc = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && box.querySelector('details[open],button[aria-expanded=true]')) {
        box.querySelector<HTMLElement>('details[open]>summary,button[aria-expanded=true]')?.focus();
        close();
      }
    };
    close();
    document.addEventListener('pointerdown', outside);
    document.addEventListener('keydown', esc);
    window.addEventListener('blur', close);
    return () => {
      box.removeEventListener('keydown', keys);
      document.removeEventListener('focusin', outside);
      document.removeEventListener('pointerdown', outside);
      document.removeEventListener('keydown', esc);
      window.removeEventListener('blur', close);
    };
  }, [page]);
  return (
    <div ref={root} className="terminal-nav" data-fold={compact} data-open={open}>
      {compact && (
        <button
          className="nav-more"
          aria-label={t('更多工具', 'More tools')}
          aria-expanded={open}
          onClick={() => expand(!open)}
        >
          <span aria-hidden="true">•••</span>
          {t('更多', 'More')}
        </button>
      )}
      <nav
        ref={tabs}
        aria-label={label}
        onClick={(e) => {
          const target = e.target as HTMLElement;
          if (
            target.closest('button') &&
            !target.closest('#coink-modules') &&
            !target.closest('[aria-pressed]')
          ) {
            expand(false);
            target.closest('details')?.removeAttribute('open');
          }
        }}
      >
        {children}
      </nav>
    </div>
  );
}
function ToolGroup({ label, children }: { label: string; children: ReactNode }) {
  return (
    <details
      className="terminal-group"
      name="terminal-tools"
      onToggle={(e) => {
        const el = e.currentTarget;
        if (!el.open) return;
        const rect = el.getBoundingClientRect();
        el.style.setProperty('--left', Math.max(6, Math.min(rect.left, window.innerWidth - 266)) + 'px');
      }}
    >
      <summary>{label}</summary>
      <div className="terminal-options">{children}</div>
    </details>
  );
}

export default function App() {
  useLayoutEffect(() => {
    // The native map reads its account-scoped display preferences on first load.
    const prefix = `coink-map:${requestWorkspaceId() ?? 'community'}:`;
    const key = prefix + 'hlm-app-v2';
    const applied = prefix + 'coink-compact-prints-v3';
    try {
      if (localStorage.getItem(applied)) return;
      const saved = JSON.parse(localStorage.getItem(key) || '{}');
      if (!saved || typeof saved !== 'object' || Array.isArray(saved)) return;
      const marks = saved.tradeBubbles ?? {};
      const liquidations = saved.liquidations ?? {};
      const defaultBubbles = marks.scale == null && marks.opacity == null;
      const defaultDiamonds = liquidations.scale == null;
      if (defaultBubbles || defaultDiamonds || !saved.absorption) {
        // A nonempty pre-v2 record switches on the legacy volume panel at first launch.
        if (!Object.keys(saved).length) saved.defaultsRev = 2;
        if (defaultBubbles) saved.tradeBubbles = { ...marks, scale: 0.5, opacity: 0.3 };
        if (defaultDiamonds) saved.liquidations = { ...liquidations, scale: 0.5 };
        // The native hover card includes the amount. Respect saved label choices.
        if (!saved.absorption) saved.absorption = { volume: false };
        localStorage.setItem(key, JSON.stringify(saved));
      }
      localStorage.setItem(applied, '1');
    } catch {
      // If storage is unavailable the map will read its own defaults.
    }
  }, []);
  const [guest] = useState(isGuestWorkspace);
  const [guestCharts, setGuestCharts] = useState<2 | 4>(2);
  const [entryTarget] = useState(() => {
    const entry = initialResearchTarget(),
      orderFlow = entry.view === 'order-flow';
    return {
      ...entry,
      orderFlow,
      view:
        guest || entry.view === 'news' || entry.view === 'liquidity' || orderFlow ? 'workspace' : entry.view,
    };
  });
  const [frame, setFrame] = useState<TerminalFrame>();
  const canDraw = !!frame?.rows.length && !!chartInterval(frame.interval);
  const [remote, setRemote] = useState(false);
  const [panelRequest, setPanelRequest] = useState(() =>
    !guest && new URLSearchParams(location.search).get('open') === 'research' ? 1 : 0,
  );
  const [autoLines, setAutoLines] = useState(false),
    [showStats, setShowStats] = useState(false);
  const [recordings, setRecordings] = useState(entryTarget.orderFlow);
  const [compare, setCompare] = useState(false);
  const [wireOpen, toggleWire] = useState(() => {
    try {
      return getScopedItem('coink:news-pane') === '1';
    } catch {
      return false;
    }
  });
  const [extraMarkets, setExtraMarkets] = useState(false);
  const [studies, setStudies] = useState(false);
  const stream = useRef<(events: TerminalEvents) => void>(() => {});
  const feed = sharedSelection(frame);
  const sendMap = useRef<MapSend>(() => {});
  const [choice, setChoice] = useState<MarketChoice>(defaultChoice);
  const [workspaceEpoch, setWorkspaceEpoch] = useState(0);
  const [memoryOpened, setMemoryOpened] = useState(false);
  const [memoryCandidate, setMemoryCandidate] = useState<InstructionCandidate | null>(null);
  const [memoryCorrection, setMemoryCorrection] = useState<MemoryCorrectionRequest | null>(null);
  const [view, setView] = useState(entryTarget.view);
  const [symbol, setSymbol] = useState(entryTarget.symbol);
  const [interval, setTimeframe] = useState(entryTarget.interval);
  const [data, setData] = useState<Item>({
    settings: { provider: 'local', accountBalance: 10000, riskPercent: 1 },
    plans: [],
    alerts: [],
    positions: [],
    journal: [],
    sessions: [],
  });
  const [session, setSessionState] = useState<Item | null>(null);
  const [modal, setModal] = useState<{ kind: string; item?: Item } | null>(null);
  const [notice, setNotice] = useState('');
  const [collapsed, setCollapsed] = useState(true);
  const [mobile, setMobile] = useState(false);
  const [bootError, setBootError] = useState('');
  const notifyTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  useEffect(() => {
    if (view === 'memory') setMemoryOpened(true);
  }, [view]);
  const toast = useCallback((s: string) => {
    setNotice(s);
    if (notifyTimer.current) clearTimeout(notifyTimer.current);
    notifyTimer.current = setTimeout(() => setNotice(''), 4500);
  }, []);
  useEffect(() => {
    if (modal) setNotice('');
  }, [modal]);
  useEffect(
    () => () => {
      if (notifyTimer.current) clearTimeout(notifyTimer.current);
    },
    [],
  );
  configureTimeDisplay(
    frame?.zone && view === 'workspace'
      ? {
          ...data.settings,
          timeZone: frame.zone === 'utc' ? 'UTC' : Intl.DateTimeFormat().resolvedOptions().timeZone,
        }
      : data.settings,
  );
  const { theme, mode, select: selectTheme } = useTerminalTheme(data.settings.theme);
  const [restoringSession, setRestoringSession] = useState(() => {
    try {
      return !guest && !entryTarget.explicitMarket && Boolean(getScopedItem('coink:active-session'));
    } catch {
      return false;
    }
  });
  const liveMarketActive = view === 'workspace' && !restoringSession;
  const [aiHost, setAIHost] = useState<HTMLDivElement | null>(null);
  const [citation, setCitation] = useState('');
  const [material, sendMaterial] = useState<{ body: string }>();
  const [wallet, connectWallet] = useState<WalletSession>();
  const [walletBalance, setWalletBalance] = useState('');
  const [walletStatus, setWalletStatus] = useState('');
  const [walletRequest, requestWallet] = useState(0);
  const showWallet = () => (guest ? location.assign('/?login=1') : requestWallet((v) => v + 1));
  const [search17, setSearch17] = useState('');
  const [offer, setOffer] = useState<import('../../shared/market-study').MarketStudy['offer']>();
  const signInFor = (feature: 'research' | 'data-market') => {
    const query = new URLSearchParams({
      view: 'workspace',
      open: feature,
      symbol: symbol.replace('/', ''),
      interval,
    });
    location.assign('/?login=1&next=' + encodeURIComponent('/?' + query.toString()));
  };
  const desk = useDesk(guest, () => setView('workspace'), signInFor);
  useEffect(() => {
    if (guest) return;
    const restore = () => {
      const next = initialResearchTarget().view;
      if (!['workspace', 'liquidity', 'order-flow', 'news'].includes(next)) setView(next);
    };
    window.addEventListener('popstate', restore);
    return () => window.removeEventListener('popstate', restore);
  }, [guest]);
  const analyze = (body: string) => {
    if (!guest && body) {
      setCitation(body);
      sendMaterial({ body });
    }
    desk.navigate('ai', desk.route === 'chart');
  };
  useEffect(() => {
    const invite = (e: Event) => {
      setOffer((e as CustomEvent).detail);
      desk.navigate('data', desk.route === 'chart');
    };
    window.addEventListener('coink:offer', invite);
    return () => window.removeEventListener('coink:offer', invite);
  });
  useEffect(() => {
    const menu = () => document.querySelector<HTMLDetailsElement>('details[name=desk17][open]');
    const outside = (e: Event) => {
      const current = menu();
      if (!current) return;
      current.querySelectorAll<HTMLDetailsElement>('details[open]').forEach((item) => {
        if (!item.contains(e.target as Node)) item.open = false;
      });
      if (!current.contains(e.target as Node)) current.open = false;
    };
    const position = () => {
      const current = menu(),
        panel = current?.querySelector<HTMLElement>('.d17-pop');
      if (!current || !panel) return;
      const rect = current.getBoundingClientRect();
      const left = panel.matches('.right') ? rect.right - panel.offsetWidth : rect.left;
      panel.style.left = Math.max(6, Math.min(innerWidth - panel.offsetWidth - 6, left)) + 'px';
      const y = document.querySelector('.d17-top')!.getBoundingClientRect().bottom;
      panel.style.top = y + 'px';
      panel.style.maxHeight = Math.max(44, innerHeight - y - 8) + 'px';
    };
    const key = (e: KeyboardEvent) => {
      if (e.isComposing || document.querySelector('[aria-modal=true]')) return;
      const current = menu();
      if (!current) {
        if (e.currentTarget !== window) return;
        if (
          e.key === '/' &&
          !e.altKey &&
          !e.metaKey &&
          !e.ctrlKey &&
          !(e.target as HTMLElement)?.closest('input,textarea,select,[contenteditable]')
        ) {
          const search = document.querySelector<HTMLInputElement>('.d17-top input');
          if (search?.offsetWidth) {
            e.preventDefault();
            search.focus();
            search.select();
          }
        }
        return;
      }
      if (e.key === 'Escape') {
        e.preventDefault();
        e.stopImmediatePropagation();
        if (e.repeat) return;
        const top = Array.from(current.querySelectorAll<HTMLDetailsElement>('details[open]')).at(-1) || current;
        top.open = false;
        top.querySelector('summary')?.focus();
        return;
      }
      if (!['ArrowDown', 'ArrowUp', 'Home', 'End'].includes(e.key)) return;
      const items = Array.from(
        current.querySelectorAll<HTMLElement>('.d17-pop :is(button:enabled,a[href],summary)'),
      ).filter((x) => x.offsetWidth);
      if (!items.length) return;
      e.preventDefault();
      const i = items.indexOf(document.activeElement as HTMLElement);
      const next =
        e.key === 'Home'
          ? 0
          : e.key === 'End'
            ? items.length - 1
            : e.key === 'ArrowDown'
              ? i + 1
              : i <= 0
                ? items.length - 1
                : i - 1;
      items[next % items.length].focus();
    };
    const cleanup = new AbortController(),
      opts = { capture: true, signal: cleanup.signal };
    const bind = (frame: HTMLIFrameElement) => {
      frame.contentDocument?.addEventListener('pointerdown', outside, opts);
      frame.contentDocument?.addEventListener('keydown', key, opts);
    };
    document.querySelectorAll<HTMLIFrameElement>('.workspace-view iframe').forEach(bind);
    document.addEventListener(
      'load',
      (e) => {
        if (e.target instanceof HTMLIFrameElement && e.target.closest('.workspace-view')) bind(e.target);
      },
      opts,
    );
    document.addEventListener('pointerdown', outside, opts);
    document.addEventListener('focusin', outside, opts);
    document.addEventListener('toggle', position, opts);
    window.addEventListener('resize', position, opts);
    window.addEventListener('keydown', key, opts);
    return () => cleanup.abort();
  }, []);
  const inMarkets = view === 'workspace';
  const [visitedMarket, retainMarket] = useState(inMarkets);
  useEffect(() => {
    if (inMarkets) retainMarket(true);
  }, [inMarkets]);
  const activeMap = (inMarkets || visitedMarket) && !restoringSession;
  const mapped = useMemo(
    () => (activeMap && frame && liveMarketActive ? readTerminalMarket(frame) : undefined),
    [frame, activeMap, liveMarketActive],
  );
  const selected = frame && terminalTarget(frame);
  const matches =
    selected &&
    selected.symbol === symbol &&
    selected.interval === interval &&
    selected.type === choice.type &&
    selected.source === choice.source;
  const market = matches ? (mapped ?? null) : null;
  const pulse = market && frame?.trades ? { trades: frame.trades, observedMs: frame.observed } : undefined;
  const [assetsRequest,openAssets]=useState(0);
  const loading = !frame?.id;
  const refresh = () => sendMap.current('refresh');
  const resolvedChoice: MarketChoice = { ...choice, source: market?.market?.exchange ?? choice.source };
  const sessionNavigation = useRef(0);
  const activeSession = useRef<Item | null>(null);
  activeSession.current = session;
  const setSession = useCallback((value: Item | null) => {
    sessionNavigation.current++;
    setSessionState(value);
    setRestoringSession(false);
    try {
      setScopedItem('coink:active-session', value?.id || '');
    } catch {}
  }, []);
  useEffect(() => {
    if (guest || entryTarget.explicitMarket) return;
    const controller = new AbortController(),
      version = sessionNavigation.current;
    let id = '';
    try {
      id = getScopedItem('coink:active-session') || '';
    } catch {}
    if (id)
      void api('/sessions/' + encodeURIComponent(id), { signal: controller.signal })
        .then((value) => readAnalysisRecord(value, id))
        .then((value) => {
          if (!controller.signal.aborted && sessionNavigation.current === version) {
            restoreTarget(value);
            setSessionState(value);
          }
        })
        .catch((cause) => {
          if (!controller.signal.aborted && sessionNavigation.current === version)
            toast('上次的分析记录未恢复：' + (cause as Error).message);
        })
        .finally(() => {
          if (!controller.signal.aborted) setRestoringSession(false);
        });
    else setRestoringSession(false);
    return () => controller.abort();
  }, [toast, guest, entryTarget.explicitMarket]);
  const [unread, setUnread] = useState(0),
    [unreadStatus, setUnreadStatus] = useState<'loading' | 'current' | 'stale'>('loading');
  const [dataReady, setDataReady] = useState(guest),
    scope = storageScopeVersion();
  const centerOwnsUnread = dataReady && (view === 'automations' || view === 'inbox');
  const unreadPoll = useMemo(
    () =>
      createStatePolling({
        intervalMs: STATE_POLL_MS.unread,
        identity: storageScopeVersion,
        visible: () => !document.hidden,
        online: () => navigator.onLine !== false,
        active: !centerOwnsUnread,
        read: async (signal) => readNotificationList(await api('/notifications', { signal })),
        accept: (result) => {
          setUnread(result.unreadCount);
          setUnreadStatus('current');
        },
        error: () => setUnreadStatus('stale'),
        paused: () => setUnreadStatus('stale'),
      }),
    [scope],
  );
  useEffect(() => (guest ? undefined : bindStatePolling(unreadPoll)), [guest, unreadPoll]);
  useEffect(() => {
    if (!guest) unreadPoll.setActive(!centerOwnsUnread);
  }, [guest, unreadPoll, centerOwnsUnread]);
  const acceptUnread = useCallback(
    (count: number) => {
      unreadPoll.invalidate();
      setUnread(count);
      setUnreadStatus('current');
    },
    [unreadPoll],
  );
  const acceptUnreadStatus = useCallback((trusted: boolean) => {
    if (!trusted) setUnreadStatus('stale');
  }, []);
  const lang = useLanguage(),
    t = useText();
  const page = view === 'backtest' ? 'strategies' : view === 'alerts' ? 'automations' : view;
  const group = groups.find((g) => g.pages.some(([id]) => id === page)) ?? groups[0];
  const marketError = market
    ? ''
    : remote
      ? t('自有历史 · 仅回放', 'Private history · Replay only')
      : frame?.replay
        ? t('回放中 · 分析已暂停', 'Replay · Analysis paused')
        : frame?.id && !selected
          ? t('当前市场或周期不支持图表分析', 'Analysis unavailable for this market or interval')
          : frame?.instrument && frame.id !== frame.instrument
            ? t('替代行情 · 分析已暂停', 'Reference candles · Analysis paused')
            : t('等待当前市场的实时 K 线', 'Awaiting live candles');
  const [mapInitial, setMapInitial] = useState<MapSelection>(() =>
    entryTarget.explicitMarket
      ? { symbol: entryTarget.symbol, interval: entryTarget.interval, venue: 'binancespot' }
      : {},
  );
  const [mapEpoch, setMapEpoch] = useState(0);
  const requestChart = (s: string, i: string, marketChoice = choice, fromLedger = false) => {
    if (!fromLedger && s === symbol && i === interval) return;
    if (!s.endsWith('USDT') || i === '1w' || i === '1M') {
      toast(t('专业主图暂不支持该市场或周期，已保留当前图表', 'Chart not supported. Current market retained.'));
      return;
    }
    if (fromLedger) {
      setChoice(marketChoice);
    }
    if (!fromLedger && s === symbol && matches && i !== '1w' && i !== '1M') {
      sendMap.current('timeframe', { interval: i });
      return;
    }
    if (s !== symbol) {
      setSymbol(s);
    }
    setTimeframe(i);
    {
      resetFrame();
      setMapInitial({
        symbol: s,
        interval: i,
        venue:
          marketChoice.source === 'auto'
            ? 'binancespot'
            : marketChoice.source + (marketChoice.type === 'spot' ? 'spot' : ''),
      });
      setMapEpoch((n) => n + 1);
    }
  };
  const mapSelection = useRef('');
  const acceptFrame = (next?: TerminalFrame) => {
    setFrame(next);
    if (!next?.id || !next.base) return;
    const id = next.id + '|' + next.interval;
    if (id === mapSelection.current) return;
    const target = terminalTarget(next);
    const saved = activeSession.current && savedStudyMap(activeSession.current);
    const sameSession = saved
      ? saved.instrument === next.id
      : target &&
        target.symbol === symbol &&
        (target.source === choice.source || choice.source === 'auto') &&
        target.type === choice.type;
    mapSelection.current = id;
    // A chart selection changes the next turn, never its parent thread.
    if (target) {
      setSymbol(target.symbol);
      setChoice({ source: target.source, type: target.type });
      setTimeframe(target.interval);
    } else if (next.quote && /^[A-Z0-9]+$/.test(next.base + next.quote)) {
      setSymbol(next.base + next.quote);
      // Legacy sessions use a one-minute anchor for custom 30m studies; the research snapshot retains its own interval.
      setTimeframe(MARKET_INTERVALS.find((v) => v === next.interval) ?? '1m');
    }
    setMapInitial({
      symbol: next.base + 'USDT',
      interval: next.interval,
      venue: next.venue,
      instrument: next.id,
    });
  };
  const resetFrame = () => {
    setFrame(undefined);
    mapSelection.current = '';
    setRemote(false);
    setRecordings(false);
    setStudies(false);
    setCompare(false);
    setExtraMarkets(false);
  };
  const openMap = () => {
    if (remote) setMapEpoch((v) => v + 1);
    setRecordings(false);
    resetFrame();
    setView('workspace');
  };
  const go = (next: string) => {
    if (!guest && next !== view && groups.some((g) => g.pages.some(([id]) => id === next))) {
      const path = next === 'workspace' ? '/chart' : '/?view=' + encodeURIComponent(next);
      if (location.pathname + location.search !== path) history.pushState(null, '', path);
    }
    setView(next);
    setMobile(false);
  };
  const bootstrapPoll = useMemo(
    () =>
      createStatePolling({
        intervalMs: STATE_POLL_MS.bootstrap,
        identity: storageScopeVersion,
        visible: () => !document.hidden,
        online: () => navigator.onLine !== false,
        read: async (signal) => readRecordWorkspace(await api('/bootstrap', { signal })),
        accept: (value) => {
          setData(value);
          setDataReady(true);
          setBootError('');
        },
        error: (cause) =>
          setBootError(cause instanceof Error ? cause.message : '研究空间暂不可读，已保留上次资料。'),
        paused: () => setBootError('资料待核对；页面恢复可见并联网后自动重试，已加载内容会保留。'),
      }),
    [scope],
  );
  const refreshData = useCallback(() => bootstrapPoll.refresh(), [bootstrapPoll]);
  useEffect(() => (guest ? undefined : bindStatePolling(bootstrapPoll)), [guest, bootstrapPoll]);
  const previousView = useRef(view);
  useEffect(() => {
    if (previousView.current !== view) {
      previousView.current = view;
      if (['workspace', 'account', 'plans', 'alerts', 'journal', 'backtest'].includes(view))
        void bootstrapPoll.recheck();
    }
  }, [view, bootstrapPoll]);
  useEffect(() => {
    if (guest) return;
    const handler = (e: KeyboardEvent) => {
      if (
        (e.ctrlKey || e.metaKey) &&
        e.key === 'k' &&
        !e.repeat &&
        !e.isComposing &&
        !document.querySelector('[aria-modal=true]')
      ) {
        e.preventDefault();
        desk.navigate('ai', desk.route === 'chart');
        newTask();
      }
    };
    window.addEventListener('keydown', handler);
    return () => window.removeEventListener('keydown', handler);
  });
  const changeSymbol = (s: string) => {
    const next = s.endsWith('/USDT') ? s.replace('/', '') : s;
    if (next !== symbol) {
      setSymbol(next);
    }
  };
  const changeInterval = (value: string) => {
    if (value !== interval) {
      requestChart(symbol, value);
    }
  };
  const restoreTarget = (value: Item) => {
    const map = savedStudyMap(value);
    if (!map && (!value.symbol.endsWith('USDT') || ['1w', '1M'].includes(value.interval))) {
      toast(
        t(
          '此记录仅可查看快照，专业主图不支持该市场或周期',
          'Snapshot only: unsupported terminal market or interval',
        ),
      );
      return;
    }
    if (!remote && frame && map?.instrument === frame.id && map?.interval === frame.interval) {
      setStudies(false);
      return;
    }
    resetFrame();
    setMapInitial(map ?? { symbol: value.symbol, interval: value.interval, venue: 'binancespot' });
    setMapEpoch((n) => n + 1);
    setChoice(savedChoice(value));
    setSymbol(value.symbol);
    setTimeframe(value.interval);
  };
  const loadSession = async (s: Item) => {
    const version = ++sessionNavigation.current;
    try {
      const value = readAnalysisRecord(await api('/sessions/' + encodeURIComponent(s.id)), s.id);
      if (version !== sessionNavigation.current) return;
      restoreTarget(value);
      setSession(value);
      if (view !== 'workspace') desk.navigate('ai');
      setView('workspace');
      setMobile(false);
    } catch (e) {
      if (version === sessionNavigation.current) toast((e as Error).message);
    }
  };
  const sessionRemoved = (id: string) => {
    if (activeSession.current?.id === id) setSession(null);
    void refreshData();
  };
  const newTask = () => {
    ++sessionNavigation.current;
    if (remote) openMap();
    setStudies(false);
    setPanelRequest((n) => n + 1);
    setSession(null);
    setView('workspace');
    setMobile(false);
  };
  const [recordSaving, setRecordSaving] = useState(false),
    [settingsBusy, setSettingsBusy] = useState(false);
  const closeRecord = () => {
    if (!recordSaving) setModal(null);
  };
  useEffect(() => {
    let active = true;
    const sync = () => {
      void api('/settings')
        .then(readPublicSettings)
        .then((current) => {
          if (active) {
            bootstrapPoll.invalidate();
            setData((value) => ({ ...value, settings: current }));
          }
        })
        .catch(() => {
          if (active) toast('请刷新页面以同步模型设置。');
        });
    };
    window.addEventListener('coink:ai-config', sync);
    return () => {
      active = false;
      window.removeEventListener('coink:ai-config', sync);
    };
  }, [bootstrapPoll, toast]);
  useEffect(() => {
    const open = () => void openSettings('account');
    window.addEventListener('coink:account-settings', open);
    return () => window.removeEventListener('coink:account-settings', open);
  });
  useEffect(() => {
    const showAI = () => {
      if (innerWidth < 1550 && !document.querySelector('.terminal-workspace[data-modular]')) toggleWire(false);
    };
    window.addEventListener('coink:show-ai', showAI);
    return () => window.removeEventListener('coink:show-ai', showAI);
  }, []);
  const openSettings = async (target?: unknown) => {
    if (settingsBusy) return;
    setSettingsBusy(true);
    try {
      const current = readPublicSettings(await api('/settings'));
      bootstrapPoll.invalidate();
      setData((value) => ({ ...value, settings: current }));
      setModal({ kind: 'settings', item: target === 'account' ? { ...current, startAccount: true } : target === 'model' ? {...current,startModel:true} : current });
    } catch (error) {
      toast((error as Error).message);
    } finally {
      setSettingsBusy(false);
    }
  };
  const saveRecord = async (kind: string, item: Item) => {
    if (bootError)
      throw new Error(
        t(
          '研究空间尚未核对，请保留草稿，恢复读取后再保存。',
          'Workspace unavailable. Keep your draft until you can reload.',
        ),
      );
    setRecordSaving(true);
    try {
      const saved = readRecordSaved(
        kind as RecordKind,
        item,
        await send('/' + kind + (item.id ? '/' + item.id : ''), item, item.id ? 'PATCH' : 'POST'),
      );
      bootstrapPoll.invalidate();
      setData((current) => ({
        ...current,
        [kind]: [saved, ...(current[kind] ?? []).filter((row: Item) => row.id !== saved.id)],
      }));
      setModal(null);
      const created: Record<string, string> = {
        plans: t('已添加到计划', 'Plan added'),
        alerts: t('已添加到预警', 'Alert added'),
        positions: t('已添加到持仓', 'Position added'),
        journal: t('已添加到复盘', 'Journal entry added'),
      };
      toast(item.id ? t('修改已保存', 'Changes saved') : (created[kind] ?? t('已保存', 'Saved')));
      void refreshData();
    } finally {
      setRecordSaving(false);
    }
  };
  const locateStory = (
    time: number,
    source: 'news' | 'ledger' = 'news',
    price?: number,
    recordTime?: string,
  ) => {
    if (
      !frame?.connected ||
      frame.replay ||
      frame.instrument !== frame.id ||
      frame.seriesInterval !== frame.interval
    ) {
      toast(t('当前市场的实时 K 线尚未就绪', 'Live candles unavailable'));
      return;
    }
    const start = frame.rows.findLastIndex((r) => r[0] <= time),
      from = frame.rows[start]?.[0];
    const step = Object.hasOwn(intervalDurationHint, frame.interval)
      ? intervalDurationHint[frame.interval as keyof typeof intervalDurationHint] * 1000
      : 0;
    if (!from || !step || time >= from + step || time > Date.now()) {
      toast(t('时间不在当前已加载的 K 线内', 'Time outside the loaded candles'));
      return;
    }
    sendMap.current('focus', {
      key: frame.id + '|' + frame.interval,
      focus: { from, to: from + step, market: frame.id, interval: frame.interval, price },
    });
    const label =
      source === 'news'
        ? t('已定位报道时间', 'Report located')
        : t('记录时间 · 现货参考', 'Record time · Spot reference');
    const stamp =
      recordTime ?? `${new Date(time + 28800000).toISOString().slice(5, 19).replace('T', ' ')} UTC+8`;
    toast(`${label} · ${stamp}`);
  };
  const [anchor, setAnchor] = useState<{ symbol: string; time: number; price?: number; recordTime: string }>();
  const openRecordChart = (s: string, time?: number, price?: number) => {
    const target = s.replace('/', '');
    requestChart(
      target,
      ['1M', '1w'].includes(interval) ? '1h' : interval,
      { source: 'binance', type: 'spot' },
      true,
    );
    const ms = time && Number.isFinite(time) ? (time < 1e12 ? time * 1000 : time) : 0;
    setAnchor(
      ms ? { symbol: target, time: ms, price, recordTime: formatMarketEvidenceTime(ms / 1000) } : undefined,
    );
    setPanelRequest(0);
    setWorkspaceEpoch((e) => e + 1);
    setView('workspace');
  };
  useEffect(() => {
    if (!anchor) return;
    if (!activeMap || remote) {
      setAnchor(undefined);
      return;
    }
    if (
      !frame?.id ||
      !frame.rows.length ||
      !frame.connected ||
      frame.seriesInterval !== frame.interval ||
      frame.id !== frame.instrument
    )
      return;
    if (frame.base + frame.quote === anchor.symbol && frame.kind === 'spot' && frame.venue === 'binancespot')
      locateStory(anchor.time, 'ledger', anchor.price, anchor.recordTime);
    else toast(t('市场与记录不一致，未标注', 'Different market. No marker placed.'));
    setAnchor(undefined);
  }, [anchor, frame, activeMap, remote]);
  useEffect(() => {
    if (!anchor) return;
    const timeout = setTimeout(() => {
      setAnchor(undefined);
      toast(t('暂无对应现货 K 线，未标注', 'No matching spot candles. No marker placed.'));
    }, 15000);
    return () => clearTimeout(timeout);
  }, [anchor]);
  const terminal = (
    <div className="terminal-host">
      {activeMap && (
        <>
          {showStats && !remote && <TerminalStats frame={frame} />}

          <LiquidityMap
            key={scope + ':' + mapEpoch}
            initial={mapInitial}
            theme={theme}
            auto={autoLines}
            market={market}
            frame={frame}
            onFrame={acceptFrame}
            sendRef={sendMap}
            onRemote={(value) => {
              setRemote(value);
              setRecordings(false);
              setStudies(false);
              setCompare(false);
              setExtraMarkets(false);
            }}
            capture={recordings && !!feed}
            stream={stream}
            compare={compare}
          />
          {compare && !remote && <VenueTable frame={frame} close={() => setCompare(false)} />}

          {extraMarkets && !remote && (
            <aside className="flow-tools metals-tools">
              <header className="tool-heading">
                {t('金银与外汇', 'Metals & FX')}
                <button
                  className="icon-btn"
                  aria-label={t('关闭金银与外汇', 'Close metals & FX')}
                  onClick={() => setExtraMarkets(false)}
                >
                  <X size={15} />
                </button>
              </header>
              <OrderFlowTerminal
                restoreSelection={false}
                symbol="XAUUSDT"
                interval="5m"
                type="perpetual"
                theme={theme}
              />
            </aside>
          )}
          {recordings && feed && !remote && (
            <aside className="flow-tools order-tools">
              <header className="tool-heading">
                {t('订单流工具', 'Order flow tools')}
                <button
                  className="icon-btn"
                  aria-label={t('关闭订单流工具', 'Close order flow tools')}
                  onClick={() => setRecordings(false)}
                >
                  <X size={15} />
                </button>
              </header>
              <OrderFlowTerminal
                key={scope + feed.feedKey}
                restoreSelection={false}
                {...feed}
                theme={theme}
                stream={stream}
              />
            </aside>
          )}
        </>
      )}
    </div>
  );
  const titles = {
    chart: t('看盘', 'Chart'),
    data: t('数据市场', 'Data market'),
    news: t('新闻资讯', 'News'),
    ai: t('AI 分析', 'AI research'),
  };
  return (
    <ModelSettingsContext.Provider value={dataReady ? data.settings : null}>
      <div
        className="app app17"
        onKeyDownCapture={(event) => {
          // The composer is rendered through a portal owned by Workspace.
          if (
            event.repeat &&
            event.key === 'Enter' &&
            !event.shiftKey &&
            !event.nativeEvent.isComposing &&
            event.target instanceof HTMLTextAreaElement &&
            event.target.matches('.composer textarea')
          ) {
            event.preventDefault();
            event.stopPropagation();
          }
        }}
      >
        <main className={inMarkets ? 'main' : 'main secondary-main'}>
          <header className="d17-top">
            <a
              className="d17-logo"
              href="/chart"
              onClick={(e) => {
                e.preventDefault();
                desk.navigate('chart');
              }}
            >
              <Brand size={27}/>
            </a>
            <nav>
              {routes.map((id) => (
                <DeskLink key={id} id={id} desk={desk} label={titles[id]}>
                  {id === 'chart' && (
                    <>
                      <button
                        onClick={() => {
                          desk.navigate('chart');
                          sendMap.current('backup');
                        }}
                      >
                        {t('备份与恢复', 'Backup & restore')}
                      </button>
                      <button
                        onClick={() => {
                          desk.navigate('chart');
                          sendMap.current('screenshot');
                        }}
                      >
                        {t('截图', 'Screenshot')}
                      </button>{' '}
                      {view === 'workspace' && (
                        <>
                          {activeMap && !remote && liveMarketActive && (
                            <>
                              <button
                                disabled={!frame}
                                aria-pressed={frame?.heat === false}
                                onClick={() => sendMap.current('heat', { enabled: !frame?.heat })}
                              >
                                {frame?.heat === false
                                  ? t('显示热图', 'Show heatmap')
                                  : t('隐藏热图', 'Hide heatmap')}
                              </button>
                              <button
                                disabled={!frame}
                                title={t(
                                  '比较当前盘口买卖挂单金额，挂单不代表已成交',
                                  'Compare resting bid and ask value, not executed trades',
                                )}
                                aria-pressed={frame?.obi ?? false}
                                onClick={() => sendMap.current('obi', { enabled: !frame?.obi })}
                              >
                                {t('挂单失衡', 'Book imbalance')}
                              </button>
                              <span id="coink-levels" />
                              <button
                                disabled={!canDraw && !autoLines}
                                title={
                                  canDraw ? '' : t('等待当前市场支持的 K 线', 'Waiting for supported candles')
                                }
                                aria-pressed={autoLines}
                                onClick={() => setAutoLines((v) => !v)}
                              >
                                {t('自动画线', 'Auto draw')}
                              </button>

                              <button
                                title={t(
                                  '查看成交额与价格波动，按当前市场数据计算',
                                  'Volume and price movement for the selected market',
                                )}
                                aria-pressed={showStats}
                                onClick={() => setShowStats((v) => !v)}
                              >
                                {t('量能与波动', 'Volume & volatility')}
                              </button>
                              <button
                                title={t(
                                  '比较各交易所最近 60 秒主动成交；覆盖不完整时不排名',
                                  'Compare 60 s of trades across venues; incomplete windows are not ranked',
                                )}
                                aria-pressed={compare}
                                onClick={() => setCompare((v) => !v)}
                              >
                                {t('跨所对比', 'Compare venues')}
                              </button>
                              <PriceWatch key={frame?.id} frame={frame} toast={toast} />
                              <button onClick={() => setModal({ kind: 'simulate' })}>
                                {t('浏览器回测', 'Backtest')}
                              </button>
                            </>
                          )}
                          {!remote && liveMarketActive && (
                            <>
                              <button
                                aria-pressed={studies}
                                disabled={!studies && (!matches || frame?.replay)}
                                title={!matches ? marketError : ''}
                                onClick={() => setStudies((v) => !v)}
                              >
                                {t('多图与指标', 'Multi-chart & studies')}
                              </button>
                              <button
                                aria-pressed={recordings}
                                disabled={!feed && !recordings}
                                title={
                                  !feed
                                    ? t(
                                        '此市场或周期不支持订单流录制',
                                        'Recording unavailable for this market or interval',
                                      )
                                    : ''
                                }
                                onClick={() => setRecordings((v) => !v)}
                              >
                                {t('订单流工具', 'Order flow tools')}
                              </button>
                              <button aria-pressed={extraMarkets} onClick={() => setExtraMarkets((v) => !v)}>
                                {t('金银与外汇', 'Metals & FX')}
                              </button>
                            </>
                          )}
                        </>
                      )}
                      <span id="coink-history-switch" />
                    </>
                  )}
                  {id === 'ai' && !guest && (
                    <button
                      onClick={() => {
                        desk.navigate('ai');
                        newTask();
                      }}
                    >
                      {t('新对话', 'New chat')}
                    </button>
                  )}
                </DeskLink>
              ))}
            </nav>
            <form
              className="d17-wide"
              onSubmit={(e) => {
                e.preventDefault();
                desk.navigate('data');
                setSearch17((e.currentTarget.elements.namedItem('q') as HTMLInputElement).value);
              }}
            >
              <input
                type="search"
                aria-label={t('搜索数据或供应商', 'Search data sources')}
                name="q"
                placeholder={t('搜索数据或供应商', 'Search data sources')}
              />
            </form>
            {(['language', 'theme'] as const).map((id) => (
              <details key={id} name="desk17" className="preferences171">
                <summary aria-label={id === 'language' ? t('界面语言', 'Language') : t('界面主题', 'Theme')}>
                  {id === 'language' ? <Globe size={17} /> : <Sun size={18} />}
                </summary>
                <div
                  className="d17-pop right"
                  onClick={(e) => (e.currentTarget.closest('details')!.open = false)}
                >
                  {id === 'language'
                    ? (['zh', 'en'] as const).map((l) => (
                        <button key={l} aria-pressed={lang === l} onClick={() => setLanguage(l)}>
                          {l === 'zh' ? '简体中文' : 'English'}
                          {lang === l && <Check size={14} />}
                        </button>
                      ))
                    : terminalThemes.map((o) => (
                        <button
                          key={o.value}
                          aria-pressed={theme === o.value}
                          onClick={() => selectTheme(o.value)}
                        >
                          <i
                            style={{
                              background: THEMES[o.value]['--bg-panel'],
                              borderRight: '10px solid ' + THEMES[o.value]['--accent'],
                            }}
                          />
                          {t(o.zh, o.label)}
                          {theme === o.value && <Check size={14} />}
                        </button>
                      ))}
                </div>
              </details>
            ))}
            <button
              className="wallet2"
              aria-live="polite"
              title={
                walletStatus ||
                (wallet
                  ? [wallet.address, 'Base', walletBalance].filter(Boolean).join(' · ')
                  : t('连接钱包', 'Connect wallet'))
              }
              onClick={showWallet}
            >
              <Wallet size={16} />
              {walletStatus && <span>{walletStatus}</span>}
              {!wallet && !walletStatus && <span>{t('连接钱包', 'Connect wallet')}</span>}
              {wallet && !walletStatus && (
                <span>
                  {wallet.address.slice(0, 6)}…{wallet.address.slice(-4)}
                </span>
              )}
            </button>
            {!guest && (
              <button title={t('消息中心', 'Inbox')} onClick={() => go('inbox')}>
                <Bell size={16} />
                {unread || ''}
              </button>
            )}
            <details name="desk17">
              <summary>{guest ? t('访客', 'Guest') : t('账户', 'Account')} ▾</summary>
              <div
                className="d17-pop right"
                onClick={(e) => {
                  if ((e.target as HTMLElement).closest('button,a'))
                    e.currentTarget.closest('details')!.open = false;
                }}
              >
                {guest ? (
                  <a href="/?login=1">{t('登录', 'Sign in')}</a>
                ) : (
                  <>
                    <AccountMenu /><button onClick={()=>{desk.navigate('data');openAssets(n=>n+1)}}>{t('我的资产 · 数据源密钥','My assets · Data keys')}</button>
                    <button onClick={() => void openSettings()} disabled={!dataReady || settingsBusy}>
                      {t('偏好、模型与用量', 'Preferences & models')}
                    </button>
                    {groups
                      .flatMap((g) => g.pages)
                      .filter(
                        ([id]) =>
                          !['workspace', 'liquidity', 'order-flow', 'news', 'strategies', 'backtest'].includes(
                            id,
                          ) &&
                          (__COINK_BUILD_EDITION__ === 'commercial' || id !== 'developer'),
                      )
                      .map(([id, zh, en]) => (
                        <button key={id} onClick={() => go(id)}>
                          {t(zh, en)}
                        </button>
                      ))}
                  </>
                )}
                <a href="/guide.html">{t('使用指南', 'Guide')}</a>
              </div>
            </details>
          </header>
          {!guest && walletRequest > 0 && (
            <WalletHost
              onStatus={setWalletStatus}
              onBalance={setWalletBalance}
              request={walletRequest}
              onChange={connectWallet}
              mode={mode}
            />
          )}
          <div className="d17-stack" hidden={!inMarkets}>
            {desk.seen.includes('news') && (
              <Surface id="news" label={titles.news} desk={desk}>
                <Feeds17
                  active={desk.active('news')}
                  analyze={analyze}
                  locate={(time) => {
                    desk.navigate('chart');
                    locateStory(time);
                  }}
                />
              </Surface>
            )}
            {!guest && desk.seen.includes('data') && (
              <Surface id="data" label={titles.data} desk={desk}>
                <DataMarket assetsRequest={assetsRequest}
                  walletBalance={walletBalance}
                  connected={wallet}
                  showWallet={showWallet}
                  activeOffer={offer}
                  search={search17}
                  base={frame?.base}
                  onAnalyze={analyze}
                />
              </Surface>
            )}
            {!guest && desk.seen.includes('ai') && (
              <Surface id="ai" label={titles.ai} desk={desk}>
                <ResearchDesk sessions={data.sessions} current={session} onSelect={loadSession} onNew={newTask} onSettings={dataReady && !settingsBusy ? () => void openSettings('model') : undefined}
                  onAll={() => go('history')} host={setAIHost} />
              </Surface>
            )}
          </div>
          {bootError && (
            <div className="error-banner" role="alert">
              {t('工作区加载失败', 'Workspace unavailable')} · {bootError}
              <button onClick={refreshData}>{t('重试', 'Retry')}</button>
            </div>
          )}
          {unreadStatus === 'stale' && (
            <div className="warning-text" role="status">
              {t('未读数未更新', 'Unread count unavailable')} ·{' '}
              <button onClick={() => go('inbox')}>{t('消息中心', 'Inbox')}</button>
            </div>
          )}
          {!dataReady ? (
            <div className="empty" role="status">
              {!bootError && <Placeholder />}
              <h3>{bootError ? t('加载失败', 'Could not load workspace') : t('加载中…', 'Loading…')}</h3>
            </div>
          ) : (
            <section
              className="workspace-view"
              style={
                inMarkets && desk.route !== 'chart'
                  ? { visibility: 'hidden', pointerEvents: 'none' }
                  : undefined
              }
              hidden={!inMarkets}
              aria-label={t('行情终端', 'Market terminal')}
            >
              <MarketContext.Provider value={{ choice: resolvedChoice, pulse }}>
                {guest ? (
                  <div className="workspace pro-workspace terminal-workspace workspace-expanded">
                    {terminal}
                    {studies && matches && !frame?.replay && (
                      <section className="chart-workspace added-studies">
                        <div className="chart-layout-bar">
                          <b>
                            {symbol} · {choice.source.toUpperCase()}
                          </b>
                          <button
                            className="icon-btn"
                            aria-label={t('关闭多图与指标', 'Close studies')}
                            onClick={() => setStudies(false)}
                          >
                            <X size={15} />
                          </button>
                        </div>
                        <div className="chart-container multi-mode">
                          <GuestCharts
                            symbol={symbol}
                            layout={guestCharts}
                            onLayoutChange={setGuestCharts}
                            theme={mode}
                          />
                        </div>
                      </section>
                    )}
                  </div>
                ) : (
                  <CitationContext.Provider value={citation}>
                    <Workspace
                      aiHost={aiHost}
                      researchProgress={LiveResearch}
                      researchStart={ResearchStart}
                      showAI={desk.active('ai')}
                      hideAI={() => desk.close('ai')}
                      material={material}
                      materialUsed={() => sendMaterial(undefined)}
                      studyBridge={!remote && frame ? { frame, send: sendMap.current } : undefined}
                      openTool={go}
                      studies={studies && !!matches && !frame?.replay}
                      terminal={terminal}
                      requestPanel={panelRequest}
                      analysisHint={marketError}
                      closeStudies={() => setStudies(false)}
                      pausedTarget={
                        remote
                          ? 'BTC'
                          : frame?.base && frame.replay
                            ? `${frame.base}/${frame.quote} · ${frame.interval}`
                            : undefined
                      }
                      toolbarHeight={(frame?.toolbarHeight ?? 160) + (showStats ? 56 : 0)}
                      analysisSource={
                        remote
                          ? 'archive'
                          : frame?.base && !selected
                            ? frame.id + '|' + frame.interval
                            : choice.source + ':' + choice.type
                      }
                      terminalRange={
                        frame &&
                        market &&
                        Number.isFinite(frame.from) &&
                        Number.isFinite(frame.to) &&
                        frame.to > frame.from
                          ? { from: Math.floor(frame.from / 1000), to: Math.ceil(frame.to / 1000) }
                          : undefined
                      }
                      onMemoryCorrection={(target: MemoryCorrectionTarget) => {
                        setMemoryCorrection({ ...target, requestId: crypto.randomUUID() });
                        go('memory');
                        setMobile(false);
                      }}
                      onMemoryCandidate={(candidate) => {
                        setMemoryCandidate(candidate);
                        go('memory');
                      }}
                      key={workspaceEpoch}
                      active={view === 'workspace'}
                      liveMarketActive={liveMarketActive}
                      symbol={symbol}
                      setSymbol={changeSymbol}
                      interval={interval}
                      setInterval={changeInterval}
                      setChartTarget={requestChart}
                      market={market}
                      marketError={marketError}
                      loading={loading}
                      refresh={refresh}
                      settings={{ ...data.settings, theme: mode }}
                      session={session}
                      setSession={setSession}
                      refreshData={refreshData}
                      toast={toast}
                      addPlan={(item) =>
                        setModal({ kind: 'plans', item: { ...item, symbol: item.symbol || symbol } })
                      }
                      addAlert={() => toast('后台行情预警已暂停')}
                    />
                  </CitationContext.Provider>
                )}
              </MarketContext.Provider>
            </section>
          )}
          {dataReady && (memoryOpened || view === 'memory') && (
            <section hidden={view !== 'memory'} aria-label={t('个人记忆工作区', 'Memory workspace')}>
              <MemoryWorkspace
                toast={toast}
                candidate={memoryCandidate}
                onCandidateConsumed={() => setMemoryCandidate(null)}
                correction={memoryCorrection}
                onCorrectionClosed={() => setMemoryCorrection(null)}
              />
            </section>
          )}
          {dataReady &&
            !inMarkets &&
            (view === 'history' ? (
              <SessionLibrary
                onOpen={(id) => loadSession({ id })}
                onNew={() => {
                  desk.navigate('ai');
                  newTask();
                }}
                onChanged={(summary) => {
                  if (summary)
                    setSessionState((current) =>
                      current?.id === summary.id ? { ...current, ...summary } : current,
                    );
                  void refreshData();
                }}
                onRemoved={sessionRemoved}
                toast={toast}
              />
            ) : view === 'strategies' ? (
              <StrategyStudio toast={toast} goBacktest={() => setView('backtest')} />
            ) : view === 'automations' || view === 'inbox' ? (
              <AutomationCenter
                key={view}
                toast={toast}
                initialTab={view === 'inbox' ? 'inbox' : 'jobs'}
                onUnreadChange={acceptUnread}
                onUnreadStatus={acceptUnreadStatus}
              />
            ) : view === 'memory' ? null : view === 'developer' ? (
              <DeveloperCenter />
            ) : view === 'reports' ? (
              <ResearchReports symbol={symbol} />
            ) : view === 'news' ? (
              <MarketNews base={coin(symbol)} />
            ) : (
              <Management
                readOnly={Boolean(bootError)}
                view={view === 'backtest' ? 'strategies' : view}
                data={data}
                market={market}
                symbol={symbol}
                interval={interval}
                refresh={refreshData}
                toast={toast}
                open={(kind, item) => setModal({ kind, item })}
                goAnalyze={openRecordChart}
              />
            ))}
          {notice && (
            <div className="toast" role="status">
              <Check size={16} />
              <span>{notice}</span>
              <button className="icon-btn" title={t('关闭通知', 'Dismiss')} onClick={() => setNotice('')}>
                <X size={14} />
              </button>
            </div>
          )}
        </main>
        {modal?.kind === 'simulate' && (
          <Modal title={t('浏览器回测', 'Browser backtest')} wide onClose={() => setModal(null)}>
            <BrowserBacktest key={frame?.id + '|' + frame?.interval} frame={frame} />
          </Modal>
        )}
        {modal?.kind === 'remove-session' && modal.item && (
          <SessionRemoval
            id={modal.item.id}
            onClose={() => setModal(null)}
            onRemoved={(id) => {
              sessionRemoved(id);
              setModal(null);
              toast('分析记录已删除');
            }}
          />
        )}
        {modal && modal.kind === 'settings' && (
          <Modal
            title={t('设置', 'Settings')}
            onClose={() => {
              if (!settingsBusy && (!document.querySelector('.settings-hub [data-unsaved="true"]')||window.confirm(t('放弃未保存的设置？','Discard unsaved settings?')))) setModal(null);
            }}
            wide
          >
            <SettingsForm
              settings={modal.item ?? data.settings}
              theme={theme}
              onBusy={setSettingsBusy}
              onSave={async (values, nextTheme) => {
                const saved = readSettingsSaved(values, await send('/settings', values, 'PUT'));
                bootstrapPoll.invalidate();
                setData((current) => ({ ...current, settings: saved }));
                if (nextTheme) selectTheme(nextTheme);
                setModal({ kind: 'settings', item: saved });
                toast(t('设置已保存', 'Settings saved'));
                void refreshData();
              }}
              toast={toast}
            />
          </Modal>
        )}
        {modal && ['plans', 'alerts', 'positions', 'journal'].includes(modal.kind) && (
          <Modal
            title={
              modal.kind === 'alerts'
                ? t('确认条件预警', 'Confirm alert')
                : `${modal.item?.id ? t('编辑', 'Edit ') : t('新建', 'New ')}${({ plans: t('交易计划', 'plan'), positions: t('手动持仓', 'position'), journal: t('复盘记录', 'journal entry') } as Item)[modal.kind]}`
            }
            onClose={closeRecord}
          >
            {modal.kind === 'alerts' ? (
              <AlertForm
                initial={{ symbol, interval, ...modal.item }}
                onSave={(v) => saveRecord('alerts', v)}
                onCancel={closeRecord}
              />
            ) : (
              <RecordForm
                kind={modal.kind}
                initial={{ symbol, ...modal.item }}
                settings={data.settings}
                onSave={(v) => saveRecord(modal.kind, v)}
                onCancel={closeRecord}
              />
            )}
          </Modal>
        )}
        {modal?.kind === 'symbols' && (
          <Modal title={t('选择交易对', 'Choose a symbol')} onClose={() => setModal(null)}>
            <MarketPicker
              choice={resolvedChoice}
              current={symbol}
              onSelect={(s) => {
                changeSymbol(s);
                setModal(null);
              }}
            />
          </Modal>
        )}
        {modal?.kind === 'help' && (
          <Modal title={t('关于 CoinK', 'About CoinK')} onClose={() => setModal(null)}>
            <div className="help-content">
              <h3>CoinK 1.9.0</h3>
              <a href={t('/policies.html', '/policies.html#en')} target="_blank" rel="noreferrer">
                {t('隐私政策与声明', 'Privacy & terms')}
              </a>
              <p>
                {t(
                  '浏览器直连交易所。分析使用提交时的图表快照。',
                  'Your browser connects to the exchange. Analysis uses the chart at submission time.',
                )}
              </p>
              {__COINK_BUILD_EDITION__ === 'community' && (
                <p>
                  <button
                    className="button"
                    onClick={() => {
                      setModal(null);
                      go('developer');
                    }}
                  >
                    {t('接口状态', 'API status')}
                  </button>
                </p>
              )}
              <p>
                <a href={__COINK_BUILD_EDITION__==='commercial'?t('/guide','/guide?lang=en'):'/guide.html'} target="_blank" rel="noreferrer">
                  {t('使用文档与致谢', 'User guide & credits')} <ExternalLink size={12} />
                </a>
              </p>
            </div>
          </Modal>
        )}
      </div>
    </ModelSettingsContext.Provider>
  );
}
