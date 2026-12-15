/**
 * The liquidation stripe right of the live edge, apart from the pane that places it (panes/heat-pane.ts `#paintLiquidationLevels`): its lanes
 * painted from the source and, under a split, from the right set (`stripePlan`), each lane's rows kept from frame to frame by its set's key,
 * and what was painted, which is all the pane registers for its hover box and captions (`StripePainted`); and the words of the note under
 * the legend (`stripeNote`). The tests paint it on a recording context, so what they check is what the map draws.
 */
import type { LaneShading } from './liq-math.ts';
import { laneRows, lanesHeat, paintLiqStripe, stripeLanes, type Lane, type LaneHeat, type LaneRows, type LiqLevelsSource, type LiqSet } from './liq-levels.ts';
import { splitLanes, type StripePlan } from './liq-split.ts';
import { groupTitle, narrowView, viewKey, type LiqPair, type LiqView } from './liq-view.ts';
import { groupNoteParts, liqNote, liqWhy, ofGroup } from './liq-words.ts';
import { fitText } from './text-fit.ts';
import { PLATE_H } from './map-top.ts';
import { t } from './i18n.ts';
import type { View } from './view.ts';

/** Each lane's rows as last painted (the lanes of levels left to right, the take profits'), kept while their keys hold (`laneRows`), and the strength they share. */
export interface StripeHeld { lanes: (LaneRows | null)[]; takes: LaneRows | null; shared?: { key: string; heat: LaneHeat } | null }
export const noStripeHeld = (): StripeHeld => ({ lanes: [], takes: null });
/** The colours the stripe is painted in (the pane's palette). */
export interface StripeColors { candleUp: string; candleDown: string; text: string; muted: string; bg: string }
/**
 * A caption over a lane: its words (none for a lane that only says it is out of date: the one lane of no split, which the column's button names),
 * whether its sample is dashed (take profits), and whether what the lane draws is out of date (older than `OLD_MS`: a line under the words).
 */
export interface LaneCaption { lane: Lane; words: string; dashed: boolean; old: boolean }
/**
 * What the stripe painted this frame: the lanes of levels, left to right, each with the set it was painted from (the source itself, or a view's
 * own), the rows drawn and the group its reading names; the take profits' lane; and the captions.
 */
export interface StripePainted {
  lanes: { lane: Lane; set: LiqSet; drawn: LaneRows; whose: string | null }[];
  takes: { lane: Lane; drawn: LaneRows; whose: string | null } | null;
  captions: LaneCaption[] | null;
}

/** A lane's set: the source itself for its own one series, its right column, else that view's own (the column's rule: heat-pane.ts `#splitColumns`). */
export function laneSet(src: LiqLevelsSource, view: LiqView | null): LiqSet {
  const key = view ? viewKey(view) : '', right = src.right;
  return !view || key === viewKey(src.view) ? src : right && key === viewKey(right.view) ? right : src.setOf(view);
}
const stood = (set: LiqSet): boolean => !!set.levels && set.state === 'ready';
/** Whether the stripe stands this frame: the first lane's set ready, or (a split of traders) any lane's. */
export function stripeStands(src: LiqLevelsSource, plan: StripePlan): boolean {
  return plan.lanes.some((lane, i) => (i === 0 || plan.standalone) && stood(laneSet(src, lane.view)));
}

/**
 * Paints the stripe from the live edge `x0` to the plot's right edge `pw` and says what it painted, or null where nothing stands or the live
 * edge leaves no room. The take profits are a lane of their own by the live edge, dashed, never added to the levels (they sit on the other side
 * of the price), except where the liquidation column draws their curve (`takesInColumn`: the lane is asked for then by its own switch,
 * `takesLane`); the lanes of levels follow (`stripePlan`), in the column's order, each on its own colour strength, or all on one (`shared`).
 * A lane whose set is not ready keeps its place, empty. `held` keeps each lane's rows from frame to frame (updated in place).
 */
