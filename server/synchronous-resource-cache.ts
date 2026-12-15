/** A bound on retained, synchronously used resources, not on JavaScript heap.
 * Do not use this for Store or any resource whose mutable references escape a
 * callback. A large legacy resource can be used once without being retained. */
export function createSynchronousResourceCache<T>(options: {
  maxEntries: number;
  maxSerializedBytes: number;
  serializedBytes: (value: T) => number;
}) {
  const { maxEntries, maxSerializedBytes } = options;
  if (![maxEntries, maxSerializedBytes].every(value => Number.isSafeInteger(value) && value > 0)) throw new Error('Invalid resource cache budget');
  type Entry = { value: T; bytes: number; active: number };
  const entries = new Map<string, Entry>();
  let hits = 0, misses = 0, evictions = 0, oversizedUses = 0;
  const bytes = () => [...entries.values()].reduce((sum, entry) => sum + entry.bytes, 0);
  const measure = (value: T) => {
    const result = options.serializedBytes(value);
    if (!Number.isSafeInteger(result) || result < 0) throw new Error('Invalid resource cache measurement');
    return result;
  };
  const trim = (reserveEntry = false) => {
    while (entries.size + Number(reserveEntry) > maxEntries || bytes() > maxSerializedBytes) {
      const oldest = [...entries].find(([, entry]) => entry.active === 0);
      if (!oldest) break;
      entries.delete(oldest[0]); evictions++;
    }
  };
  return {
    stats() {
      return { entries: entries.size, serializedBytes: bytes(), maxEntries, maxSerializedBytes,
        activeUses: [...entries.values()].reduce((sum, entry) => sum + entry.active, 0), hits, misses, evictions, oversizedUses,
        measurement: 'retained-json-utf8-bytes' as const };
    },
    use<R>(key: string, load: () => T, action: (value: T) => R): R {
      let entry = entries.get(key);
      if (entry) { hits++; entries.delete(key); entries.set(key, entry); }
      else {
        misses++; trim(true);
        // Only synchronous callers are supported. Refuse reentrant admission
        // when every count slot is still in use instead of evicting live state.
        if (entries.size >= maxEntries) throw new Error('Synchronous resource cache is busy');
        const value = load(); entry = { value, bytes: measure(value), active: 0 };
        entries.set(key, entry);
        if (entry.bytes > maxSerializedBytes) oversizedUses++;
      }
      const current = entry; current.active++; trim();
      let released = false;
      const release = () => {
        if (released) return; released = true;
        try { current.bytes = measure(current.value); }
        finally { current.active--; trim(); }
      };
      let asynchronous = false;
      try {
        const result = action(current.value);
        if (result !== null && (typeof result === 'object' || typeof result === 'function') && typeof (result as { then?: unknown }).then === 'function') {
          // A programming error must not evict an object while that unexpected
          // promise still uses it. Never expose the promise as a supported API.
          asynchronous = true;
          void Promise.resolve(result).then(release, release).catch(() => {});
          throw new Error('Resource cache callbacks must be synchronous');
        }
        return result;
      } finally { if (!asynchronous) release(); }
    },
  };
}
