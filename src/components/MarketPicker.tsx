import { useContext, useEffect, useState } from 'react';
import { Search, Star } from 'lucide-react';
import { z } from 'zod';
import { SYMBOLS } from '../api';
import { getScopedItem, setScopedItem } from '../storage';
import { readMarketDirectory } from '../feeds/catalog';
import { venueName, type MarketChoice } from '../feeds/mapper';
import { splitMarketSymbol } from '../../shared/market-symbol';
import type { MarketIdentity } from '../../shared/market-data';
import { MarketContext } from './useLiveMarket';
import { useText } from '../language';

const PAGE_SIZE = 100;
const favoriteLimit = 200;
const favoriteStorage = 'coink:market-favorites';
const favoriteSchema = z.object({
  id: z.string().max(120),
  exchange: z.enum(['binance', 'okx', 'bybit']),
  type: z.enum(['spot', 'perpetual']),
  base: z.string().min(1).max(24).regex(/^[\p{L}\p{N}]+$/u),
  quote: z.string().min(1).max(16).regex(/^[\p{L}\p{N}]+$/u),
  exchangeSymbol: z.string().min(1).max(60),
  unifiedSymbol: z.string().max(41),
  active: z.boolean().nullable(),
}).refine(item => {
  const { base, quote, exchange, type, exchangeSymbol } = item;
  const expected = exchange === 'okx' ? `${base}-${quote}${type === 'perpetual' ? '-SWAP' : ''}` : base + quote;
  return base === base.toUpperCase() && quote === quote.toUpperCase() && (type === 'spot' || quote === 'USDT') &&
    exchangeSymbol === expected && item.id === `${exchange}:${type}:${exchangeSymbol}` && item.unifiedSymbol === `${base}/${quote}`;
});
const legacyId = /^binance:spot:[\p{L}\p{N}]{3,41}$/u;
type Favorites = { version: 2; items: MarketIdentity[]; pendingIds: string[] };
type Directory = Awaited<ReturnType<typeof readMarketDirectory>>;

function readFavorites(): Favorites {
  try {
    const value: unknown = JSON.parse(getScopedItem(favoriteStorage) || '[]');
    const saved = Array.isArray(value) ? { items: [], pendingIds: value } : z.object({ version: z.literal(2), items: z.array(z.unknown()), pendingIds: z.array(z.unknown()) }).parse(value);
    const items = new Map<string, MarketIdentity>();
    for (const item of saved.items.slice(0, favoriteLimit)) {
      const result = favoriteSchema.safeParse(item);
      if (result.success) items.set(result.data.id, result.data);
    }
    const pendingIds = [...new Set(saved.pendingIds.filter((id): id is string => typeof id === 'string' && legacyId.test(id) && !items.has(id)))].slice(0, favoriteLimit - items.size);
    return { version: 2, items: [...items.values()], pendingIds };
  } catch {
    return { version: 2, items: [], pendingIds: [] };
  }
}

