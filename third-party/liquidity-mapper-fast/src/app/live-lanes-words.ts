/**
 * What the Market orders lanes say in words (live-lanes.ts is the arithmetic): a bar's span, the table of bands at a bar, the pop-up for a bar,
 * the plain sentence for a lane, the live figure's caption and the Range summary over whole bars. Pure but for `t()` and the page's units.
 */
import { flowBandOrder, type FlowSplit } from './group-flows.ts';
import { hlName } from './hl-sides.ts';
import { clock, clockSeconds, spanClock } from './format.ts';
import { t, tn } from './i18n.ts';
import type { InfoColor, InfoLine } from './infobox.ts';
import type { Palette } from './theme.ts';
import type { TableCell } from './panes/pane-table.ts';
import type { RangeSelection } from './range/selection.ts';
import type { RangeLine } from './range/stats.ts';
import { durationPair, durationText } from './range/oi-lines.ts';
import { amount, inCoins, signedAmount, unitName } from './units.ts';
import { liveFlowTableCells, type LiveCell, type LiveFlowPick, type LiveFlowTableRow } from './live-flows.ts';
import { flowStepName, labelledShare, laneFigures, liveMinutesRecorded, slotCover, sumRows, type FlowLane, type FlowSlot, type LaneFigures, type LiveFigure, type SlotCover } from './live-lanes.ts';
import type { FlowRangeCard } from './positions/flow-range-card.ts';

const MIN = 60_000;
const DAY = 86_400_000;

/** Two-sided colour: the buy colour for buying, the sell colour for selling, plain on a tie. */
export const netColor = (value: number): InfoColor => value > 0 ? 'below' : value < 0 ? 'above' : 'text';

/** A bar's span on the page's clock: "Dec 9 11:00–11:15", a day bar its date. */
export function slotSpan(t0: number, ms: number): string {
  if (ms >= DAY) return clock(t0, true).slice(0, -6);
  return `${clock(t0, true)}–${clock(t0 + ms)}`;
}

/** Whole percent, 1..99 for a share that is neither none nor all. */
const pct = (share: number): number => share <= 0 ? 0 : share >= 1 ? 100 : Math.max(1, Math.min(99, Math.round(share * 100)));

/* ------------------------------------------------------------- the table -- */

/** The table at one bar: the eight bands of `split` in the Groups panel's order and the takers in no band, capped to `cap` rows (the rest added up in the last). */
export function laneTableRows(slot: FlowSlot | null, split: FlowSplit, cap: number, otherLabel: string): LiveFlowTableRow[] {
  if (cap < 1) return [];
  const picks: { name: string; pick: LiveFlowPick }[] = [
    ...flowBandOrder(split).map(b => ({ name: hlName(b.key), pick: { kind: 'band', split, key: b.key, index: b.index } as LiveFlowPick })),
    { name: otherLabel, pick: { kind: 'other', split } },
  ];
  const full: LiveFlowTableRow[] = picks.map(({ name, pick }) => {
    const usd = slot ? laneFigures(slot, { pick }, false) : null, coin = slot ? laneFigures(slot, { pick }, true) : null;
    return {
      name, pick,
      bought: usd?.bought ?? 0, sold: usd?.sold ?? 0, net: usd?.net ?? 0,
      boughtCoin: coin?.bought ?? 0, soldCoin: coin?.sold ?? 0, netCoin: coin?.net ?? 0,
    };
  });
  if (full.length <= cap) return full;
  const shown = full.slice(0, cap - 1), rest = full.slice(cap - 1);
  const sum = (k: 'bought' | 'sold' | 'boughtCoin' | 'soldCoin'): number => rest.reduce((a, r) => a + r[k], 0);
  const bought = sum('bought'), sold = sum('sold'), boughtCoin = sum('boughtCoin'), soldCoin = sum('soldCoin');
  return [...shown, { name: tn(rest.length, '{n} other', '{n} others'), pick: null, bought, sold, net: bought - sold, boughtCoin, soldCoin, netCoin: boughtCoin - soldCoin }];
}

/** The table's cells (no bar: dashes), as the one-group table had them. */
export function laneTableCells(rows: readonly LiveFlowTableRow[], read: boolean, p: Pick<Palette, 'bid' | 'ask' | 'text' | 'muted'>, coins = inCoins()): TableCell[][] {
  return read ? liveFlowTableCells(rows, p, coins) : rows.map(r => [{ text: r.name }, { text: '–', color: p.muted }, { text: '–', color: p.muted }, { text: '–', color: p.muted }]);
}

