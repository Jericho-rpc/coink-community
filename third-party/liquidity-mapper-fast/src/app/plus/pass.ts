/**
 * A Plus membership as this browser holds it. There is no account: after the checkout the server gives the browser a **key** (kept here,
 * and shown to its owner so that another device can be given it) and a **pass**, a short-lived signed note the page sends with each request
 * for a Plus file. The key renews the pass while the subscription is paid.
 *
 * Where it is kept (the checkout recovery, page build spec section 2, 2026-11-20): in a browser whose Plus database opens (`plus-db.ts`), the
 * database is the authority (IDB mode, marked by `lmf.plus.idb` in `localStorage`), and every write is one transaction that checks what the
 * operation began with (`commit`): the stored baseline `{ seed, gen }` inside the transaction, the tab's revision `rev` before it. The
 * membership is mirrored to `localStorage` (`lmf.plus`, `lmf.plus.gen`) after each commit, for the app's synchronous reads and for other tabs
 * (a `storage` event). Where IndexedDB is missing or refuses to open and no marker is set (plain mode), the membership lives in
 * `localStorage` as it always did, synchronously; such a tab never issues a key. A tab whose database is not open yet, or will not open,
 * while the marker is set reads the mirror, renews in memory and takes no key. A membership this tab took but could not store is held as an
 * overlay for as long as the tab lives, and Try again stores it (`keepAgain`).
 *
 * The page cannot check a pass's signature (only the server can) and does not need to: it reads the expiry to know when to ask again, and the
 * server decides. A pass the server refuses is dropped and asked for again.
 */
import { PLUS_API, bindPassIssuer, isLoopbackOrigin, issuerOriginOf, plusApi, plusStorageName, plusTiers } from './config.ts';
import { PAID_PREFIX, PlusDbUnavailable, SEED_KEY, SEED_SHAPE, plusDbIfAny, seedIn, type PlusDb } from './plus-db.ts';
import { withTimeout } from './request-timeout.ts';

const DEFAULT_PLUS_ORIGIN = issuerOriginOf(PLUS_API);

/** Where the membership is kept (`{ v, key, pass, until, ended, why, renews, skew, next }`). */
export const PLUS_STORE = 'lmf.plus';
/**
 * The membership's generation: a count bumped whenever the key held in this browser changes (a key taken, a key removed), kept beside it so
 * every tab and the Plus page share it. An answer to a key sent under an older generation is not taken (`acceptIf`), and nothing but a new
 * key is written over a generation this tab has not read (Sol, review 2026-11-19: a late answer undid a Remove, or wrote over another tab's key).
 */
export const PLUS_GEN_STORE = 'lmf.plus.gen';
/** A pass with less than this left is renewed. */
const RENEW_BEFORE_MS = 6 * 3_600_000;
/** A pass counts while it has at least this long to run, so a request sent now is not refused on arrival. */
const MARGIN_MS = 30_000;
/**
 * At most one renewal a minute per tab, whatever the last one answered (the wait is kept beside the membership, so tabs that see each
 * other's storage share it). One the server refused, or one it turned down for another reason, waits an hour; a busy server's Retry-After
 * is kept within a minute and an hour.
 */
const RETRY_MS = 60_000, LONG_RETRY_MS = 3_600_000, SHORT_PASS_RETRY_MS = 5 * 60_000;
/** The device's clock and the server's count as agreeing within this much (an answer takes a moment to arrive). */
const CLOCK_SLACK_MS = 5 * 60_000;
/** A server time below this is not milliseconds (seconds, or nonsense) and is not believed. */
const MIN_EPOCH_MS = 1e11;

export interface Held {
  /** The key that renews the pass: the membership itself, as far as this browser goes. */
  key: string;
  /** The pass in force, or '' when the last renewal was refused (the subscription ended) or none has come yet. */
  pass: string;
  /** When the paid period ends, as the server last said. */
  until: number;
  /** The server refused to renew: the subscription is not in good standing, or the key was replaced. */
  ended: boolean;
  /** Why, as the server said (`canceled`, `replaced`, `unknown`, `gift_ended`, …), or ''. */
  why: string;
  /** Whether the membership renews by itself, as the server last said (null: it did not say). */
  renews: boolean | null;
  /** The server's clock minus this device's when the pass came, where they differ by more than a few minutes: a pass's end is judged by the server's clock. */
  skew: number;
  /** No renewal is asked for before this, in any tab that has seen it. */
  next: number;
  /** Issuing origin when stored for a non-default (loopback) `?plus=` stand-in; omitted for first-party records. */
  issuer?: string;
}
/** What the server grants, as the page reads it. */
export interface Grant { pass: string; until: number; key?: string; renews?: boolean; now?: number }

const b64 = (text: string): string | null => {
  try { return atob(text.replace(/-/g, '+').replace(/_/g, '/').padEnd(Math.ceil(text.length / 4) * 4, '=')); } catch { return null; }
};

/** What a pass says about itself (`v1.<base64url JSON>.<signature>`): whose it is and when it runs out. Null for anything else. */
export function parsePass(text: unknown): { sub: string; exp: number } | null {
  if (typeof text !== 'string' || text.length > 2_000) return null;
  const parts = text.split('.');
  if (parts.length !== 3 || parts[0] !== 'v1' || !parts[1] || !parts[2]) return null;
  const json = b64(parts[1]); if (json === null) return null;
  try {
    const body = JSON.parse(json) as { sub?: unknown; exp?: unknown };
    return typeof body.sub === 'string' && body.sub !== '' && typeof body.exp === 'number' && Number.isFinite(body.exp) ? { sub: body.sub, exp: body.exp } : null;
  } catch { return null; }
}
const expOf = (pass: string): number => parsePass(pass)?.exp ?? 0;
/**
 * The level a pass carries (`ent`, the tiers of 2026-12-02: 10 Plus, 100 the $100 tier and the owner), or 0: a pass without one (a gift's, one
 * from before the tiers), or anything that is not a pass. A whole number from 1 up counts; anything else reads as 0.
 */
export function entOf(text: unknown): number {
  if (!parsePass(text)) return 0;
  const json = b64((text as string).split('.')[1]!);
  try { const ent = (JSON.parse(json ?? 'null') as { ent?: unknown } | null)?.ent; return typeof ent === 'number' && Number.isSafeInteger(ent) && ent > 0 ? ent : 0; } catch { return 0; }
}
/**
 * Whether a pass names its level (`ent`, 0 included): a Patreon login's does, even for an account without a Plus tier (its key renews to the
 * member's level once the Worker's member list has them); a gift key's names none.
 */
export function entNamed(text: unknown): boolean {
  if (!parsePass(text)) return false;
  const json = b64((text as string).split('.')[1]!);
  try { const ent = (JSON.parse(json ?? 'null') as { ent?: unknown } | null)?.ent; return typeof ent === 'number' && Number.isSafeInteger(ent) && ent >= 0; } catch { return false; }
}

const finite = (value: unknown): value is number => typeof value === 'number' && Number.isFinite(value);
const reason = (value: unknown): string => typeof value === 'string' && /^[a-z_]{1,32}$/.test(value) ? value : '';

/** What is kept, checked; anything malformed reads as no membership. */
export function readHeld(raw: string | null): Held | null {
  if (!raw) return null;
  try {
    const o = JSON.parse(raw) as { v?: unknown; key?: unknown; pass?: unknown; until?: unknown; ended?: unknown; why?: unknown; renews?: unknown; skew?: unknown; next?: unknown; issuer?: unknown };
    if (o.v !== 1 || typeof o.key !== 'string' || o.key.length < 16 || o.key.length > 200) return null;
    if (o.issuer !== undefined && (typeof o.issuer !== 'string' || issuerOriginOf(o.issuer) !== o.issuer)) return null;
    return {
      key: o.key, pass: typeof o.pass === 'string' && parsePass(o.pass) ? o.pass : '', until: finite(o.until) ? o.until : 0,
      ended: o.ended === true, why: reason(o.why), renews: typeof o.renews === 'boolean' ? o.renews : null, skew: finite(o.skew) ? o.skew : 0, next: finite(o.next) ? o.next : 0,
      ...(typeof o.issuer === 'string' ? { issuer: o.issuer } : {}),
    };
  } catch { return null; }
}

/**
 * The server's answer to a checkout, a restore or a renewal, checked. `until` is when the paid period ends (the server's `paidUntil`;
 * its own `until` is the pass's expiry, which the pass says itself); `now` is the server's clock when it answered, in milliseconds.
 */
export function readGrant(raw: unknown): Grant | null {
  if (!raw || typeof raw !== 'object') return null;
  const o = raw as { pass?: unknown; until?: unknown; paidUntil?: unknown; key?: unknown; renews?: unknown; now?: unknown };
  const until = typeof o.paidUntil === 'number' ? o.paidUntil : o.until;
  if (typeof o.pass !== 'string' || !parsePass(o.pass) || !finite(until)) return null;
  return {
    pass: o.pass, until,
    ...(typeof o.key === 'string' && o.key.length >= 16 && o.key.length <= 200 ? { key: o.key } : {}),
    ...(typeof o.renews === 'boolean' ? { renews: o.renews } : {}),
    ...(finite(o.now) && o.now > MIN_EPOCH_MS ? { now: o.now } : {}),
  };
}

