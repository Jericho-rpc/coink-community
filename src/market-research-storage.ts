import { savedMarketIdentitySchema } from '../shared/market-metadata';
import { getScopedItem } from './storage';

type MarketStorageInput = { source?: string; symbol?: string; interval?: string; isDemo?: boolean; market?: unknown } | null | undefined;
const intervals = new Set(['1m', '5m', '15m', '1h', '4h', '1d', '1w', '1M']);
const normalized = (symbol: string) => symbol.trim().toUpperCase().replace(/[-/]/g, '');

/** Resolved market identity, rather than a display ticker, owns price/time research. */
export function marketResearchStorageKey(data: MarketStorageInput, symbol: string, interval: string): string | undefined {
  if (!data || data.isDemo !== false || !intervals.has(interval) || data.interval !== interval || normalized(data.symbol ?? '') !== normalized(symbol)) return;
  const parsed = savedMarketIdentitySchema.safeParse(data.market);
  if (!parsed.success || parsed.data.exchange !== data.source || normalized(parsed.data.base + parsed.data.quote) !== normalized(symbol)) return;
  return `market-v2:${parsed.data.exchange}:${parsed.data.type}:${encodeURIComponent(parsed.data.id)}:${interval}`;
}

export function marketResearchStorage(data: MarketStorageInput, symbol: string, interval: string, kind: 'drawings' | 'gann' = 'drawings') {
  const key = marketResearchStorageKey(data, symbol, interval);
  const label = kind === 'drawings' ? '手绘图形' : '江恩坐标设置';
  const legacyKey = kind === 'drawings' ? `haolo-market-drawings:${symbol}:${interval}` : `coink:gann:v1:${symbol}:${interval}`;
  let legacy = false, unreadable = false;
  try { const raw = getScopedItem(legacyKey); legacy = raw !== null && raw.trim() !== '' && raw.trim() !== '[]'; }
  catch { unreadable = true; }
  const warning = [
    !key ? `行情来源与市场身份尚未确认，${label}仅留在当前页面，不读取或覆盖旧资料。` : '',
    legacy ? `旧版${label}未记录交易所身份，已保留原资料，未自动叠加。可在设置中导出此浏览器的研究资料。` : '',
    unreadable ? '浏览器存储暂不可读，请恢复存储后重新核对已保存资料。' : '',
  ].filter(Boolean).join(' ');
  return { key, warning, ephemeralKey: `unverified:${data?.source ?? 'unavailable'}:${symbol}:${interval}` };
}