export function paintStripe(ctx: CanvasRenderingContext2D, o: { src: LiqLevelsSource; plan: StripePlan; x0: number; pw: number; ph: number; view: View; colors: StripeColors; held: StripeHeld; takesInColumn?: boolean; shared?: boolean; shading?: LaneShading }): StripePainted | null {
  const { src, plan, x0, pw, ph, view: v, colors: p, held } = o;
  if (!stripeStands(src, plan) || x0 >= pw - 8) return null;
  const sets = plan.lanes.map(lane => laneSet(src, lane.view)), many = sets.length > 1;
  // No lane of take profits where the liquidation column draws their curve (`takesInColumn`, the pane's `#takesInColumn`; Karl, 2026-11-30).
  // It is always the source's own (everyone's under a split of traders: `stripePlan` captions it so).
  const takes = !o.takesInColumn && stood(sets[0]!) && stood(src) && src.takesState === 'ready' ? src.takes : null;
  const one = many ? null : stripeLanes(x0, pw, !!takes), at = one ? { takes: one.takes, lanes: [one.levels] } : splitLanes(x0, pw, !!takes, sets.length);
  const painted: StripePainted = { lanes: [], takes: null, captions: null };
  // Each lane's rows, kept by its set's key, which names its view (its group) and the family of its orders, so a lane of one group never
  // shows another's rows.
  const drawn = sets.map((set, i) => {
    if (!at.lanes[i] || !set.levels || set.state !== 'ready') return null;
    const rowsOf = set === src ? src : { key: () => set.key(), takesKey: () => '', taken: () => set.taken(), takesTaken: () => null };
    return held.lanes[i] = laneRows(rowsOf, 'levels', set.levels, v, ph, held.lanes[i] ?? null, o.shading);
  });
  held.lanes.length = sets.length;
  // One strength for every lane (`shared`): the same dollars in the same colour whichever lane they are in.
  let heat: LaneHeat | null = null;
  if (o.shared && many) {
    const key = drawn.map(d => d?.key ?? '').join('¦');
    // Under Local each lane's rows against its own neighbours, on the median of every lane (`lanesHeat`).
    if (held.shared?.key !== key) held.shared = { key, heat: lanesHeat(drawn.flatMap(d => d ? [d] : []), o.shading) };
    heat = held.shared.heat;
  }
  drawn.forEach((rows, i) => {
    const set = sets[i]!, lane = at.lanes[i];
    if (!rows || !lane) return;
    const as = heat ? { ...rows, heat } : rows;
    // Take profits on alone are the levels: drawn as they are beside the others (dashed, buys below in the rising colour), the full width.
    const alone = set.levels?.kind === 'takes';
    paintLiqStripe(ctx, v, lane.x0, lane.x1, ph, as.rows, as.heat, alone ? { long: p.candleUp, short: p.candleDown, text: p.text, muted: p.muted, bg: p.bg }
      : { long: p.candleDown, short: p.candleUp, text: p.text, muted: p.muted, bg: p.bg }, alone);
    painted.lanes.push({ lane, set, drawn: as, whose: plan.lanes[i]!.whose });
  });
  if (takes && at.takes) {
    const tk = held.takes = laneRows(src, 'takes', takes, v, ph, held.takes, o.shading);
    // By what the orders do: the take profits of shorts are buys (below the price, the rising colour), those of longs sells.
    paintLiqStripe(ctx, v, at.takes.x0, at.takes.x1, ph, tk.rows, tk.heat, { long: p.candleUp, short: p.candleDown, text: p.text, muted: p.muted, bg: p.bg }, true);
    painted.takes = { lane: at.takes, drawn: tk, whose: plan.takesWhose };
  }
  // Every lane painted says what it holds (`stripePlan`); one with nothing painted has no caption (the note under the legend says why), but
  // among three or more, where its neighbours' order would no longer say whose each is. Without a split the column's button names the levels'
  // lane, which says only that it is out of date where it is (Karl, 2026-11-24: the message belongs on the lanes, not only in the heading).
  const captions: LaneCaption[] = [...(painted.takes ? [{ lane: painted.takes.lane, words: plan.takes ?? t('Take profits'), dashed: true, old: src.takesOutOfDate() }] : [])];
  plan.lanes.forEach(({ caption }, i) => {
    const lane = at.lanes[i], old = !!drawn[i] && sets[i]!.outOfDate();
    if (lane && (drawn[i] ? caption || old : caption && sets.length > 2)) captions.push({ lane, words: caption, dashed: false, old });
  });
  if (captions.length) painted.captions = captions;
  return painted;
}

