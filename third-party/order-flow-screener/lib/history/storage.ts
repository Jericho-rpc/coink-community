import { combineHistory, countHistory, HISTORY_MAX_AGE, type TerminalHistory } from "./archive";

const DB_NAME = "coink-terminal-history";
const STORE = "markets";
const UPDATED = "updatedAt";
const MAX_MARKETS = 12;

interface HistoryRecord {
  key: string;
  updatedAt: number;
  data: TerminalHistory;
}

export interface HistoryStorage {
  read(key: string, now: number): Promise<TerminalHistory>;
  append(key: string, data: Partial<TerminalHistory>, now: number): Promise<void>;
}

export class IndexedDBHistoryStorage implements HistoryStorage {
  private db: IDBDatabase | null = null;
  private opening: Promise<IDBDatabase> | null = null;

  private open(): Promise<IDBDatabase> {
    if (this.db) return Promise.resolve(this.db);
    if (this.opening) return this.opening;
    const request = indexedDB.open(DB_NAME, 1);
    this.opening = new Promise((resolve, reject) => {
      request.onupgradeneeded = () => {
        const store = request.result.createObjectStore(STORE, { keyPath: "key" });
        store.createIndex(UPDATED, "updatedAt");
      };
      request.onsuccess = () => {
        const db = request.result;
        this.opening = null;
        this.db = db;
        db.onversionchange = () => {
          db.close();
          this.db = null;
        };
        resolve(db);
      };
      request.onerror = () => {
        this.opening = null;
        reject(request.error);
      };
    });
    return this.opening;
  }

  async read(key: string, now: number): Promise<TerminalHistory> {
    const db = this.db ?? await this.open();
    const tx = db.transaction(STORE, "readonly");
    const request = tx.objectStore(STORE).get(key) as IDBRequest<HistoryRecord | undefined>;
    return new Promise((resolve, reject) => {
      request.onsuccess = () => resolve(combineHistory(request.result?.data ?? {}, {}, now));
      request.onerror = () => reject(request.error);
      tx.onabort = () => reject(tx.error);
    });
  }

  async append(key: string, data: Partial<TerminalHistory>, now: number): Promise<void> {
    const db = this.db ?? await this.open();
    // Read, merge and write in one transaction so open tabs cannot replace
    // each other's observations with different versions of the archive.
    const tx = db.transaction(STORE, "readwrite");
    const store = tx.objectStore(STORE);
    const request = store.get(key) as IDBRequest<HistoryRecord | undefined>;
    request.onsuccess = () => {
      const merged = combineHistory(request.result?.data ?? {}, data, now);
      if (countHistory(merged)) store.put({ key, updatedAt: now, data: merged } satisfies HistoryRecord);
      else store.delete(key);
      const cursorRequest = store.index(UPDATED).openKeyCursor(null, "prev");
      let kept = 0;
      cursorRequest.onsuccess = () => {
        const cursor = cursorRequest.result;
        if (!cursor) return;
        if (Number(cursor.key) < now - HISTORY_MAX_AGE || kept >= MAX_MARKETS) store.delete(cursor.primaryKey);
        else kept++;
        cursor.continue();
      };
    };
    return new Promise((resolve, reject) => {
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
      tx.onabort = () => reject(tx.error);
    });
  }
}

let storage: HistoryStorage | null = null;

export function terminalHistoryStorage(): HistoryStorage | null {
  if (typeof indexedDB === "undefined") return null;
  return (storage ??= new IndexedDBHistoryStorage());
}
