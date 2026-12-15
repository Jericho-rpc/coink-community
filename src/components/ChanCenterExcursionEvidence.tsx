import { formatMarketEvidenceTime as time } from '../../shared/market-time';
import type { ChanCenterExcursions, ChanCenterUnit, ChartPoint } from '../../shared/chart';
import ChanUnitRangeEvidence from './ChanUnitRangeEvidence';
import ChanCenterStrengthEvidence from './ChanCenterStrengthEvidence';

const price = (value: number) => value.toLocaleString('en-US', { maximumFractionDigits: 8 });
const line = (unit: ChanCenterUnit) => <>{price(unit.from.price)} → {price(unit.to.price)}
  <small>{time(unit.from.time)} → {time(unit.to.time)}</small>
  <small>{time(unit.observedAt)} 单位依据可观测</small><ChanUnitRangeEvidence unit={unit}/></>;
const extreme = (point: ChartPoint, above: boolean) => <small>实际{above ? '最低' : '最高'} {price(point.price)} · {time(point.time)}</small>;

export default function ChanCenterExcursionEvidence({ monitor, firstSequence = 1, expanded = false }: { monitor: ChanCenterExcursions; firstSequence?: number; expanded?: boolean }) {
  if (monitor.rule !== 'confirmed-unit-excursions-v1') return null;
  return <details className="chan-center-excursions" open={expanded || undefined}>
    <summary>离开与回试记录 · {monitor.attempts.length}次端点越界</summary>
    <p>检查截至 {time(monitor.checkedAt)} 可观测的已确认输入；同一层独立记录，待确认末端不参与。</p>
    {!monitor.attempts.length && <p>未记录到形成后反向连接单位的端点越过固定核心边界；这不排除单位内部曾越界，也不代表实时价格仍在中枢内。</p>}
    {[...monitor.attempts.entries()].reverse().map(([i, attempt]) => <details key={i} open={expanded && monitor.attempts.length === 1 || undefined}>
      <summary>第{firstSequence + i}次 · {attempt.direction === 'up' ? '向上越过ZG' : '向下越过ZD'} {price(attempt.boundary)} · {attempt.retest ? attempt.retest.state === 'returned' ? '回试已触及核心' : attempt.laterReturn ? '回试在外，后续触及核心' : '已确认回试在核心外' : '等待已确认回试'}</summary>
      <div className="ai-comparison-scroll"><table aria-label={`中枢离开与回试证据 · 第${firstSequence + i}次`}><tbody>
        <tr><th scope="row">越界连接单位</th><td>{line(attempt.exit)}<small>含前置中枢依赖，{time(attempt.observedAt)} 可观测</small></td></tr>
        {attempt.retest ? <tr><th scope="row">紧接反向回试</th><td>{line(attempt.retest.unit)}
          {extreme(attempt.retest.extreme, attempt.direction === 'up')}
          <small>{price(attempt.retest.extreme.price)} {attempt.direction === 'up' ? attempt.retest.state === 'outside' ? '>' : '≤' : attempt.retest.state === 'outside' ? '<' : '≥'} {price(attempt.boundary)}；{attempt.retest.state === 'outside' ? '该单位实际覆盖范围保持在核心外' : '实际范围已触及核心，边界相等也计入'}</small>
          <small>{time(attempt.retest.observedAt)} 回试结果可观测</small>
        </td></tr> : <tr><th scope="row">紧接反向回试</th><td>尚无已确认单位，不以待确认末端补足</td></tr>}
        {attempt.laterReturn && <tr><th scope="row">首次后续触及单位</th><td>{line(attempt.laterReturn.unit)}
          {extreme(attempt.laterReturn.extreme, attempt.direction === 'up')}
          <small>{time(attempt.laterReturn.observedAt)} 可观测；极值时刻不等于首次穿越时刻</small>
        </td></tr>}
      </tbody></table></div>
      <ChanCenterStrengthEvidence attempt={attempt}/>
    </details>)}
    <p>离开单位是端点越界的反向连接段；“终止延伸的Z段”是紧接其后的同形成方向单位，两者分别记录。回试按实际覆盖高低点判断，不能仅凭连线端点判断未回中枢。此处未验证完整走势类型及次级别完成，不确认第三类买卖点或背驰；后续触及不会抹除此前回试在外的记录。</p>
  </details>;
}
