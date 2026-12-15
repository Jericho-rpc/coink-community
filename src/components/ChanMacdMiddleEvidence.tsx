import { formatMarketEvidenceTime as time } from '../../shared/market-time';
import type { ChanMacdLineWindow, ChanMacdMiddle } from '../../shared/chart';

const number = (value: number) => value.toLocaleString('en-US', { maximumSignificantDigits: 6 });
const line = (name: string, value: ChanMacdLineWindow) => <>
  <tr><th scope="row">{name} 距零轴最近采样</th><td>{number(value.closest.value)}<small>{time(value.closest.time)}</small>
    <small>区间最小 {number(value.minimum.value)} · 最大 {number(value.maximum.value)}</small></td></tr>
  <tr><th scope="row">{name} 零轴采样</th><td>精确为零 {value.zeroTouches} 根；相邻非零采样变号 {value.signChanges} 次
    {value.firstZeroTouch !== undefined && <small>最早零值 {time(value.firstZeroTouch)}</small>}
    {value.firstSignChange && <small>最早变号：{number(value.firstSignChange.from.value)}（{time(value.firstSignChange.from.time)}）→ {number(value.firstSignChange.to.value)}（{time(value.firstSignChange.to.time)}）</small>}</td></tr>
</>;

export default function ChanMacdMiddleEvidence({ middle }: { middle?: ChanMacdMiddle }) {
  if (!middle) return <p>此记录未保存中间区间的 MACD 零轴观察，不补造数值。</p>;
  const m = middle.macd;
  return <details className="chan-macd-middle">
    <summary>中枢区间的 MACD 零轴观察</summary>
    <div className="ai-comparison-scroll"><table aria-label="中枢中间区间MACD零轴观察"><tbody>
      <tr><th scope="row">观察区间</th><td>{time(middle.from.time)} → {time(middle.to.time)}<small>初始中枢起点至本次离开单位起点，含两端 {middle.sample.bars} 根</small></td></tr>
      <tr><th scope="row">采样与可观测时间</th><td>{middle.sample.interval === '1M' ? 'UTC自然月 / 根' : `${middle.sample.secondsPerBar} 秒 / 根`}；{time(middle.observedAt)} 后可观测<small>预热始于 {time(middle.sample.historyStart)}；包含中枢与当次离开的确认依赖</small></td></tr>
      {m.status === 'available' ? <>
        {line('DIF', m.dif)}
        {line('DEA', m.dea)}
        <tr><th scope="row">两线共同最接近零轴</th><td>DIF {number(m.closestTogether.dif)} · DEA {number(m.closestTogether.dea)}<small>{time(m.closestTogether.time)} · 两绝对值的较大者 {number(m.closestTogether.maximumAbsolute)}</small></td></tr>
        <tr><th scope="row">进入区间参照</th><td>DIF 最大绝对值 {number(m.referencePeaks.dif)} · DEA 最大绝对值 {number(m.referencePeaks.dea)}<small>{time(middle.reference.from.time)} → {time(middle.reference.to.time)}；含两端 {middle.reference.bars} 根</small></td></tr>
        <tr><th scope="row">两线共同最小相对幅度</th><td>{m.normalizedTogether ? <>
          DIF {number(m.normalizedTogether.difFraction)} 倍 · DEA {number(m.normalizedTogether.deaFraction)} 倍
          <small>{time(m.normalizedTogether.time)} · DIF {number(m.normalizedTogether.dif)} · DEA {number(m.normalizedTogether.dea)}</small>
          <small>各除以进入区间对应最大绝对值，再取两比值较大者的最小值：{number(m.normalizedTogether.maximumFraction)} 倍</small>
        </> : '进入区间至少一条线的最大绝对值为0，或比值不可表示，不计算相对幅度'}</td></tr>
      </> : <tr><th scope="row">MACD 预热不足</th><td>中间区间有效 {middle.sample.validBars}/{middle.sample.bars} 根；进入区间有效 {middle.reference.validBars}/{middle.reference.bars} 根<small>不使用局部样本判断完整区间，也不把未知当成零值</small></td></tr>}
    </tbody></table></div>
    <p>K线以开盘时间标记，指标须等该K线收盘后才可观测。两线的独立最近点可能不在同一根K线；共同幅度始终取同一根已收盘K线上的 DIF 和 DEA。相邻采样变号只给出两个收盘样本，不插值推算盘中穿零时刻；精确为零另记。</p>
    <p>原文“零轴附近”没有固定数值阈值，此处不擅自用25%等比例判定通过。观察区间尚未确认为完整B走势；这些数值不确认回拉条件、背驰或买卖点。</p>
  </details>;
}
