import { elliottTriangleNames, type ElliottGeometry } from '../../shared/chart';

const number = (value: number) => value.toLocaleString('en-US', { maximumSignificantDigits: 12 });
export default function ElliottTriangleEvidence({ geometry }: { geometry: ElliottGeometry }) {
  const t = geometry.triangle;
  if (!t) return null;
  const names = ['A', 'B', 'C', 'D', 'E'];
  return <>
    <div className="ai-comparison-scroll"><table aria-label="三角调整分类与实际依据"><thead><tr><th>项目</th><th>实际依据</th></tr></thead><tbody>
      <tr><th scope="row">三角调整分类</th><td>{elliottTriangleNames[t.variant]}{t.running ? ' · 奔走属性' : ''}<small>A腿{geometry.direction === 'up' ? '上行' : '下行'}，不是后续突破方向</small></td></tr>
      <tr><th scope="row">B与A起点</th><td>B{t.bBeyondStart ? '越过' : '未越过'}A起点<small>{t.variant === 'expanding' ? '扩张型B越起点不单列为奔走型' : '仅描述价格关系，不代表强趋势或调整完成'}</small></td></tr>
      {t.variant === 'barrier' && <tr><th scope="row">B–D近水平依据</th><td>{number(Math.abs(t.bd[1].price - t.bd[0].price))} ≤ {number(t.barrierTolerance)}<small>{t.barrierSide === 'upper' ? '上边近水平（上升外形）' : '下边近水平（下降外形）'}；首见0.05ATR为本地容差，端点保持真实价格</small></td></tr>}
      {geometry.legLengths.slice(1).map((length, i) => <tr key={i}><th scope="row">{names[i + 1]}/{names[i]}</th><td>{number(length / geometry.legLengths[i])}<small>实测幅度比；不把常见斐波那契比例作为硬规则</small></td></tr>)}
      <tr><th scope="row">E与A–C直线</th><td>{t.eVsAC.position === 'overshoot' ? '越过连线' : t.eVsAC.position === 'inside' ? '未达到连线' : '浮点容差内贴线'}<small>同一时点投影价 {number(t.eVsAC.linePrice)}；真实E减投影价 {number(t.eVsAC.delta)}</small><small>允许不足或越线，不移动E端点以贴线</small></td></tr>
      <tr><th scope="row">价格比较容差</th><td>{t.priceTolerance.toExponential(4)}</td></tr>
    </tbody></table></div>
    <p>六端点表示A–B–C–D–E五段。A–C/B–D只连接真实端点；逐腿3–3–3–3–3核验见下表。内部只解析简单ABC，更复杂调整或E浪嵌套三角保持未解析；未确认4/B/X位置、E浪结束、趋势延续或突破目标。</p>
  </>;
}
