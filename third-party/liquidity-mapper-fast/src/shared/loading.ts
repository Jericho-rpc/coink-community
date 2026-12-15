/**
 * A recorder's first read of its store, a row at a time. The constructor takes every row at once (the browser's stores and the tests); the
 * server takes them in turns of its event loop (`server/v2/start.mts`), so that it answers while its week of recordings loads: read in one go
 * they held the server's only thread for some 39 s at every start (2026-12-05, `Research_Findings.md`).
 */
export class Loading<T> {
  #rows: Iterator<T> | null;
  readonly #take: (row: T) => void;
  readonly #end: () => void;

  /** `take` is given each row in the store's order; `end` runs once, after the last. */
  constructor(rows: Iterable<T>, take: (row: T) => void, end: () => void = () => {}) {
    this.#rows = rows[Symbol.iterator](); this.#take = take; this.#end = end;
  }

  /** Takes rows while `more()` says to go on; true once there are none left (the last taken and `end` run, or the loading cancelled). */
  step(more: () => boolean): boolean {
    const rows = this.#rows;
    if (!rows) return true;
    while (more()) {
      const next = rows.next();
      if (next.done) { this.#rows = null; this.#end(); return true; }
      this.#take(next.value);
    }
    return false;
  }

  /** Takes every row left. */
  finish(): void { this.step(() => true); }

  /** Takes no more and lets the store's reader go (a server stopped while it loads). */
  cancel(): void { const rows = this.#rows; this.#rows = null; rows?.return?.(); }
}
