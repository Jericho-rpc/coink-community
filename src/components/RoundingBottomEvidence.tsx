import { formatMarketEvidenceTime as time } from '../../shared/market-time';
import type { RoundingBottomGeometry } from '../../shared/chart';

const price = (value: number) => value.toLocaleString('en-US', { maximumFractionDigits: 8 });
const ratio = (value?: number) => value === undefined ? '量数据不足' : `${value.toFixed(3)}倍`;

export default function RoundingBottomEvidence({ geometry: g }: { geometry: RoundingBottomGeometry }) {
  const b = g.breakout;
  return <div className="ai-comparison rounding-bottom-evidence">
    <p>圆弧底 · {b ? '局部收盘突破' : '局部价格候选'} · 首次可观测：{time(g.observedAt)}</p>
    <div className="ai-comparison-scroll"><table aria-label="圆弧底端点与量价依据"><thead><tr><th>项目</th><th>冻结依据</th></tr></thead><tbody>
      {([['起跌反应高点', g.leftHigh], ['实际最低点', g.bottom], ['首次恢复收盘', g.recovery]] as const).map(([name, p]) => <tr key={name}><th scope="row">{name}</th><td>{price(p.price)}<small>{time(p.time)}</small></td></tr>)}
      <tr><th scope="row">起点阻力</th><td>{price(g.resistance)}<small>固定取起跌高点，不取恢复段新高</small></td></tr>
      <tr><th scope="row">局部前跌势</th><td>两高：{g.priorTrend.highs.map(p => price(p.price)).join(' → ')}<small>两低：{g.priorTrend.lows.map(p => price(p.price)).join(' → ')}</small><small>均为起点前已确认拐点；最低点低于两前低</small></td></tr>
      <tr><th scope="row">局部形态跨度</th><td>{g.bowl.bars} 根<small>下行 {g.bowl.declineBars} 根 · 恢复 {g.bowl.advanceBars} 根；恢复至全高的 {(g.bowl.recoveryFraction * 100).toFixed(1)}%</small></td></tr>
      <tr><th scope="row">圆钝度筛选</th><td>底部连续 {g.bowl.floorBars} 根，最低 {g.bowl.minimumFloorBars} 根<small>底部上界 {price(g.bowl.floorCeiling)}</small><small>{time(g.bowl.floorFrom)} 至 {time(g.bowl.floorTo)}</small></td></tr>
      <tr><th scope="row">恢复急速筛选</th><td>最大单根收盘抬升 {price(g.bowl.largestAdvanceStep)}<small>本地上限 {price(g.bowl.maximumAdvanceStep)}，为全高1/4；并非通用教科书阈值</small></td></tr>
      <tr><th scope="row">形成量</th><td>底部 / 前1/3：{ratio(g.formationVolume.floorToDecline)}<small>后1/3 / 底部：{ratio(g.formationVolume.advanceToFloor)}</small><small>仅描述实测均量，不代表完整量价确认</small></td></tr>
      <tr><th scope="row">形成时 ATR(14)</th><td>{price(g.formationScale.atr)}<small>{time(g.formationScale.closedAt)} 冻结；缓冲 {price(g.invalidation.buffer)}</small></td></tr>
      <tr><th scope="row">后续突破收盘</th><td>{b ? <>{price(b.point.price)}<small>{time(b.closedAt)}，上破 {price(b.boundary)} 加缓冲</small></> : '尚未随后收盘上破起点阻力及缓冲'}</td></tr>
      <tr><th scope="row">突破量 / 前20根</th><td>{b ? ratio(b.volume.ratio) : '暂无突破'}{b?.volume.ratio !== undefined && <small>{b.volume.expanded ? '达到' : '未达'}本地1.5倍量阈值</small>}</td></tr>
      <tr><th scope="row">目标价</th><td>不设统一测算目标<small>价格突破不能证明趋势已反转</small></td></tr>
      <tr><th scope="row">{b ? '突破后观察到期' : '候选观察到期'}</th><td>{time(b ? b.closedAt + g.invalidation.retentionBars * (b.closedAt - b.point.time) : g.invalidation.expiresAt)}<small>冻结底部边界 {price(g.invalidation.bottomFloor)}</small></td></tr>
    </tbody></table></div>
    <p>这是具备前跌势的局部U形筛选，不等同于教科书周线长期底部，也不要求杯柄的柄。轮廓连接实际K线低点，不能当作价格拟合或预测。任何随后影线跌破冻结底部边界撤下；候选到期、突破后连续两根收回阻力下方（计冻结缓冲）或超过80根亦撤下。</p>
  </div>;
}
