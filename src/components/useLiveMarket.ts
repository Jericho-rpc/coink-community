import { createContext, useContext, useEffect, useMemo, useState, useSyncExternalStore } from 'react';
import { createMarketPolling, readLiveMarket } from '../market-polling';
import { subscribePublicMarketStream } from '../market-stream';
import { storageScopeVersion } from '../storage';
import { applyCandle, attachPulse, marketBaseline } from '../feeds/market';
import { defaultChoice, feedTarget, type MarketChoice } from '../feeds/mapper';
import type { Pulse } from '../feeds/types';
import { nextCandleTime } from '../../shared/market-intervals';

export const MarketContext = createContext<{ choice: MarketChoice; pulse?: Pulse }>({choice:defaultChoice});
type Options = {symbol:string; interval:string; choice?:MarketChoice; active?:boolean; refreshMs?:number; secondary?:boolean};

export function useLiveMarket({symbol, interval, choice, active = true, refreshMs = 30_000, secondary = false}: Options) {
  const inherited = useContext(MarketContext);
  const { type, source } = choice ?? inherited.choice;
  const key = JSON.stringify([storageScopeVersion(), source, type, symbol, interval]);
  const controller = useMemo(() => {
    let pinned = source;
    return createMarketPolling({ key, active, refreshMs,
      visible: () => !document.hidden, online: () => navigator.onLine !== false,
      fetch: async signal => {
        const market = readLiveMarket(await marketBaseline(symbol,interval,{ source:pinned, type },signal),symbol,interval);
        signal.throwIfAborted();
        pinned = market.market!.exchange;
        return market;
      },
    });
  },[key,refreshMs]);
  const state = useSyncExternalStore(controller.subscribe, controller.snapshot, controller.snapshot);
  const [available, setAvailable] = useState(() => !document.hidden && navigator.onLine !== false);
  const [sample, setSample] = useState<{key:string; pulse:Pulse}>();
  useEffect(() => {
    const update = () => { controller.environmentChanged(); setAvailable(!document.hidden && navigator.onLine !== false); };
    document.addEventListener('visibilitychange',update); window.addEventListener('online',update); window.addEventListener('offline',update);
    controller.start();
    return () => { document.removeEventListener('visibilitychange',update); window.removeEventListener('online',update); window.removeEventListener('offline',update); controller.stop(); };
  },[controller]);
  useEffect(() => controller.setActive(active),[controller,active]);
  const exchange = state.market?.market?.exchange;
  useEffect(() => {
    setSample(undefined);
    if (!active || !available || !exchange) return;
    const target = feedTarget(symbol,interval,exchange,type);
    let lastEvent = 0, watchdog: ReturnType<typeof setTimeout> | undefined, pulseTimeout: ReturnType<typeof setTimeout>|undefined, lastRepair = 0;
    const lost = () => controller.streamStatus('recovering','推送中断，正在重连');
    const release = subscribePublicMarketStream(target,secondary,event => {
      if (event.kind === 'pulse') {
        setSample({key,pulse:event.pulse});
        clearTimeout(pulseTimeout);pulseTimeout=setTimeout(()=>setSample(undefined),5000);
        return;
      }
      if (event.kind === 'status') {
        if (event.state === 'closed') lost();
        return;
      }
      const market = controller.snapshot().market;
      if (!market || event.at < lastEvent) return;
      const next = applyCandle(market,target,event);
      if (next && controller.acceptStreamMarket(next)) {
        lastEvent = event.at;
        clearTimeout(watchdog); watchdog = setTimeout(lost,15_000);
      } else if (event.candle.time > nextCandleTime(market.candles.at(-1)!.time,target.interval) && Date.now()-lastRepair>5000) {
        lastRepair = Date.now(); lost(); void controller.refresh();
      }
    });
    return () => { clearTimeout(watchdog); clearTimeout(pulseTimeout); release(); };
  },[controller,key,interval,symbol,type,exchange,secondary,active,available]);
  const pulse = active && available && sample?.key===key ? sample.pulse : undefined;
  const market = useMemo(() => state.market && pulse ? attachPulse(state.market,pulse) : state.market,[state.market,pulse]);
  return {...state,market,pulse,refresh:controller.refresh};
}
