/**
 * The liquidation levels' history (hlm-levels `history.rs`, 2026-11-05): every snapshot HyperTracker made of Hyperliquid's BTC positions,
 * reduced to the long and the short dollars at each distance from that snapshot's own mark in fixed buckets, read a UTC day at a time for
 * the Depth pane's Liquidations view. A snapshot comes about every 29 minutes and describes positions some 35 minutes older than it; a row
 * is placed at the moment the service fetched it (`fetchedAt`), when the page could first have shown it.
 *
 * Plus (2026-11-17) adds three families of files beside the free one, read the same way: the same days of HyperTracker's profitable
 * traders, the stop and take-profit orders' days (only snapshots an order file was read with have a row, about one of two), and
 * for views wider than `MAX_DAYS` days one file a family holding a row per four hours over the whole history (the rollups). A view of
 * liquidations and stops ("both") joins a family's row to the orders' by the snapshot (`createdAt`), so it has a row only where the
 * snapshot has both; where the profitable traders' orders are not on the server (a 404 or a 503), their liquidations are drawn alone and
 * that is said (`ordersAbsent`), as the live column does.
 *
 * What it says is where the money would be liquidated (or the orders would trigger), as the positions stood: not what happened, and not
 * where price will go.
 */
import { DUE_EVERY_MS, MAX_LEAD_MS, ON_TIME_MS, clockSetBack, nextAskAt, placeSnapshot } from './liq-schedule.ts';
import { liqLevelsUrl, plusUrls, type LiqGroup } from './liq-url.ts';
import { FREE_VIEW, curveOf, ordersFamilyOf, ordersShown, takesBeside, viewKey, type LiqView } from './liq-view.ts';
import { dataLink, isTrustedPlusTarget, markUnauthenticated, wasUnauthenticated, withLink } from './plus/link.ts';
import { plusApi } from './plus/config.ts';
import { readIndex, readHistRows, cumulate, addParts, subtractRows, readRollup, type LiqIndex, type LiqRow, type HistPart, type HistRow, type LiqFamily } from './liq-rows.ts';
export { readIndex, readHistRows, cumulate, addParts, subtractParts, subtractRows, readDay, readRollup, bandIndex, bandOnEdge, type LiqIndex, type LiqRow, type HistPart, type HistRow, type LiqFamily } from './liq-rows.ts';

/**
 * Who may read which days (Plus, `plus/config.ts`): the days from `freeFrom` on are everyone's; an older one is asked for only with a
 * pass, which the server checks. `refused` is told when the server would not take the pass it was sent. The Plus families (groups, orders,
 * rollups) are paid whatever the day: asked for only with a pass.
 */
export interface LiqAccess {
  freeFrom(now: number): number; pass(now: number): string | null; refused(pass: string): void;
  /**
   * Whether Plus is on sale (absent: it is). While it is not, the page closes no day by itself and asks for every one (a member's with the
   * pass all the same); only the gate's refusal closes a day, and the days before it.
   */
  onSale?(): boolean;
  /**
   * Whether every family's days from `freeFrom` on are everyone's (absent: they are not, and the Plus families are asked for only with a
   * pass). Under the tiers (Addendum A, 2026-12-02) only what is older is Plus: without a pass a Plus family's free days are asked for as the
   * free family's are, its older ones closed with them.
   */
  windowed?(): boolean;
}
/** Everything open: a service with no paid part (and the tests of what does not depend on one). */
const OPEN: LiqAccess = { freeFrom: () => -Infinity, pass: () => null, refused: () => {} };
/**
 * What the gate says when it refuses a Plus file (HTTP 403 with `{"error":"plus_required"}`), as the reader throws it. Any other 403 (a
 * firewall's, a rate limit's) is a failed read like the rest: it says nothing about Plus.
 */
export const LIQ_REFUSED = 'plus_required';

/** An answer of the levels service or its gate: its status, its body (JSON, or null), and how long it asked to wait (`Retry-After`, s). */
export interface LiqAnswer { status: number; body: unknown; retryAfter?: number }
/**
 * A read that gives the answer whatever its status (a failure to reach the server, or to receive the whole body, rejects): the address, and
 * the pass to send with it.
 */
export type LiqFetch = (url: string, pass?: string | null) => Promise<LiqAnswer>;
/** A read of the levels service or its gate is given up after this long (a rollup is the largest file, a few MB). */
const READ_TIMEOUT_MS = 30_000;
export const webFetch: LiqFetch = async (url, pass) => {
  const stripped = !!pass && !isTrustedPlusTarget(url, plusApi(), pass);
  const auth = pass && !stripped ? pass : null;
  const answer = await fetch(url, { cache: 'no-cache', signal: AbortSignal.timeout(READ_TIMEOUT_MS), ...(auth ? { headers: { authorization: `Bearer ${auth}` } } : {}) });
  const wait = retryAfterSeconds(answer.headers.get('retry-after'), Date.now());
  // The body is taken whole before it is read as JSON: a connection lost or given up while a file comes rejects, as no answer at all, never a
  // file with nothing in it (the data link then reads the file the old way, and a day is not held as empty). An answer that is not a file (an
  // error, a wait) keeps its status and its wait however its body ends (Sol, review round 2: a 503's Retry-After was lost with its body).
  let text: string | null;
  try { text = await answer.text(); } catch (error) { if (answer.ok) throw error; text = null; }
  let body: unknown = null;
  if (text !== null) try { body = JSON.parse(text); } catch { /* a body that is not JSON (a 503's plain text) says nothing more than its status */ }
  const result: LiqAnswer = { status: answer.status, body, ...(wait !== undefined ? { retryAfter: wait } : {}) };
  return stripped && isRefusal(result) ? markUnauthenticated(result) : result;
};
/**
 * A `Retry-After` header as seconds from `now` (RFC 9110): delta-seconds, digits alone, or an HTTP date (IMF-fixdate, or the obsolete asctime
 * form, GMT), a date already past being 0. Anything else (`0x10`, `1e3`, `10.5`, words, none) is undefined, so the caller's own wait applies;
 * so is the obsolete RFC 850 form, whose two-digit year names no century (HTTP takes the one within 50 years of now, `Date.parse` a fixed
 * pivot). The callers keep a wait said within their bounds. One reader for the live files, the days and the rollups (Sol, review 2026-11-19,
 * round 3: an HTTP date was read as none and fell back to five minutes, `0x10` as sixteen seconds; round 4: `06-Nov-50` as 1950).
 */
