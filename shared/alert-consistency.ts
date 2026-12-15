import type { AlertClause } from './types.ts';

/** Only reject conditions that cannot be true together in one monitor check. */
export function alertConsistencyIssue(clauses: readonly AlertClause[]): string | undefined {
  for (const [i, clause] of clauses.entries()) {
    if (clause.condition === 'rsi_above' && clause.value === 100
      || clause.condition === 'rsi_below' && clause.value === 0) {
      return `条件 ${i + 1} 无法触发：RSI 范围为 0–100，高于／低于不含等于。`;
    }
    for (let j = i + 1; j < clauses.length; j++) {
      const other = clauses[j];
      const conflict = (reason: string) => `条件 ${i + 1} 与条件 ${j + 1} 无法同时满足：${reason}`;
      const opposite = (up: string, down: string) => clause.condition === up && other.condition === down
        || clause.condition === down && other.condition === up;
      if (opposite('cross_above', 'cross_below')) return conflict('同一轮价格不能同时向上和向下穿越。');
      if (opposite('macd_cross_above', 'macd_cross_below')) return conflict('同一根收盘 K 线不能同时出现 MACD 金叉和死叉。');
      if (opposite('trendline_cross_above', 'trendline_cross_below') && clause.trendline && other.trendline) {
        const a = clause.trendline, b = other.trendline;
        if (a.start.time === b.start.time && a.start.price === b.start.price
          && a.end.time === b.end.time && a.end.price === b.end.price) return conflict('同一轮不能同时向上和向下穿越同一条趋势线。');
      }
      if (!Number.isFinite(clause.value) || !Number.isFinite(other.value)) continue;
      const priceLower = (c: AlertClause) => c.condition === 'above' || c.condition === 'cross_above';
      const priceUpper = (c: AlertClause) => c.condition === 'below' || c.condition === 'cross_below';
      const lower = priceLower(clause) && priceUpper(other) ? clause : priceLower(other) && priceUpper(clause) ? other : undefined;
      const upper = lower === clause ? other : lower === other ? clause : undefined;
      if (lower && upper && lower.value! >= upper.value!) {
        return conflict('价格上下限没有交集，高于／低于不含等于。');
      }
      if (opposite('rsi_above', 'rsi_below')) {
        const lowerRsi = clause.condition === 'rsi_above' ? clause : other;
        const upperRsi = clause.condition === 'rsi_below' ? clause : other;
        if (lowerRsi.value! >= upperRsi.value!) return conflict('RSI 上下限没有交集，高于／低于不含等于。');
      }
    }
  }
}
