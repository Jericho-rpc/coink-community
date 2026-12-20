import { addRows, eachFlowMinute, fileStarts, liquidationsIn, printsIn, readChartFile, type ChartBlock, type OlderBars } from '../../app/archive/chart-files.ts';
import { readHistRows, readIndex, readRollup, subtractRows, type HistPart, type HistRow, type LiqFamily } from '../../app/liq-rows.ts';
import { BLOCK_MS, DOT_GROUP, parseDay, parseDots, parseIndex, type PositionsDay, type PositionsDots } from '../../app/positions/format.ts';
import type { Liquidation } from '../../shared/liquidations.ts';
import type { Print } from '../../shared/prints.ts';
import { AskError, choice, count, fit, minuteTime, secondTime, sig, smallest, timeOf, usd, MAX_BARS, MAX_EVENTS, MIN_ORDER_USD, TIMEFRAMES, type Args } from './mcp-ask.mts';
import type { McpToolResult } from './mcp.mts';
import type { Upstream } from './member-upstream.mts';

/**
 * A member's questions, answered: what Plus opens on the page (the liquidation levels' history and its trader groups, the positions traders
 * opened, Bitcoin's older trade history), each as a short answer an AI can read, never the files themselves. It runs in member-worker.mts.
 */
const MINUTE = 60_000, HOUR = 60 * MINUTE, DAY = 24 * HOUR;
/** The first day the levels' history holds. */
export const LEVELS_FROM = Date.UTC(2026, 2, 25);
const LONGEST_MS = 31 * DAY;
const AT_ONCE = 4;
const dayOf = (t: number): number => Math.floor(t / DAY) * DAY;
const dayText = (t: number): string => new Date(t).toISOString().slice(0, 10);
const millions = (x: number): number => Number((x / 1e6).toFixed(x >= 1e8 ? 1 : 2));

/** `each` of `items`, `AT_ONCE` at a time, in their order. */
async function several<T, R>(items: readonly T[], each: (item: T) => Promise<R>): Promise<R[]> {
  const out: R[] = new Array<R>(items.length);
  let next = 0;
  const work = async (): Promise<void> => { while (next < items.length) { const i = next++; try { out[i] = await each(items[i]!); } catch (error) { next = items.length; throw error; } } };
  await Promise.all(Array.from({ length: Math.min(AT_ONCE, items.length) }, work));
  return out;
}

/** The stretch asked: `from` and `to`, by default the last `days`; never in the future, at most `longest`. */
function span(args: Args, now: number, days: number, longest: number): { from: number; to: number } {
  const to = Math.min(timeOf(args.to, 'to') ?? now, now), from = timeOf(args.from, 'from') ?? to - days * DAY;
  if (!(to > from)) throw new AskError('the window is empty: from must be before to, and not in the future');
  if (to - from > longest + MINUTE) throw new AskError(`at most ${Math.round(longest / DAY)} days in one question; ask for them one stretch at a time`);
  return { from, to };
}
/** A distance from the price in percent. */
function distance(value: unknown, fallback: number): number {
  const v = value === undefined || value === null || value === '' ? fallback : Number(value);
  if (!(v >= 0.25 && v <= 25)) throw new AskError('within_pct must be from 0.25 to 25');
  return v;
}

// ---- The levels ------------------------------------------------------------------------------------------------------------------------

