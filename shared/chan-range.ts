import type { ChanPriceRange, ChartPoint } from './chart.ts';

type Unit = { from: ChartPoint; to: ChartPoint; range?: ChanPriceRange };

/** Structural endpoints and the actual covered price range can differ (lesson 78). */
export function chanUnitRange(unit: Unit): ChanPriceRange {
  return unit.range ?? (unit.from.price < unit.to.price ? { low: unit.from, high: unit.to } : { low: unit.to, high: unit.from });
}

export const chanUnitLow = (unit: Unit) => chanUnitRange(unit).low.price;
export const chanUnitHigh = (unit: Unit) => chanUnitRange(unit).high.price;

export function validChanRange(unit: Unit) {
  const range = unit.range;
  if (range === undefined) return true;
  if (!range || typeof range !== 'object') return false;
  return [range.low, range.high].every(p => p && Number.isFinite(p.price) && Number.isFinite(p.time)
    && p.time >= unit.from.time && p.time <= unit.to.time)
    && range.low.price <= Math.min(unit.from.price, unit.to.price)
    && range.high.price >= Math.max(unit.from.price, unit.to.price);
}

/** Retain actual extreme points; ties use the latest occurrence, as feature peaks do. */
export function coveredChanRange(units: Unit[]): ChanPriceRange {
  if (!units.length) throw new Error('线段价格区间需要至少一个输入单位');
  let { low, high } = chanUnitRange(units[0]);
  for (const unit of units.slice(1)) {
    const range = chanUnitRange(unit);
    if (range.low.price <= low.price) low = range.low;
    if (range.high.price >= high.price) high = range.high;
  }
  return { low: { ...low }, high: { ...high } };
}
