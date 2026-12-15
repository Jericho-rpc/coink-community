import { formatMarketEvidenceTime as time } from '../../shared/market-time';
import type { ChanCenterExcursion, ChanStrengthLeg } from '../../shared/chart';
import ChanUnitRangeEvidence from './ChanUnitRangeEvidence';
import ChanMacdMiddleEvidence from './ChanMacdMiddleEvidence';

const number = (value: number) => value.toLocaleString('en-US', { maximumSignificantDigits: 6 });
const relation = { smaller: '减小', equal: '相同', larger: '增大' };
const sample = (leg: ChanStrengthLeg) => <>
  {number(leg.from.price)} → {number(leg.to.price)}
  <small>{time(leg.from.time)} → {time(leg.to.time)}</small>
  <small>相隔 {leg.strength.price.elapsedBars} 根；含两端 {leg.strength.sample.bars} 根；周期 {leg.strength.sample.interval === '1M' ? 'UTC自然月' : `${leg.strength.sample.secondsPerBar} 秒`}；预热始于 {time(leg.strength.sample.historyStart)}</small>
  <small>MACD {leg.strength.macd.status === 'available'
    ? `同向面积 ${number(leg.strength.macd.directionArea)} · 同向峰值 ${number(leg.strength.macd.directionPeak)}`
    : `预热不足，有效 ${leg.strength.macd.validBars}/${leg.strength.sample.bars} 根，不累计局部面积`}</small>
  <ChanUnitRangeEvidence unit={leg}/>
</>;

export default function ChanCenterStrengthEvidence({ attempt }: { attempt: ChanCenterExcursion }) {
  const s = attempt.strength;
  if (s?.rule !== 'center-adjacent-units-v1') return <p>此记录未保存中枢两侧的单位力度对照，不补造数值。</p>;
  const pair = s.comparison, macd = pair?.macd;
  return <details className="chan-center-strength">
    <summary>中枢前置进入单位与本次离开单位的力度</summary>
    <div className="ai-comparison-scroll"><table aria-label="中枢两侧结构单位力度对照"><tbody>
      <tr><th scope="row">初始中枢前一单位</th><td>{s.entry ? sample(s.entry) : '样本左边界没有前置已确认单位，无法比较；不改用中枢内部单位代替'}</td></tr>
      <tr><th scope="row">本次越界离开单位</th><td>{sample(s.exit)}</td></tr>
      {pair && <>
        <tr><th scope="row">同向价格对照</th><td>{pair.direction === 'up' ? '向上' : '向下'}；终点{pair.newPriceExtreme ? '创出' : '未创出'}新{pair.direction === 'up' ? '高' : '低'}
          {pair.rangeExtreme && <small>实际覆盖极值 {number(pair.rangeExtreme.earlier.price)} → {number(pair.rangeExtreme.later.price)}，{pair.rangeExtreme.newExtreme ? '创出' : '未创出'}新极值；独立于终点比较</small>}</td></tr>
        <tr><th scope="row">同向 MACD 对照</th><td>{macd?.status === 'available' ? <>
          {(['area', 'peak'] as const).map((key, i) => { const m = macd[key]; return <small key={key}>{i ? '峰值' : '面积'} {number(m.earlier)} → {number(m.later)}，{relation[m.relation]}；{m.ratio === undefined ? '进入值为0，倍数无定义' : `离开 / 进入 ${number(m.ratio)}倍`}</small>; })}
        </> : '至少一侧预热不足，不作完整面积或峰值比较'}</td></tr>
        <tr><th scope="row">对照可观测</th><td>{time(pair.observedAt)}<small>包含前置单位、中枢及本次延伸和离开单位的确认依赖</small></td></tr>
      </>}
    </tbody></table></div>
    <ChanMacdMiddleEvidence middle={s.middle}/>
    <p>进入固定取初始中枢前一条同层已确认输入；各次离开分别对照这一单位，不改成最近的内部同向单位。MACD 为 12/26/9、DIF−DEA 未乘2；面积按端点间逐根柱高求和，包含两端、排除终点后的确认K线。</p>
    <p>这是本层结构输入的对照。尚未验证完整 A/B/C 走势类型、B 段黄白线回拉零轴及 C 段完成条件，不能据此确认背驰或买卖点。</p>
  </details>;
}
