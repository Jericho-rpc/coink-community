export const STATE_POLL_MS = { bootstrap: 120_000, unread: 60_000, automation: 30_000 } as const;
const idleCheckMs = 10 * 60_000;

/** Foreground GETs only. Even a transport that ignores abort retains its
 * single-flight slot until settlement; its superseded result cannot publish. */
export function createStatePolling<T>(options: {
  intervalMs: number; read(signal: AbortSignal): Promise<T>; accept(value: T): void;
  error?(cause: unknown): void; complete?(value: T): boolean; loading?(value: boolean): void; paused?(): void;
  visible(): boolean; online(): boolean; identity(): unknown; active?: boolean;
  now?(): number; setTimer?(action: () => void, ms: number): ReturnType<typeof setTimeout>;
  clearTimer?(timer: ReturnType<typeof setTimeout>): void;
}) {
  const now = options.now ?? Date.now, setTimer = options.setTimer ?? setTimeout, clearTimer = options.clearTimer ?? clearTimeout;
  let started = false, active = options.active !== false, epoch = 0, failures = 0, retryAt = 0, pending = false;
  let identity = options.identity(), lastWake = -Infinity, suspended = true;
  let interacted = false;
  let timer: ReturnType<typeof setTimeout> | undefined;
  let flight: { controller: AbortController; promise: Promise<void> } | undefined;
  const releaseFlight = (controller: AbortController) => { if (flight?.controller === controller) flight = undefined; };
  const eligible = () => started && active && options.visible() && options.online();
  const clear = () => { if (timer !== undefined) clearTimer(timer); timer = undefined; };
  const pause = (notify = true) => {
    clear(); epoch++; pending = false; suspended = true; flight?.controller.abort();
    if (notify) { options.loading?.(false); options.paused?.(); }
  };
  const schedule = (delay: number) => { clear(); if (eligible()) timer = setTimer(() => { timer = undefined; void read(); }, Math.max(0, delay)); };
  // Writes, view changes and focus already recheck the workspace. Keep a slow
  // fallback only for messages and scheduled runs that can arrive independently.
  function scheduleAfterSuccess() {
    clear();
    if (!eligible()) return;
    timer = setTimer(() => {
      timer = undefined;
      if (!eligible()) return;
      if (interacted) void read();
      else if (options.intervalMs !== STATE_POLL_MS.bootstrap) schedule(idleCheckMs - (now() - lastWake));
    }, options.intervalMs);
  }
  const delay = () => failures ? Math.min(300_000, 30_000 * 2 ** Math.min(failures - 1, 4)) : options.intervalMs;
  function read(fresh = false): Promise<void> {
    if (!eligible()) { pause(); return Promise.resolve(); }
    const current = options.identity();
    if (current !== identity) { pause(); identity = current; failures = 0; retryAt = 0; }
    if (!fresh && retryAt > now()) { schedule(retryAt - now()); return Promise.resolve(); }
    if (flight) {
      if (fresh || flight.controller.signal.aborted) { pending = true; epoch++; flight.controller.abort(); clear(); }
      return flight.promise;
    }
    clear(); suspended = false; lastWake = now(); interacted = false;
    const controller = new AbortController(), token = epoch, scope = identity;
    const currentRead = () => token === epoch && scope === options.identity() && eligible() && !controller.signal.aborted;
    options.loading?.(true);
    const promise = (async () => {
      try {
        const value = await Promise.resolve().then(() => { controller.signal.throwIfAborted(); return options.read(controller.signal); });
        if (!currentRead()) return;
        options.accept(value); failures = options.complete?.(value) === false ? failures + 1 : 0;
        retryAt = failures ? now() + delay() : 0;
      } catch (cause) {
        if (currentRead()) { failures++; retryAt = now() + delay(); options.error?.(cause); }
      } finally {
        releaseFlight(controller);
        if (token === epoch) options.loading?.(false);
        if (pending && eligible()) { pending = false; await read(true); }
        else if (token === epoch && eligible()) {
          if (!failures) scheduleAfterSuccess();
          else if (failures <= 4 || interacted) schedule(retryAt - now());
        }
      }
    })();
    flight = { controller, promise }; return promise;
  }
  return {
    start() { started = true; return read(); },
    stop() { started = false; pause(false); },
    refresh: () => read(true),
    recheck: () => read(),
    // Use before merging an authoritative write receipt into local state.
    invalidate() {
      epoch++; pending = false; flight?.controller.abort(); options.loading?.(false);
      lastWake = now(); interacted = false; scheduleAfterSuccess();
    },
    activity() {
      if (!eligible()) return;
      interacted = true;
      if (!flight && now() - lastWake >= options.intervalMs && now() >= retryAt) void read();
    },
    setActive(value: boolean) { if (active === value) return; active = value; if (eligible()) void read(); else pause(); },
    environmentChanged() {
      if (!eligible()) { pause(); return; }
      if (suspended || options.identity() !== identity || now() - lastWake >= 15_000) void read();
    },
  };
}

export function bindStatePolling(poll: ReturnType<typeof createStatePolling>) {
  const changed = () => poll.environmentChanged();
  const activity = (event: Event) => { if (event.isTrusted) poll.activity(); };
  const inputs = ['pointerdown', 'keydown', 'wheel'];
  for (const name of inputs) document.addEventListener(name, activity, {capture:true, passive:true});
  document.addEventListener('visibilitychange', changed);
  window.addEventListener('online', changed); window.addEventListener('offline', changed); window.addEventListener('focus', changed);
  void poll.start();
  return () => {
    for (const name of inputs) document.removeEventListener(name, activity, true);
    document.removeEventListener('visibilitychange', changed);
    window.removeEventListener('online', changed); window.removeEventListener('offline', changed); window.removeEventListener('focus', changed);
    poll.stop();
  };
}
