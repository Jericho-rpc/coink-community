import { formatMarketEvidenceTime as time } from '../../shared/market-time';
import type { ChanCenterGeometry, ChanCenterUnit, ChartPoint } from '../../shared/chart';
import ChanUnitRangeEvidence from './ChanUnitRangeEvidence';
import ChanExpansionEvidence from './ChanExpansionEvidence';

type Previous = NonNullable<NonNullable<ChanCenterGeometry['detail']>['previous']>;
const relationNames = { 'above-separated': '后中枢在上，波动范围分离', 'below-separated': '后中枢在下，波动范围分离',
  'ranges-overlap': '核心分离，波动范围接触或重叠', 'cores-touch': '核心边界相接', 'cores-overlap': '核心有正宽重叠' };
const price = (v: number) => v.toLocaleString('en-US', { maximumFractionDigits: 8 });
const range = (low: number, high: number) => low === high ? `仅接触价格 ${price(low)}` : `${price(low)}–${price(high)}`;
const witness = (unit: ChanCenterUnit) => <>{price(unit.from.price)} → {price(unit.to.price)}
  <small>{time(unit.from.time)} → {time(unit.to.time)}</small><small>{time(unit.observedAt)} 可观测</small><ChanUnitRangeEvidence unit={unit}/></>;

export default function ChanCenterRelationEvidence({ previous, points }: { previous: Previous; points: ChartPoint[] }) {
  const comparison = previous.comparison;
  if (comparison?.rule !== 'z-wave-relations-v1' || !comparison.steps.length) return null;
  const final = comparison.steps.at(-1)!, first = comparison.steps.find(s => s.relation === final.relation)!;
  const above = Math.min(...points.map(p => p.price)) > previous.high;
  const below = Math.max(...points.map(p => p.price)) < previous.low;
  return <details className="chan-center-relations">
    <summary>同层中枢关系证据 · {comparison.steps.length}次观测</summary>
    <p>{relationNames[final.relation]}。本次划分中最早可观测于{time(first.observedAt)}；完整当前范围可观测于{time(final.observedAt)}。</p>
    <div className="ai-comparison-scroll"><table aria-label="同层中枢波动范围比较证据"><tbody>
      <tr><th scope="row">前中枢 DD–GG</th><td>{range(final.previous.low, final.previous.high)}<small>{final.previous.units}个已纳入同向Z段</small></td></tr>
      <tr><th scope="row">后中枢 DD–GG</th><td>{range(final.current.low, final.current.high)}<small>{final.current.units}个已纳入同向Z段</small></td></tr>
      {final.overlap && <>
        <tr><th scope="row">波动范围交集</th><td>{range(final.overlap.low, final.overlap.high)}<small>这是两个DD–GG范围的交集，不是新高级别中枢的核心。</small></td></tr>
        <tr><th scope="row">实际证据段的交集</th><td>{range(final.overlap.witnessLow, final.overlap.witnessHigh)}</td></tr>
      </>}
      {final.separation && <tr><th scope="row">波动范围间隔</th><td>{range(final.separation.low, final.separation.high)}<small>距离 {price(final.separation.distance)}；这是两范围之间的空隙。</small></td></tr>}
      <tr><th scope="row">前中枢证据 Z 段</th><td>{witness(final.witnesses.previous)}</td></tr>
      <tr><th scope="row">后中枢证据 Z 段</th><td>{witness(final.witnesses.current)}</td></tr>
      {above && <tr><th scope="row">本次比较</th><td>后ZD &gt; 前ZG；后DD {final.relation === 'above-separated' ? '>' : '≤'} 前GG<small>{price(final.current.low)} {final.relation === 'above-separated' ? '>' : '≤'} {price(final.previous.high)}</small></td></tr>}
      {below && <tr><th scope="row">本次比较</th><td>后ZG &lt; 前ZD；后GG {final.relation === 'below-separated' ? '<' : '≥'} 前DD<small>{price(final.current.high)} {final.relation === 'below-separated' ? '<' : '≥'} {price(final.previous.low)}</small></td></tr>}
    </tbody></table></div>
    {previous.expansion && <ChanExpansionEvidence expansion={previous.expansion}/>}
    <details>
      <summary>逐步关系记录</summary>
      <div className="ai-comparison-scroll"><table aria-label="同层中枢关系观测记录"><thead><tr><th>可观测时间</th><th>当步关系</th></tr></thead><tbody>
        {comparison.steps.map((step, i) => <tr key={i}><td>{time(step.observedAt)}</td><td>{relationNames[step.relation]}
          <small>前DD–GG {range(step.previous.low, step.previous.high)} · {step.previous.units}个Z段</small>
          <small>后DD–GG {range(step.current.low, step.current.high)} · {step.current.units}个Z段</small>
          {step.overlap && <small>交集 {range(step.overlap.low, step.overlap.high)}</small>}
          {step.separation && <small>间隔距离 {price(step.separation.distance)}</small>}
        </td></tr>)}
      </tbody></table></div>
    </details>
    <p>{final.relation === 'ranges-overlap' ? '满足核心分离、波动接触或重叠的数值条件。' : final.relation.endsWith('separated') ? '当前波动范围分离。' : '当前核心相接或重叠，不套用核心分离时的扩展条件。'}
      此处输入为同层笔或线段结构；尚未完成严格走势类型递归，不能据此确认高级别中枢、完整趋势、背驰或买卖点。后续新Z段只更新后续记录，底层划分重算时全链重算。</p>
  </details>;
}
