import { z } from 'zod';
import type { Candle, Interval } from '../shared/types';
import type { MarketHistoryPage, MarketIdentity } from '../shared/market-data';
import { candleDistance, isCandleTimeAligned } from '../shared/market-intervals';
import { savedMarketIdentitySchema, savedMarketProvenanceSchema, savedMarketQualitySchema, savedMarketPriceScaleSchema } from '../shared/market-metadata';
import { marketRequestMatches } from '../shared/market-symbol';

export const MARKET_HISTORY_PAGE = 300;
export const MARKET_HISTORY_LIMIT = 5000;
export type MarketHistoryTarget = { symbol: string; interval: Interval; market: MarketIdentity; active?: boolean };
export type MarketHistoryState = {
  candles: Candle[]; loading: boolean; pages: number; phase: 'idle' | 'ready' | 'empty' | 'limit' | 'error';
  notice: string; error: string; retryAt: number; gapCount: number; observedAt: number | null;
};
const candle = z.object({ time: z.number().int().positive(), open: z.number().finite().positive(), high: z.number().finite().positive(),
  low: z.number().finite().positive(), close: z.number().finite().positive(), volume: z.number().finite().nonnegative() }).strict()
  .refine(c => c.high >= Math.max(c.open, c.close) && c.low <= Math.min(c.open, c.close));
const pageSchema = z.object({
  symbol: z.string(), interval: z.string(), source: z.enum(['binance', 'okx', 'bybit']), market: savedMarketIdentitySchema,
  priceScale: savedMarketPriceScaleSchema.optional(),
  candles: z.array(candle).max(MARKET_HISTORY_PAGE), quality: savedMarketQualitySchema, provenance: savedMarketProvenanceSchema,
  pagination: z.object({ since: z.number().int().positive().nullable(), until: z.number().int().positive(), nextSince: z.number().int().positive().nullable(),
    nextUntil: z.number().int().positive().nullable(), hasMore: z.boolean().nullable(), exhausted: z.boolean(), returned: z.number().int().nonnegative(), requested: z.number().int().positive() }).strict(),
}).strict();

/** The exact source and market must match. An empty window does not prove the exchange has no older history. */
export function readHistoryPage(value: unknown, target: MarketHistoryTarget, until: number, limit: number): MarketHistoryPage {
  const parsed = pageSchema.safeParse(value);
  if (!parsed.success) throw new Error('历史行情格式不完整，保留当前图表。');
  const page = parsed.data;
  if (!marketRequestMatches(page, target.symbol) || page.interval !== target.interval || page.source !== target.market.exchange
    || page.market.id !== target.market.id || page.market.unifiedSymbol !== target.market.unifiedSymbol
    || page.provenance.adapter !== 'client-snapshot' || page.provenance.verification !== 'user-provided' || page.quality.mode !== 'history'
    || page.quality.observedAt !== page.provenance.fetchedAt || page.quality.lastCandleTime !== (page.candles.at(-1)?.time ?? null)
    || page.candles.length > 0 && !['live', 'partial'].includes(page.quality.status)
    || page.pagination.until !== until || page.pagination.requested !== limit || page.pagination.returned !== page.candles.length
    || page.candles.length > limit || page.candles.some((c, i) => !isCandleTimeAligned(c.time, target.interval)
      || c.time * 1000 > until || i > 0 && c.time <= page.candles[i - 1].time)
    || page.pagination.nextUntil !== (page.candles.length ? page.candles[0].time * 1000 - 1 : null))
    throw new Error('历史行情来源、时间范围或交易对不一致，未拼接到图表。');
  return page as MarketHistoryPage;
}

export function historyGapCount(candles: Candle[], interval: Interval) {
  let gaps = 0;
  for (let i = 1; i < candles.length; i++) if (candleDistance(candles[i - 1].time, candles[i].time, interval) > 1) gaps++;
  return gaps;
}

