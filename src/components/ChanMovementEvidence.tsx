import { formatMarketEvidenceTime as time } from '../../shared/market-time';
import type { ChanMovementGeometry } from '../../shared/chart';
import { chanMovementNames } from '../../shared/chart';
import { formatPrice } from '../../shared/price-format';
import ChanUnitRangeEvidence from './ChanUnitRangeEvidence';
import ChanStrengthEvidence from './ChanStrengthEvidence';
import ChanMacdMiddleEvidence from './ChanMacdMiddleEvidence';
import { chanMovementPartName } from '../../shared/chan-movement';
import ChanExpansionEvidence from './ChanExpansionEvidence';

const relationNames = { 'above-separated': '在前中枢上方且波动分离', 'below-separated': '在前中枢下方且波动分离',
  'ranges-overlap': '核心分离，波动相接或重叠', 'cores-touch': '核心边界相接', 'cores-overlap': '核心重叠' };

export default function ChanMovementEvidence({ geometry: movement }: { geometry: ChanMovementGeometry }) {
  const decomposition = movement.decomposition, pair = decomposition?.lastCenter;
  const before = pair && decomposition.parts[pair.beforePartIndex], after = pair && decomposition.parts[pair.afterPartIndex];
  return <div className="ai-comparison chan-movement-evidence">
    <p>第{movement.level}层递归走势候选 · {chanMovementNames[movement.classification]}候选</p>
    <p>外边界使用第{movement.boundary.segmentLevel}层特征序列线段，{movement.checks.boundaryFixed ? '边界依据已齐备' : '边界仍待确认'}。这只描述结构分类，完整走势是否终结尚未核验。</p>
    <div className="ai-comparison-scroll"><table aria-label="递归走势候选结构依据"><tbody>
      <tr><th scope="row">依据可观测时间</th><td>{time(movement.observedAt)}</td></tr>
      <tr><th scope="row">内部连续输入</th><td>{movement.children.length}个 · 已确认{movement.checks.fixedInputs}个</td></tr>
      <tr><th scope="row">边界内中枢</th><td>{movement.centers.length}个<small>在本候选边界内重新计算，没有直接引用跨出边界的全图中枢。</small></td></tr>
      <tr><th scope="row">中枢形成方向</th><td>{movement.centerDirection === 'up' ? '向上' : '向下'}Z段<small>与外层运动方向相反；进入段不作为初始中枢Z段，离开连接段不作为下一中枢Z段。</small></td></tr>
      <tr><th scope="row">子层分类</th><td>{movement.checks.childrenClassified ? '已有必要结构分类' : '仍有待分类子结构'}<small>基底为第一层线段，不表示其为已完成走势类型。</small></td></tr>
      <tr><th scope="row">多中枢同向分离</th><td>{movement.checks.centersAligned === null ? '中枢不足两个，不作趋势比较' : movement.checks.centersAligned ? '全部满足本候选方向的DD/GG严格分离条件' : '不满足；不归为单向趋势'}</td></tr>
    </tbody></table></div>
    {decomposition && <details open>
      <summary>进入、中枢、连接与离开 · {decomposition.parts.length}个连续区间</summary>
      <div className="ai-comparison-scroll"><table aria-label="递归走势候选连续组成"><thead><tr><th>组成</th><th>端点与实际区间</th><th>状态与依据时间</th></tr></thead><tbody>
        {decomposition.parts.map((part, index) => <tr key={index}><th scope="row">{chanMovementPartName(part)}<small>输入{part.inputStart + 1}–{part.inputEnd + 1}</small></th>
          <td>{formatPrice(part.from.price)} → {formatPrice(part.to.price)}<small>{time(part.from.time)} → {time(part.to.time)}</small><ChanUnitRangeEvidence unit={part}/></td>
          <td>{part.tentative ? '包含待确认输入' : '输入已确认'}<small>{time(part.observedAt)}</small>
            {part.strength && <small>MACD同向面积 {part.strength.macd.status === 'available' ? formatPrice(part.strength.macd.directionArea) : '预热不足'}</small>}</td></tr>)}
      </tbody></table></div>
      <p>各区间逐条覆盖原始输入，无遗漏或重复；相邻区间只共用边界点。表中时间表示该区间输入已确认；组成归属依据整项候选的可观测时间，不能回填到较早端点。进入、连接和离开均可由多个输入组成。</p>
      {pair && before && after ? <details>
        <summary>最后中枢两侧组成的力度对照</summary>
        <p>比较{chanMovementPartName(before)}与{chanMovementPartName(after)}。两中枢 a+A+b+B+c 结构取 b 与 c；不跨过 A 改用 a。</p>
        <ChanStrengthEvidence legs={[before, after]} comparison={pair.comparison} unit="组成区间"/>
        <ChanMacdMiddleEvidence middle={pair.middle}/>
      </details> : <p>最后中枢两侧尚未同时具备已确认、同向且非零长度的组成区间，未作两侧力度比较。</p>}
      <p>组成划分和数值对照不确认完整走势终结；所有输入已确认也不等于各组成都是完整次级别走势类型。</p>
    </details>}
    {movement.centers.length > 0 && <details>
      <summary>内部中枢 · {movement.centers.length}个</summary>
      <div className="ai-comparison-scroll"><table aria-label="递归走势候选内部中枢"><thead><tr><th>中枢</th><th>范围与关系</th><th>可观测时间</th></tr></thead><tbody>
        {movement.centers.map((center, index) => <tr key={index}><th scope="row">{index + 1}<small>输入{center.inputStart + 1}–{center.inputEnd + 1}</small></th>
          <td>ZD {formatPrice(center.low)} · ZG {formatPrice(center.high)}<small>DD {formatPrice(center.zLow)} · GG {formatPrice(center.zHigh)}</small>
            {center.relation && <small>{relationNames[center.relation]}</small>}</td>
          <td>{time(center.observedAt)}<small>初次形成于{time(center.formedAt)}</small></td></tr>)}
      </tbody></table></div>
    </details>}
    {!!movement.expansionClusters?.length && <details>
      <summary>相邻中枢扩张分组 · {movement.expansionClusters.length}组</summary>
      {movement.expansionClusters.map((cluster, index) => <div key={index}>
        <p>第{index + 1}组 · {cluster.memberIndices.map(member => `中枢${member + 1}`).join('、')}
          <small>{time(cluster.formedAt)} 全部连接已可观测</small></p>
        {cluster.links.map(link => <div key={link.currentIndex}>
          <p>中枢{link.previousIndex + 1}与中枢{link.currentIndex + 1}</p>
          <ChanExpansionEvidence expansion={link.expansion}/>
        </div>)}
      </div>)}
      <p>仅连接本候选内相邻且已满足扩张数值关系的中枢；分离处断开。多组两两交叠不保证全组存在共同价格交集，不补造统一高级别核心。</p>
    </details>}
    <details>
      <summary>子结构 · {movement.children.length}个</summary>
      <div className="ai-comparison-scroll"><table aria-label="递归走势候选子结构"><thead><tr><th>输入</th><th>真实端点与区间</th><th>状态与依据时间</th></tr></thead><tbody>
        {movement.children.map((child, index) => <tr key={index}><th scope="row">{index + 1}<small>第{child.segmentLevel}层{child.source === 'segment' ? '线段' : '走势候选'}</small></th>
          <td>{formatPrice(child.from.price)} → {formatPrice(child.to.price)}<small>{time(child.from.time)} → {time(child.to.time)}</small><ChanUnitRangeEvidence unit={child}/></td>
          <td>{child.tentative ? '边界待确认' : '边界已确认'}{child.classification && <small>{chanMovementNames[child.classification]}候选</small>}<small>{time(child.observedAt)}</small></td></tr>)}
      </tbody></table></div>
    </details>
    {movement.unresolved.map((reason, index) => <p key={index}>{reason}</p>)}
  </div>;
}
