import { slow as defaultLog, type SlowLog } from './slow-log.mts';

/**
 * The work the server does on its own after the start (filling the footprint's lists, packing the absorption hours, warming the tracker's
 * hours, keeping the footprint's sums): one job after another, each a turn at a time. A turn is given once the last request's work is
 * `quietMs` behind, so the questions of a page that is loading go first, or once the job has waited `parkMs` whatever the requests do, so a
 * busy page never stops it; and never two turns in one pass of the event loop. A request's work is told by `busy()`, never counted in flight:
 * a socket's subscriptions and a long/short wait stay open for minutes and would starve every job.
 *
 * Before 2026-12-05 the jobs ran on timers of their own from 3, 8 and 10 s after the start, side by side and beside the page's first questions,
 * and the server's answers took one to two seconds in that first minute (`Research_Findings.md`).
 */
export const LANE_QUIET_MS = 100, LANE_PARK_MS = 1_000;

/**
 * Wait for the job's next turn, no sooner than `restMs` from now: resolves when it is given (never once the lane is closed, so a job stops
 * where it waits).
 */
export type Turn = (restMs?: number) => Promise<void>;

export class WorkLane {
  readonly #quietMs: number;
  readonly #parkMs: number;
  readonly #log: SlowLog;
  #busyAt = -Infinity;
  #waiting: { job: string; since: number; notBefore: number; go: () => void } | null = null;
  #timer: NodeJS.Timeout | null = null;
  #immediate: NodeJS.Immediate | null = null;
  /** The turn under way: its job and when it was given (`performance.now()`), so its length is logged when it ends. */
  #turn: { job: string; t0: number } | null = null;
  #closed = false;

  constructor({ quietMs = LANE_QUIET_MS, parkMs = LANE_PARK_MS, log = defaultLog }: { quietMs?: number; parkMs?: number; log?: SlowLog } = {}) {
    this.#quietMs = quietMs; this.#parkMs = parkMs; this.#log = log;
  }

  /** A request's work ran now (a route, a socket question, a turn of either). */
  busy(): void { this.#busyAt = performance.now(); }

  /**
   * Run `jobs` one after another, each with its `Turn` to wait on between its turns (its first turn is given as any other). A job that throws
   * is logged and the next one runs. Each job's end is noted in the log (`job <name> done`: how long from its first turn, and how many turns).
   */
  async run(jobs: readonly (readonly [string, (turn: Turn) => Promise<void> | void])[]): Promise<void> {
    for (const [name, job] of jobs) {
      await this.#next(name, 0);
      const began = performance.now();
      let turns = 1, failed = false;
      try { await job((restMs = 0) => { turns++; return this.#next(name, restMs); }); } catch (error) { failed = true; console.error(`server job ${name}:`, error); }
      this.#end();
      this.#log.note(`job ${name} done`, { ms: Math.round(performance.now() - began), turns, ...(failed ? { failed } : {}) });
    }
  }

  /** Give no more turns: a job waiting for one stops there. */
  close(): void {
    this.#closed = true; this.#waiting = null; this.#end();
    if (this.#timer) clearTimeout(this.#timer);
    if (this.#immediate) clearImmediate(this.#immediate);
    this.#timer = null; this.#immediate = null;
  }

  /** The next turn of `job`, no sooner than `restMs` from now (a job that wants the thread less than all the time it is quiet). */
  #next(job: string, restMs: number): Promise<void> {
    this.#end();
    if (this.#closed) return new Promise<void>(() => {});
    return new Promise<void>(go => { const now = performance.now(); this.#waiting = { job, since: now, notBefore: now + restMs, go }; this.#schedule(); });
  }

  #schedule(): void {
    const waiting = this.#waiting;
    if (!waiting || this.#closed || this.#timer || this.#immediate) return;
    const now = performance.now();
    const wait = Math.max(waiting.notBefore - now, Math.min(this.#quietMs - (now - this.#busyAt), this.#parkMs - (now - waiting.since)));
    // Quiet already: right after the rest of this pass (the poll for what arrived comes first). Otherwise a timer, looked at again when it fires.
    if (wait <= 0) this.#immediate = setImmediate(() => { this.#immediate = null; this.#give(); });
    else { this.#timer = setTimeout(() => { this.#timer = null; this.#give(); }, Math.ceil(wait)); this.#timer.unref(); }
  }

  #give(): void {
    const waiting = this.#waiting;
    if (!waiting || this.#closed) return;
    const now = performance.now();
    if (now < waiting.notBefore || (now - this.#busyAt < this.#quietMs && now - waiting.since < this.#parkMs)) { this.#schedule(); return; }
    this.#waiting = null;
    this.#turn = { job: waiting.job, t0: now };
    waiting.go();
  }

  #end(): void {
    if (this.#turn) { this.#log.slice(`job ${this.#turn.job}`, this.#turn.t0); this.#turn = null; }
  }
}
