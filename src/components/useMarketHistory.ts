import { useEffect, useMemo, useSyncExternalStore } from 'react';
import { readOlderBars } from '../feeds/mapper';
import type { Candle } from '../../shared/types';
import { createMarketHistory, type MarketHistoryTarget } from '../market-history';
import { storageScopeVersion } from '../storage';

export function useMarketHistory(candles: Candle[], target?: MarketHistoryTarget) {
  const scope = storageScopeVersion();
  const key = target ? `${scope}:${target.market.id}:${target.interval}` : '';
  const controller = useMemo(() => target ? createMarketHistory({ target, candles,
    visible: () => !document.hidden, online: () => navigator.onLine !== false,
    fetch: (until, limit, signal) => readOlderBars(target, until, limit, signal),
  }) : undefined, [key]);
  const state = useSyncExternalStore(controller?.subscribe ?? emptySubscribe, controller?.snapshot ?? emptySnapshot);
  useEffect(() => { controller?.syncLive(candles); }, [controller, candles]);
  useEffect(() => {
    if (!controller) return;
    controller.start();
    const changed = () => controller.environmentChanged();
    document.addEventListener('visibilitychange', changed); window.addEventListener('online', changed); window.addEventListener('offline', changed);
    return () => { controller.stop(); document.removeEventListener('visibilitychange', changed); window.removeEventListener('online', changed); window.removeEventListener('offline', changed); };
  }, [controller]);
  useEffect(() => { controller?.setActive(target?.active !== false); }, [controller, target?.active]);
  return { state, candles: state?.candles ?? candles, load: controller?.load };
}
const emptySubscribe = () => () => {};
const emptySnapshot = () => undefined;
