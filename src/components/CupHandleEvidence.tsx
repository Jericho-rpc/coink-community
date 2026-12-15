import { formatMarketEvidenceTime as time } from '../../shared/market-time';
import type { CupHandleGeometry } from '../../shared/chart';

const price = (value: number) => value.toLocaleString('en-US', { maximumFractionDigits: 8 });
const percent = (value: number) => `${(value * 100).toFixed(1)}%`;

export default function CupHandleEvidence({ geometry: g }: { geometry: CupHandleGeometry }) {
  const b = g.breakout;
  return <div className="ai-comparison cup-handle-evidence">
    <p>正向杯柄 · {b?.reachedAt ? '测算已触及 · 历史结构' : b ? '局部收盘突破' : '局部价格候选'} · 首次可观测：{time(g.observedAt)}</p>
    <div className="ai-comparison-scroll"><table aria-label="杯柄形态端点与量价依据"><thead><tr><th>项目</th><th>冻结依据</th></tr></thead><tbody>
      {([['左杯沿', g.leftRim], ['杯底', g.bottom], ['右杯沿', g.rightRim], ['柄底', g.handleLow]] as const).map(([name, p]) => <tr key={name}><th scope="row">{name}</th><td>{price(p.price)}<small>{time(p.time)}</small></td></tr>)}
      <tr><th scope="row">杯沿阻力 / 测算高度</th><td>{price(g.resistance)} / {price(g.height)}<small>阻力取较高杯沿；高度为右沿减杯底</small></td></tr>
      <tr><th scope="row">圆钝杯底筛选</th><td>杯宽 {g.cup.bars} 根；底部连续驻留 {g.cup.floorBars} 根<small>底部上界 {price(g.cup.floorCeiling)}，本地最低要求 {g.cup.minimumFloorBars} 根；并非完整视觉识别</small></td></tr>
      <tr><th scope="row">局部前涨势</th><td>两高：{g.priorTrend.highs.map(p => price(p.price)).join(' → ')}<small>两低：{g.priorTrend.lows.map(p => price(p.price)).join(' → ')}</small><small>前涨幅 {price(g.priorTrend.advance)}；左沿至杯底回撤占 {percent(g.priorTrend.retracement)}，上限 2/3</small></td></tr>
      <tr><th scope="row">柄部回撤</th><td>{percent(g.handle.retracement)} · 形成 {g.handle.bars} 根<small>右沿至柄底 / 右沿至杯底，上限 1/3</small></td></tr>
      <tr><th scope="row">柄量 / 杯量</th><td>{g.handle.volumeRatioToCup === undefined ? '量数据不足' : `${g.handle.volumeRatioToCup.toFixed(3)}倍`}<small>实际均量比较，不等于突破放量</small></td></tr>
      <tr><th scope="row">形成时 ATR(14)</th><td>{price(g.formationScale.atr)}<small>{time(g.formationScale.closedAt)} 冻结；突破缓冲 {price(g.invalidation.buffer)}</small></td></tr>
      <tr><th scope="row">突破收盘</th><td>{b ? <>{time(b.closedAt)}<small>上破 {price(b.boundary)}；收 {price(b.point.price)}</small></> : '尚未上破较高杯沿及缓冲'}</td></tr>
      <tr><th scope="row">突破量 / 前20根均量</th><td>{b?.volume.ratio === undefined ? '暂无突破或量数据不足' : `${b.volume.ratio.toFixed(3)}倍 · ${b.volume.expanded ? '达到' : '未达'}本地1.5倍阈值`}</td></tr>
      <tr><th scope="row">冻结测算</th><td>{b?.target === undefined ? '候选没有目标' : <>{price(b.boundary)} + ({price(g.rightRim.price)} − {price(g.bottom.price)}) = {price(b.target)}<small>{b.reachedAt ? `${time(b.reachedAt)} 后续已触及，仅为历史观察` : '几何参考，非必达价'}</small></>}</td></tr>
      <tr><th scope="row">{b ? '突破后观察到期' : '候选观察到期'}</th><td>{time(b ? b.closedAt + g.invalidation.retentionBars * (b.closedAt - b.point.time) : g.invalidation.expiresAt)}<small>{b ? `突破后最多 ${g.invalidation.retentionBars} 根` : `右沿后最多 ${g.invalidation.maxHandleBars} 根`}；最大柄回撤边界 {price(g.invalidation.handleFloor)}</small></td></tr>
    </tbody></table></div>
    <p>轮廓连接实际K线端点与杯内低点，不拟合虚构弧线。突破只确认价格条件；量能与局部前涨势不能保证趋势延续。候选柄部过深或到期撤下；突破后连续两根收回阻力下方、收盘跌破原柄底（均计冻结缓冲）或超过80根撤下。目标触及仅从突破下一根观察。</p>
  </div>;
}
