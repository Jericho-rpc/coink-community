import { formatMarketEvidenceTime as time } from '../../shared/market-time';
import type { InvertedCupHandleGeometry } from '../../shared/chart';

const price = (value: number) => value.toLocaleString('en-US', { maximumFractionDigits: 8 });

export default function InvertedCupHandleEvidence({ geometry: g }: { geometry: InvertedCupHandleGeometry }) {
  const b = g.breakout;
  return <div className="ai-comparison inverted-cup-handle-evidence">
    <p>倒杯柄 · {b?.reachedAt ? '柄高参考已触及 · 历史结构' : b ? '收盘跌破右沿' : '局部价格候选'} · 首次可观测：{time(g.observedAt)}</p>
    <div className="ai-comparison-scroll"><table aria-label="倒杯柄右沿与柄高测算依据"><thead><tr><th>项目</th><th>本次依据</th></tr></thead><tbody>
      {([['左杯沿', g.leftRim], ['实际杯顶', g.top], ['右杯沿', g.rightRim], ['实际柄顶', g.handle.high]] as const).map(([name, p]) => <tr key={name}><th scope="row">{name}</th><td>{price(p.price)}<small>{time(p.time)}</small></td></tr>)}
      <tr><th scope="row">确认支撑</th><td>{price(g.support)}<small>固定取右杯沿低价；不用较低沿或整杯中线</small></td></tr>
      <tr><th scope="row">杯高 / 柄高</th><td>{price(g.height)} / {price(g.handle.height)}<small>杯顶−右沿 / 柄顶−右沿；测算使用柄高</small></td></tr>
      <tr><th scope="row">圆钝顶筛选</th><td>杯宽 {g.cup.bars} 根；顶部连续 {g.cup.crestBars} 根<small>顶部带下界 {price(g.cup.crestFloor)}，最低 {g.cup.minimumCrestBars} 根；沿差 {price(g.cup.rimDifference)}</small></td></tr>
      <tr><th scope="row">柄回升比例</th><td>{(g.handle.retracement * 100).toFixed(1)}%<small>{g.handle.inCommonBand ? '位于' : '不在'}资料所述常见30%–60%区间；该区间不是硬门槛，柄不得越过杯顶</small></td></tr>
      <tr><th scope="row">柄高观察截至</th><td>{time(g.handle.observedThrough)}<small>右沿后 {g.handle.bars} 根；{b ? '含跌破当根高价，现已冻结' : '仍在累计已收盘高点'}</small></td></tr>
      <tr><th scope="row">柄量 / 杯量</th><td>{g.handle.volumeRatioToCup === undefined ? '量数据不足' : `${g.handle.volumeRatioToCup.toFixed(3)}倍`}<small>{g.handle.volumeBars} 根柄量截至 {time(g.handle.volumeObservedThrough)}{b ? '，不含跌破当根' : '，尚无跌破收盘'}；与突破量分列</small></td></tr>
      <tr><th scope="row">形成时 ATR(14)</th><td>{price(g.formationScale.atr)}<small>{time(g.formationScale.closedAt)} 冻结；缓冲 {price(g.invalidation.buffer)}</small></td></tr>
      <tr><th scope="row">跌破收盘</th><td>{b ? <>{price(b.point.price)}<small>{time(b.closedAt)}；跌破右沿 {price(b.boundary)} 减缓冲</small></> : '尚未随后收盘跌破右沿减缓冲'}</td></tr>
      <tr><th scope="row">突破量 / 前20根</th><td>{b?.volume.ratio === undefined ? '暂无突破或量数据不足' : `${b.volume.ratio.toFixed(3)}倍 · ${b.volume.expanded ? '达到' : '未达'}本地1.5倍阈值`}</td></tr>
      <tr><th scope="row">柄高测算</th><td>{b?.target === undefined ? b ? '计算不为正价，未输出目标' : '候选没有目标' : <>{price(g.support)} − ({price(g.handle.high.price)} − {price(g.support)}) = {price(b.target)}<small>{b.reachedAt ? `${time(b.reachedAt)} 后续已触及，仅为历史观察` : '几何参考，非必达价'}</small></>}</td></tr>
      <tr><th scope="row">{b ? '突破后观察到期' : '候选观察到期'}</th><td>{time(b ? b.closedAt + g.invalidation.retentionBars * (b.closedAt - b.point.time) : g.invalidation.expiresAt)}<small>杯顶外侧边界 {price(g.invalidation.cupCeiling)}</small></td></tr>
    </tbody></table></div>
    <p>轮廓连接真实低点、高点和收盘，不拟合虚构弧线；局部根数不能替代周/月形态背景。不强制前趋势，不能据此断言反转或延续。杯几何首见冻结，柄高在首次收盘跌破时定稿；目标用柄高，不用整杯高度。随后影线越过杯顶、候选到期或突破后连续两根收回右沿上方、单根收在柄顶上方（收盘条件均计冻结缓冲）、超过80根撤下；目标触及仅从下一根观察。</p>
  </div>;
}
