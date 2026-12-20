import { DatabaseSync } from 'node:sqlite';
import { commit } from './slow-log.mts';
import { FootprintRecorder as FootprintCore, parseStats, statsText, storedSum, type FootprintMinuteRow, type FootprintStore, type MinuteSum, type StoredBin } from '../../shared/footprint.ts';
import { HOT_MS, RETENTION_MS } from '../../shared/recorder.ts';
import { PruneClock, pruneSql } from './prune.mts';

export { SIZE_EDGES, sizeBucket, parseStats, type TradeLike, type FootprintRow, type FootprintBar, type TradeStats } from '../../shared/footprint.ts';

/**
 * Minutes one read of the start takes, in the table's own order (the order one read of them all gave, so the recorder is filled as it was: a
 * minute written again gets a new row id, and an instrument's step is its last row's): some 20 ms on 8787's store (2026-12-05).
 */
const LOAD_PAGE = 200;

/**
 * The sums of a minute as the store keeps them beside its rows (`footprint_sums`): buy, sell, buyCoin, sellCoin, lo and hi as little-endian
 * float64, then a byte that is 1 when the minute counts orders by price. Exact by construction: they are worked out from the rows as the start
 * reads them back (`storedSum`).
 */
const SUM_BYTES = 49;
export function encodeSum(sum: MinuteSum): Uint8Array {
  const bytes = new Uint8Array(SUM_BYTES), view = new DataView(bytes.buffer);
  [sum.buy, sum.sell, sum.buyCoin, sum.sellCoin, sum.lo, sum.hi].forEach((value, i) => view.setFloat64(i * 8, value, true));
  bytes[48] = sum.counted ? 1 : 0;
  return bytes;
}
export function decodeSum(bytes: Uint8Array): MinuteSum | null {
  if (bytes.byteLength !== SUM_BYTES) return null;
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength), at = (i: number): number => view.getFloat64(i * 8, true);
  return { buy: at(0), sell: at(1), buyCoin: at(2), sellCoin: at(3), lo: at(4), hi: at(5), counted: bytes[48] !== 0 };
}
/**
 * The triggers that drop a minute's kept sums whenever its row is written, by this build or by any other: a build from before the sums were
 * kept writes rows and knows nothing of them (a rollback of 8787), so the sums can be trusted only while these stand.
 */
const SUMS_TRIGGERS = {
  footprint_sums_stale_insert: 'AFTER INSERT ON footprint_minutes BEGIN DELETE FROM footprint_sums WHERE inst = NEW.inst AND t = NEW.t; END',
  footprint_sums_stale_update: 'AFTER UPDATE ON footprint_minutes BEGIN DELETE FROM footprint_sums WHERE (inst = OLD.inst AND t = OLD.t) OR (inst = NEW.inst AND t = NEW.t); END',
};
/** Rows `fillSums` looks at in one read (an old minute's rows parse in a fifth of a millisecond, a busy one's in more). */
const FILL_CHUNK = 100;

