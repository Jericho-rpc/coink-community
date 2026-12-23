import { validateSoso } from '../packages/data-market/sosovalue.ts';
import rows from './finance17.json' with { type: 'json' };
export const providers = [
  'CoinAnk',
  'Vergex',
  'NOFXOS',
  'x402 Financial Data',
  'SiftingIO',
  'CryptoQuant',
  'SoSoValue',
] as const;
export type DataProvider = (typeof providers)[number];
export type DataEndpoint = (typeof rows)[number];
export type DataCategory = DataEndpoint['category'];
export type DataMetric = { id: string; zh: string; en: string };
export type DataCapability = DataEndpoint;
export type DataOffer = DataCapability & {
  status: 'pending' | 'paused' | 'key' | 'quote' | 'ready';
  reason?: 'permission' | 'maintenance' | 'license' | 'configuration';
  ai: boolean;
  save: boolean;
};
export type DataResult = { original?:import('../packages/data-market/interpretation/types').OriginalPayload; coverage?:import('../packages/data-market/coverage').Coverage; storage?:{saved:boolean;recoverable?:boolean;cachedUntil:number|null}; id: string; at: number; json: unknown; readable: boolean };
export const direct = rows.filter((r) => r.method === 'x402').map((r) => r.id);
// Only reviewed catalogue templates can select a host or path. No arbitrary URLs.
export function targetURL(row: DataEndpoint, base: string, values: Record<string, string>) {
  const p = { ...values };
  if (row.id === 'v17-10' && !p.snapshotId)
    for (const [key, v] of Object.entries({
      column: '0',
      columnEnd: '17',
      limit: '50',
      offset: '0',
      row: '0',
      rowEnd: '19',
      side: 'long',
    }))
      p[key] ??= v;
  if (row.source === 'SiftingIO' && p.symbol && !p.venue && ['v17-601', 'v17-586'].includes(row.id)) {
    p.venue = 'crypto';
    if (/^(BTC|ETH|SOL)$/i.test(p.symbol)) p.symbol += 'USD';
  }
  if (row.id === 'v17-46' && p.symbol && !p.symbols) {
    p.symbols = p.symbol;
    delete p.symbol;
  }
  if (row.id === 'v17-47' && p.symbol && !p.base && !p.quote) {
    p.base = p.symbol;
    p.quote = 'USD';
    delete p.symbol;
  }
  if (!row.path.startsWith('/') || row.required.some((k) => !p[k])) throw Error('Missing parameters');
  for (const [k, v] of Object.entries(p))
    if (
      !row.fields.includes(k) ||
      !v?.trim() ||
      v.length > 512 ||
      /[\x00-\x1f]/.test(v) ||
      /^(?:api[_-]?key|authorization|signature)$/i.test(k)
    )
      throw Error('Invalid parameters');
  if (row.source === 'SoSoValue') validateSoso(row.path, p);
  const path = row.path.replace(/\{([^}]+)\}/g, (_, k) => {
    const v = p[k];
    const macro = row.source === 'SoSoValue' && k === 'event';
    if (!v || !(macro ? /^[^/\\%?#]+$/ : /^[-a-zA-Z0-9.$@:_+]+$/).test(v) || /^\.+$/.test(v)) throw Error('Invalid path');
    delete p[k];
    return encodeURIComponent(v);
  });
  const url = new URL(base + path);
  if (
    url.origin !== new URL(base).origin ||
    url.protocol !== 'https:' ||
    url.pathname !== new URL(base).pathname.replace(/\/$/, '') + path
  )
    throw Error('Invalid path');
  for (const [k, v] of Object.entries(p)) url.searchParams.set(k, v);
  // These two aggregate routes specify an explicit empty string for all venues.
  if (row.id === 'v17-1193' && !p.exchanges) url.searchParams.set('exchanges', '');
  if (row.id === 'v17-1200' && !p.exchange) url.searchParams.set('exchange', '');
  url.searchParams.sort();
  return url.href;
}
export function quoteTarget(id: string, params: Record<string, string>) {
  const row = rows.find((r) => r.id === id && r.method === 'x402');
  if (!row) throw Error('Invalid route');
  const [base, payee] =
    row.source === 'SiftingIO'
      ? ['https://x402.sifting.io', '0xdff9d1671b5b0e91148caf4cdd67a091af42aaaa']
      : row.source === 'x402 Financial Data'
        ? ['https://www.x402financialdata.com', '0xe4181c7de066959bcca010525304ba68a84768e0']
        : ['https://claw402.ai', '0xa9dd7cc9cbf0e05551332209289f04be36bc2315'];
  return { url: targetURL(row, base, params), payee };
}
