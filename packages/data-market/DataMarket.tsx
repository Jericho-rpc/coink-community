import {BillingTabs,keySites,PlanDetail,PlanGuide} from './ProviderPlans';
import {matchesPlan,planLabel,type Billing} from './provider-plans';
import { Requests, MarketActions, Feedback } from '@coink/edition';
import pairs from '../../shared/peers172.json';
import { Placeholder } from '../../src/ui/Loading';
import { direct, providers, quoteTarget, type DataOffer, type DataResult } from '../../shared/providers17';
import { useEffect, useMemo, useRef, useState } from 'react';
import { SavedPurchases } from './SavedPurchases';
import { parsePayload } from './interpretation/parser';
import { InterpretSelection } from './InterpretSelection';
import { Result } from './Result';
import { fieldCaption, formatParameters } from './result-insights';
import { label as resultLabel, formatValue } from './result-reader';
import { OrderDetails,Sample,StorageNote,type Order } from './OrderDetails';
import { api,ApiError } from '../../src/api';
import { useLanguage, useText } from '../../src/language';
import { getScopedItem, setScopedItem, isGuestWorkspace } from '../../src/storage';
import { check402, price402, type Quote402 } from '../../shared/data-market';
import {walletIssue} from '../wallet/browserWallet';
import { sign, type WalletSession } from '../../src/feeds/wallet';
import {
  X,
  ChevronLeft,
  ChevronRight,
  ChartNoAxesCombined,
  Waves,
  Flame,
  ChartCandlestick,
  Layers,
  Landmark,
  ChartColumn,
  Globe,
  Blocks,
  Bitcoin,
  ChartBar,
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
import {
  EndpointInfo,
  SourceIcon,
  SourceIntro,
  sourceURL,
  sourceSections,
  responseText,
} from '../../src/ui/terminal/MarketPresentation';
import '../../src/components/DataMarket.css';
import '../../src/components/EndpointTable.css';
import mapping from '../../shared/metrics171.json';
const index: Record<string, { metric: string; zh: string }> = mapping;
const metric = (r: DataOffer) => index[r.id]?.metric || r.id;
const categoryIcons = [
  ChartNoAxesCombined,
  Waves,
  Flame,
  ChartCandlestick,
  Layers,
  Landmark,
  ChartColumn,
  Globe,
  Blocks,
  Bitcoin,
  ChartBar,
];
function readableText(value: string) {
  return value
    .replaceAll('&#39;', "'")
    .replaceAll('&amp;', '&')
    .replaceAll('&quot;', '"')
    .replaceAll('&lt;', '<')
    .replaceAll('&gt;', '>');
}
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
  submitted?: Params;
  paid?: string;
  previous?: boolean;
  unknown?: boolean;
  orderId?:string;
  more?: boolean;
  details?: boolean;
};
type Receipt = { row: DataOffer; state: State171; result: DataResult };
function FieldComparison({ first, second }: { first: Receipt; second: Receipt }) {
  const t = useText();
  function values(result: DataResult) {
    let payload = result.json;
    try { payload = parsePayload(payload, result.original); } catch { return {}; }
    const data = (payload as { data?: unknown })?.data ?? payload;
    const row = Array.isArray(data) ? data[0] : data;
    return row && typeof row === 'object' ? (row as Record<string, unknown>) : {};
  }
  const left = values(first.result),
    right = values(second.result);
  const keys = Object.keys(left).filter(
    (k) => Object.hasOwn(right, k) && typeof left[k] !== 'object' && typeof right[k] !== 'object',
  );
  if (!keys.length || metric(first.row) !== metric(second.row)) return null;
  return (
    <details className="fields2">
      <summary>
        {t('首行同名字段', 'Matching fields · first row')} · {keys.length}
      </summary>
      <table>
        <thead>
          <tr>
            <th>{t('字段', 'Field')}</th>
            <th>{first.row.source}</th>
            <th>{second.row.source}</th>
          </tr>
        </thead>
        <tbody>
          {keys.map((k) => (
            <tr key={k}>
              <td title={k}>{resultLabel(k,t)}</td>
              <td>{formatValue(k,left[k],t)}</td>
              <td>{formatValue(k,right[k],t)}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </details>
  );
}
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
const fields = (a: DataOffer) => a.fields;
const peers: Record<string, string> = pairs;
const sortOrder = { ready: 0, quote: 1, key: 2, paused: 3, pending: 4 };
type Config = { storageError?:boolean; last?:string; lastAt?:number; aiCount:number; consent: boolean; source: string; personal: boolean; platform: boolean; writable: boolean };
type Account = {
  admin: boolean;
  allowed: boolean;
  orders: Order[];
  more:boolean; page:number; unresolved:number;
  queries?: { route: string; at: number; status: string; params?:string }[];
};
type Saved = Record<string, Params>;
const post = (path: string, body: unknown) => api(path, { method: 'POST', body: JSON.stringify(body) });
export default function DataMarket({
  assetsRequest,
  walletBalance,
  connected,
  showWallet,
  search,
  base,
  activeOffer,
  onAnalyze,
}: {
  assetsRequest?: number;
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
    [group, pick] = useState(''),
    [filtersOpen, toggleFilters] = useState(false),
    [method, bill] = useState<Billing>(()=>search?'all':new URLSearchParams(location.search).get('provider')==='CryptoQuant'?'api':'x402'),
    [tier,setTier] = useState(''),
    [max, cap] = useState(''),
    [only, limit] = useState(false),
    [type, setType] = useState(''),
    [provider, setProvider] = useState(new URLSearchParams(location.search).get('provider') || ''),
    root = useRef<HTMLDivElement>(null),
    [states, update] = useState<Record<string, State171>>({}),
    locks = useRef(new Set<string>()),
    session = useRef(connected),
    [saved, star] = useState<Saved>(() => local('market17:saved', {}));
  const [seed, seedName] = useState('');
  function add(name = '') {
    seedName(name);
    page('apply');
  }
  const [expandedSource, expandSource] = useState('');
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
  const defaults = (id: string): Params =>
    (method==='free'||tier==='Basic') && catalog.some(row=>row.id===id&&row.source==='CryptoQuant'&&row.fields.includes('window'))
      ? {window:'day'} : id === 'v17-10'
      ? {
          marketType: 'core_perp',
          symbol: 'BTC',
          column: '0',
          columnEnd: '17',
          row: '0',
          rowEnd: '19',
          side: 'long',
          limit: '50',
          offset: '0',
        }
      : {};
  const get = (id: string): State171 => states[id] || { params: saved[id] || defaults(id) };
  function patch(id: string, part: Partial<State171>) {
    update((all) => ({ ...all, [id]: { ...(all[id] || { params: saved[id] || defaults(id) }), ...part } }));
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
    if (!connected && row.status === 'quote') {
      showWallet();
      return;
    }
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
        patch(id, { result, submitted: params, paid: price402(quote.requirements.amount), previous: false });
      } else if (row.status === 'quote') {
        quoteTarget(id, params);
        const offer: Quote402 = await post('/data-market/quote', payload);
        verify(id, params, offer);
        if (wallet === session.current) patch(id, { quote: offer });
      } else if (row.status === 'ready')
        patch(id, { result: await post('/data-market/query', payload), submitted: params, previous: false });
    } catch (e) {
      patch(id, {
        orderId:e instanceof ApiError&&typeof e.data?.orderId==='string'?e.data.orderId:submitted?quote?.id:undefined,
        unknown: submitted && !(e instanceof ApiError && [400,403,409].includes(e.status)) || e instanceof ApiError && ['existing_order','provider_access_denied'].includes(e.data?.code),
        message: e instanceof ApiError && e.data?.code==='provider_access_denied'
          ? t('供应商拒绝访问。新付款暂停至 ','Provider denied access. New payments paused until ')+new Date(e.data.holdUntil).toLocaleString()+t('。请查看原订单，等待供应商确认恢复。','. Check the order and wait for provider confirmation.')
          : e instanceof ApiError && ['provider_http_401','provider_http_403'].includes(e.data?.issue)
          ? t('供应商拒绝访问，请勿重复签名。','Provider denied access. Do not sign again. ')+(e.data.code==='paid_no_data'?t('已确认付款，请查看原订单。','Payment confirmed. Check the order.'):t('系统正在核对扣款状态。','Checking payment status.'))
          : e instanceof ApiError && (e.status<500||e.data?.code==='paid_no_data') ? e.message : submitted
          ? t('付款待核对，请先查看我的查询', 'Check payment history before retrying')
          : walletIssue(e)==='WALLET_REJECT' ? t('已取消签名，未付款','Signature cancelled. No payment.') : String((e as Error).message),
      });
    } finally {
      if(submitted)void request('history');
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
  type Part='catalog'|'providers'|'history';
  const [errors,report]=useState<Partial<Record<Part,boolean>>>({});
  const [pending,setPending]=useState<Partial<Record<Part,boolean>>>({});
  const loads=useRef<Record<Part,number>>({catalog:0,providers:0,history:0});
  const filters=useRef(new URLSearchParams());
  const [searchKey,changeKey]=useState(0);
  const request=async(part:Part)=>{
    const version=++loads.current[part];
    setPending(old=>({...old,[part]:true}));
    try{
      const data=await api('/data-market/'+part+(part==='history'?'?'+filters.current.toString():''));
      if(loads.current[part]!==version)return;
      if(part==='catalog')load(data.routes);
      else if(part==='providers')configure(data.credentials);
      else {
        access(data);
        for(const o of (data as Account).orders){
          if(o.route&&states[o.route]?.orderId===o.id&&['expired','confirmed','received','refund_reported'].includes(o.state)){
            patch(o.route,{unknown:false,message:''});
          }
        }
      }
      report(old=>({...old,[part]:false}));
    }catch{if(loads.current[part]===version)report(old=>({...old,[part]:true}))}
    finally{if(loads.current[part]===version)setPending(old=>({...old,[part]:false}))}
  };
  const refresh=async()=>{await Promise.all([request('catalog'),request('providers'),request('history')])};
  useEffect(()=>{
    if(!account?.unresolved)return;
    const sync=()=>{if(!document.hidden&&!pending.history)void request('history')};
    const timer=setInterval(sync,30000);
    document.addEventListener('visibilitychange',sync);
    return ()=>{clearInterval(timer);document.removeEventListener('visibilitychange',sync)};
  },[account?.unresolved,pending.history]);
  function historyPage(id?:string){
    filters.current=new URLSearchParams(id?{orderId:id}:{});
    changeKey(n=>n+1);showResults(false);page('orders');void request('history');
  }
  useEffect(()=>{
    const review=(event:Event)=>{
      const id=(event as CustomEvent).detail;
      if(typeof id==='string'&&/^[0-9a-f-]{36}$/i.test(id))historyPage(id);
    };
    window.addEventListener('coink:review-order',review);
    return ()=>window.removeEventListener('coink:review-order',review);
  },[]);
  function turn(n:number){filters.current.set('page',String(n));void request('history')}
  function open() {
    page('');
    note('');
  }
  function changeBilling(mode:Billing){
    bill(mode); setTier(''); cap('');
    if(provider && !catalog.some(row=>row.source===provider&&matchesPlan(row,mode)))setProvider('');
    if(mode==='api'||mode==='free')toggleFilters(false);
  }
  function chooseProvider(name:string){
    setTier(''); setProvider(name);

  }
  function setup(source:string){expandSource(source);page('keys');void request('providers')}
  function reset() {
    sort('default');
    setStep('list');
    inspect(true);
    showResults(false);
    pick('');
    setType('');
    setProvider('');
    limit(false);
    bill('x402'); setTier('');
    cap('');
    find('');
  }
  useEffect(() => {
    void refresh();
  }, []);
  useEffect(() => {
    if(search){bill('all');setTier('');cap('')}
    find(search);
    showResults(false);
    setStep('list');
    open();
  }, [search]);
  useEffect(() => {
    if (!activeOffer || !catalog.length || activeOffer.expires < Date.now()) return;
    const selected = catalog.find((r) => r.id === activeOffer.path);
    if (selected && !locks.current.has(selected.id)) {
      open();
      reset();
      bill(selected.method==='api'?'api':'x402');
      find(selected.id);
      showRow(selected.id);
      patch(selected.id, {
        message:selected.method==='api'?t('AI 申请：核对参数后再查询，结果需手动交给 AI。','Review parameters. Send the result to AI manually.'):undefined,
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
            matchesPlan(r,method,tier) &&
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
    [catalog, only, saved, method, tier, max, q, zh],
  );
  const [selectedId, selectRow] = useState('');
  const [detailOpen, inspect] = useState(true);
  const [step, setStep] = useState('list');
  const [order, sort] = useState('default');
  const [pageSize, size] = useState(50);
  const [cursor, go] = useState(0);
  const [compare, showResults] = useState(false);
  const [pinned, pin] = useState<Receipt>();
  const [other, choose] = useState('');
  const [side, switchSide] = useState(0);
  const listPosition = useRef(0);
  const inspector = useRef<HTMLDivElement>(null);
  const quoteBox = useRef<HTMLDivElement>(null);
  const marketNav=useRef<HTMLDivElement>(null);
  useEffect(()=>{
    const nav=marketNav.current, item=nav?.querySelector<HTMLElement>('button[aria-pressed=true]');
    if(nav && item && nav.scrollWidth>nav.clientWidth) nav.scrollLeft=item.offsetLeft-(nav.clientWidth-item.offsetWidth)/2;
  },[view,compare]);
  const stateName=(v:string)=>({received:t('已确认补发','Received'),refund_reported:t('用户已确认退款','Refund acknowledged'),pending:t('付款待核对','Checking payment'),confirmed:t('已确认','Confirmed'),paid_no_data:t('已支付，等待数据','Paid · awaiting data'),failed:t('失败','Failed'),ok:t('成功','Success'),success:t('成功','Success'),rejected:t('已拒绝','Rejected'),expired:t('已过期','Expired')} as Record<string,string>)[v]??v;
  const filterKey = JSON.stringify([q, provider, group, type, method, tier, max, only, pageSize, order]);
  useEffect(() => {
    go(0);
    selectRow('');
    listPosition.current = 0;
    root.current?.scrollTo(0, 0);
  }, [filterKey]);
  useEffect(() => {
    if (!view && !compare && root.current) root.current.scrollTop = listPosition.current;
  }, [view, compare]);
  useEffect(() => {
    if (assetsRequest) {
      showResults(false);
      page('keys');
    }
  }, [assetsRequest]);
  const byCategory = (r: DataOffer) => !group || r.category === group;
  const bySource = (r: DataOffer) => !provider || r.source === provider;
  const byMetric = (r: DataOffer) => !type || metric(r) === type;
  const typed = filtered.filter(byCategory).filter(byMetric);
  const rows = typed.filter(bySource);
  const alternatives =
    !rows.length && provider ? providers.filter((name) => typed.some((r) => r.source === name)) : [];
  if (order !== 'default')
    rows.sort((a, b) => {
      if (order === 'name') return title(a).localeCompare(title(b), zh ? 'zh' : 'en');
      if (a.price == null || b.price == null) return Number(a.price == null) - Number(b.price == null);
      return (order === 'asc' ? 1 : -1) * (a.price - b.price);
    });
  const lastPage = Math.max(0, Math.ceil(rows.length / pageSize) - 1);
  const currentPage = Math.min(cursor, lastPage);
  const offset = currentPage * pageSize;
  const slice = rows.slice(offset, offset + pageSize);
  const [pref, prefer] = useState<Record<string, string>>(() => local('channel:172', {}));
  const selected =
    slice.find((r) => r.id === selectedId) || slice.find((r) => r.id === pref[slice[0]?.id]) || slice[0];
  const peer = catalog.find((r) => r.id === peers[selected?.id]);
  const [target, switchTo] = useState('');
  useEffect(() => {
    if (target && rows.some((x) => x.id === target)) {
      jump(target);
      switchTo('');
    }
  }, [target, filterKey]);
  const selectedState = selected ? states[selected.id] : undefined;
  useEffect(() => {
    if (!selectedState?.quote && !selectedState?.result && !selectedState?.message) return;
    const container = inspector.current;
    if (!container?.getClientRects().length) return;
    if (selectedState.quote) quoteBox.current?.scrollIntoView({ block: 'nearest' });
    else if (selectedState.message || selectedState.result) container.scrollTop = container.scrollHeight;
  }, [selectedState?.quote, selectedState?.result, selectedState?.message]);
  const metrics = new Map<string, string>();
  const counts = new Map<string, number>();
  for (const row of catalog) if (byCategory(row) || metric(row) === type) metrics.set(metric(row), label(row));
  for (const row of filtered)
    if (byCategory(row) && bySource(row)) counts.set(metric(row), (counts.get(metric(row)) || 0) + 1);
  const sections = provider ? sourceSections(rows, zh, categories) : [];
  function changePage(n: number) {
    go(n);
    selectRow('');
    listPosition.current = 0;
    root.current?.scrollTo(0, 0);
  }
  function showRow(id: string) {
    selectRow(id);
    inspect(true);
    setStep('detail');
  }
  function jump(id: string) {
    changePage(Math.floor(rows.findIndex((r) => r.id === id) / pageSize));
    showRow(id);
    requestAnimationFrame(() =>
      root.current?.querySelector<HTMLElement>(`[data-endpoint="${id}"]`)?.scrollIntoView({ block: 'nearest' }),
    );
  }
  const channel = (r: DataOffer) =>
    r.method === 'pending' ? t('待核实', 'Pending') : r.method === 'api' ? 'API' : 'x402';
  const price = (r: DataOffer, amount?: string) =>
    amount != null ? (
      <>
        {amount} <small>USDC</small>
      </>
    ) : r.method === 'api' ? (
      planLabel(r,zh)
    ) : r.price != null ? (
      <>
        {r.price} <small>USDC</small>
      </>
    ) : (
      t('待核实', 'Pending')
    );
  const received = catalog
    .flatMap((row) => {
      const state = states[row.id];
      return state?.result ? [{ row, state, result: state.result }] : [];
    })
    .sort((a, b) => b.result.at - a.result.at);
  const currentPin = catalog.find((row) => row.id === pinned?.row.id);
  const first = pinned && currentPin ? { ...pinned, row: currentPin } : undefined;
  const available = received.filter((item) => item.result.id !== first?.result.id);
  const second = available.find((item) => item.result.id === other) || available[0];
  const pair = [first, second].filter((entry): entry is Receipt => !!entry);
  const showPair = (row: DataOffer) => {
    const id = states[row.id].result!.id;
    choose(id);
    showResults(true);
    switchSide(first && first.result.id !== id ? 1 : 0);
  };
  function resultPanel(entry: Receipt) {
    const { row, state, result } = entry;
    const isPinned = first?.result.id === result.id;
    return (
      <section key={result.id} className="receipt2">
        <h3>
          <SourceIcon source={row.source} size={18} />
          {row.source} · {title(row)}
        </h3>
        <small>
          {new Date(result.at).toLocaleString()} · {channel(row)} · {price(row, state.paid)}
        </small>
        <p>
          {responseText(row, zh, label(row))} · {row.asset || row.type}
        </p>
        <dl>
          {Object.entries(state.submitted || {}).map(([key, v]) => (
            <div key={key}>
              <dt>{fieldCaption(key, fields(row), zh)}</dt>
              <dd>{v}</dd>
            </div>
          ))}
        </dl>
        <div className="dm-inline">
          <button
            aria-pressed={isPinned}
            onClick={() => {
              pin(isPinned ? undefined : entry);
              choose(isPinned ? result.id : first?.result.id || '');
              switchSide(0);
            }}
          >
            {isPinned ? t('取消固定', 'Unpin') : t('固定对照', 'Pin result')}
          </button>
        </div>
        {result.readable && row.ai && <InterpretSelection result={result} open={onAnalyze}
          compare={[first,second].find(x=>x?.row.ai && x.result.id!==result.id && x.result.readable)?.result} />}
        {result.storage&&<StorageNote {...result.storage}/>}
        <Result key={result.id} value={result.json} original={result.original} save={row.save} entry={entry} />
        <Sample value={result.coverage} licensed={row.ai} />
      </section>
    );
  }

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
    <div className="m17" aria-busy={busy}>
      <div ref={marketNav} className="line17 marketNav171">
        <MarketActions connected={connected} showWallet={showWallet} session={session} verify={verify}/>
        {[
          ['', t('目录', 'Catalog')],
          ['orders', t('我的查询', 'History')+(account?.unresolved?' · '+t('待处理 ','Open ')+account.unresolved:'')],
          ['keys', t('数据源设置', 'Data sources')],
          ['requests', t('我的申请', 'My requests')],
          ['help', t('反馈', 'Support')],
        ].filter(([id])=>__COINK_BUILD_EDITION__==='commercial'||!['requests','help'].includes(id)).map(([id, label], i) => (
          <button
            key={id}
            aria-pressed={!compare && view === id}
            disabled={busy}
            onClick={() => {
              showResults(false);
              page(id);
              note('');
              if (id === 'orders') historyPage();
              if (id === 'keys') void request('providers');
            }}
          >
            {
              [
                <Library size={16} />,
                <History size={16} />,
                <KeyRound size={16} />,
                <Library size={16} />,
                <MessageSquareText size={16} />,
              ][i]
            }
            {label}
          </button>
        ))}
        {!!received.length && (
          <button
            aria-pressed={compare}
            onClick={() => {
              page('');
              showResults(true);
            }}
          >
            {t('结果', 'Results')} · {received.length}
          </button>
        )}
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
      {(['catalog','providers','history'] as const).map((part,i)=>errors[part]&&<div role="alert" key={part}>
        {[t('目录','Catalog'),t('数据源','Sources'),t('历史记录','History')][i]} · {t('更新失败，已有内容可能过期','Update failed. Existing content may be stale.')}
        <button disabled={pending[part]} onClick={()=>void request(part)}>{t('重试','Retry')}</button></div>)}
      {pending.catalog && !catalog.length && !view && <Placeholder />}
      {view === 'requests' || view === 'apply' ? (
        <Requests
          key={view}
          initial={view === 'apply' ? seed : undefined}
          visit={(name) => {
            reset();
            open();
            setProvider(name);bill('all');
          }}
        />
      ) : view === 'help' ? (
        <Feedback admin={!!account?.admin} close={() => open()} />
      ) : view === 'keys' ? (
        <article className="desk-keys">
          <h2>{t('数据源状态','Data availability')}</h2>
          <small>{t('根据当前授权和目录显示，不代表供应商实时在线。','Based on permissions and catalog, not live connectivity.')}</small>
          <div className="market-sources">{providers.map(name=>{
            const rows=catalog.filter(v=>v.source===name), recent=cfg.find(x=>x.source===name);
            return <button key={name} disabled={!rows.length} onClick={()=>{reset();open();setProvider(name);bill('all')}}>
              <strong>{name}</strong>{recent?.lastAt&&<small>{new Date(recent.lastAt).toLocaleString()} · {recent.last==='ok'?t('上次成功','Last call OK'):t('上次异常','Last call failed')}</small>}{!rows.length?t('目录不可用','No catalog'):Object.entries({ready:t('套餐可用','Plan'),quote:t('按次报价','Per call'),key:t('需密钥','Needs key'),paused:t('已暂停','Paused'),pending:t('暂不可用','Unavailable')}).map(([k,label])=>{
                const count=rows.filter(r=>r.status===k).length;
                return count?<span key={k}>{label} {count}</span>:null;
              })}</button>
          })}</div>
          <h2>{t('数据源密钥', 'My assets · Data keys')}</h2>
          <p>
            {__COINK_BUILD_EDITION__==='community'?t('密钥在本机加密保存。打开 AI 使用前，请确认套餐允许模型处理；关闭后仍可逐次确认查询。','Keys are stored locally. Enable automatic queries only if your plan permits AI processing. Otherwise review each request.'):t(
              '在供应商官网申请免费或付费 API Key，粘贴到下方即可使用自己的套餐。保存不消耗额度，验证或查询会使用供应商额度。个人密钥优先，移除后恢复已有的平台授权。',
              'Add a free or paid provider key. Saving does not use quota. Verification and queries use your plan. Remove the key to restore eligible platform access.',
            )}
          </p>
          {__COINK_BUILD_EDITION__==='community' && cfg.some(c=>!c.writable) && <p role="status">{cfg.some(c=>c.storageError)?t('无法读取旧密钥。请恢复原加密密钥，不要重新生成。','Restore your previous encryption key.'):t('首次配置：在安装目录执行以下命令，然后重启。','Run in the installation folder, then restart.')} {!cfg.some(c=>c.storageError)&&<code>node scripts/configure-storage.mjs</code>} <a href="/guide.html#keys" target="_blank" rel="noreferrer">{t('配置步骤','Setup')}</a></p>}
          <div className="source-line legend"><span>{t('数据源','Source')}</span><span>{t('当前套餐','Plan')}</span><span>{t('AI 使用','AI access')}</span><span>{t('操作','Action')}</span></div>
          {cfg.map((c) => (
            <section key={c.source}>
              <div className="source-line">
                <strong><SourceIcon source={c.source} size={19}/>{c.source}</strong>
                <span>{c.storageError?t('存储不可用','Storage unavailable'):c.personal||c.platform?c.last&&c.last!=='ok'?t('最近查询失败','Last query failed'):!c.aiCount?t('AI 许可受限','AI restricted'):t('已配置','Configured'):t('未配置','Not configured')}{!!c.aiCount&&<small> · AI {c.consent?c.aiCount:t('逐次确认','Ask')}</small>}</span>
                <button className="desk-toggle" role="switch" aria-checked={c.consent} aria-label={c.source+t(' 允许 AI 查询',' AI access')} disabled={busy||(!c.consent&&!c.aiCount)}
                  onClick={()=>void run(async()=>{
                    await post('/data-market/consent',{source:c.source,enabled:!c.consent});
                    configure(old=>old.map(row=>row.source===c.source?{...row,consent:!c.consent}:row));
                  })}/>
                <button className="desk-link" aria-expanded={expandedSource===c.source} onClick={()=>expandSource(expandedSource===c.source?'':c.source)}>
                  {expandedSource===c.source?t('收起','Close'):c.personal?t('管理','Manage'):t('配置','Set up')}
                </button>
              </div>
              {expandedSource===c.source && <form
              onSubmit={(e) => {
                e.preventDefault();
                const form = e.currentTarget,
                  value = String(new FormData(form).get('key') || '').trim();
                if (value)
                  void run(async () => {
                    await post('/data-market/providers', { source: c.source, value });
                    form.reset();
                    await refresh();
                    note(t('已加密保存，尚未向供应商验证。','Saved with encryption. Provider verification is optional.'));
                  });
              }}
            >
              <PlanGuide source={c.source}/>
              <div className="desk-hint">{c.personal ? t('已加密保存。新密钥将替换当前密钥。','Encrypted. A new key replaces this key.') : t('AI 仅可查询你已授权的端点。','AI can only query permitted endpoints.')}</div>
              <a target="_blank" rel="noreferrer" href={keySites[c.source]}>
                {t('前往官网申请 / 查看套餐', 'Get key / Plans')} ↗
              </a>
              <div className="line17">
                <input
                  required
                  disabled={!c.writable || busy}
                  type="password"
                  aria-label={c.source+' API Key'} name="key"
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
                        await post('/data-market/verify', { source: c.source });
                        await request('providers');
                        note(t('验证接口查询成功，其他接口以套餐权限为准。','Test query succeeded. Other endpoints depend on your plan.'));
                      })
                    }
                  >
                    {t('验证 · 1 次 API 请求', 'Verify · 1 API call')}
                  </button>
                )}
                {c.personal && (
                  <button
                    type="button"
                    disabled={busy}
                    onClick={() =>
                      void run(async () => {
                        if(!window.confirm(t('移除 '+c.source+' 的个人密钥？','Remove your '+c.source+' key?'))) return;
                        await post('/data-market/providers', { source: c.source, value: '' });
                        await refresh();
                      })
                    }
                  >
                    {t('移除', 'Remove')}
                  </button>
                )}
              </div>
              {!c.writable && <small>{t('加密存储暂不可用','Encrypted storage unavailable')}</small>}
            </form>}
            </section>
          ))}
        </article>
      ) : view === 'orders' ? (
        <article className="desk-history">
          <h2>{t('我的查询', 'My history')}</h2>
          <form className="market-actions" key={searchKey} onSubmit={e=>{
            e.preventDefault();const values=new FormData(e.currentTarget),next=new URLSearchParams();
            for(const k of ['orderId','state','from','to']){
              const v=String(values.get(k)??'').trim();if(!v)continue;
              if(k==='from'||k==='to'){
                const date=new Date(v+'T00:00:00');if(k==='to')date.setDate(date.getDate()+1);
                next.set(k,String(date.getTime()));
              }else next.set(k,v);
            }
            filters.current=next;void request('history');
          }}>
            <input name="orderId" defaultValue={filters.current.get('orderId')||''} placeholder={t('完整订单编号','Full order ID')} pattern="[0-9a-fA-F]{8}(-[0-9a-fA-F]{4}){3}-[0-9a-fA-F]{12}"/>
            <select aria-label={t('订单状态','Order state')} name="state"><option value="">{t('全部记录','All records')}</option>
              {['pending','paid_no_data','confirmed','expired','failed','received','refund_reported'].map(k=><option key={k} value={k}>{stateName(k)}</option>)}
            </select>
            <label>{t('从','From')} <input type="date" name="from"/></label><label>{t('至','To')} <input type="date" name="to"/></label>
            <button disabled={pending.history}>{t('查询','Search')}</button><button type="button" onClick={()=>historyPage()}>{t('全部','Reset')}</button>
          </form>
          {pending.history&&<small role="status">{t('正在更新…','Updating…')}</small>}
          {Object.entries(states).map(([id,state])=>state.quote&&state.quote.expires>Date.now()&&<button key={id} onClick={()=>{reset();open();showRow(id)}}>{t('待签名 · ','Awaiting signature · ')}{catalog.find(r=>r.id===id)?.title||id}</button>)}
          {account?.orders.map(o=><OrderDetails key={o.id} order={o} focus={filters.current.get('orderId')===o.id} route={catalog.find(a=>a.id===o.route)} label={stateName(o.state)}
            render={(value,original)=><Result original={original} value={value} save={false} route={o.route} />}
            refresh={async state=>{
              if(o.route&&['confirmed','expired','received','refund_reported'].includes(state))patch(o.route,{unknown:false,message:''});
              await request('history');
            }}/>) }
          {account?.queries?.map((o, i) => (
            <p key={i}>
              <time>{new Date(o.at).toLocaleString()}</time> ·{' '}
              <button
                onClick={() => {
                  open();
                  reset();
                  find(o.route);
                  bill('all');showRow(o.route);
                  if(o.params)patch(o.route,{params:JSON.parse(o.params),previous:true,quote:undefined});
                }}
              >
                {catalog.find((a) => a.id === o.route)?.title || o.route}
              </button>{' '}
              <small>{catalog.find(a=>a.id===o.route)?.source}</small><span>{stateName(o.status)}</span>
              {o.params&&<small style={{overflowWrap:"anywhere"}}>{formatParameters(o.params,t)}</small>}
            </p>
          ))}
          {account&&!pending.history&&!errors.history&&!account.orders.length&&!account.queries?.length&&<div className="desk-empty">{filters.current.has('orderId')?t('未找到原单，请核对编号或稍后刷新。付款未知时请勿重新签名。','Order not found. Refresh later. Do not sign again while payment is unknown.'):t('没有匹配的记录','No matching history')}</div>}
          {account&&(account.page>1||account.more)&&<div className="market-actions"><button disabled={pending.history||account.page<=1} onClick={()=>turn(account.page-1)}>{t('上一页','Previous')}</button>{account.page}<button disabled={pending.history||!account.more} onClick={()=>turn(account.page+1)}>{t('下一页','Next')}</button></div>}
          <SavedPurchases catalog={catalog} render={(value,route,original)=><Result original={original} value={value} save={false} route={route} />}/>
        </article>
      ) : compare && pair.length ? (
        <div className="compare2">
          <div className="dm-inline">
            <button onClick={() => showResults(false)}>← {t('目录', 'Catalog')}</button>
            <select
              aria-label={t('查询结果', 'Results')}
              value={second?.result.id || ''}
              onChange={(e) => {
                choose(e.target.value);
                switchSide(first ? 1 : 0);
              }}
            >
              {!second && <option value="">{t('选择另一份结果', 'Select another result')}</option>}
              {available.map(({ row, result }) => (
                <option value={result.id} key={result.id}>
                  {row.source} · {title(row)} · {new Date(result.at).toLocaleTimeString()}
                </option>
              ))}
            </select>
            {first && second && (
              <span>
                {metric(first.row) === metric(second.row)
                  ? t('同类指标', 'Related metrics')
                  : t('指标口径不同', 'Different metrics')}
              </span>
            )}
          </div>
          {first && second && <FieldComparison first={first} second={second} />}
          {pair.length === 2 && (
            <div className="swap2">
              {pair.map(({ row: r, result }, i) => (
                <button key={result.id} aria-pressed={side === i} onClick={() => switchSide(i)}>
                  {r.source} · {title(r)}
                </button>
              ))}
            </div>
          )}
          <div className="pair2" data-side={side}>
            {pair.map(resultPanel)}
          </div>
        </div>
      ) : (
        <div
          className="market2"
          data-sparse={rows.length > 0 && rows.length <= 4}
          data-step={step}
          data-detail={detailOpen && !!selected}
        >
          <nav>
            <button
              aria-pressed={!group && !type && !provider}
              onClick={() => {
                chooseProvider('');
                pick('');
                setType('');
              }}
            >
              <SourceIcon source="" />
              {method==='all'?t('全部端点','All endpoints'):t('全部数据源','All providers')}
              <small>{filtered.length}</small>
            </button>
            <h3>{t('数据源', 'Providers')}</h3>
            {providers.filter(name=>catalog.some(row=>row.source===name&&matchesPlan(row,method))).map((name) => (
              <button
                key={name}
                aria-pressed={provider === name}
                onClick={() => chooseProvider(provider === name ? '' : name)}
              >
                <SourceIcon source={name} size={17} />
                {name}
                <small>{typed.filter((r) => r.source === name).length}</small>
              </button>
            ))}
            {__COINK_BUILD_EDITION__==='commercial'&&<><button onClick={() => add()}>＋ {t('添加数据源', 'Add source')}</button>
            <small>{t('提交申请，24小时上线', 'Request access within 24 hours')}</small></>}
            <h3>{t('数据分类', 'Categories')}</h3>
            {Object.entries(categories).map(([key, en], i) => {
              const Icon = categoryIcons[i];
              return (
                <button key={key} aria-pressed={group === key} onClick={() => pick(group === key ? '' : key)}>
                  <Icon size={16} />
                  {zh ? key : en}
                  <small>
                    {
                      filtered
                        .filter(bySource)
                        .filter(byMetric)
                        .filter((r) => r.category === key).length
                    }
                  </small>
                </button>
              );
            })}
            <button className="return2" onClick={() => setStep('list')}>
              {t('查看结果', 'Show results')} · {rows.length}
            </button>
          </nav>
          <section className="listing2">
            <BillingTabs method={method} change={changeBilling} provider={provider} tier={tier} setTier={setTier} configure={()=>setup(provider||selected?.source||'')}/>
            <div className="bar2">
              <button
                className="return2"
                title={t('数据源与分类', 'Providers and categories')}
                onClick={() => setStep('filter')}
              >
                <SlidersHorizontal size={16} />
              </button>
              <label>
                <Search size={16} />
                <input
                  type="search"
                  aria-label={t('搜索端点', 'Search endpoints')}
                  placeholder={t('搜索端点', 'Search endpoints')}
                  title={t('搜索端点、指标或供应商', 'Search endpoints, metrics or providers')}
                  value={q}
                  onChange={(e) => find(e.target.value)}
                />
              </label>
              <select value={type} aria-label={t('指标类型', 'Metric')} onChange={(e) => setType(e.target.value)}>
                <option value="">{t('全部指标', 'All metrics')}</option>
                {Array.from(metrics).map(([key, value]) => (
                  <option key={key} value={key}>
                    {value} · {counts.get(key) || 0}
                  </option>
                ))}
              </select>
              {(method==='all'||method==='x402')&&<button
                aria-expanded={filtersOpen}
                aria-pressed={!!(max || filtersOpen)}
                onClick={() => toggleFilters(!filtersOpen)}
              >
                <SlidersHorizontal size={15} />
                {t('价格', 'Price')}
              </button>}
              <button aria-pressed={only} title={t('收藏', 'Saved')} onClick={() => limit(!only)}>
                <Bookmark size={16} fill={only ? 'currentColor' : 'none'} />
              </button>
              <button title={t('重置', 'Reset')} onClick={reset}>
                <RotateCcw size={15} />
              </button>
            </div>
            {filtersOpen && (method==='x402'||method==='all') && (
              <div className="bar2">
                <input
                  type="number"
                  aria-label={t('最高价格', 'Max price')}
                  min="0"
                  step="any"
                  placeholder={t('最高 USDC', 'Max USDC')}
                  value={max}
                  onChange={(e) => cap(e.target.value)}
                />
              </div>
            )}
            {(provider || group || type || max || only) && (
              <div className="chips2">
                {provider && <button onClick={() => chooseProvider('')}>{provider} ×</button>}
                {group && <button onClick={() => pick('')}>{zh ? group : categories[group]} ×</button>}
                {type && <button onClick={() => setType('')}>{metrics.get(type)} ×</button>}

                {max && <button onClick={() => cap('')}>≤ {max} USDC ×</button>}
                {only && <button onClick={() => limit(false)}>{t('收藏', 'Saved')} ×</button>}
              </div>
            )}
            <div
              className="rows2"
              ref={root}
              onScroll={(e) => {
                listPosition.current = e.currentTarget.scrollTop;
              }}
            >
              {provider && (
                <details>
                  <summary>
                    {provider} · {t('来源与分组', 'Source and groups')}
                  </summary>
                  <SourceIntro source={provider} count={rows.length} sections={sections} jump={jump} />
                </details>
              )}
              <div className="row2 heading2">
                <button onClick={() => sort(order === 'name' ? 'default' : 'name')}>
                  {t('数据名称', 'Endpoint')} {order === 'name' ? '↑' : ''}
                </button>
                <span>{t('数据源', 'Provider')}</span>
                <span>{t('分类', 'Category')}</span>
                <button
                  className="priceSort3"
                  onClick={() => sort(order === 'asc' ? 'desc' : order === 'desc' ? 'default' : 'asc')}
                >
                  {t('参考价', 'Price')} {order === 'asc' ? '↑' : order === 'desc' ? '↓' : '↕'}
                </button>
              </div>
              {!rows.length && !busy && (
                <div className="none2">
                  <button onClick={() => add(q)}>＋ {t('添加数据源', 'Request a source')}</button>
                  <h3>{t('没有匹配端点', 'No matching endpoints')}</h3>
                  <div className="relax3">
                    {provider && typed.length > 0 && (
                      <button onClick={() => chooseProvider('')}>
                        {t('不限供应商', 'All providers')} · {typed.length}
                      </button>
                    )}
                    {type && filtered.some((r) => bySource(r) && byCategory(r)) && (
                      <button onClick={() => setType('')}>
                        {t('不限指标', 'All metrics')} · {filtered.filter(bySource).filter(byCategory).length}
                      </button>
                    )}
                    {group && filtered.some((r) => bySource(r) && byMetric(r)) && (
                      <button onClick={() => pick('')}>
                        {t('不限分类', 'All categories')} · {filtered.filter(bySource).filter(byMetric).length}
                      </button>
                    )}
                    <button onClick={reset}>{t('清空筛选', 'Clear filters')}</button>
                  </div>
                  {alternatives.length > 0 && (
                    <section className="otherSources3">
                      <h3>{t('其他供应商的匹配端点', 'Matches at other providers')}</h3>
                      {alternatives.map((name) => {
                        const matches = typed.filter((r) => r.source === name);
                        const names = Array.from(new Set(matches.map(title)));
                        return (
                          <button key={name} onClick={() => chooseProvider(name)}>
                            <SourceIcon source={name} size={18} />
                            <b>{name}</b>
                            <span>
                              {names.slice(0, 3).join(' · ')}
                              {names.length > 3 ? ' …' : ''}
                            </span>
                            <small>{matches.length} →</small>
                          </button>
                        );
                      })}
                    </section>
                  )}
                </div>
              )}
              {slice.map((r, i) => (
                <div className="row2" key={r.id} data-endpoint={r.id} data-paid={r.method!=='api'&&r.price!=null} data-active={selected === r && detailOpen}>
                  <button
                    className="open2"
                    aria-pressed={selected === r && detailOpen}
                    onClick={() => showRow(r.id)}
                    onKeyDown={(e) => {
                      if (!['ArrowDown', 'ArrowUp'].includes(e.key)) return;
                      e.preventDefault();
                      const next = slice[i + (e.key === 'ArrowDown' ? 1 : -1)];
                      if (next) {
                        selectRow(next.id);
                        root.current?.querySelector<HTMLElement>(`[data-endpoint="${next.id}"] .open2`)?.focus();
                      }
                    }}
                  >
                    <b>{title(r)}</b>
                    <small title={readableText(r.scope)}>
                      {readableText(
                        [r.asset, responseText(r, zh, label(r))].filter((s) => s && s !== title(r)).join(' · ') ||
                          r.scope ||
                          r.type,
                      )}
                    </small>
                  </button>
                  <span>
                    <SourceIcon source={r.source} />
                    {r.source}
                  </span>
                  <span>{zh ? r.category : categories[r.category]}</span>
                  <strong>{price(r)}</strong>
                  <button
                    className="fav2"
                    title={t('收藏参数', 'Save query')}
                    aria-pressed={!!saved[r.id]}
                    onClick={() => bookmark(r, get(r.id).params)}
                  >
                    <Bookmark size={15} fill={saved[r.id] ? 'currentColor' : 'none'} />
                  </button>
                </div>
              ))}
            </div>
            <footer>
              <span>
                {rows.length ? offset + 1 : 0}–{offset + slice.length} / {rows.length}
              </span>
              <select
                aria-label={t('每页数量', 'Page size')}
                value={pageSize}
                onChange={(e) => size(Number(e.target.value))}
              >
                {[25, 50, 100].map((n) => (
                  <option key={n} value={n}>
                    {n} / {t('页', 'page')}
                  </option>
                ))}
              </select>
              <button
                title={t('上一页', 'Previous')}
                disabled={!currentPage}
                onClick={() => changePage(currentPage - 1)}
              >
                <ChevronLeft size={16} />
              </button>
              {currentPage + 1} / {lastPage + 1}
              <button
                title={t('下一页', 'Next')}
                disabled={currentPage === lastPage}
                onClick={() => changePage(currentPage + 1)}
              >
                <ChevronRight size={16} />
              </button>
              <button title={t('返回顶部', 'Back to top')} onClick={() => root.current?.scrollTo(0, 0)}>
                ↑
              </button>
            </footer>
          </section>
          {selected &&
            detailOpen &&
            [selected].map((row) => {
              const { id, status } = row,
                { params, quote, result, previous, busy, message, more, details, unknown } = get(id);
              const change = (part: Params) => {
                const next = { ...params, ...part };
                for (const k in next) if (!next[k]) delete next[k];
                patch(id, { params: next, quote: undefined, message: '', previous: true });
              };
              const all = fields(row),
                req = all.filter((k) => row.required.includes(k)),
                main = req.length ? req : all.slice(0, 2);
              const action = unknown
                ? t('核对付款', 'Check payment')
                : status === 'quote'
                  ? !connected
                    ? t('连接钱包', 'Connect wallet')
                    : t('获取报价', 'Quote')
                  : status === 'ready'
                    ? result
                      ? t('重新查询', 'Retry')
                      : t('查询', 'Query')
                    : status === 'pending'
                      ? t('待接入', 'Pending')
                      : row.reason === 'configuration'
                        ? t('密钥设置', 'Key settings')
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
                        ? __COINK_BUILD_EDITION__==='community'?t('请在数据源设置中启用本机加密存储','Enable local storage in Data sources'):t('请联系站长配置数据源或加密存储', 'Contact admin for configuration')
                        : t('请核对数据市场权限', 'Check market access');
              const interactive = status === 'ready' || status === 'quote';

              const caption = responseText(row, zh, row.scope || label(row));

              return (
                <aside key={id} className="inspector2" data-status={status}>
                  <header>
                    <b>{t('端点详情', 'Endpoint details')}</b>
                    <button
                      title={t('关闭详情', 'Close details')}
                      onClick={() => {
                        inspect(false);
                        setStep('list');
                      }}
                    >
                      <X size={16} />
                    </button>
                  </header>
                  <div className="inside2" ref={inspector}>
                    <section className="profile3">
                      {peer && (
                        <div className="ck-switch">
                          {[row, peer]
                            .sort((a, b) => b.method.localeCompare(a.method))
                            .map((opt) => (
                              <button
                                key={opt.id}
                                type="button"
                                aria-pressed={id === opt.id}
                                onClick={() => {
                                  if (opt.id === id) return;
                                  const next = { ...pref, [row.id]: opt.id, [peer.id]: opt.id };
                                  prefer(next);
                                  try {
                                    setScopedItem('channel:172', JSON.stringify(next));
                                  } catch {}
                                  if (!rows.some((v) => v.id === opt.id)) {
                                    if(!byCategory(opt))pick('');
                                    if(!byMetric(opt))setType('');
                                    if(!filtered.some(v=>v.id===opt.id)){
                                      if(!matchesPlan(opt,method,tier)){bill(opt.method==='api'?'api':'x402');setTier('');}
                                      if(max&&(opt.price==null||opt.price>Number(max)))cap('');
                                      if(only&&!saved[opt.id])limit(false);
                                      if(q&&!([opt.id,opt.path,opt.source,opt.title,opt.category,label(opt),index[opt.id]?.zh].join(' ').toLowerCase().includes(q.trim().toLowerCase())))find('');
                                    }
                                  }
                                  switchTo(opt.id);
                                }}
                              >
                                {channel(opt)} · {price(opt)}
                              </button>
                            ))}
                        </div>
                      )}
                      {row.id === 'v17-10' && (
                        <small>
                          {t('默认多头 · 50 条，可选参数可调整', 'Default long · 50 rows. Adjust under options.')}
                        </small>
                      )}
                      {row.id === 'v17-4' && (
                        <small>
                          {t('请使用巨鲸异动列表返回的事件 UUID', 'Use an event UUID from whale flashes')}
                        </small>
                      )}
                      {row.path.startsWith('/api/v1/') && row.method === 'x402' && (
                        <small>{t('经 Claw402 提供', 'Via Claw402')}</small>
                      )}
                      <div className="brand2">
                        <SourceIcon source={row.source} size={30} />
                        <div>
                          <h2>{title(row)}</h2>
                          <a href={sourceURL(row.source)} target="_blank" rel="noreferrer">
                            {row.source} ↗
                          </a>
                        </div>
                      </div>
                      <dl>
                        <div>
                          <dt>{t('数据分类', 'Category')}</dt>
                          <dd>{zh ? row.category : categories[row.category]}</dd>
                        </div>
                        {row.asset && (
                          <div>
                            <dt>{t('覆盖资产', 'Asset')}</dt>
                            <dd>{row.asset}</dd>
                          </div>
                        )}
                        <div>
                          <dt>{t('计费通道', 'Billing')}</dt>
                          <dd>{channel(row)}</dd>
                        </div>
                        <div>
                          <dt>{quote ? t('本次报价', 'Quote') : t('参考价格', 'Price')}</dt>
                          <dd>{price(row, quote ? price402(quote.requirements.amount) : undefined)}</dd>
                        </div>
                      </dl>
                      <PlanDetail row={row}/>
                      {caption !== row.scope && !['v17-148','v17-157'].includes(row.id) && (
                        <p>{row.scope.replaceAll('&#39;', "'").replaceAll('&amp;', '&')}</p>
                      )}
                    </section>
                    <section className="inputs3">
                      <h3>
                        {t('查询参数', 'Parameters')}
                        <button
                          disabled={busy}
                          onClick={() => change(Object.fromEntries(Object.keys(params).map((k) => [k, ''])))}
                        >
                          <RotateCcw size={14} />
                          {t('重置', 'Reset')}
                        </button>
                      </h3>
                      <form
                        id={id}
                        onSubmit={(e) => {
                          e.preventDefault();
                          if (!busy && !quote && !unknown && ['ready', 'quote'].includes(status))
                            void execute(row);
                        }}
                      >
                        {(more ? [...main, ...all.filter((k) => !main.includes(k))] : main).map((k) => (
                          <label key={k}>
                            <small title={k}>
                              {fieldCaption(k, all, zh)}
                              {req.includes(k) ? ' *' : ''}
                            </small>
                            <input
                              disabled={busy}
                              required={req.includes(k)}
                              value={params[k] || ''}
                              type={k === 'start' && row.source==='SiftingIO' ? 'date' : 'text'}
                              placeholder={
                                k === 'symbol'
                                  ? row.source === 'SiftingIO'
                                    ? 'BTCUSD'
                                    : row.source === 'CoinAnk'
                                      ? 'BTCUSDT'
                                      : 'BTC'
                                  : k === 'interval' && id === 'v17-578'
                                    ? '5m / 1h / 1d'
                                    : ''
                              }
                              onChange={(e) =>
                                change({
                                  [k]: e.target.value,
                                })
                              }
                            />
                          </label>
                        ))}
                        {!all.length && <small>{t('无需输入参数', 'No inputs required')}</small>}
                        {all.length > main.length && (
                          <button type="button" onClick={() => patch(id, { more: !more })}>
                            {more
                              ? t('收起', 'Less')
                              : t('可选参数', 'Optional') + ' · ' + (all.length - main.length)}
                          </button>
                        )}
                        {base && all.includes('symbol') && (
                          <button
                            className="use171"
                            type="button"
                            disabled={busy}
                            onClick={() =>
                              change({
                                symbol:
                                  row.source === 'SiftingIO'
                                    ? base + 'USD'
                                    : row.source === 'CoinAnk'
                                      ? base + 'USDT'
                                      : base,
                              })
                            }
                          >
                            {t('带入', 'Use')} {base}
                          </button>
                        )}
                      </form>
                    </section>
                    <section className="info3">
                      <h3>{t('返回内容', 'Response')}</h3>
                      <p>{readableText(caption)}</p>
                      <small>
                        {t('AI 解读', 'AI analysis')} ·{' '}
                        {row.ai ? t('允许', 'Allowed') : t('需端点许可', 'License required')}　{t('保存与导出', 'Export')} ·{' '}
                        {row.save ? t('允许', 'Allowed') : t('仅限本次查看', 'View only')}
                      </small>
                      {!interactive && (
                        <p role="status">
                          {status === 'key' ? (
                            <a href={keySites[row.source]} target="_blank" rel="noreferrer">
                              {t('前往官网申请 API Key', 'Get an API key')} ↗
                            </a>
                          ) : (
                            description
                          )}
                        </p>
                      )}
                      {!details && (
                        <button className="technical2" onClick={() => patch(id, { details: true })}>
                          {t('费用估算与技术信息', 'Costs and technical details')} <ChevronDown size={15} />
                        </button>
                      )}
                      {details && (
                        <EndpointInfo
                          row={row}
                          title={title(row)}
                          amount={quote ? price402(quote.requirements.amount) : undefined}
                          close={() => patch(id, { details: false })}
                          status={
                            ['ready', 'quote'].includes(status)
                              ? ''
                              : status === 'key'
                                ? t('请配置密钥', 'Set your key')
                                : description
                          }
                        />
                      )}
                      {quote && (
                        <div
                          className="buy17"
                          ref={quoteBox}
                          role="region"
                          aria-label={t('付款确认', 'Payment confirmation')}
                        >
                          <h4>
                            {row.source} · {title(row)}
                          </h4>
                          <p>{connected?.address} · Base</p>
                          <p>
                            {Object.entries(params)
                              .map(([k, v]) => k + ' = ' + v)
                              .join(' · ')}
                          </p>{' '}
                          {price402(quote.requirements.amount)} USDC · {t('有效至', 'Expires')}{' '}
                          {new Date(quote.expires).toLocaleTimeString()} ·{' '}
                          {!quote.enabled ? (
                            t('展示许可待确认，付款关闭', 'Display rights pending. Payment disabled.')
                          ) : !connected ? (
                            <button onClick={showWallet}>{t('连接后重新报价', 'Connect then refresh')}</button>
                          ) : (
                            <button
                              disabled={
                                busy ||
                                (!!walletBalance &&
                                  parseFloat(walletBalance) < Number(quote.requirements.amount) / 1e6)
                              }
                              onClick={() => void execute(row, true)}
                            >
                              {walletBalance && parseFloat(walletBalance) < Number(quote.requirements.amount) / 1e6
                                ? t('WALLET_FUNDS · 余额不足，需要', 'WALLET_FUNDS · Insufficient balance. Required')
                                : t('本次签名付款', 'Sign and pay once')}{' '}
                              {price402(quote.requirements.amount)} USDC
                            </button>
                          )}
                          <button disabled={busy} onClick={() => patch(id, { quote: undefined })}>
                            {t('放弃', 'Cancel')}
                          </button>
                        </div>
                      )}

                      {message && <p role="alert">{message}</p>}
                      {result && (
                        <div className="received2">
                          <strong>
                            {previous ? t('上一次查询', 'Previous result') : t('查询结果', 'Result')}
                          </strong>
                          <small>{new Date(result.at).toLocaleString()}</small>
                          <button onClick={() => showPair(row)}>{t('查看与对照', 'View and compare')}</button>
                        </div>
                      )}
                    </section>
                  </div>
                  <footer aria-busy={!!busy}>
                    <button
                      className="do171"
                      form={id}
                      disabled={busy || !!quote || (!unknown && !interactive && !(status === 'key'))}
                      type={
                        !unknown && (status === 'ready' || (status === 'quote' && !!connected))
                          ? 'submit'
                          : 'button'
                      }
                      onClick={() => {
                        if (unknown) {historyPage(get(id).orderId);patch(id,{unknown:false});}
                        else if (status === 'quote' && !connected) showWallet();
                        else if (status === 'key') setup(row.source);
                      }}
                    >
                      {status === 'quote' && !busy && !unknown && <Zap size={14} />}
                      {busy ? t('处理中', 'Working') : quote ? t('已报价', 'Quoted') : action}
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
                  </footer>
                </aside>
              );
            })}
        </div>
      )}
    </div>
  );
}
