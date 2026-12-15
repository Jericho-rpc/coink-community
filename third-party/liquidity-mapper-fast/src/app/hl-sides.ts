/**
 * Hyperliquid's long and short sides by HyperTracker's groups of wallets (the levels service's `sides.rs`, 2026-11-27), for the Long/Short
 * pane.
 *
 * Hyperliquid publishes no long/short ratio, and in coins its two sides are always equal: every contract has a long and a short holder. Each
 * HyperTracker snapshot of every wallet's BTC position (about every 29 minutes, the positions some 35 minutes old) tells how many wallets are
 * long and how many short, and the dollars on each side: for all wallets, and by HyperTracker's own bands of all-time PnL and of size, each
 * wallet in the bands that snapshot gives it. The service keeps a row per snapshot, placed at the moment it fetched it (`fetchedAt`: when a
 * page could first have shown it), a file per UTC day and a rollup of a row per four hours, all under its paid prefix (free while Plus is).
 *
 * In dollars all wallets together are always half long (every long has a short), so that line is not drawn there; the profitable and the
 * losing traders then sit on opposite sides of 50 % by construction. What a line says is who held each side then: not where price goes.
 */
import type { LsPoint } from '../shared/long-short.ts';
import { usd } from './format.ts';
import { t } from './i18n.ts';
import { nickname } from './trader-names.ts';
import { liqLevelsUrl } from './liq-url.ts';
import { isRefusal, linkedWebFetch, type LiqFetch } from './liq-history.ts';
import { HOLD_PERIODS } from './panes/ls-window.ts';

import type { HlSplit, HlUnit } from './hl-split.ts';

/** `[walletsLong, walletsShort, usdLong, usdShort]`. */
export type HlCell = readonly [number, number, number, number];
/** One snapshot: its times, its mark, all wallets, the eight PnL bands (most profit first) and the eight size bands (smallest first; null when the snapshot's file had none). */
export interface HlRow { asOf: number; createdAt: number; fetchedAt: number; mark: number; all: HlCell; pnl: readonly HlCell[]; size: readonly HlCell[] | null }

const DAY = 86_400_000;
/** A day's rows hold for this long each (a snapshot comes about every 29 minutes): a gap past three of them breaks the line. */
export const HL_PERIOD_MS = 30 * 60_000;
/** The rollup's rows: one per four hours. */
export const HL_ROLLUP_MS = 4 * 3_600_000;
/** Views of up to this many days read the day files (a month is about 900 kB of JSON); wider ones read the rollup. */
export const HL_MAX_DAYS = 31;
/** The day still being written (and the one before, for a while after midnight) is asked again this often; the rollup this often. */
const FRESH_EVERY_MS = 5 * 60_000, ROLLUP_EVERY_MS = 30 * 60_000;
/** A file that could not be read is asked again after this long. */
const FAILED_WAIT_MS = 60_000;
/** Days held at most: the ones farthest from the view go first. */
const DAYS_KEPT = 64;
/** Fixed groups' files held at most: the ones read longest ago go first. */
const FIXED_KEPT = 8;

/** A band: its HyperTracker id and its edges in dollars (null: open). */
export interface HlBand { id: number; lo: number | null; hi: number | null }
/** HyperTracker's all-time PnL bands in the files' order, the most profit first. 8 to 11 are the profitable traders. */
export const PNL_BANDS: readonly HlBand[] = [
  { id: 8, lo: 1e6, hi: null }, { id: 9, lo: 1e5, hi: 1e6 }, { id: 10, lo: 1e4, hi: 1e5 }, { id: 11, lo: 0, hi: 1e4 },
  { id: 12, lo: -1e4, hi: 0 }, { id: 13, lo: -1e5, hi: -1e4 }, { id: 14, lo: -1e6, hi: -1e5 }, { id: 15, lo: null, hi: -1e6 }];
