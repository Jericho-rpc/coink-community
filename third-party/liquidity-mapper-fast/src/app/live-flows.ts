/**
 * Live flows ("Market orders by group", CONTRACT-live-flows.md): what each HyperTracker group of wallets buys and sells at market on
 * Hyperliquid (BTC), minute by minute. Pure strict parsing, deduplicated minute/hour merging, the table's cells, and the zero-DOM `LiveFlows`
 * reader class. The lanes the Positions pane draws from these rows (bars, coverage, the live figure) are live-lanes.ts, their words
 * live-lanes-words.ts.
 *
 * BTC only, Plus only (same gate, secret links and refusals as group-flows.ts), asked only while the Positions pane's Market orders view
 * is shown and visible. One request at a time, newest day first, at most 8 day files held.
 */
import { PNL_BANDS, SIZE_BANDS } from './hl-sides.ts';
import type { FlowSplit } from './group-flows.ts';
import { isRefusal, type LiqAnswer, type LiqFetch } from './liq-history.ts';
import type { Palette } from './theme.ts';
import { tableInk, type TableCell } from './panes/pane-table.ts';
import type { PositionsGroup } from './positions/model.ts';
import { figure, inCoins, signedFigure } from './units.ts';

/** `[longOpened, longClosed, shortOpened, shortClosed, buyUnknown, sellUnknown]` in whole USD (or coins when converted per row). */
export type LiveCell = readonly [number, number, number, number, number, number];
export const ZERO_CELL: LiveCell = Object.freeze([0, 0, 0, 0, 0, 0] as const);

/** One minute row or one UTC-hour rollup row. */
export interface LiveFlowRow {
  t: number;
  coverMs: number;
  price: number;
  all: LiveCell;
  pnl: readonly LiveCell[];
  pnlOther: LiveCell;
  size: readonly LiveCell[];
  sizeOther: LiveCell;
  makers: LiveCell | null;
}

/** The live tail: its moment, where recording began, the `asOf` of the HyperTracker snapshot whose labels are in force (null before one), the rows. */
export interface LiveFlowTail { at: number; since: number | null; labels: number | null; rows: LiveFlowRow[] }
export interface LiveFlowDay { day: string; dayStart: number; rows: LiveFlowRow[] }
export interface LiveFlowRollup { rows: LiveFlowRow[] }

export type LiveFlowPick =
  | { kind: 'preset'; group: PositionsGroup }
  | { kind: 'band'; split: FlowSplit; key: string; index: number }
  | { kind: 'other'; split: FlowSplit };

/** One row of the Market orders table at a bar. */
export interface LiveFlowTableRow {
  name: string;
  pick: LiveFlowPick | null;
  bought: number;
  sold: number;
  net: number;
  boughtCoin: number;
  soldCoin: number;
  netCoin: number;
}

const MIN = 60_000;
const HOUR = 3_600_000;
const DAY = 86_400_000;

/** Refresh clocks, failure backoff and the bounded day cache. */
export const LIVE_FLOW_TAIL_MS = 10_000;
export const LIVE_FLOW_TODAY_MS = 5 * 60_000;
export const LIVE_FLOW_ROLLUP_MS = 15 * 60_000;
export const LIVE_FLOW_FAILED_MS = 60_000;
export const LIVE_FLOW_RETRY_MIN_MS = 5_000;
export const LIVE_FLOW_RETRY_MAX_MS = 10 * 60_000;
export const LIVE_FLOW_DAYS_KEPT = 8;
/** The day files a phone reads for bars under an hour (a desktop: `LIVE_FLOW_DAYS_KEPT`). */
export const LIVE_FLOW_PHONE_DAYS = 3;

const CELL_NAMES = ['longOpened', 'longClosed', 'shortOpened', 'shortClosed', 'buyUnknown', 'sellUnknown'] as const;
const PNL_IDS = PNL_BANDS.map(b => b.id);
const SIZE_IDS = SIZE_BANDS.map(b => b.id);
const DAY_RE = /^(\d{4})-(\d{2})-(\d{2})$/;

export interface LiveFlowUrls { tail: string; day: (day: string) => string; rollup: string }

/** The service's live-flow files beside its levels file (`…/v1/btc/liquidations.json` → `…/v1/plus/btc/live-flows…`). */
export function liveFlowUrls(levelsUrl: string): LiveFlowUrls | null {
  const m = /^(.*)\/v1\/([a-z0-9]+)\/liquidations\.json$/.exec(levelsUrl);
  if (!m) return null;
  const base = `${m[1]}/v1/plus/${m[2]}`;
  return {
    tail: `${base}/live-flows.json`,
    day: day => `${base}/live-flows/${day}.json`,
    rollup: `${base}/live-flows-1h.json`,
  };
}

