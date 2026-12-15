import { nextCandleTime } from '../shared/market-intervals.ts';
import { atr } from './engine.ts';
import type { Candle, MarketData } from '../shared/types.ts';
import type { ChartStructure, StructureKind } from '../shared/chart.ts';
import { formatPrice } from '../shared/price-format.ts';

const clamp = (n: number, max: number) => Math.max(0, Math.min(max, n));
const family = (kind: StructureKind) => ['support', 'resistance', 'trend', 'swing'].includes(kind) ? 'pivot' : kind === 'fvg' ? 'imbalance' : 'break';
export const kindNames: Record<StructureKind, string> = { 'price-action': '裸K几何形态', 'gann-square-nine': '九方图固定锚点价位', 'gann-time-cycles': '江恩时间计数', support: '支撑', resistance: '阻力', trend: '趋势线', fvg: 'FVG', 'order-block': '订单块候选', 'structure-break': '初始收盘突破', bos: 'BOS局部同向突破', choch: 'CHoCH局部转向候选', 'liquidity-sweep': '影线扫回候选', swing: '波段', 'chan-fractal': '缠论分型', 'chan-stroke': '缠论笔', 'chan-segment': '缠论线段', 'chan-center': '缠论中枢', 'chan-candle-center': '缠论K线最低级别中枢', 'chan-movement': '缠论递归走势候选', 'chan-excursion': '缠论中枢离开与首次回试', harmonic: '谐波比例候选', 'double-top': '双顶结构', 'double-bottom': '双底结构', 'triple-top': '三重顶价格结构', 'triple-bottom': '三重底价格结构', 'head-shoulders-top': '头肩顶价格结构', 'head-shoulders-bottom': '头肩底价格结构', 'triangle-ascending': '上升三角价格结构', 'triangle-descending': '下降三角价格结构', 'triangle-symmetrical': '对称三角价格结构', 'wedge-rising': '上升楔形价格结构', 'wedge-falling': '下降楔形价格结构', 'flag-bullish': '看涨旗形价格结构', 'flag-bearish': '看跌旗形价格结构', 'pennant-bullish': '看涨三角旗价格结构', 'pennant-bearish': '看跌三角旗价格结构', 'elliott-impulse': '1–5外层候选', 'elliott-correction': 'ABC外层候选', 'elliott-zigzag': '一级5-3-5锯齿候选', 'elliott-flat': '平台外层候选', 'elliott-triangle': '三角调整外层候选', 'elliott-diagonal': '对角线一级细分候选', 'elliott-multiple-zigzag': '双重/三重简单锯齿候选', 'elliott-zigzag-part': '多重锯齿组成候选', 'elliott-subdivision': '一级子浪候选', 'wyckoff-range': '威科夫价格区间', 'wyckoff-spring': 'Spring扫回', 'wyckoff-upthrust': 'Upthrust扫回', 'wyckoff-test': '威科夫缩量测试', 'wyckoff-sos': 'SOS突破量价候选', 'wyckoff-sow': 'SOW突破量价候选', 'wyckoff-lps': 'LPS突破后回测', 'wyckoff-lpsy': 'LPSY突破后回测', 'smt-bullish': '看涨SMT背离', 'smt-bearish': '看跌SMT背离', 'smt-followthrough': 'SMT收盘跟随门槛', 'gann-fan': '江恩比例扇形', 'gann-box': '江恩价格时间等分箱', 'rectangle-range': '矩形整理价格区间', 'cup-handle': '杯柄价格候选', 'inverted-cup-handle': '倒杯柄价格候选', 'rounding-bottom': '圆弧底局部价格结构', 'rounding-top': '圆弧顶局部价格结构', 'broadening-range': '经典双侧扩散', 'broadening-right-ascending': '直角上升扩散', 'broadening-right-descending': '直角下降扩散', 'broadening-wedge-ascending': '上升扩散楔形', 'broadening-wedge-descending': '下降扩散楔形', 'diamond-top': '钻石顶几何', 'diamond-bottom': '钻石底几何', 'diamond-range': '钻石几何', 'method-pattern': '本流派形态' };
export const drawingMethod = {
  id: 'coink-evidence-v1' as const, name: 'Coink 证据画线 v1',
  description: '确认结构 → 独立回访 → 波动归一化 → 形态共位去重 → 少量绘制。评分是规则排序，不是胜率；未进行历史回测或收益验证。',
};