/** HyperTracker's size bands in the files' order, the smallest first (its documentation bands them by perp equity; the files' own equity does not keep to those edges). */
export const SIZE_BANDS: readonly HlBand[] = [
  { id: 16, lo: 0, hi: 250 }, { id: 1, lo: 250, hi: 1e4 }, { id: 2, lo: 1e4, hi: 5e4 }, { id: 3, lo: 5e4, hi: 1e5 },
  { id: 4, lo: 1e5, hi: 5e5 }, { id: 5, lo: 5e5, hi: 1e6 }, { id: 6, lo: 1e6, hi: 5e6 }, { id: 7, lo: 5e6, hi: null }];
const CELL = ['walletsLong', 'walletsShort', 'usdLong', 'usdShort'];

/** The service's files of the long and short sides, beside its levels file (`…/v1/btc/liquidations.json` → `…/v1/plus/btc/…`). */
export function sidesUrls(levelsUrl: string): { day: (day: string) => string; rollup: string } | null {
  const m = /^(.*)\/v1\/([a-z0-9]+)\/liquidations\.json$/.exec(levelsUrl);
  if (!m) return null;
  const base = `${m[1]}/v1/plus/${m[2]}`;
  return { day: day => `${base}/long-short-history/${day}.json`, rollup: `${base}/long-short-history-4h.json` };
}

/** The service's files of the fixed groups (`fixed.rs`, 2026-11-28) beside the sides': the anchors it holds, a day's group, a Monday's. */
export function fixedUrls(levelsUrl: string): { index: string; day: (day: string) => string; week: (day: string) => string } | null {
  const m = /^(.*)\/v1\/([a-z0-9]+)\/liquidations\.json$/.exec(levelsUrl);
  if (!m) return null;
  const base = `${m[1]}/v1/plus/${m[2]}`;
  return { index: `${base}/long-short-fixed.json`, day: day => `${base}/long-short-fixed/${day}.json`, week: day => `${base}/long-short-fixed-week/${day}.json` };
}

/**
 * A fixed group's later snapshot: when a page could first show it, and the sides of the wallets that were +PnL and −PnL at the anchor, wherever
 * their all-time PnL has gone since (HyperTracker sorts every wallet again each snapshot by a PnL that counts its open positions, so a rally
 * alone moves long holders into +PnL; these groups keep their members). A member that closed is in neither side.
 */
export interface HlFixedRow { createdAt: number; fetchedAt: number; pos: HlCell; neg: HlCell }
/** A fixed group's file: a day's (anchored after a UTC midnight, followed 35 days at every snapshot) or a Monday's (a year, a row per 4 hours). */
export interface HlFixed { kind: 'day' | 'week'; anchor: number; fetchedAt: number; members: readonly [number, number]; rows: HlFixedRow[] }
/** The anchors the service holds (each a UTC day's first millisecond) and how many days each kind is followed. */
export interface HlFixedIndex { day: number[]; week: number[]; follow: readonly [number, number] }

const dayOf = (text: unknown): number | null => typeof text === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(text) && Number.isFinite(Date.parse(`${text}T00:00:00Z`)) ? Date.parse(`${text}T00:00:00Z`) : null;

/** The fixed groups' index, checked; null for any other shape. */
export function readFixedIndex(raw: unknown): HlFixedIndex | null {
  if (!raw || typeof raw !== 'object') return null;
  const file = raw as Record<string, unknown>;
  const follow = file.followDays;
  if (file.v !== 1 || !Array.isArray(file.day) || !Array.isArray(file.week) || !Array.isArray(follow) || follow.length !== 2 || !follow.every(n => typeof n === 'number' && n > 0)) return null;
  const days = (list: unknown[]): number[] => list.map(dayOf).filter((d): d is number => d !== null).sort((a, b) => a - b);
  return { day: days(file.day), week: days(file.week), follow: [follow[0] as number, follow[1] as number] };
}