/** UTC `YYYY-MM-DD` for epoch ms. */
export function utcDayName(ms: number): string {
  const d = new Date(ms);
  const y = d.getUTCFullYear();
  const mo = String(d.getUTCMonth() + 1).padStart(2, '0');
  const da = String(d.getUTCDate()).padStart(2, '0');
  return `${y}-${mo}-${da}`;
}

/** Strict UTC `YYYY-MM-DD` → epoch ms at 00:00Z, or null on invalid calendar date. */
export function parseUtcDay(day: string): number | null {
  const m = DAY_RE.exec(day);
  if (!m) return null;
  const y = Number(m[1]), mo = Number(m[2]), da = Number(m[3]);
  const ms = Date.UTC(y, mo - 1, da);
  return Number.isFinite(ms) && utcDayName(ms) === day ? ms : null;
}

/* --------------------------------------------------------------- parsing -- */

const isNum = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v);
const sameList = (raw: unknown, want: readonly (string | number)[]): boolean =>
  Array.isArray(raw) && raw.length === want.length && raw.every((v, i) => v === want[i]);

function parseCell(raw: unknown): LiveCell | null {
  if (raw === 0) return ZERO_CELL;
  if (!Array.isArray(raw) || (raw.length !== 4 && raw.length !== 6)) return null;
  for (let i = 0; i < raw.length; i++) {
    const v = raw[i];
    if (!isNum(v) || v < 0) return null;
  }
  return raw.length === 4
    ? [raw[0] as number, raw[1] as number, raw[2] as number, raw[3] as number, 0, 0]
    : [raw[0] as number, raw[1] as number, raw[2] as number, raw[3] as number, raw[4] as number, raw[5] as number];
}

function parseCellArray(raw: unknown): LiveCell[] | null {
  if (!Array.isArray(raw) || raw.length !== 8) return null;
  const out: LiveCell[] = [];
  for (let i = 0; i < 8; i++) {
    const c = parseCell(raw[i]);
    if (!c) return null;
    out.push(c);
  }
  return out;
}

function parseRows(raw: unknown, stepMs: number, minT = -Infinity, maxT = Infinity): LiveFlowRow[] | null {
  if (!Array.isArray(raw)) return null;
  const out: LiveFlowRow[] = [];
  let prevT = -Infinity;
  for (const entry of raw) {
    if (!Array.isArray(entry) || entry.length !== 9) return null;
    const tVal = entry[0], coverMs = entry[1], price = entry[2];
    if (!isNum(tVal) || tVal < 0 || tVal % stepMs !== 0 || !(tVal > prevT) || tVal < minT || tVal >= maxT) return null;
    if (!isNum(coverMs) || coverMs < 0 || coverMs > stepMs) return null;
    if (!isNum(price) || price < 0) return null;
    const all = parseCell(entry[3]);
    const pnl = parseCellArray(entry[4]);
    const pnlOther = parseCell(entry[5]);
    const size = parseCellArray(entry[6]);
    const sizeOther = parseCell(entry[7]);
    const makers = entry[8] === null ? null : parseCell(entry[8]);
    if (!all || !pnl || !pnlOther || !size || !sizeOther || (entry[8] !== null && !makers)) return null;
    prevT = tVal;
    out.push({ t: tVal, coverMs, price, all, pnl, pnlOther, size, sizeOther, makers });
  }
  return out;
}

function checkHeader(raw: unknown): Record<string, unknown> | null {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null;
  const file = raw as Record<string, unknown>;
  if (file.v !== 1 || file.coin !== 'BTC') return null;
  if (!sameList(file.cell, CELL_NAMES) || !sameList(file.pnl, PNL_IDS) || !sameList(file.size, SIZE_IDS)) return null;
  return file;
}

/** Strict parser for `live-flows.json` (tail). Any bad field or row refuses the whole file. */
export function readLiveFlowTail(raw: unknown): LiveFlowTail | null {
  const file = checkHeader(raw);
  if (!file) return null;
  const at = file.at, since = file.since;
  if (!isNum(at) || at < 0) return null;
  const sinceVal = since === null ? null : isNum(since) && since >= 0 && since % MIN === 0 ? since : undefined;
  if (sinceVal === undefined) return null;
  // `labels` came later: a tail without it (an older service) has none known.
  const labels = file.labels === undefined || file.labels === null ? null : isNum(file.labels) && file.labels >= 0 ? file.labels : undefined;
  if (labels === undefined) return null;
  const rows = parseRows(file.rows, MIN);
  if (!rows) return null;
  return { at, since: sinceVal, labels, rows };
}

/** Strict parser for `live-flows/<YYYY-MM-DD>.json`. Any bad field or row refuses the whole file. */
export function readLiveFlowDay(raw: unknown, expectedDay?: string): LiveFlowDay | null {
  const file = checkHeader(raw);
  if (!file || typeof file.day !== 'string') return null;
  const dayStart = parseUtcDay(file.day);
  if (dayStart === null || (expectedDay !== undefined && file.day !== expectedDay)) return null;
  const rows = parseRows(file.rows, MIN, dayStart, dayStart + DAY);
  if (!rows) return null;
  return { day: file.day, dayStart, rows };
}

