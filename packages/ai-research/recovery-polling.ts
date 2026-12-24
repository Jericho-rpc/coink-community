export type RecoveryProgress = 'running' | 'unknown' | 'done';

// One check at a time. Only an explicit in-progress response warrants long-term
// polling. A failed lookup keeps the original request available for manual retry.
export function watchRecovery(check: (signal: AbortSignal) => Promise<RecoveryProgress>) {
  const controller = new AbortController();
  const {signal} = controller;
  let timer: ReturnType<typeof setTimeout> | undefined;
  let checking = false;
  let attempts = 0;
  let failures = 0;
  const available = () => !signal.aborted && !document.hidden && navigator.onLine !== false;
  async function tick() {
    clearTimeout(timer);
    if (!available() || checking) return;
    checking = true;
    let progress: RecoveryProgress;
    try { progress = await check(signal); }
    finally { checking = false; }
    if (signal.aborted) return;
    if (progress === 'done') { controller.abort(); return; }
    failures = progress === 'unknown' ? failures + 1 : 0;
    if (!available() || failures > 4) return;
    // Cover the initial 15-second receipt window, then back off to one minute.
    attempts++;
    const delay = failures ? 5000 * 2 ** (failures - 1) : Math.min(60000, 3000 * 2 ** Math.max(0, attempts - 5));
    timer = setTimeout(tick, delay);
  }
  document.addEventListener('visibilitychange', tick, {signal});
  window.addEventListener('online', tick, {signal});
  window.addEventListener('offline', tick, {signal});
  void tick();
  return () => { controller.abort(); clearTimeout(timer); };
}
