import { formatMarketEvidenceTime as time } from '../../shared/market-time';
import type { ChanCenterExpansion, ChanCenterUnit } from '../../shared/chart';
import { formatPrice as price } from '../../shared/price-format';
import ChanUnitRangeEvidence from './ChanUnitRangeEvidence';

const witness = (unit: ChanCenterUnit) => <>{price(unit.from.price)} → {price(unit.to.price)}
  <small>{time(unit.from.time)} → {time(unit.to.time)}</small>
  <small>{time(unit.observedAt)} 输入确认</small><ChanUnitRangeEvidence unit={unit}/></>;

export default function ChanExpansionEvidence({ expansion }: { expansion: ChanCenterExpansion }) {
  const first = expansion.first, overlap = first.overlap;
  return <details className="chan-expansion-evidence">
    <summary>扩张数值关系 · 首次成立依据</summary>
    <div className="ai-comparison-scroll"><table aria-label="中枢扩张数值关系首次成立依据"><tbody>
      <tr><th scope="row">本次输入层</th><td>{expansion.unitLevel === 0 ? '笔级对照' : `第${expansion.unitLevel}层线段`}</td></tr>
      <tr><th scope="row">两个固定核心</th><td>前 ZD {price(expansion.previous.low)} · ZG {price(expansion.previous.high)}
        <small>后 ZD {price(expansion.current.low)} · ZG {price(expansion.current.high)}</small></td></tr>
      <tr><th scope="row">首次可观测</th><td>{time(expansion.observedAt)}<small>按当步已纳入Z段，不使用后来延伸的范围。</small></td></tr>
      <tr><th scope="row">当步扩张条件</th><td>{expansion.side === 'above'
        ? <>后ZD &gt; 前ZG，且后DD {price(first.current.low)} ≤ 前GG {price(first.previous.high)}</>
        : <>后ZG &lt; 前ZD，且后GG {price(first.current.high)} ≥ 前DD {price(first.previous.low)}</>}</td></tr>
      {overlap && <tr><th scope="row">当步波动交叠</th><td>{overlap.low === overlap.high ? `仅接触 ${price(overlap.low)}` : `${price(overlap.low)}–${price(overlap.high)}`}
        <small>实际证据Z段交集 {price(overlap.witnessLow)}–{price(overlap.witnessHigh)}</small></td></tr>}
      <tr><th scope="row">前中枢证据Z段</th><td>{witness(first.witnesses.previous)}</td></tr>
      <tr><th scope="row">后中枢证据Z段</th><td>{witness(first.witnesses.current)}</td></tr>
      {expansion.preceding && <tr><th scope="row">上一可观测状态</th><td>{expansion.preceding.relation.endsWith('separated') ? '波动范围仍分离' : '见当步关系记录'}
        <small>{time(expansion.preceding.observedAt)}</small>
        {expansion.preceding.separation && <small>间隔 {price(expansion.preceding.separation.distance)}</small>}</td></tr>}
    </tbody></table></div>
    <p>这是同层结构中枢的扩张数值关系。波动交叠区不是高级别中枢的ZD/ZG；完整走势类型递归、走势终结和买卖点仍需独立确认。</p>
  </details>;
}
