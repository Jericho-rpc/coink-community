import type { Market } from './api';
import type { Interval } from '../shared/types';
import { analysisSnapshotIssue } from '../shared/market-time';
import { nextCandleTime } from '../shared/market-intervals';
import { reconcileBars } from './feeds/market';
import { savedMarketMetadataSchema } from '../shared/market-metadata';
import { marketRequestMatches } from '../shared/market-symbol';

export type LiveMarketStatus = {
  phase: 'connecting' | 'live' | 'refreshing' | 'recovering' | 'paused' | 'offline' | 'error' | 'stale';
  stale: boolean; notice: string; lastSuccessAt: number | null; nextRetryAt: number | null;
  transport?: 'rest-poll' | 'websocket'; streamPhase?: 'connecting' | 'live' | 'recovering' | 'unavailable';
};
export type MarketPollState = { key: string; market: Market | null; loading: boolean; error: string; status: LiveMarketStatus };
export const initialMarketStatus = (): LiveMarketStatus => ({ phase: 'connecting', stale: true, notice: '正在连接真实行情，尚未确认当前价格。', lastSuccessAt: null, nextRetryAt: null });
export function liveMarketIssue(market: Market, at = Date.now()) {
  if (market.isDemo || !['binance','okx','bybit'].includes(market.source)) return '尚未取得真实公共行情';
  if (market.quality && ['stale','unavailable'].includes(market.quality.status)) return '上游行情已陈旧或不可用';
  const last=market.candles.at(-1),interval=market.interval as Interval;
  if(last&&nextCandleTime(last.time,interval)+15<=at/1000)return '缺少当前 K 线';
  return analysisSnapshotIssue({ capturedAt: market.updatedAt, interval, candles: market.candles }, at / 1000);
}
export function readLiveMarket(value: unknown, symbol: string, interval: string): Market {
  const m = value as Market;
  if (m && typeof m === 'object' && (m.isDemo === true || m.source === 'demo'))
    throw new Error('当前返回的是演示数据，未作为真实行情载入；新研究暂停。');
  if (!m || typeof m !== 'object' || m.symbol !== symbol || m.interval !== interval || m.isDemo !== false
    || !['binance','okx','bybit'].includes(m.source) || !Number.isSafeInteger(m.updatedAt) || m.updatedAt <= 0
    || !Array.isArray(m.candles) || !m.candles.length || m.candles.length > 1000
    || m.candles.some((c, i) => !c || !Number.isSafeInteger(c.time) || c.time <= 0 || i > 0 && c.time <= m.candles[i - 1].time
      || ![c.open,c.high,c.low,c.close,c.volume].every(Number.isFinite) || c.low <= 0 || c.volume < 0 || c.high < Math.max(c.open,c.close) || c.low > Math.min(c.open,c.close))
    || !m.ticker || !savedMarketMetadataSchema.safeParse(m).success || !m.indicators || typeof m.indicators !== 'object'
    || !m.market || m.market.exchange !== m.source || !marketRequestMatches(m, symbol))
    throw new Error('行情响应与当前交易对、周期不一致或资料不完整，未采用此响应。');
  return m;
}

