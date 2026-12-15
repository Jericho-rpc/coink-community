import { formatMarketEvidenceTime as time, marketTimeZoneLabel } from '../../shared/market-time';
import type { GannReferenceAnchor, GannSquareNineGeometry, GannTimeCyclesGeometry } from '../../shared/chart';

const price = (n: number) => n.toLocaleString('en-US', { maximumSignificantDigits: 15 });
function Anchor({ anchor }: { anchor: GannReferenceAnchor }) {
  return <p>参考点 {price(anchor.point.price)}（{time(anchor.point.time)}） · {anchor.source === 'user' ? '用户手动选择，实际设定时间未知，不冒称成交价或确认拐点' : `${anchor.kind === 'high' ? '高' : '低'}点由左右各2根已收盘K线确认`}。依据可观测时间 {time(anchor.observedAt)}；{anchor.source === 'user' ? '这里只记录所选K线收盘时间。' : '不能将确认之前的数值回填为当时已知信号。'}</p>;
}
export function GannSquareNineEvidence({ geometry: square }: { geometry: GannSquareNineGeometry }) {
  return <div className="ai-comparison"><Anchor anchor={square.anchor}/>
    <p>固定锚点平方根映射 · U={price(square.priceUnit)} USDT，P/U={price(square.normalizedPrice)}。每个角度独立计算：U × (√(P/U) ± 角度/180)²；显示{square.direction === 'both' ? '上下两侧' : square.direction === 'above' ? '仅上方' : '仅下方'}。</p>
    <div className="ai-comparison-scroll"><table aria-label="九方图固定锚点价位"><thead><tr><th>角度</th><th>平方根增量</th><th>下方价位</th><th>上方价位</th></tr></thead><tbody>{square.levels.map(level => <tr key={level.angle}><th scope="row">{level.angle}°</th><td>{price(level.rootIncrement)}</td><td>{level.lower === null ? '超出正价格域' : price(level.lower)}</td><td>{price(level.upper)}</td></tr>)}</tbody></table></div>
    <p>计价单位改变会改变结果；下方根不大于0时不显示交易价位。它是连续平方根映射，不是离散螺旋数表的逐格精确插值；没有价格必达、支撑阻力或转折验证。</p>
  </div>;
}
export function GannTimeCycleEvidence({ geometry: cycles }: { geometry: GannTimeCyclesGeometry }) {
  const unit = { bars: '当前周期K线根数', hours: '小时', days: 'UTC日（24小时）', weeks: 'UTC周（7日）' }[cycles.unit];
  return <div className="ai-comparison"><Anchor anchor={cycles.anchor}/><p>起点记0 · 单位为{unit}，每单位 {cycles.secondsPerUnit} 秒；周期 {cycles.periods.join(' / ')}，各重复 {cycles.repeats} 次。起点价格只用于图表定位。</p>
    <div className="ai-comparison-scroll"><table aria-label="江恩时间计数时刻"><thead><tr><th>相隔单位</th><th>周期 × 重复</th><th>计算时刻（{marketTimeZoneLabel}）</th><th>截至快照</th></tr></thead><tbody>{cycles.events.map(event => <tr key={event.time}><th scope="row">{event.offset > 0 ? '+' : ''}{event.offset}</th><td>{event.counts.map(count => `${count.period} × ${count.repeat}`).join(' / ')}</td><td>{time(event.time)}</td><td>{event.time < cycles.anchor.observedAt ? '早于依据可观测时间' : event.time <= cycles.checkedAt ? '时间已到达' : '尚未到达'}</td></tr>)}</tbody></table></div>
    <p>快照时间 {time(cycles.checkedAt)}。重合时刻合并，周期依据保留；视窗外时刻也列在表内。时间到达不代表发生转折。日历单位使用UTC固定间隔；根数仅表示当前连续加密货币K线间隔，不按休市日历跳日。</p>
  </div>;
}
