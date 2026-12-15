import type { MultiTimeframeReport } from '../../shared/research';
import { timeframeConflictText, timeframeConditions, timeframeSampleText, timeframeQuote, timeframeDirectionText } from '../../shared/timeframe-report';
import { formatMarketEvidenceTime } from '../../shared/market-time';
import NumericValue from './NumericValue';
import MarketObservationDetails from './MarketObservationDetails';

export default function TimeframeComparison({data}:{data:MultiTimeframeReport}) {
  const label=data.comparison==='unavailable'?'暂不判断周期一致性':`${data.comparison==='demo'?'演示行情 · ':''}${data.agreement==='unknown'?'方向未知':timeframeDirectionText[data.agreement]}`;
  return <section aria-label="已保存口径的多周期对照">
    <div className="deep-callout"><b>{data.symbol} · {label}</b><p role="status">{timeframeConflictText(data)}</p><p>{data.comparisonReason}</p><p>{data.method}</p><p>共同观察点 {data.alignment.commonAt===null?'未建立':formatMarketEvidenceTime(data.alignment.commonAt)} · 采集跨度 {data.alignment.maxSkewSeconds??'未知'} 秒 · 容忍范围 {data.alignment.toleranceSeconds} 秒</p><small>报告整理时间 {formatMarketEvidenceTime(data.createdAt)}</small></div>
    <div className="deep-report-grid">{data.rows.map(row=><article className="deep-timeframe-card" key={row.interval} aria-label={row.interval+'周期依据'}>
      <h3>{row.interval}</h3>
      {row.status==='unavailable'?<><strong>资料不足</strong><p className="warning-text">{row.error}</p><small>采集时间 {row.updatedAt?formatMarketEvidenceTime(row.updatedAt):'未取得'}</small></>:<>
        <strong className={row.trend==='bullish'?'positive':row.trend==='bearish'?'negative':''}>{timeframeDirectionText[row.trend]}</strong>
        <p>{row.observation?.market?.unifiedSymbol??data.symbol} · {row.observation?.market?'现货':'市场身份未记录'} · 报价 {timeframeQuote(row,data.symbol)}</p>
        <dl className="timeframe-values">{[['最近收盘',row.price],['EMA20',row.ema20],['EMA50',row.ema50]].map(([label,value])=><div key={label}><dt>{label}</dt><dd><NumericValue value={value} unit={timeframeQuote(row,data.symbol)} peers={[row.price,row.ema20,row.ema50]} scale={row.observation?.priceScale} label={row.interval+' '+label}/></dd></div>)}<div><dt>RSI14</dt><dd><NumericValue value={row.rsi} label={row.interval+' RSI14'}/></dd></div></dl>
        <small>{row.isDemo?'演示行情':row.source.toUpperCase()} · 连续 {row.sampleBars} 根已收盘K线</small>
        <p><small>指标截至观察点 {formatMarketEvidenceTime(row.asOf)}<br/>样本收盘时间 {formatMarketEvidenceTime(row.closedAt)}<br/>实际采集时间 {formatMarketEvidenceTime(row.updatedAt)}</small></p>
        {row.warning&&<p className="warning-text">{row.warning}</p>}
      </>}
      <p>{timeframeSampleText(row)}</p>
      {row.observation&&<p>{row.observation.gaps.length?`原采集快照缺少${row.observation.gaps.reduce((n,g)=>n+g.missingBars,0)}根K线；仅用缺口后的连续收盘样本，不补造或跨缺口计算。`:'原采集快照未发现时间缺口。'}</p>}
      <details><summary>方向条件与失效口径</summary><p>{timeframeConditions(row,data.symbol)}</p></details>
      {row.observation&&<details><summary>查看原采集快照</summary><small>可能晚于比较指标的共同观察点，不能用这里的更新价替换比较收盘价。</small><MarketObservationDetails observation={row.observation}/></details>}
    </article>)}</div>
  </section>;
}