/** The server's clock minus the device's, or 0 while they agree (or the server did not say). */
const skewOf = (serverNow: number | undefined, now: number): number => serverNow !== undefined && Math.abs(serverNow - now) > CLOCK_SLACK_MS ? serverNow - now : 0;

/** A request to the Plus server: its status, its body, and how long the server asked to wait (`Retry-After`, in seconds) when it did. */
export type Post = (url: string, body: unknown, signal?: AbortSignal) => Promise<{ status: number; body: unknown; retryAfter?: number }>;
type Kept = Pick<Storage, 'getItem' | 'setItem' | 'removeItem'>;

/** The error code of a JSON answer (`{"error":"…"}`), or ''. */
export const errorOf = (body: unknown): string => { const e = body && typeof body === 'object' ? (body as { error?: unknown }).error : null; return typeof e === 'string' ? e : ''; };
/**
 * Why a renewal's 503 could not verify the membership, said apart from a server not reached: the Worker could not check Patreon
 * (`upstream`, Retry-After 300), or has no Patreon login set up (`not_configured`); else ''.
 */
export const upstreamOf = (answer: { status: number; body: unknown }): string => answer.status !== 503 ? ''
  : errorOf(answer.body) === 'upstream' ? 'upstream' : errorOf(answer.body) === 'patreon_not_configured' ? 'not_configured' : '';
/**
 * The server's refusal of a renewal that ends the membership here, as its reason: `not_active` (the subscription is not in good standing, or
 * the key was replaced: its `status` says which, '' without one); and only under the tiers (2026-12-02) `membership_ended` (a Patreon login
 * whose membership no longer holds a paying tier) and a bare `replaced` (a Patreon key revoked or replaced: logging in again gives the new
 * one). Null for any other answer: a firewall's 403 says nothing of the membership, a busy or unconfigured Worker's 503 keeps the pass, and
 * off the tiers the two new codes are answers like any other 403, as before them (Sol, review 2026-12-02).
 */
const endedWhy = (answer: { status: number; body: unknown }): string | null => {
  if (answer.status !== 403) return null;
  const error = errorOf(answer.body);
  if (error === 'not_active') return reason((answer.body as { status?: unknown }).status);
  return plusTiers() && (error === 'membership_ended' || error === 'replaced') ? error : null;
};

/** A request to the Plus server, given up by the caller (a key form closed) or after 20 s in every browser (`request-timeout.ts`). */
export const webPost: Post = (url, body, given) => withTimeout(async signal => {
  const answer = await fetch(url, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body), cache: 'no-store', signal });
  let parsed: unknown = null;
  try { parsed = await answer.json(); } catch (error) {
    // Given up while the body was read (the timeout or the caller): no answer at all, as when the request never came back (Sol, C2-7).
    if (signal.aborted) throw signal.reason ?? error;
    /* an answer without a JSON body says enough with its status */
  }
  const wait = Number(answer.headers.get('retry-after'));
  return { status: answer.status, body: parsed, ...(Number.isFinite(wait) && wait > 0 ? { retryAfter: wait } : {}) };
}, given);

/** Set (`'1'`) once the Plus database is this browser's authority for the membership: from then on every tab goes through it. */
export const PLUS_IDB_MARKER = 'lmf.plus.idb';
/** A commit waits this long for the database (reopening after an upgrade elsewhere, say); after that it has failed. */
const COMMIT_WAIT_MS = 10_000;

/**
 * Where this tab stands (spec 2.1): opening its database (every tab with IndexedDB starts here), IDB mode (open: the database is the
 * authority), not ready (the marker set, its database not open yet), unusable here (the marker set, its open failed), or plain (no marker,
 * and no IndexedDB or its open failed: `localStorage` as before, nothing issued).
 */
export type PlusMode = 'opening' | 'idb' | 'notready' | 'unusable' | 'plain';
/** The stored baseline: the database's seed (its epoch: a reset makes a new one; null while none was made) and the membership's generation. */
export interface Baseline { readonly seed: string | null; readonly gen: number }
/**
 * What an operation captured when it began (`capture`): the stored baseline, this tab's revision, and the payments waiting then (what a key
 * or a receipt's membership settles when it is taken). Opaque to its callers.
 */
export interface Capture { readonly base: Baseline; readonly rev: number; readonly waiting: readonly string[]; readonly issuer?: string }
/**
 * How taking or removing a membership went: stored (`kept`), held by this tab only because the browser would not store it (`unkept`: the
 * overlay), dropped because the membership changed since the operation began (`stale`), or not done because this tab takes no key (`refused`:
 * its database is not open, or will not open, while the browser's membership lives there).
 */
export type Taken = 'kept' | 'unkept' | 'stale' | 'refused';
/** The membership as the database keeps it (`member`): its generation and what is held, written together. */
export interface StoredMember { gen: number; held: Held | null }
/** A `BroadcastChannel('lmf.plus')`, or a test's stand-in: told after each commit. */
export interface PlusChannel { postMessage(message: unknown): void }
/** The database and the channel a membership works with (none: plain mode, as in Node). */
export interface PlusOptions { db?: PlusDb | null; channel?: PlusChannel | null }
/** A grant to take: the key, its pass and what the server said with it. */
export interface GrantIn { key: string; pass: string; until: number; renews?: boolean; now?: number }

/** A membership this tab holds but could not store (spec 2.4): what it holds, the baseline it began with, its settlement, and why it failed. */
interface Overlay { held: Held | null; base: Baseline; settle: readonly string[]; quota: boolean }
const NOCHANGE = Symbol('no change');
/** What a commit writes, from what the database holds now (`NOCHANGE`: nothing, and the commit is stale). */
type Change = (current: Held | null) => Held | null | typeof NOCHANGE;
/**
 * A commit: an operation (it takes or removes a key, guarded by its baseline and revision; a grant may use the same-key exception) or a
 * renewal's write (guarded by its own change, which checks the key).
 */
interface CommitOp {
  kind: 'operation' | 'renewal'; expect: Baseline | null; rev: number | null; change: Change; settle: readonly string[]; grant?: Held;
  /** Expected issuing origin for grant commits, verified inside the transaction before any write or settlement. */
  expectedIssuer?: string;
  /** A renewal's result: where this tab does not store (an overlay's key, no database open) it is applied in memory at the queue's head. */
  local?: boolean;
  /** "Try again": the stored wait is the tab's too (not merged with a later wait this tab held). */
  resetWait?: boolean;
}
type Committed = { kind: 'ok'; stored: StoredMember; seed: string | null } | { kind: 'stale' } | { kind: 'failed'; error: unknown } | { kind: 'local' };

/** The stored membership, checked (anything malformed reads as none, at generation 0). */
export function storedMember(value: unknown): StoredMember {
  if (!value || typeof value !== 'object') return { gen: 0, held: null };
  const o = value as { gen?: unknown; held?: unknown };
  const gen = typeof o.gen === 'number' && Number.isSafeInteger(o.gen) && o.gen >= 0 ? o.gen : 0;
  const held = o.held && typeof o.held === 'object' ? readHeld(JSON.stringify({ ...(o.held as object), v: 1 })) : null;
  return { gen, held };
}
const seedOf = (value: unknown): string | null => typeof value === 'string' && SEED_SHAPE.test(value) ? value : null;
const isQuota = (error: unknown): boolean => error instanceof DOMException && error.name === 'QuotaExceededError';
/** `held` with the later pass of `from` (the same key): its pass, end, renewal, clock and wait, and no end of its own any more. */
const withPass = (held: Held, from: Held): Held => ({ ...held, pass: from.pass, until: from.until, renews: from.renews, skew: from.skew, next: from.next, ended: false, why: '' });
/** Whether two memberships show the same (what the listeners are told about). */
const sameHeld = (a: Held | null, b: Held | null): boolean => a?.key === b?.key && a?.pass === b?.pass && a?.until === b?.until && a?.ended === b?.ended && a?.renews === b?.renews && a?.why === b?.why && a?.issuer === b?.issuer;

/**
 * A renewal's answer applied to the membership `cur` (the key `key`, renewed from the pass `sent`) at `at`, by the rules of the plain renewal:
 * the new membership and whether Plus could not be verified, or null when it changes nothing (another key held, or a newer pass got meanwhile).
 */