/** A fixed group's file, checked (rows that are not whole left out); null for any other shape. */
export function readFixedFile(raw: unknown): HlFixed | null {
  if (!raw || typeof raw !== 'object') return null;
  const file = raw as Record<string, unknown>;
  const anchor = dayOf(file.anchor), members = file.members;
  if (file.v !== 1 || (file.kind !== 'day' && file.kind !== 'week') || anchor === null || !sameList(file.cell, CELL) || !Array.isArray(file.rows)
    || typeof file.fetchedAt !== 'number' || !Array.isArray(members) || members.length !== 2 || !members.every(n => typeof n === 'number' && n >= 0)) return null;
  const rows: HlFixedRow[] = [];
  for (const row of file.rows) {
    if (!Array.isArray(row) || row.length !== 5) continue;
    const [, createdAt, fetchedAt] = row, pos = cellOf(row[3]), neg = cellOf(row[4]);
    if (typeof createdAt !== 'number' || typeof fetchedAt !== 'number' || !Number.isFinite(fetchedAt) || !pos || !neg) continue;
    rows.push({ createdAt, fetchedAt, pos, neg });
  }
  rows.sort((a, b) => a.fetchedAt - b.fetchedAt);
  return { kind: file.kind, anchor, fetchedAt: file.fetchedAt, members: [members[0] as number, members[1] as number], rows };
}

/** The Monday (00:00 UTC) at or before `t` (1970-01-01 was a Thursday). */
export const mondayOf = (t: number): number => { const d = Math.floor(t / DAY); return (d - (((d + 3) % 7) + 7) % 7) * DAY; };

/**
 * The fixed group a view of [t0, t1] reads: for a view of up to `HL_MAX_DAYS` days the day's group of its first UTC day, for a wider one the
 * Monday's at or before its start. Where the service holds none there (a gap, before its history), the latest one before the view whose
 * following still reaches the view's end, else the earliest inside the view; null when none fits.
 */
export function fixedAnchor(t0: number, t1: number, index: HlFixedIndex): { kind: 'day' | 'week'; day: number } | null {
  const kind = t1 - t0 > HL_MAX_DAYS * DAY ? 'week' : 'day';
  const list = kind === 'day' ? index.day : index.week, follow = (kind === 'day' ? index.follow[0] : index.follow[1]) * DAY;
  const want = kind === 'day' ? Math.floor(t0 / DAY) * DAY : mondayOf(t0);
  if (list.includes(want)) return { kind, day: want };
  const before = list.filter(d => d <= t0 && d + follow >= t1);
  if (before.length) return { kind, day: before[before.length - 1]! };
  const inside = list.find(d => d > t0 && d < t1);
  return inside === undefined ? null : { kind, day: inside };
}

const cellOf = (raw: unknown): HlCell | null =>
  Array.isArray(raw) && raw.length === 4 && raw.every(n => typeof n === 'number' && Number.isFinite(n) && n >= 0) ? raw as unknown as HlCell : null;
const cellsOf = (raw: unknown): HlCell[] | null => {
  if (!Array.isArray(raw) || raw.length !== 8) return null;
  const cells = raw.map(cellOf);
  return cells.every(Boolean) ? cells as HlCell[] : null;
};
const sameList = (raw: unknown, want: readonly (string | number)[]): boolean => Array.isArray(raw) && raw.length === want.length && raw.every((v, i) => v === want[i]);

/**
 * A day's or the rollup's rows, checked: the format, the cells and bands in the order this page reads them, and each row's numbers. A row
 * that is not whole is left out; a file of another shape is none (null).
 */
