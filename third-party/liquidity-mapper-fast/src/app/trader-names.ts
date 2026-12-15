/**
 * Whether the trader groups wear HyperTracker's nicknames in place of plain amounts (Karl, 2026-12-08: a checkbox that "recommends against it
 * because it influences the psychology"). Off unless the visitor asks; kept in this browser under a key of its own, written only on a change.
 * The names are HyperTracker's own for its groups, the same in every language.
 */
export const NAMES_STORE = 'lmf.trader-names';

const NICKNAMES: Readonly<Record<string, string>> = Object.freeze({
  pnl8: 'Money Printer', pnl9: 'Smart Money', pnl10: 'Consistent Grinder', pnl11: 'Humble Earner',
  pnl12: 'Exit Liquidity', pnl13: 'Semi-Rekt', pnl14: 'Full Rekt', pnl15: 'Giga-Rekt',
  size16: 'Shrimp', size1: 'Fish', size2: 'Dolphin', size3: 'Apex Predator', size4: 'Small Whale', size5: 'Whale', size6: 'Tidal Whale', size7: 'Leviathan',
});

let on: boolean | null = null;
const listeners = new Set<() => void>();
export function nicknamesOn(): boolean {
  if (on === null) { try { on = typeof localStorage !== 'undefined' && localStorage.getItem(NAMES_STORE) === 'nick'; } catch { on = false; } }
  return on;
}
export function setNicknames(next: boolean): void {
  if (next === nicknamesOn()) return;
  on = next;
  try { localStorage.setItem(NAMES_STORE, next ? 'nick' : 'plain'); } catch { /* this tab only */ }
  for (const listener of listeners) listener();
}
export function onNicknames(listener: () => void): () => void { listeners.add(listener); return () => { listeners.delete(listener); }; }
/** A group's nickname (`pnl8`, `size7`) while they are on, else null. */
export const nickname = (key: string): string | null => nicknamesOn() ? NICKNAMES[key] ?? null : null;