const TRADERS = ['everyone', 'profitable', 'losing'] as const, KINDS = ['liquidations', 'stops', 'take_profits'] as const;
type Traders = typeof TRADERS[number];
type Kind = typeof KINDS[number];
const WHO: Readonly<Record<Traders, string>> = { everyone: 'every Hyperliquid BTC position', profitable: 'traders in profit on Hyperliquid (+PnL)', losing: 'traders at a loss on Hyperliquid (-PnL)' };
/** Where each family's days are, and its four-hour file. */
const FILES: Readonly<Record<LiqFamily, { day: string; wide: string }>> = {
  free: { day: 'btc/liquidation-history', wide: 'plus/btc/liquidation-history-4h.json' },
  groups: { day: 'plus/btc/liquidation-history-groups', wide: 'plus/btc/liquidation-history-groups-4h.json' },
  orders: { day: 'plus/btc/trigger-history', wide: 'plus/btc/trigger-history-4h.json' },
  orderGroups: { day: 'plus/btc/trigger-history-groups', wide: 'plus/btc/trigger-history-groups-4h.json' },
};
const familiesOf = (traders: Traders, kind: Kind): LiqFamily[] => {
  const all: LiqFamily = kind === 'liquidations' ? 'free' : 'orders', theirs: LiqFamily = kind === 'liquidations' ? 'groups' : 'orderGroups';
  return traders === 'everyone' ? [all] : traders === 'profitable' ? [theirs] : [all, theirs];
};
/** One snapshot's dollars by distance: what would sell below the price and buy above it for liquidations and stops, the other way for take profits. */
interface Snapshot { at: number; mark: number; below: Float64Array; above: Float64Array }
function snapshots(lists: readonly HistRow[][], kind: Kind): Snapshot[] {
  const rows = lists.length === 2 ? subtractRows(lists[0]!, lists[1]!) : lists[0]!, out: Snapshot[] = [];
  for (const row of rows) {
    const part: HistPart | null | undefined = row.parts[kind === 'take_profits' ? 1 : 0];
    if (!part) continue;
    out.push({ at: row.fetchedAt, mark: row.mark, below: kind === 'take_profits' ? part.short : part.long, above: kind === 'take_profits' ? part.long : part.short });
  }
  return out;
}
const SIDES: Readonly<Record<Kind, { below: string; above: string }>> = {
  liquidations: { below: 'longs that would be liquidated (forced selling)', above: 'shorts that would be liquidated (forced buying)' },
  stops: { below: 'stop orders that would sell', above: 'stop orders that would buy' },
  take_profits: { below: 'take profits of shorts (they would buy)', above: 'take profits of longs (they would sell)' },
};
const within = (values: Float64Array, edges: readonly number[], from: number, to: number): number => {
  let sum = 0;
  for (let i = 0; i < edges.length && edges[i]! <= to + 1e-9; i++) if (edges[i]! > from + 1e-9) sum += values[i] ?? 0;
  return sum;
};

async function levelsEdges(up: Upstream): Promise<readonly number[]> {
  const index = readIndex(await up.levels('btc/liquidation-history.json', 10 * MINUTE));
  if (!index) throw new AskError('the levels cannot be read now; try again in a minute');
  return index.edges;
}
/** A day's snapshots, oldest first. */
async function levelsDay(up: Upstream, day: number, traders: Traders, kind: Kind, edges: readonly number[]): Promise<Snapshot[]> {
  const over = up.now() > day + DAY + 2 * HOUR;
  const lists = await Promise.all(familiesOf(traders, kind).map(async f => readHistRows(await up.levels(`${FILES[f].day}/${dayText(day)}.json`, over ? 12 * HOUR : 2 * MINUTE), edges.length, f) ?? []));
  return snapshots(lists, kind);
}

const BANDS = [0.5, 1, 1.5, 2, 2.5, 3, 4, 5, 6, 8, 10, 12.5, 15, 20, 25];
/** A wall's width: the fine buckets are too narrow to name one by one. */
const WALL_PCT = 0.25;

