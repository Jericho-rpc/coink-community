import type { PriceActionGeometry } from '../../shared/price-action';
import { priceActionFacts, priceActionNames, priceActionStateNames } from '../../shared/price-action';
import { formatPrice } from '../../shared/price-format';
import { formatMarketEvidenceTime, marketTimeZoneLabel } from '../../shared/market-time';

export default function PriceActionEvidence({ geometry: g }: { geometry: PriceActionGeometry }) {
  const facts = priceActionFacts(g), unit = g.quote ?? '报价单位未知';
  return <div className="ai-comparison" data-price-action-family={g.family} data-price-action-state={g.lifecycle.state}>
    <p><strong>{priceActionNames[g.family]} · {priceActionStateNames[g.lifecycle.state]}</strong></p>
    <p>形态方向只描述几何。后续收盘跟随是本地价格条件，不确认反转或入场。</p>
    <div className="ai-comparison-scroll"><table aria-label="裸K形态原始K线与冻结依据"><thead><tr><th>K线时间（{marketTimeZoneLabel}）</th><th>实际价格（{unit}）</th><th>实体与影线（{unit}）</th></tr></thead><tbody>
      {g.candles.map((c, i) => <tr key={c.time}><th scope="row">{formatMarketEvidenceTime(c.time)}</th><td>开 {formatPrice(c.open)} / 高 {formatPrice(c.high)}<br/>低 {formatPrice(c.low)} / 收 {formatPrice(c.close)}</td><td>实体 {formatPrice(g.measurements[i].body)}<br/>上影 {formatPrice(g.measurements[i].upper)} / 下影 {formatPrice(g.measurements[i].lower)}<br/>全振幅 {formatPrice(g.measurements[i].range)}</td></tr>)}
    </tbody></table></div>
    <p>最早可观测：{formatMarketEvidenceTime(g.observedAt)}；规则 {g.rule}。</p>
    {facts.slice(2).map((fact, i) => <p key={i}>{fact}</p>)}
    <p>语境截止：{formatMarketEvidenceTime(g.context.cutoff)}；前窗 {g.context.from ? formatMarketEvidenceTime(g.context.from) : '未知'} — {g.context.to ? formatMarketEvidenceTime(g.context.to) : '未知'}。均TR需要前20根及其首根前收盘（合计21根前置K线）。</p>
    <p>{g.family.endsWith('engulfing') ? '前后实体严格非零且反向，当前实体包含前实体；允许边界相等，不要求影线吞没。极小实体也仅作几何候选。' : '主影严格大于实体2倍且大于全振幅55%，反侧影严格小于25%；允许十字实体，零全振幅不成立。'}</p>
    <p>原几何与原语境已冻结，后续状态截止本记录。近期扫描/候选和绘图上限见本次图层说明；没有显示不等于不存在或已失效。</p>
  </div>;
}
