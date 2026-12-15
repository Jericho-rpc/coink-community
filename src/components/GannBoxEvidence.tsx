import { formatMarketEvidenceTime as time, marketTimeZoneLabel } from '../../shared/market-time';
import type { GannBoxGeometry } from '../../shared/chart';

const price = (value: number) => value.toLocaleString('en-US', { maximumSignificantDigits: 10 });
export default function GannBoxEvidence({ geometry: box }: { geometry: GannBoxGeometry }) {
  return <div className="ai-comparison">
    <p>江恩箱 · {box.partitions}等分 · {box.anchorSource === 'user' ? '用户手动参考坐标，价格未认定为市场拐点' : '确认的反向摆动端点'}。范围相隔 {box.bars} 根K线，每根 {box.secondsPerBar} 秒。</p>
    <p>起点 {price(box.anchors[0].price)}（{time(box.anchors[0].time)}），终点 {price(box.anchors[1].price)}（{time(box.anchors[1].time)}）；范围依据于 {time(box.observedAt)} 后完整可观测。{box.anchorSource === 'user' && '这是第二个坐标所在K线的收盘时间，用户实际设定时间未知。'}</p>
    <div className="ai-comparison-scroll"><table aria-label="江恩箱价格与时间等分"><thead><tr><th>起点至终点比例</th><th>算术价格</th><th>时间位置（{marketTimeZoneLabel}）</th></tr></thead><tbody>{box.priceLevels.map((level, i) => <tr key={level.fraction}><th scope="row">{level.fraction * 100}%</th><td>{price(level.price)}</td><td>{time(box.timeLevels[i].time)}</td></tr>)}</tbody></table></div>
    <p>价格格线与时间格线分别等分，不能把同一行的价位与时刻说成未来必到的交点。时间分割可能位于两根K线之间；主对角线{box.diagonals ? '已开启' : '未开启'}，对数图按算术价格公式投影。</p>
  </div>;
}