async function getLevels(up: Upstream, args: Args): Promise<McpToolResult> {
  const now = up.now(), at = Math.min(timeOf(args.at, 'at') ?? now, now), pct = distance(args.within_pct, 10);
  const traders = choice(args.traders, 'traders', TRADERS, 'everyone'), kind = choice(args.kind, 'kind', KINDS, 'liquidations');
  if (at < LEVELS_FROM) throw new AskError(`the levels begin on ${dayText(LEVELS_FROM)}`);
  const edges = await levelsEdges(up);
  let found: Snapshot | undefined;
  for (const day of [dayOf(at), dayOf(at) - DAY]) { found = (await levelsDay(up, day, traders, kind, edges)).filter(s => s.at <= at).pop(); if (found) break; }
  if (!found) throw new AskError(`no snapshot of ${kind} is held for ${traders === 'everyone' ? 'everyone' : `${traders} traders`} in the day before ${minuteTime(at)}`);
  const snap = found, bands = [...BANDS.filter(b => b < pct - 1e-9), pct];
  const rows = bands.map((b, i) => { const a = bands[i - 1] ?? 0; return [`${a}-${b}%`, sig(snap.mark * (1 - b / 100), 6), millions(within(snap.below, edges, a, b)), sig(snap.mark * (1 + b / 100), 6), millions(within(snap.above, edges, a, b))]; });
  const walls = (side: Float64Array, sign: 1 | -1) => {
    const out: { from: number; to: number; usdM: number }[] = [];
    for (let a = 0; a < pct - 1e-9; a += WALL_PCT) { const b = Math.min(a + WALL_PCT, pct); out.push({ from: sig(snap.mark * (1 + sign * a / 100), 6), to: sig(snap.mark * (1 + sign * b / 100), 6), usdM: millions(within(side, edges, a, b)) }); }
    return out.filter(w => w.usdM > 0).sort((x, y) => y.usdM - x.usdM).slice(0, 5);
  };
  return fit({
    kind, traders: WHO[traders], askedFor: minuteTime(at), snapshot: minuteTime(snap.at), price: sig(snap.mark, 7),
    ...(at - snap.at > 3 * HOUR ? { warning: `the snapshot is ${Math.round((at - snap.at) / HOUR)} hours older than the time asked for` } : {}),
    below: SIDES[kind].below, above: SIDES[kind].above,
    totalUsdM: { below: millions(within(snap.below, edges, 0, pct)), above: millions(within(snap.above, edges, 0, pct)) },
    columns: ['distance from the price', 'down to price', 'below (USD M)', 'up to price', 'above (USD M)'], rows,
    largestBelow: walls(snap.below, -1), largestAbove: walls(snap.above, 1),
    note: 'Where positions stood and orders rested at that moment: not what happened, and not where the price will go.',
  }, 'rows');
}

async function getLevelsHistory(up: Upstream, args: Args): Promise<McpToolResult> {
  const { from, to } = span(args, up.now(), 7, 400 * DAY), asked = distance(args.within_pct, 5);
  const traders = choice(args.traders, 'traders', TRADERS, 'everyone'), kind = choice(args.kind, 'kind', KINDS, 'liquidations');
  const start = Math.max(from, LEVELS_FROM);
  if (start >= to) throw new AskError(`the levels begin on ${dayText(LEVELS_FROM)}`);
  let all: Snapshot[], edges: readonly number[], pct = asked;
  if (to - start <= LONGEST_MS) {
    const e = edges = await levelsEdges(up), days: number[] = [];
    for (let d = dayOf(start); d < to; d += DAY) days.push(d);
    all = (await several(days, d => levelsDay(up, d, traders, kind, e))).flat();
  } else {
    const read = await Promise.all(familiesOf(traders, kind).map(async f => readRollup(await up.levels(FILES[f].wide, 30 * MINUTE), f))), first = read[0];
    if (!first || read.some(r => !r || r.edges.length !== first.edges.length)) throw new AskError('the long history cannot be read now; ask for at most 31 days');
    edges = first.edges;
    // Its buckets are wide: the distance is one of theirs.
    pct = edges.filter(x => x <= asked + 1e-9).pop() ?? edges[0]!;
    all = snapshots(read.map(r => r!.rows), kind);
  }
  all = all.filter(s => s.at >= start && s.at < to).sort((a, b) => a.at - b.at);
  if (!all.length) throw new AskError('no snapshots are held in this window');
  const points = all.map(s => ({ at: s.at, mark: s.mark, below: within(s.below, edges, 0, pct), above: within(s.above, edges, 0, pct) }));
  const extreme = (side: 'below' | 'above') => {
    const p = points.reduce((a, b) => b[side] > a[side] ? b : a), q = points.reduce((a, b) => b[side] < a[side] ? b : a);
    return { mostUsdM: millions(p[side]), mostAt: minuteTime(p.at), leastUsdM: millions(q[side]), leastAt: minuteTime(q.at) };
  };
  // At most 140 rows, the last snapshot of each stretch.
  const step = Math.ceil(points.length / 140), shown = points.filter((_, i) => (points.length - 1 - i) % step === 0);
  return fit({
    kind, traders: WHO[traders], withinPct: pct, snapshots: points.length, ...(step > 1 ? { shown: `one snapshot in ${step}` } : {}),
    below: SIDES[kind].below, above: SIDES[kind].above, overall: { below: extreme('below'), above: extreme('above') },
    columns: ['time', 'price', 'below (USD M)', 'above (USD M)'], rows: shown.map(p => [minuteTime(p.at), Math.round(p.mark), millions(p.below), millions(p.above)]),
  }, 'rows');
}

