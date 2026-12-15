import { formatMarketEvidenceTime as time } from '../../shared/market-time';
import type { ChanPriceRange, ChartPoint } from '../../shared/chart';

export default function ChanUnitRangeEvidence({ unit }: { unit: { from: ChartPoint; to: ChartPoint; range?: ChanPriceRange } }) {
  const range = unit.range;
  if (!range) return null;
  const price = (value: number) => value.toLocaleString('en-US', { maximumSignificantDigits: 8 });
  const internalExtreme = range.low.price < Math.min(unit.from.price, unit.to.price) || range.high.price > Math.max(unit.from.price, unit.to.price);
  return <span className="chan-unit-range">
    <small>实际覆盖区间 {price(range.low.price)}–{price(range.high.price)}</small>
    {internalExtreme && <>
      <small>内部极值超出连线端点；中枢与更高层计算沿用实际区间。</small>
      <small>区间低点 {price(range.low.price)} · {time(range.low.time)}</small>
      <small>区间高点 {price(range.high.price)} · {time(range.high.time)}</small>
    </>}
  </span>;
}