/** Strict parser for `live-flows-1h.json`. Any bad field or row refuses the whole file. */
export function readLiveFlowRollup(raw: unknown): LiveFlowRollup | null {
  const file = checkHeader(raw);
  if (!file || file.hours !== 1) return null;
  const rows = parseRows(file.rows, HOUR);
  if (!rows) return null;
  return { rows };
}

/* ------------------------------------------------------------ arithmetic -- */

/** Market buys: longOpened + shortClosed + buyUnknown. */
export const cellBought = (c: LiveCell): number => c[0] + c[3] + c[4];
/** Market sells: longClosed + shortOpened + sellUnknown. */
export const cellSold = (c: LiveCell): number => c[1] + c[2] + c[5];
/** Net market buying (positive = bought more, negative = sold more). */
export const cellNet = (c: LiveCell): number => cellBought(c) - cellSold(c);

/** Stable cache key for a group pick. */
export function liveFlowPickKey(pick: LiveFlowPick): string {
  if (pick.kind === 'preset') return `p:${pick.group}`;
  if (pick.kind === 'band') return `b:${pick.split}:${pick.key}:${pick.index}`;
  return `o:${pick.split}`;
}

/** Whether two group picks refer to the same group. */
export function sameLiveFlowPick(a: LiveFlowPick | null, b: LiveFlowPick | null): boolean {
  if (a === b) return true;
  if (!a || !b) return false;
  return liveFlowPickKey(a) === liveFlowPickKey(b);
}

/** Extract the 6-tuple USD cell for `pick` from one row. `other` folds `makers` if non-null so the split rows always sum to Everyone. */
export function cellOfGroup(row: LiveFlowRow, pick: LiveFlowPick): LiveCell {
  if (pick.kind === 'preset') {
    if (pick.group === 'all') return row.all;
    const from = pick.group === 'profitable' ? 0 : 4;
    let u0 = 0, u1 = 0, u2 = 0, u3 = 0, u4 = 0, u5 = 0;
    for (let i = from; i < from + 4; i++) {
      const c = row.pnl[i]!;
      u0 += c[0]; u1 += c[1]; u2 += c[2]; u3 += c[3]; u4 += c[4]; u5 += c[5];
    }
    return [u0, u1, u2, u3, u4, u5];
  }
  if (pick.kind === 'band') return (pick.split === 'pnl' ? row.pnl : row.size)[pick.index]!;
  const other = pick.split === 'pnl' ? row.pnlOther : row.sizeOther;
  const m = row.makers;
  if (!m) return other;
  return [other[0] + m[0], other[1] + m[1], other[2] + m[2], other[3] + m[3], other[4] + m[4], other[5] + m[5]];
}

/**
 * Merge day-file minutes and tail minutes without double-counting: a minute from the tail replaces the same minute of a day file.
 * In a replay (`replayAt !== null`), only whole minutes that ended by `replayAt` are kept (and never an unfinished tail minute).
 */
export function mergeLiveMinutes(
  dayRows: readonly LiveFlowRow[],
  tailRows: readonly LiveFlowRow[],
  replayAt: number | null = null,
  tailAt: number | null = null,
): LiveFlowRow[] {
  const byT = new Map<number, LiveFlowRow>();
  for (const r of dayRows) {
    if (replayAt !== null && r.t + MIN > replayAt) continue;
    byT.set(r.t, r);
  }
  for (const r of tailRows) {
    if (replayAt !== null) {
      if (r.t + MIN > replayAt) continue;
      if (tailAt !== null && r.t + MIN > tailAt) continue;
    }
    byT.set(r.t, r);
  }
  return [...byT.values()].sort((a, b) => a.t - b.t);
}

export interface LiveFlowDataView {
  readonly dayRows: readonly LiveFlowRow[];
  readonly tailRows: readonly LiveFlowRow[];
  readonly tailAt: number | null;
  readonly rollupRows: readonly LiveFlowRow[];
}

/**
 * Merge minutes and hourly rollup rows for candles of length `tfMs` without ever counting a minute twice:
 * - For `tfMs < HOUR`: day files + tail (tail replaces day file for the same minute).
 * - For `tfMs >= HOUR`: per UTC hour, use the held minutes when they cover at least as much of that hour as the rollup row (or when no
 *   rollup row exists), otherwise use the rollup row alone — never both.
 * - In a replay (`replayAt !== null`): only whole minutes and whole hours ending by `replayAt`.
 */