// ---- The positions -----------------------------------------------------------------------------------------------------------------------

const niceStep = (range: number, parts: number): number => { const raw = range / parts, e = 10 ** Math.floor(Math.log10(Math.max(raw, 1e-9))); return (raw <= e ? 1 : raw <= 2 * e ? 2 : raw <= 5 * e ? 5 : 10) * e; };

async function getPositions(up: Upstream, args: Args): Promise<McpToolResult> {
  const { from, to } = span(args, up.now(), 7, LONGEST_MS), traders = choice(args.traders, 'traders', TRADERS, 'profitable');
  const group = traders === 'everyone' ? 'all' as const : traders, start = Math.floor(from / BLOCK_MS) * BLOCK_MS;
  const index = parseIndex(await up.levels('plus/btc/positions-index.json', 5 * MINUTE));
  if (!index) throw new AskError('the positions cannot be read now; try again in a minute');
  const names = [...index.days, ...(index.today && !index.days.includes(index.today) ? [index.today] : [])].filter(d => { const t = Date.parse(`${d}T00:00:00Z`); return t < to && t + DAY > from; });
  if (!names.length) throw new AskError(index.days[0] ? `no positions are held in this window; they begin on ${index.days[0]}` : 'no positions are held yet');
  const read = await several(names, async (name): Promise<{ day: PositionsDay | null; dots: PositionsDots | null }> => {
    const today = !index.days.includes(name), keep = today ? 2 * MINUTE : 12 * HOUR;
    const [day, dots] = await Promise.all([up.levels(today ? 'plus/btc/positions-today.json' : `plus/btc/positions/${name}.json`, keep), up.levels(today ? 'plus/btc/positions-dots-today.json' : `plus/btc/positions-dots/${name}.json`, keep)]);
    return { day: parseDay(day), dots: parseDots(dots) };
  });
  const wide = to - from > 8 * DAY, rows = new Map<number, number[]>(), points: { price: number; usd: number; long: boolean }[] = [];
  let newest = 0;
  for (const { day, dots } of read) {
    if (day) newest = Math.max(newest, day.anchor.asOf);
    for (const b of day?.blocks ?? []) {
      if (b.start + BLOCK_MS <= from || b.start >= to) continue;
      const t = wide ? dayOf(b.start) : b.start, row = rows.get(t) ?? [0, 0, 0, 0, 0, 0], l = b.long[group], s = b.short[group];
      [l.seen, l.open, l.usd, s.seen, s.open, s.usd].forEach((v, i) => { row[i]! += v; });
      rows.set(t, row);
    }
    if (dots) for (let i = 0; i < dots.n; i++) if (dots.t[i]! >= start && dots.t[i]! < to && (group === 'all' || dots.group[i] === DOT_GROUP[group])) points.push({ price: dots.price[i]!, usd: dots.usd[i]!, long: dots.side[i]! > 0 });
  }
  if (!rows.size) throw new AskError('no positions are held in this window');
  // The entry prices, between the 2nd and the 98th percentile so that a stray one does not stretch the bands.
  const prices = points.map(p => p.price).sort((a, b) => a - b), lo = prices[Math.floor(prices.length * 0.02)] ?? 0, hi = prices[Math.floor(prices.length * 0.98)] ?? 0;
  const step = niceStep(Math.max(hi - lo, 1), 16), bands = new Map<number, number[]>();
  for (const p of points) {
    if (p.price < lo || p.price > hi) continue;
    const k = Math.floor(p.price / step) * step, band = bands.get(k) ?? [0, 0, 0, 0];
    band[p.long ? 0 : 2]! += 1; band[p.long ? 1 : 3]! += p.usd; bands.set(k, band);
  }
  return fit({
    traders: WHO[traders], from: minuteTime(start), to: minuteTime(to), coin: 'BTC', newestSnapshot: newest ? minuteTime(newest) : null,
    columns: [wide ? 'day' : '6 hours from', 'longs opened', 'longs still open', 'longs still open (USD M)', 'shorts opened', 'shorts still open', 'shorts still open (USD M)'],
    rows: [...rows].sort((a, b) => a[0] - b[0]).map(([t, r]) => [wide ? dayText(t) : minuteTime(t), r[0], r[1], millions(r[2]!), r[3], r[4], millions(r[5]!)]),
    entryPrices: { of: 'the positions still open, by average entry price; the furthest 2 % at each end left out', step, columns: ['from price', 'longs', 'USD M', 'shorts', 'USD M'], rows: [...bands].sort((a, b) => a[0] - b[0]).map(([k, b]) => [k, b[0], millions(b[1]!), b[2], millions(b[3]!)]) },
    note: 'A past day counts what was still open when that day ended; today, at the newest snapshot. Hyperliquid only.',
  }, 'rows');
}

