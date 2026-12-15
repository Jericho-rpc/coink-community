/**
 * The way back from Patreon as the page first sees it (patreon.ts has the rest): the fragment the Worker sends back, the attempt's nonce in
 * the address, and the attempt this tab keeps in `sessionStorage`. Kept apart, with nothing heavier than `config.ts`, because the two entry
 * points (`../boot.ts`, `boot.ts`) read it before they pick the page's language (`restoreLongReturn`).
 */
import { plusTiers } from './config.ts';

/** The query parameter the return address carries the attempt's nonce in. */
export const ATTEMPT_PARAM = 'plus-login';

/**
 * What the fragment says on the way back from Patreon: a claim, the visitor's no, the Worker's failure (`failed`), a fragment of ours that is
 * none of these (`bad`), or nothing of ours.
 */
export type PatreonReturn = { kind: 'claim'; code: string } | { kind: 'denied' } | { kind: 'failed' } | { kind: 'bad' } | null;
const CLAIM = '#plus-claim=', SAID = '#plus-patreon=';
/** A claim's code as the Worker makes them (random bytes in base64url). */
const CODE = /^[A-Za-z0-9_-]{16,200}$/;
export function readReturn(hash: string): PatreonReturn {
  if (hash.startsWith(CLAIM)) { const code = hash.slice(CLAIM.length); return CODE.test(code) ? { kind: 'claim', code } : { kind: 'bad' }; }
  if (hash.startsWith(SAID)) return hash === `${SAID}denied` ? { kind: 'denied' } : hash === `${SAID}error` ? { kind: 'failed' } : { kind: 'bad' };
  return null;
}

/** Where a tab keeps the login it started: `sessionStorage`, this tab's alone, kept across the trip to Patreon and back (`{at, nonce}`). */
export const PATREON_STARTED = 'lmf.plus.patreon';
/** A way back is taken only this long after the login was started in this tab (a clock a minute behind still counts). */
export const STARTED_FOR_MS = 15 * 60_000, CLOCK_BACK_MS = 60_000;
export type Session = Pick<Storage, 'getItem' | 'setItem' | 'removeItem'>;
export const session = (): Session | null => { try { return typeof sessionStorage === 'undefined' ? null : sessionStorage; } catch { return null; } };

/** The address and the history the return is read from and taken out of (the browser's, or a test's). */
export interface ReturnHost { location: Pick<Location, 'hash' | 'search' | 'href'>; history: Pick<History, 'replaceState' | 'state'> }

/**
 * Before the page picks its language: a way back from Patreon that came to the bare path an over-long address fell back to (patreon.ts
 * `boundedReturn`) gets the address it left out at once, its fragment and nonce kept for the way back itself (`takeWayBack`), so what that
 * address chose (`?lang=`, a layout) counts from the start (Sol r3, P3-4). Only for this tab's pending attempt with that nonce, live, of this
 * origin; the attempt is read, never used up here. Whether the address was put back.
 */
export function restoreLongReturn(host: ReturnHost | null = typeof location === 'undefined' || typeof history === 'undefined' ? null : { location, history },
  store: Session | null = session(), now: number = Date.now()): boolean {
  if (!plusTiers() || !host || !store || !readReturn(host.location.hash)) return false;
  const nonce = new URLSearchParams(host.location.search).get(ATTEMPT_PARAM);
  if (!nonce) return false;
  let mark: unknown;
  try { mark = JSON.parse(store.getItem(PATREON_STARTED) ?? 'null'); } catch { return false; }
  const o = mark && typeof mark === 'object' ? mark as { at?: unknown; nonce?: unknown; back?: unknown } : null;
  if (!o || o.nonce !== nonce || typeof o.back !== 'string' || typeof o.at !== 'number' || now - o.at < -CLOCK_BACK_MS || now - o.at > STARTED_FOR_MS) return false;
  try {
    const to = new URL(o.back);
    if (to.origin !== new URL(host.location.href).origin) return false;
    to.searchParams.set(ATTEMPT_PARAM, nonce);
    to.hash = host.location.hash;
    host.history.replaceState(host.history.state, '', to.href);
    return true;
  } catch { return false; }
}
