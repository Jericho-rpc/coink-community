import { formatMarketEvidenceTime as time } from '../../shared/market-time';
import type { ChanExcursionGeometry } from '../../shared/chart';
import { formatPrice } from '../../shared/price-format';
import ChanCenterExcursionEvidence from './ChanCenterExcursionEvidence';

export default function ChanExcursionEvidence({ geometry }: { geometry: ChanExcursionGeometry }) {
  const { center } = geometry;
  return <div className="ai-comparison chan-center-evidence">
    <p>{center.unitLevel === 0 ? '笔级对照' : `第${center.unitLevel}层线段`}中枢 · 第{geometry.sequence}次离开与首次回试</p>
    <div className="ai-comparison-scroll"><table aria-label="离开与首次回试的原中枢"><tbody>
      <tr><th scope="row">原中枢固定核心</th><td>ZD {formatPrice(center.low)} · ZG {formatPrice(center.high)}</td></tr>
      <tr><th scope="row">原中枢起点</th><td>{time(center.from)}<small>{time(center.formedAt)} 初次成立</small></td></tr>
      <tr><th scope="row">当前记录可观测</th><td>{time(geometry.observedAt)}</td></tr>
    </tbody></table></div>
    <p>连线使用结构端点；菱形表示回试实际范围的最低或最高点，两者可以不同。菱形时间是实际极值所在K线，不是首次穿越边界的时刻。</p>
    <ChanCenterExcursionEvidence monitor={{ rule: 'confirmed-unit-excursions-v1', checkedAt: geometry.checkedAt, attempts: [geometry.attempt] }} firstSequence={geometry.sequence} expanded/>
  </div>;
}
