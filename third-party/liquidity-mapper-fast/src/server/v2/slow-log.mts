import fs from 'node:fs';
import v8 from 'node:v8';
import { PerformanceObserver, constants, performance } from 'node:perf_hooks';

/**
 * `SLOW_LOG=<file>`: what held the server's only thread, a JSON line each, so a slow answer can be put down to what ran then (diagnostics,
 * off by default; the start's slow answers of 2026-12-05 could not be told apart without it, `Research_Findings.md`):
 * - every synchronous slice of the server's own work that took `SLOW_SLICE_MS` (40 ms) or more, named (`slice`): the columns route by
 *   instrument (prepared, answered, encoded), the jobs after the start a turn at a time, each store's flush and its commit, the start's turns,
 *   a route's synchronous part and its answer written out;
 * - every garbage collection of `SLOW_GC_MS` (20 ms) or more, with its kind and the heap after it;
 * - a line every `SLOW_BEAT_MS` (10 s) with the heap and the event loop's worst delay since the line before, so a stall no slice names is
 *   still placed in time (the server's own delay figure is kept from the start and never reset). The delay is the log's own: a tick every
 *   `LAG_TICK_MS` and the gaps between ticks beyond it. Node's delay histogram forgets its last reading when it is reset, so a stall that
 *   ended in the same pass as the line before was in no line at all.
 * Every line has `at` (wall clock, ms) and `t` (`performance.now()`, ms), the one clock all of them are on. Written off the loop, a batch at a
 * time, at most `SLOW_QUEUE` lines waiting (more are counted and dropped): a synchronous append on a slow disk would hold the very loop it
 * measures. What is still waiting when the server stops is written then. A file stops growing at `SLOW_LOG_MAX_MB` (64 MiB, counted from
 * what it held when opened), with a last line saying so: a log left on writes some megabytes a day.
 */
export interface SlowLog {
  /** Whether lines are written. */
  readonly on: boolean;
  /** A slice of work that began at `t0` (`performance.now()`) and ends now, written when it took the threshold or more. */
  slice(what: string, t0: number, extra?: Record<string, unknown>): void;
  /** A line whatever its duration (a phase that ended, a count). */
  note(what: string, extra?: Record<string, unknown>): void;
  /** Stop the clock lines and the collector's observer, and write what is waiting. */
  close(): void;
}

export const SLOW_SLICE_MS = 40, SLOW_GC_MS = 20, SLOW_BEAT_MS = 10_000, SLOW_QUEUE = 5_000, SLOW_MAX_BYTES = 64 * 1_048_576;
/** How often the log's own clock ticks to measure the event loop's delay (a stall holds the next tick back). */
const LAG_TICK_MS = 10;

const OFF: SlowLog = { on: false, slice() {}, note() {}, close() {} };
const MB = 1_048_576;
const round = (ms: number): number => Math.round(ms * 10) / 10;
const GC_KINDS: Record<number, string> = {
  [constants.NODE_PERFORMANCE_GC_MAJOR]: 'major', [constants.NODE_PERFORMANCE_GC_MINOR]: 'minor',
  [constants.NODE_PERFORMANCE_GC_INCREMENTAL]: 'incremental', [constants.NODE_PERFORMANCE_GC_WEAKCB]: 'weak',
};

