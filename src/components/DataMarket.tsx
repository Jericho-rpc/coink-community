import { direct, providers, quoteTarget, type DataOffer, type DataResult } from '../../shared/providers17';
import { useEffect, useMemo, useRef, useState } from 'react';
import { api } from '../api';
import { useLanguage, useText } from '../language';
import { getScopedItem, setScopedItem, isGuestWorkspace } from '../storage';
import { check402, price402, type Quote402 } from '../../shared/data-market';
import { sign, type WalletSession } from '../feeds/wallet';
import {
  Bookmark,
  ChevronDown,
  History,
  KeyRound,
  Library,
  MessageSquareText,
  RotateCcw,
  SlidersHorizontal,
  Search,
  Wallet,
  Zap,
} from 'lucide-react';
import { EndpointInfo, SourceIcon, SourceIntro, sourceSections, responseText } from './MarketPresentation';
import './DataMarket.css';
import './EndpointTable.css';
import mapping from '../../shared/metrics171.json';
const index: Record<string, { metric: string; zh: string }> = mapping;
const metric = (r: DataOffer) => index[r.id]?.metric || r.id;
const categories: Record<string, string> = {
  技术与市场指标: 'Indicators',
  巨鲸与资金流: 'Whales & flows',
  强平与清算: 'Liquidations',
  价格与行情: 'Prices',
  合约与持仓: 'Derivatives',
  'ETF 与机构': 'ETFs',
  美股与传统金融: 'Equities',
  宏观经济: 'Macro',
  'DeFi 与其他金融市场': 'DeFi',
  链上数据: 'On-chain',
  订单流与盘口: 'Order flow',
};
const types: Record<string, [string, string]> = {
  m46: ['加密货币实时价格', 'Live crypto prices'],
  m171: ['历史 K 线', 'Historical candles'],
  m201: ['历史持仓量', 'Open interest'],
  m152: ['资金费率', 'Funding rates'],
  m174: ['爆仓统计', 'Liquidations'],
  m217: ['涨跌幅排行', 'Movers'],
};
type State171 = {
  params: Params;
  busy?: boolean;
  message?: string;
  quote?: Quote402;
  result?: DataResult;
  previous?: boolean;
  unknown?: boolean;
  more?: boolean;
  details?: boolean;
};
function verify(id: string, params: Record<string, string>, q: Quote402) {
  const { url, payee } = quoteTarget(id, params),
    r = q.requirements;
  if (
    !check402(r) ||
    q.url !== url ||
    r.scheme !== 'exact' ||
    r.payTo.toLowerCase() !== payee ||
    !Number.isFinite(q.expires) ||
    q.expires <= Date.now() ||
    q.expires > Date.now() + r.maxTimeoutSeconds * 1000 + 5000
  )
    throw Error('报价已变更或过期，请重新获取 / Refresh quote');
}
function local<T>(key: string, fallback: T): T {
  try {
    return JSON.parse(getScopedItem(key) || 'null') ?? fallback;
  } catch {
    return fallback;
  }
}
type Params = Record<string, string>;
const fields = (a: DataOffer) =>
  a.id === 'v17-578'
    ? ['symbol', 'start', 'interval']
    : direct.includes(a.id) || a.id === 'v17-601'
      ? ['symbol']
      : a.fields;
