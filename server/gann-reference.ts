import { createHash } from 'node:crypto';
import type { MarketData } from '../shared/types.ts';
import type { ChartStructure, GannReferenceAnchor, GannSquareNineGeometry, GannTimeCyclesGeometry } from '../shared/chart.ts';
import type { GannConfig } from '../shared/gann.ts';
import { closedContinuousBars, findPivots, intervalSeconds } from './market-geometry.ts';
import type { PatternResult } from './pattern-analysis.ts';
import { nextCandleTime, shiftCandleTime } from '../shared/market-intervals.ts';

// Public mathematical references, independently implemented:
// https://www.sierrachart.com/index.php?ID=111&page=doc/StudiesReference.php
// https://www.optuma.com/kb/gann-and-astro/gann-tools/square-of-9-gann-fan/
// https://www.optuma.com/kb/gann-and-astro/gann-tools/gann-day-count/
export const squareNineConvention = '固定锚点平方根价位映射：参考价P、价格单位U>0，归一化N=P/U；角度θ的增量d=θ/180，上方价位U×(√N+d)²，下方价位仅在√N−d>0时取U×(√N−d)²。各角度独立从同一锚点计算，不逐行复利；不对负平方根再平方，不显示零或负交易价格。它是连续平方根映射，不是离散螺旋数表的逐格精确插值，也不是普通江恩扇形或江恩箱。';
export const timeCycleConvention = '固定起点时间计数：T=T0±周期长度×重复序号×每单位秒数。根数以当前周期连续K线间隔计，起点记0；小时为3600秒，日为UTC固定24小时，周为UTC固定7日，不按本地夏令时或交易所休市日历跳日。不同周期的相同时刻合并保留全部计数依据。未到达的时刻为计划参考；已到达不代表发生转折，早于自动拐点确认的时刻不可倒填为已知信号。';
const fmt = (n: number) => n.toLocaleString('en-US', { maximumSignificantDigits: 10 });
const empty = (message: string, convention: string): PatternResult => ({ structures: [], score: 0, evidence: [message], limitations: [convention] });

function reference(market: MarketData, config: GannConfig, manual: boolean, time?: number, price?: number): GannReferenceAnchor | undefined {
  const bars = closedContinuousBars(market);
  if (manual) {
    const bar = bars.find(c => c.time === time);
    if (!bar || price !== undefined && (!Number.isFinite(price) || price <= 0)) return;
    return { point: { time: bar.time, price: price ?? bar.close }, source: 'user', observedAt: nextCandleTime(bar.time, market.interval) };
  }
  const pivots = findPivots(bars), counts = new Map<number, number>();
  for (const p of pivots) counts.set(p.index, (counts.get(p.index) ?? 0) + 1);
  const p = pivots.filter(p => counts.get(p.index) === 1 && (config.anchor === 'auto' || config.anchor === p.kind)).at(-1);
  if (!p) return;
  return { point: { time: bars[p.index].time, price: p.price }, source: 'confirmed-swing', kind: p.kind, observedAt: nextCandleTime(bars[p.index + 2].time, market.interval) };
}
function structure(market: MarketData, kind: ChartStructure['kind'], geometry: GannSquareNineGeometry | GannTimeCyclesGeometry, label: string, convention: string, factors: string[]): ChartStructure {
  const id = createHash('sha256').update(JSON.stringify([market.symbol, market.interval, market.source, kind, geometry])).digest('hex').slice(0, 18);
  const anchor = geometry.anchor, start = kind === 'gann-square-nine' ? (geometry as GannSquareNineGeometry).fromTime : anchor.point.time;
  const end = kind === 'gann-square-nine' ? (geometry as GannSquareNineGeometry).toTime : shiftCandleTime(closedContinuousBars(market).at(-1)!.time, market.interval, 20);
  return { id, kind, label, type: 'path', points: [{ time: start, price: anchor.point.price }, { time: end, price: anchor.point.price }], color: '#a26cad', status: 'tentative', score: 0, confirmedAt: anchor.observedAt,
    evidenceIds: [0, 1].map(i => `structure:${id}:${i}`), explanation: factors.join('；'),
    basis: { method: '江恩理论', convention, factors, invalidation: '保存的参数和数学参考不因后续价格穿越而改写；改变锚点、单位或配置后重新计算。数值参考不确认支撑阻力、转折、概率或交易信号。' },
    ...(geometry.kind === 'square-nine' ? { gannSquareNine: geometry } : { gannTimeCycles: geometry }) };
}

