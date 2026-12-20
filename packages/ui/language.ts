import { useSyncExternalStore } from 'react';

export type Language = 'zh' | 'en';
const key = 'coink:language';
const listeners = new Set<() => void>();
const subscribe = (listener: () => void) => {
  listeners.add(listener);
  return () => { listeners.delete(listener); };
};
export function getLanguage(): Language {
  return typeof document !== 'undefined' && document.documentElement.lang === 'en' ? 'en' : 'zh';
}
export function setLanguage(value: Language) {
  document.documentElement.lang = value === 'en' ? 'en' : 'zh-CN';
  try { localStorage.setItem(key, value); } catch { /* session only */ }
  listeners.forEach(listener => listener());
}
if (typeof document !== 'undefined') {
  try { document.documentElement.lang = localStorage.getItem(key) === 'en' ? 'en' : 'zh-CN'; } catch { document.documentElement.lang = 'zh-CN'; }
}
export const useLanguage = () => useSyncExternalStore(subscribe, getLanguage, getLanguage);
const zh = (a: string, _b: string) => a;
const en = (_a: string, b: string) => b;
export const useText = () => useLanguage() === 'en' ? en : zh;
