import { Router, type Application } from 'express';
import { withResourceLease } from './resource-lease.ts';

const installed = new WeakSet<object>();

/** Cover handlers registered by extensions and middleware. Nested routers must
 * use createWorkspaceRouter so their actual async handlers also hold leases.
 * Authentication's next() returns before an async route settles,
 * so each actual route handler needs its own scope as well. */
export function installWorkspaceHandlerLeases(app: Application) {
  if (installed.has(app)) return;
  installed.add(app);
  const wrapped = new WeakMap<Function, Function>();
  const wrap = (handler: unknown): unknown => {
    if (Array.isArray(handler)) return handler.map(wrap);
    if (typeof handler !== 'function') return handler;
    // Public registration methods distinguish a router/app from middleware.
    // Refuse an uninstrumented router rather than silently releasing its lease
    // when the dispatcher returns before its nested async handler settles.
    const registrar = handler as typeof handler & { route?: unknown; use?: unknown };
    if (typeof registrar.route === 'function' && typeof registrar.use === 'function' && !installed.has(handler))
      throw new Error('Nested workspace routers must use createWorkspaceRouter');
    let result = wrapped.get(handler);
    if (result) return result;
    // Preserve Express's four-argument error-handler distinction and receiver.
    result = handler.length === 4
      ? function(this: unknown, error: unknown, request: unknown, response: unknown, next: unknown) {
        return withResourceLease(() => Reflect.apply(handler, this, [error, request, response, next]));
      }
      : function(this: unknown, request: unknown, response: unknown, next: unknown) {
        return withResourceLease(() => Reflect.apply(handler, this, [request, response, next]));
      };
    wrapped.set(handler, result);
    return result;
  };
  const use = app.use;
  app.use = function(this: Application, ...args: unknown[]) {
    return Reflect.apply(use, this, args.map(wrap));
  } as Application['use'];
  const route = app.route;
  app.route = function(this: Application, ...args: unknown[]) {
    const result = Reflect.apply(route, this, args);
    // app.get(setting) never calls route; route registration keeps all Express
    // overloads and array/path handling. No private Express stack is inspected.
    for (const method of ['all', 'get', 'post', 'put', 'patch', 'delete', 'head', 'options']) {
      const register = result[method];
      result[method] = function(this: unknown, ...handlers: unknown[]) {
        return Reflect.apply(register, this, handlers.map(wrap));
      };
    }
    return result;
  } as Application['route'];
}

export function createWorkspaceRouter(options?: Parameters<typeof Router>[0]) {
  const router = Router(options);
  // Both expose the same public use/route registration contract. Settings-only
  // Application methods are never called by the installer.
  installWorkspaceHandlerLeases(router as unknown as Application);
  return router;
}
