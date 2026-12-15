import { formatMarketEvidenceTime as time } from '../../shared/market-time';
import type { RoundingTopGeometry } from '../../shared/chart';

const price = (value: number) => value.toLocaleString('en-US', { maximumFractionDigits: 8 });
const ratio = (value?: number) => value === undefined ? '量数据不足' : `${value.toFixed(3)}倍`;

export default function RoundingTopEvidence({ geometry: g }: { geometry: RoundingTopGeometry }) {
  const b = g.breakout;
  return <div className="ai-comparison rounding-top-evidence">
    <p>圆弧顶 · {b?.reachedAt ? '等幅参考已触及 · 历史结构' : b ? '局部收盘跌破' : '局部价格候选'} · 首次可观测：{time(g.observedAt)}</p>
    <div className="ai-comparison-scroll"><table aria-label="圆弧顶端点与量价依据"><thead><tr><th>项目</th><th>冻结依据</th></tr></thead><tbody>
      {([['起涨反应低点', g.leftLow], ['实际最高点', g.top], ['首次回落收盘', g.rollover]] as const).map(([name, p]) => <tr key={name}><th scope="row">{name}</th><td>{price(p.price)}<small>{time(p.time)}</small></td></tr>)}
      <tr><th scope="row">起点支撑</th><td>{price(g.support)}<small>固定取圆顶起点低价，不取回落段新低</small></td></tr>
      <tr><th scope="row">局部前涨势</th><td>两高：{g.priorTrend.highs.map(p => price(p.price)).join(' → ')}<small>两低：{g.priorTrend.lows.map(p => price(p.price)).join(' → ')}</small><small>起点前已确认；顶高于两前高，起点高于前低</small></td></tr>
      <tr><th scope="row">局部形态跨度</th><td>{g.dome.bars} 根<small>上行 {g.dome.advanceBars} 根 · 回落 {g.dome.declineBars} 根；回落全高的 {(g.dome.returnFraction * 100).toFixed(1)}%</small></td></tr>
      <tr><th scope="row">圆钝度筛选</th><td>顶部连续 {g.dome.crestBars} 根，最低 {g.dome.minimumCrestBars} 根<small>顶部带下界 {price(g.dome.crestFloor)}</small><small>{time(g.dome.crestFrom)} 至 {time(g.dome.crestTo)}</small></td></tr>
      <tr><th scope="row">回落急速筛选</th><td>最大单根收盘跌幅 {price(g.dome.largestDeclineStep)}<small>本地上限 {price(g.dome.maximumDeclineStep)}，为全高1/4；非通用教科书阈值</small></td></tr>
      <tr><th scope="row">形成量</th><td>顶部 / 前1/3：{ratio(g.formationVolume.crestToAdvance)}<small>后1/3 / 顶部：{ratio(g.formationVolume.declineToCrest)}</small><small>只描述实际均量，不代表完整量价确认</small></td></tr>
      <tr><th scope="row">形成时 ATR(14)</th><td>{price(g.formationScale.atr)}<small>{time(g.formationScale.closedAt)} 冻结；缓冲 {price(g.invalidation.buffer)}</small></td></tr>
      <tr><th scope="row">后续跌破收盘</th><td>{b ? <>{price(b.point.price)}<small>{time(b.closedAt)}，跌破 {price(b.boundary)} 减缓冲</small></> : '尚未随后收盘跌破起点支撑及缓冲'}</td></tr>
      <tr><th scope="row">突破量 / 前20根</th><td>{b ? ratio(b.volume.ratio) : '暂无突破'}{b?.volume.ratio !== undefined && <small>{b.volume.expanded ? '达到' : '未达'}本地1.5倍量阈值</small>}</td></tr>
      <tr><th scope="row">选用等幅参考</th><td>{b?.target === undefined ? b ? '计算不为正价，未输出目标' : '候选没有目标' : <>{price(g.support)} − ({price(g.top.price)} − {price(g.leftLow.price)}) = {price(b.target)}<small>{b.reachedAt ? `${time(b.reachedAt)} 后续已触及，仅为历史观察` : '选用的几何规划方法，非必达价'}</small></>}</td></tr>
      <tr><th scope="row">{b ? '突破后观察到期' : '候选观察到期'}</th><td>{time(b ? b.closedAt + g.invalidation.retentionBars * (b.closedAt - b.point.time) : g.invalidation.expiresAt)}<small>冻结顶部边界 {price(g.invalidation.topCeiling)}</small></td></tr>
    </tbody></table></div>
    <p>这是具有前涨势的局部倒U筛选，不能以局部根数代替教科书长期顶部。轮廓连接实际K线高点；任何随后影线越过冻结顶部边界撤下，候选到期或突破后连续两根收回支撑上方（计冻结缓冲）、超过80根也撤下。突破只确认价格条件，等幅参考触及仅从下一根观察。</p>
  </div>;
}