export function mergeLiveRowsForTf(data: LiveFlowDataView, tfMs: number, replayAt: number | null = null): LiveFlowRow[] {
  const mins = mergeLiveMinutes(data.dayRows, data.tailRows, replayAt, data.tailAt);
  if (tfMs < HOUR || !data.rollupRows.length) return mins;
  const minByHour = new Map<number, { rows: LiveFlowRow[]; coverMs: number }>();
  for (const r of mins) {
    const h = Math.floor(r.t / HOUR) * HOUR;
    let bucket = minByHour.get(h);
    if (!bucket) { bucket = { rows: [], coverMs: 0 }; minByHour.set(h, bucket); }
    bucket.rows.push(r);
    bucket.coverMs += r.coverMs;
  }
  const rollupByHour = new Map<number, LiveFlowRow>();
  for (const r of data.rollupRows) {
    if (replayAt !== null && r.t + HOUR > replayAt) continue;
    rollupByHour.set(r.t, r);
  }
  const hours = new Set<number>([...minByHour.keys(), ...rollupByHour.keys()]);
  const out: LiveFlowRow[] = [];
  for (const h of [...hours].sort((a, b) => a - b)) {
    const m = minByHour.get(h), hr = rollupByHour.get(h);
    if (m && (!hr || m.coverMs >= hr.coverMs)) out.push(...m.rows);
    else if (hr) out.push(hr);
  }
  return out;
}

/* ------------------------------------------------------------- the table -- */

/** Format `LiveFlowTableRow`s into `PaneTable` cells: Name, Bought (buy colour), Sold (sell colour), Net (sign colour, neutral on tie). */
export function liveFlowTableCells(rows: readonly LiveFlowTableRow[], p: Pick<Palette, 'bid' | 'ask' | 'text' | 'muted'>, coins = inCoins()): TableCell[][] {
  const buyInk = tableInk(p.bid, p), sellInk = tableInk(p.ask, p);
  return rows.map(r => {
    const b = coins ? r.boughtCoin : r.bought;
    const s = coins ? r.soldCoin : r.sold;
    const net = coins ? r.netCoin : r.net;
    return [
      { text: r.name },
      { text: figure(b), color: b > 0 ? buyInk : p.muted },
      { text: figure(s), color: s > 0 ? sellInk : p.muted },
      { text: signedFigure(net), color: net > 0 ? buyInk : net < 0 ? sellInk : undefined },
    ];
  });
}

/* ---------------------------------------------------------------- reader -- */

export interface LiveFlowsEnsure {
  t0: number;
  t1: number;
  tfMs: number;
  /** Wall clock (ms), used for refresh schedules and backoff. */
  now: number;
  /** Page visibility (`document.visibilityState === 'visible'`). Nothing is asked when false. */
  visible: boolean;
  /** Replay moment (ms), or null when live. In replay the tail is never asked. */
  replayAt: number | null;
  /** Whether the Market orders view is currently shown (and pane visible). Nothing is asked when false. */
  active: boolean;
  /**
   * The most day files a view of bars under an hour reads, newest first (`LIVE_FLOW_DAYS_KEPT` by default, `LIVE_FLOW_PHONE_DAYS` on a phone).
   * The pane's bar rule (live-lanes.ts `flowStep`) never asks bars under an hour of a wider view, so this only guards.
   */
  days?: number;
  /**
   * The start of the live figures' window (live-lanes.ts `liveFigures`), while the view reaches now: the day files from there are read too,
   * so a window longer than the tail's 30 minutes, or one reaching back past 00:00 UTC, is whole whatever the bars.
   */
  liveFrom?: number;
  /** Current coin ticker (`'BTC'`). Nothing is asked for other coins. */
  coin: string;
}

interface HeldDay {
  rows: LiveFlowRow[];
  at: number;
  nextAt: number;
  ok: boolean;
  none?: boolean;
  status?: 'not-ready' | 'failed';
}

interface HeldTail {
  at: number;
  since: number | null;
  labels: number | null;
  rows: LiveFlowRow[];
  fetchedAt: number;
  nextAt: number;
  ok: boolean;
  status?: 'not-ready' | 'failed';
}

interface HeldRollup {
  rows: LiveFlowRow[];
  fetchedAt: number;
  nextAt: number;
  ok: boolean;
  status?: 'not-ready' | 'failed';
}

function sameCell(a: LiveCell, b: LiveCell): boolean {
  return a[0] === b[0] && a[1] === b[1] && a[2] === b[2] && a[3] === b[3] && a[4] === b[4] && a[5] === b[5];
}

function sameRow(a: LiveFlowRow, b: LiveFlowRow): boolean {
  if (a.t !== b.t || a.coverMs !== b.coverMs || a.price !== b.price) return false;
  if (!sameCell(a.all, b.all) || !sameCell(a.pnlOther, b.pnlOther) || !sameCell(a.sizeOther, b.sizeOther)) return false;
  if ((a.makers === null) !== (b.makers === null)) return false;
  if (a.makers && b.makers && !sameCell(a.makers, b.makers)) return false;
  for (let i = 0; i < 8; i++) {
    if (!sameCell(a.pnl[i]!, b.pnl[i]!) || !sameCell(a.size[i]!, b.size[i]!)) return false;
  }
  return true;
}