export function readSidesRows(raw: unknown): HlRow[] | null {
  if (!raw || typeof raw !== 'object') return null;
  const file = raw as Record<string, unknown>;
  if (file.v !== 1 || !sameList(file.cell, CELL) || !sameList(file.pnl, PNL_BANDS.map(b => b.id)) || !sameList(file.size, SIZE_BANDS.map(b => b.id)) || !Array.isArray(file.rows)) return null;
  const rows: HlRow[] = [];
  for (const row of file.rows) {
    if (!Array.isArray(row) || row.length !== 7) continue;
    const [asOf, createdAt, fetchedAt, mark] = row;
    if (![asOf, createdAt, fetchedAt, mark].every(n => typeof n === 'number' && Number.isFinite(n))) continue;
    const all = cellOf(row[4]), pnl = cellsOf(row[5]), size = row[6] === null ? null : cellsOf(row[6]);
    if (!all || !pnl || (row[6] !== null && !size)) continue;
    rows.push({ asOf: asOf as number, createdAt: createdAt as number, fetchedAt: fetchedAt as number, mark: mark as number, all, pnl, size });
  }
  return rows;
}

/** The long share of a cell by wallets or by dollars; null where the side counts hold nothing. */
export function shareOf(cell: HlCell, unit: HlUnit): number | null {
  const long = unit === 'wallets' ? cell[0] : cell[2], short = unit === 'wallets' ? cell[1] : cell[3];
  return long + short > 0 ? long / (long + short) : null;
}

const sum = (cells: readonly HlCell[]): HlCell => {
  const out: [number, number, number, number] = [0, 0, 0, 0];
  for (const c of cells) for (let k = 0; k < 4; k++) out[k]! += c[k]!;
  return out;
};

/** One of Hyperliquid's lines: which group it is, its place on the ramp, and its readings with the counts behind each. */
export interface HlLine {
  /** `all`, `pos` (+PnL), `neg` (−PnL), the fixed groups `posFixed` and `negFixed`, or a band: `pnl<id>`, `size<id>`. */
  key: string;
  /** Its step on the ramp: 0 the least (the most loss, the smallest) to 7 the most. */
  rank: number;
  /** Each snapshot's long share, at its `fetchedAt`. */
  points: LsPoint[];
  /** The cell each point was read from. */
  cells: HlCell[];
  periodMs: number;
  /** A fixed group's: when its members were written down (the anchor snapshot's `fetchedAt`) and how many there were. */
  fixed?: { since: number; members: number };
}

/**
 * Hyperliquid's lines of a split, read from `rows` (oldest first). Everyone, +PnL (bands 8 to 11) and −PnL (12 to 15) by default, everyone
 * left out in dollars (always half long); or each PnL band, or each size band (where a snapshot has them). A snapshot whose group holds no
 * one has no point there.
 */
export function hlLines(rows: readonly HlRow[], split: HlSplit, unit: HlUnit, periodMs: number): HlLine[] {
  if (split === 'off') return [];
  // With the groups fixed, +PnL and −PnL come from their own files (hlFixedLines): everyone alone from here.
  const live = split === 'groups';
  const groups: { key: string; rank: number; of: (r: HlRow) => HlCell | null }[] = split === 'groups' || split === 'fixed'
    ? [
      ...(live ? [{ key: 'pos', rank: 7, of: (r: HlRow) => sum(r.pnl.slice(0, 4)) }] : []),
      ...(unit === 'wallets' ? [{ key: 'all', rank: 4, of: (r: HlRow) => r.all }] : []),
      ...(live ? [{ key: 'neg', rank: 0, of: (r: HlRow) => sum(r.pnl.slice(4)) }] : []),
    ]
    : split === 'pnl'
      ? PNL_BANDS.map((b, i) => ({ key: `pnl${b.id}`, rank: 7 - i, of: (r: HlRow) => r.pnl[i] ?? null }))
      : SIZE_BANDS.map((b, i) => ({ key: `size${b.id}`, rank: i, of: (r: HlRow) => r.size?.[i] ?? null }));
  return groups.map(({ key, rank, of }) => {
    const points: LsPoint[] = [], cells: HlCell[] = [];
    for (const r of rows) {
      const cell = of(r), long = cell && shareOf(cell, unit);
      if (cell && long !== null) { points.push({ t: r.fetchedAt, long }); cells.push(cell); }
    }
    return { key, rank, points, cells, periodMs };
  });
}

