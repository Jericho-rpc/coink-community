import { currentStorageKey, legacyStorageKeys } from '../../shared/legacy-coink';

let scope = 'community';
let version = 0;
let sessionVersion = 0;
const scopeListeners = new Set<() => void>();
const sessionListeners = new Set<() => void>();

export function onAccountSessionChange(listener: () => void) {
  sessionListeners.add(listener);
  return () => { sessionListeners.delete(listener); };
}

export function onStorageScopeChange(listener: () => void) {
  scopeListeners.add(listener);
  return () => { scopeListeners.delete(listener); };
}

export function setStorageScope(value: string) {
  const next = value || 'community';
  if (next !== scope) {
    scope = next; version++; sessionVersion++;
    for (const listener of scopeListeners) listener();
  }
}

export const storageScopeVersion = () => version;
export const isGuestWorkspace = () => scope === 'guest';

// Bind requests to the account shown in this tab. The HttpOnly cookie is
// shared across tabs and can change before their broadcast reaches us.
export const requestWorkspaceId = () => scope.startsWith('commercial:') ? scope.slice('commercial:'.length) : undefined;

// A new cookie for the same user must not discard an analysis already in flight.
export const accountSessionVersion = () => sessionVersion;
export const renewAccountSession = () => { sessionVersion++; for (const listener of sessionListeners) listener(); };

export function scopedStorageKey(key: string) {
  return scope === 'community' ? key : `coink:${encodeURIComponent(scope)}:${key}`;
}

export function getScopedItem(key: string) {
  return coinkStorage.getItem(scopedStorageKey(key));
}

export function setScopedItem(key: string, value: string) {
  coinkStorage.setItem(scopedStorageKey(key), value);
}

export function removeScopedItem(key: string) {
  coinkStorage.removeItem(scopedStorageKey(key));
}
type ReadableStorage = Pick<Storage, 'length' | 'key' | 'getItem'>;

export function readCoinkItem(storage: Pick<Storage, 'getItem'>, key: string) {
  const current = storage.getItem(key);
  if (current !== null) return current;
  for (const previous of legacyStorageKeys(key)) {
    const value = storage.getItem(previous);
    if (value !== null) return value;
  }
  return null;
}

export function coinkStorageKeys(storage: ReadableStorage) {
  const keys = new Set<string>();
  for (let i = 0; i < storage.length; i++) {
    const key = storage.key(i);
    if (key !== null) keys.add(currentStorageKey(key));
  }
  return keys;
}

export const coinkStorage = {
  getItem: (key: string) => readCoinkItem(window.localStorage, key),
  keys: () => coinkStorageKeys(window.localStorage),
  setItem(key: string, value: string) {
    window.localStorage.setItem(key, value);
  },
  removeItem(key: string) {
    for (const previous of legacyStorageKeys(key)) window.localStorage.removeItem(previous);
    window.localStorage.removeItem(key);
  },
};
