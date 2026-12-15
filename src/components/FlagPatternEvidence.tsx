import { formatMarketEvidenceTime as time } from '../../shared/market-time';
import type { FlagGeometry } from '../../shared/chart';

const price = (value: number) => value.toLocaleString('en-US', { maximumFractionDigits: 8 });
const volume = (ratio: number | undefined, supported: boolean) => ratio === undefined ? '量数据不足，未知' : `${ratio.toFixed(3)}倍 · ${supported ? '达到' : '未达'}本地阈值`;

export default function FlagPatternEvidence({ geometry: g }: { geometry: FlagGeometry }) {
  const name = `${g.direction === 'bullish' ? '看涨' : '看跌'}${g.family === 'flag' ? '旗形' : '三角旗'}`;
  return <div className="ai-comparison">
    <p>{name} · {g.breakout ? '顺向收盘突破，量能另行核验' : '候选，待顺向突破'}<small>可观测：{time(g.observedAt)}</small></p>
    <div className="ai-comparison-scroll"><table aria-label="旗形与三角旗旗杆及量价依据"><thead><tr><th>项目</th><th>冻结依据</th></tr></thead><tbody>
      <tr><th scope="row">旗杆突破原区间</th><td>{price(g.pole.brokenLevel.price)}<small>原极值：{time(g.pole.brokenLevel.time)}；突破收盘：{time(g.pole.breakClosedAt)}</small><small>此前20根区间：{time(g.pole.baselineFrom)} → {time(g.pole.baselineTo)}</small></td></tr>
      <tr><th scope="row">旗杆起点 → 终点</th><td>{price(g.pole.from.price)} → {price(g.pole.to.price)}<small>{time(g.pole.from.time)} → {time(g.pole.to.time)}</small></td></tr>
      <tr><th scope="row">高度 / 持续 / 路径效率</th><td>{price(g.pole.height)} / {g.pole.bars}根 / {(g.pole.efficiency * 100).toFixed(1)}%</td></tr>
      {(['upper', 'lower'] as const).map(side => <tr key={side}><th scope="row">{side === 'upper' ? '上' : '下'}沿两锚点</th><td>{g[side].map((p, i) => <small key={i}>{price(p.price)} · {time(p.time)}</small>)}</td></tr>)}
      <tr><th scope="row">实际接触</th><td>{g.touches.map((t, i) => <small key={i}>{t.side === 'high' ? '高' : '低'} {price(t.point.price)} · {time(t.point.time)}</small>)}</td></tr>
      <tr><th scope="row">整理 / 旗杆回撤</th><td>{g.consolidation.bars}根 / {(g.consolidation.retracement * 100).toFixed(1)}%</td></tr>
      <tr><th scope="row">旗杆均量 / 前20根均量</th><td>{volume(g.pole.volume.ratio, g.pole.volume.expanded)}<small>{g.pole.volume.mean === undefined ? '旗杆均量未知' : `旗杆均量 ${price(g.pole.volume.mean)}`}；{g.pole.volume.baselineMean === undefined ? '此前均量未知' : `此前均量 ${price(g.pole.volume.baselineMean)}`}</small></td></tr>
      <tr><th scope="row">整理均量 / 旗杆均量</th><td>{volume(g.consolidation.volumeRatioToPole, g.consolidation.contracted)}<small>缩量阈值 ≤ 0.8倍；整理均量 {g.consolidation.meanVolume === undefined ? '未知' : price(g.consolidation.meanVolume)}</small></td></tr>
      <tr><th scope="row">顺向突破收盘</th><td>{g.breakout ? <>{time(g.breakout.closedAt)}<small>边沿 {price(g.breakout.boundary)}；收 {price(g.breakout.point.price)}</small></> : '尚未突破'}</td></tr>
      <tr><th scope="row">突破量 / 前20根均量</th><td>{g.breakout ? volume(g.breakout.volume.ratio, g.breakout.volume.expanded) : '尚无突破'}<small>两项放量阈值分别为 ≥ 1.5倍，不共用基准</small></td></tr>
      <tr><th scope="row">冻结测算</th><td>{g.breakout?.target === undefined ? '暂无有效测算位置' : <>{price(g.breakout.target)}<small>{price(g.breakout.boundary)} {g.direction === 'bullish' ? '+' : '−'} {price(g.pole.height)}；{g.breakout.reachedAt ? `后续K线于 ${time(g.breakout.reachedAt)} 已触及` : '几何参考，非必达价'}</small></>}</td></tr>
      <tr><th scope="row">形成时 ATR(14) / 缓冲</th><td>{price(g.formationScale.atr)} / {price(g.invalidation.buffer)}<small>{time(g.formationScale.closedAt)} 冻结</small></td></tr>
      <tr><th scope="row">未突破时观察到期</th><td>{time(g.consolidation.expiresAt)}{g.apexTime !== undefined && <small>同时受数学交点限制；交点不是转折预测</small>}</td></tr>
    </tbody></table></div>
    <p>旗杆从原区间的实际突破位置量起。候选、顺向价格突破和三项量能条件分开判断；反向破位撤下。持续根数与数值阈值是本地扫描口径，测算不保证趋势延续。</p>
  </div>;
}
