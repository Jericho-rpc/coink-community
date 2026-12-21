import {currentTrade, type TerminalFrame} from '../../shared/terminal-feed';
import {coinkStorage, getScopedItem, scopedStorageKey} from '../storage';

export const prefix = 'coink:price-watch:v1:';
export const recentKey = prefix + 'recent';
export const recentLimit = 10;
export type Watch = {price:number; up:boolean};
export type Hit = Watch & {key:string; observed:number; trade:number};
export type Alerts = {watches:Map<string,Watch>; recent:Hit[]; unavailable:boolean};

export function watchKey(frame?: TerminalFrame) {
  if (!frame?.venue || !frame.kind || !frame.id || !frame.quote) return '';
  return prefix + encodeURIComponent(JSON.stringify([frame.venue,frame.kind,frame.id,frame.quote]));
}

export function marketOf(key: string) {
  if (!key.startsWith(prefix) || key === recentKey) return;
  try {
    const fields = JSON.parse(decodeURIComponent(key.slice(prefix.length)));
    if (Array.isArray(fields) && fields.length === 4 && fields.every(v => typeof v === 'string' && v)) {
      const [venue,kind,id,quote] = fields as string[];
      return {venue,kind,id,quote};
    }
  } catch { /* Skip a malformed legacy entry without hiding the rest. */ }
}

const positive = (value: unknown) => typeof value === 'number' && Number.isFinite(value) && value > 0;
const isWatch = (value: Watch) => positive(value?.price) && typeof value.up === 'boolean';
function read(key:string) {
  const raw = getScopedItem(key);
  try { return raw && JSON.parse(raw); } catch { return null; }
}
export function readWatch(key:string): Watch | undefined {
  const value = read(key);
  if (isWatch(value)) return value;
}
export function recentHits(): Hit[] {
  const items = read(recentKey);
  if (!Array.isArray(items)) return [];
  return items.filter((hit:Hit) => isWatch(hit) && typeof hit.key === 'string' && marketOf(hit.key) &&
    positive(hit.trade) && positive(hit.observed) && Number.isFinite(new Date(hit.observed).getTime())).slice(0,recentLimit);
}
export function loadAlerts(): Alerts {
  const watches = new Map<string,Watch>();
  try {
    const scope = scopedStorageKey('');
    for (const full of coinkStorage.keys()) {
      if (!full.startsWith(scope + prefix)) continue;
      const key = full.slice(scope.length);
      if (!marketOf(key)) continue;
      const watch = readWatch(key);
      if (watch) watches.set(key,watch);
    }
    return {watches,recent:recentHits(),unavailable:false};
  } catch { return {watches,recent:[],unavailable:true}; }
}

// Never replay a price received while this tab or its chart was inactive.
export function alertPrice(frame:TerminalFrame|undefined, active:boolean, since:number, now:number) {
  if (!active || !frame?.connected || frame.replay || !watchKey(frame) || frame.id!==frame.instrument ||
      frame.seriesInterval!==frame.interval || (frame.received ?? frame.observed) < since ||
      !currentTrade(frame.observed,frame.received,now)) return;
  const price = frame.rows.at(-1)?.[4];
  if (positive(price)) return price;
}
