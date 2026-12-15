import { AsyncLocalStorage } from 'node:async_hooks';

const requestAccess = new AsyncLocalStorage<() => void>();

/** Keep the original request's authority across awaits. A changed cookie on a
 * later request cannot renew the authority of work started by a revoked one. */
export function withRequestAccess<T>(check: () => void, action: () => T): T {
  return requestAccess.run(check, action);
}

export function assertRequestAccess() {
  requestAccess.getStore()?.();
}