/** The table's foot: the bar's span, the units, and the share recorded where it is short. */
export function laneTableFoot(slot: Pick<FlowSlot, 't' | 'ms'>, cover: SlotCover): string {
  const span = slotSpan(slot.t, slot.ms), unit = unitName();
  return cover.state === 'short' || cover.state === 'missing' ? `${span} · ${unit} · ${t('{share}% recorded', { share: pct(cover.share) })}` : `${span} · ${unit}`;
}

/* ------------------------------------------------------------ the words -- */

/**
 * A lane's bar in plain words: what it bought and sold at market, the net, and how the leading side's orders split into positions opened and
 * closed (the recorder's estimate), with what it could not tell.
 */
export function laneSentence(f: LaneFigures): string {
  const [lo, lc, so, sc, bu, su] = f.cell as LiveCell;
  const said = [t('Bought {amount}.', { amount: amount(f.bought) }), t('Sold {amount}.', { amount: amount(f.sold) })];
  if (f.net > 0) said.push(t('Net bought {amount}.', { amount: amount(f.net) }));
  else if (f.net < 0) said.push(t('Net sold {amount}.', { amount: amount(-f.net) }));
  else said.push(t('As much bought as sold.'));
  if (f.net > 0 && (lo > 0 || sc > 0)) said.push(t('Of the buys, {opened} opened longs and {closed} closed shorts.', { opened: amount(lo), closed: amount(sc) }));
  if (f.net < 0 && (so > 0 || lc > 0)) said.push(t('Of the sales, {opened} opened shorts and {closed} closed longs.', { opened: amount(so), closed: amount(lc) }));
  const unknown = f.net > 0 ? bu : f.net < 0 ? su : 0;
  if (unknown > 0) said.push(t('{amount} could not be told apart.', { amount: amount(unknown) }));
  return said.join(' ');
}

export interface LaneCardInput {
  slot: FlowSlot;
  lanes: readonly FlowLane[];
  /** The lanes switched off (they keep their place and draw nothing). */
  hidden: ReadonlySet<string>;
  /** The lane under the pointer, whose bar is said in words; else the lane shown alone (`solo`), else Everyone's (or the first lane's). */
  pointed: number;
  /** The lane shown alone by its name's press, or null. */
  solo?: string | null;
  cover: SlotCover;
  split: FlowSplit;
  /** The `asOf` of the snapshot whose labels are in force, said only for bars from it on. */
  labels: number | null;
  coins: boolean;
  /** Per lane, how unusual its bar here is (Highlights' σ: 0 over a flat baseline), or undefined where the bar is not lit. */
  unusual?: readonly (number | undefined)[];
}

/**
 * The lines for a bar: its span and size, each lane's net, the pointed lane in words, the time recorded, the share of the volume made by labelled
 * traders and when the labels were taken. The pop-up (when no table says the bar) and the lines under the table read the same.
 */
export function laneCardLines(c: LaneCardInput): InfoLine[] {
  const { slot, lanes, cover, coins } = c;
  const lines: InfoLine[] = [{ text: `${slotSpan(slot.t, slot.ms)} · ${flowStepName(slot.ms)}`, bold: true, table: false }];
  lanes.forEach((lane, i) => {
    const f = laneFigures(slot, lane, coins);
    const off = c.hidden.has(lane.id);
    lines.push({ label: lane.name, text: signedAmount(f.net), color: netColor(f.net), bold: !lane.muted && !off, rule: i === 0 || (lane.muted && i > 0 && !lanes[i - 1]!.muted) });
  });
  const alone = c.solo ? lanes.findIndex(l => l.id === c.solo) : -1;
  const which = c.pointed >= 0 && c.pointed < lanes.length ? c.pointed : alone >= 0 ? alone : Math.max(0, lanes.findIndex(l => l.id === 'all'));
  const lane = lanes[which];
  if (lane) lines.push({ label: lane.name, text: laneSentence(laneFigures(slot, lane, coins)), wrap: true, rule: true });
  // How unusual each lit lane's bar is, in neutral ink (the buy and sell colours say the side, the net's sign already says it); unlit bars say nothing.
  let first = true;
  lanes.forEach((l, i) => {
    const z = c.unusual?.[i];
    if (z === undefined || c.hidden.has(l.id)) return;
    lines.push({ label: t('Unusual'), text: `${l.name} · ${z > 0 ? t('{z}σ above its baseline', { z: z.toFixed(1) }) : t('Above a flat baseline')}`, bold: true, rule: first && !lane });
    first = false;
  });
  lines.push({ label: t('Recorded'), text: recordedText(slot, cover), color: cover.state === 'whole' ? 'text' : 'muted', rule: true });
  const share = labelledShare(slot, c.split);
  if (share !== null) lines.push({ label: t('Labelled'), text: t('{share}% of the volume', { share: pct(share) }), color: 'muted' });
  if (c.labels !== null && slot.t >= c.labels) lines.push({ label: t('Labels from'), text: clock(c.labels, true), color: 'muted' });
  return lines;
}