export function squareNinePatterns(market: MarketData, config: GannConfig): PatternResult {
  const settings = config.squareNine, anchor = reference(market, config, settings.anchorMode === 'manual', settings.reference?.time, settings.reference?.price);
  if (!anchor) return empty('没有有效的九方图参考点。自动模式需左右各2根已收盘K线确认的明确拐点；手动时间必须位于当前连续已收盘样本，价格需为正数。', squareNineConvention);
  const normalizedPrice = anchor.point.price / settings.priceUnit, root = Math.sqrt(normalizedPrice);
  const levels = [...settings.angles].sort((a, b) => a - b).map(angle => {
    const rootIncrement = angle / 180, lowerRoot = root - rootIncrement;
    return { angle, rootIncrement, lower: lowerRoot > 0 ? settings.priceUnit * lowerRoot ** 2 : null, upper: settings.priceUnit * (root + rootIncrement) ** 2 };
  });
  if (!Number.isFinite(normalizedPrice) || levels.some(l => !Number.isFinite(l.upper) || l.upper <= anchor.point.price || l.lower !== null && (!Number.isFinite(l.lower) || l.lower <= 0 || l.lower >= anchor.point.price))) return empty('九方图参数超出有效数值精度，未补造重合或非有限价位。', squareNineConvention);
  if (settings.direction === 'below' && levels.every(level => level.lower === null)) return empty('所选下方角度的平方根均已到零或负值，当前单位下没有正价格域价位；未将负根平方折返为错误价位。', squareNineConvention);
  const geometry: GannSquareNineGeometry = { kind: 'square-nine', anchor, priceUnit: settings.priceUnit, normalizedPrice, direction: settings.direction,
    fromTime: anchor.observedAt, toTime: shiftCandleTime(closedContinuousBars(market).at(-1)!.time, market.interval, 20), levels };
  const factors = [`参考价${fmt(anchor.point.price)} USDT；每个数值单位U=${fmt(settings.priceUnit)} USDT，归一化P/U=${fmt(normalizedPrice)}`,
    `${anchor.source === 'user' ? '用户手动参考价格，不冒称成交价或市场拐点；时间只记录所在K线收盘，实际设定时刻未知' : '左右各2根已收盘K线确认的拐点，确认之前价位不可回填为已知信号'}；依据可观测时间${new Date(anchor.observedAt * 1000).toISOString()}`,
    `${levels.map(l => `${l.angle}°：下方${l.lower === null ? '超出正价格域' : fmt(l.lower)} / 上方${fmt(l.upper)}`).join('；')}；显示${settings.direction === 'both' ? '上下两侧' : settings.direction === 'above' ? '上方' : '下方'}`];
  return { structures: [structure(market, 'gann-square-nine', geometry, '九方图 · 固定锚点价位', squareNineConvention, factors)], score: 0, evidence: factors,
    limitations: ['价格单位会改变计算结果，换算报价后须保持相同U口径；角度是数字映射，不是屏幕斜率。', '这些价位没有成交量、波动率或交易成本验证，不是预测目标或已验证支撑阻力。', squareNineConvention] };
}

export function timeCyclePatterns(market: MarketData, config: GannConfig): PatternResult {
  if (market.interval === '1M' && config.timeCycles.unit === 'bars') return empty('自然月长度不固定，当前固定秒江恩时间计数暂不支持月线根数模式；可选择UTC小时、日或周单位。未以30天代替自然月。', timeCycleConvention);
  const settings = config.timeCycles, anchor = reference(market, config, settings.anchorMode === 'manual', settings.anchorTime ?? undefined);
  if (!anchor) return empty('没有有效的时间计数起点。自动模式需明确的已确认拐点；手动起点须对应当前连续样本的一根已收盘K线。', timeCycleConvention);
  const secondsPerUnit = settings.unit === 'bars' ? intervalSeconds[market.interval] : { hours: 3600, days: 86400, weeks: 604800 }[settings.unit];
  const events = new Map<number, GannTimeCyclesGeometry['events'][number]>();
  const signs = settings.direction === 'both' ? [-1, 1] : [settings.direction === 'forward' ? 1 : -1];
  for (const period of [...settings.periods].sort((a, b) => a - b)) for (let repeat = 1; repeat <= settings.repeats; repeat++) for (const sign of signs) {
    const offset = sign * period * repeat, time = anchor.point.time + offset * secondsPerUnit;
    if (!Number.isSafeInteger(time) || time <= 0 || time > 8.64e12) return empty('时间计数超出有效UTC时间范围，请缩短周期或重复次数；未截断或替换时间。', timeCycleConvention);
    const event = events.get(time) ?? { time, offset, counts: [] };
    event.counts.push({ period, repeat }); events.set(time, event);
  }
  const geometry: GannTimeCyclesGeometry = { kind: 'time-cycles', anchor, unit: settings.unit, secondsPerUnit, periods: [...settings.periods].sort((a, b) => a - b), repeats: settings.repeats, direction: settings.direction, checkedAt: market.updatedAt, events: [...events.values()].sort((a, b) => a.time - b.time) };
  const factors = [`起点记0：${new Date(anchor.point.time * 1000).toISOString()}；${anchor.source === 'user' ? '用户手动选择，实际设定时刻未知，价格只用于图表定位' : '已确认拐点，右侧两根已收盘K线后才可观测'}`,
    `每单位${secondsPerUnit}秒（${settings.unit}）；周期${geometry.periods.join('/')}，每周期${settings.repeats}次，${settings.direction === 'both' ? '双向' : settings.direction === 'forward' ? '向后' : '向前'}计数；重合时刻合并为${geometry.events.length}项并保留各自周期依据`,
    '未来日期是固定参数计算的观察时刻，不包含价格目标；到达某时刻不证明已发生转折。根数模式仅适用于当前连续加密货币K线间隔，不冒称休市交易日计数。'];
  return { structures: [structure(market, 'gann-time-cycles', geometry, '江恩时间计数 · 固定起点', timeCycleConvention, factors)], score: 0, evidence: factors, limitations: [timeCycleConvention, '相同计数来自同一锚点，不是独立信号；没有概率或市场预测验证。'] };
}
