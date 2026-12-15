/**
 * Letting go of a store's minutes past its retention. The footprint and flow tables are keyed by (inst, t), and `t` alone has no index, so
 * `DELETE ... WHERE t < ?` read every row of the table at every save (every 30 s) on the server's only thread: a week of every market's
 * footprint rows and flow seconds, measured on 8787's store at 0.9 to 1.1 s for the footprint and 0.3 s for the flow, each time (2026-12-05,
 * `Research_Findings.md`). The key's index holds `t` and the row id, a few dozen bytes a minute, and reading through it took 20 to 30 ms:
 * the depth store prunes the same way (store.mts). The edge also has to move `PRUNE_EVERY_MS` before minutes past it are looked for again.
 */
export const pruneSql = (table: string): string => `DELETE FROM ${table} WHERE rowid IN (SELECT rowid FROM ${table} WHERE t < ?)`;
/** How far the retention's edge moves before a store looks for minutes past it again: 6 times an hour instead of 120. */
export const PRUNE_EVERY_MS = 10 * 60_000;

/**
 * When a store last let minutes go. None yet, so its first save prunes: what a restart found past the edge goes at once. Minutes a few past
 * the edge only wait for the next prune; they are real minutes, a little older than the retention.
 */
export class PruneClock {
  #before = -Infinity;
  /**
   * Whether the retention's edge (`expireBefore`) has moved far enough since the last prune, or is behind it: the machine's clock was put
   * back, and the clock starts again from there rather than wait until the edge is past the last prune again.
   */
  due(expireBefore: number): boolean { return expireBefore - this.#before >= PRUNE_EVERY_MS || expireBefore < this.#before; }
  /** The prune at `expireBefore` was committed. */
  done(expireBefore: number): void { this.#before = expireBefore; }
}