function renewed(cur: Held | null, key: string, sent: string, answer: { status: number; body: unknown; retryAfter?: number }, at: number): { held: Held; unverified: boolean } | null {
  if (cur?.key !== key) return null;
  const newer = cur.pass !== sent && expOf(cur.pass) - (at + cur.skew) > MARGIN_MS;
  const grant = answer.status === 200 ? readGrant(answer.body) : null;
  if (grant) {
    if (newer && expOf(cur.pass) >= expOf(grant.pass)) return null;
    const skew = skewOf(grant.now, at), left = expOf(grant.pass) - (at + skew);
    const wait = left >= RENEW_BEFORE_MS + CLOCK_SLACK_MS ? RETRY_MS : left > 0 ? Math.min(LONG_RETRY_MS, Math.max(SHORT_PASS_RETRY_MS, left / 2)) : LONG_RETRY_MS;
    return { held: { key, pass: grant.pass, until: grant.until, ended: false, why: '', renews: grant.renews ?? null, skew, next: at + wait, ...(cur.issuer !== undefined ? { issuer: cur.issuer } : {}) }, unverified: false };
  }
  const ended = endedWhy(answer);
  if (ended !== null) {
    if (newer) return null;
    return { held: { ...cur, pass: '', ended: true, why: ended, next: at + LONG_RETRY_MS }, unverified: false };
  }
  const busy = answer.status === 429 || answer.status >= 500;
  const wait = busy ? Math.min(LONG_RETRY_MS, Math.max(RETRY_MS, (answer.retryAfter ?? 0) * 1_000)) : LONG_RETRY_MS;
  return { held: { ...cur, next: Math.max(cur.next, at + wait) }, unverified: true };
}

/** `localStorage`, or nothing where the browser refuses it (a private window of some browsers): the page then simply has no membership. */
function kept(): Kept | null {
  try { return typeof localStorage === 'undefined' ? null : localStorage; } catch { return null; }
}

/** Where a membership stands in this browser: none, in force, being asked for (no pass at hand yet, or the server not reached), or ended. */
export type PlusState = 'none' | 'on' | 'checking' | 'ended';