/**
 * The note under the legend while the levels are on (before the candles' warning): what they are, whose, when they stood and what is missing
 * (`liqNote`), or why nothing stands (`liqWhy`). Under a split of liquidations beside stops it says both, and when their orders stood.
 * Under lanes of several groups (Sol, review 2026-11-19) it is composed from every set drawn: the source's note, its "as of" and, where its
 * lane has nothing, its reason named by group; then each other group's own times and status (`groupNoteParts`), named too. Where the
 * groups' times agree and nothing is missing, it says what it said before.
 */
export function stripeNote(src: LiqLevelsSource, view: LiqView, pair: LiqPair | null, plan: StripePlan, short = false): string {
  const levels = src.levels, both = pair?.split === 'kinds' ? narrowView(pair) : null, ready = !!levels && src.state === 'ready';
  const why = (): string => liqWhy(src, src.asOfs().liq) || t('Liquidation levels are loading.');
  if (plan.standalone) {
    // The lanes from sets of their own (every group but the source's own view): their own times and status too, each named by its group, once.
    const all = groupTitle(view.group), head = levels && ready ? liqNote(src, view, levels.asOf, all, short) : ofGroup(all, why());
    const times = ready ? src.asOfs() : { liq: null, orders: null };
    const parts = plan.lanes.flatMap(lane => { const set = laneSet(src, lane.view); return set === src ? [] : groupNoteParts(set, times); });
    return [head, ...new Set(parts)].join(' · ');
  }
  const said = both ? { ...src.setOf(both), takesState: src.takesState, attribution: () => src.attribution() } : src;
  return levels && ready ? liqNote(said, both ?? view, levels.asOf, undefined, short) : why();
}

/**
 * The note's lines in `room` px (`measure` the width of words): whole parts (" · " between them) on each line as far as they go, then the
 * next line, at most `most` lines (the last holding the rest); a part wider than the room alone ends in "…". Two groups' times can need
 * more than the two lines the note used to have (the second line was cut short).
 */
export function noteLines(measure: (words: string) => number, note: string, room: number, most = 4): string[] {
  const lines: string[] = [];
  let line = '';
  for (const part of note.split(' · ')) {
    const next = line ? `${line} · ${part}` : part;
    if (!line || measure(next) <= room) line = next; else { lines.push(line); line = part; }
  }
  if (line) lines.push(line);
  if (lines.length > most) lines.splice(most - 1, lines.length, lines.slice(most - 1).join(' · '));
  return lines.map(l => fitText(measure, l, room));
}

/**
 * How many lines the note under the legend may take on a plot `ph` tall whose note starts at `under`: what leaves room below it for the
 * stripe's captions (three at most, `PLATE_H` + 2 px each), two at least (as the note always had) and four at most (Sol, review 2026-11-19: on
 * a 138 px phone map a four-line note pushed the last caption under the time axis). The "depth recorded from" note, which took a line here
 * until 2026-11-26, is the legend's last row, so `under` already counts it.
 */
export function noteMostLines(ph: number, under: number): number {
  return Math.max(2, Math.min(4, Math.floor((ph - under - 3 - 3 * (PLATE_H + 2)) / 13)));
}

/**
 * The note under the legend laid out in `room` px: its lines (`noteLines`, at most `noteMostLines`) and their top, `under` the legend. Never
 * down to `foot`, what stands at the map's foot (the volume strip's names, `stripNamesTop`, or the plot's bottom): there it takes fewer lines,
 * one at least (a phone held sideways, 844 x 207, 2026-11-19: on its 138 px plot the second line ran under "Binance 15m candles"). Lines are
 * 13 px apart and 12 px tall; where even the first reaches the foot, the strip leaves the name under it out (`StripDraw.clear`).
 */
export function layNote(measure: (words: string) => number, note: string, room: number, o: { ph: number; under: number; foot: number }): { lines: string[]; top: number } {
  const top = o.under, most = noteMostLines(o.ph, o.under), fit = Math.max(1, Math.floor((o.foot - top + 1) / 13));
  return { lines: noteLines(measure, note, room, Math.min(most, fit)), top };
}
