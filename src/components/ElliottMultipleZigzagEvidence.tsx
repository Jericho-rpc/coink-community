import { formatMarketEvidenceTime as time } from '../../shared/market-time';
import type { ElliottGeometry } from '../../shared/chart';
import ElliottSubdivisionEvidence from './ElliottSubdivisionEvidence';

const price = (n: number) => n.toLocaleString('en-US', { maximumSignificantDigits: 12 });
export default function ElliottMultipleZigzagEvidence({ geometry }: { geometry: ElliottGeometry }) {
  const multiple = geometry.multipleZigzag;
  if (!multiple) return null;
  return <div className="ai-comparison">
    <p>{multiple.count === 2 ? '双重锯齿 W–X–Y' : '三重锯齿 W–X₁–Y–X₂–Z'} · 全部组成与各自一级5–3–5匹配</p>
    <div className="ai-comparison-scroll"><table aria-label="多重锯齿组成与独立冻结依据"><thead><tr><th>组成浪</th><th>真实ABC端点</th><th>冻结依据</th></tr></thead><tbody>
      {multiple.parts.map(p => <tr key={p.wave}><th scope="row">{multiple.count === 2 && p.wave === 'X1' ? 'X' : p.wave}<small>{p.points[3].price > p.points[0].price ? '上行' : '下行'} · 简单锯齿</small></th>
        <td>{p.points.map(point => price(point.price)).join(' → ')}<small>0 → A → B → C；首尾与相邻组成完全衔接</small></td>
        <td>{time(p.observedAt)}<small>ATR(14) {price(p.formationScale.atr)}；每腿至少 {price(p.formationScale.atr * .25)}</small><small>拐点宽度 {p.pivotWidth}；浮点容差 {price(p.priceTolerance)}</small></td></tr>)}
    </tbody></table></div>
    {multiple.parts.map(p => <details key={p.wave}><summary>{p.wave}组成浪 · 真实内部5–3–5</summary><ElliottSubdivisionEvidence subdivisions={p.subdivisions}/></details>)}
    <p>X未完全回撤前一W/Y，Y/Z逐次超过前一顺向组成终点；这是当前支持的局部分类口径。每段冻结于自己的首次可观测时点，直到 {time(geometry.observedAt)} 才能建立整个组成关系。</p>
    <p>更大浪级位置待核验。当前X只解析简单锯齿，平台/三角/复合X、混合双重三/三重三及更深递归未解析；这些图形不确认调整终结或反转。</p>
  </div>;
}