/** Episodes start only after bars have departed the band; adjacent candles are one visit. */
export function independentRetests(bars: Candle[], from: number, band: (i: number) => { low: number; high: number }, side: 1 | -1, volatility: number) {
  let armed = false, departed = 0, tests = 0, rejections = 0;
  for (let i = Math.max(0, from); i < bars.length; i++) {
    const c = bars[i], zone = band(i);
    const away = side === 1 ? c.low > zone.high + volatility * 0.6 : c.high < zone.low - volatility * 0.6;
    if (away) { if (++departed >= 3) armed = true; continue; }
    departed = 0;
    if (!armed || c.high < zone.low || c.low > zone.high) continue;
    armed = false; tests++;
    // The contact candle's intrabar ordering is unknown. Outcomes use subsequent closed bars only.
    for (let j = i + 1; j <= Math.min(i + 4, bars.length - 1); j++) {
      const next = bars[j], moving = band(j);
      const failure = side === 1 ? next.low < moving.low - volatility * 0.35 : next.high > moving.high + volatility * 0.35;
      const reaction = side === 1 ? next.high > moving.high + volatility * 0.75 : next.low < moving.low - volatility * 0.75;
      if (failure) break;
      if (reaction) { rejections++; break; }
    }
  }
  return { tests, rejections };
}

function geometry(s: ChartStructure, time: number) {
  const a = s.points[0], b = s.points.at(-1)!;
  if (s.type === 'rectangle') return { low: Math.min(a.price, b.price), high: Math.max(a.price, b.price) };
  const price = s.type === 'trend' && b.time !== a.time ? a.price + (b.price - a.price) * (time - a.time) / (b.time - a.time) : b.price;
  return { low: price, high: price };
}
function direction(s: ChartStructure, price: number): 1 | -1 {
  if (s.kind === 'support') return 1;
  if (s.kind === 'resistance') return -1;
  if (s.kind === 'trend') return /支撑/.test(s.label) ? 1 : -1;
  if (/看涨|↑/.test(s.label)) return 1;
  if (/看跌|↓/.test(s.label)) return -1;
  return geometry(s, s.points.at(-1)!.time).high < price ? 1 : -1;
}

