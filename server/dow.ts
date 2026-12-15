import { createHash } from 'node:crypto';
import type { MarketData } from '../shared/types.ts';
import type { ChartStructure } from '../shared/chart.ts';
import { nextCandleTime } from '../shared/market-intervals.ts';
import { formatPrice } from '../shared/price-format.ts';
import { closedContinuousBars, findPivots } from './market-geometry.ts';

/** A local price-structure observation, not confirmation of all Dow tenets. */
export function dowStructures(market: Pick<MarketData, 'symbol' | 'interval' | 'candles' | 'updatedAt'>) {
  const bars = closedContinuousBars(market), width = 2;
  const pivots = findPivots(bars, width);
  const highs = pivots.filter(pivot => pivot.kind === 'high').slice(-2);
  const lows = pivots.filter(pivot => pivot.kind === 'low').slice(-2);
  const relation = (points: typeof highs) => points.length < 2 ? undefined : Math.sign(points[1].price - points[0].price);
  const high = relation(highs), low = relation(lows);
  const score = high === 1 && low === 1 ? 1 : high === -1 && low === -1 ? -1 : 0;
  const sideText = (side: '高' | '低', points: typeof highs) => points.length < 2
    ? `确认${side}点仅${points.length}个，不足两个，无法连接或比较`
    : `最近两个确认${side}点 ${formatPrice(points[0].price)} → ${formatPrice(points[1].price)}，${relation(points) === 1 ? '抬升' : relation(points) === -1 ? '降低' : '持平'}`;
  const summary = `道氏结构观察：${sideText('高', highs)}；${sideText('低', lows)}。${high === undefined || low === undefined
    ? '两侧证据不足，趋势状态未知。'
    : score === 1 ? '高低点同步抬升，当前局部价格结构向上。'
      : score === -1 ? '高低点同步降低，当前局部价格结构向下。'
        : '高低点未同步抬升或降低，当前局部结构方向不明确。'}这只描述所选周期的局部拐点，不确认主要趋势、趋势反转或指数相互验证。`;
  const structures: ChartStructure[] = [];
  for (const [side, turns] of [['高', highs], ['低', lows]] as const) {
    if (turns.length < 2) continue;
    const points = turns.map(pivot => ({ time: bars[pivot.index].time, price: pivot.price }));
    const confirmedAt = nextCandleTime(bars[turns[1].index + width].time, market.interval);
    const id = createHash('sha256').update(JSON.stringify(['dow-pivot-v1', market.symbol, market.interval, side, points])).digest('hex').slice(0, 18);
    const explanation = `连接最近两个左右各${width}根连续已收盘K线确认的${side}点；只连接真实端点，不向右延伸。确认仅指拐点可观测，不代表趋势或反转已确认。`;
    structures.push({ id, kind: 'swing', label: `道氏确认${side}点连接`, type: 'trend', points,
      color: side === '高' ? '#dc5264' : '#168463', status: 'confirmed', score: 0, confirmedAt,
      pointLabels: [`前一确认${side}点`, `最近确认${side}点`], evidenceIds: points.map((_, n) => `structure:${id}:${n}`), explanation,
      basis: { method: '道氏理论', convention: '左右各2根连续已收盘K线的严格局部极值；相等极值不确认。', factors: [explanation, summary], invalidation: '新确认同侧拐点出现时改用最新两个端点；这是一段历史连接，不是自动延伸的有效支撑阻力。' } });
  }
  return { structures, summary, score };
}