/**
 * The fixed groups' two lines (`posFixed` +PnL, `negFixed` −PnL) from their file: each later snapshot's long share of the members that hold a
 * position, by wallets or by dollars, a day's at every snapshot, a Monday's every 4 hours.
 */
export function hlFixedLines(file: HlFixed, unit: HlUnit): HlLine[] {
  const periodMs = file.kind === 'day' ? HL_PERIOD_MS : HL_ROLLUP_MS;
  return ([['posFixed', 7, 0], ['negFixed', 0, 1]] as const).map(([key, rank, which]) => {
    const points: LsPoint[] = [], cells: HlCell[] = [];
    for (const r of file.rows) {
      const cell = which === 0 ? r.pos : r.neg, long = shareOf(cell, unit);
      if (long !== null) { points.push({ t: r.fetchedAt, long }); cells.push(cell); }
    }
    return { key, rank, points, cells, periodMs, fixed: { since: file.fetchedAt, members: file.members[which] } };
  });
}

/** The reading of a line in effect at `time` (the last at or before it, while its hold lasts) and the counts behind it. */
export function hlAt(line: Pick<HlLine, 'points' | 'cells' | 'periodMs'>, time: number): { point: LsPoint; cell: HlCell } | null {
  let lo = 0, hi = line.points.length;
  while (lo < hi) { const mid = (lo + hi) >>> 1; if (line.points[mid]!.t <= time) lo = mid + 1; else hi = mid; }
  const point = line.points[lo - 1], cell = line.cells[lo - 1];
  return point && cell && time < point.t + HOLD_PERIODS * line.periodMs ? { point, cell } : null;
}

const bandOf = (key: string): HlBand | undefined =>
  key.startsWith('pnl') ? PNL_BANDS.find(b => `pnl${b.id}` === key) : key.startsWith('size') ? SIZE_BANDS.find(b => `size${b.id}` === key) : undefined;

/**
 * A group as a newcomer would name it: by what its traders made or lost, or by the size of their accounts; by its nickname where the visitor asked
 * for those (trader-names.ts). Every Plus surface that names a group in words takes it from here.
 */
export function traderName(key: string): string {
  const nick = nickname(key);
  if (nick) return nick;
  const money = (v: number | null): string => `$${usd(Math.abs(v ?? 0))}`;
  const size = SIZE_BANDS.find(b => `size${b.id}` === key);
  if (size) return size.hi === null ? t('{v}+ account', { v: money(size.lo) }) : size.lo === 0 ? t('Under {v} account', { v: money(size.hi) }) : t('{lo}–{hi} account', { lo: money(size.lo), hi: money(size.hi) });
  const band = PNL_BANDS.find(b => `pnl${b.id}` === key);
  if (!band) return key;
  if (band.lo !== null && band.lo >= 0) return band.hi === null ? t('Made {v}+', { v: money(band.lo) }) : band.lo === 0 ? t('Made up to {v}', { v: money(band.hi) }) : t('Made {lo}–{hi}', { lo: money(band.lo), hi: money(band.hi) });
  return band.lo === null ? t('Lost {v}+', { v: money(band.hi) }) : band.hi === 0 ? t('Lost up to {v}', { v: money(band.lo) }) : t('Lost {lo}–{hi}', { lo: money(band.hi), hi: money(band.lo) });
}

/** A line's name in the popup and the table. */
export function hlName(key: string): string {
  if (key === 'all') return t('Everyone');
  if (key === 'pos') return t('+PnL');
  if (key === 'neg') return t('−PnL');
  if (key === 'posFixed') return t('+PnL, fixed');
  if (key === 'negFixed') return t('−PnL, fixed');
  return traderName(key);
}

/**
 * A line's short tag where it ends on the chart: the group, or the band's range in short, its sizes as magnitudes after the sign of the PnL
 * (`+$100K–1M`, `−$0–10K`, `+$1M+`; sizes `$250–10K`, `$5M+`). The edge nearest zero alone tagged the two bands around it `+$0` and `−$0`
 * and the smallest size `$0`, which said nothing (Astra, 2026-12-01).
 */
