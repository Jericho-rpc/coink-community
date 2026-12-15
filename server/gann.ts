import { createHash } from 'node:crypto';
import type { MarketData } from '../shared/types.ts';
import type { ChartPoint, ChartStructure, GannGeometry } from '../shared/chart.ts';
import { defaultGannConfig, gannConfigSchema, gannRatios, type GannConfig } from '../shared/gann.ts';
import { closedContinuousBars, findPivots, intervalSeconds } from './market-geometry.ts';
import type { PatternResult } from './pattern-analysis.ts';
import { gannBoxPatterns } from './gann-box.ts';
import { squareNinePatterns, timeCyclePatterns } from './gann-reference.ts';
import { nextCandleTime } from '../shared/market-intervals.ts';

// Concept reference, not copied code or a claim of matching a private scanner:
// https://www.tradingview.com/support/solutions/43000518151-gann-fan-drawing-tool/
export const gannConvention = '江恩扇形采用价格:时间比例；2×1表示每根K线变动2个价格单位，1×2表示每2根变动1个价格单位。时间单位为当前周期一根K线，价格为算术价格。左右各2根已收盘K线确认拐点，排除同根高低双拐点；自动选择最近确认拐点，也可指定最近确认高点或低点。自动价格单位取当前锚点与前一个同类确认拐点的绝对价差除以间隔根数，在锚点确认时冻结；手动单位由用户明确填写。';
const limitations = [
  '扇形为已定义单位下的数学参考，不因价格在线上方或下方自动给出多空、突破或反转信号；9条线来自同一锚点，不是9份独立证据。',
  '图表缩放会改变屏幕角度；1×1只有在价格与时间屏幕单位相等时才呈45°，不能把视觉角度当成分析依据。对数坐标按算术价格公式投影为曲线。',
  '自动标定是公开同类拐点价差/时间方法的本地约定，不存在适用于所有币种与周期的唯一价格单位；更改单位或锚点会改变结果。另有江恩箱、九方图固定锚点价位及时间计数；均不自动确认未来转折。',
];
const fmt = (n: number) => n.toLocaleString('en-US', { maximumSignificantDigits: 10 });
const empty = (reason: string): PatternResult => ({ structures: [], score: 0, evidence: [reason], limitations: [...limitations] });

