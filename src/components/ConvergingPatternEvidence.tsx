import { formatMarketEvidenceTime as time } from '../../shared/market-time';
import type { TriangleGeometry, WedgeGeometry } from '../../shared/chart';

const price = (value: number) => value.toLocaleString('en-US', { maximumFractionDigits: 8 });
const names = { ascending: '上升三角形', descending: '下降三角形', symmetrical: '对称三角形', rising: '上升楔形', falling: '下降楔形' };

export default function ConvergingPatternEvidence({ geometry }: { geometry: TriangleGeometry | WedgeGeometry }) {
  const wedge = 'formationScale' in geometry ? geometry : undefined;
  const triangle = 'formationScale' in geometry ? undefined : geometry;
  const breakout = geometry.breakout;
  const matchesBias = wedge && breakout ? breakout.direction === (wedge.family === 'rising' ? 'down' : 'up') : undefined;
  return <div className="ai-comparison">
    <p>{names[geometry.family]} · 局部价格结构 · 可观测：{time(geometry.observedAt)}</p>
    <div className="ai-comparison-scroll"><table aria-label={`${wedge ? '楔形' : '三角形'}边界与量价依据`}><thead><tr><th>项目</th><th>冻结依据</th></tr></thead><tbody>
      {(['upper', 'lower'] as const).map(side => <tr key={side}><th scope="row">{side === 'upper' ? '上' : '下'}沿两锚点</th><td>{geometry[side].map((p, i) => <small key={i}>{price(p.price)} · {time(p.time)}</small>)}</td></tr>)}
      <tr><th scope="row">实际接触</th><td>{geometry.touches.map((t, i) => <small key={i}>{t.side === 'high' ? '高' : '低'} {price(t.point.price)} · {time(t.point.time)}</small>)}</td></tr>
      <tr><th scope="row">基部 / 形成时边宽</th><td>{price(geometry.height)} / {price(geometry.remainingWidth)}</td></tr>
      {wedge && <tr><th scope="row">形成时 ATR(14)</th><td>{price(wedge.formationScale.atr)}<small>{time(wedge.formationScale.closedAt)} 冻结；突破缓冲 {price(wedge.invalidation.buffer)}</small></td></tr>}
      <tr><th scope="row">数学交点</th><td>{time(geometry.apexTime)}<small>只为收敛几何，不是时间转折预测</small></td></tr>
      <tr><th scope="row">形成量后半 / 前半</th><td>{geometry.formationVolume.ratio === undefined ? '量数据不足' : `${geometry.formationVolume.ratio.toFixed(3)}倍 · ${geometry.formationVolume.contracted ? '达到' : '未达'}本地缩量阈值`}</td></tr>
      <tr><th scope="row">突破收盘</th><td>{breakout ? <>{time(breakout.closedAt)}<small>{breakout.direction === 'up' ? '上破' : '下破'}边沿 {price(breakout.boundary)}；收 {price(breakout.point.price)}</small></> : '尚未突破'}</td></tr>
      <tr><th scope="row">突破量 / 前20根均量</th><td>{breakout?.volume.ratio === undefined ? '暂无突破或量数据不足' : `${breakout.volume.ratio.toFixed(3)}倍 · ${breakout.volume.expanded ? '达到' : '未达'}本地放量阈值`}</td></tr>
      {wedge ? <>
        <tr><th scope="row">形状倾向</th><td>{wedge.family === 'rising' ? '偏空，观察下沿下破' : '偏多，观察上沿上破并检查放量'}<small>{matchesBias === undefined ? '尚未得到价格突破支持' : matchesBias ? '价格突破方向一致；不等于趋势反转确认' : '实际突破方向相反，形状倾向未获支持'}</small></td></tr>
        <tr><th scope="row">测算目标</th><td>楔形没有统一测算目标</td></tr>
      </> : <tr><th scope="row">冻结测算</th><td>{triangle?.breakout?.target === undefined ? '暂无有效测算位置' : <>{price(triangle.breakout.target)}<small>{triangle.breakout.reachedAt ? `后续K线于 ${time(triangle.breakout.reachedAt)} 已触及` : '几何参考，非必达价'}</small></>}</td></tr>}
    </tbody></table></div>
    <p>{wedge ? '两条同向斜边通过真实极值；形状倾向与实际突破分列，下降楔形的向上突破须单独检查量扩张。' : '水平边沿为首个真实极值，两锚点仅用于定义水平线；接触表保留实际极值。'}斜边按真实时间投影。首次突破后边界停止，不重新拟合或越过交点。{wedge ? '价格突破不直接确认延续或反转。' : '候选无测算目标。'}</p>
  </div>;
}
