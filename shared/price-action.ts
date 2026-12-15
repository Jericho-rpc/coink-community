import { z } from 'zod';
import type { Candle } from './types.ts';
import { formatPrice } from './price-format.ts';
import { nextCandleTime } from './market-intervals.ts';
import { priceActionContext, priceActionLifecycle, samePriceActionValue } from './price-action-context.ts';

export const priceActionFamilies = ['bullish-engulfing', 'bearish-engulfing', 'bullish-pin-bar', 'bearish-pin-bar'] as const;
export type PriceActionFamily = typeof priceActionFamilies[number];
export const priceActionNames: Record<PriceActionFamily, string> = {
  'bullish-engulfing': '看涨实体吞没', 'bearish-engulfing': '看跌实体吞没',
  'bullish-pin-bar': '长下影 Pin Bar', 'bearish-pin-bar': '长上影 Pin Bar',
};
export const priceActionRule = 'coink-price-action-v1' as const;
export const priceActionConvention = 'Coink 裸K v1：只用连续已收盘K线，扫描最近80根结束位置并最多保留最近24个形态。吞没要求前后非零、反向实体，当前实体包含前实体，边界相等允许；不要求影线吞没。Pin Bar主影严格大于实体2倍且大于全振幅55%，反侧影严格小于25%；允许零实体，零全振幅不成立。不同形态可独立并列命中。前序局部语境取形态开始前20根收盘净变化，以该窗平均真实振幅为1倍阈值，不是严格趋势确认。关键位取形态开始前已确认的同侧支撑/阻力，距形态极值不超过0.5倍该窗均TR为靠近；无价位或窗口不足分别说明，不制造参考位。原几何、语境和阈值冻结；后续只按已收盘价严格越形态全高/全低记录跟随/失效，等值和影线触及不触发。失效不可同ID复活；价格跟随不确认反转或入场。';

const time = z.number().int().positive(), positive = z.number().positive(), nonnegative = z.number().nonnegative();
const bar = z.object({ time, open: positive, high: positive, low: positive, close: positive, volume: nonnegative }).strict()
  .refine(c => c.low <= Math.min(c.open, c.close) && c.high >= Math.max(c.open, c.close), 'OHLC范围无效');
const measure = z.object({ body: nonnegative, range: nonnegative, upper: nonnegative, lower: nonnegative }).strict();
const event = z.object({ time, closedAt: time, close: positive }).strict();
const reference = z.object({ id: z.string().min(1), kind: z.enum(['support', 'resistance']), price: positive,
  anchor: z.object({ time, price: positive }).strict(), observedAt: time, distance: nonnegative,
  distanceInMeanTR: nonnegative.nullable(), near: z.boolean().nullable() }).strict();
