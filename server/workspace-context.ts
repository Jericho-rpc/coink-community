import { AsyncLocalStorage } from 'node:async_hooks';
import { withResourceLease } from './resource-lease.ts';

const currentWorkspace = new AsyncLocalStorage<string>();

export function workspaceId() {
  return currentWorkspace.getStore() ?? null;
}

export function withWorkspace<T>(id: string, action: () => T): T {
  return currentWorkspace.run(id, () => withResourceLease(action));
}
