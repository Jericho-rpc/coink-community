import type { AiDrawing } from '../../shared/chart';
import { regionBoundaryFacts, regionGeometryIssue } from '../../shared/region-geometry';
import { formatPrice } from '../../shared/price-format';
import { formatMarketEvidenceTime as time, marketTimeZoneLabel } from '../../shared/market-time';

export default function RegionEvidence({ drawing }: { drawing: AiDrawing }) {
  if (!['fvg','order-block'].includes(drawing.category ?? '')) return null;
  const region = drawing.region;
  if (!region) return <section aria-label="区域边界依据"><h4>区域边界依据</h4><p>此旧记录未保存原始边界、源K线与回补明细。矩形坐标只能说明当时的显示范围，不能据此补造来源，也不能用当前行情回填旧依据。</p></section>;
  if (regionGeometryIssue(drawing)) return <section aria-label="区域边界依据"><h4>区域边界依据</h4><p>保存的区域边界依据与对象不一致，当前无法核验；未从当前行情推算替代依据。</p></section>;
  const sources = region.kind === 'fvg' ? region.sourceCandles.map((c,i)=>({role:['左侧K线','中间K线','右侧K线'][i],c}))
    : [{role:'区域源K线',c:region.sourceCandle},{role:'突破K线',c:region.breakout}];
  const rows = [...sources,...(region.kind === 'fvg' ? region.fills.map(c=>({role:'收缩边界的回补K线',c})) : [])];
  return <section className="ai-comparison" aria-label="区域边界依据">
    <h4>区域边界依据</h4>
    <dl className="ai-inspector-meta">
      <div><dt>原始上下沿</dt><dd>{formatPrice(region.original.low)} – {formatPrice(region.original.high)}</dd></div>
      <div><dt>原始宽度</dt><dd>{formatPrice(region.original.high-region.original.low)}</dd></div>
      <div><dt>当前上下沿</dt><dd>{formatPrice(region.current.low)} – {formatPrice(region.current.high)}</dd></div>
      <div><dt>当前宽度</dt><dd>{formatPrice(region.current.high-region.current.low)}</dd></div>
    </dl>
    <ul>{regionBoundaryFacts(region).map(fact=><li key={fact}>{fact}</li>)}</ul>
    <div className="ai-comparison-scroll"><table aria-label="区域边界源K线"><thead><tr><th>来源</th><th>开盘时间（{marketTimeZoneLabel}）</th><th>open</th><th>high</th><th>low</th><th>close</th></tr></thead><tbody>
      {rows.map(({role,c},i)=><tr key={role+':'+c.time+':'+i}><th scope="row">{role}</th><td>{time(c.time)}</td><td>{formatPrice(c.open)}</td><td>{formatPrice(c.high)}</td><td>{formatPrice(c.low)}</td><td>{formatPrice(c.close)}</td></tr>)}
    </tbody></table></div>
    <p>以上保留本对象计算时的K线与实际规则参数。价格单位沿用本图原报价币；沿用旧图不代表当前区域仍有效。</p>
  </section>;
}
