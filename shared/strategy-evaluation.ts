import { ema, rsi } from './indicators.ts';
import type { Candle } from './types.ts';
import type { StrategyRule } from './runtime.ts';

export function ruleWarmup(rule: StrategyRule) {
  if ('leftPeriod' in rule) return Math.max(rule.leftPeriod, rule.rightPeriod) - (rule.type.startsWith('ma_cross_') ? 0 : 1);
  if ('average' in rule) return rule.period - (rule.type.startsWith('cross_') ? 0 : 1);
  return 'lookback' in rule ? rule.lookback : rule.period;
}
export function evaluateRules(candles: Candle[], index: number, rules: StrategyRule[]) {
  const close = candles[index]?.close, prices = candles.slice(0, index + 1).map(c => c.close);
  const exponential = new Map<number, (number | null)[]>();
  const maAt = (kind: 'sma' | 'ema', period: number, at: number): number | null => {
    if (at < period - 1) return null;
    if (kind === 'sma') return prices.slice(at - period + 1, at + 1).reduce((a, b) => a + b, 0) / period;
    if (!exponential.has(period)) exponential.set(period, ema(prices, period));
    return exponential.get(period)![at] ?? null;
  };
  return rules.map(rule => {
    let matched = false, detail = '历史不足';
    if (index >= ruleWarmup(rule) && Number.isFinite(close)) {
      if ('leftPeriod' in rule) {
        const left = maAt(rule.leftAverage, rule.leftPeriod, index), right = maAt(rule.rightAverage, rule.rightPeriod, index);
        const previousLeft = maAt(rule.leftAverage, rule.leftPeriod, index - 1), previousRight = maAt(rule.rightAverage, rule.rightPeriod, index - 1);
        if (left !== null && right !== null) {
          matched = rule.type === 'ma_above_ma' ? left > right : rule.type === 'ma_below_ma' ? left < right
            : previousLeft !== null && previousRight !== null && (rule.type === 'ma_cross_above_ma' ? left > right && previousLeft <= previousRight : left < right && previousLeft >= previousRight);
          detail = `${rule.leftAverage.toUpperCase()}${rule.leftPeriod} ${left.toFixed(6)}，${rule.rightAverage.toUpperCase()}${rule.rightPeriod} ${right.toFixed(6)}`;
          if (rule.type.startsWith('ma_cross_') && previousLeft !== null && previousRight !== null) detail += `；前根 ${previousLeft.toFixed(6)} / ${previousRight.toFixed(6)}`;
        }
      } else if ('average' in rule) {
        const ma = maAt(rule.average, rule.period, index), previous = maAt(rule.average, rule.period, index - 1);
        if (ma !== null) { matched = rule.type === 'price_above_ma' ? close > ma : rule.type === 'price_below_ma' ? close < ma : previous !== null && (rule.type === 'cross_above_ma' ? close > ma && candles[index - 1].close <= previous : close < ma && candles[index - 1].close >= previous); detail = `收盘 ${close.toFixed(6)}，${rule.average.toUpperCase()}${rule.period} ${ma.toFixed(6)}`; }
      } else if ('value' in rule) {
        const value = rsi(prices, rule.period)[index]; if (value !== null) { matched = rule.type === 'rsi_above' ? value > rule.value : value < rule.value; detail = `RSI(${rule.period}) ${value.toFixed(2)}，阈值 ${rule.value}`; }
      } else if ('lookback' in rule) {
        const history = candles.slice(index - rule.lookback, index), level = rule.type === 'breakout_high' ? Math.max(...history.map(c => c.high)) : Math.min(...history.map(c => c.low)); matched = rule.type === 'breakout_high' ? close > level : close < level; detail = `收盘 ${close.toFixed(6)}，前${rule.lookback}根${rule.type === 'breakout_high' ? '最高' : '最低'} ${level.toFixed(6)}`;
      } else { const mean = candles.slice(index - rule.period, index).reduce((sum, c) => sum + c.volume, 0) / rule.period; matched = mean > 0 && (rule.comparison==='gt' ? candles[index].volume > mean * rule.multiplier : candles[index].volume >= mean * rule.multiplier); detail = `成交量 ${candles[index].volume.toFixed(2)}，前${rule.period}根均值 ${mean.toFixed(2)} × ${rule.multiplier}`+(rule.comparison==='gt'?'；严格超过阈值':''); }
    }
    return { rule, matched, detail };
  });
}
