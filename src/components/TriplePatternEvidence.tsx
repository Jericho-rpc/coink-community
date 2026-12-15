import { formatMarketEvidenceTime as time } from '../../shared/market-time';
import type { TriplePatternGeometry } from '../../shared/chart';

const price = (value: number) => value.toLocaleString('en-US', { maximumFractionDigits: 8 });
export default function TriplePatternEvidence({ geometry: g }: { geometry: TriplePatternGeometry }) {
  const names = g.direction === 'top' ? ['峰1', '谷1', '峰2', '谷2', '峰3'] : ['谷1', '峰1', '谷2', '峰2', '谷3'];
  return <div className="ai-comparison">
    <p>三重{g.direction === 'top' ? '顶' : '底'}价格结构 · {g.breakout ? '收盘价格突破已确认' : '中性候选，等待颈线突破'}</p>
    <div className="ai-comparison-scroll"><table aria-label="三重顶底冻结依据"><thead><tr><th>项目</th><th>本次依据</th></tr></thead><tbody>
      {g.turns.map((p, i) => <tr key={i}><th scope="row">{names[i]}</th><td>{price(p.price)}<small>{time(p.time)}</small></td></tr>)}
      <tr><th scope="row">五点可观测</th><td>{time(g.observedAt)}<small>第三峰谷右侧两根收盘后</small></td></tr>
      <tr><th scope="row">形成时 ATR(14)</th><td>{price(g.formationScale.atr)}<small>{time(g.formationScale.closedAt)} 冻结</small></td></tr>
      <tr><th scope="row">三峰谷极差 / 完整高度</th><td>{price(g.endpointSpread)} / {price(g.height)}</td></tr>
      <tr><th scope="row">水平颈线来源</th><td>{price(g.neckline)}<small>两处间歇{g.direction === 'top' ? '低点中的最低' : '高点中的最高'}点 · {time(g.necklineSource.time)}</small></td></tr>
      <tr><th scope="row">局部前趋势</th><td>{g.priorTrend.status === 'supported' ? '高低点同向推进条件通过' : g.priorTrend.status === 'insufficient' ? '前序确认拐点不足' : '高低点未同向推进'}
        <small>前高：{g.priorTrend.highs.length ? g.priorTrend.highs.map(p => price(p.price)).join(' → ') : '不足'}；前低：{g.priorTrend.lows.length ? g.priorTrend.lows.map(p => price(p.price)).join(' → ') : '不足'}</small></td></tr>
      <tr><th scope="row">形成期均量比较</th><td>{g.formationVolume.ratio === undefined ? '量数据不足' : <>{g.formationVolume.ratio.toFixed(3)}倍 · {g.formationVolume.contracted ? '满足' : '未达'}本地≤0.85缩量条件</>}
        <small>后{g.formationVolume.lateBars}根 / 前{g.formationVolume.earlyBars}根；只比较形成区间两段均量</small></td></tr>
      <tr><th scope="row">突破收盘</th><td>{g.breakout ? <>{price(g.breakout.point.price)}<small>{time(g.breakout.closedAt)}</small></> : '尚未突破'}</td></tr>
      <tr><th scope="row">突破量 / 前20根均量</th><td>{g.volume.ratio === undefined ? '尚无突破或量数据不足' : `${g.volume.ratio.toFixed(3)}倍 · ${g.volume.expanded ? '达到' : '未达'}本地1.5倍阈值`}</td></tr>
      <tr><th scope="row">冻结等幅测算</th><td>{g.breakout?.target === undefined ? '暂无有效测算位置' : <>{price(g.neckline)} {g.direction === 'top' ? '−' : '+'} {price(g.height)} = {price(g.breakout.target)}
        <small>{g.breakout.reachedAt ? `后续K线于 ${time(g.breakout.reachedAt)} 已触及；历史观察` : '完整几何高度参考，非必达价'}</small></>}</td></tr>
      <tr><th scope="row">冻结外侧边界 / 缓冲</th><td>{price(g.invalidation.outerBoundary)} / {price(g.invalidation.buffer)}</td></tr>
      <tr><th scope="row">本地观察到期</th><td>{time(g.invalidation.expiresAt)}</td></tr>
    </tbody></table></div>
    <p>颈线取实际最高／最低间歇点并保持水平。分型位置早于可观测时间，不追认五点确认前的突破或目标；只从突破下一根观察目标触及。</p>
    <p>实线只表示本地收盘突破。前趋势、形成期均量和突破量分别核验；尚未检验每次涨跌量能或教科书3–6个月反转。点数图三重突破是不同形态。</p>
  </div>;
}
