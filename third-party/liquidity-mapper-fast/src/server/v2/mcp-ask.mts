import type { McpToolResult } from './mcp.mts';

/** How the tools for AI apps read what they were asked and write what they answer (mcp-tools.mts about the recording, member-tools.mts for a member). */
export const ANSWER_CHARS = 8_192;
/** The most bars a series answers; a longer window keeps its newest bars and says so. */
export const MAX_BARS = 200;
/** The most events one answer lists. */
export const MAX_EVENTS = 50;
/** The smallest large order a question may ask about: below it a week is hundreds of thousands of rows to sort on the recorder's thread. */
export const MIN_ORDER_USD = 100_000;
const MINUTE = 60_000, HOUR = 3_600_000;
export const TIMEFRAMES: Readonly<Record<string, number>> = { '1m': MINUTE, '5m': 5 * MINUTE, '15m': 15 * MINUTE, '30m': 30 * MINUTE, '1h': HOUR, '4h': 4 * HOUR, '1d': 24 * HOUR };

export type Args = Record<string, unknown>;
export class AskError extends Error {}

// ---- Numbers and times as an AI reads them -----------------------------------------------------------------------------------------

export const usd = (x: number): number => Math.round(x);
export const sig = (x: number, digits = 7): number => Number.isFinite(x) ? Number(x.toPrecision(digits)) : 0;
export const coins = (x: number): number => Number(x.toFixed(Math.abs(x) >= 1_000 ? 1 : 3));
export const pct = (x: number): number => Number(x.toFixed(2));
export const minuteTime = (t: number): string => `${new Date(t).toISOString().slice(0, 16)}Z`;
export const secondTime = (t: number): string => `${new Date(t).toISOString().slice(0, 19)}Z`;
export const share = (x: number): number => Number(Math.max(0, Math.min(1, x)).toFixed(2));

/** A time an AI wrote: ISO 8601 (a date and time, or a date), or milliseconds since 1970. */
export function timeOf(value: unknown, name: string): number | null {
  if (value === undefined || value === null || value === '') return null;
  const t = typeof value === 'number' ? value : typeof value === 'string' ? (/^\d+$/.test(value.trim()) ? Number(value) : Date.parse(value)) : NaN;
  if (!Number.isFinite(t) || t < 0) throw new AskError(`${name} must be an ISO 8601 time such as 2026-12-04T10:00Z, or milliseconds`);
  return t;
}
export function choice<T extends string>(value: unknown, name: string, options: readonly T[], fallback: T): T {
  if (value === undefined || value === null || value === '') return fallback;
  if (typeof value === 'string' && (options as readonly string[]).includes(value)) return value as T;
  throw new AskError(`${name} must be one of ${options.join(', ')}`);
}
export function count(value: unknown, name: string, fallback: number, max: number, min = 1): number {
  if (value === undefined || value === null || value === '') return fallback;
  const n = Number(value);
  if (!Number.isInteger(n) || n < min || n > max) throw new AskError(`${name} must be a whole number from ${min} to ${max}`);
  return n;
}

/** The smallest size asked for, or what it is without one. */
export function smallest(value: unknown, fallback: number, floor: number): number {
  const min = value === undefined || value === null || value === '' ? fallback : Number(value);
  if (!Number.isFinite(min) || min < floor) throw new AskError(`min_usd must be a number${floor ? ` of at least ${floor}` : ''}`);
  return min;
}
/** The answer as JSON text within `ANSWER_CHARS`: rows of `trim` are dropped from its start (the oldest) until it fits, and the count is said. */
export function fit(answer: Record<string, unknown>, trim?: string): McpToolResult {
  let text = JSON.stringify(answer);
  const rows = trim ? answer[trim] : undefined, note = typeof answer.note === 'string' ? `${answer.note}; ` : '';
  if (text.length > ANSWER_CHARS && Array.isArray(rows)) {
    let dropped = 0;
    while (text.length > ANSWER_CHARS && rows.length > 1) {
      const step = Math.max(1, Math.ceil(rows.length * (1 - ANSWER_CHARS / text.length)));
      rows.splice(0, step); dropped += step;
      text = JSON.stringify({ ...answer, [trim!]: rows, droppedOldest: dropped, note: `${note}${dropped} older rows left out to keep the answer short: ask for a shorter window or a longer timeframe` });
    }
  }
  return { text };
}
export const refusal = (error: unknown): McpToolResult => {
  if (error instanceof AskError) return { text: JSON.stringify({ error: error.message }), isError: true };
  throw error;
};