/** The time recorded in a bar: all of it ("15 min"), or how much of how much ("12 min of 15 min"). */
export function recordedText(slot: Pick<FlowSlot, 'coverMs'>, cover: Pick<SlotCover, 'state' | 'expectMs'>): string {
  const whole = Math.max(1000, Math.round(cover.expectMs / 1000) * 1000);
  if (cover.state === 'whole') return durationText(whole);
  if (cover.state === 'pending') return t('Still being read');
  // Both in the span's unit; where rounding would make a part read as the whole ("2 min of 2 min" for 90 s), the share instead, never 100 %.
  const { k, n } = durationPair(Math.round(slot.coverMs / 1000) * 1000, whole);
  return k === n ? t('{share}% of {span}', { share: Math.min(99, Math.floor(slot.coverMs / whole * 100)), span: n }) : t('{recorded} of {span}', { recorded: k, span: n });
}

/* ------------------------------------------------------- the live figure -- */

/**
 * The live figure's caption: the window and the time the newest file reaches ("Last 5 min · to 16:32:10"; a clock time, which stays true
 * between drawings where an age would not), and where the window was recorded in part, how much of it ("3 of 5 min").
 */
export function liveCaption(f: Pick<LiveFigure, 'at' | 'coverMs' | 'expectMs'>): string {
  const ago = t('to {time}', { time: clockSeconds(f.at) });
  // The window's own name is its menu's; here only how much of it was recorded, where not all of it was.
  return f.coverMs < f.expectMs * 0.95 ? `${t('{n} of {m} min', { n: liveMinutesRecorded(f), m: Math.max(1, Math.round(f.expectMs / MIN)) })} · ${ago}` : ago;
}

/** A live figure as printed: the net, ≈ before it where the window was recorded in part. */
export const liveText = (net: number, f: Pick<LiveFigure, 'coverMs' | 'expectMs'>): string => `${f.coverMs < f.expectMs * 0.95 ? '≈ ' : ''}${signedAmount(net)}`;

/* -------------------------------------------------------- the Range tool -- */

export interface LaneRangeHeld {
  key: string;
  step: number;
  /** The bars held for the view, each with rows. */
  slots: readonly FlowSlot[];
  lanes: readonly FlowLane[];
  hidden: ReadonlySet<string>;
  split: FlowSplit;
  since: number | null;
  /** The moment the files speak to (live: the tail's, in a replay: the moment shown). */
  edge: number;
  /** Whether the files held speak for [t0, t1) (live-flows.ts `knows`): time in a file not read yet is not called unrecorded. */
  known: (t0: number, t1: number) => boolean;
  replayAt: number | null;
}

/** The whole bars a selection covers, added up as one bar, with what was recorded of their time. */
export function laneStretch(held: Pick<LaneRangeHeld, 'slots' | 'step' | 'since' | 'edge' | 'known'>, sel: Pick<RangeSelection, 't0' | 't1'>): { slot: FlowSlot; cover: SlotCover; bars: number; t0: number; t1: number } {
  const step = held.step;
  const t0 = Math.floor(sel.t0 / step) * step, t1 = Math.max(t0 + step, Math.ceil(sel.t1 / step) * step);
  const inside = held.slots.filter(s => s.t >= t0 && s.t < t1);
  // Bars already summed: add their sums again, USD and coins apart, so the coins stay each row's own.
  const usd = sumRows(t0, inside.map(s => s.usd), false), coin = sumRows(t0, inside.map(s => s.coin), false);
  const slot: FlowSlot = { t: t0, ms: t1 - t0, coverMs: Math.min(t1 - t0, inside.reduce((a, s) => a + s.coverMs, 0)), rows: inside.reduce((a, s) => a + s.rows, 0), usd, coin };
  const cover = slotCover(t0, t1 - t0, slot.coverMs, held.since, held.edge, held.known(t0, t1));
  return { slot, cover, bars: Math.round((t1 - t0) / step), t0, t1 };
}

/**
 * The Range summary for a selection on the Market orders lanes: the whole bars it covers, each lane's net on one scale, Everyone's parts. With
 * `card` (the page), the lanes, their parts and what was recorded are that one element (positions/flow-range-card.ts), written in place.
 */
/**
 * Which selection the Range card speaks for: another one lets a kept lane go and plays the motion. A live selection's end moves on to each new
 * minute (or bar) and it is still the same selection; a box on the map is its prices too.
 */
export const rangeCardKey = (sel: RangeSelection): string => `${sel.pane ?? 'map'}|${sel.t0}|${sel.live ? 'live' : sel.t1}|${sel.p0 ?? ''}|${sel.p1 ?? ''}`;