/** Earliest `t` that changed between two ascending tail row arrays, or `Infinity` when identical. */
function tailDiffStart(prev: readonly LiveFlowRow[], next: readonly LiveFlowRow[]): number {
  const prevByT = new Map(prev.map(r => [r.t, r] as const));
  const nextByT = new Map(next.map(r => [r.t, r] as const));
  let earliest = Infinity;
  for (const r of next) {
    const old = prevByT.get(r.t);
    if (!old || !sameRow(old, r)) earliest = Math.min(earliest, r.t);
  }
  for (const r of prev) {
    if (!nextByT.has(r.t)) earliest = Math.min(earliest, r.t);
  }
  return earliest;
}

function retryWaitMs(answer: LiqAnswer): number {
  if (answer.status === 503 && answer.retryAfter !== undefined && Number.isFinite(answer.retryAfter)) {
    return Math.min(LIVE_FLOW_RETRY_MAX_MS, Math.max(LIVE_FLOW_RETRY_MIN_MS, answer.retryAfter * 1_000));
  }
  return LIVE_FLOW_FAILED_MS;
}

type Task =
  | { kind: 'tail'; key: 'tail'; url: string }
  | { kind: 'rollup'; key: 'rollup'; url: string }
  | { kind: 'day'; key: string; day: number; dayName: string; url: string };

/**
 * Plus reader for live flows (`live-flows.json`, `live-flows/<day>.json`, `live-flows-1h.json`):
 * - Zero DOM; asks nothing unless active, visible, BTC, with a valid Plus pass and URLs.
 * - Strictly one request in flight at a time, days newest first, at most 8 day files held.
 * - 404 on tail or rollup marks the feature off on the server (`featureOff === true`).
 * - 403 `plus_required` stops further asks until `accessChanged()`.
 * - Tracks `historyVersion` and `tailVersion` (plus `tailChangedFrom`) so the candle cache rebuilds only the open candle on a tail tick.
 */
export class LiveFlows {
  readonly #days = new Map<number, HeldDay>();
  #tail: HeldTail | null = null;
  /** When (this page's clock) the tail's moment last moved on: its file says nothing newer for as long as it stands still. */
  #tailMovedAt: number | null = null;
  #rollup: HeldRollup | null = null;
  #since: number | null = null;
  #inFlight: string | null = null;
  #want: LiveFlowsEnsure | null = null;
  #onChange: (() => void) | null = null;
  #lastCentre = 0;
  #refused = false;
  #featureOff = false;
  #gen = 0;
  #historyVersion = 0;
  #tailVersion = 0;
  #tailChangedFrom = Infinity;
  readonly #listeners = new Set<() => void>();

  constructor(
    private readonly fetch: LiqFetch,
    private readonly pass: (now: number) => string | null,
    private readonly levelsUrl: () => string,
    private readonly onRefused?: (pass: string) => void,
  ) {}

