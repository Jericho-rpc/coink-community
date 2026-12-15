import { formatMarketEvidenceTime as time } from '../../shared/market-time';
import type { RectanglePatternGeometry } from '../../shared/chart';

const price = (value: number) => value.toLocaleString('en-US', { maximumFractionDigits: 8 });

export default function RectanglePatternEvidence({ geometry: g }: { geometry: RectanglePatternGeometry }) {
  const b = g.breakout;
  return <div className="ai-comparison">
    <p>矩形整理 · 局部水平价格区间 · 可观测：{time(g.observedAt)}</p>
    <div className="ai-comparison-scroll"><table aria-label="矩形形态边界与量价依据"><thead><tr><th>项目</th><th>冻结依据</th></tr></thead><tbody>
      <tr><th scope="row">上沿 / 下沿</th><td>{price(g.upper[0].price)} / {price(g.lower[0].price)}<small>各侧首个真实极值，形成后不回拟</small></td></tr>
      <tr><th scope="row">完整高度</th><td>{price(g.height)}</td></tr>
      <tr><th scope="row">实际交替接触</th><td>{g.touches.map((t, i) => <small key={i}>{t.side === 'high' ? '高' : '低'} {price(t.point.price)} · {time(t.point.time)}</small>)}</td></tr>
      <tr><th scope="row">形成时 ATR(14)</th><td>{price(g.formationScale.atr)}<small>{time(g.formationScale.closedAt)} 冻结</small><small>接触容差 {price(g.invalidation.touchTolerance)}；突破缓冲 {price(g.invalidation.buffer)}</small></td></tr>
      <tr><th scope="row">形成量后半 / 前半</th><td>{g.formationVolume.ratio === undefined ? '量数据不足' : `${g.formationVolume.ratio.toFixed(3)}倍`}<small>描述实际变化；矩形没有统一缩量要求</small></td></tr>
      <tr><th scope="row">突破收盘</th><td>{b ? <>{time(b.closedAt)}<small>{b.direction === 'up' ? '上破' : '下破'}边沿 {price(b.boundary)}；收 {price(b.point.price)}</small></> : '尚未突破，方向中性'}</td></tr>
      <tr><th scope="row">突破量 / 前20根均量</th><td>{b?.volume.ratio === undefined ? '暂无突破或量数据不足' : `${b.volume.ratio.toFixed(3)}倍 · ${b.volume.expanded ? '达到' : '未达'}本地放量观察阈值`}</td></tr>
      <tr><th scope="row">等幅测算</th><td>{b ? b.target === undefined ? '外推无有效正价目标' : <>{price(b.boundary)} {b.direction === 'up' ? '+' : '−'} {price(g.height)} = {price(b.target)}<small>{b.reachedAt ? `后续K线于 ${time(b.reachedAt)} 已触及，仅为历史观察` : '几何参考，非必达价'}</small></> : '候选不输出目标'}</td></tr>
      <tr><th scope="row">存续观察</th><td>{b ? '突破后有效至' : '候选有效至'} {time(b ? b.closedAt + g.invalidation.retentionBars * (b.closedAt - b.point.time) : g.invalidation.expiresAt)}<small>突破后最多 {g.invalidation.retentionBars} 根；连续 {g.invalidation.reclaimCloses} 根收盘反穿边沿及缓冲撤下，收盘越过对侧边沿及缓冲亦撤下</small></td></tr>
    </tbody></table></div>
    <p>上沿和下沿成对绘制，首次突破后停止延伸；目标触及只从突破下一根观察。未独立核验前趋势，价格突破不能直接确认趋势延续、反转或吸筹派发。短周期局部区间不等同于教科书数周或数月的矩形持续形态。</p>
  </div>;
}