export function hlTag(key: string): string {
  if (key === 'all') return t('All');
  if (key === 'pos' || key === 'neg') return hlName(key);
  if (key === 'posFixed') return t('+PnL');
  if (key === 'negFixed') return t('−PnL');
  const band = bandOf(key);
  if (!band) return key;
  const size = (v: number): string => usd(Math.abs(v));
  if (key.startsWith('size')) return band.hi === null ? `$${size(band.lo ?? 0)}+` : `$${size(band.lo ?? 0)}–${size(band.hi)}`;
  const sign = (band.lo ?? -1) >= 0 ? '+' : '−', near = Math.min(Math.abs(band.lo ?? Infinity), Math.abs(band.hi ?? Infinity));
  return band.lo === null || band.hi === null ? `${sign}$${size(near)}+` : `${sign}$${size(near)}–${size(Math.max(Math.abs(band.lo), Math.abs(band.hi)))}`;
}

/**
 * Hyperliquid's lines in one ordered ramp of its blue, from the least (the most loss, the smallest) to the most, each theme's steps checked
 * against its surface (dataviz validator, ordinal: one hue, lightness monotone, steps 0.06 apart): darker is more on a light theme, brighter
 * on a dark one. Everyone stands in the middle of the ramp between the losing and the profitable traders. Identity is never the colour
 * alone: each line's end carries its tag, and the readout, popup and table name it.
 */
export const HL_RAMP: { light: readonly string[]; dark: readonly string[] } = {
  light: ['#7cb4fc', '#669de4', '#5187cc', '#3c71b5', '#265c9e', '#0f4887', '#003371', '#001f5c'],
  dark: ['#2d5289', '#40669e', '#537ab4', '#678fca', '#7ba4e1', '#90baf8', '#a6d0ff', '#bbe7ff'],
};
export const hlColor = (line: Pick<HlLine, 'rank'>, dark: boolean): string => (dark ? HL_RAMP.dark : HL_RAMP.light)[Math.max(0, Math.min(7, line.rank))]!;

/** What the reader holds of one file: its rows, when it was asked, whether that answer was read, and whether the service said it has none (404). */
interface Held { rows: HlRow[]; at: number; ok: boolean; none?: boolean }

const dayText = (day: number): string => new Date(day).toISOString().slice(0, 10);

/**
 * The files the pane reads: a view of up to `HL_MAX_DAYS` days its UTC days (the day before its start too, whose last row holds into it),
 * a wider one the rollup. Each file is asked once at a time; past days are held, the newest two asked again every five minutes and the
 * rollup every thirty, a failed file a minute later. Without a pass while Plus is sold nothing is asked; the gate's refusal stops the asking
 * (nothing is drawn, nothing offered).
 */
export class HlSides {
  #days = new Map<number, Held>();
  #rollup: Held | null = null;
  /** The fixed groups' index and the group files read (the newest few). */
  #fixedIndex: { index: HlFixedIndex | null; at: number; ok: boolean } | null = null;
  #fixedFiles = new Map<string, { file: HlFixed | null; at: number; ok: boolean }>();
  #asking = new Set<string>();
  #refused = false;
  #version = 0;
  constructor(private fetch: LiqFetch = linkedWebFetch, private pass: (now: number) => string | null = () => '', private levelsUrl: () => string = liqLevelsUrl) {}

