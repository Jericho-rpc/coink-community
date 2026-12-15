import type { Candle } from './types.ts';
import { computeIndicators } from './indicators.ts';
type IndicatorPoint = { time: number; value: number };
export type SubIndicatorName = 'none' | 'RSI' | 'MACD' | 'ATR' | 'VWAP' | 'KDJ' | 'STOCH' | 'CCI' | 'ADX';
export type SubIndicatorData = {
  label: string; value: number | undefined;
  lines: { name: string; color: string; data: IndicatorPoint[] }[];
  histogram: (IndicatorPoint & { color: string })[] | null;
  levels: number[];
};
export const SUB_INDICATOR_DEFINITIONS = {
  VOLUME: { period: '每根 K 线', formula: '显示该根的基础币成交量，不是成交额。', initial: '直接使用已知成交量；真实 0 保留，缺失或非法量显示未知。', warmup: '无需预热；只显示已有记录。' },
  RSI: { period: '14', formula: 'RSI = 100 − 100/(1 + 平均上涨/平均下跌)。', initial: '首 14 次收盘价变化取涨跌算术均值，随后按 Wilder 1/14 平滑；全平为 50，只有涨幅为 100。', warmup: '至少 15 根 K 线，首值在第 15 根。' },
  MACD: { period: '12 / 26 / 9', formula: '按收盘价计算 EMA；DIF = EMA12 − EMA26；DEA = DIF 的 EMA9；HIST = DIF − DEA（不乘 2）。', initial: '每条 EMA 用其首个完整周期的算术均值播种，再按 2/(周期+1) 更新；DEA 从首个有效 DIF 开始播种。', warmup: 'DIF 至少 26 根；DEA、HIST 至少 34 根，分别预热，不把未计算值补成 0。' },
  ATR: { period: '14', formula: 'TR = max(高−低, |高−前收|, |低−前收|)；ATR 是 TR 的 Wilder 平滑。', initial: '窗口首根没有前收，以高−低作 TR；首 14 个 TR 取均值，随后 (前 ATR×13 + 当前 TR)/14。', warmup: '至少 14 根，首值在第 14 根；为报价币绝对波动幅度。' },
  VWAP: { period: '当前已载入窗口累计', formula: 'Σ[(高+低+收)/3 × 基础币量] / Σ基础币量。', initial: '从已载入首根累计，不按交易日或 UTC 零点重置；不代表交易所逐笔 VWAP。', warmup: '首个正成交量累计点起可用；全零量无定义；窗口任一量缺失/非法时整窗不可计算。' },
  KDJ: { period: '9 / 3 / 3', formula: 'RSV = (收−9根最低)/(9根最高−9根最低)×100；K=(2×前K+RSV)/3，D=(2×前D+K)/3，J=3K−2D。', initial: 'K、D 初值均为 50；9 根高低相等时 RSV=50。J 可超出 0–100，不截断。', warmup: '至少 9 根，首个 K/D/J 在第 9 根。' },
  STOCH: { period: '14 / 3 / 3', formula: 'RSV = (收−14根最低)/(14根最高−14根最低)×100；RSV 的 3 点简单平均为 %K，%K 的 3 点简单平均为 %D。', initial: '每层使用完整窗口简单平均；14 根高低相等时 RSV=50。', warmup: '%K 至少 16 根，%D 至少 18 根，分别预热。' },
  CCI: { period: '20', formula: 'TP=(高+低+收)/3；CCI=(TP−20根TP均值)/(0.015×平均绝对偏差)。', initial: '平均绝对偏差基于同一 20 根窗口；偏差为 0 时 CCI=0。', warmup: '至少 20 根，首值在第 20 根；±100 仅为参考线。' },
  ADX: { period: '14', formula: '仅较大的正向高点变化或负向低点变化计入 ±DM；±DI=100×平滑DM/平滑TR，DX=100×|+DI−−DI|/(+DI+−DI)。', initial: '首 14 次完整变化累加 TR/DM，随后用 Wilder 平滑；首 14 个 DX 均值作为 ADX，之后 (前ADX×13+DX)/14。零分母为 0。', warmup: '±DI 至少 15 根，ADX 至少 28 根；25 仅为参考线，不代表交易信号。' },
} as const;

