import { formatMarketEvidenceTime as time } from '../../shared/market-time';
import type { ChanLegStrength, ChanStrengthComparison, ChartPoint } from '../../shared/chart';

type Leg = { from: ChartPoint; to: ChartPoint; observedAt: number; tentative: boolean; strength?: ChanLegStrength };
const number = (value: number) => value.toLocaleString('en-US', { maximumSignificantDigits: 6 });
const signed = (value: number) => (value > 0 ? '+' : '') + number(value);
const relation = { smaller: '减小', equal: '相同', larger: '增大' };

export default function ChanStrengthEvidence({ legs, comparison, unit }: { legs: Leg[]; comparison?: ChanStrengthComparison; unit: '笔' | '线段' | '组成区间' }) {
  if (!legs.length || legs.every(leg => !leg.strength)) return <p>历史图形未保存逐{unit}力度数据，不补造数值；新分析可生成明细。</p>;
  return <div className="ai-comparison">
    <p>逐{unit}价格与 MACD 力度 · 同一图表周期</p>
    {comparison ? <>
      <p>最近两条已定型同向{unit}：第 {comparison.earlierIndex + 1} → 第 {comparison.laterIndex + 1} 条（{comparison.direction === 'up' ? '向上' : '向下'}）；终点价格{comparison.newPriceExtreme ? '创出新极值' : '未创出新极值'}。对照可观测：{time(comparison.observedAt)}。</p>
      {comparison.rangeExtreme && <p>实际覆盖{comparison.direction === 'up' ? '最高' : '最低'}点 {number(comparison.rangeExtreme.earlier.price)} → {number(comparison.rangeExtreme.later.price)}，{comparison.rangeExtreme.newExtreme ? '创出' : '未创出'}新{comparison.direction === 'up' ? '高' : '低'}。前极值：{time(comparison.rangeExtreme.earlier.time)}；后极值：{time(comparison.rangeExtreme.later.time)}。此项独立比较整段覆盖范围；MACD 仍取结构端点之间的K线。</p>}
      {comparison.macd.status === 'available' ? <p>{([['同向面积', comparison.macd.area], ['同向峰值', comparison.macd.peak]] as const).map(([label, metric]) => <span key={label}>{label} {number(metric.earlier)} → {number(metric.later)}，{relation[metric.relation]}；{metric.ratio === undefined ? '前值为0，倍数无定义' : `后 / 前 ${number(metric.ratio)}倍`}。 </span>)}</p> : <p>至少一条区间含预热不足的K线，MACD力度不可作完整比较。</p>}
    </> : <p>本图形尚无两条已定型同向{unit}可比较；待确认末端不参与已定型对照。</p>}
    {[...legs.entries()].reverse().map(([i, leg]) => { const s = leg.strength; return <details className="chan-strength-leg" key={i}>
      <summary>第{i + 1}{unit} · {leg.to.price > leg.from.price ? '上行' : '下行'} · {leg.tentative ? '待定，可延伸' : '当前快照已定型'}{s ? ` · ${signed(s.price.changePercent)}%` : ''}</summary>
      <table aria-label={`缠论${unit}价格与MACD力度 · 第${i + 1}条`}><tbody>
        <tr><th scope="row">起点</th><td>{number(leg.from.price)}<small>{time(leg.from.time)}</small></td></tr>
        <tr><th scope="row">终点</th><td>{number(leg.to.price)}<small>{time(leg.to.time)}</small></td></tr>
        <tr><th scope="row">依据可观测</th><td>{time(leg.observedAt)}</td></tr>
        {s ? <>
          <tr><th scope="row">价格变化</th><td>{signed(s.price.change)}（{signed(s.price.changePercent)}%）<small>每根净变化 {signed(s.price.changePerBar)}</small></td></tr>
          <tr><th scope="row">持续 / 样本</th><td>相隔 {s.price.elapsedBars} 根；含两端 {s.sample.bars} 根<small>周期 {s.sample.interval === '1M' ? 'UTC自然月' : `${s.sample.secondsPerBar} 秒`}；预热起点 {time(s.sample.historyStart)}</small></td></tr>
          {s.macd.status === 'available' ? <>
            <tr><th scope="row">同向面积 / 峰值</th><td>{number(s.macd.directionArea)} / {number(s.macd.directionPeak)}</td></tr>
            <tr><th scope="row">完整柱面积</th><td>正柱 {number(s.macd.positiveArea)}<small>负柱绝对值 {number(s.macd.negativeArea)}；全柱绝对值 {number(s.macd.absoluteArea)}</small></td></tr>
            <tr><th scope="row">DIF / DEA</th><td>DIF {number(s.macd.difFrom)} → {number(s.macd.difTo)}<small>DEA {number(s.macd.deaFrom)} → {number(s.macd.deaTo)}</small></td></tr>
          </> : <tr><th scope="row">MACD</th><td>预热不足<small>有效 {s.macd.validBars} / {s.sample.bars} 根，不累计局部面积</small></td></tr>}
        </> : <tr><th scope="row">力度数据</th><td>未保存，不补造数值</td></tr>}
      </tbody></table>
    </details>; })}
    <p>MACD 采用 12/26/9，柱值为 DIF − DEA（未乘2）；面积为端点间各根柱高之和，单位为价格×根。上行取正柱，下行取负柱绝对值。计算包含两端K线，排除终点后才出现的确认K线。EMA 从本份连续样本预热，较早历史不同会影响数值。</p>
    <p>价格新极值与柱面积减小仅是数值对照，不能据此确认缠论背驰、完整走势类型或买卖点。</p>
  </div>;
}