export function retryAfterSeconds(header: string | null | undefined, now: number): number | undefined {
  const text = header?.trim();
  if (!text) return undefined;
  if (/^\d+$/.test(text)) return Number(text);
  const at = HTTP_DATE.test(text) ? Date.parse(text) : ASCTIME.test(text) ? Date.parse(`${text} GMT`) : NaN;
  return Number.isFinite(at) ? Math.max(0, (at - now) / 1_000) : undefined;
}
const WEEKDAY = '(?:Mon|Tue|Wed|Thu|Fri|Sat|Sun)', MONTH = '(?:Jan|Feb|Mar|Apr|May|Jun|Jul|Aug|Sep|Oct|Nov|Dec)', TIME = '\\d{2}:\\d{2}:\\d{2}';
/** IMF-fixdate (`Sun, 06 Nov 1994 08:49:37 GMT`). */
const HTTP_DATE = new RegExp(`^${WEEKDAY}, \\d{2} ${MONTH} \\d{4} ${TIME} GMT$`);
/** The obsolete asctime form (`Sun Nov  6 08:49:37 1994`), which carries no zone and is GMT. */
const ASCTIME = new RegExp(`^${WEEKDAY} ${MONTH} [ \\d]\\d ${TIME} \\d{4}$`);
/** Whether an answer is the gate's refusal of a Plus file: a 403 whose body is `{"error":"plus_required"}`. */
export const isRefusal = (answer: LiqAnswer): boolean =>
  answer.status === 403 && !!answer.body && typeof answer.body === 'object' && (answer.body as { error?: unknown }).error === LIQ_REFUSED;

let linked: LiqFetch | null = null;
/**
 * The page's own reads of the levels service and its gate: `webFetch`, except that a member's Plus files go through the tab's data link where
 * they can (`plus/link.ts`: no pass sent, one copy at the edge for every member), else the old way with the pass. Made at its first use.
 */
export const linkedWebFetch: LiqFetch = (url, pass) => (linked ??= withLink(webFetch, dataLink(), { refusal: isRefusal }))(url, pass);

/**
 * Whether a failed read was answered for that file by the server: a 4xx other than the gate's refusal and a rate limit (a day the service
 * has no file for). The pass then got through, and the file is not asked again for a while. A 5xx, a 429 or no answer says nothing of the
 * file.
 */
const answeredMissing = (error: unknown): boolean => {
  const status = statusOf(error);
  return status >= 400 && status < 500 && status !== 429;
};

/** The status a failed read was answered with, or 0 (no answer, or the gate's refusal). */
function statusOf(error: unknown): number { return error instanceof Error && /^\d{3}$/.test(error.message) ? Number(error.message) : 0; }

/** A read: the address, and the pass to send with it when the file is a Plus one. It throws `LIQ_REFUSED` for the gate's refusal, else the status (with `retryAfter` where the server said one). */
export type LiqGet = (url: string, pass?: string | null) => Promise<unknown>;
const webRead: LiqGet = async (url, pass) => {
  const answer = await linkedWebFetch(url, pass);
  if (answer.status >= 200 && answer.status < 300) return answer.body;
  const refused = isRefusal(answer);
  const error = Object.assign(new Error(refused ? LIQ_REFUSED : String(answer.status)), answer.retryAfter !== undefined ? { retryAfter: answer.retryAfter } : {});
  throw refused && (!pass || wasUnauthenticated(answer)) ? markUnauthenticated(error) : error;
};

const DAY_MS_ = 86_400_000;
export const DAY_MS = DAY_MS_;
/** How often the index (what the service holds) is asked again; a day still being written is asked when its next snapshot can be there (`liq-schedule.ts`). */
const INDEX_EVERY_MS = 5 * 60_000;
/** How often a rollup (a row per four hours, one file for the whole history) is asked again. */
const ROLLUP_EVERY_MS = 30 * 60_000;
/** A failed read waits this long before it is asked again. */
const RETRY_MS = 60_000;
/** A 503's `Retry-After` is kept within these bounds. */
const WAIT_MIN_MS = 30_000, WAIT_MAX_MS = 15 * 60_000;
/**
 * A free day the gate refused (the page's clock and the server's disagree about which days are free) closes the days up to it for this
 * long, then is asked again; and only a day within this much of the page's own boundary is believed: a clock is off by hours or a day,
 * so a refusal of a day far inside the free week is the server's fault, not a boundary.
 */
const REFUSAL_HOLDS_MS = 10 * 60_000, REFUSAL_REACH_MS = 2 * DAY_MS_;
/**
 * The profitable traders' orders' files (their days and their rollup) answered 404 (not on the server yet) or 503 (not there yet): not
 * available yet, as the live file is (`LiqLevelsSource.ordersAbsent`), and asked again when the server says (`Retry-After`, within the bounds
 * above), else in five minutes (Sol, review 2026-11-19, round 2: a 404 waited ten minutes over a Retry-After of five, a 503 a minute, and
 * neither was said).
 */
const ABSENT_WAIT_MS = 5 * 60_000;
const absentAnswer = (family: LiqFamily, error: unknown): boolean => family === 'orderGroups' && (statusOf(error) === 404 || statusOf(error) === 503);
const absentUntil = (error: unknown, now: number): number => {
  const wait = (error as { retryAfter?: unknown } | null)?.retryAfter;
  return now + (typeof wait === 'number' && wait >= 0 ? Math.min(WAIT_MAX_MS, Math.max(WAIT_MIN_MS, wait * 1_000)) : ABSENT_WAIT_MS);
};
/** What a day or a rollup not on the server holds: no rows (one array, so the memos keep what they made of it). */
const NONE: HistRow[] = [];
/** At most this many days are held: a view wider than that shows the newest of them, or (with Plus) reads the rollups. */
export const MAX_DAYS = 120;
/** How long a snapshot stands for when no later one comes: about three of their periods (one comes every ~29 minutes); after that, a gap. */
export const LIQ_HOLD_MS = 90 * 60_000;

/** The history's two addresses beside the levels file's (`…/liquidations.json`), or null when there is no levels service. */
export function historyUrls(levelsUrl: string): { index: string; day: (day: string) => string } | null {
  const normalized = levelsUrl.replace(/\/+$/, '');
  if (!/\/liquidations\.json$/.test(normalized)) return null;
  const base = normalized.replace(/\/liquidations\.json$/, '/liquidation-history');
  return { index: `${base}.json`, day: (day: string) => `${base}/${day}.json` };
}

/** A UTC day as the service names it (YYYY-MM-DD). */
export const dayText = (ms: number): string => new Date(ms).toISOString().slice(0, 10);

