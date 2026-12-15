import { coinkStorageKeys, readCoinkItem, scopedStorageKey } from './storage';

const exactKeys = new Set(['coink:market-favorites', 'coink:chart-settings:v1', 'coink:chart-layout', 'coink:multi-chart:v1']);
const prefixes = ['haolo-market-drawings:', 'coink:gann:v1:'];
type ReadableStorage = Pick<Storage, 'length' | 'key' | 'getItem'>;

/** Explicit research allowlist. Never export tokens, recovery requests, or another account. */
export function collectBrowserResearch(storage: ReadableStorage = window.localStorage) {
  const scopePrefix = scopedStorageKey('');
  const items: { key: string; raw: string }[] = [];
  let bytes = 0;
  for (const full of coinkStorageKeys(storage)) {
    if (!full.startsWith(scopePrefix)) continue;
    const key = full.slice(scopePrefix.length);
    if (!exactKeys.has(key) && !prefixes.some(prefix => key.startsWith(prefix))) continue;
    const raw = readCoinkItem(storage, full);
    if (raw === null) throw new Error('浏览器资料在导出时发生变化，请重新导出。');
    bytes += new TextEncoder().encode(raw).byteLength;
    if (bytes > 16 * 1024 * 1024) throw new Error('浏览器研究资料超过16 MB，请先按图表分别保存；本次未生成截断文件。');
    // Preserve malformed raw records for recovery; never execute or embed their content.
    items.push({ key, raw });
  }
  items.sort((a,b) => a.key.localeCompare(b.key));
  return { product: 'Coink', schema: 1, kind: 'browser-research' as const, exportedAt: Math.floor(Date.now()/1000), items,
    boundaries: { includes: 'Current account favorites, manual drawing records, chart preferences and Gann settings saved in this browser.',
      excludes: 'Login/session information, API credentials, pending requests, unsaved drafts, other accounts and server research.',
      restore: 'Export only. Legacy drawings without market-source identity remain unverified and must not be silently applied to a new source.' } };
}