export const priceActionGeometrySchema = z.object({
  rule: z.literal(priceActionRule), family: z.enum(priceActionFamilies), direction: z.enum(['bullish', 'bearish']),
  symbol: z.string().min(1), interval: z.enum(['1m', '5m', '15m', '1h', '4h', '1d', '1w', '1M']),
  source: z.enum(['binance', 'okx', 'bybit', 'demo']), quote: z.string().min(1).nullable(),
  candles: z.array(bar).min(1).max(2), measurements: z.array(measure).min(1).max(2), observedAt: time,
  context: z.object({
    cutoff: time, windowBars: z.literal(20), availableBars: z.number().int().min(0).max(20),
    from: time.nullable(), to: time.nullable(), hasPreviousClose: z.boolean(), state: z.enum(['up', 'down', 'sideways', 'unknown']),
    netChange: z.number().nullable(), meanTrueRange: nonnegative.nullable(), normalizedChange: z.number().nullable(),
    referenceStatus: z.enum(['available', 'none', 'insufficient']), reference: reference.nullable(),
  }).strict(),
  thresholds: z.object({ followthrough: positive, invalidation: positive, comparison: z.literal('strict-close') }).strict(),
  lifecycle: z.object({ state: z.enum(['candidate', 'followthrough', 'invalidated']),
    checkedThrough: time, followthrough: event.nullable(), invalidation: event.nullable() }).strict(),
}).strict().superRefine((g, ctx) => {
  const issue = (message: string) => ctx.addIssue({ code: 'custom', message });
  if (g.direction !== (g.family.startsWith('bullish') ? 'bullish' : 'bearish')) issue('方向不符');
  if (g.candles.length !== (g.family.endsWith('engulfing') ? 2 : 1) || g.measurements.length !== g.candles.length) issue('形态K线数不符');
  if (!detectPriceActionFamilies(g.candles.at(-2), g.candles.at(-1)!).includes(g.family)) issue('几何不符');
  if (g.candles.some((c, i) => JSON.stringify(candleMeasure(c)) !== JSON.stringify(g.measurements[i]))) {
    // JSON key order is irrelevant in saved responses.
    if (g.candles.some((c, i) => Object.entries(candleMeasure(c)).some(([key, value]) => value !== g.measurements[i]?.[key as keyof ReturnType<typeof candleMeasure>]))) issue('实体或影线数值不符');
  }
  const low = Math.min(...g.candles.map(c => c.low)), high = Math.max(...g.candles.map(c => c.high));
  if (g.thresholds.followthrough !== (g.direction === 'bullish' ? high : low) || g.thresholds.invalidation !== (g.direction === 'bullish' ? low : high)) issue('冻结门槛不符');
  if (g.context.cutoff !== g.candles[0].time || g.observedAt <= g.candles.at(-1)!.time || g.lifecycle.checkedThrough < g.observedAt) issue('观察时间无效');
  if (g.context.reference && (g.context.reference.observedAt > g.context.cutoff || g.context.reference.anchor.time >= g.context.cutoff || g.context.reference.price !== g.context.reference.anchor.price)) issue('参考位尚未可观测');
  if ((g.context.referenceStatus === 'available') !== Boolean(g.context.reference)) issue('参考位状态不符');
  if ((g.context.state === 'unknown') !== (g.context.availableBars < 20 || !g.context.hasPreviousClose)) issue('前窗状态不符');
  if (g.observedAt !== nextCandleTime(g.candles.at(-1)!.time, g.interval) || g.candles.some((c, i) => i > 0 && c.time !== nextCandleTime(g.candles[i - 1].time, g.interval))) issue('K线不连续或未正确收盘');
  const followed = g.lifecycle.followthrough, invalid = g.lifecycle.invalidation;
  if (g.lifecycle.state !== (invalid ? 'invalidated' : followed ? 'followthrough' : 'candidate')) issue('后续状态不符');
  for (const [entry, up] of [[followed, g.direction === 'bullish'], [invalid, g.direction === 'bearish']] as const) {
    if (!entry) continue;
    if (entry.time < g.observedAt || entry.closedAt !== nextCandleTime(entry.time, g.interval) || entry.closedAt > g.lifecycle.checkedThrough || !(up ? entry.close > high : entry.close < low)) issue('后续收盘事件无效');
  }
  if (followed && invalid && followed.closedAt >= invalid.closedAt) issue('失效后不得复活');
});
export type PriceActionGeometry = z.infer<typeof priceActionGeometrySchema>;

