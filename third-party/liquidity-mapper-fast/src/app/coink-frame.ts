// Isolate layouts, alert destinations and preferences inside the account's
// frame. Public venue recordings keep the upstream IndexedDB and Web Locks.
function scopePreferences() {
  if (window.parent === window || !window.name.startsWith('coink-map:')) return;
  const prefix = window.name + ':';
  for (const type of ['localStorage', 'sessionStorage'] as const) {
    let backing: Storage;
    try { backing = window[type]; } catch { continue; }
    const keys = () => Object.keys(backing).filter(k => k.startsWith(prefix));
    const scoped: Storage = {
      get length() { return keys().length; },
      key(index: number) { return keys()[index]?.slice(prefix.length) ?? null; },
      getItem(key: string) { return backing.getItem(prefix + key); },
      setItem(key: string, value: string) { backing.setItem(prefix + key, value); },
      removeItem(key: string) { backing.removeItem(prefix + key); },
      clear() { for (const key of keys()) backing.removeItem(key); },
    };
    Object.defineProperty(window, type, {value:scoped, configurable:true});
  }
  window.addEventListener('storage', event => {
    if (event.key === null) return;
    if (!event.key.startsWith(prefix)) { event.stopImmediatePropagation(); return; }
    Object.defineProperty(event,'key',{value:event.key.slice(prefix.length)});
  },true);
}
scopePreferences();
export {};
