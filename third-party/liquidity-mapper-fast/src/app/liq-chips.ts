/**
 * The phone Liq tab's buttons (Karl, 2026-11-29: "all the options visible, immediately evident, and if you click, they immediately show
 * up"): whose levels, as a grid of seven (one group of traders, or two or three side by side), and what they are (liquidations, stops, take
 * profits, and liquidations beside stops). They read and write the page's one choice (`LiqLevelSettings`) through the Levels control's own
 * presses (`pressGroup`, `pressSplit`, `pressPart`), so a button and the Levels control never disagree; every saved choice lights exactly
 * one cell (`chipState`), and what a phone draws for it is `phoneColumns`. Pure, tested in tests/app-liq-chips.test.mts.
 *
 * Under the tiers' comparison lock (liq-view.ts `compareLocked`, 2026-12-02) the three splits of traders carry a Plus mark (`lockedCell`), a
 * press on one changes nothing (`compare`: the tab says why, with the way to Plus), and a saved one is drawn as its left group (`lockedChoice`).
 * Each function takes the lock in force on the page unless it is told otherwise (`locked`).
 */
import { splitFor, splitGroups, traderSplit, type LiqGroup, type LiqLevelSettings, type LiqPart, type LiqSplit, type TraderSplit } from './liq-url.ts';
import { compareLocked, effectiveView, lockedChoice, splitPair, type LiqChoice, type LiqView } from './liq-view.ts';
import { pressGroup, pressPart, pressSplit, shownChoice } from './levels-control.ts';

/**
 * A cell of the grid: one group of traders (the first row), two side by side (the second: Everyone | +PnL, Everyone | −PnL, +PnL | −PnL), or all
 * three (the third, as wide as the grid; one row sideways).
 */
export type WhoCell = LiqGroup | TraderSplit;
export const WHO_CELLS: readonly WhoCell[] = ['all', 'profitable', 'losing', 'groups', 'groupsLosing', 'pnl', 'cohorts'];
export const isGroupCell = (cell: WhoCell): cell is LiqGroup => cell === 'all' || cell === 'profitable' || cell === 'losing';
/** A button of the kinds' row: a kind (a switch), or Liquidations | Stops (`kinds`, a split of the two). */
export type WhatChip = LiqPart | 'kinds';
export const WHAT_CHIPS: readonly WhatChip[] = ['liq', 'stops', 'takes', 'kinds'];

/**
 * The split a phone draws for a choice: none without Plus; Liquidations | Stops while both kinds are on (`splitFor`), else none (the split is
 * kept and comes back with the kind, as everywhere); a split of traders whatever kinds are on, take profits alone included: on the phone the
 * columns stay when liquidations and stops are both switched off, each column then its traders' take profits (Karl's way through the tab:
 * the two groups side by side, then the take profits, then liquidations off). The map's column draws take profits alone as one (`splitFor`).
 */
export function phoneSplit(s: LiqChoice, member: boolean, locked: boolean = compareLocked()): LiqSplit {
  if (!member) return 'none';
  const drawn = lockedChoice(s, locked), split = drawn.split ?? 'none';
  return traderSplit(split) ? split : splitFor(split, drawn);
}

/**
 * The columns a phone draws, left to right: the one view (the free view without Plus), Liquidations | Stops of the chosen traders (take
 * profits with the left one, as on the map), or a split of traders, each column a group of its own with the kinds that are on and its own
 * take profits (each group's own: under Everyone | +PnL too, where the map's column gives them to the left column alone).
 */
export function phoneColumns(s: LiqChoice, member: boolean, locked: boolean = compareLocked()): LiqView[] {
  const drawn = lockedChoice(s, locked), split = phoneSplit(drawn, member, false);
  if (split === 'none') return [effectiveView({ ...drawn, split: 'none' }, member)];
  if (split === 'kinds') { const pair = splitPair(drawn, true)!; return [pair.left, pair.right]; }
  // Each group added up, side by side included (a phone has no room for each group's two columns: 2026-12-03).
  return splitGroups(split).map((group): LiqView => ({ liq: drawn.liq, stops: drawn.stops, takes: drawn.takes, group }));
}

/**
 * The set the summary above the columns weighs: everyone's under a split of traders (the groups add up to it), else the first column's (the
 * one view, or the liquidations of Liquidations | Stops).
 */