const sortOrder = { ready: 0, quote: 1, key: 2, paused: 3, pending: 4 };
type Config = { consent: boolean; source: string; personal: boolean; platform: boolean; writable: boolean };
type Account = {
  admin: boolean;
  allowed: boolean;
  orders: { created: number; id: string; amount: string; state: string; tx: string }[];
  queries?: { route: string; at: number; status: string }[];
};
type Saved = Record<string, Params>;
const post = (path: string, body: unknown) => api(path, { method: 'POST', body: JSON.stringify(body) });
function Result({ value, save }: { value: unknown; save: boolean }) {
  const t = useText(),
    [mode, setMode] = useState(0),
    [status, setStatus] = useState('');
  const raw = JSON.stringify(value, null, 2),
    v = (value as { data?: unknown })?.data ?? value;
  const rows = (Array.isArray(v) ? v : [v]).slice(0, 250).filter((x) => x && typeof x === 'object');
  const keys = Array.from(new Set(rows.flatMap((row) => Object.keys(row)))).slice(0, 20);
  const csv = () => {
    const cell = (v: unknown) => {
      const x = typeof v === 'object' ? JSON.stringify(v) : String(v ?? '');
      return '"' + (/^[=+@\-\s]/.test(x) && typeof v === 'string' ? "'" : '') + x.replaceAll('"', '""') + '"';
    };
    return [keys, ...rows.map((r) => keys.map((k) => r[k]))].map((line) => line.map(cell).join(',')).join('\r\n');
  };
  const [field, select] = useState('');
  const numbers = keys.filter((k) => rows.length > 1 && rows.every((r) => typeof r[k] === 'number'));
  const series = rows.map((r) => Number(r[field || numbers[0]])),
    lo = Math.min(...series),
    hi = Math.max(...series);
  return (
    <div className="dm-result">
      <div className="dm-inline">
        {[t('表格', 'Table'), t('高级 · JSON', 'Advanced · JSON'), t('曲线', 'Chart')].map((name, i) => (
          <button
            key={i}
            disabled={i === 2 && !numbers.length}
            aria-pressed={mode === i}
            onClick={() => setMode(i)}
          >
            {name}
          </button>
        ))}
        {save && (
          <>
            <button
              onClick={() => void navigator.clipboard.writeText(raw).then(() => setStatus(t('已复制', 'Copied')))}
            >
              {t('复制', 'Copy')}
            </button>
            <button
              onClick={() => {
                try {
                  setScopedItem('coink:last-purchase', JSON.stringify({ expires: Date.now() + 86400000, value }));
                  setStatus(t('已保存 24 小时', 'Saved for 24 hours'));
                } catch {
                  setStatus(t('本地空间不足', 'Storage full'));
                }
              }}
            >
              {t('保存到本机', 'Save locally')}
            </button>
            {keys.length > 0 && (
              <a
                download="coink-preview.csv"
                href={'data:text/csv;charset=utf-8,' + encodeURIComponent('\uFEFF' + csv())}
              >
                {t('导出预览 CSV', 'Preview CSV')}
              </a>
            )}
            <a download="coink.json" href={'data:application/json;charset=utf-8,' + encodeURIComponent(raw)}>
              {t('下载', 'Download')}
            </a>
          </>
        )}
        {status}
      </div>
      {mode === 0 && (
        <>
          <small>{t('预览前 250 行，完整数据见 JSON', 'Up to 250 rows · see JSON for full data')}</small>
          <table>
            <thead>
              <tr>
                {keys.map((k) => (
                  <th key={k}>{k}</th>
                ))}
              </tr>
            </thead>
            <tbody>
              {rows.map((r, i) => (
                <tr key={i}>
                  {keys.map((k) => (
                    <td key={k}>{JSON.stringify(r[k])}</td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </>
      )}
      {mode === 1 && <pre>{raw}</pre>}
      {mode === 2 && (
        <>
          <select onChange={(e) => select(e.target.value)}>
            {numbers.map((k) => (
              <option key={k}>{k}</option>
            ))}
          </select>{' '}
          {lo} – {hi}
          <svg viewBox="0 0 600 180">
            <polyline
              stroke="currentColor"
              fill="none"
              points={series
                .map((v, i) => `${(i * 596) / (series.length - 1) + 2},${175 - ((v - lo) * 170) / (hi - lo || 1)}`)
                .join(' ')}
            />
          </svg>
        </>
      )}
    </div>
  );
}
const labels: Record<string, string> = {
  start: '开始日期',
  from: '起始时间',
  to: '截止时间',
  window: '时间粒度',
  format: '格式',
  miner: '矿工',
  asset: '资产',
  ticker: '代码',
  tickers: '代码列表',
  symbols: '币种列表',
  address: '地址',
  chain: '网络',
  timestamp: '时间戳',
  period: '周期',
  source: '来源',
  base: '基础币',
  quote: '计价币',
  type: '类型',
  side: '方向',
  sortBy: '排序字段',
  sortType: '排序方向',
  pageSize: '每页数量',
  exchanges: '交易所列表',
  market: '市场',
  token: '代币',
  venue: '市场',
  startTimeMs: '开始时间',
  cursor: '游标',
  end: '结束日期',
  country: '国家',
  region: '地区',
  order: '排序',
  pair: '交易对',
  direction: '方向',
  amount: '数量',
  keyword: '关键词',
  days: '天数',
  contract: '合约',
  from_exchange: '来源交易所',
  to_exchange: '目标交易所',
  from_miner: '来源矿工',
  to_miner: '目标矿工',
  asset_class: '资产类别',
  category: '类别',
  q: '搜索',
  granularity: '粒度',
  unit: '单位',
  metric: '指标',
  event_id: '事件编号',
  BarStart: '起始时间',
  BarEnd: '结束时间',
  BarStartRequired: '起始时间',
  BarInterval: '周期',
  BarOrder: '排序',
  prompt: '提示词',
  max_tokens: '最大输出 Token',
  input: '输入文本',
  query: '关键词',
  contract_address: '合约地址',
  page: '页码',
  page_size: '每页数量',
  project_id: '项目 ID',
  startTime: '起始时间（毫秒）',
  limit: '数量上限',
  'K-Line': 'K 线',
  Liquidation: '爆仓',
  Indicators: '指标',
  'Funding Rate': '资金费率',
  'Order Book': '订单簿',
  'Open Interest': '持仓量',
  'Long/Short': '多空比',
  'Order Flow': '订单流',
  'Fund Flow': '资金流',
  'Market Orders': '市价单',
  'Large Trades': '大额成交',
  News: '新闻',
  Rankings: '排行榜',
  'Coin Info': '币种',
  symbol: '交易对',
  exchange: '交易所',
  interval: '周期',
  size: '数量',
  endTime: '截止时间（毫秒）',
  productType: '市场类型',
  baseCoin: '币种',
  exchangeType: '交易所类型',
};
export default function DataMarket({
  walletBalance,
  connected,
  showWallet,
  search,
  base,
  activeOffer,
  onAnalyze,
}: {
  walletBalance?: string;
  connected?: WalletSession;
  showWallet: () => void;
  search: string;
  base?: string;
  activeOffer?: import('../../shared/market-study').MarketStudy['offer'];
  onAnalyze: (s: string) => void;
}) {
  const t = useText(),
    zh = useLanguage() === 'zh',
    [catalog, load] = useState<DataOffer[]>([]),
    [account, access] = useState<Account>(),
    [cfg, configure] = useState<Config[]>([]);
  const [q, find] = useState(search),
    [byType, mode] = useState(false),
    [group, pick] = useState(''),
    [filtersOpen, toggleFilters] = useState(false),
    [method, bill] = useState(''),
    [max, cap] = useState(''),
    [only, limit] = useState(false),
    [type, setType] = useState(''),
    [provider, setProvider] = useState(''),
    [visible, display] = useState(new Set<string>()),
    root = useRef<HTMLDivElement>(null),
    [states, update] = useState<Record<string, State171>>({}),
    locks = useRef(new Set<string>()),
    session = useRef(connected),
    [saved, star] = useState<Saved>(() => local('market17:saved', {}));
  const [view, page] = useState(''),
    [busy, wait] = useState(false),
    lock = useRef(false),
    [message, note] = useState('');
  const title = (r: DataOffer) =>
    zh
      ? index[r.id]?.zh || r.title
      : /[一-龥]/.test(r.title)
        ? r.path.split('/').pop() || r.title
        : r.title.replaceAll('&#39;', "'").split(' (')[0];
  const label = (r: DataOffer) => types[metric(r)]?.[zh ? 0 : 1] || title(r);
  const get = (id: string): State171 => states[id] || { params: saved[id] || {} };
  function patch(id: string, part: Partial<State171>) {
    update((all) => ({ ...all, [id]: { ...(all[id] || { params: saved[id] || {} }), ...part } }));
  }
  useEffect(() => {
    session.current = connected;
    update((all) => Object.fromEntries(Object.entries(all).map(([id, v]) => [id, { ...v, quote: undefined }])));
  }, [connected]);
  useEffect(() => {
    const expires = Object.values(states).flatMap((s) => (s.quote ? [s.quote.expires] : []));
    if (!expires.length) return;
    const timer = setTimeout(
      () =>
        update((all) =>
          Object.fromEntries(
            Object.entries(all).map(([id, v]) => [
              id,
              v.quote && v.quote.expires <= Date.now()
                ? { ...v, quote: undefined, message: t('报价过期，请重新获取', 'Quote expired') }
                : v,
            ]),
          ),
        ),
      Math.max(1, Math.min(...expires) - Date.now() + 10),
    );
    return () => clearTimeout(timer);
  }, [states]);
  async function execute(row: DataOffer, pay = false) {
    const id = row.id,
      { params, quote, unknown } = get(id),
      wallet = connected;
    if (locks.current.has(id) || unknown) return;
    locks.current.add(id);
    patch(id, { busy: true, message: '', quote: undefined });
    let submitted = false;
    try {
      const payload = { path: id, params };
      if (pay) {
        if (!wallet || !quote?.enabled || session.current !== wallet) return;
        verify(id, params, quote);
        const proof = await sign(await wallet.provider(), wallet.address, quote);
        await wallet.provider();
        verify(id, params, quote);
        if (session.current !== wallet) return;
        submitted = true;
        const result = await post('/data-market/pay', proof);
        patch(id, { result, previous: false });
      } else if (row.status === 'quote') {
        quoteTarget(id, params);
        const offer: Quote402 = await post('/data-market/quote', payload);
        verify(id, params, offer);
        if (wallet === session.current) patch(id, { quote: offer });
      } else if (row.status === 'ready')
        patch(id, { result: await post('/data-market/query', payload), previous: false });
    } catch (e) {
      patch(id, {
        unknown: submitted,
        message: submitted
          ? t('付款待核对，请先查看我的查询', 'Check payment history before retrying')
          : String((e as Error).message),
      });
    } finally {
      locks.current.delete(id);
      patch(id, { busy: false });
    }
  }
  const run = async (fn: () => Promise<void>) => {
    if (lock.current) return;
    lock.current = true;
    wait(true);
    note('');
    try {
      await fn();
    } catch (e) {
      note((e as Error).message);
    } finally {
      lock.current = false;
      wait(false);
    }
  };
  const refresh = async () => {
    const [list, config, acct] = await Promise.all([
      api('/data-market/catalog'),
      api('/data-market/providers'),
      api('/data-market/history'),
    ]);
    load(list.routes);
    configure(config.credentials);
    access(acct);
  };
  function open() {
    page('');
    note('');
  }
  function reset() {
    pick('');
    setType('');
    setProvider('');
    limit(false);
    bill('');
    cap('');
    find('');
  }
  useEffect(() => {
    void run(refresh);
  }, []);
  useEffect(() => {
    reset();
    find(search);
    open();
  }, [search]);
  useEffect(() => {
    if (!activeOffer || !catalog.length || activeOffer.expires < Date.now()) return;
    const selected = catalog.find((r) => r.id === activeOffer.path);
    if (selected && !locks.current.has(selected.id)) {
      open();
      reset();
      find(selected.id);
      patch(selected.id, {
        params: Object.fromEntries(
          fields(selected)
            .filter((k) => Object.hasOwn(activeOffer.params, k))
            .map((k) => [k, activeOffer.params[k]]),
        ),
        quote: undefined,
        previous: true,
      });
    }
  }, [activeOffer, catalog.length]);
  const filtered = useMemo(
    () =>
      catalog
        .filter(
          (r) =>
            (!only || !!saved[r.id]) &&
            (!method || method === r.method) &&
            (!max || (r.price != null && r.price <= Number(max))) &&
            [
              r.id,
              r.version,
              index[r.id]?.zh,
              label(r),
              r.source,
              r.title,
              r.path,
              r.category,
              r.type,
              r.scope,
              r.asset,
              /持仓量/.test(r.title) ? 'oi open interest' : '',
              /资金费率/.test(r.title) ? 'funding rate' : '',
            ]
              .join(' ')
              .toLowerCase()
              .includes(q.trim().toLowerCase()) &&
            (!/^v17-\d+$/i.test(q.trim()) || r.id === q.trim().toLowerCase()),
        )
        .sort(
          (a, b) => sortOrder[a.status] - sortOrder[b.status] || (a.price ?? Infinity) - (b.price ?? Infinity),
        ),
    [catalog, only, saved, method, max, q, zh],
  );
  const groupOf = (r: DataOffer) => (byType ? r.category : r.source);
  const groups = byType ? Object.keys(categories) : providers;
  const matches = type ? filtered : filtered.filter((r) => !group || groupOf(r) === group);
  const typed = matches.filter((r) => !type || metric(r) === type);
  const selected = typed.filter((r) => !provider || r.source === provider);
  const source = !byType && group;
  const sections = source ? sourceSections(selected, zh, categories) : [];
  const starts = new Map(sections.map((section) => [section.items[0].id, section]));
  const rows = source ? sections.flatMap((section) => section.items) : selected;
  const jump = (id: string) => {
    const el = root.current;
    const heading = el?.querySelector<HTMLElement>('[data-group="' + id + '"]');
    if (el && heading)
      el.scrollTop +=
        heading.getBoundingClientRect().top -
        el.getBoundingClientRect().top -
        (el.querySelector('.head171')?.clientHeight || 0);
  };
  const heights = useRef(new Map<string, number>());
  const ids = rows.map((r) => r.id).join(',');
  useEffect(() => {
    const el = root.current;
    if (!el || view) return;
    el.scrollTop = 0;
    const size = new ResizeObserver((entries) => {
      for (const { target, contentRect } of entries) {
        if (target.children.length && contentRect.height > 0)
          heights.current.set(target.getAttribute('data-endpoint')!, contentRect.height);
      }
    });
    const observer = new IntersectionObserver(
      (entries) =>
        display((old) => {
          const next = new Set(old);
          for (const { target, isIntersecting } of entries) {
            const id = target.getAttribute('data-endpoint')!;
            if (isIntersecting) next.add(id);
            else next.delete(id);
          }
          return next;
        }),
      { root: el, rootMargin: '450px 0px' },
    );
    el.querySelectorAll('[data-endpoint]').forEach((r) => {
      observer.observe(r);
      size.observe(r);
    });
    return () => {
      observer.disconnect();
      size.disconnect();
    };
  }, [ids, view, source]);
  const past = local<{ expires: number; value: unknown } | null>('coink:last-purchase', null);
  function bookmark(a: DataOffer, params: Params) {
    const next = { ...saved };
    if (next[a.id]) delete next[a.id];
    else next[a.id] = params;
    star(next);
    try {
      setScopedItem('market17:saved', JSON.stringify(next));
    } catch {
      note(t('未保存到本机', 'Local storage unavailable'));
    }
  }
  return (
    <div className="m17">
      <div className="line17 marketNav171">
        {[
          ['', t('目录', 'Catalog')],
          ['orders', t('我的查询', 'History')],
          ['keys', t('数据源设置', 'Data sources')],
          ['help', t('反馈', 'Support')],
        ].map(([id, label], i) => (
          <button
            key={id}
            aria-pressed={view === id}
            disabled={busy}
            onClick={() => {
              page(id);
              note('');
              if (id === 'orders') void run(async () => access(await api('/data-market/history')));
            }}
          >
            {
              [
                <Library size={16} />,
                <History size={16} />,
                <KeyRound size={16} />,
                <MessageSquareText size={16} />,
              ][i]
            }
            {label}
          </button>
        ))}
        {account?.allowed && (
          <button className="wallet171" onClick={showWallet}>
            <Wallet size={16} />
            {connected
              ? connected.address.slice(0, 6) +
                '…' +
                connected.address.slice(-4) +
                ' · Base' +
                (walletBalance ? ' · ' + walletBalance : '')
              : t('连接钱包', 'Connect wallet')}
          </button>
        )}
      </div>
      {message && (
        <div role="alert">
          {message} {!catalog.length && <button onClick={() => void run(refresh)}>{t('重试', 'Retry')}</button>}
        </div>
      )}
      {busy && <small role="status">{t('处理中…', 'Working…')}</small>}
      {view === 'help' ? (
        <Feedback admin={!!account?.admin} close={() => open()} />
      ) : view === 'keys' ? (
        <article>
          <h2>{t('个人数据源', 'Personal API access')}</h2>
          <p>
            {t(
              '优先使用你的个人套餐。密钥保存后不可查看，移除后恢复使用已授权的平台套餐。',
              'Personal plan first. Remove your key to return to eligible platform access.',
            )}
          </p>
          {cfg.map((c) => (
            <form
              key={c.source}
              onSubmit={(e) => {
                e.preventDefault();
                const form = e.currentTarget,
                  value = String(new FormData(form).get('key') || '').trim();
                if (value)
                  void run(async () => {
                    await post('/data-market/providers', { source: c.source, value });
                    form.reset();
                    await refresh();
                  });
              }}
            >
              <strong>{c.source}</strong> ·{' '}
              {c.personal
                ? t('已保存', 'Saved')
                : c.platform
                  ? t('平台已配置', 'Platform configured')
                  : t('未配置', 'Not set')}
              <div className="line17">
                <input
                  required
                  disabled={!c.writable || busy}
                  type="password"
                  name="key"
                  placeholder={c.writable ? 'API Key' : t('未启用加密存储', 'Encrypted storage unavailable')}
                  autoComplete="new-password"
                />
                <button disabled={!c.writable || busy}>{t('保存', 'Save')}</button>
                {c.personal && (
                  <button
                    type="button"
                    disabled={busy}
                    onClick={() =>
                      void run(async () => {
                        await post('/data-market/providers', { source: c.source, value: '' });
                        await refresh();
                      })
                    }
                  >
                    {t('移除', 'Remove')}
                  </button>
                )}
              </div>
              <button
                type="button"
                disabled={busy}
                aria-pressed={c.consent}
                onClick={() =>
                  void run(async () => {
                    await post('/data-market/consent', { source: c.source, enabled: !c.consent });
                    await refresh();
                  })
                }
              >
                {c.consent
                  ? t('已允许 AI 消耗套餐 · 点击关闭', 'Allow AI queries · on')
                  : t('允许 AI 使用该套餐 · 已关闭', 'Allow AI queries · off')}
              </button>
            </form>
          ))}
        </article>
      ) : view === 'orders' ? (
        <article>
          <h2>{t('我的查询', 'My history')}</h2>
          {account?.queries?.map((o, i) => (
            <p key={i}>
              {new Date(o.at).toLocaleString()} · {catalog.find((a) => a.id === o.route)?.title} · {o.status}
            </p>
          ))}
          {account?.orders.map((o) => (
            <p key={o.id}>
              {new Date(o.created).toLocaleString()} · {o.state} ·{' '}
              {o.amount ? price402(o.amount) + ' USDC' : t('结算待核对', 'Settlement unknown')} · {o.id} {o.tx}
            </p>
          ))}
          {!account?.orders.length && !account?.queries?.length && <p>{t('暂无记录', 'No records')}</p>}
          {past && past.expires > Date.now() && <Result value={past.value} save={false} />}
        </article>
      ) : (
        <>
          <div className="filters171 tools171" data-expanded={filtersOpen}>
            <div className="segment171">
              {[false, true].map((by) => (
                <button
                  key={+by}
                  aria-pressed={byType === by}
                  onClick={() => {
                    mode(by);
                    pick('');
                    setType('');
                    setProvider('');
                  }}
                >
                  {by ? t('按数据类型', 'By metric') : t('按数据源', 'By source')}
                </button>
              ))}
            </div>
            <label className="search171">
              <Search size={16} />
              <input
                type="search"
                placeholder={t('搜索端点、指标、供应商…', 'Search endpoints…')}
                value={q}
                onChange={(e) => find(e.target.value)}
              />
            </label>
            <button
              className="filterToggle171"
              aria-label={t('筛选', 'Filters')}
              aria-expanded={filtersOpen}
              aria-pressed={!!(method || max || only)}
              onClick={() => toggleFilters(!filtersOpen)}
            >
              <SlidersHorizontal size={16} />
            </button>
            <select aria-label={t('计费方式', 'Billing')} value={method} onChange={(e) => bill(e.target.value)}>
              <option value="">{t('全部通道', 'All channels')}</option>
              <option value="api">API</option>
              <option value="x402">x402</option>
              <option value="pending">{t('待核实', 'Pending')}</option>
            </select>
            <input
              type="number"
              min="0"
              step="any"
              placeholder={t('最高 USDC', 'Max USDC')}
              value={max}
              onChange={(e) => cap(e.target.value)}
            />
            <button aria-pressed={only} onClick={() => limit(!only)}>
              <Bookmark size={15} />
              {t('收藏', 'Saved')}
            </button>
            <button onClick={reset}>
              <RotateCcw size={14} />
              {t('重置', 'Reset')}
            </button>
          </div>
          <div className="m17grid market171">
            <div className="mobile171">
              <select
                value={group}
                aria-label={byType ? t('分类', 'Category') : t('来源', 'Source')}
                onChange={(e) => {
                  pick(e.target.value);
                  setType('');
                  setProvider('');
                }}
              >
                {['', ...groups].map((g) => (
                  <option key={g} value={g}>
                    {g ? (zh ? g : categories[g] || g) : t('全部', 'All')} ·{' '}
                    {filtered.filter((r) => !g || groupOf(r) === g).length}
                  </option>
                ))}
              </select>
              {byType && (
                <select
                  value={type}
                  aria-label={t('数据类型', 'Metric')}
                  onChange={(e) => {
                    setType(e.target.value);
                    setProvider('');
                  }}
                >
                  <option value="">{t('所有类型', 'All metrics')}</option>
                  {Array.from(
                    new Map(
                      filtered.filter((r) => !group || r.category === group).map((r) => [metric(r), label(r)]),
                    ),
                  ).map(([k, v]) => (
                    <option key={k} value={k}>
                      {v}
                    </option>
                  ))}
                </select>
              )}
            </div>
            <nav>
              <h3>{byType ? t('数据分类', 'Categories') : t('数据供应商', 'Providers')}</h3>
              {['', ...groups].map((g) => {
                const subset = filtered.filter((r) => !g || groupOf(r) === g);
                return (
                  <div key={g}>
                    <button
                      aria-pressed={group === g && !type}
                      onClick={() => {
                        pick(g);
                        setType('');
                        setProvider('');
                      }}
                    >
                      {!byType && <SourceIcon source={g} />}
                      <span>{g ? (zh ? g : categories[g] || g) : t('全部', 'All')}</span>{' '}
                      <small>{subset.length}</small>
                    </button>
                    {byType &&
                      g &&
                      group === g &&
                      Array.from(new Set(subset.map(metric))).map((k) => {
                        const options = filtered.filter((r) => metric(r) === k);
                        return (
                          <button
                            className="metric171"
                            key={k}
                            aria-pressed={k === type}
                            onClick={() => {
                              setType(k);
                              setProvider('');
                            }}
                          >
                            {label(options[0])}
                            <small>{options.length}</small>
                          </button>
                        );
                      })}
                  </div>
                );
              })}
            </nav>
            <section>
              {!source && (
                <div className="filters171 summary171">
                  <b>
                    {type && typed.length
                      ? label(typed[0])
                      : group
                        ? zh
                          ? group
                          : categories[group]
                        : only
                          ? t('我的收藏', 'Saved')
                          : t('全部端点', 'All endpoints')}{' '}
                    <span>({rows.length})</span>
                  </b>
                  {byType && (
                    <select
                      aria-label={t('数据供应商', 'Provider')}
                      value={provider}
                      onChange={(e) => setProvider(e.target.value)}
                    >
                      <option value="">{t('全部供应商', 'All providers')}</option>
                      {providers
                        .filter((p) => typed.some((r) => r.source === p))
                        .map((p) => (
                          <option key={p}>{p}</option>
                        ))}
                    </select>
                  )}
                  <small>{t('费用以实时报价或套餐为准', 'Final cost depends on plan or live quote')}</small>
                </div>
              )}
              <div ref={root} className="scroll171">
                {source && <SourceIntro source={source} count={rows.length} sections={sections} jump={jump} />}
                {!source && (
                  <div className="line171 head171">
                    {(zh
                      ? ['数据名称', '供应商', '报价', '输入数据', '返回内容', '操作']
                      : ['Data', 'Provider', 'Price', 'Inputs', 'Response', 'Action']
                    ).map((v) => (
                      <b key={v}>{v}</b>
                    ))}
                  </div>
                )}
                {!rows.length && <p>{t('没有匹配端点', 'No matching endpoints')}</p>}
                {rows.flatMap((row) => {
                  const section = starts.get(row.id);
                  const heading = section && (
                    <h3 key={'group-' + row.id} data-group={row.id} className="section171">
                      {section.name} <span>({section.items.length})</span>
                    </h3>
                  );
                  const { id, status } = row,
                    { params, quote, result, previous, busy, message, more, details, unknown } = get(id);
                  if (!visible.has(id) && !details && !quote && !result && !busy)
                    return [
                      heading,
                      <article
                        key={id}
                        data-endpoint={id}
                        aria-label={title(row)}
                        className="spacer171"
                        style={{ height: heights.current.get(id) }}
                      />,
                    ];
                  const change = (part: Params) => {
                    const next = { ...params, ...part };
                    for (const k in next) if (!next[k]) delete next[k];
                    patch(id, { params: next, quote: undefined, message: '', previous: true });
                  };
                  const all = fields(row),
                    req = all.filter((k) => row.required.includes(k) || direct.includes(id) || id === 'v17-601'),
                    main = req.length ? req : all.slice(0, 2);
                  const action = unknown
                    ? t('核对付款', 'Check payment')
                    : status === 'quote'
                      ? t('获取报价', 'Quote')
                      : status === 'ready'
                        ? result
                          ? t('重新查询', 'Retry')
                          : t('查询', 'Query')
                        : status === 'pending'
                          ? t('待接入', 'Pending')
                          : row.reason === 'configuration'
                            ? t('平台未配置', 'Not configured')
                            : status === 'key'
                              ? t('配置密钥', 'Set key')
                              : row.reason === 'maintenance'
                                ? t('暂时维护', 'Maintenance')
                                : row.reason === 'license'
                                  ? t('待授权', 'License pending')
                                  : t('需要权限', 'Access required');
                  const description =
                    status === 'pending'
                      ? t('尚未接入供应商原生查询', 'Native integration pending')
                      : row.reason === 'maintenance'
                        ? t('供应商已暂停新查询', 'Provider paused')
                        : row.reason === 'license'
                          ? t('尚未取得该端点的数据展示许可', 'Display permission pending')
                          : row.reason === 'configuration'
                            ? t('请联系站长配置数据源或加密存储', 'Contact admin for configuration')
                            : t('请核对数据市场权限', 'Check market access');
                  const interactive = status === 'ready' || status === 'quote';
                  const hasInputs = !source || (!!all.length && (interactive || details || !!result));
                  const caption = responseText(row, zh, label(row));
                  const simple = result?.json as any,
                    raw = simple?.data ?? simple,
                    scalar = raw != null && typeof raw !== 'object' ? raw : (raw?.price ?? raw?.lastPrice);
                  return [
                    heading,
                    <article key={id} data-endpoint={id} className="endpoint171" data-status={status}>
                      <div className={source ? 'line171 sourceCard171' : 'line171'} data-inputs={hasInputs}>
                        <div>
                          <button
                            className="name171"
                            aria-expanded={!!details}
                            onClick={() => patch(id, { details: !details })}
                            title={row.path}
                          >
                            {source && row.method !== 'pending' && (
                              <span className="channel171">{row.method === 'api' ? 'API' : 'x402'}</span>
                            )}
                            <span>{title(row)}</span>
                            <ChevronDown size={14} />
                          </button>
                          <small>
                            {[
                              row.asset,
                              /^V\d/.test(row.version) ? row.version : '',
                              !source && !group ? (zh ? row.category : categories[row.category]) : '',
                            ]
                              .filter(Boolean)
                              .join(' · ')}
                          </small>
                          {source && (
                            <div className="caption171">
                              {caption !== title(row) ? caption : row.path ? <code>{row.path}</code> : row.scope}
                            </div>
                          )}
                        </div>
                        <div className="provider171">
                          {row.source}
                          <small>
                            {row.method === 'api'
                              ? t('官方 API', 'API')
                              : row.method === 'pending'
                                ? t('待核实', 'Pending')
                                : 'x402'}
                          </small>
                        </div>
                        <div className="price171" hidden={!!source && row.method === 'pending'}>
                          {quote ? (
                            <>
                              <b>{price402(quote.requirements.amount)}</b> <small>USDC</small>
                            </>
                          ) : row.method === 'api' ? (
                            t('套餐', 'Plan')
                          ) : row.price != null ? (
                            <>
                              <b>≈ {row.price}</b> <small>USDC</small>
                            </>
                          ) : (
                            t('待核实', 'Pending')
                          )}
                        </div>
                        <div className="inputs171" hidden={!hasInputs}>
                          {hasInputs && (visible.has(id) || details) && (
                            <form
                              id={id}
                              onSubmit={(e) => {
                                e.preventDefault();
                                if (!quote && !unknown && ['ready', 'quote'].includes(status)) void execute(row);
                              }}
                            >
                              {(more ? all : main).map((k) => (
                                <label key={k}>
                                  <small>
                                    {zh ? labels[k] || labels[k.toLowerCase()] || k : k}
                                    {req.includes(k) ? ' *' : ''}
                                  </small>
                                  <input
                                    disabled={busy}
                                    required={req.includes(k)}
                                    value={params[k] || ''}
                                    type={k === 'start' ? 'date' : 'text'}
                                    placeholder={
                                      k === 'symbol'
                                        ? direct.includes(id) || id === 'v17-601'
                                          ? 'BTC'
                                          : 'BTCUSDT'
                                        : k === 'interval' && id === 'v17-578'
                                          ? '5m / 1h / 1d'
                                          : ''
                                    }
                                    onChange={(e) =>
                                      change({
                                        [k]: k === 'symbol' ? e.target.value.toUpperCase() : e.target.value,
                                      })
                                    }
                                  />
                                </label>
                              ))}
                              {!all.length && <small>{t('参数待确认', 'Inputs unverified')}</small>}
                              {all.length > main.length && (
                                <button type="button" onClick={() => patch(id, { more: !more })}>
                                  {more ? t('收起', 'Less') : t('更多条件', 'More')}
                                </button>
                              )}
                              {base && all.includes('symbol') && (
                                <button
                                  className="use171"
                                  type="button"
                                  disabled={busy}
                                  onClick={() => change({ symbol: base })}
                                >
                                  {t('带入', 'Use')} {base}
                                </button>
                              )}
                            </form>
                          )}
                        </div>
                        <div className="return171" hidden={!!source && !result && !message}>
                          {result ? (
                            <>
                              {previous && <small>{t('上一次查询', 'Previous result')}</small>}
                              <strong>
                                {typeof scalar === 'string' || typeof scalar === 'number'
                                  ? scalar
                                  : t('已返回数据', 'Received')}
                              </strong>
                              <small>{new Date(result.at).toLocaleString()}</small>
                            </>
                          ) : (
                            <span className="response171">{caption}</span>
                          )}
                          {message && <p role="alert">{message}</p>}
                        </div>
                        <div>
                          <button
                            className="do171"
                            form={id}
                            disabled={busy || !!quote}
                            type={!unknown && (status === 'ready' || status === 'quote') ? 'submit' : 'button'}
                            onClick={() => {
                              if (unknown) page('orders');
                              else if (status === 'key' && !row.reason) page('keys');
                              else if (!['ready', 'quote'].includes(status)) patch(id, { details: !details });
                            }}
                          >
                            {status === 'quote' && !busy && !unknown && <Zap size={14} />}
                            {busy ? t('处理中', 'Working') : action}
                          </button>
                          <button
                            className="save171"
                            aria-label={t('收藏参数', 'Save query')}
                            title={t('收藏参数', 'Save query')}
                            aria-pressed={!!saved[id]}
                            onClick={() => bookmark(row, params)}
                          >
                            <Bookmark size={16} fill={saved[id] ? 'currentColor' : 'none'} />
                          </button>
                        </div>
                      </div>
                      {details && (
                        <EndpointInfo
                          row={row}
                          title={title(row)}
                          amount={quote ? price402(quote.requirements.amount) : undefined}
                          close={() => patch(id, { details: false })}
                          status={
                            ['ready', 'quote'].includes(status)
                              ? ''
                              : status === 'key' && !row.reason
                                ? t('请配置密钥', 'Set your key')
                                : description
                          }
                        />
                      )}
                      {quote && (
                        <div className="buy17">
                          {row.source} · Base · {price402(quote.requirements.amount)} USDC ·{' '}
                          {t('有效至', 'Expires')} {new Date(quote.expires).toLocaleTimeString()} ·{' '}
                          {!quote.enabled ? (
                            t('展示许可待确认，付款关闭', 'Display rights pending. Payment disabled.')
                          ) : !connected ? (
                            <button onClick={showWallet}>{t('连接后重新报价', 'Connect then refresh')}</button>
                          ) : (
                            <button disabled={busy} onClick={() => void execute(row, true)}>
                              {t('本次签名付款', 'Sign and pay once')} {price402(quote.requirements.amount)} USDC
                            </button>
                          )}
                          <button disabled={busy} onClick={() => patch(id, { quote: undefined })}>
                            {t('放弃', 'Cancel')}
                          </button>
                        </div>
                      )}
                      {result && (
                        <div className="info171">
                          {result.readable && (
                            <button
                              onClick={() => {
                                onAnalyze('');
                                window.dispatchEvent(new CustomEvent('coink:interpret', { detail: result.id }));
                              }}
                            >
                              {t('交给 AI 解读 · 消耗模型额度', 'Analyze · uses quota')}
                            </button>
                          )}
                          <Result key={result.id} value={result.json} save={row.save} />
                        </div>
                      )}
                    </article>,
                  ];
                })}
                {!!rows.length && (
                  <footer className="foot171">
                    <span>Coink · {t('数据市场', 'Data market')}</span>
                    <button onClick={() => page('keys')}>{t('数据源设置', 'Data sources')}</button>
                    <button onClick={() => page('help')}>{t('反馈', 'Support')}</button>
                    <button onClick={() => root.current?.scrollTo(0, 0)}>{t('返回顶部', 'Back to top')} ↑</button>
                  </footer>
                )}
              </div>
            </section>
          </div>
        </>
      )}
    </div>
  );
}
function Feedback({ admin, close }: { admin: boolean; close: () => void }) {
  const guest = isGuestWorkspace(),
    [own, mine] = useState<{ id: string; body: string; reply?: string; created: number }[]>([]);
  const refresh = async () => mine(await api('/contact/mine'));
  useEffect(() => {
    if (!guest) void refresh().catch(() => {});
  }, [guest]);
  const t = useText(),
    [body, type] = useState(''),
    [id, setId] = useState(''),
    [token, key] = useState(''),
    [status, note] = useState(''),
    [items, list] = useState<{ id: string; body: string; reply?: string }[]>([]);
  const act = async (fn: () => Promise<void>) => {
    try {
      await fn();
    } catch (e) {
      note((e as Error).message);
    }
  };
  return (
    <article>
      <button onClick={close}>← {t('返回', 'Back')}</button>
      <h2>{t('站内私密反馈', 'Private support')}</h2>
      <p>
        {t(
          '请勿填写密钥或签名。保存编号和查询凭证，凭证仅显示一次。',
          'Never submit secrets or signatures. Keep both the ID and the one-time displayed lookup code.',
        )}
      </p>
      <textarea maxLength={3000} value={body} onChange={(e) => type(e.target.value)} />
      <button
        disabled={body.trim().length < 3}
        onClick={() =>
          void act(async () => {
            const r = await post(guest ? '/contact/private' : '/contact/mine', { body });
            key(r.token);
            setId(r.id);
            type('');
            note(t('已提交，请保存下方两项', 'Submitted. Save both fields.'));
            if (!guest) await refresh();
          })
        }
      >
        {t('提交', 'Submit')}
      </button>
      <div className="dm-params">
        <label>
          {t('编号', 'ID')}
          <input value={id} onChange={(e) => setId(e.target.value)} />
        </label>
        <label>
          {t('查询凭证', 'Lookup code')}
          <input value={token} onChange={(e) => key(e.target.value)} />
        </label>
      </div>
      <button
        onClick={() =>
          void act(async () =>
            note((await post('/contact/status', { id, token })).reply || t('等待处理', 'Pending')),
          )
        }
      >
        {t('查询进度', 'Check status')}
      </button>{' '}
      {status}
      {!guest && (
        <details>
          <summary>
            {t('我的反馈', 'My requests')} · {own.length}
          </summary>
          {own.map((r) => (
            <p key={r.id}>
              {new Date(r.created).toLocaleString()} · {r.id}
              <br />
              {r.body}
              <br />
              {r.reply || t('等待处理', 'Pending')}
              {r.reply && (
                <button
                  disabled={body.trim().length < 3}
                  onClick={() =>
                    void act(async () => {
                      await post('/contact/follow', { id: r.id, body });
                      type('');
                      await refresh();
                    })
                  }
                >
                  {t('用上方内容追问', 'Follow up with message above')}
                </button>
              )}
            </p>
          ))}
        </details>
      )}
      {admin && (
        <>
          <button onClick={() => void act(async () => list(await api('/contact/admin')))}>
            {t('管理反馈', 'Review requests')}
          </button>
          {items.map((r) => (
            <p key={r.id}>
              {r.id} · {r.body} · {r.reply}
              <button
                disabled={!body.trim()}
                onClick={() =>
                  void act(async () => {
                    await post('/contact/admin', { id: r.id, reply: body });
                    type('');
                    note('OK');
                  })
                }
              >
                {t('将上方内容作为回复', 'Reply with message above')}
              </button>
            </p>
          ))}
        </>
      )}
    </article>
  );
}