/** An interpretable ranking of the current frozen snapshot, never a fitted prediction. */
export function assessStructures(market: MarketData, bars: Candle[], candidates: ChartStructure[]): ChartStructure[] {
  if (!bars.length) return [];
  const last = bars.at(-1)!;
  const volatility = Math.max(atr(bars).filter((n): n is number => n !== null).at(-1) ?? last.close * 0.005, last.close * 0.0001);
  const assessed = candidates.map(s => {
    const start = bars.findIndex(c => nextCandleTime(c.time, market.interval) >= s.confirmedAt), from = start < 0 ? bars.length : start + 1;
    const side = direction(s, last.close), zone = geometry(s, last.time);
    const historical = ['structure-break', 'bos', 'choch', 'liquidity-sweep', 'swing'].includes(s.kind);
    const band = (i: number) => { const b = geometry(s, bars[i].time); return s.type === 'rectangle' ? b : { low: b.low - volatility * 0.18, high: b.high + volatility * 0.18 }; };
    const { tests, rejections } = historical ? { tests: 0, rejections: 0 } : independentRetests(bars, from, band, side, volatility);
    let violations = 0, consecutive = 0, broken = false;
    if (!historical) for (let i = from; i < bars.length; i++) {
      const edge = band(i), crossed = side === 1 ? bars[i].close < edge.low : bars[i].close > edge.high;
      if (crossed) violations++;
      consecutive = crossed ? consecutive + 1 : 0;
      if (consecutive >= 3) broken = true;
    }
    if (broken && ['support', 'resistance', 'trend'].includes(s.kind)) return null;
    const ageBars = Math.max(0, bars.filter(bar => nextCandleTime(bar.time, market.interval) > s.confirmedAt).length);
    const distanceAtr = Math.max(0, zone.low - last.close, last.close - zone.high) / volatility;
    const confluenceKinds: StructureKind[] = [];
    const components = {
      geometry: s.status === 'tentative' ? 16 : s.kind === 'swing' ? 18 : 25,
      retests: clamp(tests * 4 + rejections * 5 - violations * 3, 25),
      recency: Math.round(20 / (1 + ageBars / 60)),
      proximity: Math.round(20 / (1 + distanceAtr / 3)),
      confluence: Math.min(10, confluenceKinds.length * 5),
    };
    const edge = side === 1 ? zone.low : zone.high;
    const invalidation = s.kind === 'fvg' ? `剩余缺口被完全回补至 ${formatPrice(edge)} 后移除；部分回补仅收缩区域。`
      : s.kind === 'order-block' ? `已收盘K线${side === 1 ? '低于' : '高于'}候选远端 ${formatPrice(edge)} 后移除。`
      : historical ? '记录已发生的确认结构；不将历史事件当作当前支撑或阻力保证。'
      : `连续 3 根已收盘K线越过${s.kind === 'trend' ? '随时间延伸的线' : '该价位'}及 0.18 ATR 容差后移除；影线触及不算收盘失效。`;
    const factors = [historical ? '已确认的历史结构记录，不对该事件计算回访反应' : `确认后 ${tests} 次独立回访，${rejections} 次观察到至少 0.75 ATR 反应`, `距现价 ${distanceAtr.toFixed(2)} ATR，确认后 ${ageBars} 根K线`,
      ...(violations ? [`确认后 ${violations} 根收盘越界，已扣分`] : [])];
    const score = Object.values(components).reduce((a, b) => a + b, 0);
    return { ...s, score, assessment: { method: drawingMethod.id, score, components, independentTests: tests, observedRejections: rejections, closeViolations: violations, ageBars, distanceAtr, confluenceKinds, invalidation, factors } };
  }).filter((s): s is NonNullable<typeof s> => s !== null);
  for (const s of assessed) {
    const zone = geometry(s, last.time), families = new Set([family(s.kind)]);
    if (s.kind !== 'swing') for (const other of assessed) {
      if (other.id === s.id || other.kind === 'swing' || families.has(family(other.kind)) || direction(other, last.close) !== direction(s, last.close)) continue;
      const neighbor = geometry(other, last.time);
      if (Math.max(0, neighbor.low - zone.high, zone.low - neighbor.high) <= volatility * 0.35) { s.assessment.confluenceKinds.push(other.kind); families.add(family(other.kind)); }
    }
    const kinds = s.assessment.confluenceKinds;
    s.assessment.components.confluence = Math.min(10, kinds.length * 5);
    s.score = s.assessment.score = Object.values(s.assessment.components).reduce((a, b) => a + b, 0);
    if (kinds.length) s.assessment.factors.push(`与 ${kinds.map(k=>kindNames[k]).join('、')} 共位；同源拐点/突破只计一组，非独立市场数据`);
  }
  assessed.sort((a, b) => b.score - a.score || a.id.localeCompare(b.id));
  // Near-identical trends from small/large pivots occupy one visual slot.
  return assessed.filter((s, i) => s.kind !== 'trend' || !assessed.slice(0, i).some(o => o.kind === 'trend' && direction(o, last.close) === direction(s, last.close)
    && Math.abs(geometry(o, last.time).low - geometry(s, last.time).low) < volatility * 0.35
    && Math.abs(geometry(o, bars[Math.max(0, bars.length - 21)].time).low - geometry(s, bars[Math.max(0, bars.length - 21)].time).low) < volatility * 0.5));
}

export function chooseStructures(structures: ChartStructure[], requested: StructureKind[], priorIds: string[] = [], priorityIds: string[] = []) {
  const maxDrawings = requested.length ? 10 : 6;
  const kinds: StructureKind[] = requested.length ? requested : ['support', 'resistance', 'trend', 'fvg', 'order-block', 'structure-break', 'bos', 'choch', 'liquidity-sweep'];
  const ranked = structures.filter(s => kinds.includes(s.kind)).sort((a, b) => (b.score + (priorIds.includes(b.id) ? 3 : 0)) - (a.score + (priorIds.includes(a.id) ? 3 : 0)) || a.id.localeCompare(b.id));
  const chosen: ChartStructure[] = [];
  // Give explicitly requested categories representation before filling extra slots.
  for (const kind of requested.length ? kinds : ['support', 'resistance'] as StructureKind[]) {
    const s = priorityIds.map(id => ranked.find(s => s.id === id && s.kind === kind)).find(Boolean) ?? ranked.find(s => s.kind === kind);
    if (s && chosen.length < maxDrawings) chosen.push(s);
  }
  for (const s of ranked) {
    if (chosen.length >= maxDrawings) break;
    if (chosen.some(o => o.id === s.id) || chosen.filter(o => o.kind === s.kind).length >= (s.kind === 'fvg' ? 3 : s.kind === 'swing' ? 1 : 2)) continue;
    chosen.push(s);
  }
  return { maxDrawings, structures: chosen };
}
