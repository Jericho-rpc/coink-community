import { useSyncExternalStore } from 'react';

/** The outer page design. "classic" is the 1.10.3 layout, kept for side-by-side review. */
export type Shell = 'next' | 'classic';
const KEY = 'coink:shell';
const listeners = new Set<() => void>();
const host = () => document.getElementById('root');

function saved(): Shell {
  const asked = new URLSearchParams(location.search).get('shell');
  if (asked === 'classic' || asked === 'next') return asked;
  try { return sessionStorage.getItem(KEY) === 'classic' ? 'classic' : 'next'; } catch { return 'next'; }
}
let current: Shell = saved();
const mark = () => { const root = host(); if (root) root.dataset.shell = current; };
mark();

const visible = (el: Element) => el.getClientRects().length > 0;
/** Remember what the reader is looking at in every scrolled region, not just a pixel offset: the two designs have different heights. */
function anchors() {
  const result: { box: Element; top: number; el?: Element; offset: number }[] = [];
  for (const box of [document.scrollingElement!, ...document.querySelectorAll('#root *')]) {
    if (box.scrollTop < 1 || box instanceof HTMLTextAreaElement || !visible(box)) continue;
    const top = box === document.scrollingElement ? 0 : box.getBoundingClientRect().top;
    let el: Element | undefined;
    for (const item of box.querySelectorAll('h1,h2,h3,p,li,article,section,button,a,input,label,summary,dt')) {
      const rect = item.getBoundingClientRect();
      if (rect.height && getComputedStyle(item).position !== 'fixed' && !item.closest('header') && rect.top >= top + 64) { el = item; break; }
    }
    result.push({ box, top: box.scrollTop, el, offset: el ? el.getBoundingClientRect().top - top : 0 });
  }
  return result;
}

export function setShell(next: Shell) {
  if (next === current) return;
  const kept = anchors();
  const focused = document.activeElement as HTMLElement | null;
  current = next;
  try { sessionStorage.setItem(KEY, next); } catch { /* this page only */ }
  mark();
  listeners.forEach(listener => listener());
  const restore = () => {
    for (const { box, top, el, offset } of kept) {
      const start = box === document.scrollingElement ? 0 : box.getBoundingClientRect().top;
      const target = el?.isConnected && visible(el) ? box.scrollTop + el.getBoundingClientRect().top - start - offset : top;
      box.scrollTo({ top: target, behavior: 'instant' });
    }
    if (focused?.isConnected && document.activeElement !== focused) focused.focus({ preventScroll: true });
  };
  requestAnimationFrame(() => { restore(); requestAnimationFrame(restore); });
}
window.addEventListener('coink:shell', event => {
  const next = (event as CustomEvent).detail;
  if (next === 'classic' || next === 'next') setShell(next);
});

const subscribe = (listener: () => void) => { listeners.add(listener); return () => { listeners.delete(listener); }; };
export const useShell = () => useSyncExternalStore(subscribe, () => current);