/** Recorded minutes in the history database, next to the depth columns. */
export class SqliteFootprintStore implements FootprintStore {
  readonly #db: DatabaseSync;
  readonly #range;
  readonly #prune;
  readonly #pruneSums;
  readonly #keepSum;
  readonly #pruned = new PruneClock();
  /** How far `fillSums` has got: the last row id it has looked at. */
  #filledTo = Number.MIN_SAFE_INTEGER;
  /** Minutes whose sums `fillSums` has written since the store was opened. */
  filled = 0;
  constructor(dbPath: string) {
    this.#db = new DatabaseSync(dbPath);
    this.#db.exec(`PRAGMA journal_mode=WAL; CREATE TABLE IF NOT EXISTS footprint_minutes (inst TEXT NOT NULL, t INTEGER NOT NULL, step REAL NOT NULL, rows TEXT NOT NULL, PRIMARY KEY (inst, t));`);
    // Databases written before trade stats existed gain the column; their old minutes simply have none.
    if (!(this.#db.prepare('PRAGMA table_info(footprint_minutes)').all() as { name: string }[]).some(column => column.name === 'stats')) this.#db.exec('ALTER TABLE footprint_minutes ADD COLUMN stats TEXT');
    // Each minute's sums and statistics beside its rows, so the start reads the older minutes without their rows (2026-12-05). Where a
    // trigger is missing, sums may have been kept for rows written again since: none is trusted, and the triggers are put back.
    const triggers = new Set((this.#db.prepare("SELECT name FROM sqlite_master WHERE type = 'trigger' AND tbl_name = 'footprint_minutes'").all() as { name: string }[]).map(row => row.name));
    if (!Object.keys(SUMS_TRIGGERS).every(name => triggers.has(name))) {
      this.#db.exec('BEGIN');
      try {
        this.#db.exec('CREATE TABLE IF NOT EXISTS footprint_sums (inst TEXT NOT NULL, t INTEGER NOT NULL, sum BLOB NOT NULL, stats TEXT, PRIMARY KEY (inst, t)); DELETE FROM footprint_sums;');
        for (const [name, body] of Object.entries(SUMS_TRIGGERS)) this.#db.exec(`DROP TRIGGER IF EXISTS ${name}; CREATE TRIGGER ${name} ${body}`);
        this.#db.exec('COMMIT');
      } catch (error) { this.#db.exec('ROLLBACK'); throw error; }
    }
    this.#range = this.#db.prepare('SELECT t, step, rows FROM footprint_minutes WHERE inst = ? AND t >= ? AND t < ? ORDER BY t');
    this.#prune = this.#db.prepare(pruneSql('footprint_minutes'));
    this.#pruneSums = this.#db.prepare(pruneSql('footprint_sums'));
    this.#keepSum = this.#db.prepare('INSERT OR REPLACE INTO footprint_sums (inst, t, sum, stats) VALUES (?, ?, ?, ?)');
  }
  /** One instrument's minutes in [from, to), oldest first, rows only: the recorder holds every minute's statistics in memory. */
  range(inst: string, from: number, to: number): FootprintMinuteRow[] {
    if (!(to > from)) return [];
    return (this.#range.all(inst, Math.floor(from), Math.ceil(to)) as { t: number; step: number; rows: string }[])
      .map(row => ({ inst, t: row.t, step: row.step, bins: JSON.parse(row.rows) as StoredBin[], stats: null }));
  }
  *load(since: number, hotFrom = -Infinity): Iterable<FootprintMinuteRow> {
    // A minute before `hotFrom` with sums kept is read from them, and its rows and the statistics stored after them are not touched (they
    // run on over overflow pages: reading the statistics there alone took half as long again).
    const page = this.#db.prepare(`SELECT f.rowid AS r, f.inst, f.t, f.step, CASE WHEN s.sum IS NULL THEN f.rows END AS rows,
      CASE WHEN s.sum IS NULL THEN f.stats ELSE s.stats END AS stats, s.sum AS sum
      FROM footprint_minutes f LEFT JOIN footprint_sums s ON s.inst = f.inst AND s.t = f.t AND f.t < ? AND length(s.sum) = ${SUM_BYTES}
      WHERE f.rowid > ? AND f.t >= ? ORDER BY f.rowid LIMIT ?`);
    for (let after = Number.MIN_SAFE_INTEGER; ;) {
      const rows = page.all(hotFrom, after, since, LOAD_PAGE) as { r: number; inst: string; t: number; step: number; rows: string | null; stats: string | null; sum: Uint8Array | null }[];
      for (const row of rows) {
        const sum = row.sum ? decodeSum(row.sum) : null;
        yield { inst: row.inst, t: row.t, step: row.step, bins: row.rows === null ? [] : JSON.parse(row.rows) as StoredBin[], stats: parseStats(row.stats), ...(sum ? { sum } : {}) };
      }
      if (rows.length < LOAD_PAGE) return;
      after = rows[rows.length - 1]!.r;
    }
  }
  /**
   * Keeps the sums of the stored minutes since `since` that have none (written by a build from before they were kept, or written again by
   * one), in the table's order, for about `budgetMs`: whether any rows are left to look at. Rows written after it has passed them are kept
   * by `save`; a row that cannot be read is left without.
   */
  fillSums(since: number, budgetMs: number): boolean {
    const db = this.#db, end = performance.now() + budgetMs;
    const upTo = db.prepare('SELECT MAX(r) AS r FROM (SELECT rowid AS r FROM footprint_minutes WHERE rowid > ? ORDER BY rowid LIMIT ?)');
    const missing = db.prepare(`SELECT f.inst, f.t, f.step, f.rows, f.stats FROM footprint_minutes f WHERE f.rowid > ? AND f.rowid <= ? AND f.t >= ?
      AND NOT EXISTS (SELECT 1 FROM footprint_sums s WHERE s.inst = f.inst AND s.t = f.t AND length(s.sum) = ${SUM_BYTES}) ORDER BY f.rowid`);
    do {
      const last = (upTo.get(this.#filledTo, FILL_CHUNK) as { r: number | null }).r;
      if (last === null) return false;
      const rows = missing.all(this.#filledTo, last, since) as { inst: string; t: number; step: number; rows: string; stats: string | null }[];
      if (rows.length) {
        db.exec('BEGIN');
        try {
          for (const row of rows) {
            let bins: StoredBin[];
            try { bins = JSON.parse(row.rows) as StoredBin[]; } catch { continue; }
            if (!Array.isArray(bins)) continue;
            this.#keepSum.run(row.inst, row.t, encodeSum(storedSum({ inst: row.inst, t: row.t, step: row.step, bins, stats: null })), row.stats);
            this.filled++;
          }
          commit(db, 'footprint sums');
        } catch (error) { db.exec('ROLLBACK'); throw error; }
      }
      this.#filledTo = last;
    } while (performance.now() < end);
    return true;
  }
  save(rows: FootprintMinuteRow[], expireBefore: number): void {
    const db = this.#db, insert = db.prepare('INSERT OR REPLACE INTO footprint_minutes (inst, t, step, rows, stats) VALUES (?, ?, ?, ?, ?)');
    // Minutes past the retention through the key's index, and only once its edge has moved (prune.mts).
    const prune = this.#pruned.due(expireBefore);
    db.exec('BEGIN');
    try {
      for (const row of rows) {
        const text = JSON.stringify(row.bins), stats = row.stats ? statsText(row.stats) : null;
        insert.run(row.inst, row.t, row.step, text, stats);
        // The sums as the start works them out from the row read back (the trigger has just dropped the ones kept before).
        this.#keepSum.run(row.inst, row.t, encodeSum(storedSum({ ...row, bins: JSON.parse(text) as StoredBin[] })), stats);
      }
      if (prune) { this.#prune.run(expireBefore); this.#pruneSums.run(expireBefore); }
      commit(db, 'footprint');
    } catch (error) { db.exec('ROLLBACK'); throw error; }
    if (prune) this.#pruned.done(expireBefore);
  }
  close(): void { this.#db.close(); }
}

/**
 * The footprint recorder persisted in SQLite (`dbPath`), or kept in memory when there is none. A day of its rows is held in memory and older
 * ones are read back when a question reaches them (`memoryMs`; HOT_MS by default).
 */
export class FootprintRecorder extends FootprintCore {
  readonly #sqlite: SqliteFootprintStore | null;
  /** `defer`: the stored minutes are read through `loading` (`server/v2/start.mts`), not in the constructor. */
  constructor(dbPath: string | null = null, now: () => number = Date.now, memoryMs: number = HOT_MS, defer = false) {
    const store = dbPath ? new SqliteFootprintStore(dbPath) : null;
    super(store, now, RETENTION_MS, 1, memoryMs, undefined, defer);
    this.#sqlite = store;
  }
  /** Keeps the sums of stored minutes that have none, for about `budgetMs`: whether any are left (`SqliteFootprintStore.fillSums`). */
  fillSums(budgetMs: number): boolean { return this.#sqlite?.fillSums(this.now() - RETENTION_MS, budgetMs) ?? false; }
  /** Minutes whose sums `fillSums` has kept since the start. */
  get sumsFilled(): number { return this.#sqlite?.filled ?? 0; }
}
