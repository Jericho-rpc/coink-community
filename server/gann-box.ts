import { createHash } from 'node:crypto';
import type { MarketData } from '../shared/types.ts';
import type { ChartPoint, ChartStructure, GannBoxGeometry } from '../shared/chart.ts';
import type { GannConfig } from '../shared/gann.ts';
import { closedContinuousBars, findPivots, intervalSeconds } from './market-geometry.ts';
import type { PatternResult } from './pattern-analysis.ts';
import { nextCandleTime } from '../shared/market-intervals.ts';

// Geometry reference: https://www.tradingview.com/support/solutions/43000518152-gann-box-drawing-tool/
export const gannBoxConvention = '江恩箱把两个坐标之间的算术价格差与K线时间差分别等分，比例从起点0到终点1；本地支持2、4、8等分和两条主对角线。自动范围取最近所选确认拐点及其前一个反向确认拐点，左右各两根已收盘K线确认，排除同根双拐点，并要求两端覆盖区间全部价格极值；这是本地摆动选择规则，不代表唯一的重大转折点。手动价格为用户参考坐标，时间须对应当前连续样本的已收盘K线。';
const limitations = [
  '江恩箱仅为所选范围的比例网格；时间分割位置不是已确认的转折时间，价格等分线不自动成为有效支撑阻力，不据此生成多空或交易信号。',
  '等分采用算术价格；对数图上价格格距不等，主对角线按算术价格公式投影为曲线。缩放不会改变价格与时间数值，也不保证屏幕呈正方形或45°。',
  '当前箱体覆盖历史选定范围，不向未来复制周期或预测转折；自动摆动或参数改变后重新计算，保存的旧分析保持原范围。九方图价位与时间计数由独立工具提供，均不确认未来转折。',
];
const fmt = (value: number) => value.toLocaleString('en-US', { maximumSignificantDigits: 10 });
const empty = (reason: string): PatternResult => ({ structures: [], score: 0, evidence: [reason], limitations: [...limitations] });

export function gannBoxPatterns(market: MarketData, config: GannConfig): PatternResult {
  if (market.interval === '1M') return empty('自然月长度不固定，当前江恩箱按固定秒口径划分根数，暂不支持月线；请选择周线或更短周期。未以30天代替自然月。');
  const bars = closedContinuousBars(market), step = intervalSeconds[market.interval];
  if (bars.length < 2) return empty('连续已收盘K线不足两根，不能确定江恩箱的时间范围。');
  const { box } = config;
  let anchors: [ChartPoint, ChartPoint], observedAt: number;
  let anchorKinds: GannBoxGeometry['anchorKinds'];
  if (box.anchorMode === 'manual') {
    if (!box.first || !box.second || box.second.time <= box.first.time || box.second.price === box.first.price) return empty('江恩箱手动坐标不完整或退化，未补造坐标。');
    const first = bars.find(c => c.time === box.first!.time), second = bars.find(c => c.time === box.second!.time);
    if (!first || !second) return empty('江恩箱手动时间须对应当前连续样本的已收盘K线起始时间（UTC），不能引用未收盘、缺失或范围外的K线。');
    anchors = [{ ...box.first }, { ...box.second }];
    observedAt = nextCandleTime(second.time, market.interval);
  } else {
    const counts = new Map<number, number>(), pivots = findPivots(bars);
    for (const pivot of pivots) counts.set(pivot.index, (counts.get(pivot.index) ?? 0) + 1);
    const turns = pivots.filter(p => counts.get(p.index) === 1);
    const last = turns.filter(p => config.anchor === 'auto' || p.kind === config.anchor).at(-1);
    const first = last && turns.filter(p => p.index < last.index && p.kind !== last.kind).at(-1);
    if (!first || !last) return empty('当前连续样本缺少所选类型的确认拐点与前一个反向确认拐点，未用区间最高最低或同向点猜测江恩箱。');
    if (bars.length - 1 - last.index > 120) return empty('所选江恩箱终点距今超过120根，超出本地自动展示窗口；可用手动坐标明确选择历史范围。');
    const low = Math.min(first.price, last.price), high = Math.max(first.price, last.price);
    if (!(high > low) || (first.kind === 'low' ? first.price >= last.price : first.price <= last.price)
      || bars.slice(first.index, last.index + 1).some(c => c.low < low || c.high > high)) return empty('最近反向拐点对未覆盖其间的实际高低点，不符合本地江恩箱摆动条件，未替换为其他范围。');
    anchors = [first, last].map(p => ({ time: bars[p.index].time, price: p.price })) as [ChartPoint, ChartPoint];
    anchorKinds = first.kind === 'low' ? ['low', 'high'] : ['high', 'low'];
    observedAt = nextCandleTime(bars[last.index + 2].time, market.interval);
  }
  const [first, second] = anchors, count = (second.time - first.time) / step;
  const fractions = Array.from({ length: box.partitions + 1 }, (_, i) => i / box.partitions);
  const geometry: GannBoxGeometry = {
    kind: 'box', anchors, anchorSource: box.anchorMode === 'manual' ? 'user' : 'confirmed-swings', anchorKinds,
    observedAt, secondsPerBar: step, partitions: box.partitions, diagonals: box.diagonals, priceSpace: 'arithmetic', bars: count,
    priceLevels: fractions.map(fraction => ({ fraction, price: first.price + (second.price - first.price) * fraction })),
    timeLevels: fractions.map(fraction => ({ fraction, time: first.time + (second.time - first.time) * fraction })),
  };
  const id = createHash('sha256').update(JSON.stringify([market.symbol, market.interval, market.source, geometry])).digest('hex').slice(0, 18);
  const factors = [
    `${geometry.anchorSource === 'user' ? '用户指定参考坐标，价格不冒称实际成交或确认拐点' : '已确认的反向摆动端点，两端覆盖其间全部高低点'}：${fmt(first.price)} → ${fmt(second.price)}，时间间隔${count}根${market.interval}K线`,
    `${box.partitions}等分：价格P(r)=${fmt(first.price)}+(${fmt(second.price)}−${fmt(first.price)})×r；时间T(r)=${first.time}+(${second.time}−${first.time})×r；r从0到1`,
    `两条主对角线${box.diagonals ? '显示' : '关闭'}；对数坐标保留算术价格公式，不能连接屏幕端点冒充算术直线`,
    `${geometry.anchorSource === 'user' ? '第二个坐标所在K线收盘' : '终点右侧两根K线收盘'}后范围才完整可观测：${new Date(observedAt * 1000).toISOString()}；${geometry.anchorSource === 'user' ? '手动坐标实际设置时间未知，不回填为历史可交易信号' : '不能把端点时间回填为当时已确认'}`,
  ];
  const structure: ChartStructure = {
    id, kind: 'gann-box', label: `江恩箱 · ${box.partitions}等分 ${second.price > first.price ? '↑' : '↓'}`, type: 'rectangle', points: anchors,
    color: '#a26cad', status: 'tentative', score: 0, confirmedAt: observedAt, pointLabels: ['起', '终'], evidenceIds: [0, 1].map(i => `structure:${id}:${i}`), explanation: factors.join('；'),
    basis: { method: '江恩理论', convention: gannBoxConvention, factors, invalidation: '这是保留所选历史范围的比例参考，后续价格越界不会改写原网格；新分析选择不同锚点或等分参数时重算。时间格线不代表预测事件，越线不确认突破或反转。' }, gannBox: geometry,
  };
  return { structures: [structure], score: 0, evidence: [...factors, gannBoxConvention], limitations: [...limitations] };
}
