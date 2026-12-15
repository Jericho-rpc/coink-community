import {marketTimeZoneLabel} from '../../shared/market-time';
import type { AiDrawing } from '../../shared/chart';
import { formatPrice } from '../../shared/price-format';
import { formatMarketTime } from '../../shared/market-time';

export default function TrendLineEvidence({ drawing }: { drawing: AiDrawing }) {
  const trend = drawing.trendLine;
  if (!trend) return null;
  const end = drawing.points.at(-1);
  return <div className="ai-comparison">
    <p>由两个真实确认{trend.side === 'support' ? '低' : '高'}点连接并延伸；时间为 {marketTimeZoneLabel}。</p>
    <div className="ai-comparison-scroll"><table aria-label="趋势线真实锚点与延伸端点"><thead><tr><th>项目</th><th>价格与时间</th></tr></thead><tbody>
      {trend.anchors.map((point, index) => <tr key={index}><th scope="row">真实拐点 {index + 1}</th><td>{formatPrice(point.price)}<small>{formatMarketTime(point.time, 'snapshot')}</small></td></tr>)}
      <tr><th scope="row">确认宽度</th><td>左右各 {trend.pivotWidth} 根已收盘 K 线<small>两点分别确认后才连接，不代表趋势方向已确认</small></td></tr>
      <tr><th scope="row">可观测时间</th><td>{formatMarketTime(trend.observedAt, 'snapshot')}<small>第二拐点右侧确认 K 线收盘后</small></td></tr>
      {end && <tr><th scope="row">绘图延伸端点</th><td>{formatPrice(end.price)}<small>{formatMarketTime(end.time, 'snapshot')}</small><small>按两拐点斜率投影，不是新拐点或预测目标</small></td></tr>}
    </tbody></table></div>
  </div>;
}
