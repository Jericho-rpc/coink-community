import { TIMEFRAMES } from '../../shared/series.ts';
import { LIQUIDATIONS_PER_ANSWER, type Liquidation } from '../../shared/liquidations.ts';
import { PRINTS_PER_ANSWER, type Print } from '../../shared/prints.ts';
import type { FlowMinutesFrame, FlowMinutesSeries } from '../../shared/flow.ts';
import type { Bar } from '../footprint/types.ts';
import type { DataSource, FootprintResponse } from '../source.ts';
import { addRow, addRows, addTotals, CHART_HOUR, eachFlowMinute, fileStarts, liquidationsIn, printsIn, readChartFile, type ChartBlock, type NameOf, type OlderBar, type OlderBars, type OlderRow } from './chart-files.ts';

/**
 * Older history on the chart (Plus, 2026-12-07): the flow, the bars, the footprint, the large trades and the liquidations before what the page's
 * source holds (a day in a page, a week on a server), back to 2026-11-01, for BTC and the markets the history recorder records. It answers
 * the source's own questions: from the source as far back as the source itself recorded every minute (`#split`, a whole hour), from the
 * recorder's files before that, so nothing counts twice and no pane knows. Without a membership, or where the files cannot be had, the answer
 * is the source's own. The files are read under a secret link that changes every 12 hours (the recorder's docs/chart-history-2026-12-07.md).
 */

const MINUTE = 60_000, HOUR = CHART_HOUR, DAY = 24 * HOUR;
const LINK = /^\/v1\/d\/[A-Za-z0-9_-]{43}\/$/;
/** The list of what is built is read again after this long; the link it gave is good for at least twelve hours. */
const REFRESH_MS = 20 * MINUTE, LINK_MS = 11 * HOUR;
/** After a failure nothing more is asked for this long. */
const REST_MS = 20_000;
/** How long the hour where the source's own recording takes over stands before it is looked up again. */
const SPLIT_MS = MINUTE;
const SOURCE_REACH_MS = 8 * DAY;
/** The most one answer adds up: bars without rows and with them, on 15-minute files and on one-minute ones. */
const MOST = { sums: { wide: 40 * DAY, fine: 4 * DAY }, rows: { wide: 5 * DAY, fine: 12 * HOUR } };
const WIDE_MS = 15 * MINUTE;
/** The minutes of flow held at most. */
const FLOW_MS = { phone: 20 * DAY, desktop: 62 * DAY };
const CACHE_BYTES = { phone: 24 << 20, desktop: 96 << 20 };
/** A window longer than this takes the hour's hundred largest trades, not its thousand. */
const FINE_PRINTS_MS = 4 * DAY;
/** A liquidation may be put into its hour this long after it. */
const LATE_MS = 2 * DAY;
/** An hour with this many minutes recorded is a whole one. */
const WHOLE = 55;
/** The sums' row size (`SUMS_ROW_STEP`): a source from before them merges each bar into one. */
const SUMS_STEP = 1_000_000;
/** Rows where the source has none of its own to agree with. */
const ROW_STEP = 4;

/** The markets the recorder records. */
const MARKETS = ['binance:BTCUSDT', 'binancespot:BTCUSDT', 'bybit:BTCUSDT', 'bybitspot:BTCUSDT', 'okx:BTC-USDT-SWAP', 'okxspot:BTC-USDT', 'bitget:BTCUSDT', 'bitgetspot:BTCUSDT', 'coinbase:BTC-USD', 'deribit:BTC-PERPETUAL', 'hyperliquid:BTC-PERP'] as const;
/** Binance's spot market, which a server's trades name otherwise than its book. */
const SPOT = { archived: 'binancespot:BTCUSDT', server: 'binance:BTCUSDT:spot' } as const;

export interface ChartHistoryOptions {
  /** The folder of the members' list (`…/v1/data/btc`). */
  base: string;
  /** The pass of a membership that opens it, or null. */
  pass: () => string | null;
  /** Whether there is no such membership, rather than one whose pass is being renewed: what was read with it is let go at once. */
  gone?: () => boolean;
  phone?: boolean;
  fetch?: (url: string, init?: RequestInit) => Promise<Response>;
  now?: () => number;
}