/** Public history is display-only. Never mutate the signed live or frozen analysis snapshot. */
export function createMarketHistory(options: {
  target: MarketHistoryTarget; candles: Candle[];
  fetch(until: number, limit: number, signal: AbortSignal): Promise<unknown>;
  visible(): boolean; online(): boolean; now?: () => number;
}) {
  const now = options.now ?? Date.now;
  const target = options.target;
  let state: MarketHistoryState = { candles: options.candles.slice(), loading: false, pages: 0, phase: 'idle',
    notice: '向左浏览后可载入更早的真实K线。', error: '', retryAt: 0, gapCount: historyGapCount(options.candles, target.interval), observedAt: null };
  let started = false, active = target.active !== false, version = 0;
  let flight: { controller: AbortController; promise: Promise<void> } | undefined;
  const releaseFlight = (controller: AbortController) => { if (flight?.controller === controller) flight = undefined; };
  const listeners = new Set<() => void>();
  const publish = (patch: Partial<MarketHistoryState>) => { state = { ...state, ...patch }; for (const listener of listeners) listener(); };
  const eligible = () => started && active && options.visible() && options.online();
  const cancel = () => { version++; flight?.controller.abort(); if (state.loading) publish({ loading: false }); };
  function syncLive(candles: Candle[]) {
    const byTime = new Map(state.candles.map(c => [c.time, c]));
    for (const c of candles) byTime.set(c.time, c);
    const combined = [...byTime.values()].sort((a, b) => a.time - b.time).slice(-MARKET_HISTORY_LIMIT);
    if (combined.length === state.candles.length && combined.every((c, i) => c === state.candles[i])) return;
    publish({ candles: combined, gapCount: historyGapCount(combined, target.interval),
      ...(combined.length >= MARKET_HISTORY_LIMIT ? { phase: 'limit' as const, notice: '本图已达5,000根浏览上限；新行情继续更新。' } : {}) });
  }
  function load(manual = true): Promise<void> {
    if (!eligible() || !state.candles.length || ['empty', 'limit'].includes(state.phase)) return Promise.resolve();
    if (flight) return flight.promise;
    if (!manual && state.phase === 'error') return Promise.resolve();
    if (state.retryAt > now()) { publish({ notice: '历史数据源处于退避期，请在到期后重试；当前图表保留。' }); return Promise.resolve(); }
    const before = state.candles[0].time, until = before * 1000 - 1;
    const limit = Math.min(MARKET_HISTORY_PAGE, MARKET_HISTORY_LIMIT - state.candles.length);
    if (until <= 0 || limit <= 0) return Promise.resolve();
    const token = ++version, controller = new AbortController();
    publish({ loading: true, notice: '正在载入更早的真实K线；保留当前视口。', error: '' });
    const promise = (async () => {
      try {
        const value = await Promise.resolve().then(() => { controller.signal.throwIfAborted(); return options.fetch(until, limit, controller.signal); });
        if (token !== version || !eligible()) return;
        controller.signal.throwIfAborted();
        const page = readHistoryPage(value, target, until, limit);
        if (!page.candles.length) { publish({ phase: 'empty', notice: '本次更早范围没有真实K线，可能早于上市或超出数据源保留范围；已停止继续补载。', retryAt: 0 }); return; }
        const first = state.candles[0]?.time ?? before;
        const earlier = page.candles.filter(c => c.time < first);
        if (!earlier.length) throw new Error('历史分页没有向更早时间推进，已停止本轮补载。');
        const available = MARKET_HISTORY_LIMIT - state.candles.length;
        if (available <= 0) { publish({ phase: 'limit', notice: '本图已达5,000根浏览上限；新行情继续更新。', retryAt: 0 }); return; }
        const combined = [...earlier.slice(-available), ...state.candles];
        const gapCount = historyGapCount(combined, target.interval), limited = combined.length >= MARKET_HISTORY_LIMIT;
        publish({ candles: combined, pages: state.pages + 1, phase: limited ? 'limit' : 'ready', gapCount, retryAt: 0, observedAt: page.quality.observedAt,
          notice: limited ? '本图已达5,000根浏览上限；新行情继续更新。' : `已载入 ${combined.length} 根真实K线${gapCount ? `，有 ${gapCount} 处真实缺口，未补造` : ''}。` });
      } catch (cause) {
        if (token !== version || !eligible()) return;
        const data = (cause as { data?: { retryAt?: number; retryAfterSeconds?: number } })?.data;
        const retryAt = Number.isFinite(data?.retryAt) && data!.retryAt! > now() / 1000 ? data!.retryAt! * 1000
          : Number.isFinite(data?.retryAfterSeconds) && data!.retryAfterSeconds! > 0 ? now() + Math.min(3600, data!.retryAfterSeconds!) * 1000 : 0;
        publish({ phase: 'error', error: cause instanceof Error ? cause.message : '历史行情加载失败', notice: '更早K线暂未加载；原有图表和视口保留，请稍后点击重试。', retryAt });
      } finally {
        releaseFlight(controller);
        if (token === version) publish({ loading: false });
      }
    })();
    flight = { controller, promise }; return promise;
  }
  return {
    snapshot: () => state,
    subscribe(listener: () => void) { listeners.add(listener); return () => listeners.delete(listener); },
    start() { started = true; }, stop() { started = false; cancel(); }, syncLive,
    setActive(value: boolean) { active = value; if (!eligible()) cancel(); },
    environmentChanged() { if (!eligible()) cancel(); }, load,
  };
}
