import { DatabaseSync } from 'node:sqlite';
import { commit } from './slow-log.mts';
import { FlowRecorder as FlowCore, type FlowMinuteRow, type FlowStore } from '../../shared/flow.ts';
import { PruneClock, pruneSql } from './prune.mts';

export { FLOW_SEC, encodeFlowFrame, encodeFlowMinutes, type FlowFrame, type FlowUpdate } from '../../shared/flow.ts';

/**
 * Recorded flow minutes in the history database: one row per instrument-minute, the 60 buy seconds then the 60 sell seconds as Float32,
 * then the 60 price seconds (480 bytes, a row from before prices were kept, has no prices; 720 bytes has).
 */
const toRow = (row: { inst: string; t: number; data: Uint8Array }): FlowMinuteRow | null => {
  if (row.data.byteLength !== 480 && row.data.byteLength !== 720) return null;
  const copy = row.data.slice().buffer;
  return { inst: row.inst, t: row.t, buy: new Float32Array(copy, 0, 60), sell: new Float32Array(copy, 240, 60), ...(row.data.byteLength === 720 ? { px: new Float32Array(copy, 480, 60) } : {}) };
};

/**
 * Rows one read of the start takes, in the table's own order (the order one read of them all gave, so the recorder is filled as it was):
 * about 25 ms on 8787's store (2026-12-05, `Research_Findings.md`).
 */
const LOAD_PAGE = 3_000;

export class SqliteFlowStore implements FlowStore {
  readonly #db: DatabaseSync;
  readonly #prune;
  readonly #pruned = new PruneClock();
  constructor(dbPath: string) {
    this.#db = new DatabaseSync(dbPath);
    this.#db.exec('PRAGMA journal_mode=WAL; CREATE TABLE IF NOT EXISTS flow_minutes (inst TEXT NOT NULL, t INTEGER NOT NULL, data BLOB NOT NULL, PRIMARY KEY (inst, t));');
    this.#prune = this.#db.prepare(pruneSql('flow_minutes'));
  }
  *load(since: number): Iterable<FlowMinuteRow> {
    const page = this.#db.prepare('SELECT rowid AS r, inst, t, data FROM flow_minutes WHERE rowid > ? AND t >= ? ORDER BY rowid LIMIT ?');
    for (let after = Number.MIN_SAFE_INTEGER; ;) {
      const rows = page.all(after, since, LOAD_PAGE) as { r: number; inst: string; t: number; data: Uint8Array }[];
      for (const row of rows) { const minute = toRow(row); if (minute) yield minute; }
      if (rows.length < LOAD_PAGE) return;
      after = rows[rows.length - 1]!.r;
    }
  }
  save(rows: FlowMinuteRow[], expireBefore: number): void {
    const db = this.#db, insert = db.prepare('INSERT OR REPLACE INTO flow_minutes (inst, t, data) VALUES (?, ?, ?)');
    // Minutes past the retention through the key's index, and only once its edge has moved (prune.mts).
    const prune = this.#pruned.due(expireBefore);
    db.exec('BEGIN');
    try {
      for (const row of rows) {
        const data = new Uint8Array(720);
        data.set(new Uint8Array(row.buy.buffer, row.buy.byteOffset, 240), 0); data.set(new Uint8Array(row.sell.buffer, row.sell.byteOffset, 240), 240);
        if (row.px) data.set(new Uint8Array(row.px.buffer, row.px.byteOffset, 240), 480);
        insert.run(row.inst, row.t, data);
      }
      if (prune) this.#prune.run(expireBefore);
      commit(db, 'flow');
    } catch (error) { db.exec('ROLLBACK'); throw error; }
    if (prune) this.#pruned.done(expireBefore);
  }
  close(): void { this.#db.close(); }
}

/** Per-second taker flow persisted in SQLite (`dbPath`), or kept in memory when there is none. */
export class FlowRecorder extends FlowCore {
  /** `defer`: the stored minutes are read through `loading` (`server/v2/start.mts`), not in the constructor. */
  constructor(dbPath: string | null = null, now: () => number = Date.now, defer = false) { super(dbPath ? new SqliteFlowStore(dbPath) : null, now, undefined, undefined, defer); }
}