/** A log writing to `file`, or one that writes nothing without a file. */
export function openSlowLog(file: string | undefined, { sliceMs = SLOW_SLICE_MS, gcMs = SLOW_GC_MS, beatMs = SLOW_BEAT_MS, queue = SLOW_QUEUE, maxBytes = SLOW_MAX_BYTES } = {}): SlowLog {
  if (!file) return OFF;
  let lines: string[] = [], writing = false, dropped = 0, closed = false, full = false;
  /** What the file holds, the lines waiting included (a character a byte: the lines are JSON of names and numbers). */
  let bytes = 0;
  try { bytes = fs.statSync(file).size; } catch { /* a new file */ }
  const flush = async (): Promise<void> => {
    if (writing) return;
    writing = true;
    try {
      while (lines.length && !closed) { const batch = lines.join(''); lines = []; await fs.promises.appendFile(file, batch).catch(() => undefined); }
    } finally { writing = false; }
  };
  const write = (entry: Record<string, unknown>): void => {
    if (closed || full) return;
    if (lines.length >= queue) { dropped++; return; }
    if (dropped) { entry.droppedBefore = dropped; dropped = 0; }
    let line: string;
    try { line = `${JSON.stringify(entry)}\n`; } catch { return; }
    if (bytes + line.length > maxBytes) {
      // The last line, and the clocks stopped: nothing more is written to this file.
      full = true; stop();
      line = `${JSON.stringify({ at: Date.now(), t: round(performance.now()), what: 'capped', maxBytes })}\n`;
    }
    bytes += line.length;
    lines.push(line);
    void flush();
  };
  const wall = (t: number): number => Math.round(performance.timeOrigin + t);
  const heapMb = (): number => Math.round(v8.getHeapStatistics().used_heap_size / MB);
  // The gaps between the clock's ticks since the last beat line; the tick's own time is never reset, so a stall is counted once, in a line.
  let lastTick = performance.now(), gaps: number[] = [];
  const ticker = setInterval(() => { const now = performance.now(); gaps.push(now - lastTick); lastTick = now; }, LAG_TICK_MS);
  ticker.unref();
  const gc = new PerformanceObserver(list => {
    for (const entry of list.getEntries()) {
      if (entry.duration < gcMs) continue;
      const detail = entry.detail as { kind?: number; flags?: number } | undefined;
      write({ at: wall(entry.startTime), t: round(entry.startTime), ms: round(entry.duration), what: 'gc', kind: GC_KINDS[detail?.kind ?? -1] ?? detail?.kind ?? null, flags: detail?.flags ?? null, heapMB: heapMb() });
    }
  });
  gc.observe({ entryTypes: ['gc'] });
  const stop = (): void => { clearInterval(beat); clearInterval(ticker); gc.disconnect(); };
  const beat = setInterval(() => {
    const m = process.memoryUsage(), seen = gaps.sort((a, b) => a - b), delay = (q: number): number | null => seen.length ? round(Math.max(0, seen[Math.min(seen.length - 1, Math.floor(q * seen.length))]! - LAG_TICK_MS)) : null;
    gaps = [];
    write({ at: Date.now(), t: round(performance.now()), what: 'beat', heapMB: Math.round(m.heapUsed / MB), heapTotalMB: Math.round(m.heapTotal / MB), externalMB: Math.round(m.external / MB),
      arrayBuffersMB: Math.round(m.arrayBuffers / MB), rssMB: Math.round(m.rss / MB), lagMaxMs: delay(1), lagP99Ms: delay(0.99), ticks: seen.length });
  }, beatMs);
  beat.unref();
  const limit = v8.getHeapStatistics().heap_size_limit;
  write({ at: Date.now(), t: round(performance.now()), what: 'start', pid: process.pid, node: process.version, heapLimitMB: Math.round(limit / MB), heapMB: heapMb(), sliceMs, gcMs });
  return {
    on: true,
    slice(what, t0, extra) {
      const ms = performance.now() - t0;
      if (ms >= sliceMs) write({ at: wall(t0), t: round(t0), ms: round(ms), what, ...extra });
    },
    note(what, extra) { write({ at: Date.now(), t: round(performance.now()), what, ...extra }); },
    close() {
      if (closed) return;
      stop();
      const rest = lines.join(''); lines = []; closed = true;
      if (rest) try { fs.appendFileSync(file, rest); } catch { /* a log that cannot be written is none */ }
    },
  };
}

/** The server's log: `SLOW_LOG` names its file (none: nothing is written or timed beyond a clock read). */
export const slow: SlowLog = openSlowLog(process.env.SLOW_LOG || undefined, {
  sliceMs: Number(process.env.SLOW_SLICE_MS) || SLOW_SLICE_MS, maxBytes: (Number(process.env.SLOW_LOG_MAX_MB) || SLOW_MAX_BYTES / 1_048_576) * 1_048_576,
});

/**
 * A store's `COMMIT`, timed apart in the log (`commit <store>`): the recordings' connections sync the disk at every commit, and a commit can
 * run the database's checkpoint.
 */
export function commit(db: { exec(sql: string): void }, store: string): void {
  const t0 = performance.now();
  db.exec('COMMIT');
  slow.slice(`commit ${store}`, t0);
}
