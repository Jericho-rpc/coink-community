import type { ChanCandleCenterGeometry } from '../../shared/chart';
import { formatPrice } from '../../shared/price-format';
import { formatMarketTime, marketTimeZoneLabel } from '../../shared/market-time';

export default function ChanCandleCenterEvidence({ geometry }: { geometry: ChanCandleCenterGeometry }) {
  const time = (value: number) => formatMarketTime(value, 'snapshot');
  return <div className="ai-comparison chan-center-evidence">
    <p>最低观察级别：{geometry.interval} · 原始K线三根重叠</p>
    <div className="ai-comparison-scroll"><table aria-label="K线中枢的三根原始K线"><thead><tr><th>K线开始时间（{marketTimeZoneLabel}）</th><th>最低</th><th>最高</th></tr></thead><tbody>
      {geometry.candles.map(candle => <tr key={candle.time}><th scope="row">{time(candle.time)}</th><td>{formatPrice(candle.low)}</td><td>{formatPrice(candle.high)}</td></tr>)}
    </tbody></table></div>
    <p>下界 = 三根低点最大值 {formatPrice(geometry.low)}；上界 = 三根高点最小值 {formatPrice(geometry.high)}。</p>
    <p>最早可观测：{time(geometry.formedAt)} {marketTimeZoneLabel}，即第三根收盘后。</p>
    <p>矩形只覆盖这三根。相邻组可以共用K线，不能据此计作多个独立走势或确认背驰、买卖点。</p>
  </div>;
}
