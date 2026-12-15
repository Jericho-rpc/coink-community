import type { TableCell } from './pane-table.ts';

/**
 * Picking one line out of many (Karl, 2026-12-04: on the Long/Short pane the venues' lines tangle, "very hard to actually visualize or isolate one of
 * the lines"; designed with Neon and the advisor). One rule for every pane that draws a line per venue or per group (the Long/Short pane with
 * Hyperliquid's groups, the Funding pane's Every venue):
 *
 * - **Hover** a table row, or a row of the header's Lines menu: that line is drawn last and thicker, the others faded; nothing is saved and the scale
 *   stays as it is (a scale that moved under a pointer crossing the rows would make every line jump).
 * - **Click** (or tap) a row: the line is hidden or shown again, and the scale fits the lines still drawn (the gain hiding has over fading: two
 *   lines near 77 % no longer press two near 50 % into a thin band). The row stays in the table, muted, its box hollow, so it is shown again where
 *   it was hidden. A row with a box shows or hides; a row without one chooses (the Funding pane's rows of one venue choose that venue).
 * - The header's **Lines** button lists every line with a switch and Show all, and reads "Lines 3/5" while some are hidden: the way back with the
 *   table off, on a phone and on a narrow pane.
 *
 * Hidden lines are kept per pane by a coin-free key (an exchange's name, `hl:<group>`), in this browser and in saved layouts; an absent key is a
 * line shown, so a venue added later is drawn. The last line drawn cannot be hidden, and where every line present is hidden (another coin, a split
 * changed) all are drawn without changing what is kept: never a blank pane. Hiding is drawing only: the lines are still read, the Range summary
 * and the Funding pane's median count every line.
 */

/** The panes that keep hidden lines. */
export const LINE_PANES = ['ls', 'funding'] as const;
export type LinePane = (typeof LINE_PANES)[number];
/** Each pane's hidden lines, by key. */
export type HiddenLines = Partial<Record<LinePane, readonly string[]>>;

/** At most this many keys a pane, each at most `KEY_MAX` characters: a layouts file can come from anywhere. */
const KEYS_MAX = 64, KEY_MAX = 64;

/** A saved value read as hidden lines: only the panes known, only short strings, each once. */
export function readHiddenLines(saved: unknown): HiddenLines {
  const out: HiddenLines = {};
  if (!saved || typeof saved !== 'object' || Array.isArray(saved)) return out;
  for (const pane of LINE_PANES) {
    const list = (saved as Record<string, unknown>)[pane];
    if (!Array.isArray(list)) continue;
    const keys = [...new Set(list.filter((k): k is string => typeof k === 'string' && k.length > 0 && k.length <= KEY_MAX))].slice(0, KEYS_MAX);
    if (keys.length) out[pane] = keys;
  }
  return out;
}

/** The pane's list set to `keys` (the pane left out where none is hidden), the other panes' as they were. */
function withKeys(hidden: HiddenLines, pane: LinePane, keys: readonly string[]): HiddenLines {
  const out: HiddenLines = { ...hidden };
  if (keys.length) out[pane] = keys; else delete out[pane];
  return out;
}

/**
 * `key` hidden or shown again. Hiding the last line drawn among `present` (the pane's lines now) changes nothing: the pane is never left blank by a
 * click. Keys hidden on another coin or split are kept.
 */
export function toggleLine(hidden: HiddenLines, pane: LinePane, key: string, present: readonly string[]): HiddenLines {
  const list = hidden[pane] ?? [];
  if (list.includes(key)) return withKeys(hidden, pane, list.filter(k => k !== key));
  const shown = present.filter(k => !list.includes(k));
  if (shown.length <= 1 && shown.includes(key)) return hidden;
  return withKeys(hidden, pane, [...list, key].slice(-KEYS_MAX));
}

/** Every line of the pane shown again. */
export function showAllLines(hidden: HiddenLines, pane: LinePane): HiddenLines {
  return hidden[pane]?.length ? withKeys(hidden, pane, []) : hidden;
}

/**
 * The keys of `present` (the pane's rows) drawn hidden: none where every one of `drawable` (those with something to draw in view) would be, so all
 * are drawn then and what is kept is unchanged.
 */
export function hiddenAmong(list: readonly string[] | undefined, present: readonly string[], drawable: readonly string[] = present): Set<string> {
  if (!list?.length) return new Set();
  const off = present.filter(k => list.includes(k));
  return drawable.length > 0 && drawable.every(k => list.includes(k)) ? new Set() : new Set(off);
}

/** How a line is drawn while one is brought forward by a pointer: the one in front, the others faded; with none in front, every line plainly. */
export interface LineLook { front: boolean; faded: boolean }
export function lineLook(key: string, hover: string | null): LineLook {
  return { front: hover !== null && key === hover, faded: hover !== null && key !== hover };
}
/** The opacity of a faded line and of its end mark. */
export const FADED_ALPHA = 0.22;
export const FADED_MARK_ALPHA = 0.3;

/** The lines in drawing order: the one a pointer brought forward last, so it lies over the others. */
export function frontLast<T>(lines: readonly T[], keyOf: (line: T) => string, hover: string | null): T[] {
  if (hover === null) return [...lines];
  return [...lines.filter(l => keyOf(l) !== hover), ...lines.filter(l => keyOf(l) === hover)];
}

/** The line a pointer brings forward: the one under it on a row or in the menu, where that line is drawn (a hidden one's row brings none). */
export function hoverLine(row: string | null, menu: string | null, drawn: readonly string[]): string | null {
  const key = menu ?? row;
  return key !== null && drawn.includes(key) ? key : null;
}

/** "3/5": how many of the lines present are drawn, said by the Lines button while some are hidden; empty while all are drawn. */
export function linesCount(hidden: ReadonlySet<string>, present: readonly string[]): string {
  const off = present.filter(k => hidden.has(k)).length;
  return off ? `${present.length - off}/${present.length}` : '';
}

/**
 * Table rows of lines with their boxes (`TableCell.box`): each row's name with a box in its line's colour, filled while the line is drawn; a hidden
 * line's figures stay in the row (they are read still), in the muted colour, so a hidden line is told from one without a reading ("–").
 */
export function boxedRows(rows: readonly (readonly TableCell[])[], keys: readonly string[], colors: readonly string[], hidden: ReadonlySet<string>, muted: string): TableCell[][] {
  return rows.map((row, i) => {
    const key = keys[i], off = key !== undefined && hidden.has(key);
    // A row with no line's key (the Funding pane's median) has no box: it is not shown or hidden.
    if (key === undefined) return row.map(cell => ({ ...cell }));
    return row.map((cell, c) => c === 0
      ? { ...cell, box: { color: colors[i] ?? muted, on: !off }, ...(off ? { color: muted } : {}) }
      : off ? { ...cell, color: muted, bar: undefined, bold: false } : { ...cell });
  });
}