export function laneRangeLines(sel: RangeSelection, held: LaneRangeHeld | null, shown: boolean, coins = inCoins(), card?: { card: FlowRangeCard; solo: string | null }): RangeLine[] {
  if (!held) {
    return [
      { key: 'ml-title', kind: 'title', cells: [spanClock(sel.t0, sel.t1)] },
      { key: 'ml-none', kind: 'note', tone: 'muted', cells: [t('No market-order data is held for this selection yet.')] },
    ];
  }
  const s = laneStretch(held, sel);
  const end = held.replayAt !== null ? Math.min(s.t1, held.replayAt) : s.t1;
  const lines: RangeLine[] = [{ key: 'ml-title', kind: 'title', cells: [`${spanClock(s.t0, end)} · ${durationText(Math.max(0, end - s.t0))} · ${tn(s.bars, '{n} bar of {tf}', '{n} bars of {tf}', { tf: flowStepName(held.step) })}`] }];
  if (!shown) lines.push({ key: 'ml-hidden', kind: 'note', tone: 'muted', cells: [t('The pane is hidden: these are the candles it last held.')] });
  if (sel.p0 !== null && sel.p1 !== null) lines.push({ key: 'ml-prices', kind: 'note', tone: 'muted', cells: [t('Market orders use all prices.')] });
  if (!(s.slot.coverMs > 0)) {
    lines.push({ key: 'ml-empty', kind: 'note', tone: 'muted', cells: [t('Nothing recorded in this range.')] });
    return lines;
  }
  if (card) {
    const share = labelledShare(s.slot, held.split);
    const foot = [`${t('Recorded')} ${recordedText(s.slot, s.cover)}`, share !== null ? `${t('Labelled')} ${t('{share}% of the volume', { share: pct(share) })}` : ''].filter(Boolean).join(' · ');
    card.card.update({ slot: s.slot, lanes: held.lanes, hidden: held.hidden, solo: card.solo, coins, key: rangeCardKey(sel), draft: !!sel.draft, foot });
    lines.push({ key: 'ml-card', kind: 'node', cells: [], node: card.card.root });
    return lines;
  }
  lines.push({ key: 'ml-head', kind: 'heading', cells: [t('Live market orders')] });
  const figs = held.lanes.map(l => laneFigures(s.slot, l, coins));
  const most = Math.max(...figs.map(f => Math.abs(f.net)), 0);
  held.lanes.forEach((lane, i) => {
    const f = figs[i]!;
    const note = t('{bought} bought · {sold} sold', { bought: amount(f.bought), sold: amount(f.sold) });
    lines.push({
      key: `ml-${lane.id}`, kind: 'signed', signed: most > 0 && f.net !== 0 ? f.net / most : null,
      ...(f.net > 0 ? { tone: 'buy' as const } : f.net < 0 ? { tone: 'sell' as const } : {}),
      cells: [lane.name, signedAmount(f.net), note],
    });
  });
  const everyone = laneFigures(s.slot, { pick: { kind: 'preset', group: 'all' } }, coins), c = everyone.cell;
  lines.push(
    { key: 'ml-parts-h', kind: 'heading', cells: [`${t('Everyone')} · ${t('Estimated opened and closed')}`] },
    { key: 'ml-lo', kind: 'stat', ...(c[0] > 0 ? { tone: 'buy' as const } : { tone: 'muted' as const }), cells: [t('≈ Opened longs'), amount(c[0])] },
    { key: 'ml-sc', kind: 'stat', ...(c[3] > 0 ? { tone: 'buy' as const } : { tone: 'muted' as const }), cells: [t('≈ Closed shorts'), amount(c[3])] },
    { key: 'ml-so', kind: 'stat', ...(c[2] > 0 ? { tone: 'sell' as const } : { tone: 'muted' as const }), cells: [t('≈ Opened shorts'), amount(c[2])] },
    { key: 'ml-lc', kind: 'stat', ...(c[1] > 0 ? { tone: 'sell' as const } : { tone: 'muted' as const }), cells: [t('≈ Closed longs'), amount(c[1])] },
  );
  if (c[4] > 0 || c[5] > 0) lines.push({ key: 'ml-unk', kind: 'stat', tone: 'muted', cells: [t('Not known'), t('{bought} bought · {sold} sold', { bought: amount(c[4]), sold: amount(c[5]) })] });
  lines.push({ key: 'ml-cover', kind: 'stat', tone: 'muted', cells: [t('Recorded'), recordedText(s.slot, s.cover)] });
  const share = labelledShare(s.slot, held.split);
  if (share !== null) lines.push({ key: 'ml-labelled', kind: 'stat', tone: 'muted', cells: [t('Labelled'), t('{share}% of the volume', { share: pct(share) })] });
  return lines;
}
