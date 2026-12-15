import { z } from 'zod';
import { isCandleTimeAligned, nextCandleTime } from '../shared/market-intervals';

export const backtestRules = { ema_cross: 'EMA 20/50 交叉', rsi_reversal: 'RSI 超卖反转' } as const;
export type BacktestRequest = { symbol: string; interval: string; strategy: keyof typeof backtestRules; initialBalance: number; feePercent: number };
const time = z.number().int().positive(), positive = z.number().positive(), nonnegative = z.number().nonnegative();
const schema = z.object({ symbol: z.string().min(1), interval: z.enum(['1m', '5m', '15m', '1h', '4h', '1d', '1w', '1M']), strategy: z.enum(['ema_cross', 'rsi_reversal']),
  initialBalance: positive, finalBalance: nonnegative, feePercent: nonnegative, source: z.enum(['binance', 'okx', 'bybit', 'demo']), isDemo: z.boolean(), updatedAt: time,
  candleCount: z.number().int().min(2).max(1000), period: z.object({ from: time, to: time }),
  trades: z.array(z.object({ entryTime: time, exitTime: time, direction: z.literal('long'), entry: positive, exit: positive, quantity: positive, fees: nonnegative, pnl: z.number(), returnPercent: z.number(), reason: z.string() })).max(1000),
  equity: z.array(z.object({ time, value: nonnegative })).min(2).max(1000),
  metrics: z.object({ totalReturn: z.number(), winRate: z.number().min(0).max(100), maxDrawdown: z.number().min(0).max(100), profitFactor: nonnegative.nullable(), totalTrades: z.number().int().nonnegative() }),
  assumptions: z.array(z.string()), warning: z.string().optional(),
});
export type BacktestResult = z.infer<typeof schema>;
const fail = (): never => { throw new Error('检验结果不完整或与本次参数不符，请重新核对后再运行。'); };
const required = (ok: boolean) => { if (!ok) fail(); };
const near = (a: number, b: number, scale = 0) => Number.isFinite(a) && Number.isFinite(b) && Number.isFinite(scale)
  && Math.abs(a - b) <= Math.max(1, Math.abs(a), Math.abs(b), Math.abs(scale)) * Number.EPSILON * 128;

export function readBacktestResult(value: unknown, request: BacktestRequest): BacktestResult {
  const parsed = schema.safeParse(value); if (!parsed.success) return fail();
  const r = parsed.data;
  required(r.symbol === request.symbol && r.interval === request.interval && r.strategy === request.strategy
    && r.initialBalance === request.initialBalance && r.feePercent === request.feePercent && r.isDemo === (r.source === 'demo')
    && r.period.from < r.period.to && r.equity.length === r.candleCount && r.equity[0].time === r.period.from && r.equity.at(-1)!.time === r.period.to
    && r.equity[0].value === r.initialBalance && near(r.equity.at(-1)!.value, r.finalBalance) && r.metrics.totalTrades === r.trades.length);
  required(r.equity.every((row, index) => isCandleTimeAligned(row.time, r.interval) && (!index || row.time === nextCandleTime(r.equity[index - 1].time, r.interval))));
  let profit = 0, loss = 0, pnl = 0, wins = 0;
  for (const [index, trade] of r.trades.entries()) {
    const entryValue = trade.entry * trade.quantity, exitValue = trade.exit * trade.quantity, cost = entryValue * (1 + r.feePercent / 100);
    required(trade.entryTime > r.period.from && trade.exitTime >= trade.entryTime && trade.exitTime <= r.period.to
      && isCandleTimeAligned(trade.entryTime, r.interval) && isCandleTimeAligned(trade.exitTime, r.interval) && (!index || trade.entryTime >= r.trades[index - 1].exitTime)
      && near(trade.fees, (entryValue + exitValue) * r.feePercent / 100)
      && near(trade.pnl, exitValue - entryValue - trade.fees, cost) && near(trade.returnPercent, trade.pnl / cost * 100));
    pnl += trade.pnl;
    if (trade.pnl > 0) { profit += trade.pnl; wins++; } else loss -= trade.pnl;
  }
  let peak = r.initialBalance, drawdown = 0;
  for (const row of r.equity) { peak = Math.max(peak, row.value); drawdown = Math.max(drawdown, (peak - row.value) / peak * 100); }
  required(near(r.finalBalance, r.initialBalance + pnl) && near(r.metrics.totalReturn, (r.finalBalance / r.initialBalance - 1) * 100)
    && near(r.metrics.winRate, r.trades.length ? wins / r.trades.length * 100 : 0) && near(r.metrics.maxDrawdown, drawdown)
    && (loss > 0 ? r.metrics.profitFactor !== null && near(r.metrics.profitFactor, profit / loss) : r.metrics.profitFactor === null));
  return r;
}
