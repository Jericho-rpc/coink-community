import { randomUUID } from 'node:crypto';
import type { MarketData } from '../shared/types.ts';
import type { PersonalStrategy, StrategyEvent } from '../shared/runtime.ts';
import { savedMarketIdentitySchema, savedMarketProvenanceSchema, savedMarketQualitySchema } from '../shared/market-metadata.ts';
import { strategyEventSchema, strategyMonitorSchema, strategyMarketKey } from '../shared/strategy-signal.ts';
import { nextCandleTime } from '../shared/market-intervals.ts';
import { evaluateRules, fingerprint, ruleWarmup, strategyHash } from './strategy-rules.ts';
import { RuntimeError } from './runtime-error.ts';

export function strategyMonitoringSample(strategy: PersonalStrategy, market: MarketData, closed: MarketData['candles']) {
  const identity = savedMarketIdentitySchema.safeParse(market.market), provenance = savedMarketProvenanceSchema.safeParse(market.provenance), quality = savedMarketQualitySchema.safeParse(market.quality);
  const at = Math.floor(Date.now() / 1000);
  if (!identity.success || !provenance.success || !quality.success || identity.data.exchange !== market.source
    || identity.data.base + identity.data.quote !== strategy.symbol || identity.data.active === false
    || provenance.data.adapter !== 'ccxt' || provenance.data.verification !== 'server-fetched'
    || !['live', 'partial'].includes(quality.data.status) || quality.data.mode !== 'live' || quality.data.gaps.length
    || [market.updatedAt, provenance.data.fetchedAt, quality.data.observedAt].some(value => !Number.isSafeInteger(value) || value <= 0 || value > 1e11 || value > at + 60 || at - value > 90))
    throw new RuntimeError(502, 'strategy_market_evidence_missing', '策略监测缺少完整、有效的公开市场身份或来源时间，本次未生成信号。');
  // This version deliberately uses a fixed, recorded warmup window. EMA/RSI
  // seeds are part of that window; no unrecorded earlier sample affects a signal.
  const size = Math.max(60, ...strategy.spec.entryRules.map(rule => ruleWarmup(rule) + 1));
  const candles = structuredClone(closed.slice(-size));
  if (candles.length !== size) throw new RuntimeError(502, 'runtime_history_insufficient', '策略计算样本不足，未生成信号。');
  const last = candles.at(-1)!, sourceLast = market.candles.at(-1)!, observedThrough = Math.min(at, market.updatedAt, provenance.data.fetchedAt, quality.data.observedAt);
  if (quality.data.lastCandleTime !== sourceLast.time || sourceLast.time > observedThrough
    || (sourceLast.time !== last.time && sourceLast.time !== nextCandleTime(last.time, strategy.interval))
    || nextCandleTime(last.time, strategy.interval) > observedThrough
    || quality.data.candleClosed === null || quality.data.candleClosed === true && sourceLast.time !== last.time)
    throw new RuntimeError(502, 'strategy_market_evidence_invalid', '策略行情质量时间或末根K线与实际计算样本不一致，本次未建立基线或生成信号。');
  const checks = evaluateRules(candles, candles.length - 1, strategy.spec.entryRules), matched = checks.length > 0 && checks.every(x => x.matched);
  return { market: identity.data, provenance: provenance.data, quality: quality.data, candles, checks, matched,
    key: strategyMarketKey(identity.data, strategy.interval), specHash: strategyHash(strategy), capturedAt: market.updatedAt, checkedAt: at };
}

export function strategyMonitor(strategy: PersonalStrategy, specHash: string) {
  if (strategy.monitorState === undefined) return { schema: 1 as const, specHash, lastMarketKey: null, watermarks: [] };
  const parsed = strategyMonitorSchema.safeParse(strategy.monitorState);
  if (!parsed.success || parsed.data.specHash !== specHash) throw new RuntimeError(409, 'strategy_monitor_corrupt', '策略处理进度记录不完整或与当前规则不符，已停止生成信号；请保留导出资料并核对后修复，未重置去重记录。');
  return structuredClone(parsed.data);
}

export function makeStrategySignalEvent(strategy: PersonalStrategy, sample: ReturnType<typeof strategyMonitoringSample>): StrategyEvent {
  const candleTime = sample.candles.at(-1)!.time, eventKey = fingerprint({ strategyId: strategy.id, specHash: sample.specHash, marketKey: sample.key, candleTime });
  const evidence = { schema: 1 as const, eventKey, evaluatorVersion: 'closed-entry-window-v1' as const,
    strategy: { id: strategy.id, name: strategy.name, symbol: strategy.symbol, interval: strategy.interval, revision: strategy.revision, version: strategy.version ?? strategy.revision, specHash: sample.specHash, spec: structuredClone(strategy.spec) },
    market: sample.market, provenance: sample.provenance, quality: sample.quality,
    capturedAt: sample.capturedAt, checkedAt: sample.checkedAt, candleTime, closedAt: nextCandleTime(candleTime, strategy.interval),
    sampleHash: fingerprint(sample.candles), candles: sample.candles };
  return strategyEventSchema.parse({ id: randomUUID(), strategyId: strategy.id, kind: 'signal', createdAt: sample.checkedAt,
    message: `${strategy.name} ${sample.market.unifiedSymbol} ${strategy.interval} 收盘入场条件由未全部满足变为全部满足；仅站内研究信号，不是订单。`, candleTime, checks: sample.checks, evidence });
}
