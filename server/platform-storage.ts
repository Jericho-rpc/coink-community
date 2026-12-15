import * as nativeFs from 'node:fs';
import { AsyncLocalStorage } from 'node:async_hooks';
import { DatabaseSync, type SQLInputValue, type SQLOutputValue } from 'node:sqlite';

export type SyncStatement = {
  all(...values: SQLInputValue[]): Record<string, SQLOutputValue>[];
  get(...values: SQLInputValue[]): Record<string, SQLOutputValue> | undefined;
  run(...values: SQLInputValue[]): { changes: number | bigint; lastInsertRowid: number | bigint };
};
export type SyncDatabase = {
  exec(sql: string): void;
  prepare(sql: string): SyncStatement;
  close(): void;
  transactionSync?<T>(action: () => T): T;
};
export type PlatformFiles = Pick<typeof nativeFs, 'mkdirSync' | 'readFileSync' | 'writeFileSync' | 'renameSync' | 'chmodSync' | 'rmSync'>;
export type PlatformStorage = { files: PlatformFiles; openDatabase(path: string): SyncDatabase };
const storage = new AsyncLocalStorage<PlatformStorage>();

/** Bind a durable implementation to one request; local editions retain native storage. */
export const withPlatformStorage = <T>(provider: PlatformStorage, action: () => T): T => storage.run(provider, action);
export const openDatabase = (path: string): SyncDatabase => storage.getStore()?.openDatabase(path) ?? new DatabaseSync(path);
export function databaseTransaction<T>(db: SyncDatabase, action: () => T): T {
  if (db.transactionSync) return db.transactionSync(action);
  db.exec('BEGIN IMMEDIATE');
  try { const result = action(); db.exec('COMMIT'); return result; }
  catch (error) { db.exec('ROLLBACK'); throw error; }
}

// Preserve the Node overloads used by existing local callers.
const call = (key: keyof PlatformFiles, args: unknown[]) => Reflect.apply((storage.getStore()?.files ?? nativeFs)[key], undefined, args);
export const mkdirSync = ((...args: unknown[]) => call('mkdirSync', args)) as typeof nativeFs.mkdirSync;
export const readFileSync = ((...args: unknown[]) => call('readFileSync', args)) as typeof nativeFs.readFileSync;
export const writeFileSync = ((...args: unknown[]) => call('writeFileSync', args)) as typeof nativeFs.writeFileSync;
export const renameSync = ((...args: unknown[]) => call('renameSync', args)) as typeof nativeFs.renameSync;
export const chmodSync = ((...args: unknown[]) => call('chmodSync', args)) as typeof nativeFs.chmodSync;
export const rmSync = ((...args: unknown[]) => call('rmSync', args)) as typeof nativeFs.rmSync;
