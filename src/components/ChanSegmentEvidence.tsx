import { formatMarketEvidenceTime as time } from '../../shared/market-time';
import type { ChanFeatureSequence, ChanSegmentGeometry } from '../../shared/chart';
import ChanUnitRangeEvidence from './ChanUnitRangeEvidence';

const price = (value: number) => value.toLocaleString('en-US', { maximumSignificantDigits: 8 });

function SequenceEvidence({ sequence, name, unit }: { sequence: ChanFeatureSequence; name: string; unit: '笔' | '段' }) {
  return <div className="chan-feature-sequence">
    <p>{name}：{sequence.formed ? `${sequence.fractal === 'top' ? '顶' : '底'}特征分型已形成` : '尚无完整特征分型'}；{sequence.allInputsFixed ? '已使用的输入均定型' : '仍依赖待定输入'}。</p>
    <div className="ai-comparison-scroll" role="region" tabIndex={0} aria-label={`${name}的明细，可横向滚动`}><table aria-label={`${name}的包含处理与原始端点`}><thead><tr><th>特征元素</th><th>处理后区间</th><th>原始输入</th></tr></thead><tbody>
      {sequence.elements.map((element, i) => <tr key={i}>
        <th scope="row">{['左', '中', '右'][i] ?? i + 1}</th>
        <td>{price(element.low)}–{price(element.high)}<small>{element.members.length}个{unit}{element.members.length > 1 ? '经包含处理合并' : ''}</small>
          {element.members.length > 1 && element.mergeDirection && <small>{element.mergeDirection === 'up' ? '向上' : '向下'}合并：高低点均取{element.mergeDirection === 'up' ? '较高' : '较低'}值</small>}</td>
        <td><details><summary>查看{element.members.length}个输入{unit}</summary>{element.members.map((member, j) => <p key={j}>
          {price(member.from.price)} → {price(member.to.price)}<small>{time(member.from.time)} → {time(member.to.time)}</small>
          <ChanUnitRangeEvidence unit={member}/>
          <small>{member.tentative ? '待定' : '已定型'} · {time(member.observedAt)} 可观测</small>
        </p>)}</details></td>
      </tr>)}
    </tbody></table></div>
    {sequence.breakRequired && <p>{sequence.breakWitness ? <>
      实际突破依据：{sequence.fractal === 'top' ? '低点' : '高点'} {price(sequence.breakWitness.extreme)} {sequence.fractal === 'top' ? '<' : '>'} {price(sequence.breakWitness.threshold)}。
      <small>该{unit}：{price(sequence.breakWitness.unit.from.price)} → {price(sequence.breakWitness.unit.to.price)}；{time(sequence.breakWitness.unit.to.time)} 结束</small>
      <ChanUnitRangeEvidence unit={sequence.breakWitness.unit}/>
      <small>{sequence.breakWitness.unit.tentative ? '该输入仍待定，不能确认线段' : '该输入已定型'} · {time(sequence.breakWitness.unit.observedAt)} 可观测</small>
    </> : '尚无满足本版本实际突破检查的依据，不能确认线段。'}</p>}
  </div>;
}

export default function ChanSegmentEvidence({ geometry }: { geometry: ChanSegmentGeometry }) {
  const unit = geometry.level === 1 ? '笔' : '段';
  return <div className="chan-segment-evidence">
    {geometry.segments.map((segment, i) => <details className="chan-strength-leg" key={i}>
      <summary>第{i + 1}段 · 特征序列确认明细 · {segment.confirmation === 'pending' ? '待确认' : '已确认'}</summary>
      <ChanUnitRangeEvidence unit={segment}/>
      {segment.proof ? <>
        <SequenceEvidence sequence={segment.proof.primary} name="第一特征序列" unit={unit}/>
        <p>{segment.proof.gap ? <>第一序列左、中元素有价格区间缺口：{price(segment.proof.gap.low)}–{price(segment.proof.gap.high)}；须继续检查反向特征分型。</> : '第一序列左、中元素无价格区间缺口；按无缺口条件检查。'}此处是特征元素的区间关系，不是K线跳空。</p>
        {segment.proof.gap && (segment.proof.reverse ? <>
          <SequenceEvidence sequence={segment.proof.reverse} name="反向特征序列" unit={unit}/>
          <p>第二序列按正常包含处理；{segment.proof.reverse.inclusionRule === 'ordinary-v2' ? '保留各元素的合并方向和处理后区间，分型的高低点均须严格高于或低于两侧。' : '本历史图形未保存逐元素合并规则，保留原始依据与状态。'}形成相反特征分型后不再区分其自身有无缺口，不继续等待第三个分型。所用输入仍须定型。</p>
        </> : <p>反向序列输入不足，尚不能确认缺口情形的线段终结。</p>)}
        <p>本次检查截至输入端点 {time(segment.proof.evidenceThrough)}；全部依据可观测于 {time(segment.proof.observedAt)}。{segment.confirmation === 'pending' ? '这是待确认依据的观察时间，不是线段确认时间。' : '确认时间在历史线段端点之后，不能回写为当时已知。'}</p>
      </> : <p>本图形未保存完整特征序列明细，保留原有{segment.confirmation === 'pending' ? '待确认' : '确认'}状态，不补造依据。</p>}
    </details>)}
  </div>;
}
