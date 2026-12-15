import { dirname, join } from 'node:path';
import { mkdirSync, readFileSync, renameSync, writeFileSync } from './platform-storage.ts';

export type BackgroundBudget = { shouldContinue?: () => boolean; maxAlerts?: number; maxStrategies?: number; maxJobs?: number };
type CursorGroup = 'alerts' | 'strategies' | 'jobs' | 'groups';
type Cursors = { schema: 1; alerts?: string; strategies?: string; jobs?: string; groups?: string };
const file = (workspacePath: string) => join(dirname(workspacePath), 'background-cursors.json');
export function parseBackgroundCursors(value: unknown): Cursors {
  if (!value || typeof value !== 'object' || Array.isArray(value)) throw new Error('Invalid background cursor');
  const parsed = value as Cursors;
  if (parsed.schema !== 1 || Object.entries(parsed).some(([key, item]) => key !== 'schema' && (!['alerts','strategies','jobs','groups'].includes(key) || typeof item !== 'string' || item.length > 200))) throw new Error('Invalid background cursor');
  return parsed;
}
export function backgroundCursors(workspacePath: string): Cursors {
  try {
    return parseBackgroundCursors(JSON.parse(readFileSync(file(workspacePath), 'utf8')));
  } catch (error) { if ((error as NodeJS.ErrnoException).code === 'ENOENT') return { schema: 1 }; throw error; }
}
export function advanceBackgroundCursor(workspacePath: string, group: CursorGroup, id: string) {
  const value = backgroundCursors(workspacePath); value[group] = id;
  const target = file(workspacePath), temp = target + '.tmp';
  mkdirSync(dirname(target), { recursive: true });
  writeFileSync(temp, JSON.stringify(value), { encoding: 'utf8', mode: 0o600, flush: true });
  renameSync(temp, target);
}
/** Sorted stable identifiers survive array reordering, deletion and restarts. */
export function afterBackgroundCursor<T extends { id: string }>(items: T[], cursor = ''): T[] {
  const sorted = [...items].sort((a, b) => a.id < b.id ? -1 : a.id > b.id ? 1 : 0);
  return [...sorted.filter(item => item.id > cursor), ...sorted.filter(item => item.id <= cursor)];
}