// ---- Bitcoin's older trade history -----------------------------------------------------------------------------------------------------------

const same = (name: string): string => name;
const spotMarket = (id: string): boolean => { const venue = id.split(':')[0]!; return venue.endsWith('spot') || venue === 'coinbase'; };

/** A set's hours that meet [from, to), oldest first. */
async function blocks(up: Upstream, set: string, from: number, to: number): Promise<ChartBlock[]> {
  const info = await up.chart(), length = info.spans[set], a = Math.max(from, info.first), b = Math.min(to, info.through);
  if (!length || !(b > a)) return [];
  const files = await several(fileStarts(length, a, b), async start => { const bytes = await up.chartFile(set, start); return bytes ? readChartFile(bytes, start) : new Map<number, ChartBlock>(); });
  return files.flatMap(f => [...f.values()]).filter(x => x.hour < to && x.hour + HOUR > from).sort((x, y) => x.hour - y.hour);
}
async function tradeSpan(up: Upstream, args: Args, days: number): Promise<{ from: number; to: number; note: Record<string, string> }> {
  const { from, to } = span(args, up.now(), days, LONGEST_MS), info = await up.chart();
  if (to <= info.first) throw new AskError(`the trade history begins on ${dayText(info.first)}`);
  if (from >= info.through) throw new AskError(`the trade history reaches ${minuteTime(info.through)}; ask get_market_snapshot about now`);
  return { from: Math.max(from, info.first), to: Math.min(to, info.through), note: { source: 'the Plus trade history (BTC, 11 markets)', ...(to > info.through ? { upTo: minuteTime(info.through) } : {}), ...(from < info.first ? { begins: minuteTime(info.first) } : {}) } };
}