/** The families a group's liquidations come from: everyone's, the profitable traders', or both for the −PnL traders (`subtractRows`), everyone's first. */
export function liqFamiliesOf(group: LiqGroup): LiqFamily[] {
  switch (group) {
    case 'all': return ['free'];
    case 'profitable': return ['groups'];
    case 'losing': return ['free', 'groups'];
  }
}
/** The same for a group's stops and take profits. */
export function orderFamiliesOf(group: LiqGroup): LiqFamily[] {
  switch (group) {
    case 'all': return ['orders'];
    case 'profitable': return ['orderGroups'];
    case 'losing': return ['orders', 'orderGroups'];
  }
}
/** A group's rows of one kind from everyone's and the profitable traders' lists: one of them, or the −PnL traders' made from both. */
function groupRows(group: LiqGroup, all: readonly HistRow[] | undefined, profitable: readonly HistRow[] | undefined): readonly HistRow[] {
  switch (group) {
    case 'all': return all ?? [];
    case 'profitable': return profitable ?? [];
    case 'losing': return subtractRows(all ?? [], profitable ?? []);
  }
}

/**
 * The families a view reads, the first being the one its levels come from: its liquidations' (all positions or groups; both for the −PnL
 * traders), and the orders' for stops and take profits.
 */
export function familiesFor(view: LiqView): LiqFamily[] {
  const out: LiqFamily[] = [];
  if (view.liq) out.push(...liqFamiliesOf(view.group));
  // The profitable traders' orders come from their own family, never everyone's under their name; the −PnL traders' from both.
  if (ordersShown(view)) out.push(...orderFamiliesOf(view.group));
  return out;
}

/**
 * What the Depth pane draws for a view over a stretch of time: the rows of its levels in force over it (every row fetched in it, and the last
 * one before it), the take profits' rows where the view shows them, the buckets they are in, how long a row stands without a later one, and
 * whether they come from the rollups (`wide`).
 */
export interface HistSeries {
  rows: LiqRow[]; takes: LiqRow[] | null; edges: readonly number[] | null; holdMs: number; wide: boolean;
  /** Whether the profitable traders' orders the view shows are not on the server for some of the stretch (`ordersAbsent`): said, never borrowed. */
  ordersAbsent: boolean;
}

/** What `series` will say of a view's buckets without its rows (`shape`), and which rollup the view needs could not be read (`failed`, else null). */
export interface HistShape { edges: readonly number[] | null; holdMs: number; wide: boolean; failed: LiqFamily | null }

/**
 * A day held, of a family. `absent`: the profitable traders' orders' file answered 404 (not on the server yet) or 503 (not there yet), so
 * nothing of it is drawn and that is said (`ordersAbsent`) until a file comes.
 */
interface DayEntry { rows: HistRow[]; at: number; busy: boolean; failed: number; wait: number; newest: number; created: number; lead: number; due: number; missing?: boolean; absent?: boolean }
/** A rollup held. `unreadable`: no read has given a file of it that could be used yet (refused whole, or failed); it is asked again meanwhile. */
interface RollupEntry { edges: readonly number[]; hours: number; rows: HistRow[]; at: number; busy: boolean; failed: number; wait: number; absent?: boolean; unreadable?: boolean }

/**
 * Whether two rollups can be read together: the same blocks and the same buckets (the −PnL traders' are one less the other, bucket by bucket;
 * Liq + stops adds two). One writer makes them all on one grid; a file on another is not put beside them.
 */
const sameGrid = (a: Pick<RollupEntry, 'edges' | 'hours'>, b: Pick<RollupEntry, 'edges' | 'hours'>): boolean =>
  a.hours === b.hours && a.edges.length === b.edges.length && a.edges.every((v, i) => v === b.edges[i]);
/**
 * The order families a view goes without while the profitable traders' orders' rollup is not on the server: theirs, and for the −PnL traders
 * everyone's too, which nothing can be made of without theirs (review: a failed read of everyone's blanked their liquidations in Liq + stops).
 */
const skippedWhenAbsent = (view: LiqView, family: LiqFamily): boolean => family === 'orderGroups' || (view.group === 'losing' && family === 'orders');
/**
 * The families in the order their files are asked for: the profitable traders' orders first, so that the one file a pass's first probe reads
 * can tell they are not on the server (their absence decides what a −PnL view draws; Sol r2: everyone's file failing was probed again and
 * again, and theirs never asked).
 */
const probeFirst = (families: readonly LiqFamily[]): LiqFamily[] => [...families.filter(f => f === 'orderGroups'), ...families.filter(f => f !== 'orderGroups')];
/**
 * A file with a pass to be asked for (`LiqHistory.#askPaid`): its day (each rollup's counts as the newest), which file it is to the probe
 * (`key`: a family's days, or its rollup, apart: a failed day leaves the rollup to be tried), and how to ask it (`probe`: the probe's number, 0
 * when it is not one).
 */
interface PaidAsk { day: number; key: string; go: (probe: number) => void }
/** How long a file a view asked for in probe mode counts as wanted (`LiqHistory.#wanted`): two of the probe's minutes. */
const WANTED_MS = 2 * RETRY_MS;

/** The rows in force over [t0, t1] of rows ordered by fetch time: every row fetched in it, and the last one before it. */
function inForce<T extends { fetchedAt: number }>(all: readonly T[], t0: number, t1: number): T[] {
  let from = 0;
  while (from + 1 < all.length && all[from + 1]!.fetchedAt <= t0) from++;
  let to = all.length;
  while (to > 0 && all[to - 1]!.fetchedAt > t1) to--;
  return all.slice(from, Math.max(from, to));
}

/**
 * The history as the page holds it: the index, and the days the view has asked for, each read once (the day still being written again when
 * its next snapshot can be there: `due`, from when its newest row was created, `created`, on the page's clock), per family; and the rollups
 * a wide view with Plus reads. Kept here so the pane only says which stretch of time it shows and what it shows, and draws what has come.
 */
