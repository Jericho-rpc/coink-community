/** The Data window's days: UTC days as a date field writes them, and the range a download may cover. Pure. */
import type { SetId } from './csv.ts';

export const DAY_MS = 86_400_000;
export const dayOf = (t: number): number => Math.floor(t / DAY_MS) * DAY_MS;
export const dayText = (t: number): string => new Date(t).toISOString().slice(0, 10);
/** A date field's day, or NaN. */
export const readDay = (text: string): number => /^\d{4}-\d{2}-\d{2}$/.test(text) ? Date.parse(`${text}T00:00:00Z`) : NaN;

/** At most this many days in one download: written to the disk as it goes, or held in memory until its end. */
const MOST: Readonly<Record<SetId, readonly [disk: number, memory: number]>> = { book: [7, 1], footprint: [14, 3], flow: [92, 31], trades: [92, 31], liquidations: [92, 31], oi: [92, 31], levels: [366, 92] };
export const mostDays = (set: SetId, disk: boolean): number => MOST[set][disk ? 0 : 1];

/** The first and last UTC days there are. */
export interface Span { first: number; last: number }
/** A range of days, both ends counted. */
export interface Days { from: number; to: number }

/** A range asked for, held inside what there is and to `most` days: the end just chosen stays and the other moves. */
export function fitDays(asked: Days, span: Span, most: number, chose: 'from' | 'to' = 'to'): Days {
  const inside = (t: number): number => Number.isFinite(t) ? Math.min(span.last, Math.max(span.first, dayOf(t))) : span.last;
  let from = inside(asked.from), to = inside(asked.to);
  if (from > to) { if (chose === 'from') to = from; else from = to; }
  if (countDays({ from, to }) > most) { if (chose === 'from') to = from + (most - 1) * DAY_MS; else from = to - (most - 1) * DAY_MS; }
  return { from, to };
}
export const countDays = (d: Days): number => Math.round((d.to - d.from) / DAY_MS) + 1;

/** A size in bytes as a person reads it. */
export function bytesText(n: number): string {
  if (n < 1e6) return `${Math.max(1, Math.round(n / 1e3))} KB`;
  const [v, unit] = n < 1e9 ? [n / 1e6, 'MB'] : [n / 1e9, 'GB'];
  return `${v < 10 ? Number(v.toFixed(1)) : Math.round(v)} ${unit}`;
}