export class Plus {
  #held: Held | null;
  #listeners = new Set<() => void>();
  /** The key a renewal is under way for (one at a time per key; a membership accepted meanwhile renews on its own). */
  #renewing: string | null = null;
  /** Whether Plus was in force when the listeners were last told (`tick`). */
  #wasOn = false;
  /**
   * The last renewal did not reach the server or found it busy or down (no answer, a 5xx, a 429): the membership could not be verified, which
   * says nothing about the key. Cleared by any answer of the server's own and by `retry`.
   */
  #unverified = false;
  /** Why the last renewal could not verify it: 'upstream' (the Worker could not check Patreon), else '' (not reached, busy, down). */
  #unverifiedWhy = '';
  /** The generation this tab last read (or wrote, with a key); where the browser keeps nothing, this tab's own count. */
  #seenGen = 0;
  #memGen = 0;
  /** The Plus database (null: plain mode, or unusable here when the marker is set) and the channel other tabs hear commits on. */
  readonly #db: PlusDb | null;
  readonly #channel: PlusChannel | null;
  #mode: PlusMode;
  #selecting: Promise<void> | null = null;
  /** The stored baseline as this tab last read or wrote it (IDB mode). */
  #known: Baseline | null = null;
  /** This tab's revision: increased whenever an overlay is taken, replaced or dropped; never decreased or reset (spec 2.2). */
  #rev = 0;
  #overlay: Overlay | null = null;
  /**
   * The pass this tab got from a renewal and could not store (not ready or unusable here, or its commit failed): the only pass of its own that
   * may win over the stored one (spec 2.4). A pass this tab merely read from the store or the mirror never does: a refusal another tab
   * stored (no pass, ended) stands.
   */
  #memoryPass: string | null = null;
  /**
   * The first open's wait ran out without an answer (an unmarked browser stays opening): the key shown renews in memory only from then on,
   * as a tab not ready does, until the open answers (Sol, code review C1-1, 2026-11-20: renewal must not stop for an open that hangs).
   */
  #openWaited = false;
  /** A renewal asked while the tab was still within its first open's wait: run once the mode settles. */
  #renewWanted = false;
  /** The membership commits of this tab, one at a time. */
  #queue: Promise<unknown> = Promise.resolve();
  /** Initial migration was skipped while the active issuer differed from `#boundOrigin`; retried once `#boundOrigin` is active again. */
  #migrationDeferred = false;
  /** Initial issuer origin captured at construction; pins storage keys to the same namespace as `#db` and `#channel`. */
  readonly #boundOrigin: string;
  readonly #storeKey: string;
  readonly #genKey: string;
  readonly #markerKey: string;
  /**
   * Plain mode: a Patreon login's membership this tab could not store (`accept` with `hold`), held while the stored generation is still `gen`,
   * the one it was taken over. Reading what is kept (`reload`: a tab shown again, a renewal) leaves it alone until another tab takes or
   * removes a key; it is stored, as a new key, the first time a write goes through (Sol r2, P2-3: a tab switch dropped it).
   */
  #unsaved: { gen: number } | null = null;
  constructor(private storage: Kept | null = kept(), private post: Post = webPost, private now: () => number = Date.now, private api: () => string = () => plusApi(), options: PlusOptions = {}) {
    let initial = '';
    try { initial = issuerOriginOf(this.api()); } catch { initial = ''; }
    this.#boundOrigin = initial;
    this.#storeKey = plusStorageName(PLUS_STORE, initial);
    this.#genKey = plusStorageName(PLUS_GEN_STORE, initial);
    this.#markerKey = plusStorageName(PLUS_IDB_MARKER, initial);
    this.#held = this.#read() ?? null;
    this.#seenGen = this.#readGen();
    this.#wasOn = this.#valid(this.now());
    this.#db = options.db ?? null;
    this.#channel = options.channel ?? null;
    // The mirror stands until the database answers; without a database the mode is known at once (plain, or unusable when marked).
    this.#mode = this.#db ? 'opening' : this.#marker() ? 'unusable' : 'plain';
    if (this.#db) void this.#reselect();
  }
  #onBoundIssuer(apiUrl?: string): boolean {
    if (this.#boundOrigin === '') return false;
    let active = '';
    try { active = issuerOriginOf(apiUrl ?? this.api()); } catch { return false; }
    return active === this.#boundOrigin;
  }
  #maybeResumeMigration(): void {
    if (!this.#migrationDeferred || !this.#db || this.#mode !== 'plain' || this.#selecting || !this.#onBoundIssuer()) return;
    this.#migrationDeferred = false;
    void this.#reselect();
  }
  #issuerField(origin: string = this.#boundOrigin): { issuer?: string } {
    return origin && isLoopbackOrigin(origin) ? { issuer: origin } : {};
  }
  #issuerMatches(held: Held, apiUrl: string = this.api()): boolean {
    if (this.#boundOrigin === '') return false;
    const active = issuerOriginOf(apiUrl);
    if (active !== this.#boundOrigin) return false;
    if (held.issuer !== undefined) return held.issuer === active;
    return !isLoopbackOrigin(active);
  }
  #grantAllowed(expectedIssuer?: string, apiUrl?: string): boolean {
    if (this.#boundOrigin === '') return false;
    let active = '';
    try { active = issuerOriginOf(apiUrl ?? this.api()); } catch { return false; }
    if (active !== this.#boundOrigin) return false;
    if (expectedIssuer !== undefined && issuerOriginOf(expectedIssuer) !== active) return false;
    return true;
  }
  #bind(held: Held | null, apiUrl: string = this.#boundOrigin): void {
    if (!held || !held.pass) return;
    const active = issuerOriginOf(apiUrl);
    const origin = held.issuer ?? (isLoopbackOrigin(active) ? DEFAULT_PLUS_ORIGIN : (active || DEFAULT_PLUS_ORIGIN));
    bindPassIssuer(held.pass, origin);
  }
  #activeHeld(apiUrl: string = this.api()): Held | null {
    const held = this.#held;
    return held && this.#issuerMatches(held, apiUrl) ? held : null;
  }
  /** The generation as kept now (this tab's own count where the browser keeps nothing). */
  #readGen(): number {
    if (!this.storage) return this.#memGen;
    try { const v = Number(this.storage.getItem(this.#genKey) ?? 0); return Number.isSafeInteger(v) && v >= 0 ? v : 0; } catch { return this.#memGen; }
  }
  /** Another key held from now on (taken or removed): a new generation, read by this tab as it writes it. */
  #bumpGen(): void {
    const next = Math.max(this.#readGen(), this.#memGen) + 1;
    this.#memGen = next; this.#seenGen = next;
    if (!this.#onBoundIssuer()) return;
    try { this.storage?.setItem(this.#genKey, String(next)); } catch { /* this tab's own count stands */ }
  }
  /**
   * The membership's generation now, read again from where it is kept: what a key sent now is checked against when its answer comes
   * (`acceptIf`), in plain mode. In IDB mode an operation captures its baseline with `capture` instead; this is the stored generation as last
   * seen.
   */
  generation(): number { return this.#mode === 'plain' || !this.#known ? this.#readGen() : this.#known.gen; }
  /** What is kept: the membership (when bound to the active issuer), null for none, undefined when it could not be read. */
  #read(): Held | null | undefined {
    if (!this.storage) return null;
    try {
      const apiUrl = this.api();
      const parsed = readHeld(this.storage.getItem(this.#storeKey));
      this.#bind(parsed, this.#boundOrigin || apiUrl);
      return parsed && this.#issuerMatches(parsed, apiUrl) ? parsed : null;
    } catch { return undefined; }
  }
  /**
   * Whether what is held was written where it is kept (false: a browser that will not keep it, the membership lasting as long as this tab; or,
   * for anything but a new key, another tab changed the key since this tab read it: then nothing is written and this tab takes the other's).
   */
  #write(newKey = false): boolean {
    try {
      if (!this.storage || !this.#onBoundIssuer()) return false;
      if (!newKey && this.#readGen() !== this.#seenGen) { this.reload(); return false; }
      // A membership held unsaved goes to the store as a new key does: under a new generation.
      if (!newKey && this.#unsaved !== null) this.#bumpGen();
      if (this.#held) this.storage.setItem(this.#storeKey, JSON.stringify({ v: 1, ...this.#held }));
      else this.storage.removeItem(this.#storeKey);
      this.#unsaved = null;
      return true;
    } catch {
      if (this.#unsaved !== null) this.#unsaved = { gen: this.#readGen() };
      return false;
    }
  }
  #changed(): void { this.#wasOn = this.#valid(this.now()); for (const listener of [...this.#listeners]) listener(); }
  /** Whether the pass held has time to run at `now`, by the server's clock. */
  #valid(now: number, held: Held | null = this.#activeHeld()): boolean {
    return held !== null && expOf(held.pass) - (now + held.skew) > MARGIN_MS;
  }

  /** The pass to send with a request for a Plus file, or null: no membership here for the active issuer, or its pass has run out. Asking keeps it fresh. */
  pass(now: number = this.now()): string | null {
    const held = this.#activeHeld();
    if (!held) return null;
    if (expOf(held.pass) - (now + held.skew) < RENEW_BEFORE_MS) this.renew();
    const fresh = this.#activeHeld();
    if (!fresh || !this.#valid(now, fresh)) return null;
    this.#bind(fresh);
    return fresh.pass;
  }
  /** Whether Plus is in force in this browser now. */
  get on(): boolean { return this.pass() !== null; }
  /** Whether a membership was ever set up in this browser for the active issuer (in force or ended). */
  get known(): boolean { return this.#activeHeld() !== null; }
  /** Where the membership stands. A pass that ran out is `checking` until the server answers: only the server's refusal is `ended`. */
  get state(): PlusState { const h = this.#activeHeld(); return !h ? 'none' : this.on ? 'on' : h.ended ? 'ended' : 'checking'; }
  /** Why it ended, as the server said (`replaced`: newer keys pushed this one out), or ''. */
  get why(): string { const h = this.#activeHeld(); return h?.ended ? h.why : ''; }
  /** When the paid period ends, as last heard, or null. */
  get until(): number | null { const h = this.#activeHeld(); return h && h.until > 0 ? h.until : null; }
  /** Whether it renews by itself, as the server last said (null: not said). */
  get renews(): boolean | null { return this.#activeHeld()?.renews ?? null; }
  /** The key, for its owner to copy to another device. */
  get key(): string | null { return this.#activeHeld()?.key ?? null; }
  /** Whether a renewal is under way for the key held. */
  get renewing(): boolean { return this.#held !== null && this.#renewing === this.#held.key; }
  /**
   * When the pass held stops counting (`pass` gives it no longer): its end by the server's clock, less the margin a request needs; null without
   * a pass. What is worked out from a pass (its level, liq-view.ts `compareLocked`) holds until then.
   */
  get passEnds(): number | null { const held = this.#held; return held && parsePass(held.pass) ? expOf(held.pass) - held.skew - MARGIN_MS : null; }
  /** Whether the last renewal could not reach the server (or found it busy or down): Plus could not be verified, the key may be fine. */
  get unverified(): boolean { return this.#unverified; }
  /** Why it could not be verified, while it could not: 'upstream' (the Worker answered that Patreon could not be checked just now), else ''. */
  get unverifiedWhy(): string { return this.#unverified ? this.#unverifiedWhy : ''; }
  /**
   * Until when Try again does nothing: while Patreon could not be checked (503 `upstream`), the wait the Worker named (its Retry-After, kept as
   * the membership's next ask), in both modes; null otherwise (Sol r3, P3-1).
   */
  get waitUntil(): number | null {
    const held = this.#held;
    return this.#unverified && this.#unverifiedWhy === 'upstream' && held !== null && held.next > this.now() ? held.next : null;
  }
  /**
   * "Try again": a renewal now, whatever wait the last one left (one at a time still: none while one is under way). What is kept is read first:
   * a key another tab removed or replaced meanwhile is not tried again, nor written back (Sol, review 2026-11-19).
   */
  retry(): void {
    // Patreon could not be checked: not before the wait the Worker named.
    if (this.waitUntil !== null) return;
    if (this.#mode !== 'plain') { void this.#retryHere(); return; }
    if (this.#plainBlocked()) return;
    const was = this.#held?.key ?? null;
    this.reload();
    const held = this.#held;
    if (!held || held.key !== was || this.#renewing === held.key) return;
    this.#held = { ...held, next: 0 }; this.#write();
    if (this.#unverified) { this.#unverified = false; this.#changed(); }
    this.renew();
  }
  /** Tell the listeners when the verification's state changes (it changes no pass). */
  #verified(unverified: boolean, why = ''): void {
    const said = unverified ? why : '';
    if (this.#unverified !== unverified || this.#unverifiedWhy !== said) { this.#unverified = unverified; this.#unverifiedWhy = said; this.#changed(); }
  }

  /**
   * A checkout, a restore or a key typed in gave this browser a membership. False when the browser would not keep it (it lasts as long as this
   * tab), or the issuer changed. With `hold` (a Patreon login, plain mode) a membership not kept is held over what is read until another tab changes the key (`#unsaved`).
   */
  accept(grant: GrantIn, expectedIssuer?: string, hold = false): boolean {
    if (this.#mode === 'plain' && this.#plainBlocked()) return false;
    const apiUrl = this.api();
    if (!this.#grantAllowed(expectedIssuer, apiUrl)) return false;
    const now = this.now(), origin = this.#boundOrigin || issuerOriginOf(apiUrl);
    this.#held = { key: grant.key, pass: parsePass(grant.pass) ? grant.pass : '', until: grant.until, ended: false, why: '', renews: grant.renews ?? null, skew: skewOf(grant.now, now), next: 0, ...this.#issuerField(origin) };
    this.#bind(this.#held, origin);
    this.#unverified = false;
    this.#unsaved = null;
    this.#bumpGen();
    const stored = this.#write(true);
    if (!stored && hold && this.#mode === 'plain') this.#unsaved = { gen: this.#readGen() };
    this.#changed();
    return stored;
  }
  /**
   * A key's grant taken only while the membership is the one the key was sent under (what `capture` gave when it was sent): a key another tab
   * stored meanwhile, the key here removed, or a switch of the active Plus issuer wins, and the grant is dropped (`stale`). In plain mode
   * (a number from `generation`) it is synchronous, as `accept`: `kept`, or `unkept` (this tab only). In IDB mode (a `Capture`) it is one
   * commit, settling the payments `settle` names in the same transaction: a promise of `kept`, `stale`, or `unkept` (held as the overlay).
   * A tab that takes no key: `refused`. `hold`: a Patreon login's, held in plain mode until another tab changes the key, should the browser
   * not keep it (`accept`).
   */
  acceptIf(generation: number | Capture | null, grant: GrantIn, settle: readonly string[] = [], expectedIssuer?: string, hold = false): Taken | Promise<Taken> {
    if (expectedIssuer && parsePass(grant.pass)) bindPassIssuer(grant.pass, expectedIssuer);
    if (typeof generation === 'number') {
      if (this.#mode !== 'plain') return 'stale';
      if (!this.#grantAllowed(expectedIssuer)) return 'stale';
      // The marker appeared (another tab moved the browser to its database): nothing is taken here; if this tab's database opens now, the
      // grant is taken again as a new operation (its baseline read now).
      if (this.#marker()) return this.#reselected(async () => {
        if (!this.#grantAllowed(expectedIssuer)) return 'stale';
        const cap = await this.capture();
        return cap === null || typeof cap === 'number' ? 'refused' : this.#take(cap, grant, settle, expectedIssuer);
      });
      this.reload();
      if (this.#readGen() !== generation) return 'stale';
      return this.accept(grant, expectedIssuer, hold) ? 'kept' : 'unkept';
    }
    if (generation === null || this.#mode !== 'idb') return 'refused';
    if (!this.#grantAllowed(expectedIssuer ?? generation.issuer)) return 'stale';
    if (generation.issuer !== undefined && !this.#grantAllowed(generation.issuer)) return 'stale';
    return this.#take(generation, grant, settle, expectedIssuer ?? generation.issuer);
  }
  /**
   * This browser lets its membership go (the subscription itself is not touched). Synchronous in plain mode; in IDB mode one commit (a
   * promise of how it went), which also drops an overlay; a tab that takes no key removes nothing (`refused`).
   */
  forget(): void | Promise<Taken> {
    if (this.#mode !== 'plain') return this.#mode === 'idb' ? this.#remove() : Promise.resolve<Taken>('refused');
    if (this.#marker()) return this.#reselected(() => this.#remove());
    if (!this.#held) return; this.#held = null; this.#unverified = false; this.#unsaved = null; this.#bumpGen(); this.#write(true); this.#changed();
  }
  /**
   * The server refused a pass it was sent (`pass`: which one; a late answer about a pass since replaced says nothing about the new one).
   * It is dropped and a new one asked for, within the one-a-minute rule: a server that refuses even the pass it has just given (its two
   * halves disagreeing) is not asked in a circle, by this tab or by two tabs taking turns.
   */
  refused(pass?: string | null): void {
    if (this.#mode !== 'plain') { void this.#refusedHere(pass); return; }
    if (this.#plainBlocked()) return;
    this.reload();
    const held = this.#held;
    if (!held || held.pass === '' || (pass != null && pass !== held.pass)) return;
    this.#held = { ...held, pass: '' };
    this.#write(); this.#changed();
    this.renew();
  }
  /**
   * What is kept changed elsewhere (another tab, the Plus page after a checkout), or is read before this tab writes. A storage that cannot
   * be read leaves what this tab holds; another tab's wait is this tab's too, and this tab's own is not forgotten for it.
   */
  reload(): void {
    this.#maybeResumeMigration();
    if (this.#mode === 'idb') { void this.#enqueue(() => this.#refresh()); return; }
    const next = this.#read(), was = this.#held;
    if (next === undefined) return;
    // A Patreon login's membership this tab could not store stands while the stored generation is the one it was taken over; only another
    // tab taking or removing a key replaces it (Sol r2, P2-3).
    if (this.#unsaved !== null) {
      const gen = this.#readGen();
      if (gen === this.#unsaved.gen) { this.#seenGen = gen; return; }
      this.#unsaved = null;
    }
    this.#seenGen = this.#readGen();
    if (next && was && next.key === was.key) next.next = Math.max(next.next, was.next);
    // A tab without its database keeps a renewal it could not store (memory only) over an older pass of the same key in the mirror.
    if (this.#mode !== 'plain' && next && was && next.key === was.key && this.#memoryPass !== null && was.pass === this.#memoryPass && expOf(was.pass) > expOf(next.pass)) Object.assign(next, withPass(next, was));
    this.#held = next;
    if (next?.key === was?.key && next?.pass === was?.pass && next?.until === was?.until && next?.ended === was?.ended && next?.renews === was?.renews && next?.why === was?.why) return;
    this.#changed();
  }
  /** Resume a deferred IDB migration once `#boundOrigin` is active again, without firing `tick()` listeners on lookup. */
  resumeDeferredMigration(): void { this.#maybeResumeMigration(); }
  /** A pass that ran out says nothing when it does: called now and then, this tells the listeners when Plus went off (or on) unannounced. */
  tick(): void { this.#maybeResumeMigration(); if (this.on !== this.#wasOn) this.#changed(); }
  /** Ask the server for a fresh pass with the key, unless one is being asked for or the last was asked too recently. */
  renew(): void {
    if (this.#mode !== 'plain') {
      // Within the first open's wait the renewal waits for the mode (and is then asked once); after it, it runs in memory.
      if (this.#mode === 'opening' && !this.#openWaited) { this.#renewWanted = true; return; }
      void this.#renewHere(); return;
    }
    if (this.#plainBlocked()) return;
    // What another tab wrote counts first: a frozen tab waking up must not write its old pass over a newer one.
    this.reload();
    const apiUrl = this.api(), held = this.#activeHeld(apiUrl), now = this.now();
    // A wait further off than the longest there is was written by a clock since set back: it does not hold.
    if (!held || this.#renewing === held.key || (now < held.next && held.next - now <= LONG_RETRY_MS)) return;
    // Another tab may have renewed meanwhile: a pass with time to spare is not renewed again.
    if (expOf(held.pass) - (now + held.skew) >= RENEW_BEFORE_MS) return;
    const key = held.key, sent = held.pass;
    this.#renewing = key;
    this.#held = { ...held, next: now + RETRY_MS }; this.#write();
    void this.post(`${apiUrl}/pass/renew`, { key }).then(answer => {
      this.reload();
      const cur = this.#activeHeld(apiUrl), at = this.now();
      if (cur?.key !== key) return;
      // Another tab got a newer pass for this key meanwhile: that answer is the later one.
      const newer = cur.pass !== sent && this.#valid(at, cur);
      const grant = answer.status === 200 ? readGrant(answer.body) : null;
      if (grant) {
        if (newer && expOf(cur.pass) >= expOf(grant.pass)) return;
        const skew = skewOf(grant.now, at), left = expOf(grant.pass) - (at + skew);
        // A pass that comes already near its end (the last hours of a membership): asked again at half its time left, within five minutes
        // and an hour (a membership paid again meanwhile is seen before the pass runs out); one that comes already run out, in an hour.
        const wait = left >= RENEW_BEFORE_MS + CLOCK_SLACK_MS ? RETRY_MS : left > 0 ? Math.min(LONG_RETRY_MS, Math.max(SHORT_PASS_RETRY_MS, left / 2)) : LONG_RETRY_MS;
        this.#held = { key, pass: grant.pass, until: grant.until, ended: false, why: '', renews: grant.renews ?? null, skew, next: at + wait, ...(cur.issuer !== undefined ? { issuer: cur.issuer } : {}) };
        this.#bind(this.#held, apiUrl);
        this.#unverified = false;
        this.#write(); this.#changed(); return;
      }
      // The server's refusal: the subscription is not in good standing, or the key was replaced (or, under the tiers, the Patreon membership
      // no longer holds a Plus tier: `membership_ended`). The key stays (a subscription paid again may renew with it); the pass goes. Any other
      // 403 (a firewall's page, a challenge) says nothing about the membership.
      const ended = endedWhy(answer);
      if (ended !== null) {
        if (newer) return;
        const why = ended, news = cur.pass !== '' || !cur.ended || cur.why !== why || this.#unverified;
        this.#held = { ...cur, pass: '', ended: true, why, next: at + LONG_RETRY_MS };
        this.#unverified = false;
        this.#write(); if (news) this.#changed();
        return;
      }
      // Busy or down (429, 5xx): again when it said, within a minute and an hour. Turned down for another reason (another 4xx, a page that
      // is not the server's): the pass is kept and the server asked again in an hour. Either way Plus could not be verified.
      const busy = answer.status === 429 || answer.status >= 500;
      const wait = busy ? Math.min(LONG_RETRY_MS, Math.max(RETRY_MS, (answer.retryAfter ?? 0) * 1_000)) : LONG_RETRY_MS;
      this.#held = { ...cur, next: Math.max(cur.next, at + wait) }; this.#write();
      this.#verified(true, upstreamOf(answer));
    }, () => { if (this.#held?.key === key) this.#verified(true); /* not reached (or given up): the minute already set stands */ }).finally(() => { if (this.#renewing === key) this.#renewing = null; });
  }
  /** Told whenever the membership here changes (a pass came, went, or was replaced), and when the mode or the overlay changes. */
  subscribe(listener: () => void): () => void { this.#listeners.add(listener); return () => { this.#listeners.delete(listener); }; }

  // ---- The modes (spec 2.1) ----

  /** Where this tab stands with its database. */
  get mode(): PlusMode { return this.#mode; }
  /** Whether this tab may issue (open a checkout, ask for a payment's key, send the receipt): only in IDB mode (spec 0, 4). */
  get issues(): boolean { return this.#mode === 'idb'; }
  /** Whether this tab takes a key typed in and removes one: in IDB mode and in plain mode (not while opening, not ready or unusable here). */
  get takesKeys(): boolean { return this.#mode === 'idb' || this.#mode === 'plain'; }
  /**
   * Whether this tab holds a membership it could not store (the overlay; in plain mode a Patreon login's held unsaved, `#unsaved`): it lasts
   * until the tab closes. What every surface's "in this tab only" reads (Sol r2, P3-4).
   */
  get unstored(): boolean { return this.#overlay !== null || this.#unsaved !== null; }
  /** The payments the overlay settles when it is stored (`keepAgain`): what the page's list drops then. */
  get overlaySettle(): readonly string[] { return this.#overlay?.settle ?? []; }
  /** Whether storing it failed for another reason than a full storage: then Try again (`keepAgain`) is offered. */
  get saveFailed(): boolean { return (this.#overlay !== null && !this.#overlay.quota) || (this.#unsaved !== null && this.storage !== null); }
  #setMode(mode: PlusMode): void {
    if (mode !== 'plain') this.#unsaved = null;
    if (this.#mode !== mode) { this.#mode = mode; this.#changed(); }
    if (mode !== 'opening') this.#runWanted();
  }
  /** A renewal asked while the first open was awaited runs once the mode has settled (or the wait ran out), if it is still due. */
  #runWanted(): void {
    if (!this.#renewWanted) return;
    this.#renewWanted = false;
    queueMicrotask(() => { this.renew(); });
  }
  #marker(): boolean { try { return this.storage?.getItem(this.#markerKey) === '1'; } catch { return false; } }
  #setMarker(): boolean {
    try {
      if (!this.storage || !this.#onBoundIssuer()) return false;
      if (this.storage.getItem(this.#markerKey) !== '1') this.storage.setItem(this.#markerKey, '1');
      return true;
    } catch { return false; }
  }
  /** A plain tab about to write finds the marker: it writes nothing and selects its mode again (spec 2.1). */
  #plainBlocked(): boolean {
    if (!this.#marker()) return false;
    void this.#reselect();
    return true;
  }
  #reselect(): Promise<void> {
    this.#selecting ??= this.#select().finally(() => { this.#selecting = null; this.#maybeResumeMigration(); });
    return this.#selecting;
  }
  /** After selecting the mode again: `run` as a new operation in IDB mode, else nothing (`refused`). */
  async #reselected(run: () => Promise<Taken>): Promise<Taken> {
    await this.#reselect();
    return this.#mode === 'idb' ? run() : 'refused';
  }
  /** Opening: the database's answer within 3 s decides; a timeout leaves a marked tab not ready and an unmarked one opening, both waiting on. */
  async #select(): Promise<void> {
    const db = this.#db;
    if (!db) { this.#setMode(this.#marker() ? 'unusable' : 'plain'); return; }
    this.#setMode('opening');
    const outcome = await db.open();
    if (outcome === 'error') { this.#setMode(this.#marker() ? 'unusable' : 'plain'); return; }
    if (outcome === 'timeout') {
      this.#openWaited = true;
      if (this.#marker()) this.#setMode('notready');
      else this.#runWanted();
      await new Promise<void>(resolve => {
        const off = db.subscribe(state => { if (state === 'open' || state === 'failed') { off(); resolve(); } });
        if (db.state === 'open' || db.state === 'failed') { off(); resolve(); }
      });
      if (db.state !== 'open') { this.#setMode(this.#marker() ? 'unusable' : 'plain'); return; }
    }
    await this.#enter();
  }
  /** The database opened: the browser's already (`migrated`), or moved to it now, marker first, then the one-time import (spec 2.1, 2.3). */
  async #enter(): Promise<void> {
    const db = this.#db!;
    let migrated: boolean;
    try { migrated = await db.tx('readonly', async kv => (await kv.get('migrated')) === true, COMMIT_WAIT_MS); } catch { this.#setMode(this.#marker() ? 'unusable' : 'plain'); return; }
    if (migrated) {
      // `localStorage` cleared alone: the marker is written again (and again after each commit while it fails); never back to plain mode.
      this.#setMarker();
    } else {
      // The marker first: a browser whose marker cannot be written stays in plain mode, and nothing is imported.
      // If skipped only because another issuer is currently active, mark deferred so migration resumes once `#boundOrigin` returns.
      if (!this.#setMarker()) { if (!this.#onBoundIssuer()) this.#migrationDeferred = true; this.#setMode('plain'); return; }
      this.#migrationDeferred = false;
      try {
        await db.tx('readwrite', async kv => {
          if ((await kv.get('member')) === undefined) {
            // Read inside the transaction; a storage that cannot be read throws, and nothing is set (the next load runs it again).
            const apiUrl = this.api();
            const raw = this.storage ? this.storage.getItem(this.#storeKey) : null, gen = Number(this.storage ? this.storage.getItem(this.#genKey) ?? 0 : 0);
            const parsed = readHeld(raw);
            this.#bind(parsed, this.#boundOrigin || apiUrl);
            await kv.put('member', { gen: Number.isSafeInteger(gen) && gen >= 0 ? gen : 0, held: parsed && this.#issuerMatches(parsed, this.#boundOrigin || apiUrl) ? parsed : null } satisfies StoredMember);
          }
          await kv.put('migrated', true);
        }, COMMIT_WAIT_MS);
      } catch { this.#setMode('unusable'); return; }
    }
    // What is stored is adopted before the tab says it is in IDB mode, and only once it has been read: a read that fails is tried again,
    // then the tab is unusable here (it shows the mirror) rather than showing no membership over a stored one (Sol, code review C1-2).
    let read = false;
    for (let attempt = 0; attempt < 3 && !read; attempt++) read = await this.#enqueue(() => this.#refresh(true));
    if (!read) { this.#setMode('unusable'); return; }
    this.#setMode('idb');
  }

  // ---- IDB mode: reads, adoption and the mirror ----

  /** One step of this tab's commits and reads, after the ones before it. */
  #enqueue<T>(run: () => Promise<T>): Promise<T> {
    const next = this.#queue.then(run, run);
    this.#queue = next.catch(() => undefined);
    return next;
  }
  /** The stored membership read again and adopted (another tab's commit, the page shown again). Whether it was read. */
  async #refresh(entering = false): Promise<boolean> {
    const db = this.#db;
    if ((this.#mode !== 'idb' && !entering) || !db) return false;
    let read: { stored: StoredMember; seed: string | null };
    try { read = await db.tx('readonly', async kv => ({ stored: storedMember(await kv.get('member')), seed: seedOf(await kv.get(SEED_KEY)) }), COMMIT_WAIT_MS); } catch { return false; }
    this.#adopt(read.stored, read.seed);
    return true;
  }
  /**
   * The stored membership is the one in force here, unless this tab holds an overlay over the very baseline it began with. Another tab's
   * commit (another generation or seed) drops the overlay. A renewal this tab could not store that runs out later than the stored pass of the
   * same key is applied by one commit (the adoption rule, spec 2.3 and 2.4). The mirror is written from what is stored.
   */
  #adopt(stored: StoredMember, seed: string | null): void {
    const apiUrl = this.api();
    this.#bind(stored.held, this.#boundOrigin || apiUrl);
    const onBound = this.#onBoundIssuer(apiUrl);
    const matching = stored.held && this.#issuerMatches(stored.held, apiUrl) ? stored.held : null;
    this.#known = { seed, gen: stored.gen };
    if (onBound) this.#writeMirror(matching === stored.held ? stored : { gen: stored.gen, held: null });
    this.#ensureMarker();
    let told = false;
    if (this.#overlay) {
      if (this.#overlay.base.gen === stored.gen && this.#overlay.base.seed === seed) return;
      this.#overlay = null; this.#rev++; told = true;
    }
    const was = this.#held;
    let next = matching;
    if (next && was && next.key === was.key) {
      if (this.#memoryPass !== null && was.pass === this.#memoryPass && expOf(was.pass) > expOf(next.pass)) { const memory = was; next = withPass(next, memory); void this.#adoptPass(memory); }
      else this.#memoryPass = null;
      next = { ...next, next: Math.max(next.next, was.next) };
    }
    this.#held = next;
    if (told || !sameHeld(next, was)) this.#changed();
  }
  /** A later pass for the key the database holds (kept in memory here), written by one commit if it is still later. */
  async #adoptPass(from: Held): Promise<Committed> {
    const out = await this.#commit({ kind: 'renewal', expect: null, rev: null, settle: [], change: cur => cur && cur.key === from.key && expOf(from.pass) > expOf(cur.pass) ? withPass(cur, from) : NOCHANGE });
    if (out.kind !== 'failed' && this.#memoryPass === from.pass) this.#memoryPass = null;
    return out;
  }
  /** The mirror, a function of the stored membership alone; written only where it differs (so tabs answering each other's events stop). */
  #writeMirror(stored: StoredMember): void {
    if (!this.storage) return;
    try {
      if (!this.#onBoundIssuer()) return;
      const text = stored.held ? JSON.stringify({ v: 1, ...stored.held }) : null, gen = String(stored.gen);
      if (this.storage.getItem(this.#storeKey) !== text) { if (text === null) this.storage.removeItem(this.#storeKey); else this.storage.setItem(this.#storeKey, text); }
      if (this.storage.getItem(this.#genKey) !== gen) this.storage.setItem(this.#genKey, gen);
    } catch { /* repaired at the next load or commit */ }
  }
  #ensureMarker(): void { if (this.#db?.state === 'open' && !this.#marker()) this.#setMarker(); }

  /**
   * `lmf.plus` changed in another tab (its `storage` event). In IDB mode a previous build's write is never adopted on its counter: one commit
   * compares it with the stored membership inside the transaction, and takes only a later pass for the same key (an old tab renewed it);
   * anything else leaves the database as it is and the mirror is written again from it (spec 2.3). Elsewhere the mirror is read. `value` is
   * the event's own value (`newValue`), taken now: a mirror repair queued earlier can then not erase it before it is compared (Sol, code
   * review C1-5); without one, the mirror is read now.
   */
  mirrorChanged(value?: string | null): void {
    if (this.#mode !== 'idb') { this.reload(); return; }
    const apiUrl = this.api();
    let seen: Held | null = null;
    try {
      const parsed = readHeld(value !== undefined ? value : this.storage?.getItem(this.#storeKey) ?? null);
      this.#bind(parsed, this.#boundOrigin || apiUrl);
      seen = parsed && this.#issuerMatches(parsed, apiUrl) ? parsed : null;
    } catch { seen = null; }
    // No candidate (another tab removed the membership, or a value that is not one): the stored membership is read and adopted, so this tab
    // ends holding what is stored (Sol, code review C3-3). A candidate's commit adopts it too, whether it takes the candidate or not.
    if (!seen) { void this.#enqueue(() => this.#refresh()); return; }
    const candidate = seen;
    // Never over a stored refusal (no pass): an event may carry a value a tab of this build wrote before that refusal, and a stored pass of
    // one key only ever moves later otherwise.
    void this.#commit({ kind: 'renewal', expect: null, rev: null, settle: [],
      change: cur => cur && cur.pass !== '' && !cur.ended && candidate.key === cur.key && expOf(candidate.pass) > expOf(cur.pass) ? withPass(cur, candidate) : NOCHANGE });
  }
  /** Another tab committed (its message on the channel): read again. */
  heard(): void { this.reload(); }

  // ---- IDB mode: the commit (spec 2.2) ----

  /**
   * One readwrite transaction, after this tab's earlier commits: stale without a transaction when the tab's revision changed since the
   * operation began; inside it, stale when the seed differs (an answer from before a reset), or the generation differs (save for a grant of
   * the key already held, which keeps the stored membership and only applies a later pass); else `change` decides what is written, the
   * generation moving on when the key changes, and the payments named in `settle` are removed in the same transaction. After it completes:
   * the mirror, this tab's memory, its listeners and the other tabs. A transaction that fails writes nothing: `failed`.
   */
  #commit(op: CommitOp): Promise<Committed> {
    return this.#enqueue(async (): Promise<Committed> => {
      if (op.rev !== null && op.rev !== this.#rev) return { kind: 'stale' };
      if (op.local && !this.#stores()) {
        // Serialised with the commits: an overlay's renewal never races its Try again (Sol, code review C1-3).
        const next = op.change(this.#held);
        if (next === NOCHANGE || next === null) return { kind: 'stale' };
        const sent = this.#held?.pass ?? '';
        this.#memoryPass = next.pass !== '' && next.pass !== sent ? next.pass : next.pass === '' ? null : this.#memoryPass;
        this.#memory(next);
        return { kind: 'local' };
      }
      const db = this.#db;
      if (!db) return { kind: 'failed', error: new PlusDbUnavailable('error') };
      let out: { ok: boolean; stored: StoredMember; seed: string | null };
      try {
        out = await db.tx('readwrite', async kv => {
          const seed = seedOf(await kv.get(SEED_KEY)), member = storedMember(await kv.get('member'));
          const issuerOk = op.expectedIssuer !== undefined ? this.#grantAllowed(op.expectedIssuer) : this.#onBoundIssuer();
          if (!issuerOk) return { ok: false, stored: member, seed };
          const settle = async (): Promise<void> => { for (const id of op.settle) await kv.delete(`paid:${id}`); };
          if (op.expect) {
            if (seed !== op.expect.seed) return { ok: false, stored: member, seed };
            if (member.gen !== op.expect.gen) {
              if (!op.grant || !member.held || member.held.key !== op.grant.key) return { ok: false, stored: member, seed };
              // Another tab took the same key: this grant counts as taken; the stored membership stays, with this grant's pass if it is later.
              const held = expOf(op.grant.pass) > expOf(member.held.pass) ? withPass(member.held, op.grant) : member.held;
              const stored: StoredMember = { gen: member.gen, held };
              if (held !== member.held) await kv.put('member', stored);
              await settle();
              return { ok: true, stored, seed };
            }
          }
          const next = op.change(member.held);
          if (next === NOCHANGE) return { ok: false, stored: member, seed };
          const stored: StoredMember = { gen: (next?.key ?? null) !== (member.held?.key ?? null) ? member.gen + 1 : member.gen, held: next };
          await kv.put('member', stored);
          await settle();
          return { ok: true, stored, seed };
        }, COMMIT_WAIT_MS);
      } catch (error) { return { kind: 'failed', error }; }
      if (!out.ok) { this.#adopt(out.stored, out.seed); return { kind: 'stale' }; }
      this.#committed(op, out.stored, out.seed);
      return { kind: 'ok', stored: out.stored, seed: out.seed };
    });
  }
  /** After a commit: the mirror (best effort), memory (an operation replaces an overlay), the listeners and the other tabs. */
  #committed(op: CommitOp, stored: StoredMember, seed: string | null): void {
    this.#known = { seed, gen: stored.gen };
    this.#writeMirror(stored);
    this.#ensureMarker();
    const had = this.#overlay !== null;
    if (op.kind === 'operation' && had) { this.#overlay = null; this.#rev++; }
    if (!this.#overlay) {
      const was = this.#held, next = stored.held;
      let held = next && was && next.key === was.key ? { ...next, next: op.resetWait ? next.next : Math.max(next.next, was.next) } : next;
      // A renewal this tab got and could not store that runs out later survives (and is written by one more commit). After Try again the
      // reset wait stands, in memory and in that write: the memory pass keeps no wait of its own (Sol, code review C3-1).
      if (held && was && held.key === was.key && this.#memoryPass !== null && was.pass === this.#memoryPass && expOf(was.pass) > expOf(held.pass)) {
        const from = op.resetWait ? { ...was, next: held.next } : was;
        held = withPass(held, from);
        void this.#adoptPass(from);
      }
      this.#held = held;
      if ((op.kind === 'operation' && had) || !sameHeld(this.#held, was)) this.#changed();
    }
    try { this.#channel?.postMessage({ kind: 'member' }); } catch { /* the mirror's storage event still tells them */ }
  }

  // ---- IDB mode: operations (spec 2.2, 2.4) ----

  /**
   * What an operation that may write the membership captures when it begins: in plain mode the generation (a number, synchronously); in IDB
   * mode the stored baseline read in a transaction (or the overlay's, while one is held) and this tab's revision; null where this tab takes
   * no key (opening, not ready, unusable here) or the transaction failed. The transaction makes the seed when there is none, so every
   * operation has an epoch: a database cleared and made again while it runs has another seed (Sol, code review C1-6).
   */
  capture(): number | Promise<Capture | null> {
    if (this.#mode === 'plain') return this.generation();
    const db = this.#db;
    if (this.#mode !== 'idb' || !db) return Promise.resolve(null);
    const rev = this.#rev, overlay = this.#overlay, issuer = this.#boundOrigin || issuerOriginOf(this.api());
    return db.tx('readwrite', async kv => ({
      base: { seed: await seedIn(kv), gen: storedMember(await kv.get('member')).gen },
      waiting: (await kv.keys()).filter(key => key.startsWith(PAID_PREFIX)).map(key => key.slice(PAID_PREFIX.length)),
    }), COMMIT_WAIT_MS).then(read => ({ base: overlay ? overlay.base : read.base, rev, waiting: read.waiting, ...(issuer ? { issuer } : {}) }), () => null);
  }
  /** A membership this tab could not store is held (spec 2.4): in force here, the revision moved on. */
  #hold(overlay: Overlay): void {
    this.#overlay = overlay; this.#rev++;
    this.#held = overlay.held; this.#unverified = false;
    this.#changed();
  }
  async #take(cap: Capture, grant: GrantIn, settle: readonly string[], expectedIssuer?: string): Promise<Taken> {
    const apiUrl = this.api(), wantIssuer = expectedIssuer ?? cap.issuer;
    if (!this.#grantAllowed(wantIssuer, apiUrl)) return 'stale';
    const now = this.now(), origin = this.#boundOrigin;
    const held: Held = { key: grant.key, pass: parsePass(grant.pass) ? grant.pass : '', until: grant.until, ended: false, why: '', renews: grant.renews ?? null, skew: skewOf(grant.now, now), next: 0, ...this.#issuerField(origin) };
    this.#bind(held, origin);
    const out = await this.#commit({ kind: 'operation', expect: cap.base, rev: cap.rev, expectedIssuer: wantIssuer ?? origin, change: () => held, settle, grant: held });
    if (out.kind === 'ok') { if (this.#unverified) { this.#unverified = false; this.#changed(); } return 'kept'; }
    if (out.kind === 'stale' || !this.#grantAllowed(wantIssuer)) return 'stale';
    this.#hold({ held, base: cap.base, settle, quota: isQuota(out.kind === 'failed' ? out.error : null) });
    return 'unkept';
  }
  /** Remove: one commit against the baseline (an overlay's, which it drops; if that fails too, the overlay holds "none"). */
  async #remove(): Promise<Taken> {
    const cap = this.#overlay ? { base: this.#overlay.base, rev: this.#rev, waiting: [] } : await this.capture();
    if (cap === null || typeof cap === 'number') return 'refused';
    const out = await this.#commit({ kind: 'operation', expect: cap.base, rev: cap.rev, change: () => null, settle: [] });
    if (out.kind === 'ok') { if (this.#unverified) { this.#unverified = false; this.#changed(); } return 'kept'; }
    if (out.kind === 'stale') return 'stale';
    this.#hold({ held: null, base: cap.base, settle: [], quota: isQuota(out.kind === 'failed' ? out.error : null) });
    return 'unkept';
  }
  /**
   * Try again for a membership this tab could not store: the overlay committed again against its own baseline, with its settlement, and no
   * request to the server. Stored: the overlay goes. Stale (another tab changed the membership since): the overlay goes and the stored one is
   * in force. Failed again: it stays.
   */
  async keepAgain(): Promise<Taken> {
    // Plain mode: a Patreon login's membership held unsaved is written again, as a new key, while nothing else was stored since (Sol r3,
    // P2-2); another tab's key meanwhile stands instead.
    if (this.#mode === 'plain' && this.#unsaved !== null) {
      if (this.#plainBlocked()) return 'refused';
      this.reload();
      if (this.#unsaved === null) return 'stale';
      const stored = this.#write();
      this.#changed();
      return stored ? 'kept' : 'unkept';
    }
    const overlay = this.#overlay;
    if (!overlay) return 'stale';
    if (this.#mode !== 'idb') return 'refused';
    // The overlay as it is when the commit runs (its renewal may have replaced its pass meanwhile, through the same queue).
    const out = await this.#commit({ kind: 'operation', expect: overlay.base, rev: this.#rev, change: () => (this.#overlay ?? overlay).held, settle: overlay.settle });
    if (out.kind === 'ok') return 'kept';
    if (out.kind === 'stale') return 'stale';
    if (this.#overlay === overlay) { this.#overlay = { ...overlay, quota: isQuota(out.kind === 'failed' ? out.error : null) }; this.#changed(); }
    return 'unkept';
  }

  // ---- The renewal outside plain mode ----

  /** Whether a renewal's writes go to the database: in IDB mode with no overlay (the overlay's key renews in memory only). */
  #stores(): boolean { return this.#mode === 'idb' && !this.#overlay; }
  /** A renewal's result kept in memory only (the overlay's key, a tab without its database, or a commit that failed). */
  #memory(held: Held): void {
    const was = this.#held;
    if (this.#overlay && this.#overlay.held?.key === held.key) this.#overlay = { ...this.#overlay, held };
    this.#held = held;
    if (!sameHeld(held, was)) this.#changed();
  }
  /**
   * The renewal in IDB mode, not ready, unusable here, or opening after its first wait. In IDB mode the wait is reserved inside a transaction
   * (one renewal a minute across tabs, as the stored wait did before) and the result is one commit that checks the key; elsewhere (and when
   * a commit fails) it is kept in memory only: no baseline, no overlay, no write (spec 2.4).
   *
   * THE EXCEPTION (Sol, code review C1-7): a tab whose reservation write fails (a full storage) still sends, on its own wait in memory, so
   * Plus does not go off because the browser will not write. Such a tab sends at most one renewal a minute by itself, beside the one a minute
   * the storing tabs share; it does not coordinate with them (tests/app-plus-db.test.mts pins the bound).
   */
  async #renewHere(): Promise<void> {
    const apiUrl = this.api(), held = this.#activeHeld(apiUrl), now = this.now();
    if (!held || this.#renewing === held.key || (now < held.next && held.next - now <= LONG_RETRY_MS)) return;
    if (expOf(held.pass) - (now + held.skew) >= RENEW_BEFORE_MS) return;
    const key = held.key, sent = held.pass, stores = this.#stores();
    this.#renewing = key;
    try {
      if (stores) {
        const reserved = await this.#commit({ kind: 'renewal', expect: null, rev: null, settle: [],
          change: cur => cur?.key === key && !(now < cur.next && cur.next - now <= LONG_RETRY_MS) && expOf(cur.pass) - (now + cur.skew) < RENEW_BEFORE_MS ? { ...cur, next: now + RETRY_MS } : NOCHANGE });
        // Another tab renews it or renewed it, or the key changed: nothing is asked here.
        if (reserved.kind === 'stale') return;
        if (reserved.kind === 'failed') this.#memory({ ...held, next: now + RETRY_MS });
      } else this.#memory({ ...held, next: now + RETRY_MS });
      let answer: Awaited<ReturnType<Post>>;
      try { answer = await this.post(`${apiUrl}/pass/renew`, { key }); } catch { if (this.#held?.key === key) this.#verified(true); return; }
      const at = this.now();
      // One step of the queue: stored where this tab stores, else applied in memory at the queue's head (an overlay's key: never beside its
      // Try again).
      let unverified = false;
      const out = await this.#commit({ kind: 'renewal', expect: null, rev: null, settle: [], local: true, change: cur => { const r = renewed(cur, key, sent, answer, at); if (!r) return NOCHANGE; this.#bind(r.held, apiUrl); unverified = r.unverified; return r.held; } });
      if (out.kind === 'ok' || out.kind === 'local') { this.#verified(unverified, upstreamOf(answer)); return; }
      if (out.kind === 'stale') return;
      const r = renewed(this.#activeHeld(apiUrl), key, sent, answer, at);
      if (r) {
        this.#bind(r.held, apiUrl);
        // A pass the server gave and this tab could not store: kept, and applied to the store when it opens (or the next commit runs).
        this.#memoryPass = r.held.pass !== '' && r.held.pass !== sent ? r.held.pass : r.held.pass === '' ? null : this.#memoryPass;
        this.#memory(r.held); this.#verified(r.unverified, upstreamOf(answer));
      }
    } finally { if (this.#renewing === key) this.#renewing = null; }
  }
  /** "Try again" outside plain mode: the stored wait cleared for the key held (never another tab's), then a renewal. */
  async #retryHere(): Promise<void> {
    const held = this.#held;
    if (!held || this.#renewing === held.key) return;
    if (this.#stores()) {
      // The tab's own wait goes too (Sol, code review C1-4): not merged back from memory.
      const out = await this.#commit({ kind: 'renewal', expect: null, rev: null, settle: [], resetWait: true, change: cur => cur?.key === held.key ? { ...cur, next: 0 } : NOCHANGE });
      if (out.kind === 'stale') return;
      if (out.kind === 'failed') this.#memory({ ...held, next: 0 });
    } else this.#memory({ ...held, next: 0 });
    if (this.#unverified) { this.#unverified = false; this.#changed(); }
    this.renew();
  }
  /** A pass the server refused, outside plain mode: dropped (stored when it can be), then a renewal. */
  async #refusedHere(pass?: string | null): Promise<void> {
    const held = this.#held;
    if (!held || held.pass === '' || (pass != null && pass !== held.pass)) return;
    if (this.#stores()) {
      const out = await this.#commit({ kind: 'renewal', expect: null, rev: null, settle: [], change: cur => cur && cur.key === held.key && cur.pass !== '' && (pass == null || pass === cur.pass) ? { ...cur, pass: '' } : NOCHANGE });
      if (out.kind === 'stale') return;
      if (out.kind === 'failed') this.#memory({ ...held, pass: '' });
    } else this.#memory({ ...held, pass: '' });
    this.renew();
  }
}

const channels = new Map<string, (PlusChannel & Pick<BroadcastChannel, 'addEventListener'>) | null>();
/** The channel tabs under the same issuer scope tell each other on (isolated per loopback `?plus=` origin), or null where unavailable. */
export function plusChannel(apiUrl: string = plusApi()): (PlusChannel & Pick<BroadcastChannel, 'addEventListener'>) | null {
  const name = plusStorageName('lmf.plus', apiUrl);
  if (!channels.has(name)) {
    try { channels.set(name, typeof BroadcastChannel === 'function' ? new BroadcastChannel(name) : null); } catch { channels.set(name, null); }
  }
  return channels.get(name) ?? null;
}

const sharedByScope = new Map<string, Plus>();
/**
 * The page's one membership for the active issuer scope (loopback `?plus=` origins are isolated from the first-party
 * `lmf.plus` / `lmf-plus` store so a local stand-in never receives a stored first-party key or pass).
 */
export function plus(): Plus {
  const apiUrl = plusApi(), storeKey = plusStorageName(PLUS_STORE, apiUrl);
  const existing = sharedByScope.get(storeKey);
  if (existing) { existing.resumeDeferredMigration(); return existing; }
  const db = plusDbIfAny(apiUrl), told = db ? plusChannel(apiUrl) : null;
  const instance = new Plus(kept(), webPost, Date.now, () => plusApi(), { db, channel: told });
  sharedByScope.set(storeKey, instance);
  told?.addEventListener('message', () => { instance.heard(); });
  if (typeof addEventListener === 'function') {
    addEventListener('storage', event => { if (event.key === storeKey || event.key === null) instance.mirrorChanged(event.key === storeKey ? event.newValue : undefined); });
    // A tab shown again after a long while may hold a pass that ran out meanwhile; one left open sees its pass run out without a word.
    if (typeof document !== 'undefined') document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible') { instance.reload(); instance.tick(); } });
    if (typeof setInterval === 'function') setInterval(() => { instance.tick(); }, 60_000);
  }
  return instance;
}

/**
 * The level of the pass in force in this browser now (`entOf`), 0 without a good pass. Under the tiers a key whose pass carries no level (a
 * gift key) opens nothing: Plus is a level of 10 or more (`PLUS_ENT`).
 */
export function plusEnt(now?: number, member: Pick<Plus, 'pass'> = plus()): number { return entOf(member.pass(now)); }
