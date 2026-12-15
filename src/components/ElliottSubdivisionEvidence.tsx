import { formatMarketEvidenceTime as time } from '../../shared/market-time';
import { type ElliottSubdivisionGeometry, type ElliottSubdivisions, type ElliottSubdivisionLeg } from '../../shared/chart';
import { elliottSubdivisionLabel } from '../../shared/elliott-labels';

const price = (value: number) => value.toLocaleString('en-US', { maximumFractionDigits: 8 });
const reasons: Record<ElliottSubdivisionLeg['scans'][number]['outcome'], string> = {
  matched: '必要条件匹配', 'endpoint-unresolved': '未解析到完整首尾', 'count-mismatch': '交替段数不匹配',
  'price-rule-mismatch': '价格必要条件不匹配', 'amplitude-insufficient': '幅度或ATR不足', 'ambiguous-order': '同根双侧极值顺序未知',
};
export default function ElliottSubdivisionEvidence({ subdivisions: s }: { subdivisions: ElliottSubdivisions }) {
  const matched = s.legs.filter(leg => leg.state === 'matched').length;
  return <>
    <p>一级子浪核验 · {s.expected.join('–')} · {matched}/{s.legs.length}段必要条件匹配。核验停留在外层首次可观测时点 {time(s.checkedAt)}。</p>
    <div className="ai-comparison-scroll"><table aria-label="艾略特一级子浪核验"><thead><tr><th>外层腿</th><th>预期段数</th><th>实际结果</th></tr></thead><tbody>
      {s.legs.map(leg => <tr key={leg.wave}><th scope="row">{leg.wave}浪<small>{price(leg.from.price)} → {price(leg.to.price)}</small></th><td>{leg.expected}</td><td>{leg.match ? <>一级必要条件匹配<small>拐点宽度 {leg.match.pivotWidth} · {leg.match.points.length - 1}段</small><small>{time(leg.match.observedAt)}可观测</small></> : <>未解析<small>不能据此断言浪型必然无效</small></>}</td></tr>)}
    </tbody></table></div>
    {s.legs.map(leg => <details key={leg.wave}><summary>{leg.wave}浪 · 核验端点与扫描依据</summary>
      {leg.match && <><p>{leg.match.pointLabels.map((label, index) => `${label} ${price(leg.match!.points[index].price)}`).join(' → ')}</p><p>该腿内部形成时ATR(14) {price(leg.match.formationScale.atr)}；最小单腿 {price(leg.match.formationScale.atr * .25)}。</p></>}
      <ul>{leg.scans.map(scan => <li key={scan.pivotWidth}>左右各{scan.pivotWidth}根 · {scan.pivots}个交替端点 · {reasons[scan.outcome]}</li>)}</ul>
    </details>)}
    <p>只核对额外一层端点数量及必要价格条件；三段采用简单ABC、五段采用非截短非对角线条件，不解析其他组合。全部匹配仍为候选，不代表完整推动浪、调整终结或反转确认。</p>
  </>;
}

export function ElliottSubpathEvidence({ geometry: g }: { geometry: ElliottSubdivisionGeometry }) {
  const m = g.match;
  return <div className="ai-comparison">
    <p>{elliottSubdivisionLabel(g)} · 首尾与所属外层腿一致。</p>
    <div className="ai-comparison-scroll"><table aria-label="子浪路径真实端点"><thead><tr><th>内部端点</th><th>价格与时间</th></tr></thead><tbody>{m.points.map((point, index) => <tr key={index}><th scope="row">{m.pointLabels[index]}</th><td>{price(point.price)}<small>{time(point.time)}</small></td></tr>)}</tbody></table></div>
    <p>内部可观测 {time(m.observedAt)}；归属核验 {time(g.checkedAt)}。形成时ATR(14) {price(m.formationScale.atr)}，拐点宽度{m.pivotWidth}。</p>
    <p>仅额外一层必要条件匹配，不验证更深细分、不推定调整或趋势已结束。</p>
  </div>;
}
