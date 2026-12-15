import { formatMarketEvidenceTime as time } from '../../shared/market-time';
import { elliottDiagonalNames, type ElliottGeometry } from '../../shared/chart';

const price = (value: number) => value.toLocaleString('en-US', { maximumSignificantDigits: 12 });
export default function ElliottDiagonalEvidence({ geometry }: { geometry: ElliottGeometry }) {
  const d = geometry.diagonal;
  if (!d) return null;
  const fifth = d.fifthVsBoundary;
  return <div className="ai-comparison">
    <p>{d.variant === 'contracting' ? '收敛' : '扩张'}{elliottDiagonalNames[d.role]} · 一级{d.internalProfile}匹配，更大浪级位置待核验</p>
    <div className="ai-comparison-scroll"><table aria-label="波浪对角线真实边界与内部依据"><thead><tr><th>项目</th><th>实际依据</th></tr></thead><tbody>
      <tr><th scope="row">1/4浪价格重叠</th><td>{price(d.overlap.low)}–{price(d.overlap.high)}<small>正宽重叠；2未触及0，4未触及2，5超过3</small></td></tr>
      <tr><th scope="row">1/3/5幅度</th><td>{[0, 2, 4].map(i => price(geometry.legLengths[i])).join(' / ')}<small>{d.variant === 'contracting' ? '依次收缩' : '依次扩张'}；3不是严格最短</small></td></tr>
      <tr><th scope="row">2/4幅度</th><td>{[1, 3].map(i => price(geometry.legLengths[i])).join(' / ')}<small>{d.variant === 'contracting' ? '4小于2' : '4大于2'}</small></td></tr>
      <tr><th scope="row">1–3真实边界</th><td>{d.oneThree.map(p => price(p.price)).join(' → ')}<small>{d.oneThree.map(p => time(p.time)).join(' → ')}</small></td></tr>
      <tr><th scope="row">2–4真实边界</th><td>{d.twoFour.map(p => price(p.price)).join(' → ')}<small>{d.twoFour.map(p => time(p.time)).join(' → ')}</small></td></tr>
      <tr><th scope="row">共同区间宽度</th><td>{price(d.width.first)} → {price(d.width.later)}<small>分别在2、4端点时刻比较两条线，单位为价格</small></td></tr>
      <tr><th scope="row">两线数学交点</th><td>{time(d.apexTime)}<small>{d.variant === 'contracting' ? '位于5之后' : '扩张边界向过去相交'}；不是行情转折预测</small></td></tr>
      <tr><th scope="row">5相对1–3投影</th><td>{fifth.position === 'throw-over' ? '顺势越线' : fifth.position === 'on-line' ? '浮点容差内在线上' : '位于边界内侧'}<small>投影价 {price(fifth.linePrice)}；顺势差 {price(fifth.signedDelta)}，未移动5端点贴线</small></td></tr>
      <tr><th scope="row">内部解析范围</th><td>一级{d.internalProfile}<small>五腿全部通过简单三段/非对角线五段必要条件；复杂三段与更深递归未解析</small></td></tr>
      <tr><th scope="row">更大浪级位置</th><td>{d.role === 'leading' ? '1/A位置未知' : '5/C位置未知'}<small>局部楔形与一级细分不能确认趋势{d.role === 'leading' ? '延续' : '终结'}</small></td></tr>
    </tbody></table></div>
    <p>使用非截短口径；形成时ATR和浮点容差已冻结。边界与浪号只描述已观测历史候选，不生成价格目标、方向概率或交易信号。</p>
  </div>;
}