export function calculateSubIndicator(candles: Candle[], indicator: SubIndicatorName, dark = false): SubIndicatorData {
  const line = (name: string, color: string, data: IndicatorPoint[]) => ({ name, color, data: data.filter(point => Number.isFinite(point.value)) });
  const make = (label: string, lines: SubIndicatorData['lines'], levels: number[] = [], histogram: SubIndicatorData['histogram'] = null): SubIndicatorData => ({ label, lines, levels, histogram, value: lines[0]?.data.at(-1)?.value });
  if (['RSI','MACD','ATR','VWAP'].includes(indicator)) {
    const { series } = computeIndicators(candles);
    if (indicator === 'RSI') return make('RSI (14)', [line('RSI', dark ? '#9ba6f1' : '#6d78d8', series.rsi)], [30,70]);
    if (indicator === 'ATR') return make('ATR (14)', [line('ATR', '#d9a443', series.atr)]);
    if (indicator === 'VWAP') return make('VWAP · 当前数据窗口', [line('VWAP', '#32a9b8', series.vwap)]);
    return make('MACD (12, 26, 9)', [line('DIF','#25aebb',series.macd),line('DEA','#d9a443',series.macdSignal)], [0], series.macdHistogram.filter(point => Number.isFinite(point.value)).map(point => ({ ...point, color: point.value >= 0 ? '#18ae8680' : '#ec667480' })));
  }
  if (indicator === 'KDJ') {
    const values = calculateKDJ(candles);
    return make('KDJ (9, 3, 3)', [line('K','#25aebb',values.map(p=>({time:p.time,value:p.k}))),line('D','#d9a443',values.map(p=>({time:p.time,value:p.d}))),line('J','#b889d6',values.map(p=>({time:p.time,value:p.j})))], [20,80]);
  }
  if (indicator === 'STOCH') { const values = calculateStochastic(candles); return make('STOCH (14, 3, 3)',[line('%K','#25aebb',values.k),line('%D','#d9a443',values.d)], [20,80]); }
  if (indicator === 'CCI') return make('CCI (20)',[line('CCI','#b889d6',calculateCCI(candles))],[-100,100]);
  if (indicator === 'ADX') { const values = calculateADX(candles); return make('ADX (14)',[line('ADX','#b889d6',values.adx),line('+DI','#18ae86',values.plusDI),line('−DI','#ec6674',values.minusDI)],[25]); }
  return make('',[]);
}
function stochasticRange(candles: Candle[], length: number): IndicatorPoint[] {
  return candles.flatMap((candle, i) => {
    if (i < length - 1) return [];
    const window = candles.slice(i - length + 1, i + 1);
    const high = Math.max(...window.map(item => item.high));
    const low = Math.min(...window.map(item => item.low));
    return [{ time: candle.time, value: high === low ? 50 : (candle.close - low) / (high - low) * 100 }];
  });
}

function smoothAverage(points: IndicatorPoint[], length: number): IndicatorPoint[] {
  let sum = 0;
  return points.flatMap((point, i) => {
    sum += point.value;
    if (i >= length) sum -= points[i - length].value;
    return i < length - 1 ? [] : [{ time: point.time, value: sum / length }];
  });
}

export function calculateKDJ(candles: Candle[]) {
  let k = 50, d = 50;
  return stochasticRange(candles, 9).map(point => {
    k = (2 * k + point.value) / 3;
    d = (2 * d + k) / 3;
    return { time: point.time, k, d, j: 3 * k - 2 * d };
  });
}

export function calculateStochastic(candles: Candle[]) {
  const k = smoothAverage(stochasticRange(candles, 14), 3);
  return { k, d: smoothAverage(k, 3) };
}

export function calculateCCI(candles: Candle[], length = 20): IndicatorPoint[] {
  const typicalPrices = candles.map(candle => (candle.high + candle.low + candle.close) / 3);
  return candles.flatMap((candle, i) => {
    if (i < length - 1) return [];
    const window = typicalPrices.slice(i - length + 1, i + 1);
    const average = window.reduce((total, value) => total + value, 0) / length;
    const deviation = window.reduce((total, value) => total + Math.abs(value - average), 0) / length;
    return [{ time: candle.time, value: deviation === 0 ? 0 : (typicalPrices[i] - average) / (0.015 * deviation) }];
  });
}

export function calculateADX(candles: Candle[], length = 14) {
  const adx: IndicatorPoint[] = [], plusDI: IndicatorPoint[] = [], minusDI: IndicatorPoint[] = [];
  let trueRange = 0, plusMovement = 0, minusMovement = 0, dxSum = 0, previousADX = 0;
  for (let i = 1; i < candles.length; i++) {
    const candle = candles[i], previous = candles[i - 1];
    const up = candle.high - previous.high, down = previous.low - candle.low;
    const tr = Math.max(candle.high - candle.low, Math.abs(candle.high - previous.close), Math.abs(candle.low - previous.close));
    const plus = up > down && up > 0 ? up : 0;
    const minus = down > up && down > 0 ? down : 0;
    // Seed Wilder's sums with the first 14 complete price changes.
    trueRange = i <= length ? trueRange + tr : trueRange - trueRange / length + tr;
    plusMovement = i <= length ? plusMovement + plus : plusMovement - plusMovement / length + plus;
    minusMovement = i <= length ? minusMovement + minus : minusMovement - minusMovement / length + minus;
    if (i < length) continue;
    const positive = trueRange === 0 ? 0 : 100 * plusMovement / trueRange;
    const negative = trueRange === 0 ? 0 : 100 * minusMovement / trueRange;
    const dx = positive + negative === 0 ? 0 : 100 * Math.abs(positive - negative) / (positive + negative);
    const time = candle.time;
    plusDI.push({ time, value: positive });
    minusDI.push({ time, value: negative });
    if (i < 2 * length) dxSum += dx;
    if (i < 2 * length - 1) continue;
    previousADX = i === 2 * length - 1 ? dxSum / length : (previousADX * (length - 1) + dx) / length;
    adx.push({ time, value: previousADX });
  }
  return { adx, plusDI, minusDI };
}