export function gannPatterns(market: MarketData, config: GannConfig = defaultGannConfig): PatternResult {
  const parsed = gannConfigSchema.safeParse(config);
  if (!parsed.success) return empty(`江恩参数无效：${parsed.error.issues[0]?.message ?? '请检查坐标与单位'}；未生成图形。`);
  config = parsed.data;
  if (config.tools.length > 1) {
    const results = config.tools.map(tool => gannPatterns(market, { ...config, tools: [tool] }));
    return { structures: results.flatMap(r => r.structures), score: 0, evidence: results.flatMap(r => r.evidence), limitations: [...new Set(results.flatMap(r => r.limitations))] };
  }
  if (config.tools[0] === 'box') return gannBoxPatterns(market, config);
  if (config.tools[0] === 'square-nine') return squareNinePatterns(market, config);
  if (config.tools[0] === 'time-cycles') return timeCyclePatterns(market, config);
  if (market.interval === '1M') return empty('自然月长度不固定，当前江恩扇形采用固定秒价格/时间投影，暂不支持月线；请选择周线或更短周期，或使用九方图。未以30天代替自然月。');
  const bars = closedContinuousBars(market), step = intervalSeconds[market.interval];
  if (bars.length < 50) return empty('最近连续已收盘K线不足50根，未生成江恩扇形。');
  const pivots = findPivots(bars), count = new Map<number, number>();
  for (const pivot of pivots) count.set(pivot.index, (count.get(pivot.index) ?? 0) + 1);
  const turns = pivots.filter(p => count.get(p.index) === 1);
  const anchor = turns.filter(p => config.anchor === 'auto' || p.kind === config.anchor).at(-1);
  if (!anchor) return empty('当前连续已收盘样本没有所选类型的明确确认拐点，未猜测江恩锚点。');
  if (bars.length - 1 - anchor.index > 120) return empty('最近所选确认拐点距今超过120根，锚点已过本地展示窗口；未继续延伸旧扇形。');
  const after = bars.slice(anchor.index + 3);
  if (after.some(c => anchor.kind === 'low' ? c.low <= anchor.price : c.high >= anchor.price)) return empty(`所选${anchor.kind === 'low' ? '低' : '高'}点 ${fmt(anchor.price)} 在确认后已被再次触及或越过，本地锚点失效；未沿用旧扇形。`);
  const prior = turns.filter(p => p.kind === anchor.kind && p.index < anchor.index).at(-1);
  const point = (p: typeof anchor): ChartPoint => ({ time: bars[p.index].time, price: p.price });
  let priceUnit = config.priceUnit ?? 0;
  let calibration: [ChartPoint, ChartPoint] | undefined;
  if (config.unitMode === 'swing') {
    if (!prior || Math.abs(anchor.price - prior.price) <= Math.max(anchor.price, prior.price) * 1e-10) return empty('当前锚点没有可用的前一个同类拐点价差，无法自动标定价格单位；可填写手动USDT/根单位，不用任意常数补线。');
    priceUnit = Math.abs(anchor.price - prior.price) / (anchor.index - prior.index);
    calibration = [point(prior), point(anchor)];
  }
  if (!Number.isFinite(priceUnit) || priceUnit <= 0) return empty('价格单位不可计算，未生成江恩扇形。');
  const origin = point(anchor), observedAt = nextCandleTime(bars[anchor.index + 2].time, market.interval);
  const sign = anchor.kind === 'low' ? 1 : -1;
  const endTime = bars.at(-1)!.time + 20 * step;
  const invalidation = `锚点确认后任何已收盘K线的${anchor.kind === 'low' ? '最低价≤' : '最高价≥'}${fmt(anchor.price)}则撤下本地扇形；锚点超过120根、连续样本断裂或单位/参数改变后重新计算。穿越某条比例线不自动证明反转。`;
  const unitDescription = calibration ? `自动单位=|${fmt(calibration[1].price)}−${fmt(calibration[0].price)}|/${anchor.index - prior!.index}=${fmt(priceUnit)} USDT/根；仅用锚点确认前已知的两个同类拐点` : `用户手动价格单位=${fmt(priceUnit)} USDT/根；不宣称由行情验证`;
  const structures = gannRatios.flatMap<ChartStructure>(([price, time]) => {
    const slope = sign * priceUnit * price / time;
    // Keep the mathematical reference in the positive-price domain. This is
    // clipping, never a claimed observed price or a forecast target.
    const duration = sign < 0 ? Math.min((endTime - origin.time) / step, (origin.price - origin.price * 1e-4) / -slope) : (endTime - origin.time) / step;
    const timeEnd = origin.time + duration * step;
    const priceEnd = origin.price + slope * (timeEnd - origin.time) / step;
    if (!(timeEnd > origin.time) || !Number.isFinite(priceEnd) || priceEnd <= 0) return [];
    const end = { time: timeEnd, price: priceEnd };
    const gann: GannGeometry = { kind: 'fan', anchor: origin, anchorKind: anchor.kind, observedAt, unitMode: config.unitMode, priceUnit, secondsPerBar: step, calibration, ratio: { price, time }, priceSpace: 'arithmetic' };
    const id = createHash('sha256').update(JSON.stringify([market.symbol, market.interval, market.source, origin, config.unitMode, priceUnit, calibration, price, time])).digest('hex').slice(0, 18);
    const factors = [unitDescription, `算术价格P(t)=${fmt(origin.price)}${sign > 0 ? '+' : '−'}${fmt(Math.abs(slope))}×(t−${origin.time})/${step}；比例为价格:时间=${price}:${time}`, `确认时刻为${new Date(observedAt * 1000).toISOString()}；末端仅为向快照末根后20根延伸的数学坐标，非实际成交或价格预测，下降线在正价格域截断`];
    return [{ id, kind: 'gann-fan', label: `江恩 ${price}×${time} ${sign > 0 ? '↑' : '↓'}`, type: 'trend', points: [origin, end], color: price === time ? '#a26cad' : price > time ? '#d19a42' : '#528eb4', status: 'tentative', score: 0, confirmedAt: observedAt,
      evidenceIds: [0, 1].map(i => `structure:${id}:${i}`), explanation: factors.join('；'), basis: { method: '江恩理论', convention: gannConvention, factors, invalidation }, gann }];
  });
  if (structures.length !== gannRatios.length) return empty('价格单位相对锚点过大，正价格域内的端点超出时间数值精度；请调小手动单位，未补造退化图形。');
  return { structures, score: 0, evidence: [`以最近确认${anchor.kind === 'low' ? '低' : '高'}点 ${fmt(anchor.price)} 为${sign > 0 ? '上升' : '下降'}扇形锚点，时间单位为 ${market.interval} 一根K线；9条比例线共用同一冻结单位。`, unitDescription, '1×1表示每根变动一个价格单位；只展示数学参考，不由相对线位自动生成方向倾向。', gannConvention], limitations: [...limitations] };
}