export function phoneSummaryView(s: LiqChoice, member: boolean, locked: boolean = compareLocked()): LiqView {
  const cols = phoneColumns(s, member, locked), first = cols[0]!;
  return traderSplit(phoneSplit(s, member, locked)) ? { liq: first.liq, stops: first.stops, takes: first.takes, group: 'all' } : first;
}
/** Everything the tab draws for a choice: its columns and its summary's set (liq-view.ts `setPhoneDrawn`: their snapshots count for the candles). */
export const phoneDrawnViews = (s: LiqChoice, member: boolean, locked: boolean = compareLocked()): LiqView[] => [...phoneColumns(s, member, locked), phoneSummaryView(s, member, locked)];

/** What the buttons show for a choice: the lit cell (what is drawn), each kind's switch, and Liquidations | Stops drawn, kept or not chosen. */
export interface ChipState {
  who: WhoCell;
  kinds: Record<LiqPart, boolean>;
  /** `kept`: chosen, not drawn while a kind it needs is off (it comes back with the kind). */
  kindsSplit: 'on' | 'kept' | 'off';
}
export function chipState(s: LiqChoice, member: boolean, locked: boolean = compareLocked()): ChipState {
  // Under the comparison lock the cells say what is drawn (a saved split of traders as its left group), as they do without Plus.
  const drawn = lockedChoice(s, locked), shown = shownChoice(drawn, member), split = phoneSplit(drawn, member, false), saved = member ? drawn.split ?? 'none' : 'none';
  return {
    who: traderSplit(split) ? split : shown.group,
    kinds: { liq: shown.liq, stops: shown.stops, takes: shown.takes },
    kindsSplit: split === 'kinds' ? 'on' : saved === 'kinds' ? 'kept' : 'off',
  };
}

/** Whether a button is part of Plus: everything but everyone's liquidations. */
export const paidCell = (cell: WhoCell): boolean => cell !== 'all';
export const paidChip = (chip: WhatChip): boolean => chip !== 'liq';
/** Whether a cell carries the Plus mark: a paid one without Plus, or a split of traders under the comparison lock (its groups alone stay free). */
export const lockedCell = (cell: WhoCell, member: boolean, locked: boolean = compareLocked()): boolean => (!member && paidCell(cell)) || (locked && !isGroupCell(cell));

/**
 * What a press does: a change of the choice, the presentation of Plus (a paid button without it: nothing changes), the comparison lock's line
 * (`compare`: a split of traders under the tiers without Plus; nothing changes, the tab says why with the way to Plus), or nothing (the last kind on).
 */
export type ChipPress = { change: Partial<LiqLevelSettings> } | 'plus' | 'compare' | 'last';

/**
 * A cell pressed: a group as the Levels control's Traders does (it ends a split of traders; Liquidations | Stops stays, both its columns
 * being that group's), or a split of traders with the kinds that are on, take profits alone included (`phoneSplit`), in place of any split.
 */
export function pressWho(s: LiqChoice, cell: WhoCell, member: boolean, locked: boolean = compareLocked()): ChipPress {
  if (isGroupCell(cell)) return pressGroup(s, cell, member);
  if (!member) return 'plus';
  if (locked) return 'compare';
  return { change: { split: cell } };
}

/**
 * A kind pressed: its switch, as the Levels control's (one kind always stays on). Liquidations | Stops pressed: drawn, it goes (one column);
 * otherwise it comes, with both kinds on, as the Levels control's Split does, in place of a split of traders.
 */
export function pressWhat(s: LiqChoice, chip: WhatChip, member: boolean, locked: boolean = compareLocked()): ChipPress {
  if (chip !== 'kinds') return pressPart(s, chip, member);
  if (!member) return 'plus';
  return phoneSplit(s, member, locked) === 'kinds' ? { change: { split: 'none' } } : pressSplit(s, 'kinds', member, locked);
}

/**
 * What the tab keeps loaded while it shows (liq-view.ts `liveAsk`'s `warm`): every group's liquidations, stops and take profits, so a
 * button pressed draws at once instead of waiting for its file (about 60 KB compressed per snapshot, read only while the tab shows).
 */
export const WARM_VIEWS: readonly LiqView[] = Object.freeze((['all', 'profitable', 'losing'] as const).map(group => Object.freeze({ liq: true, stops: true, takes: true, group })));