interface Info { first: number; through: number; spans: Readonly<Record<string, number>>; link: string; at: number; member: number }
interface HeldFile { file: Promise<Map<number, ChartBlock>>; through: number; final: boolean; bytes: number }
type Own = Pick<DataSource, 'footprint' | 'prints' | 'liquidations' | 'flowMinutes'>;

export class ChartHistory {
  /** Older history can be had now, or no longer: what was answered without it is asked again. */
  onChange: () => void = () => undefined;
  readonly #own: Own;
  readonly #fetch: (url: string, init?: RequestInit) => Promise<Response>;
  readonly #now: () => number;
  #info: Info | null = null;
  /** Counts the memberships: what was asked for under one that is gone is not used. */
  #member = 0;
  #reading: Promise<void> | null = null;
  /** The pass the recorder refused, not shown to it again. */
  #refused: string | null = null;
  #restUntil = 0; #retry: ReturnType<typeof setTimeout> | null = null;
  #files = new Map<string, HeldFile>(); #bytes = 0;
  #splitAt: { at: number; hour: Promise<number> } | null = null;

  constructor(private readonly source: DataSource, private readonly options: ChartHistoryOptions) {
    this.#fetch = options.fetch ?? ((url, init) => fetch(url, init));
    this.#now = options.now ?? Date.now;
    this.#own = { footprint: source.footprint.bind(source), prints: source.prints.bind(source), ...(source.liquidations ? { liquidations: source.liquidations.bind(source) } : {}), ...(source.flowMinutes ? { flowMinutes: source.flowMinutes.bind(source) } : {}) };
    source.footprint = (inst, tf, from, to, rowStep, cuts, budget, venues, sums, priority) => this.#footprint(inst, tf, from, to, rowStep, cuts, budget, venues, sums, priority);
    source.prints = (from, to, min) => this.#prints(from, to, min);
    if (this.#own.liquidations) source.liquidations = (from, to, min) => this.#liquidations(from, to, min);
    if (this.#own.flowMinutes) source.flowMinutes = (ids, from, to) => this.#flowMinutes(ids, from, to);
    this.memberChanged();
  }

  /** Where the older history begins, while it can be had. */
  get first(): number | null { return this.#known()?.first ?? null; }
  /** Where its flow does, a minute at a time. */
  get flowFirst(): number | null { const info = this.#known(); return info ? Math.max(info.first, this.#now() - this.#flowMs) : null; }
  get #flowMs(): number { return FLOW_MS[this.options.phone ? 'phone' : 'desktop']; }

  /** The membership may have changed. */
  memberChanged(): void {
    if (this.options.pass() !== null) { void this.#refresh(); return; }
    this.#refused = null;
    if (!(this.options.gone?.() ?? true)) return;
    this.#member++; this.#reading = null; this.#files.clear(); this.#bytes = 0; this.#set(null);
  }

  // ---- What is built, and the link -----------------------------------------------------------------------------------------------------

  #known(): Info | null {
    const age = this.#info ? this.#now() - this.#info.at : Infinity;
    if (age >= REFRESH_MS) void this.#refresh();
    // A link that ran out (a page that slept): the next one read is a change.
    if (age >= LINK_MS) this.#info = null;
    return this.#info;
  }

  #set(info: Info | null): void {
    const had = this.#info !== null;
    this.#info = info;
    if (had === (info !== null)) return;
    // A source that keeps no older flow has some while there are files of it.
    if (!this.#own.flowMinutes) { if (info) this.source.flowMinutes = (ids, from, to) => this.#flowMinutes(ids, from, to); else delete this.source.flowMinutes; }
    this.onChange();
  }

  #refresh(): Promise<void> {
    const pass = this.options.pass();
    if (pass === null || pass === this.#refused || this.#now() < this.#restUntil) return Promise.resolve();
    if (this.#reading) return this.#reading;
    const reading: Promise<void> = this.#read(pass, this.#member).catch(() => this.#rest()).finally(() => { if (this.#reading === reading) this.#reading = null; });
    return this.#reading = reading;
  }

  async #read(pass: string, member: number): Promise<void> {
    const answer = await this.#fetch(`${this.options.base}/latest.json`, { cache: 'no-store', signal: AbortSignal.timeout(15_000), headers: { authorization: `Bearer ${pass}` } });
    if (member !== this.#member) return;
    if (answer.status === 403) { this.#refused = pass; this.#set(null); return; }
    if (!answer.ok) throw new Error(`the chart history answered ${answer.status}`);
    const { first, through, sets, link } = await answer.json() as { first?: unknown; through?: unknown; sets?: unknown; link?: unknown };
    const spans = sets as Record<string, number>, whole = (v: unknown): v is number => typeof v === 'number' && Number.isInteger(v) && v > 0;
    if (!whole(first) || !whole(through) || typeof link !== 'string' || !LINK.test(link) || !sets || typeof sets !== 'object' || !Object.values(spans).every(whole)) throw new Error('the chart history answered something else');
    if (member !== this.#member) return;
    this.#set({ first, through, spans, link: new URL(link, this.options.base).href, at: this.#now(), member });
  }

  /** Something failed: nothing more is asked for a while, and then what was answered without it is asked again. */
  #rest(): void {
    this.#restUntil = this.#now() + REST_MS;
    if (this.#retry) return;
    this.#retry = setTimeout(() => { this.#retry = null; void this.#refresh().then(() => { if (this.#info) this.onChange(); }); }, 3 * REST_MS);
    (this.#retry as { unref?: () => void }).unref?.();
  }

  // ---- Files ---------------------------------------------------------------------------------------------------------------------------

  #file(info: Info, set: string, start: number): Promise<Map<number, ChartBlock>> {
    const key = `${set}/${start}`, held = this.#files.get(key);
    if (held) {
      this.#files.delete(key);
      // One that hours are still added to is another with each.
      if (held.final || held.through === info.through) { this.#files.set(key, held); return held.file; }
      this.#bytes -= held.bytes;
    }
    if (this.#now() < this.#restUntil) return Promise.reject(new Error('the chart history did not answer'));
    const entry: HeldFile = { file: this.#load(info, key, start), through: info.through, final: info.through >= start + info.spans[set]! + (set === 'cliq' ? LATE_MS : 0), bytes: 0 };
    this.#files.set(key, entry);
    entry.file.then(blocks => {
      if (this.#files.get(key) !== entry) return;
      for (const b of blocks.values()) for (const c of b.columns) entry.bytes += c.byteLength;
      this.#bytes += entry.bytes;
      for (const [old, file] of this.#files) { if (this.#bytes <= CACHE_BYTES[this.options.phone ? 'phone' : 'desktop']) break; if (old !== key && file.bytes) { this.#files.delete(old); this.#bytes -= file.bytes; } }
    }, () => { if (this.#files.get(key) === entry) this.#files.delete(key); this.#rest(); });
    return entry.file;
  }

  async #load(info: Info, name: string, start: number): Promise<Map<number, ChartBlock>> {
    const answer = await this.#fetch(`${info.link}btc/${name}.bin`, { signal: AbortSignal.timeout(30_000) });
    if (answer.status === 404) return new Map();
    // A link that ran out: the list gives the next one.
    if (answer.status === 403 && this.#info === info) info.at = -Infinity;
    if (!answer.ok) throw new Error(`the chart history answered ${answer.status}`);
    return readChartFile(await answer.arrayBuffer(), start);
  }

  /** A set's hours that meet [from, to), oldest first. */
  async #blocks(info: Info, set: string, from: number, to: number): Promise<ChartBlock[]> {
    const span = info.spans[set], a = Math.max(from, info.first), b = Math.min(to, info.through);
    if (!span || !(b > a)) return [];
    const ended = (): void => { if (info.member !== this.#member) throw new Error('the membership ended'); };
    ended();
    const files = await Promise.all(fileStarts(span, a, b).map(start => this.#file(info, set, start)));
    ended();
    return files.flatMap(f => [...f.values()]).filter(block => block.hour < to && block.hour + HOUR > from).sort((a, b) => a.hour - b.hour);
  }

  #names(ids: readonly string[]): NameOf {
    const asked = new Set(ids);
    return archived => archived === SPOT.archived && asked.has(SPOT.server) ? SPOT.server : asked.has(archived) ? archived : undefined;
  }
  #every: NameOf = archived => archived === SPOT.archived && this.source.kind === 'server' ? SPOT.server : archived;

  // ---- Where the source's own recording takes over ----------------------------------------------------------------------------------------

  /**
   * The hour from which the source answers: the one after the first it recorded whole (its recordings' start moves on with the clock), or where
   * the files end. A page that was closed for a while takes over after the last gap its recordings have, which the files fill; a server counts
   * markets the files lack, so it answers all it has.
   */
  #split(info: Info): Promise<number> {
    const now = this.#now();
    if (!this.#splitAt || now - this.#splitAt.at >= SPLIT_MS * (this.source.kind === 'server' ? 5 : 1)) {
      const from = Math.floor((now - SOURCE_REACH_MS) / HOUR) * HOUR;
      const hour = this.#own.footprint(MARKETS.join(','), '1h', from, Math.ceil(now / HOUR) * HOUR, SUMS_STEP, [], undefined, false, true, 'high').then(answer => {
        const held = new Set(answer.bars.filter(b => (b.minutes ?? 0) >= WHOLE).map(b => b.t)), last = Math.max(...held);
        if (!held.size) return Infinity;
        let first = last;
        if (this.source.kind === 'server') first = Math.min(...held); else while (held.has(first - HOUR)) first -= HOUR;
        return first + (first < last ? HOUR : 0);
      }, () => Infinity);
      this.#splitAt = { at: now, hour };
    }
    return this.#splitAt.hour.then(hour => Math.min(hour, info.through));
  }

  // ---- The questions ---------------------------------------------------------------------------------------------------------------------

  async #footprint(...args: Parameters<DataSource['footprint']>): Promise<FootprintResponse> {
    const [inst, tf, from, to, rowStep, cuts, budget, venues, sums, priority] = args, info = this.#known(), tfMs = TIMEFRAMES[tf];
    // Rows asked with no budget are about the source's own recording alone (the traps read it on its finest).
    if (!info || !tfMs || (budget === undefined && rowStep < SUMS_STEP) || to <= info.first || !(to > from)) return this.#own.footprint(...args);
    const hour = await this.#split(info), bar = Math.ceil(hour / tfMs) * tfMs, split = bar <= info.through ? bar : hour;
    if (from >= split) return this.#own.footprint(...args);
    const past = to <= split;
    const live = past ? await this.#grid(args) : await this.#own.footprint(inst, tf, split, to, rowStep, cuts, budget, venues, sums, priority);
    // The source answered only its newest part: what is before it is asked for next.
    if (!past && live.from !== undefined && live.from > split) return live;
    try {
      const older = await this.#older(info, inst.split(',').filter(Boolean), tfMs, from, past ? to : split, rowStep, sums === true, live);
      return { ...live, ...older };
    } catch (error) {
      if (past) throw error;
      return { ...live, from: split };
    }
  }

  #gridHeld: { key: string; at: number; answer: Promise<FootprintResponse> } | null = null;
  /** The source's answer about no minute at all: its rows' height and what its bars carry. */
  #grid([inst, tf, , , rowStep, cuts, budget, venues, sums, priority]: Parameters<DataSource['footprint']>): Promise<FootprintResponse> {
    const key = JSON.stringify([inst, tf, rowStep, cuts, venues, sums]), now = this.#now();
    if (this.#gridHeld?.key !== key || now - this.#gridHeld.at >= SPLIT_MS) {
      const held = this.#gridHeld = { key, at: now, answer: this.#own.footprint(inst, tf, 0, 1, rowStep, cuts, budget, venues, sums, priority) };
      held.answer.catch(() => { if (this.#gridHeld === held) this.#gridHeld = null; });
    }
    return this.#gridHeld.answer;
  }

  /** The bars of [from, to) from the files, put before the source's. */
  async #older(info: Info, ids: string[], tfMs: number, from: number, to: number, rowStep: number, sums: boolean, live: FootprintResponse): Promise<Pick<FootprintResponse, 'step' | 'fine' | 'bars' | 'from' | 'venues'>> {
    const wide = tfMs % WIDE_MS === 0 && to % WIDE_MS === 0, most = MOST[sums ? 'sums' : 'rows'][wide ? 'wide' : 'fine'];
    const back = to - from > most ? Math.floor((to - most) / tfMs) * tfMs : from, reach = back <= info.first ? from : Math.max(from, back), unit = wide ? 15 : 1;
    const step = live.step > 0 ? live.step : ROW_STEP * Math.max(1, Math.round(rowStep / ROW_STEP)), names = this.#names(ids), bars: OlderBars = new Map();
    const [totals, rows] = await Promise.all([this.#blocks(info, wide ? 'cwide' : 'cbars', reach, to), sums ? [] : this.#blocks(info, wide ? 'crowswide' : 'crows', reach, to)]);
    for (const b of totals) addTotals(bars, b, unit, names, reach, to, tfMs);
    for (const b of rows) addRows(bars, b, unit, names, reach, to, tfMs, step);
    const venues = sums || ids.length < 2 ? null : [...live.venues ?? []], after: Bar[] = [];
    for (const bar of live.bars) {
      const cut = bars.get(bar.t);
      // The bar the two meet in.
      if (cut) bars.set(bar.t, joined(cut, bar, step, venues)); else after.push(bar);
    }
    const before = [...bars.values()].sort((a, b) => a.t - b.t).map(b => barOf(b, step, sums, venues));
    return { step: sums ? live.step : step, fine: live.fine > 0 ? live.fine : ROW_STEP, bars: [...before, ...after], from: reach, ...(venues ? { venues } : {}) };
  }

  async #prints(from: number, to: number, min?: number): Promise<Print[]> {
    const info = this.#known();
    if (!info || to <= info.first) return this.#own.prints(from, to, min);
    const split = await this.#split(info);
    if (from >= split) return this.#own.prints(from, to, min);
    const end = Math.min(to, split), list: Print[] = [];
    const [own, blocks] = await Promise.all([to > split ? this.#own.prints(split, to, min) : [], this.#blocks(info, end - from > FINE_PRINTS_MS ? 'cbigwide' : 'cbig', from, end).catch(() => null)]);
    // Files that cannot be read now hide nothing the source recorded.
    if (!blocks) return this.#own.prints(from, to, min);
    for (const b of blocks) printsIn(b, this.#every, from, end, min ?? 0, list);
    return largest([...list, ...own], PRINTS_PER_ANSWER);
  }

  async #liquidations(from: number, to: number, min?: number): Promise<Liquidation[]> {
    const info = this.#known(), own = this.#own.liquidations!;
    if (!info || to <= info.first) return own(from, to, min);
    const split = await this.#split(info);
    if (from >= split) return own(from, to, min);
    const end = Math.min(to, split), list: Liquidation[] = [];
    const [rest, blocks] = await Promise.all([to > split ? own(split, to, min) : [], this.#blocks(info, 'cliq', from, end).catch(() => null)]);
    if (!blocks) return own(from, to, min);
    for (const b of blocks) liquidationsIn(b, this.#every, from, end, min ?? 0, list);
    return largest([...list, ...rest], LIQUIDATIONS_PER_ANSWER);
  }

  /** Minutes of flow: the files' up to where the source's own begin, market by market, and none traded where neither has any (as a server's are). */
  async #flowMinutes(ids: string[], from: number, to: number): Promise<FlowMinutesFrame> {
    const start = Math.floor(from / MINUTE) * MINUTE, end = Math.ceil(to / MINUTE) * MINUTE, info = this.#known();
    const own = this.#own.flowMinutes ? await this.#own.flowMinutes(ids, from, to) : { from: start, to: end, instruments: [] };
    if (!info || start >= info.through || end <= info.first) return own;
    const most = end - this.#flowMs, a = Math.max(start, info.first, most), n = (end - a) / MINUTE;
    if (!(n > 0)) return own;
    let blocks: ChartBlock[];
    try { blocks = await this.#blocks(info, 'cflow', a, Math.min(end, info.through)); } catch (error) { if (this.#own.flowMinutes) return own; throw error; }
    const held = new Map<string, FlowMinutesSeries>(), firsts = new Map<string, number>(), mine = new Map(own.instruments.map(s => [s.id, s]));
    const series = (id: string): FlowMinutesSeries => {
      let s = held.get(id);
      if (!s) { s = { id, t0: a, buy: new Float32Array(n), sell: new Float32Array(n), px: new Float32Array(n), lo: new Float32Array(n), hi: new Float32Array(n) }; held.set(id, s); }
      return s;
    };
    for (const b of blocks) eachFlowMinute(b, this.#names(ids), a, end, (id, t, buy, sell, px) => {
      const s = series(id), i = (t - a) / MINUTE, delta = buy - sell;
      if (!firsts.has(id) || i < firsts.get(id)!) firsts.set(id, i);
      s.buy[i] = buy; s.sell[i] = sell; s.px[i] = px;
      // How far the running delta went inside the minute is not kept: as far as it ended.
      s.lo[i] = Math.min(0, delta); s.hi[i] = Math.max(0, delta);
    });
    const out: FlowMinutesSeries[] = own.instruments.filter(s => !held.has(s.id));
    for (const [id, s] of held) {
      const after = mine.get(id), first = firsts.get(id)!;
      if (after && after.t0 <= a + first * MINUTE) { out.push(after); continue; }
      const cols = ['buy', 'sell', 'px', 'lo', 'hi'] as const;
      if (after) for (const k of cols) s[k].set(after[k].subarray(0, Math.max(0, n - (after.t0 - a) / MINUTE)), (after.t0 - a) / MINUTE);
      out.push({ id, t0: a + first * MINUTE, buy: s.buy.subarray(first), sell: s.sell.subarray(first), px: s.px.subarray(first), lo: s.lo.subarray(first), hi: s.hi.subarray(first) });
    }
    return { from: a === most ? a : start, to: end, instruments: out };
  }
}

/** The `most` largest, oldest first. */
function largest<T extends { t: number; usd: number }>(list: T[], most: number): T[] {
  if (list.length > most) list = list.sort((a, b) => b.usd - a.usd).slice(0, most);
  return list.sort((a, b) => a.t - b.t);
}

/** The bar the files and the source meet in: the two added up. */
function joined(older: OlderBar, bar: Bar, step: number, venues: readonly string[] | null): OlderBar {
  older.buy += bar.buyUsd; older.sell += bar.sellUsd; older.buyCoin += bar.buyCoin ?? 0; older.sellCoin += bar.sellCoin ?? 0; older.minutes += bar.minutes ?? 0;
  if (bar.stats) { older.buyN += bar.stats.buyN; older.sellN += bar.stats.sellN; for (let i = 0; i < 8; i++) { older.sizes[i]! += bar.stats.buy[i]!; older.sizes[8 + i]! += bar.stats.sell[i]!; } }
  else older.complete = false;
  bar.rows.forEach(([price, buy, sell], i) => {
    const row = Math.round(price / step), parts = venues ? bar.venueRows?.[i] : undefined;
    if (!parts) { addRow(older.rows, row, null, buy, sell); return; }
    for (let k = 0; k < parts.length; k += 3) addRow(older.rows, row, venues![parts[k]!] ?? null, parts[k + 1]!, parts[k + 2]!);
  });
  return older;
}

/** A bar as a source answers it. `venues`: the answer's markets, which its rows' parts name by place (those not in it yet are put in). */
function barOf(b: OlderBar, step: number, sums: boolean, venues: string[] | null): Bar {
  const rows: [number, OlderRow][] = sums ? [] : [...b.rows].sort((x, y) => x[0] - y[0]);
  const place = (id: string): number => { const i = venues!.indexOf(id); return i >= 0 ? i : venues!.push(id) - 1; };
  return {
    t: b.t, rows: rows.map(([row, c]) => [row * step, c.buy, c.sell]), buyUsd: b.buy, sellUsd: b.sell, minutes: b.minutes, older: true,
    ...(b.complete ? { stats: { buyN: b.buyN, sellN: b.sellN, buy: [...b.sizes.subarray(0, 8)], sell: [...b.sizes.subarray(8)] } } : {}),
    ...(sums ? { buyCoin: b.buyCoin, sellCoin: b.sellCoin } : {}),
    ...(venues ? { venueRows: rows.map(([, c]) => [...c.parts].flatMap(([id, [buy, sell]]) => [place(id), buy, sell])) } : {}),
  };
}