export default function MarketPicker({ current, onSelect, choice }: { current: string; onSelect: (symbol: string) => void; choice?: MarketChoice }) {
  const t = useText();
  const inherited = useContext(MarketContext);
  const { source, type } = choice ?? inherited.choice;
  const [query, setQuery] = useState('');
  const [request, setRequest] = useState<{ key: string; directory?: Directory; error?: string }>();
  const [reload, setReload] = useState(0);
  const [limit, setLimit] = useState(PAGE_SIZE);
  const [includeInactive, setIncludeInactive] = useState(false);
  const [onlyFavorites, setOnlyFavorites] = useState(false);
  const [favorites, setFavorites] = useState(readFavorites);
  const [storageError, setStorageError] = useState<'' | 'storage' | 'limit'>('');
  const key = `${source}:${type}:${reload}`;

  useEffect(() => {
    const controller = new AbortController();
    // Give a remount or market change a chance to cancel before starting a public request.
    const load = setTimeout(() => {
      void readMarketDirectory({ source, type }, controller.signal)
        .then(directory => { if (!controller.signal.aborted) setRequest({ key, directory }); })
        .catch(() => { if (!controller.signal.aborted) setRequest({ key, error: '目录暂不可用，可手动输入。' }); });
    }, 150);
    return () => { clearTimeout(load); controller.abort(); };
  }, [source, type, key]);

  const directory = request?.key === key ? request.directory : undefined;
  const error = request?.key === key ? request.error : undefined;
  const busy = request?.key !== key;
  useEffect(() => {
    if (directory?.source !== 'binance' || type !== 'spot' || !favorites.pendingIds.length) return;
    const found = directory.items.filter(item => favorites.pendingIds.includes(item.id));
    if (found.length) persist({ version: 2, items: [...favorites.items, ...found], pendingIds: favorites.pendingIds.filter(id => !found.some(item => item.id === id)) });
  }, [directory, type, favorites]);

  function persist(next: Favorites) {
    try { setScopedItem(favoriteStorage, JSON.stringify(next)); setFavorites(next); setStorageError(''); }
    catch { setStorageError('storage'); }
  }
  const favoriteIds = new Set([...favorites.items.map(item => item.id), ...favorites.pendingIds]);
  function toggleFavorite(item: MarketIdentity) {
    if (!favoriteIds.has(item.id) && favoriteIds.size >= favoriteLimit) { setStorageError('limit'); return; }
    persist({ version: 2, items: favoriteIds.has(item.id) ? favorites.items.filter(saved => saved.id !== item.id) : [...favorites.items, item], pendingIds: favorites.pendingIds.filter(id => id !== item.id) });
  }

  const search = query.trim().toUpperCase();
  const manual = splitMarketSymbol(search);
  const selected = splitMarketSymbol(current);
  const matches = (item: MarketIdentity) => [item.unifiedSymbol, item.base + item.quote, item.exchangeSymbol, item.base, item.quote].some(value => value.includes(search));
  const listed = new Map(directory?.items.map(item => [item.id, item]));
  const all = onlyFavorites
    ? favorites.items.filter(item => item.type === type && (source === 'auto' || item.exchange === source)).map(item => listed.get(item.id) ?? { ...item, active: null })
    : directory?.items.filter(item => includeInactive || item.active !== false) ?? [];
  const matchesQuery = all.filter(matches);
  const activeSource = directory?.source ?? (source === 'auto' ? undefined : source);
  const marketType = type === 'spot' ? t('现货', 'Spot') : t('USDT 永续', 'USDT perpetuals');
  const pending = onlyFavorites && type === 'spot' && (source === 'auto' || source === 'binance') ? favorites.pendingIds.filter(id => id.toUpperCase().includes(search)) : [];
  const currentPair = (base: string, quote: string) => selected?.base === base && selected.quote === quote;

  return <section className="market-picker" aria-label={t('交易对目录', 'Trading pairs')}>
    <div className="search-field"><Search size={15}/><input autoFocus aria-label={t('搜索交易对', 'Search trading pairs')} placeholder={t('搜索或输入 BTC、ETH/BTC…', 'Search or enter BTC, ETH/BTC…')} value={query} maxLength={80} onChange={event => {setQuery(event.target.value); setLimit(PAGE_SIZE);}}/></div>
    <div className="market-picker-filters"><span>{activeSource ? venueName[activeSource] : t('自动选所', 'Auto exchange')} · {marketType}</span>
      {directory?.source === 'binance' && type === 'spot' && <label><input type="checkbox" checked={includeInactive} onChange={event => {setIncludeInactive(event.target.checked); setLimit(PAGE_SIZE);}}/>{t('包括暂停', 'Include suspended pairs')}</label>}
      <label><input type="checkbox" checked={onlyFavorites} onChange={event => {setOnlyFavorites(event.target.checked); setLimit(PAGE_SIZE);}}/>{t(`仅收藏（${favoriteIds.size}）`, `Favorites only (${favoriteIds.size})`)}</label>
    </div>
    {storageError && <p className="form-error" role="alert">{storageError === 'limit' ? t(`最多保存 ${favoriteLimit} 项收藏。`, `You can save up to ${favoriteLimit} favorites.`) : t('收藏未保存，请检查浏览器存储。', 'Could not save favorites. Check your browser storage settings.')}</p>}
    {!onlyFavorites && <>
      {busy && <p role="status">{t('正在读取目录…', 'Loading trading pairs…')}</p>}
      {error && <p className="note" role="status">{t(error, 'The directory is unavailable. You can enter a pair manually.')} <button type="button" className="link-button" onClick={() => {setReload(value => value + 1); setLimit(PAGE_SIZE);}}>{t('重试', 'Retry')}</button></p>}
      {!search && <div className="market-picker-filters"><span>{t('常用交易对', 'Popular pairs')}</span>{SYMBOLS.filter(symbol => !directory?.items.some(item => item.symbol === symbol && item.active === false)).map(symbol => <button className="button small" type="button" key={symbol} onClick={() => onSelect(symbol)}>{symbol}</button>)}</div>}
      {manual && (type === 'spot' || manual.quote === 'USDT') && !directory?.items.some(item => item.unifiedSymbol === `${manual.base}/${manual.quote}`) && <button type="button" className="button small" onClick={() => onSelect(`${manual.base}/${manual.quote}`)}>{t('打开', 'Open')} {manual.base}/{manual.quote}</button>}
    </>}
    <div className="market-picker-results" aria-busy={busy && !onlyFavorites}>
      {matchesQuery.slice(0, limit).map(item => <div key={item.id} className="market-picker-row">
        <button type="button" disabled={item.active === false} aria-current={currentPair(item.base, item.quote) ? 'true' : undefined} onClick={() => onSelect(item.unifiedSymbol)}><b>{item.base} / {item.quote}</b><small>{venueName[item.exchange]} · {marketType}{item.active === false ? t(' · 已暂停', ' · Suspended') : ''}</small></button>
        <button type="button" className="icon-btn" aria-label={(favoriteIds.has(item.id) ? t('取消收藏 ', 'Remove favorite ') : t('收藏 ', 'Add favorite ')) + item.unifiedSymbol} aria-pressed={favoriteIds.has(item.id)} onClick={() => toggleFavorite(item)}><Star size={16} fill={favoriteIds.has(item.id) ? 'currentColor' : 'none'}/></button>
      </div>)}
      {pending.map(id => <div key={id} className="market-picker-row"><span>{id.slice('binance:spot:'.length)}<small>{t('等待目录核验', 'Waiting for verification')}</small></span><button type="button" className="button small" onClick={() => persist({ ...favorites, pendingIds: favorites.pendingIds.filter(value => value !== id) })}>{t('移除', 'Remove')}</button></div>)}
    </div>
    {matchesQuery.length > limit && <button type="button" className="button small" onClick={() => setLimit(value => value + PAGE_SIZE)}>{t(`加载更多（${limit}/${matchesQuery.length}）`, `Load more (${limit}/${matchesQuery.length})`)}</button>}
    {onlyFavorites && !matchesQuery.length && !pending.length && <p>{t('没有匹配的收藏。', 'No matching favorites.')}</p>}
    {!onlyFavorites && directory && !matchesQuery.length && <p>{t('目录没有匹配的交易对。', 'No matching trading pairs.')}</p>}
  </section>;
}
