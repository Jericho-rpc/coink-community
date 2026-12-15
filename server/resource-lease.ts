import { AsyncLocalStorage } from 'node:async_hooks';
import { RuntimeError } from './runtime-error.ts';

type Scope = { closed: boolean; releases: Map<object, () => void> };
const scopes = new AsyncLocalStorage<Scope>();

export const resourceIsRetained = (key: object) => scopes.getStore()?.releases.has(key) === true;

/** Keep mutable resources alive until the actual callback settles, including
 * rejected promises. Finishing a response or disconnecting is not completion. */
export function withResourceLease<T>(action: () => T): T {
  const scope: Scope = { closed: false, releases: new Map() };
  const release = () => {
    if (scope.closed) return;
    scope.closed = true;
    for (const close of scope.releases.values()) close();
    scope.releases.clear();
  };
  return scopes.run(scope, () => {
    let asynchronous = false;
    try {
      const result = action();
      if (result !== null && (typeof result === 'object' || typeof result === 'function')
        && typeof (result as { then?: unknown }).then === 'function') {
        asynchronous = true;
        return Promise.resolve(result).finally(release) as T;
      }
      return result;
    } finally { if (!asynchronous) release(); }
  });
}

/** False means an explicitly unscoped caller. Such mutable references cannot
 * safely be evicted. Callers must use withResourceLease/withWorkspace. */
export function retainResource(key: object, acquire: () => () => void): boolean {
  const scope = scopes.getStore();
  if (!scope) return false;
  if (scope.closed) throw new RuntimeError(503, 'workspace_scope_closed', '此工作区操作的使用期已结束，未允许后台旧引用继续读写。请重新执行明确的新操作。');
  if (!scope.releases.has(key)) scope.releases.set(key, acquire());
  return true;
}