/** One request at a time. Timers start after settlement, not on fixed intervals. */
export function createMarketPolling(options: {
  key: string; fetch(signal: AbortSignal): Promise<Market>; visible(): boolean; online(): boolean;
  active?: boolean; refreshMs?: number; requestTimeoutMs?: number; now?: () => number;
  setTimer?: (action: () => void, ms: number) => ReturnType<typeof setTimeout>;
  clearTimer?: (timer: ReturnType<typeof setTimeout>) => void;
}) {
  const now = options.now ?? Date.now, setTimer = options.setTimer ?? setTimeout, clearTimer = options.clearTimer ?? clearTimeout;
  let state: MarketPollState = { key: options.key, market: null, loading: false, error: '', status: initialMarketStatus() };
  const listeners = new Set<() => void>();
  let active = options.active !== false, started = false, version = 0, streamRevision = 0, failures = 0, supplierRetryAt = 0, resumePending = false;
  let pollTimer: ReturnType<typeof setTimeout> | undefined, ageTimer: ReturnType<typeof setTimeout> | undefined;
  let flight: { controller: AbortController; promise: Promise<void>; timeout: ReturnType<typeof setTimeout> } | undefined;
  const releaseFlight = (controller: AbortController) => { if (flight?.controller === controller) flight = undefined; };
  const publish = (patch: Partial<MarketPollState>) => { state = { ...state, ...patch }; for (const listener of listeners) listener(); };
  const cancelTimers = () => { if (pollTimer !== undefined) clearTimer(pollTimer); if (ageTimer !== undefined) clearTimer(ageTimer); pollTimer = ageTimer = undefined; };
  const eligible = () => started && active && options.visible() && options.online();
  const schedule = (at: number) => {
    if (!eligible()) return;
    if (pollTimer !== undefined) clearTimer(pollTimer);
    pollTimer = setTimer(() => { pollTimer = undefined; void load('poll'); }, Math.max(0, at - now()));
  };
  const age = () => {
    if (ageTimer !== undefined) clearTimer(ageTimer); ageTimer = undefined;
    if (!eligible() || !state.market || state.status.stale) return;
    const end=nextCandleTime(state.market.candles.at(-1)!.time,state.market.interval as Interval);
    ageTimer = setTimer(() => {
      ageTimer = undefined;
      if (!eligible() || !state.market) return;
      const issue = liveMarketIssue(state.market, now());
      if (issue) publish({ status: { ...state.status, phase: 'stale', stale: true, notice: issue + '；保留旧快照，等待更新确认。' } });
      else age();
    }, Math.max(20, Math.min(state.market.updatedAt + 90,end+15) * 1000 + 1 - now()));
  };
  function pause() {
    cancelTimers(); version++; resumePending = false;
    // Retain the slot until settlement. Even an uncooperative fetch cannot
    // overlap a new poll after a rapid hide/show or offline/online cycle.
    if (flight) { clearTimer(flight.timeout); flight.controller.abort(); }
    const offline = !options.online();
    publish({ loading: false, status: { ...state.status, phase: offline ? 'offline' : 'paused', stale: true, nextRetryAt: null,
      notice: offline ? '网络已离线，已暂停行情请求；当前价格尚未更新，联网后自动重新核对。' : state.market ? '行情刷新已暂停；重新显示工作台后先核对最新数据，当前为上次快照。' : '行情刷新已暂停，尚无可用快照；重新显示工作台后核对数据。' } });
  }
  function load(reason: 'poll' | 'resume' | 'manual' = 'manual'): Promise<void> {
    if (!eligible()) { pause(); return Promise.resolve(); }
    if (flight) {
      if (reason === 'resume' || flight.controller.signal.aborted) {
        resumePending = true;
        publish({ loading: true, status: { ...state.status, phase: 'recovering', stale: true, notice: state.market ? '正在恢复连接，等待上次请求结束后核对最新行情；当前仍为上次快照。' : '正在恢复连接，等待上次请求结束后核对最新行情；尚无可用快照。' } });
      }
      return flight.promise;
    }
    if (pollTimer !== undefined) clearTimer(pollTimer); pollTimer = undefined;
    if (supplierRetryAt > now()) {
      publish({ status: { ...state.status, phase: 'error', stale: true, nextRetryAt: supplierRetryAt, notice: state.market ? '数据源处于退避期，保留上次快照，到期后自动核对。' : '数据源处于退避期，尚无可用行情；到期后自动核对。' } });
      schedule(supplierRetryAt); return Promise.resolve();
    }
    const token = ++version, controller = new AbortController(), streamAtStart = streamRevision;
    const recovering = state.status.stale || Boolean(state.error) || reason === 'resume';
    publish({ loading: true, status: { ...state.status, phase: state.market ? recovering ? 'recovering' : 'refreshing' : 'connecting',
      stale: recovering || !state.market, nextRetryAt: null,
      notice: state.market && recovering ? '正在恢复并核对最新行情；当前仍为上次快照，新分析暂缓。' : state.market ? '正在更新行情。' : '正在连接真实行情，尚未确认当前价格。' } });
    const timeout = setTimer(() => controller.abort(new Error('行情请求超时，稍后自动重试。')), options.requestTimeoutMs ?? 20_000);
    const promise = (async () => {
      let delay = Math.max(15_000, options.refreshMs ?? 30_000);
      try {
        const market = await Promise.resolve().then(() => { controller.signal.throwIfAborted(); return options.fetch(controller.signal); });
        if (token !== version || !eligible()) return;
        controller.signal.throwIfAborted();
        failures = 0; supplierRetryAt = 0;
        const connected=state.status.transport==='websocket'&&state.status.streamPhase==='live'&&!state.status.stale;
        const recent=connected&&state.market&&(streamRevision>streamAtStart||now()-state.market.updatedAt*1000<15_000);
        const reconciled=recent&&state.market?reconcileBars(market,state.market):market;
        const issue=liveMarketIssue(reconciled,now());
        publish({ market:reconciled, error:'', status:{phase:issue?'stale':'live', stale:Boolean(issue), transport:recent?'websocket':'rest-poll', streamPhase:state.status.streamPhase,
          notice:issue??(recent?'实时推送':'定时更新'),lastSuccessAt:now(),nextRetryAt:null} });
      } catch (cause) {
        if (token !== version || !eligible()) return;
        failures++; delay = Math.min(120_000, 10_000 * 2 ** Math.min(4, failures - 1));
        const error = cause instanceof Error ? cause.message : '行情暂不可用';
        const data = (cause as { data?: { retryAt?: number; retryAfterSeconds?: number } } | undefined)?.data;
        if (Number.isFinite(data?.retryAt) && data!.retryAt! > now() / 1000) supplierRetryAt = data!.retryAt! * 1000;
        else if (Number.isFinite(data?.retryAfterSeconds) && data!.retryAfterSeconds! > 0) supplierRetryAt = now() + Math.min(3600, data!.retryAfterSeconds!) * 1000;
        if (!(state.status.transport === 'websocket' && state.market && now() - state.market.updatedAt * 1000 < 15_000 && !liveMarketIssue(state.market, now())))
          publish({ error, status: { ...state.status, phase: 'error', stale: true,
            notice: state.market ? '行情更新未确认，保留上次快照并自动重试；新分析暂缓。' : '尚无可用行情，正在自动重试；新分析暂缓。', nextRetryAt: Math.max(now() + delay, supplierRetryAt) } });
      } finally {
        clearTimer(timeout);
        releaseFlight(controller);
        if (token === version) {
          publish({ loading: false });
          const next = Math.max(now() + delay, supplierRetryAt); if ((options.refreshMs ?? 30_000) > 0) schedule(next); age();
        } else if (resumePending && eligible()) {
          resumePending = false; void load('resume');
        }
      }
    })();
    flight = { controller, timeout, promise }; return promise;
  }
  return {
    snapshot: () => state,
    subscribe(listener: () => void) { listeners.add(listener); return () => listeners.delete(listener); },
    start() { started = true; void load('resume'); },
    stop() { started = false; pause(); },
    setActive(value: boolean) { if (active === value) return; active = value; if (eligible()) void load('resume'); else pause(); },
    environmentChanged() { if (eligible()) void load('resume'); else pause(); },
    acceptStreamMarket(market: Market) {
      if (!eligible() || !state.market || !market.market || market.market.id !== state.market.market?.id || market.source !== state.market.source || market.interval !== state.market.interval || market.updatedAt < state.market.updatedAt) return false;
      const issue = liveMarketIssue(market, now());
      if (issue) return false;
      streamRevision++;
      publish({ market, error: '', loading: false, status: { phase: 'live', stale: false, transport: 'websocket', streamPhase: 'live',
        notice: '实时推送', lastSuccessAt: now(), nextRetryAt: null } }); age(); return true;
    },
    streamStatus(phase: 'connecting' | 'recovering' | 'unavailable', notice: string) {
      if (!eligible()) return;
      const wasLive = state.status.transport === 'websocket';
      publish({ status: { ...state.status, streamPhase: phase, ...(wasLive ? { transport: 'rest-poll', stale: true, phase: 'recovering' as const } : {}), notice } });
      if (wasLive) void load('resume');
    },
    refresh: () => load('manual'),
  };
}