  /** Bumped whenever what is held changes (a file landed, read or not, or a day let go): lines made from the same version are the same. */
  get version(): number { return this.#version; }

  /** Whether a read is under way. */
  get reading(): boolean { return this.#asking.size > 0; }
  /** Whether the service refused the page's pass: nothing more is asked. */
  get refused(): boolean { return this.#refused; }
  /**
   * Whether a file a view of [t0, t1] reads could not be read at its last asking (it is asked again a minute later) and nothing of it is held:
   * not a day the service says it has none of (404: before its history, or a day not written).
   */
  failed(t0: number, t1: number): boolean {
    const bad = (held: Held | null | undefined): boolean => !!held && !held.ok && !held.none && !held.rows.length;
    if (t1 - t0 > HL_MAX_DAYS * DAY) return bad(this.#rollup);
    for (let day = Math.floor(t0 / DAY) * DAY; day <= t1; day += DAY) if (bad(this.#days.get(day))) return true;
    return false;
  }

  /** Ask for what a view of [t0, t1] needs and is not held fresh as of `now`; `changed` is called when an answer lands. */
  ensure(t0: number, t1: number, now: number, changed: () => void): void {
    const urls = sidesUrls(this.levelsUrl()), pass = this.pass(now);
    if (!urls || pass === null || this.#refused) return;
    if (t1 - t0 > HL_MAX_DAYS * DAY) {
      this.#ask('rollup', urls.rollup, pass, now, ROLLUP_EVERY_MS, this.#rollup, held => { this.#rollup = held; }, changed);
      return;
    }
    const today = Math.floor(now / DAY) * DAY;
    for (let day = Math.floor(t0 / DAY) * DAY - DAY; day <= Math.min(t1, now); day += DAY) {
      this.#ask(`day:${day}`, urls.day(dayText(day)), pass, now, day >= today - DAY ? FRESH_EVERY_MS : Infinity, this.#days.get(day) ?? null, held => { this.#days.set(day, held); }, changed);
    }
    if (this.#days.size > DAYS_KEPT) {
      const mid = (t0 + t1) / 2, far = [...this.#days.keys()].sort((a, b) => Math.abs(b - mid) - Math.abs(a - mid));
      for (const day of far.slice(0, this.#days.size - DAYS_KEPT)) this.#days.delete(day);
      this.#version++;
    }
  }

  #ask(key: string, url: string, pass: string, now: number, every: number, held: Held | null, keep: (held: Held) => void, changed: () => void): void {
    if (this.#asking.has(key) || (held && now - held.at < (held.ok ? every : FAILED_WAIT_MS))) return;
    this.#asking.add(key);
    const kept = held?.rows ?? [];
    void this.fetch(url, pass).then(answer => {
      if (isRefusal(answer)) { this.#refused = true; return; }
      const rows = answer.status >= 200 && answer.status < 300 ? readSidesRows(answer.body) : null;
      keep({ rows: rows ?? kept, at: now, ok: rows !== null, ...(answer.status === 404 ? { none: true } : {}) });
    }, () => keep({ rows: kept, at: now, ok: false })).finally(() => { this.#asking.delete(key); this.#version++; changed(); });
  }

  /**
   * Ask for the fixed group a view of [t0, t1] reads (`fixedAnchor`): the index every five minutes, then that group's file, again every five
   * minutes while the service still follows the group and once after; `changed` is called when an answer lands.
   */
  ensureFixed(t0: number, t1: number, now: number, changed: () => void): void {
    const urls = fixedUrls(this.levelsUrl()), pass = this.pass(now);
    if (!urls || pass === null || this.#refused) return;
    const kept = this.#fixedIndex;
    this.#askRaw('fixed-index', urls.index, pass, now, FRESH_EVERY_MS, kept, raw => {
      const index = raw === undefined ? null : readFixedIndex(raw);
      this.#fixedIndex = { index: index ?? kept?.index ?? null, at: now, ok: index !== null };
    }, changed);
    const index = this.#fixedIndex?.index, pick = index && fixedAnchor(t0, t1, index);
    if (!index || !pick) return;
    const key = `${pick.kind}:${pick.day}`, held = this.#fixedFiles.get(key) ?? null;
    const following = now < pick.day + (pick.kind === 'day' ? index.follow[0] : index.follow[1]) * DAY + 3_600_000;
    const url = pick.kind === 'day' ? urls.day(dayText(pick.day)) : urls.week(dayText(pick.day));
    this.#askRaw(`fixed:${key}`, url, pass, now, following ? FRESH_EVERY_MS : Infinity, held, raw => {
      const file = raw === undefined ? null : readFixedFile(raw);
      this.#fixedFiles.delete(key);
      this.#fixedFiles.set(key, { file: file ?? held?.file ?? null, at: now, ok: file !== null });
      for (const old of [...this.#fixedFiles.keys()].slice(0, Math.max(0, this.#fixedFiles.size - FIXED_KEPT))) this.#fixedFiles.delete(old);
    }, changed);
  }

  /** The fixed group a view of [t0, t1] reads, once its file is held; null before (or where there is none). */
  fixed(t0: number, t1: number): HlFixed | null {
    const index = this.#fixedIndex?.index, pick = index && fixedAnchor(t0, t1, index);
    return pick ? this.#fixedFiles.get(`${pick.kind}:${pick.day}`)?.file ?? null : null;
  }

  /** A file other than the sides': its JSON (undefined when it could not be had) handed to `keep`. */
  #askRaw(key: string, url: string, pass: string, now: number, every: number, held: { at: number; ok: boolean } | null, keep: (raw: unknown) => void, changed: () => void): void {
    if (this.#asking.has(key) || (held && now - held.at < (held.ok ? every : FAILED_WAIT_MS))) return;
    this.#asking.add(key);
    void this.fetch(url, pass).then(answer => {
      if (isRefusal(answer)) { this.#refused = true; return; }
      keep(answer.status >= 200 && answer.status < 300 ? answer.body : undefined);
    }, () => keep(undefined)).finally(() => { this.#asking.delete(key); this.#version++; changed(); });
  }

  /** The rows a view of [t0, t1] draws (with those in force at its start), oldest first, once each, and the period they hold for. */
  rows(t0: number, t1: number): { rows: HlRow[]; periodMs: number } {
    if (t1 - t0 > HL_MAX_DAYS * DAY) {
      const from = t0 - HOLD_PERIODS * HL_ROLLUP_MS;
      return { rows: (this.#rollup?.rows ?? []).filter(r => r.fetchedAt >= from && r.fetchedAt <= t1), periodMs: HL_ROLLUP_MS };
    }
    const from = t0 - HOLD_PERIODS * HL_PERIOD_MS, seen = new Set<number>(), rows: HlRow[] = [];
    for (let day = Math.floor(t0 / DAY) * DAY - DAY; day <= t1; day += DAY) {
      for (const r of this.#days.get(day)?.rows ?? []) {
        if (r.fetchedAt < from || r.fetchedAt > t1 || seen.has(r.createdAt)) continue;
        seen.add(r.createdAt); rows.push(r);
      }
    }
    rows.sort((a, b) => a.fetchedAt - b.fetchedAt);
    return { rows, periodMs: HL_PERIOD_MS };
  }

  /**
   * The rows a view of [t0, t1] reads, over whole UTC days (the day before its first too) or the whole rollup, oldest first: a view that moves
   * within them gets the same rows, so lines made from them (with `version`) stay the same while it does. The drawing leaves out what is not
   * in view.
   */
  rowsAround(t0: number, t1: number): { rows: HlRow[]; periodMs: number } {
    if (t1 - t0 > HL_MAX_DAYS * DAY) return { rows: this.#rollup?.rows ?? [], periodMs: HL_ROLLUP_MS };
    const seen = new Set<number>(), rows: HlRow[] = [];
    for (let day = Math.floor(t0 / DAY) * DAY - DAY; day <= t1; day += DAY) {
      for (const r of this.#days.get(day)?.rows ?? []) if (!seen.has(r.createdAt)) { seen.add(r.createdAt); rows.push(r); }
    }
    rows.sort((a, b) => a.fetchedAt - b.fetchedAt);
    return { rows, periodMs: HL_PERIOD_MS };
  }
}
