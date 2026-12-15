import { z } from 'zod';
import type { PersonalStrategy, StrategySimulation } from './runtime.ts';
import { strategySpecSchema } from './strategy-rule-schema.ts';
import { candleDistance, isCandleTimeAligned } from './market-intervals.ts';

const time = z.number().int().positive().max(1e11), revision = z.number().int().positive().safe();
const hash = z.string().regex(/^[a-f0-9]{64}$/);
const interval = z.enum(['1m', '5m', '15m', '1h', '4h', '1d', '1w', '1M']);
const resultSchema = z.object({
  id: z.string().uuid(), revision, specHash: hash, candleHash: hash, createdAt: time,
  source: z.enum(['binance', 'okx', 'bybit', 'demo']), isDemo: z.boolean(),
  symbol: z.string().min(1), interval, candleCount: z.number().int().min(100).max(1000),
  period: z.object({ from: time, to: time }).strict(), feeBps: z.number().min(0).max(500),
  initialBalance: z.number().finite().positive(), finalBalance: z.number().finite().nonnegative(),
  returnPercent: z.number().finite(), maxDrawdownPercent: z.number().min(0).max(100),
  winRate: z.number().min(0).max(100), tradeCount: z.number().int().min(0).max(1000),
}).strict();

/** Retained result summary and the rules that produced it, independent of the current draft. */
export const strategySimulationSnapshotSchema = z.object({
  schema: z.literal(1),
  strategy: z.object({ id: z.string().uuid(), name: z.string().min(1).max(120),
    symbol: z.string().min(1), interval, revision, version: revision, specHash: hash,
    spec: strategySpecSchema,
  }).strict(),
  result: resultSchema,
}).strict().refine(({ strategy, result }) => strategy.version >= strategy.revision
  && strategy.revision === result.revision && strategy.specHash === result.specHash
  && strategy.symbol === result.symbol && strategy.interval === result.interval
  && strategy.spec.questions.length === 0 && result.isDemo === (result.source === 'demo')
  && result.period.to >= result.period.from
  && isCandleTimeAligned(result.period.from, result.interval)
  && isCandleTimeAligned(result.period.to, result.interval)
  && candleDistance(result.period.from, result.period.to, result.interval) === result.candleCount - 1
  && Math.abs(result.returnPercent - (result.finalBalance / result.initialBalance - 1) * 100) <= 1e-7 * Math.max(1, Math.abs(result.returnPercent)));
export type StrategySimulationSnapshot = z.infer<typeof strategySimulationSnapshotSchema>;

export function freezeStrategySimulation(strategy: PersonalStrategy, simulation: StrategySimulation): StrategySimulationSnapshot {
  const { trades: _trades, equity: _equity, assumptions: _assumptions, ...result } = simulation;
  return strategySimulationSnapshotSchema.parse({
    schema: 1,
    strategy: { id: strategy.id, name: strategy.name, symbol: strategy.symbol, interval: strategy.interval,
      revision: strategy.revision, version: strategy.version ?? strategy.revision,
      specHash: simulation.specHash, spec: structuredClone(strategy.spec) },
    result,
  });
}
