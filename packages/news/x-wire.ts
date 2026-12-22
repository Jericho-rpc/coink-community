// Types and pure helpers shared by the X monitor server and its column. No DOM or network here.
export const xHandle = /^[A-Za-z0-9_]{1,15}$/;
export const maxAccounts = 20;
export const xPollMs = 30_000;

export type XMedia = { kind: 'photo' | 'video'; url: string; thumb: string };
export type XQuote = { id: string; url: string; text: string; handle: string; name: string };
export type XPost = {
  id: string; url: string; text: string; time: number;
  /** The monitored account whose timeline carried this post. */
  account: string;
  author: { handle: string; name: string; avatar: string };
  media: XMedia[]; quote?: XQuote;
  isReply: boolean; isRepost: boolean;
  metrics: { replies: number; reposts: number; likes: number; views: number };
};
export type XKind = 'ok' | 'none' | 'not_found' | 'upstream' | 'limited' | 'network' | 'timeout' | 'format' | 'pending';
export type XAccount = {
  handle: string; name: string; avatar: string;
  ok: boolean; kind: XKind; checked: number;
  lastPostAt: number;
  /** Round trip in milliseconds of the most recent request to the data source for this account, and when it finished. */
  rtt: number | null; rttAt: number;
  unresolvable: boolean; retryAt: number;
};
export type XResult = { data: XPost[]; checked: number; stale: boolean; accounts: XAccount[] };

const reserved = new Set(['home', 'i', 'search', 'explore', 'intent', 'settings', 'share', 'hashtag', 'messages', 'notifications', 'login', 'signup', 'compose', 'tos', 'privacy']);
const link = /^(?:https?:\/\/)?(?:www\.|mobile\.)?(?:x|twitter)\.com\/([^/?#\s]+)(?:[/?#].*)?$/i;

/** Accepts "@name", "name", or an x.com / twitter.com link, separated by commas, spaces or lines. */
export function scanHandles(input: string): { handles: string[]; rejected: string[] } {
  const found = new Set<string>(), rejected: string[] = [];
  for (const raw of input.split(/[\s,;，；、]+/)) {
    const token = raw.trim();
    if (!token) continue;
    const name = (link.exec(token)?.[1] ?? token.replace(/^@/, '')).toLowerCase();
    if (xHandle.test(name) && !(link.test(token) && reserved.has(name))) found.add(name);
    else rejected.push(token.slice(0, 40));
  }
  return { handles: [...found], rejected };
}
export const parseHandles = (input: string) => scanHandles(input).handles;

/** Endpoint speed bands: fast under half a second, slow from a second and a half. */
export const speedTone = (ms: number) => ms < 500 ? 'good' : ms < 1500 ? 'warn' : 'bad';
export const formatMs = (ms: number) => Math.max(0, Math.round(ms)) + 'ms';
export function successfulRtt(account: Pick<XAccount, 'ok' | 'rtt' | 'rttAt'> | undefined, now: number, within = 600_000): number | null {
  return account?.ok && account.rtt !== null && now - account.rttAt <= within ? account.rtt : null;
}

/** Only successful timeline checks contribute to the live speed reading. */
export function fastestRtt(accounts: Pick<XAccount, 'ok' | 'rtt' | 'rttAt'>[], now: number, within = 600_000): number | null {
  const times = accounts.map(a => successfulRtt(a, now, within)).filter((ms): ms is number => ms !== null);
  return times.length ? Math.min(...times) : null;
}

/** An empty list can mean no matches, waiting for a check, or no usable data. */
export function xReadState(accounts: (Pick<XAccount, 'ok' | 'kind'> | undefined)[], requestFailed: boolean) {
  if (requestFailed || accounts.some(a => a && !a.ok && a.kind !== 'pending')) return 'failed';
  return accounts.some(a => !a?.ok) ? 'pending' : 'ready';
}

export function formatAgo(from: number, now: number, en: boolean) {
  const s = Math.max(0, Math.round((now - from) / 1000));
  if (s < 60) return en ? `${s}s ago` : `${s} 秒前`;
  const m = Math.floor(s / 60);
  if (m < 60) return en ? `${m}min ago` : `${m} 分钟前`;
  const h = Math.floor(m / 60);
  if (h < 48) return en ? `${h}h ago` : `${h} 小时前`;
  const d = Math.floor(h / 24);
  return en ? `${d}d ago` : `${d} 天前`;
}
