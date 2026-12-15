import { plusTiers } from '../plus/config.ts';
import { plus, plusEnt } from '../plus/pass.ts';
import { isLoopbackHost } from '../env-url.ts';
import { historyUrl, RECORDED_COINS } from '../history-url.ts';
import { linkedWebFetch, type LiqAnswer } from '../liq-history.ts';
import type { SetId } from './csv.ts';

/** The level of a pass that opens the data downloads (the $100 tier; hlm-history's `ENT_DATA`, which is what keeps the older hours closed). */
export const DATA_ENT = 100;
/** Whether this browser's membership opens the data downloads: their buttons show only then. */
export const mayDownload = (): boolean => plusTiers() && plusEnt() >= DATA_ENT;
/** Whether a coin has a set: its book and the levels are BTC's alone. */
export const coinHas = (coin: string, set: SetId): boolean => RECORDED_COINS.includes(coin) && (coin === 'BTC' || (set !== 'book' && set !== 'levels'));
/** The pass a download is read with, or none. */
export const dataPass = (): string | null => mayDownload() ? plus().pass() : null;

/**
 * A coin's folder of the members' files (hlm-history), or '' for none. It is read with the member's pass, so a stand-in on this computer
 * (`?history=`) has one only for a page served from this computer: a link to the public site never sends the pass elsewhere.
 */
export function dataBase(coin: string, page: { search: string; hostname: string } | null = typeof location === 'undefined' ? null : location): string {
  const url = historyUrl(coin, page?.search ?? '');
  return url && (!isLoopbackHost(new URL(url).hostname) || !page || isLoopbackHost(page.hostname)) ? url.replace(/\/v1\//, '/v1/data/') : '';
}
const LINK = /^\/v1\/d\/[A-Za-z0-9_-]{43}\/$/;
/**
 * The data link: the secret address a member's files are read under, which changes every 12 hours, so the edge keeps one copy of each for every
 * member. hlm-history hands it to a pass of the $100 tier. Empty when it refuses, null when it does not answer.
 */
export async function downloadLink(coin: string): Promise<string | null> {
  const pass = dataPass(), base = dataBase(coin);
  if (!pass || !base) return '';
  try {
    const answer = await fetch(`${base}/hours.json`, { cache: 'no-store', signal: AbortSignal.timeout(15_000), headers: { authorization: `Bearer ${pass}` } });
    if (answer.status === 403) return '';
    const link = answer.ok ? (await answer.json() as { link?: unknown }).link : null;
    return typeof link === 'string' && LINK.test(link) ? new URL(link, base).href : null;
  } catch { return null; }
}
/** A day of the levels, read as the Depth history reads it (its own link, or the pass). Null when nobody answers. */
export const levelsDay = (url: string): Promise<LiqAnswer | null> => linkedWebFetch(url, dataPass()).catch(() => null);