async function olderSeries(up: Upstream, args: Args): Promise<McpToolResult> {
  const metric = choice(args.metric, 'metric', ['price', 'taker_flow', 'open_interest', 'liquidations'] as const, 'price');
  if (metric === 'open_interest') throw new AskError('open interest is kept for 7 days here');
  const tf = choice(args.timeframe, 'timeframe', Object.keys(TIMEFRAMES), '1h'), tfMs = TIMEFRAMES[tf]!, win = await tradeSpan(up, args, 7);
  let from = Math.floor(win.from / tfMs) * tfMs;
  const to = win.to, cut = Math.ceil((to - from) / tfMs) > MAX_BARS;
  if (cut) from = (Math.ceil(to / tfMs) - MAX_BARS) * tfMs;
  const n = Math.ceil((to - from) / tfMs), head = { metric, timeframe: tf, from: minuteTime(from), to: minuteTime(to), ...win.note, ...(cut ? { note: `only the newest ${MAX_BARS} bars: ask for a longer timeframe to see further back` } : {}) };
  if (metric === 'liquidations') {
    const list: Liquidation[] = [], bars = Array.from({ length: n }, () => [0, 0, 0]);
    for (const b of await blocks(up, 'cliq', from, to)) liquidationsIn(b, same, from, to, 0, list);
    for (const l of list) { const bar = bars[Math.floor((l.t - from) / tfMs)]!; bar[l.side === 'long' ? 0 : 1]! += l.usd; bar[2]!++; }
    return fit({ ...head, columns: ['time', 'longs liquidated (USD)', 'shorts liquidated (USD)', 'count'], rows: bars.map((b, i) => [minuteTime(from + i * tfMs), usd(b[0]!), usd(b[1]!), b[2]!]) }, 'rows');
  }
  const flow = await blocks(up, 'cflow', from, to);
  if (metric === 'price') {
    const market = 'binance:BTCUSDT', bars: ([number, number, number, number] | null)[] = Array.from({ length: n }, () => null);
    for (const b of flow) eachFlowMinute(b, name => name === market ? name : undefined, from, to, (_id, t, _buy, _sell, px) => {
      if (!(px > 0)) return;
      const k = Math.floor((t - from) / tfMs), bar = bars[k];
      if (!bar) bars[k] = [px, px, px, px]; else { bar[1] = Math.max(bar[1], px); bar[2] = Math.min(bar[2], px); bar[3] = px; }
    });
    return fit({ ...head, market, made: 'from the last price of each minute, so a wick inside a minute is not seen', columns: ['time', 'open', 'high', 'low', 'close'], rows: bars.flatMap((b, i) => b ? [[minuteTime(from + i * tfMs), ...b.map(v => sig(v))]] : []) }, 'rows');
  }
  const bars = Array.from({ length: n }, () => [0, 0, 0, 0]), minutes = Array.from({ length: n }, () => new Set<number>());
  for (const b of flow) eachFlowMinute(b, same, from, to, (id, t, buy, sell) => {
    const k = Math.floor((t - from) / tfMs), side = spotMarket(id) ? 0 : 2;
    bars[k]![side]! += buy; bars[k]![side + 1]! += sell; minutes[k]!.add(t);
  });
  let running = 0;
  const thin: [string, number][] = [];
  const rows = bars.map((b, i) => {
    const t = from + i * tfMs, got = minutes[i]!.size / Math.max(1, (Math.min(t + tfMs, to) - t) / MINUTE);
    if (got < 0.9) thin.push([minuteTime(t), Number(Math.min(1, got).toFixed(2))]);
    running += b[0]! - b[1]! + b[2]! - b[3]!;
    return [minuteTime(t), usd(b[0]!), usd(b[1]!), usd(b[2]!), usd(b[3]!), usd(running)];
  });
  return fit({ ...head, columns: ['time', 'spot bought', 'spot sold', 'perp bought', 'perp sold', 'running delta since the window began (spot and perp, bought less sold)'], unit: 'USD at market', ...(thin.length ? { recordedUnder90Pct: thin.slice(-40) } : {}), rows }, 'rows');
}

