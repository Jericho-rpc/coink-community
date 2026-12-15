import { z } from 'zod';
import { strategyRuleSchema, strategySpecSchema } from './strategy-rule-schema.ts';
import { savedMarketIdentitySchema, savedMarketProvenanceSchema, savedMarketQualitySchema } from './market-metadata.ts';
import { isCandleTimeAligned, nextCandleTime } from './market-intervals.ts';
import { evaluateRules, ruleWarmup } from './strategy-evaluation.ts';
import { strategySimulationSnapshotSchema } from './strategy-simulation.ts';

const time = z.number().int().positive().max(1e11), hash = z.string().regex(/^[a-f0-9]{64}$/);
const interval = z.enum(['1m', '5m', '15m', '1h', '4h', '1d', '1w', '1M']);
const revision = z.number().int().positive().safe();
const { active: _activeSchema, ...marketKeyShape } = savedMarketIdentitySchema.shape;
const marketKeySchema = z.object({ market: z.object(marketKeyShape).strict(), interval }).strict();
const candle = z.object({ time, open: z.number().finite().positive(), high: z.number().finite().positive(), low: z.number().finite().positive(), close: z.number().finite().positive(), volume: z.number().finite().nonnegative() }).strict()
  .refine(c => c.high >= Math.max(c.open, c.close) && c.low <= Math.min(c.open, c.close));

/** These watermarks outlive visible events and deleted notifications. */
export const strategyMonitorSchema = z.object({
  schema: z.literal(1), specHash: hash, lastMarketKey: z.string().min(1).max(1000).nullable(),
  watermarks: z.array(z.object({ key: z.string().min(1).max(1000), through: time, matched: z.boolean() }).strict()).max(16),
}).strict().refine(s => new Set(s.watermarks.map(x => x.key)).size === s.watermarks.length
  && (s.lastMarketKey === null || s.watermarks.some(x => x.key === s.lastMarketKey))
  && s.watermarks.every(row => {
    try {
      const key = marketKeySchema.parse(JSON.parse(row.key));
      return row.key === strategyMarketKey({ ...key.market, active: null }, key.interval) && isCandleTimeAligned(row.through, key.interval);
    } catch { return false; }
  }));
export type StrategyMonitorState = z.infer<typeof strategyMonitorSchema>;

export function strategyMarketKey(market: z.infer<typeof savedMarketIdentitySchema>, timeframe: string) {
  // A source may change active from unknown to true without changing markets.
  // Preserve that observed state in evidence; exclude it from durable identity.
  const { active: _active, ...identity } = savedMarketIdentitySchema.parse(market);
  return JSON.stringify({ market: identity, interval: timeframe });
}

export const strategySignalEvidenceSchema = z.object({
  schema: z.literal(1), eventKey: hash, evaluatorVersion: z.literal('closed-entry-window-v1'),
  strategy: z.object({ id: z.string().uuid(), name: z.string().min(1).max(120), symbol: z.string().min(1), interval, revision, version: revision, specHash: hash, spec: strategySpecSchema }).strict(),
  market: savedMarketIdentitySchema, provenance: savedMarketProvenanceSchema, quality: savedMarketQualitySchema,
  capturedAt: time, checkedAt: time, candleTime: time, closedAt: time, sampleHash: hash,
  candles: z.array(candle).min(60).max(501),
}).strict().refine(e => e.strategy.symbol === e.market.base + e.market.quote && e.market.active !== false
  && e.strategy.version >= e.strategy.revision && e.strategy.spec.questions.length === 0
  && e.provenance.adapter === 'ccxt' && e.provenance.verification === 'server-fetched'
  && ['live', 'partial'].includes(e.quality.status) && e.quality.mode === 'live' && e.quality.gaps.length === 0
  && e.capturedAt <= e.checkedAt + 60 && e.checkedAt - e.capturedAt <= 90
  && e.provenance.fetchedAt <= e.checkedAt + 60 && e.checkedAt - e.provenance.fetchedAt <= 90
  && e.quality.observedAt <= e.checkedAt + 60 && e.checkedAt - e.quality.observedAt <= 90
  && e.candleTime === e.candles.at(-1)!.time && e.closedAt === nextCandleTime(e.candleTime, e.strategy.interval)
  && (e.quality.lastCandleTime === e.candleTime || e.quality.lastCandleTime === e.closedAt)
  && e.quality.candleClosed !== null && (e.quality.candleClosed !== true || e.quality.lastCandleTime === e.candleTime)
  && e.candles.length === Math.max(60, ...e.strategy.spec.entryRules.map(rule => ruleWarmup(rule) + 1))
  && e.closedAt <= Math.min(e.capturedAt, e.checkedAt, e.provenance.fetchedAt, e.quality.observedAt)
  && e.candles.every((c, i) => isCandleTimeAligned(c.time, e.strategy.interval) && (!i || c.time === nextCandleTime(e.candles[i - 1].time, e.strategy.interval))));
export type StrategySignalEvidence = z.infer<typeof strategySignalEvidenceSchema>;

export const strategyEventSchema = z.object({
  id: z.string().min(1).max(200), strategyId: z.string().min(1).max(200),
  kind: z.enum(['prepared', 'understood', 'edited', 'simulated', 'confirmed', 'paused', 'resumed', 'baseline', 'signal', 'gap', 'error']),
  createdAt: time, message: z.string(), candleTime: time.optional(),
  checks: z.array(z.object({ rule: strategyRuleSchema, matched: z.boolean(), detail: z.string() }).strict()).max(12).optional(),
  evidence: strategySignalEvidenceSchema.optional(),
  simulation: strategySimulationSnapshotSchema.optional(),
}).strict().refine(event => {
  if (event.kind === 'signal' && (!event.candleTime || !event.checks?.length || event.checks.some(x => !x.matched))) return false;
  if (event.simulation && (event.kind !== 'simulated' || event.strategyId !== event.simulation.strategy.id || event.simulation.result.createdAt > event.createdAt)) return false;
  const e = event.evidence;
  return !e || event.kind === 'signal' && event.strategyId === e.strategy.id && event.candleTime === e.candleTime
    && event.createdAt === e.checkedAt && JSON.stringify(event.checks) === JSON.stringify(evaluateRules(e.candles, e.candles.length - 1, e.strategy.spec.entryRules));
});

export const strategySignalSnapshotSchema = z.object({
  name: z.string().min(1), symbol: z.string().min(1), interval, revision, version: revision.optional(),
  direction: z.enum(['long', 'short']), source: z.enum(['binance', 'okx', 'bybit', 'demo']), event: strategyEventSchema,
}).strict().refine(signal => {
  if (signal.event.kind !== 'signal' || !signal.event.candleTime || !isCandleTimeAligned(signal.event.candleTime, signal.interval)
    || nextCandleTime(signal.event.candleTime, signal.interval) > signal.event.createdAt) return false;
  const e = signal.event.evidence;
  return !e || e.strategy.name === signal.name && e.strategy.symbol === signal.symbol && e.strategy.interval === signal.interval
    && e.strategy.revision === signal.revision && e.strategy.version === signal.version && e.strategy.spec.direction === signal.direction && e.market.exchange === signal.source;
});