export class LiqHistory {
  #index: LiqIndex | null = null;
  #indexAt = 0; #indexBusy = false; #indexFailed = 0;
  /** The page's clock when last read, to see it set back. */
  #lastNow = -Infinity;
  /** Counts the clock's steps back: an answer to a read made before one carries the old clock's times and is dropped (it is read again). */
  #steps = 0;
  /** The days held, by family and day (`free|<ms>`). */
  #days = new Map<string, DayEntry>();
  #rollups = new Map<LiqFamily, RollupEntry>();
  /** The rows of a view worked out from the parts held, kept while the parts they came from are the same (`#memo`). */
  #cum = new Map<string, { deps: readonly unknown[]; rows: LiqRow[] }>();
  /**
   * The views asked for in the last minute (by key, when), so the rows kept are sized for every pane that reads this history: a second Depth
   * pane shows another view (depth-copies.ts), and a cap sized for one would be passed, and the rows cleared, on every frame.
   */
  #views = new Map<string, number>();
  /** Whether the last `ensure` read the rollups (a view wider than `MAX_DAYS` days, with Plus). */
  #wide = false;
  /**
   * Days before this were refused without a pass by the gate: closed like the rest (on sale: where the page's clock called them free, a
   * clock that is off; not on sale: the only days the page closes).
   */
  #refusedBefore = -Infinity;
  /** When that was last learned: it holds for a while (`REFUSAL_HOLDS_MS`), then the newest refused day is asked again, the days staying closed meanwhile. */
  #refusedAt = -Infinity;
  /**
   * Whether files with a pass may be asked for (the gate may refuse every pass, even fresh ones: each grant would then re-ask every paid day
   * at once). After the pass changed, and at the start, one paid file goes first (`probe`), the newest; only when it is answered are the
   * rest asked (`open`). `probing`: that one is on its way. A failed one waits `#probeWait`.
   */
  #paid: 'probe' | 'probing' | 'open' = 'probe';
  #probeWait = -Infinity;
  /**
   * The probe on its way: its number and the file it asked for. A reset (the pass changed, the clock stepped back) retires it, and its answer
   * then changes nothing (Sol r4: a late failure of the old probe closed what the new one had opened, a late success opened it early).
   */
  #probeOf: { token: number; key: string } | null = null;
  #probes = 0;
  /** The files (`PaidAsk.key`) whose probe failed since the last answered one: the next probe asks another (`#askPaid`). */
  #probeMissed = new Set<string>();
  /**
   * When each file was last due for a view in probe mode: a view whose files have all failed waits while another view wants one that has not
   * (Sol r4: a second Depth pane's healthy history was never asked, the first pane's broken file probed every minute).
   */
  #wanted = new Map<string, number>();
  /** Goes up at each reset: a failed read asked before one leaves no retry time of the old pass or clock behind. */
  #resets = 0;
  /** The page's clock minus HyperTracker's, once a snapshot was seen appear (`placeSnapshot`). */
  #offset: number | null = null;
  /** Goes up whenever something new has come. */
  version = 0;
  constructor(private get: LiqGet = webRead, private access: LiqAccess = OPEN) {}
  get index(): LiqIndex | null { return this.#index; }

  /** Whether Plus is on sale: while it is not, the page closes nothing by itself, only what the gate refused. */
  #onSale(): boolean { return this.access.onSale?.() ?? true; }
  /** Whether every family's free days are everyone's (the tiers: `LiqAccess.windowed`). */
  #windowed(): boolean { return this.access.windowed?.() ?? false; }
  /** Whether the hold of the gate's last refusal is over (or the clock went back past it): the newest refused day is asked again. */
  #holdOver(now: number): boolean { return this.#refusedBefore > -Infinity && (now - this.#refusedAt > REFUSAL_HOLDS_MS || now < this.#refusedAt); }

  /**
   * Up to when the history is closed to this visitor, or null when all of it is open (a pass is held, or the service has no paid part):
   * the pane draws nothing before it and says why. On sale that is the page's own rule, or later where the gate refused a day the page called
   * free; not on sale only what the gate refused. Only the free family has a free part (under the tiers every family has: `windowed`): a Plus
   * view is otherwise drawn only with a pass.
   */
  closedBefore(now: number): number | null {
    if (this.access.pass(now) !== null) return null;
    const at = this.#onSale() ? Math.max(this.access.freeFrom(now), this.#refusedBefore) : this.#refusedBefore;
    return Number.isFinite(at) ? at : null;
  }
  /**
   * Who may read what changed (a pass came or went): what is held stays, and the days now open are asked for as the view needs them, the
   * newest paid one first (`#paid`): a day that was refused a moment ago does not wait out a failed read's minute. What the gate refused
   * although the page called it free stays known (it is about the two clocks, not about the pass): such a day is then asked for with the pass.
   */
  accessChanged(): void {
    for (const entry of this.#days.values()) { entry.failed = -Infinity; entry.wait = -Infinity; }
    for (const entry of this.#rollups.values()) { entry.failed = -Infinity; entry.wait = -Infinity; }
    this.#paid = 'probe'; this.#probeWait = -Infinity; this.#probeMissed.clear(); this.#wanted.clear(); this.#probeOf = null; this.#resets++;
    this.version++;
  }
  /**
   * The probe numbered `token` was answered (all files may follow), or not (the next waits a minute, and asks another file); a probe retired
   * since, or a file that was not one (0), changes nothing.
   */
  #probed(token: number, ok: boolean, now: number): void {
    const probe = this.#probeOf;
    if (!token || probe?.token !== token) return;
    this.#probeOf = null;
    if (ok) { this.#probeMissed.clear(); if (this.#paid !== 'open') { this.#paid = 'open'; this.version++; } return; }
    this.#probeMissed.add(probe.key);
    this.#paid = 'probe'; this.#probeWait = now + RETRY_MS;
  }

  /**
   * Ask for what [t0, t1] needs for `view` (the effective one: the free view without Plus) that is not held (or is due again); `changed` is
   * called when an answer lands. Times are kept as of `now`, when they were asked. With a pass, a view wider than `MAX_DAYS` days reads the
   * rollups instead of the days.
   */
  ensure(t0: number, t1: number, now: number, changed: () => void, view: LiqView = FREE_VIEW): void {
    const levelsUrl = liqLevelsUrl(), urls = historyUrls(levelsUrl); if (!urls) return;
    const plusAt = plusUrls(levelsUrl);
    // The page's clock went back since it was last read: what the old clock placed and planned is no good (`clockSetBack`), the index's and
    // the failed reads' waits included.
    if (clockSetBack(this.#lastNow, now)) {
      // Every day is read once more: a day the old clock (ahead) counted as read after it ended may not have been, and no read times of the old
      // clock may bracket a snapshot.
      this.#offset = null; this.#indexAt = -Infinity; this.#indexFailed = -Infinity; this.#steps++; this.#probeWait = -Infinity;
      // The probe on its way is retired: a new one may go at once, and the old one's answer, timed on the old clock, changes nothing (Sol r4).
      this.#resets++; this.#probeOf = null; this.#wanted.clear(); if (this.#paid === 'probing') this.#paid = 'probe';
      for (const entry of this.#days.values()) { entry.created = now; entry.lead = MAX_LEAD_MS; entry.due = now; entry.failed = -Infinity; entry.wait = -Infinity; entry.at = -Infinity; }
      for (const entry of this.#rollups.values()) { entry.at = -Infinity; entry.failed = -Infinity; entry.wait = -Infinity; }
    }
    this.#lastNow = now;
    const families = familiesFor(view), pass = this.access.pass(now);
    this.#views.set(viewKey(view), now);
    for (const [key, at] of this.#views) if (now - at > 60_000 || at > now) this.#views.delete(key);
    this.#views.set(viewKey(view), now);
    // Nothing paid is asked for without a pass: a Plus view without one is not drawn (the page shows the free view then).
    const wide = pass !== null && !!plusAt && t1 - t0 > MAX_DAYS * DAY_MS;
    if (wide !== this.#wide) { this.#wide = wide; this.version++; }
    // Files with a pass: every one once the first after a change was answered, else the newest alone (`#paid`).
    const asks: PaidAsk[] = [];
    if (wide) {
      for (const family of probeFirst(families)) if (this.#rollupDue(family, now)) asks.push({ day: Infinity, key: `rollup:${family}`, go: probe => this.#ensureRollup(family, plusAt!.rollup[family === 'orders' ? 'triggers' : family === 'orderGroups' ? 'triggersGroups' : family], pass!, now, changed, probe) });
      this.#askPaid(asks, now);
      return;
    }
    if (!this.#indexBusy && now - this.#indexFailed > RETRY_MS && (!this.#index || now - this.#indexAt > INDEX_EVERY_MS)) {
      this.#indexBusy = true;
      const steps = this.#steps;
      this.get(urls.index).then(raw => {
        const index = readIndex(raw);
        if (index) { if (this.#index && this.#index.edges.length !== index.edges.length) { this.#days.clear(); this.#cum.clear(); } this.#index = index; if (steps === this.#steps) this.#indexAt = now; this.version++; changed(); }
        else if (steps === this.#steps) this.#indexFailed = now;
      }, () => { if (steps === this.#steps) this.#indexFailed = now; }).finally(() => { this.#indexBusy = false; });
    }
    const index = this.#index; if (!index || index.first === null || index.last === null) return;
    const lastDay = Math.floor(Math.min(t1, Math.max(index.last, now)) / DAY_MS) * DAY_MS;
    // The day before the view as well: the row in force at its left edge may have come the evening before.
    const firstDay = Math.max(Math.floor(index.first / DAY_MS) * DAY_MS, Math.floor(t0 / DAY_MS) * DAY_MS - DAY_MS, lastDay - (MAX_DAYS - 1) * DAY_MS);
    // The server's rule as the page knows it (sale or no sale: it decides what is sent with a pass), and what the gate refused.
    const real = this.access.freeFrom(now), onSale = this.#onSale();
    if (onSale && this.#refusedBefore > -Infinity && this.#refusedBefore <= real) this.#refusedBefore = -Infinity;
    const refused = this.#refusedBefore, recheck = this.#holdOver(now) ? refused - DAY_MS : NaN;
    // Not on sale and without a pass, the days before the boundary that the gate has not refused are asked newest first, and the older ones
    // only once it was served: a gate that refuses them meets one request, not a view's worth of them.
    const lead = Math.min(lastDay, Math.floor((real - 1) / DAY_MS) * DAY_MS);
    const leadEntry = this.#days.get(`free|${lead}`);
    const waitLead = !onSale && pass === null && lead >= firstDay && lead >= refused && !((leadEntry?.at ?? -Infinity) > -Infinity || leadEntry?.missing === true);
    // Under the tiers a Plus family's free days are everyone's (`windowed`): asked for without a pass, the older ones closed as the free family's.
    const windowed = this.#windowed();
    for (const family of probeFirst(families)) {
      if (family !== 'free' && (!plusAt || (pass === null && !windowed))) continue;
      const dayUrl = family === 'free' ? urls.day : family === 'groups' ? plusAt!.groupsDay : family === 'orderGroups' ? plusAt!.triggersGroupsDay : plusAt!.triggersDay;
      for (let day = firstDay; day <= lastDay; day += DAY_MS) {
        if (!this.#dayDue(family, day, now)) continue;
        // Any day of a Plus family, and a free family's day before the boundary, goes with a pass when there is one. Without one: a day the
        // gate refused waits out its hold (then the newest of them is asked again, the rest staying closed); on sale a day before the
        // boundary is not asked for at all (the pane says it is closed, `closedBefore`); not on sale it is asked, and only the gate's
        // refusal closes it. Under the tiers (`windowed`) every family's days are told by the boundary and what the gate refused: a free day
        // never waits in the paid queue nor goes with the pass or the link, a member's included (Sol, P2-6).
        const paid = (family !== 'free' && !windowed) || day < real || day < refused;
        if (paid && pass !== null) { asks.push({ day, key: `day:${family}`, go: probe => this.#ensureDay(family, day, dayUrl, pass, index.edges, now, changed, probe) }); continue; }
        if (day < refused && day !== recheck) continue;
        if (day < real && onSale && day >= refused) continue;
        if (waitLead && family === 'free' && day < lead) continue;
        this.#ensureDay(family, day, dayUrl, null, index.edges, now, changed, 0);
      }
    }
    this.#askPaid(asks, now);
    // Days outside the view are let go, the farthest first, so a long session does not hold the whole history; a day the view needs never is.
    if (this.#days.size > (MAX_DAYS + 4) * families.length) {
      const dayOf = (key: string): number => Number(key.slice(key.indexOf('|') + 1));
      const away = (day: number): number => day < firstDay ? firstDay - day : day - lastDay;
      for (const key of [...this.#days.keys()].filter(k => dayOf(k) < firstDay || dayOf(k) > lastDay).sort((a, b) => away(dayOf(b)) - away(dayOf(a)))) {
        if (this.#days.size <= (MAX_DAYS + 4) * families.length) break;
        this.#days.delete(key);
      }
    }
    if (this.#cum.size > 4 * (MAX_DAYS + 4) * Math.max(1, this.#views.size)) this.#cum.clear();
  }

  /**
   * The files with a pass that are due: all of them once the first after a change was answered, else only the newest (and not while it waits).
   * A probe that failed (a 5xx, no answer) is followed by the newest due file of a family not tried since, so one family's broken file does
   * not keep the others waiting (Sol r3: the +PnL traders' orders failing, probed again and again, left their liquidations empty). Still one
   * file at a time and a minute apart; once every family due has failed, they are tried again in turn.
   */
  #askPaid(asks: PaidAsk[], now: number): void {
    if (!asks.length) return;
    if (this.#paid === 'open') { for (const a of asks) a.go(0); return; }
    for (const a of asks) this.#wanted.set(a.key, now);
    if (this.#paid === 'probing' || now < this.#probeWait) return;
    let left = asks.filter(a => !this.#probeMissed.has(a.key));
    if (!left.length) {
      // Every file this view asks for failed its probe: a file another view asked for lately that has not goes first, when that view asks
      // (Sol r4: two Depth panes); with none, these are tried again in turn.
      for (const [key, at] of this.#wanted) if (now - at > WANTED_MS) this.#wanted.delete(key);
      if ([...this.#wanted.keys()].some(key => !this.#probeMissed.has(key))) return;
      this.#probeMissed.clear(); left = asks;
    }
    const pick = left.reduce((best, a) => a.day > best.day ? a : best), token = ++this.#probes;
    this.#paid = 'probing'; this.#probeOf = { token, key: pick.key };
    pick.go(token);
  }

  /**
   * Whether the view asks for the profitable traders' orders and the server has none for some of [t0, t1]: a 404 or a 503 for one of their days,
   * or for their rollup in a wide view. The Depth pane and its Range summary say so and draw the rest of the view (Liq + stops: their
   * liquidations alone), never everyone's orders in their place. `series` also says it where a snapshot it draws comes from such a day. The
   * −PnL traders' orders are made from theirs, so they are missing there too.
   */
  ordersAbsent(view: LiqView, t0: number, t1: number): boolean {
    if (view.group === 'all' || !ordersShown(view)) return false;
    if (this.#wide) return this.#rollups.get('orderGroups')?.absent === true;
    for (let day = Math.floor(t0 / DAY_MS) * DAY_MS; day < t1; day += DAY_MS) if (this.#days.get(`orderGroups|${day}`)?.absent === true) return true;
    return false;
  }

  /** Whether a day is to be asked for now: not held, or still being written and due, and not on its way or waiting after a failure. */
  #dayDue(family: LiqFamily, day: number, now: number): boolean {
    const held = this.#days.get(`${family}|${day}`);
    // A day read after it ended (and the hour after, for a late fetch) does not change; one read before that is asked again when its next
    // snapshot can be there (while it has none yet, when the day before's newest says so, else each minute).
    const settled = held !== undefined && held.at >= day + DAY_MS + 3_600_000;
    return !(held && (held.busy || now - held.failed < RETRY_MS || now < held.wait || settled || now < held.due));
  }

  #ensureDay(family: LiqFamily, day: number, dayUrl: (day: string) => string, pass: string | null, edges: readonly number[], now: number, changed: () => void, probe: number): void {
    const key = `${family}|${day}`, held = this.#days.get(key);
    const entry: DayEntry = held ?? { rows: [], at: -Infinity, busy: false, failed: 0, wait: -Infinity, newest: -Infinity, created: 0, lead: 0, due: 0 };
    entry.busy = true; this.#days.set(key, entry);
    const steps = this.#steps, resets = this.#resets, before = entry.at, onTime = entry.due > 0 && now - entry.due <= ON_TIME_MS && !(entry.failed > entry.at);
    this.get(dayUrl(dayText(day)), pass).then(raw => {
      this.#probed(probe, true, now);
      if (this.#index?.edges !== edges || steps !== this.#steps) return;
      // Their orders' file refused (not theirs, or malformed): a failed read, asked again in a minute; what was read of the day before stays.
      const rows = readHistRows(raw, edges.length, family);
      if (!rows) { entry.failed = now; return; }
      entry.rows = rows; entry.at = now; entry.missing = false; entry.absent = false; this.version++;
      // A day the gate had refused is open now (its rule or the page's clock changed): the days from it on are, and the ones before it are
      // asked again in turn.
      if (pass === null && (family === 'free' || this.#windowed()) && day < this.#refusedBefore) this.#refusedBefore = this.#onSale() && day <= this.access.freeFrom(now) ? -Infinity : day;
      const top = entry.rows.reduce<HistRow | null>((best, row) => !best || row.createdAt > best.createdAt ? row : best, null);
      if (top && top.createdAt > entry.newest) {
        // Seen appear between this read and the one before: placed by when it was published, else by its age (`placeSnapshot`).
        entry.newest = top.createdAt;
        ({ created: entry.created, lead: entry.lead, offset: this.#offset } = placeSnapshot(top.createdAt, top.fetchedAt, before, now, entry.lead, this.#offset, onTime));
      }
      const prev = this.#days.get(`${family}|${day - DAY_MS}`);
      entry.due = entry.rows.length ? nextAskAt(entry.created, now, entry.lead) : prev && prev.rows.length ? nextAskAt(prev.created, now, prev.lead) : now + DUE_EVERY_MS;
      changed();
    }, (error: unknown) => {
      // The profitable traders' orders not on the server: none of that day is drawn (what was read of it before included), and that is said
      // until a file comes; asked again when the server says, else in five minutes.
      if (absentAnswer(family, error)) {
        this.#probed(probe, true, now);
        if (steps !== this.#steps) return;
        entry.absent = true; entry.rows = NONE; entry.wait = absentUntil(error, now); entry.due = 0; this.version++; changed();
        return;
      }
      const missing = answeredMissing(error);
      this.#probed(probe, missing, now);
      // Asked before the pass changed or the clock stepped back: no retry time of the old pass or clock is left behind (Sol r4).
      if (resets !== this.#resets) return;
      entry.failed = now;
      const wait = (error as { retryAfter?: unknown } | null)?.retryAfter;
      if (typeof wait === 'number' && wait >= 0) entry.wait = now + Math.min(WAIT_MAX_MS, Math.max(WAIT_MIN_MS, wait * 1_000));
      if (missing) { entry.missing = true; entry.wait = Math.max(entry.wait, now + REFUSAL_HOLDS_MS); this.version++; changed(); return; }
      if (!(error instanceof Error) || error.message !== LIQ_REFUSED) return;
      // Refused by the gate. With a pass: that pass is no good any more (it is asked for again, and the day with it). Without one: the
      // server calls the day a Plus one where the page called it free (a clock that is off, or Plus not on sale here), so it and the days
      // before it are closed for a while; believed for any day before the boundary and near it, since a clock is off by hours or a day. A
      // refusal not believed (a day far inside the free week: the server's fault) waits as long, so it is not asked each minute.
      if (pass !== null) {
        if (pass !== '' && !wasUnauthenticated(error)) this.access.refused(pass);
        else if (pass !== '') entry.wait = Math.max(entry.wait, now + REFUSAL_HOLDS_MS);
      }
      else if ((family === 'free' || this.#windowed()) && day < this.access.freeFrom(now) + REFUSAL_REACH_MS) {
        this.#refusedBefore = Math.max(this.#refusedBefore, day + DAY_MS); this.#refusedAt = now;
        // A member's page asks again at once, now with the pass (the day counts as a Plus one from here on).
        if (this.access.pass(now) !== null) entry.failed = -Infinity;
      } else { entry.wait = Math.max(entry.wait, now + REFUSAL_HOLDS_MS); return; }
      this.version++; changed();
    }).finally(() => { entry.busy = false; });
  }

  /** Whether a rollup is to be asked for now: not held or old enough, and not on its way or waiting after a failure. */
  #rollupDue(family: LiqFamily, now: number): boolean {
    const held = this.#rollups.get(family);
    return !(held && (held.busy || now - held.failed < RETRY_MS || now < held.wait || now - held.at < ROLLUP_EVERY_MS));
  }

  #ensureRollup(family: LiqFamily, url: string, pass: string, now: number, changed: () => void, probe: number): void {
    const entry: RollupEntry = this.#rollups.get(family) ?? { edges: [], hours: 4, rows: [], at: -Infinity, busy: false, failed: 0, wait: -Infinity };
    entry.busy = true; this.#rollups.set(family, entry);
    const steps = this.#steps, resets = this.#resets;
    this.get(url, pass).then(raw => {
      this.#probed(probe, true, now);
      if (steps !== this.#steps) return;
      const read = readRollup(raw, family);
      // Refused whole (malformed, or not the family asked for): a failed read, asked again in a minute, and said where nothing else can be drawn
      // (`shape`), not left as loading (Sol, review 2026-11-19, round 3).
      if (!read) { entry.failed = now; if (entry.at === -Infinity && !entry.unreadable) { entry.unreadable = true; this.version++; changed(); } return; }
      entry.edges = read.edges; entry.hours = read.hours; entry.rows = read.rows; entry.at = now; entry.absent = false; entry.unreadable = false; this.version++;
      changed();
    }, (error: unknown) => {
      // Their orders' rollup not on the server: held as none (`series` draws the rest of the view and says it), asked again as a day is.
      if (absentAnswer(family, error)) {
        this.#probed(probe, true, now);
        if (steps !== this.#steps) return;
        entry.absent = true; entry.rows = NONE; entry.at = -Infinity; entry.wait = absentUntil(error, now); this.version++; changed();
        return;
      }
      const missing = answeredMissing(error);
      this.#probed(probe, missing, now);
      // Asked before the pass changed or the clock stepped back: no retry time of the old pass or clock is left behind (Sol r4).
      if (resets !== this.#resets) return;
      entry.failed = now;
      const wait = (error as { retryAfter?: unknown } | null)?.retryAfter;
      if (typeof wait === 'number' && wait >= 0) entry.wait = now + Math.min(WAIT_MAX_MS, Math.max(WAIT_MIN_MS, wait * 1_000));
      if (missing) entry.wait = Math.max(entry.wait, now + REFUSAL_HOLDS_MS);
      if (entry.at === -Infinity && !entry.unreadable) { entry.unreadable = true; this.version++; changed(); }
      if (error instanceof Error && error.message === LIQ_REFUSED) {
        if (pass !== '' && !wasUnauthenticated(error)) this.access.refused(pass);
        else if (pass !== '') entry.wait = Math.max(entry.wait, now + REFUSAL_HOLDS_MS);
        this.version++; changed();
      }
    }).finally(() => { entry.busy = false; });
  }

  /** Rows worked out from parts held, kept while those parts are the same objects. */
  #memo(key: string, deps: readonly unknown[], make: () => LiqRow[]): LiqRow[] {
    const held = this.#cum.get(key);
    if (held && held.deps.length === deps.length && held.deps.every((d, i) => d === deps[i])) return held.rows;
    const rows = make();
    this.#cum.set(key, { deps, rows });
    return rows;
  }

  /**
   * A view's rows from one set of history rows of each family it reads (a day's, or a rollup's): its liquidations (all positions or the
   * profitable traders'; a row without that part has no row), its stops, or both added where the snapshot has both (joined by `createdAt`,
   * or within a rollup by its four-hour block), or the take profits on alone; and the take profits beside the others. Take profits are held
   * with their sides swapped. `absent`: the profitable traders' orders are not on the server here, so Liq + stops is their liquidations alone
   * (the live column's rule); a file that holds no row of theirs is not that, and keeps the join.
   */
  #viewRows(view: LiqView, by: Partial<Record<LiqFamily, HistRow[]>>, edges: readonly number[], block: number | null, absent = false): { rows: LiqRow[]; takes: LiqRow[] } {
    const liq: { row: HistRow; part: HistPart }[] = [];
    if (view.liq) for (const row of groupRows(view.group, by.free, by.groups)) { const part = row.parts[0]; if (part) liq.push({ row, part }); }
    const orders = groupRows(view.group, by.orders, by.orderGroups), curve = curveOf(view);
    const takes = (): LiqRow[] => orders.flatMap(row => row.parts[1] ? [cumulate(row, row.parts[1], edges, true)] : []);
    if (curve === 'takes') return { rows: takes(), takes: [] };
    let main: { row: HistRow; part: HistPart }[];
    if (curve === 'liq') main = liq;
    else if (curve === 'stops') main = orders.flatMap(row => row.parts[0] ? [{ row, part: row.parts[0] }] : []);
    else if (absent) main = liq;
    else {
      // Both: a snapshot with both parts. A rollup's rows are each part's state at its block's end, which may be two snapshots of one block.
      const join = (r: HistRow): number => block ? Math.floor(r.fetchedAt / block) : r.createdAt;
      const stops = new Map<number, HistPart>();
      for (const row of orders) if (row.parts[0]) stops.set(join(row), row.parts[0]);
      main = liq.flatMap(({ row, part }) => { const s = stops.get(join(row)); return s ? [{ row, part: addParts(part, s) }] : []; });
    }
    return {
      rows: main.map(({ row, part }) => cumulate(row, part, edges)),
      takes: takesBeside(view) ? takes() : [],
    };
  }

  /** The buckets the rows for `view` are in (null while not read), how long a row stands, and whether they come from the rollups: what `series` will say, without its rows. */
  shape(view: LiqView = FREE_VIEW): HistShape {
    if (!this.#wide) return { edges: this.#index?.edges ?? null, holdMs: LIQ_HOLD_MS, wide: false, failed: null };
    // The profitable traders' orders' rollup not on the server is left out (`series`): the rest of the view is drawn, or it says they are missing.
    const absent = this.#rollups.get('orderGroups')?.absent === true, families = familiesFor(view).filter(f => !(absent && skippedWhenAbsent(view, f)));
    const held = families.map(f => this.#rollups.get(f)), first = held[0];
    const ready = !!first && held.every(e => e && e.at > -Infinity && sameGrid(e, first));
    // A rollup the view needs that no read has given a usable file of yet: which one, so it is said as not read rather than as loading; and one
    // read on another grid than the first (never seen: one writer makes them all), which cannot be put beside it.
    const failed = ready ? null : families.find((_f, i) => held[i]?.at === -Infinity && held[i]?.unreadable === true)
      ?? families.find((_f, i) => !!first && first.at > -Infinity && !!held[i] && held[i]!.at > -Infinity && !sameGrid(held[i]!, first)) ?? null;
    return { edges: ready ? first.edges : null, holdMs: first ? first.hours * 3_600_000 + LIQ_HOLD_MS : LIQ_HOLD_MS, wide: true, failed };
  }

  /** The rows in force over [t0, t1] for `view`, with the take profits, the buckets, and how long a row stands (see `HistSeries`). */
  series(t0: number, t1: number, view: LiqView = FREE_VIEW): HistSeries {
    // Take profits beside the curve are an overlay of their own; on alone they are the rows (Sol, review 2026-11-19: the overlay was cached
    // under one key for both, so a change between them kept an empty or a doubled overlay). Keyed by the order family it reads.
    // The take profits are keyed by the family their orders come from (the −PnL traders' by both of theirs: `ordersFamilyOf`), and kept while
    // the lists they are made from are the same.
    const families = familiesFor(view), vk = viewKey(view), beside = takesBeside(view), of = ordersFamilyOf(view.group), ofs = orderFamiliesOf(view.group);
    if (this.#wide) {
      // The profitable traders' orders' rollup not on the server: held as none, so the rest of the view is drawn rather than waited for (Sol,
      // review 2026-11-19, round 2: wide views stayed "loading").
      const absent = this.ordersAbsent(view, t0, t1), used = families.filter(f => !(absent && skippedWhenAbsent(view, f)));
      const held = used.map(f => this.#rollups.get(f)), first = held[0];
      if (!first || held.some(e => !e || e.at === -Infinity) || held.some(e => !sameGrid(e!, first))) return { rows: [], takes: beside ? [] : null, edges: first && first.at > -Infinity ? first.edges : null, holdMs: first ? first.hours * 3_600_000 + LIQ_HOLD_MS : LIQ_HOLD_MS, wide: true, ordersAbsent: absent };
      const by: Partial<Record<LiqFamily, HistRow[]>> = {};
      used.forEach((f, i) => { by[f] = held[i]!.rows; });
      if (absent) by.orderGroups = NONE;
      const block = first.hours * 3_600_000, mark = absent ? '|absent' : '';
      const deps = families.map(f => by[f]);
      const rows = this.#memo(`4h|${vk}${mark}`, deps, () => this.#viewRows(view, by, first.edges, block, absent).rows);
      const takes = beside ? this.#memo(`4h|takes|${of}${mark}`, ofs.map(f => by[f]), () => this.#viewRows(view, by, first.edges, block, absent).takes) : null;
      return { rows: inForce(rows, t0, t1), takes: takes ? inForce(takes, t0, t1) : null, edges: first.edges, holdMs: block + LIQ_HOLD_MS, wide: true, ordersAbsent: absent };
    }
    const index = this.#index;
    if (!index) return { rows: [], takes: beside ? [] : null, edges: null, holdMs: LIQ_HOLD_MS, wide: false, ordersAbsent: false };
    const days = new Set<number>();
    for (const key of this.#days.keys()) {
      const family = key.slice(0, key.indexOf('|')) as LiqFamily, day = Number(key.slice(key.indexOf('|') + 1));
      if (families.includes(family) && day + DAY_MS > t0 - DAY_MS && day <= t1) days.add(day);
    }
    const rows: LiqRow[] = [], takes: LiqRow[] = [], missing = new Set<LiqRow>();
    for (const day of days) {
      // Their orders not on the server for this day: Liq + stops is their liquidations alone there (`#viewRows`), keyed apart.
      const absent = families.includes('orderGroups') && this.#days.get(`orderGroups|${day}`)?.absent === true, mark = absent ? '|absent' : '';
      const by: Partial<Record<LiqFamily, HistRow[]>> = {}, deps: unknown[] = [];
      for (const f of families) { const e = this.#days.get(`${f}|${day}`); by[f] = e?.rows ?? []; deps.push(e?.rows); }
      const dayRows = this.#memo(`${day}|${vk}${mark}`, deps, () => this.#viewRows(view, by, index.edges, null, absent).rows);
      const dayTakes = beside ? this.#memo(`${day}|takes|${of}${mark}`, ofs.map(f => by[f]), () => this.#viewRows(view, by, index.edges, null, absent).takes) : [];
      rows.push(...dayRows); takes.push(...dayTakes);
      if (absent) for (const row of [...dayRows, ...dayTakes]) missing.add(row);
    }
    rows.sort((a, b) => a.fetchedAt - b.fetchedAt); takes.sort((a, b) => a.fetchedAt - b.fetchedAt);
    // Their orders are said missing where the stretch lies on a day without them, or where a snapshot it draws comes from one: the day before's
    // last snapshot stands into the stretch until the next replaces it, at most `LIQ_HOLD_MS` (Sol, review 2026-11-19, round 3: a missing day's
    // 23:50 snapshot drew after midnight unsaid; round 4: one replaced at 00:01 was still said at 00:05).
    const shown = inForce(rows, t0, t1), shownTakes = beside ? inForce(takes, t0, t1) : null;
    const standing = (list: readonly LiqRow[]): boolean => list.some((row, i) => missing.has(row) && row.fetchedAt <= t1 && Math.min(list[i + 1]?.fetchedAt ?? Infinity, row.fetchedAt + LIQ_HOLD_MS) > t0);
    return { rows: shown, takes: shownTakes, edges: index.edges, holdMs: LIQ_HOLD_MS, wide: false, ordersAbsent: this.ordersAbsent(view, t0, t1) || standing(shown) || standing(shownTakes ?? []) };
  }

  /**
   * Whether every file `view` reads over [from, to] is held, each day read once it had ended or past `to`: rows missing there are missing on
   * the server, not on their way (the Depth pane marks such a gap).
   */
  holds(view: LiqView, from: number, to: number): boolean {
    const families = familiesFor(view);
    if (this.#wide) return families.every(f => { const e = this.#rollups.get(f); return !!e && e.at > -Infinity && e.absent !== true; });
    for (let day = Math.floor(from / DAY_MS) * DAY_MS; day <= to; day += DAY_MS) {
      for (const f of families) { const e = this.#days.get(`${f}|${day}`); if (!e || e.absent || e.missing || !(e.at >= Math.min(day + DAY_MS, to))) return false; }
    }
    return true;
  }

  /** The rows held that are in force over [t0, t1] for `view`: every row fetched in it, and the last one before it. Ordered by fetch time. */
  rows(t0: number, t1: number, view: LiqView = FREE_VIEW): LiqRow[] { return this.series(t0, t1, view).rows; }
}
