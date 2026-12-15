import { formatMarketEvidenceTime as time } from '../../shared/market-time';
import type { EnvelopePatternGeometry } from '../../shared/chart';
import { broadeningNames, broadeningShapes } from '../../shared/broadening';

const price = (value: number) => value.toLocaleString('en-US', { maximumFractionDigits: 8 });
export default function EnvelopePatternEvidence({ geometry: g }: { geometry: EnvelopePatternGeometry }) {
  const b = g.breakout;
  const edges = g.expansion ? [['左上', g.expansion.upper], ['左下', g.expansion.lower], ['右上', g.upper], ['右下', g.lower]] as const : [['上沿', g.upper], ['下沿', g.lower]] as const;
  return <div className="ai-comparison envelope-pattern-evidence">
    <p>{g.family === 'broadening' ? `${broadeningNames[g.variant ?? 'symmetrical']} · ${broadeningShapes[g.variant ?? 'symmetrical']}` : '钻石形态 · 左侧扩散、右侧收敛'} · 可观测：{time(g.observedAt)}</p>
    <div className="ai-comparison-scroll"><table aria-label="扩散与钻石形态冻结边界依据"><thead><tr><th>项目</th><th>实际依据</th></tr></thead><tbody>
      {edges.map(([label, points]) => <tr key={label}><th scope="row">{label}冻结坐标</th><td>{points.map((p, i) => <small key={i}>{price(p.price)} · {time(p.time)}</small>)}</td></tr>)}
      {g.horizontal && <tr><th scope="row">水平边界</th><td>{g.horizontal.side === 'upper' ? '上沿取接触最高价' : '下沿取接触最低价'} {price(g.horizontal.price)}<small>容差内波动仍绘为水平线，实际接触点列于下方</small></td></tr>}
      <tr><th scope="row">最高 / 最低</th><td>{price(g.highest.price)} / {price(g.lowest.price)}<small>完整高度 {price(g.height)}，形成后固定</small></td></tr>
      <tr><th scope="row">实际接触点</th><td>{g.touches.map((t, i) => <small key={i}>{t.side === 'high' ? '高' : '低'} {price(t.point.price)} · {time(t.point.time)}</small>)}</td></tr>
      <tr><th scope="row">前趋势</th><td>{g.priorTrend.direction === 'up' ? '此前两高两低同升' : g.priorTrend.direction === 'down' ? '此前两高两低同降' : '数据不足或方向不明确'}<small>仅局部拐点判断；不确认反转</small>{g.priorTrend.highs.map((p, i) => <small key={`h${i}`}>前高 {price(p.price)} · {time(p.time)}</small>)}{g.priorTrend.lows.map((p, i) => <small key={`l${i}`}>前低 {price(p.price)} · {time(p.time)}</small>)}</td></tr>
      <tr><th scope="row">形成时 ATR(14)</th><td>{price(g.formationScale.atr)}<small>{time(g.formationScale.closedAt)} 冻结</small><small>接触容差 {price(g.invalidation.touchTolerance)}；突破缓冲 {price(g.invalidation.buffer)}</small></td></tr>
      <tr><th scope="row">形成量后半 / 前半</th><td>{g.formationVolume.ratio === undefined ? '量数据不足' : `${g.formationVolume.ratio.toFixed(3)}倍`}<small>实际变化，无统一形成缩量门槛</small></td></tr>
      <tr><th scope="row">突破收盘</th><td>{b ? <>{time(b.closedAt)}<small>{b.direction === 'up' ? '上破' : '下破'}，收盘 {price(b.point.price)}；动态边界 {price(b.boundary)}</small></> : '尚无后续收盘突破，方向中性'}</td></tr>
      <tr><th scope="row">突破量 / 前20根均量</th><td>{b?.volume.ratio === undefined ? '暂无突破或量数据不足' : `${b.volume.ratio.toFixed(3)}倍 · ${b.volume.expanded ? '达到' : '未达'}本地1.5倍观察阈值`}</td></tr>
      <tr><th scope="row">测算参考</th><td>{b ? b.target === undefined ? '无有效正价前向参考；不把突破收盘已越过的价位当作未来目标' : <>{b.reference?.rule === 'opposite-extreme' ? `冻结形态${b.direction === 'up' ? '最高' : '最低'}价 ${price(b.target)}` : <>{price(b.reference?.base ?? b.boundary)} {b.direction === 'up' ? '+' : '−'} {price(g.height)} = {price(b.target)}</>}<small>{b.reachedAt ? `后续K线于 ${time(b.reachedAt)} 已触及，仅为历史事件` : '非必达目标'}</small>{b.reference && b.reference.rule !== 'opposite-extreme' && <small>本地取1倍高度，不引入外部股票统计折扣</small>}</> : '候选无目标'}</td></tr>
      {g.apexTime !== undefined && <tr><th scope="row">右侧数学交点</th><td>{time(g.apexTime)}<small>不延伸穿过交点；不是转折预测</small></td></tr>}
      <tr><th scope="row">存续条件</th><td>候选最多观察80根{g.apexTime ? '，且须在交点前' : ''}；突破后最多{g.invalidation.retentionBars}根<small>连续{g.invalidation.reclaimCloses}根反穿冻结突破价及缓冲，或单根收盘越过突破时对侧边界及缓冲撤下</small></td></tr>
    </tbody></table></div>
    <p>首次完整形成后固定类别、边界与高度，突破前不预判方向。突破后边界停止延伸，目标触及只从下一根观察。价格突破、前趋势与量能分开，不能据此确认反转或收益。局部根数不等同于教科书周线时长。</p>
  </div>;
}
