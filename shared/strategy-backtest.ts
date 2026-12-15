import { evaluateRules } from './strategy-evaluation.ts';
import type { Candle } from './types.ts';
import type { StrategySpec, StrategyTrade } from './runtime.ts';

/** Signals are known only at t close; fills are at t+1 open. No future candle enters a condition. */
export function simulateRules(candles: Candle[], spec: StrategySpec, feeBps = 10) {
  const trades: StrategyTrade[] = [], equity: { time: number; value: number }[] = [];
  let balance = 10000, peak = balance, maxDrawdownPercent = 0;
  let position: { entry: number; index: number; equity: number } | null = null;
  const sign = spec.direction === 'long' ? 1 : -1, fee = feeBps / 10000;
  const close = (index: number, exit: number, reason: string) => {
    const p = position!, gross = sign * (exit / p.entry - 1), net = gross - fee * (1 + exit / p.entry); balance = Math.max(0, p.equity * (1 + net));
    trades.push({ entryTime: candles[p.index].time, exitTime: candles[index].time, entry: p.entry, exit, direction: spec.direction, reason, bars: index - p.index + 1, grossReturnPercent: gross * 100, netReturnPercent: net * 100, equity: balance }); position = null;
  };
  for (let i = 1; i < candles.length; i++) {
    const candle = candles[i]; let exited = false;
    if (position && ((spec.exitRules.length > 0 && evaluateRules(candles, i - 1, spec.exitRules).some(c => c.matched)) || i - position.index >= spec.maxHoldBars)) { close(i, candle.open, i - position.index >= spec.maxHoldBars ? '最长持仓到期' : '离场规则'); exited = true; }
    if (!position && !exited && balance > 0 && spec.entryRules.length > 0 && evaluateRules(candles, i - 1, spec.entryRules).every(c => c.matched)) position = { entry: candle.open, index: i, equity: balance };
    if (position) {
      const stop = position.entry * (1 - sign * spec.stopLossPercent / 100), target = position.entry * (1 + sign * spec.takeProfitPercent / 100);
      const stopHit = sign > 0 ? candle.low <= stop : candle.high >= stop, targetHit = sign > 0 ? candle.high >= target : candle.low <= target;
      if (stopHit) close(i, sign > 0 ? Math.min(candle.open, stop) : Math.max(candle.open, stop), targetHit ? '同根触及止损和止盈，保守按止损' : '止损');
      else if (targetHit) close(i, sign > 0 ? Math.max(candle.open, target) : Math.min(candle.open, target), '止盈');
    }
    const marked = position ? Math.max(0, position.equity * (1 + sign * (candle.close / position.entry - 1) - fee * (1 + candle.close / position.entry))) : balance;
    peak = Math.max(peak, marked); maxDrawdownPercent = Math.max(maxDrawdownPercent, (peak - marked) / peak * 100); equity.push({ time: candle.time, value: marked });
  }
  if (position) close(candles.length - 1, candles.at(-1)!.close, '样本末端平仓');
  return { initialBalance: 10000, finalBalance: balance, returnPercent: (balance / 10000 - 1) * 100, maxDrawdownPercent, winRate: trades.length ? trades.filter(t => t.netReturnPercent > 0).length / trades.length * 100 : 0, tradeCount: trades.length, trades, equity, assumptions: ['入场AND、离场OR；只使用已收盘K线，下一根开盘成交。', `单边手续费${feeBps}基点，按成交额计费；不计滑点、资金费和借币成本。`, '同一根触及止损和止盈时按止损；跨止损跳空按开盘价。', '初始资金10000，每次使用当前全部权益，无杠杆、无叠仓；做空为研究用合成敞口。', '样本末端按收盘平仓；历史表现不代表未来结果。'] };
}