  get version(): number { return this.#historyVersion + this.#tailVersion; }
  get historyVersion(): number { return this.#historyVersion; }
  get tailVersion(): number { return this.#tailVersion; }
  get tailChangedFrom(): number { return this.#tailChangedFrom; }
  get refused(): boolean { return this.#refused; }
  /** True when the server answered 404 for the tail or hourly rollup (feature disabled on server). */
  get featureOff(): boolean { return this.#featureOff; }
  /** Earliest recorded minute reported by the tail, or null before the first tail arrives. */
  get since(): number | null { return this.#since; }
  /** The live tail's moment (ms), or null before a tail is read. */
  get tailAt(): number | null { const at = this.#tail?.at; return at ? at : null; }
  /**
   * How long the tail had said nothing newer when it was last read (null before a tail is held or while it fails): from the read where its
   * moment last moved on to the newest read, both on this page's clock. Never now less the file's moment (two machines' clocks), and time
   * without a read (a hidden tab) does not count.
   */
  get tailStillMs(): number | null { const tail = this.#tail; return tail?.ok && this.#tailMovedAt !== null ? Math.max(0, tail.fetchedAt - this.#tailMovedAt) : null; }
  /** The live tail's minute rows (the newest 30 minutes), empty before a tail is read. */
  get tailRows(): readonly LiveFlowRow[] { return this.#tail?.rows ?? []; }
  /** The `asOf` of the HyperTracker snapshot whose labels the tail's rows use, or null (before one, or an older service). */
  get labels(): number | null { return this.#tail?.labels ?? null; }
  /** The end of the newest row held (a minute's or an hour's), or null when nothing is held. */
  get newestEnd(): number | null {
    let end = -Infinity;
    const tail = this.#tail?.rows, last = tail?.[tail.length - 1];
    if (last) end = Math.max(end, last.t + MIN);
    for (const d of this.#days.values()) { const r = d.rows[d.rows.length - 1]; if (r) end = Math.max(end, r.t + MIN); }
    const roll = this.#rollup?.rows, h = roll?.[roll.length - 1];
    if (h) end = Math.max(end, h.t + HOUR);
    return Number.isFinite(end) ? end : null;
  }
  /** True when a request is currently in flight. */
  get loading(): boolean { return this.#inFlight !== null; }
  /** True while a day file or the rollup is being read (not the tail's refresh every 10 s). */
  get readingHistory(): boolean { return this.#inFlight !== null && this.#inFlight !== 'tail'; }

  /**
   * Whether the files held speak for all of [t0, t1) at bars of `step`: a bar there without rows was recorded empty, not merely not read yet
   * (a day file still to come, or one that failed). The tail speaks for its 30 minutes, a day file for its day (today's up to when it was
   * read), the hourly rollup (bars of an hour and up) for every hour up to its newest.
   */
  knows(t0: number, t1: number, step: number): boolean {
    return this.#knowsAt(t0, step) && this.#knowsAt(Math.max(t0, t1 - 1), step);
  }

  #knowsAt(t: number, step: number): boolean {
    const tail = this.#tail;
    if (tail?.ok && tail.at > 0 && t >= Math.min(tail.rows[0]?.t ?? tail.at, tail.at - 30 * MIN) && t < tail.at) return true;
    const day = this.#days.get(Math.floor(t / DAY) * DAY);
    if (day?.ok && t < day.at) return true;
    const roll = this.#rollup, last = roll?.rows[roll.rows.length - 1];
    return step >= HOUR && !!roll?.ok && !!last && t < last.t + HOUR;
  }
  /** Number of day files currently held in cache (bounded to `LIVE_FLOW_DAYS_KEPT`). */
  get heldDays(): number { return this.#days.size; }
  /** True once at least one file (tail, day or rollup) has been read successfully. */
  get hasAnswered(): boolean {
    if (this.#tail?.ok || this.#rollup?.ok) return true;
    for (const d of this.#days.values()) if (d.ok) return true;
    return false;
  }
  /** True when any held file has at least one row. */
  get hasData(): boolean {
    if (this.#tail?.rows.length || this.#rollup?.rows.length) return true;
    for (const d of this.#days.values()) if (d.rows.length) return true;
    return false;
  }
  /** Latest error kind when nothing has loaded yet (or a refresh is failing). */
  get trouble(): 'refused' | 'not-ready' | 'failed' | null {
    if (this.#refused) return 'refused';
    if (this.#tail && !this.#tail.ok) return this.#tail.status ?? 'failed';
    if (this.#rollup && !this.#rollup.ok) return this.#rollup.status ?? 'failed';
    for (const d of this.#days.values()) if (!d.ok) return d.status ?? 'failed';
    return null;
  }

  subscribe(fn: () => void): () => void {
    this.#listeners.add(fn);
    return () => { this.#listeners.delete(fn); };
  }
  #notify(): void { for (const fn of this.#listeners) fn(); }

  /** Call when Plus access changes (sign-in, renewal, sign-out): clears refusal/off state and invalidates in-flight answers. */
  accessChanged(): void {
    this.#gen++;
    this.#refused = false;
    this.#featureOff = false;
    this.#inFlight = null;
    this.#days.clear();
    this.#tail = null;
    this.#tailMovedAt = null;
    this.#rollup = null;
    this.#since = null;
    this.#historyVersion++;
    this.#tailChangedFrom = Infinity;
    this.#notify();
  }

  /** Snapshot of all currently held rows for pure merging and bucketing. */
  dataView(): LiveFlowDataView {
    const dayRows: LiveFlowRow[] = [];
    for (const day of [...this.#days.keys()].sort((a, b) => a - b)) {
      const held = this.#days.get(day);
      if (held?.rows.length) dayRows.push(...held.rows);
    }
    return {
      dayRows,
      tailRows: this.#tail?.rows ?? [],
      tailAt: this.#tail?.ok ? this.#tail.at : null,
      rollupRows: this.#rollup?.rows ?? [],
    };
  }

  /**
   * Tell the reader what view is currently shown; starts at most one request at a time when gated in.
   * Safe to call on every draw and every 10 s tail tick.
   */
  ensure(opts: LiveFlowsEnsure, changed?: () => void): void {
    this.#want = opts;
    if (changed) this.#onChange = changed;
    if (opts.t1 > opts.t0) this.#lastCentre = (opts.t0 + opts.t1) / 2;
    this.#pump();
  }

  #pump(): void {
    if (this.#inFlight !== null) return;
    const opts = this.#want;
    if (!opts || !opts.active || !opts.visible || opts.coin !== 'BTC') return;
    if (this.#refused || this.#featureOff) return;
    if (!(opts.t1 > opts.t0)) return;
    const urls = liveFlowUrls(this.levelsUrl());
    if (!urls) return;
    const pass = this.pass(opts.now);
    if (pass === null) return;

    const task = this.#nextTask(opts, urls);
    if (!task) return;
    this.#start(task, pass, opts.now);
  }

  #nextTask(opts: LiveFlowsEnsure, urls: LiveFlowUrls): Task | null {
    const now = opts.now;
    const today = Math.floor(now / DAY) * DAY;
    const useHours = opts.tfMs >= HOUR;
    const live = opts.replayAt === null;
    const reachesPresent = live && opts.t0 <= now && opts.t1 >= Math.floor(now / MIN) * MIN;

    // 1. Live 30-minute tail: every 10 s while live, visible, active and view reaches present.
    if (reachesPresent && this.#tailDue(now)) {
      return { kind: 'tail', key: 'tail', url: urls.tail };
    }
    // 1b. The live window's days, newest first, while the view reaches now.
    if (reachesPresent && opts.liveFrom !== undefined && opts.liveFrom < now) {
      for (let day = today; day >= Math.floor(opts.liveFrom / DAY) * DAY; day -= DAY) {
        if (this.#since !== null && day + DAY <= this.#since) break;
        if (this.#dayDue(day, today, now)) {
          const name = utcDayName(day);
          return { kind: 'day', key: `day:${day}`, day, dayName: name, url: urls.day(name) };
        }
      }
    }

    // 2. Long candles (>= 1 h): hourly rollup (every 15 min) + today's day file (every 5 min, when in view).
    if (useHours) {
      if (this.#rollupDue(now)) {
        return { kind: 'rollup', key: 'rollup', url: urls.rollup };
      }
      const clockEnd = opts.replayAt ?? now;
      if (opts.t1 > today && opts.t0 <= clockEnd && this.#dayDue(today, today, now)) {
        const name = utcDayName(today);
        return { kind: 'day', key: `day:${today}`, day: today, dayName: name, url: urls.day(name) };
      }
      // In replay on a past day at a non-hour moment, fetch that day once so the forming hour has its whole minutes.
      if (opts.replayAt !== null && opts.replayAt % HOUR !== 0) {
        const rDay = Math.floor(opts.replayAt / DAY) * DAY;
        if (rDay < today && rDay + DAY > opts.t0 && rDay < opts.t1 && this.#dayDue(rDay, today, now)) {
          const name = utcDayName(rDay);
          return { kind: 'day', key: `day:${rDay}`, day: rDay, dayName: name, url: urls.day(name) };
        }
      }
      return null;
    }

    // 3. Short candles (< 1 h): days in view, newest first, at most `days` of them (the bar rule keeps a view of short bars within them).
    const effectiveEnd = Math.min(opts.t1, opts.replayAt ?? now);
    if (effectiveEnd <= opts.t0) return null;
    const days = Math.max(1, Math.min(LIVE_FLOW_DAYS_KEPT, Math.floor(opts.days ?? LIVE_FLOW_DAYS_KEPT)));
    const askStart = Math.max(opts.t0, effectiveEnd - (days - 1) * DAY);
    const firstDay = Math.floor(askStart / DAY) * DAY;
    const lastDay = Math.min(today, Math.floor(Math.max(askStart, effectiveEnd - 1) / DAY) * DAY);
    for (let day = lastDay; day >= firstDay; day -= DAY) {
      if (this.#since !== null && day + DAY <= this.#since) break;
      if (this.#dayDue(day, today, now)) {
        const name = utcDayName(day);
        return { kind: 'day', key: `day:${day}`, day, dayName: name, url: urls.day(name) };
      }
    }
    return null;
  }

  #tailDue(now: number): boolean {
    const held = this.#tail;
    return !held || now >= held.nextAt;
  }

  #rollupDue(now: number): boolean {
    const held = this.#rollup;
    return !held || now >= held.nextAt;
  }

  #dayDue(day: number, today: number, now: number): boolean {
    const held = this.#days.get(day);
    if (!held) return true;
    // A day that was fetched while it was still today rolls over past midnight: re-fetch once after it is final.
    if (day < today && held.ok && held.at < day + DAY + 2 * MIN && now >= held.nextAt) return true;
    return now >= held.nextAt;
  }

  #start(task: Task, pass: string, now: number): void {
    this.#inFlight = task.key;
    const gen = this.#gen;
    const finish = (apply: () => 'history' | 'tail' | 'state' | 'none'): void => {
      if (gen !== this.#gen) return;
      this.#inFlight = null;
      const checkNow = this.#want?.now ?? now;
      if (this.pass(checkNow) !== pass) return;
      const kind = apply();
      this.#trim();
      if (kind === 'history') {
        this.#historyVersion++;
        this.#tailChangedFrom = Infinity;
      } else if (kind === 'tail') {
        this.#tailVersion++;
      }
      if (kind !== 'none') {
        this.#onChange?.();
        this.#notify();
      }
      this.#pump();
    };

    void this.fetch(task.url, pass).then(
      answer => finish(() => this.#applyAnswer(task, pass, now, answer)),
      () => finish(() => this.#applyError(task, now, 'failed', LIVE_FLOW_FAILED_MS)),
    );
  }

  #applyAnswer(task: Task, pass: string, now: number, answer: LiqAnswer): 'history' | 'tail' | 'state' | 'none' {
    if (isRefusal(answer)) {
      this.#refused = true;
      this.onRefused?.(pass);
      return 'state';
    }
    if (answer.status === 404) {
      if (task.kind === 'tail' || task.kind === 'rollup') {
        this.#featureOff = true;
        return 'state';
      }
      const today = Math.floor(now / DAY) * DAY;
      this.#days.set(task.day, {
        rows: [],
        at: now,
        nextAt: task.day < today ? Infinity : now + LIVE_FLOW_TODAY_MS,
        ok: true,
        none: true,
      });
      return 'history';
    }
    if (answer.status < 200 || answer.status >= 300) {
      const kind = answer.status === 503 ? 'not-ready' : 'failed';
      return this.#applyError(task, now, kind, retryWaitMs(answer));
    }

    if (task.kind === 'tail') {
      const parsed = readLiveFlowTail(answer.body);
      if (!parsed) return this.#applyError(task, now, 'failed', LIVE_FLOW_FAILED_MS);
      const prevRows = this.#tail?.rows ?? [];
      const diffFrom = tailDiffStart(prevRows, parsed.rows);
      const hadFirst = this.#tail?.ok === true;
      if (!hadFirst || parsed.at > (this.#tail?.at ?? -Infinity)) this.#tailMovedAt = now;
      this.#tail = {
        at: parsed.at,
        since: parsed.since,
        labels: parsed.labels,
        rows: parsed.rows,
        fetchedAt: now,
        nextAt: now + LIVE_FLOW_TAIL_MS,
        ok: true,
      };
      if (parsed.since !== null && (this.#since === null || parsed.since < this.#since)) {
        this.#since = parsed.since;
      }
      if (!hadFirst) {
        this.#tailChangedFrom = diffFrom;
        return 'tail';
      }
      if (Number.isFinite(diffFrom)) {
        this.#tailChangedFrom = diffFrom;
        return 'tail';
      }
      return 'none';
    }

    if (task.kind === 'rollup') {
      const parsed = readLiveFlowRollup(answer.body);
      if (!parsed) return this.#applyError(task, now, 'failed', LIVE_FLOW_FAILED_MS);
      this.#rollup = { rows: parsed.rows, fetchedAt: now, nextAt: now + LIVE_FLOW_ROLLUP_MS, ok: true };
      return 'history';
    }

    const parsed = readLiveFlowDay(answer.body, task.dayName);
    if (!parsed) return this.#applyError(task, now, 'failed', LIVE_FLOW_FAILED_MS);
    const today = Math.floor(now / DAY) * DAY;
    const sealed = task.day < today && now >= task.day + DAY + 2 * MIN;
    this.#days.set(task.day, {
      rows: parsed.rows,
      at: now,
      nextAt: sealed ? Infinity : now + LIVE_FLOW_TODAY_MS,
      ok: true,
    });
    return 'history';
  }

  #applyError(task: Task, now: number, status: 'not-ready' | 'failed', waitMs: number): 'state' {
    if (task.kind === 'tail') {
      const prev = this.#tail;
      this.#tail = {
        at: prev?.at ?? 0,
        since: prev?.since ?? null,
        labels: prev?.labels ?? null,
        rows: prev?.rows ?? [],
        fetchedAt: now,
        nextAt: now + waitMs,
        ok: false,
        status,
      };
    } else if (task.kind === 'rollup') {
      const prev = this.#rollup;
      this.#rollup = {
        rows: prev?.rows ?? [],
        fetchedAt: now,
        nextAt: now + waitMs,
        ok: false,
        status,
      };
    } else {
      const prev = this.#days.get(task.day);
      this.#days.set(task.day, {
        rows: prev?.rows ?? [],
        at: now,
        nextAt: now + waitMs,
        ok: false,
        status,
      });
    }
    return 'state';
  }

  /** Keep at most `LIVE_FLOW_DAYS_KEPT` (8) day files, evicting the farthest from view centre first. */
  #trim(): void {
    if (this.#days.size <= LIVE_FLOW_DAYS_KEPT) return;
    const centre = this.#lastCentre;
    const drop = [...this.#days.keys()]
      .filter(day => this.#inFlight !== `day:${day}`)
      .sort((a, b) => Math.abs(b + DAY / 2 - centre) - Math.abs(a + DAY / 2 - centre) || a - b);
    let evictedRows = false;
    while (this.#days.size > LIVE_FLOW_DAYS_KEPT && drop.length) {
      const day = drop.shift()!;
      if (this.#days.get(day)?.rows.length) evictedRows = true;
      this.#days.delete(day);
    }
    if (evictedRows) this.#historyVersion++;
  }
}