export function candleMeasure(c: Candle) {
  return { body: Math.abs(c.close - c.open), range: c.high - c.low,
    upper: c.high - Math.max(c.open, c.close), lower: Math.min(c.open, c.close) - c.low };
}
export function validPriceActionCandle(c: Candle) {
  return Number.isSafeInteger(c.time) && c.time > 0 && [c.open, c.high, c.low, c.close].every(n => Number.isFinite(n) && n > 0)
    && Number.isFinite(c.volume) && c.volume >= 0 && c.low <= Math.min(c.open, c.close) && c.high >= Math.max(c.open, c.close);
}
export function detectPriceActionFamilies(previous: Candle | undefined, current: Candle): PriceActionFamily[] {
  if (!validPriceActionCandle(current)) return [];
  const families: PriceActionFamily[] = [], m = candleMeasure(current);
  if (previous && validPriceActionCandle(previous) && previous.time < current.time) {
    if (current.close > current.open && previous.close < previous.open && current.open <= previous.close && current.close >= previous.open) families.push('bullish-engulfing');
    if (current.close < current.open && previous.close > previous.open && current.open >= previous.close && current.close <= previous.open) families.push('bearish-engulfing');
  }
  if (m.range > 0 && m.lower > Math.max(m.body * 2, m.range * .55) && m.upper < m.range * .25) families.push('bullish-pin-bar');
  if (m.range > 0 && m.upper > Math.max(m.body * 2, m.range * .55) && m.lower < m.range * .25) families.push('bearish-pin-bar');
  return families;
}
export const priceActionStateNames = { candidate: '几何候选', followthrough: '后续收盘跟随', invalidated: '已失效' } as const;
export function priceActionDrawingGeometry(g: Pick<PriceActionGeometry, 'candles' | 'direction'>) {
  const c = g.candles[0];
  return g.candles.length === 2 ? { type: 'path' as const, points: g.candles.flatMap(c => [{ time: c.time, price: c.open }, { time: c.time, price: c.close }]) }
    : { type: 'arrow' as const, points: [{ time: c.time, price: g.direction === 'bullish' ? c.low : c.high }, { time: c.time, price: c.close }] };
}
export function priceActionFacts(g: PriceActionGeometry): string[] {
  const c = g.context, unit = g.quote ?? '报价单位未知', reference = c.reference;
  return [
    `${priceActionNames[g.family]} · ${priceActionStateNames[g.lifecycle.state]}；规则 ${g.rule}，结构方向不是反转或入场确认。`,
    `原形态K线 ${g.candles.map(c => new Date(c.time * 1000).toISOString()).join(' / ')}；最早可观测于 ${new Date(g.observedAt * 1000).toISOString()}。`,
    c.state === 'unknown' ? `形态前窗${c.availableBars}/20根${!c.hasPreviousClose ? '，且首根前收盘缺失' : ''}，局部语境未知。` : `形态前20根局部语境${{ up: '上行', down: '下行', sideways: '横向' }[c.state]}：20根首尾（19间隔）收盘净变化 ${formatPrice(c.netChange)} ${unit}，均TR ${formatPrice(c.meanTrueRange)} ${unit}，${c.normalizedChange === null ? '归一化无定义（均TR为零）' : formatPrice(c.normalizedChange) + '倍'}；不含形态本身，不确认严格趋势。`,
    reference ? `原${reference.kind === 'support' ? '支撑' : '阻力'} ${formatPrice(reference.price)} ${unit}（${reference.id}）；距形态极值 ${formatPrice(reference.distance)} ${unit}，${reference.near === null ? '前窗振幅不足，接近程度未知' : reference.near ? '在冻结0.5均TR范围内' : '超出冻结0.5均TR范围'}。`
      : c.referenceStatus === 'insufficient' ? '形态前有效资料不足，关键位语境未知。' : '形态开始前没有可用的已确认同侧参考位；不等于已证明远离关键位。',
    `后续收盘${g.direction === 'bullish' ? '严格高于' : '严格低于'} ${formatPrice(g.thresholds.followthrough)} ${unit}记本地跟随；${g.direction === 'bullish' ? '严格低于' : '严格高于'} ${formatPrice(g.thresholds.invalidation)} ${unit}记失效。等值和影线触及不触发，不推断盘中先后。`,
    `检查至 ${new Date(g.lifecycle.checkedThrough * 1000).toISOString()}；${g.lifecycle.followthrough ? `首次跟随 ${new Date(g.lifecycle.followthrough.closedAt * 1000).toISOString()}，收盘 ${formatPrice(g.lifecycle.followthrough.close)} ${unit}` : '尚无后续收盘跟随'}；${g.lifecycle.invalidation ? `首次失效 ${new Date(g.lifecycle.invalidation.closedAt * 1000).toISOString()}，收盘 ${formatPrice(g.lifecycle.invalidation.close)} ${unit}，不再复活` : '尚未触发收盘失效'}。`,
  ];
}

/** Validate preserved metadata against its own saved series, never against live data. */
export function priceActionMatchesSnapshot(g: PriceActionGeometry, snapshot: {
  symbol: string; interval: string; source: string; capturedAt: number; candles?: Candle[];
}) {
  if (g.symbol !== snapshot.symbol || g.interval !== snapshot.interval || g.source !== snapshot.source || g.lifecycle.checkedThrough > snapshot.capturedAt) return false;
  if (!snapshot.candles) return true; // Older snapshots can lack a series; do not reconstruct it.
  if (!g.candles.every(c => snapshot.candles!.some(saved => Object.entries(c).every(([key, value]) => saved[key as keyof Candle] === value)))) return false;
  let bars = snapshot.candles.filter(c => nextCandleTime(c.time, g.interval) <= snapshot.capturedAt), start = 0;
  for (let i = 1; i < bars.length; i++) if (bars[i].time !== nextCandleTime(bars[i - 1].time, g.interval)) start = i;
  bars = bars.slice(start);
  if (!bars.length || !g.candles.every(c => bars.some(b => c.time === b.time))) return false;
  const context = priceActionContext(bars.filter(c => c.time < g.candles[0].time), g.candles, g.family, g.symbol, g.interval);
  return samePriceActionValue(g.context, context) && samePriceActionValue(g.lifecycle, priceActionLifecycle(bars, g));
}
