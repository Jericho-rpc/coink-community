import { storageScopeVersion } from './storage';
import type { FeedTarget, WorkerUpdate } from './feeds/types';

type Listener = (update: WorkerUpdate) => void;
type Stream = { worker: Worker; listeners: Set<Listener>; latest?: WorkerUpdate };
const feeds = new Map<string, Stream>();

export function subscribePublicMarketStream(target: FeedTarget, secondary: boolean, listen: Listener) {
  const scope = storageScopeVersion();
  const key = JSON.stringify([scope, target.source, target.type, target.exchangeSymbol, target.interval, secondary]);
  let entry = feeds.get(key);
  if (!entry) {
    const worker = new Worker(new URL('./feeds/market.worker.ts', import.meta.url), { type: 'module', name: `Coink ${target.exchangeSymbol} ${target.interval}` });
    const stream: Stream = { worker, listeners: new Set() };
    const publish = (update: WorkerUpdate) => {
      if (storageScopeVersion() !== scope || feeds.get(key) !== stream) return;
      if (update.kind === 'pulse') stream.latest = update;
      for (const listener of stream.listeners) listener(update);
    };
    worker.onmessage = ({ data }: MessageEvent<WorkerUpdate>) => publish(data);
    worker.onerror = () => publish({ kind:'status', state:'closed' });
    worker.postMessage({target,secondary});
    entry = stream; feeds.set(key,entry);
  }
  entry.listeners.add(listen);
  if (entry.latest) listen(entry.latest);
  return () => {
    entry.listeners.delete(listen);
    if (!entry.listeners.size) {
      feeds.delete(key);
      entry.worker.terminate();
    }
  };
}
