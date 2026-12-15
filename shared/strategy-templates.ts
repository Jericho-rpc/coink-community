import type { StrategySpec } from './runtime.ts';

export type StrategyTemplate = { id: string; name: string; category: '趋势' | '突破' | '均值回归'; description: string; spec: StrategySpec };
export function strategyTemplateMaterial(value: StrategySpec): string {
  const ruleText = (rule: StrategySpec['entryRules'][number]) => {
    if ('leftPeriod' in rule) return `${rule.leftAverage.toUpperCase()}${rule.leftPeriod}${({ ma_above_ma: '高于', ma_below_ma: '低于', ma_cross_above_ma: '上穿', ma_cross_below_ma: '下穿' } as Record<string, string>)[rule.type]}${rule.rightAverage.toUpperCase()}${rule.rightPeriod}`;
    if ('average' in rule) return `收盘${({ price_above_ma: '高于', price_below_ma: '低于', cross_above_ma: '上穿', cross_below_ma: '下穿' } as Record<string, string>)[rule.type]}${rule.average.toUpperCase()}${rule.period}`;
    if ('value' in rule) return `RSI(${rule.period})${rule.type === 'rsi_above' ? '高于' : '低于'}${rule.value}`;
    if ('lookback' in rule) return `${rule.type === 'breakout_high' ? '突破前' : '跌破前'}${rule.lookback}根${rule.type === 'breakout_high' ? '高点' : '低点'}`;
    return `成交量${rule.comparison==='gt'?'超过':'至少达到'}前${rule.period}根均量${rule.multiplier}倍`;
  };
  return [value.direction === 'long' ? '做多' : '做空', ...value.entryRules.map(rule => `入场：${ruleText(rule)}`), ...value.exitRules.map(rule => `离场：${ruleText(rule)}`), `止损${value.stopLossPercent}%`, `止盈${value.takeProfitPercent}%`, `最长持仓${value.maxHoldBars}根`].join('。');
}
const spec = (direction: 'long' | 'short', entryRules: StrategySpec['entryRules'], exitRules: StrategySpec['exitRules'], description: string, stopLossPercent = 2, takeProfitPercent = 4, maxHoldBars = 48): StrategySpec =>
  ({ direction, entryRules, exitRules, description, stopLossPercent, takeProfitPercent, maxHoldBars, provenance: 'manual', questions: [] });

export const STRATEGY_TEMPLATES: StrategyTemplate[] = [
  ...(['long', 'short'] as const).map(direction => {
    const long = direction === 'long';
    return { id: `ema-cross-${direction}`, name: `EMA20 / 50 ${long ? '金叉做多' : '死叉做空'}`, category: '趋势' as const,
      description: '双均线交叉入场，反向交叉离场；只在新交叉发生时产生信号。',
      spec: spec(direction, [{ type: long ? 'ma_cross_above_ma' : 'ma_cross_below_ma', leftAverage: 'ema', leftPeriod: 20, rightAverage: 'ema', rightPeriod: 50 }],
        [{ type: long ? 'ma_cross_below_ma' : 'ma_cross_above_ma', leftAverage: 'ema', leftPeriod: 20, rightAverage: 'ema', rightPeriod: 50 }], 'EMA20与EMA50收盘交叉策略，反向交叉或风控条件离场。') };
  }),
  ...(['long', 'short'] as const).map(direction => {
    const long = direction === 'long';
    return { id: `sma-cross-${direction}`, name: `SMA50 / 200 ${long ? '长周期做多' : '长周期做空'}`, category: '趋势' as const,
      description: '较长周期的均线交叉研究，需至少201根已收盘K线形成交叉判断。',
      spec: spec(direction, [{ type: long ? 'ma_cross_above_ma' : 'ma_cross_below_ma', leftAverage: 'sma', leftPeriod: 50, rightAverage: 'sma', rightPeriod: 200 }],
        [{ type: long ? 'ma_cross_below_ma' : 'ma_cross_above_ma', leftAverage: 'sma', leftPeriod: 50, rightAverage: 'sma', rightPeriod: 200 }], 'SMA50与SMA200交叉，参数按K线根数计算，不固定为日线。', 3, 6, 120) };
  }),
  ...(['long', 'short'] as const).map(direction => {
    const long = direction === 'long';
    return { id: `rsi-reversion-${direction}`, name: `RSI ${long ? '超卖做多' : '超买做空'}`, category: '均值回归' as const,
      description: `${long ? 'RSI14低于30入场，高于55离场。' : 'RSI14高于70入场，低于45离场。'}阈值满足不代表价格已经反转。`,
      spec: spec(direction, [{ type: long ? 'rsi_below' : 'rsi_above', period: 14, value: long ? 30 : 70 }],
        [{ type: long ? 'rsi_above' : 'rsi_below', period: 14, value: long ? 55 : 45 }], 'RSI阈值均值回归研究，不把超买超卖等同于反转确认。', 2, 3, 24) };
  }),
  ...(['long', 'short'] as const).map(direction => {
    const long = direction === 'long';
    return { id: `donchian-${direction}`, name: `20根区间${long ? '突破做多' : '跌破做空'}`, category: '突破' as const,
      description: `收盘${long ? '突破' : '跌破'}此前20根极值，反向越过此前10根极值离场；比较窗口排除当前K线。`,
      spec: spec(direction, [{ type: long ? 'breakout_high' : 'breakdown_low', lookback: 20 }],
        [{ type: long ? 'breakdown_low' : 'breakout_high', lookback: 10 }], 'Donchian式区间突破：收盘严格越过此前窗口高低点。', 2, 5, 72) };
  }),
  ...(['long', 'short'] as const).map(direction => {
    const long = direction === 'long';
    return { id: `volume-breakout-${direction}`, name: `放量${long ? '突破做多' : '跌破做空'}`, category: '突破' as const,
      description: '区间突破与成交量至少达到此前20根均量1.5倍须在同一根收盘K线同时满足。',
      spec: spec(direction, [{ type: long ? 'breakout_high' : 'breakdown_low', lookback: 20 }, { type: 'volume_expansion', period: 20, multiplier: 1.5 }],
        [{ type: long ? 'cross_below_ma' : 'cross_above_ma', period: 20, average: 'ema' }], '区间突破与放量双条件入场，收盘反穿EMA20离场。', 2, 5, 48) };
  }),
  ...(['long', 'short'] as const).map(direction => {
    const long = direction === 'long';
    return { id: `trend-reentry-${direction}`, name: `顺势${long ? '站回均线做多' : '跌回均线做空'}`, category: '趋势' as const,
      description: `${long ? 'EMA20高于EMA50且收盘上穿EMA20' : 'EMA20低于EMA50且收盘下穿EMA20'}时入场，反向穿越EMA20离场。`,
      spec: spec(direction, [{ type: long ? 'ma_above_ma' : 'ma_below_ma', leftAverage: 'ema', leftPeriod: 20, rightAverage: 'ema', rightPeriod: 50 },
        { type: long ? 'cross_above_ma' : 'cross_below_ma', period: 20, average: 'ema' }],
        [{ type: long ? 'cross_below_ma' : 'cross_above_ma', period: 20, average: 'ema' }], '均线排列作为过滤条件，价格重新穿越EMA20作为入场触发。') };
  }),
];
