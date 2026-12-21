import {backedKey} from '../third-party/liquidity-mapper-fast/src/app/backup';
import { coinkStorageKeys, readCoinkItem, requestWorkspaceId, scopedStorageKey, storageScopeVersion } from './storage';

const exactKeys = new Set(['coink:research-favorites-171','news17','news17.saved.v1','news.sort','market17:saved','coink:market-favorites', 'coink:chart-settings:v1', 'coink:chart-layout', 'coink:multi-chart:v1']);
const prefixes = ['coink:price-watch:v1:','haolo-market-drawings:', 'coink:gann:v1:'];
function allowed(key:string){
  const chart='coink-map:community:';
  if(/^coink:desk17:(?:open|(?:news|ai|data)(?::(?:min|max))?)$/.test(key))return true;
  if(key.startsWith(chart))return backedKey(key.slice(chart.length));
  return exactKeys.has(key)||prefixes.some(prefix=>key.startsWith(prefix));
}
type ReadableStorage = Pick<Storage, 'length' | 'key' | 'getItem'>;

/** Explicit research allowlist. Never export tokens, recovery requests, or another account. */
export function collectBrowserResearch(storage: ReadableStorage = window.localStorage) {
  const scopePrefix = scopedStorageKey('');
  const chartPrefix = `coink-map:${requestWorkspaceId() ?? 'community'}:`;
  const items: { key: string; raw: string }[] = [];
  let bytes = 0;
  for (const full of coinkStorageKeys(storage)) {
    const chart = full.startsWith(chartPrefix);
    if (!chart && !full.startsWith(scopePrefix)) continue;
    const key = chart ? 'coink-map:community:' + full.slice(chartPrefix.length) : full.slice(scopePrefix.length);
    if (!allowed(key)) continue;
    const raw = readCoinkItem(storage, full);
    if (raw === null) throw new Error('浏览器资料在导出时发生变化，请重新导出。');
    bytes += new TextEncoder().encode(raw).byteLength;
    if (bytes > 16 * 1024 * 1024) throw new Error('浏览器研究资料超过16 MB，请先按图表分别保存；本次未生成截断文件。');
    // Preserve malformed raw records for recovery; never execute or embed their content.
    items.push({ key, raw });
  }
  items.sort((a,b) => a.key.localeCompare(b.key));
  return { product: 'Coink', schema: 1, kind: 'browser-research' as const, ...(scopePrefix ? {workspace:scopePrefix} : {}), exportedAt: Math.floor(Date.now()/1000), items,
    boundaries: { includes: 'Current account favorites, manual drawing records, chart preferences and Gann settings saved in this browser.',
      excludes: 'Login/session information, API credentials, pending requests, unsaved drafts, other accounts and server research.',
      restore: 'Import for this workspace using Settings > Privacy and data. Never apply unverified legacy drawings to another market.' } };
}

export function browserCoverage(items: {key:string}[]) {
  const keys = items.map(item => item.key);
  return {
    total: keys.length,
    drawings: keys.filter(k => /^(?:haolo-market-drawings:|coink:gann:v1:|coink-map:community:hlm-drawings-)/.test(k)).length,
    layouts: keys.filter(k => /^(?:coink:desk17:|coink:chart-layout|coink:multi-chart:|coink-map:community:hlm-layout)/.test(k)).length,
  };
}

async function parseBrowserBackup(text:string) {
  const version=storageScopeVersion();
  if(__COINK_BUILD_EDITION__!=='community'&&!requestWorkspaceId())throw Error('Account required');
  const {payload,digest}=JSON.parse(text);
  const encoded=new TextEncoder().encode(JSON.stringify(payload));
  const hash=Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',encoded)),x=>x.toString(16).padStart(2,'0')).join('');
  if(version!==storageScopeVersion() || (payload.workspace??'')!==scopedStorageKey(''))throw Error('Different workspace');
  if(digest?.algorithm!=='sha256'||digest.value!==hash||payload.product!=='Coink'||payload.kind!=='browser-research'||payload.schema!==1||!Array.isArray(payload.items)||!payload.items.length)throw Error('Invalid browser archive');
  const values=new Map<string,string>();
  for(const {key,raw} of payload.items){
    if(typeof key!=='string'||typeof raw!=='string'||!allowed(key)||values.has(key))throw Error('Invalid browser data');
    values.set(key,raw);
  }
  return {values,version,exportedAt:payload.exportedAt};
}

export async function inspectBrowserBackup(text:string) {
  const {values,exportedAt} = await parseBrowserBackup(text);
  return {...browserCoverage(Array.from(values.keys(), key => ({key}))),
    exportedAt:typeof exportedAt === 'number' && Number.isFinite(new Date(exportedAt*1000).getTime()) ? exportedAt : null};
}

export async function restoreBrowserResearch(text:string, confirm:(count:number)=>boolean) {
  const {values,version}=await parseBrowserBackup(text);
  if(version!==storageScopeVersion())throw Error('Different workspace');
  if(!confirm(values.size))return 0;
  // Apply before the chart mounts, so the old frame cannot overwrite the imported layout on unload.
  sessionStorage.setItem(scopedStorageKey('coink:migration:stage'),JSON.stringify([...values]));
  return values.size;
}
export function applyStagedImport(){
  if(__COINK_BUILD_EDITION__!=='community'&&!requestWorkspaceId())return;
  const stage=scopedStorageKey('coink:migration:stage');
  let raw; try{raw=sessionStorage.getItem(stage)}catch{return}
  if(!raw)return;
  sessionStorage.removeItem(stage);
  const before=new Map<string,string|null>();
  try{
    for(const [key,value] of JSON.parse(raw)){
      if(typeof key!=='string'||typeof value!=='string'||!allowed(key))throw Error();
      const target=key.startsWith('coink-map:community:') ? `coink-map:${requestWorkspaceId()??'community'}:${key.slice('coink-map:community:'.length)}` : scopedStorageKey(key);
      if(before.has(target))throw Error();
      before.set(target,localStorage.getItem(target));localStorage.setItem(target,value);
    }
  }catch{
    for(const key of before.keys()) localStorage.removeItem(key);
    for(const [key,value] of before) if(value!==null)localStorage.setItem(key,value);
    throw Error('Restore failed');
  }
}