async function olderEvents(up: Upstream, args: Args): Promise<McpToolResult> {
  const kind = choice(args.kind, 'kind', ['liquidations', 'large_orders'] as const, 'liquidations'), win = await tradeSpan(up, args, 7), limit = count(args.limit, 'limit', 20, MAX_EVENTS);
  const sort = choice(args.sort, 'sort', ['size', 'time'] as const, 'size'), floor = kind === 'large_orders' ? MIN_ORDER_USD : 0;
  const min = smallest(args.min_usd, kind === 'large_orders' ? 1_000_000 : 50_000, floor);
  const { from, to } = win, orders: Print[] = [], liquidations: Liquidation[] = [];
  // An hour's file holds its largest orders, and says from what size it holds them all.
  let whole = min;
  if (kind === 'large_orders') for (const b of await blocks(up, to - from > 4 * DAY ? 'cbigwide' : 'cbig', from, to)) { printsIn(b, same, from, to, min, orders); whole = Math.max(whole, new Float32Array(b.columns[0]!)[0] ?? 0); }
  else for (const b of await blocks(up, 'cliq', from, to)) liquidationsIn(b, same, from, to, min, liquidations);
  const rows = [...orders.map(p => ({ t: p.t, at: secondTime(p.t), market: p.id, side: p.side === 'buy' ? 'bought' : 'sold', usd: usd(p.usd), price: sig(p.price) })),
    ...liquidations.map(l => ({ t: l.t, at: secondTime(l.t), market: l.id, side: `${l.side}s liquidated`, usd: usd(l.usd), price: sig(l.price) }))].sort((a, b) => b.usd - a.usd);
  const found = rows.length, shown = rows.slice(0, limit);
  if (sort === 'time') shown.sort((a, b) => a.t - b.t);
  return fit({ kind, from: minuteTime(from), to: minuteTime(to), ...win.note, minUsd: min, sortedBy: sort, note: found > limit ? `the largest ${limit} of ${found}` : `all ${found} of the window from ${min} USD`, ...(whole > min ? { warning: `in the busiest hours only orders from ${usd(whole)} USD are held: ask for a shorter window or a larger min_usd` } : {}), events: shown.map(({ t: _t, ...row }) => row) }, 'events');
}

async function volumeByPrice(up: Upstream, args: Args): Promise<McpToolResult> {
  const win = await tradeSpan(up, args, 1), { from, to } = win, bars: OlderBars = new Map(), quarter = 15 * MINUTE;
  const a = Math.floor(from / quarter) * quarter, b = Math.ceil(to / quarter) * quarter, fine = 20;
  for (const block of await blocks(up, 'crowswide', a, b)) addRows(bars, block, 15, same, a, b, 1e15, fine);
  const cells = bars.get(0)?.rows;
  if (!cells?.size) throw new AskError('no volume by price is held in this window; it begins on 2026-11-03');
  const keys = [...cells.keys()], lo = Math.min(...keys) * fine, hi = (Math.max(...keys) + 1) * fine, nice = Math.max(fine, niceStep(hi - lo, 40)), step = nice % fine ? nice * 2 : nice, rows = new Map<number, [number, number]>();
  let total = 0;
  for (const [k, c] of cells) { const at = Math.floor(k * fine / step) * step, row = rows.get(at) ?? [0, 0]; row[0] += c.buy; row[1] += c.sell; total += c.buy + c.sell; rows.set(at, row); }
  const sorted = [...rows].sort((x, y) => x[0] - y[0]), most = sorted.reduce((x, y) => y[1][0] + y[1][1] > x[1][0] + x[1][1] ? y : x);
  return fit({ from: minuteTime(a), to: minuteTime(b), ...win.note, step, totalUsdM: millions(total), mostTraded: { from: most[0], to: most[0] + step, usdM: millions(most[1][0] + most[1][1]) },
    columns: ['from price', 'bought (USD M)', 'sold (USD M)'], rows: sorted.map(([k, r]) => [k, millions(r[0]), millions(r[1])]) }, 'rows');
}

export const MEMBER_CALLS: Readonly<Record<string, (up: Upstream, args: Args) => Promise<McpToolResult>>> = {
  get_levels: getLevels, get_levels_history: getLevelsHistory, get_trader_positions: getPositions, get_volume_by_price: volumeByPrice, get_series: olderSeries, find_events: olderEvents,
};
