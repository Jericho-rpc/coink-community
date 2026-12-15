import {price} from '../api';
import MarketObservationDetails from './MarketObservationDetails';
import type {PlanCalculation} from '../../shared/plan-calculation';
import type {PlanAnalysisReference} from '../../shared/types';
import type {PlanPolicyReceipt} from '../../shared/plan-policy';
import {planCostIssue} from '../../shared/plan-calculation';
import NumericValue from './NumericValue';

export function PlanNumbers({calculation:c,quantity,baseUnit='基础资产',quoteUnit='USDT'}:{calculation:PlanCalculation;quantity:number;baseUnit?:string;quoteUnit?:string}) {
 return <section className="plan-numbers" aria-label="计划数值与成本口径"><dl>
  <div><dt>基础资产数量</dt><dd><NumericValue value={quantity} unit={baseUnit} label="基础资产数量"/></dd></div>
  <div><dt>名义金额</dt><dd><NumericValue value={c.notional} unit={quoteUnit} label="名义金额"/></dd></div>
  <div><dt>{c.netRisk===null?'止损毛风险':'止损亏损（含估计成本）'}</dt><dd><NumericValue value={c.netRisk??c.grossRisk} unit={quoteUnit} label="止损风险"/></dd></div>
  <div><dt>目标 {c.targets.length>1?2:1} {c.referenceNetRiskReward===null?'毛':'净'}盈亏比</dt><dd><NumericValue value={c.referenceNetRiskReward??c.referenceGrossRiskReward} unit="R" label="参考目标盈亏比"/></dd></div>
  <div><dt>全部目标加权{c.netRiskReward===null?'毛':'净'}盈亏比</dt><dd><NumericValue value={c.netRiskReward??c.grossRiskReward} unit="R" label="加权盈亏比"/></dd></div>
  <div><dt>全部目标{c.netReward===null?'毛':'净'}收益</dt><dd><NumericValue value={c.netReward??c.grossReward} unit={quoteUnit} label="目标收益"/></dd></div>
 </dl><p>{c.unitCost===null?'费用与滑点未提供，净收益和净盈亏比未知。':<>往返费用与滑点估计 <NumericValue value={c.roundTripCostBps} unit="bps" label="往返成本比例"/>；总成本 <NumericValue value={c.unitCost*quantity} unit={quoteUnit} label="估计总成本"/>，按入场名义金额计一次往返，不随目标档数重复收取。</>} 未含资金费、跳空及实际成交费用。带 ≈ 的数值可点击查看完整值；输入、计算和导出使用原值。</p>{planCostIssue(c)&&<p role="alert" className="form-error">{planCostIssue(c)}</p>}</section>;
}

export function PlanPolicy({receipt:r}:{receipt?:PlanPolicyReceipt}){
 return <section className="plan-origin" aria-label="计划保存时的数值规则"><b>保存时的数值规则</b>{r?<><p>{r.policy?`参考余额 ${price(r.referenceBalanceUsdt)} USDT，政策风险 ${r.policy.riskPercent}%，预算 ${price(r.riskBudgetUsdt)} USDT；目标最低净R ${r.policy.minNetRiskReward}，成本至少 ${r.policy.roundTripCostBps} bps。`:'当时没有已确认的结构化政策，仅校验计划方向、分配及已知成本。'}</p><p>设置版本 {r.settingsRevision} · 偏好版本 {r.preferencesRevision}。仅代表当时计划数值，不代表交易纪律、入场或真实成交通过。</p>{r.unknown.map((text,i)=><p key={i}>{text}</p>)}</>:<p>历史计划没有保存规则回执；不能按当前政策补造当时的通过记录。</p>}</section>;
}

export function PlanOrigin({reference:r}:{reference:PlanAnalysisReference}) {
 return <section className="plan-origin" aria-label="计划原分析来源"><b>{r.adjusted?'人工调整后的研究计划':r.original.directionSource==='user-request'?'用户指定方向的假设测算':'方法条件预案'} · 原方法{r.bias==='bullish'?'偏多':r.bias==='bearish'?'偏空':'中性'}</b>
  <p>研究计划需人工确认；原方法偏向不因假设方向或人工调整而改变。</p>
  <details><summary>核对原分析参数与来源</summary><p>请求 {r.requestId} · {r.method}</p><p>原{r.original.direction==='long'?'做多':'做空'}入场 {price(r.original.entry)}；止损 {price(r.original.stopLoss)}；数量 {price(r.original.quantity)}；往返成本 {r.original.roundTripCostBps==null?'未知':price(r.original.roundTripCostBps)+' bps'}。</p><ul>{r.original.takeProfits.map((tp,i)=><li key={i}>目标{i+1} {price(tp.price)} · {price(tp.allocation*100)}%</li>)}</ul>{r.observation?<MarketObservationDetails observation={r.observation}/>:<p>历史记录未保存完整行情来源与时点，当前无法核对。</p>}{r.chart?<details><summary>原图副本 · {r.chart.snapshot.candleCount} 根K线 · {r.chart.objects.length} 个图形</summary><p>{r.chart.symbol} · {r.chart.interval} · {r.chart.snapshot.source} · {r.chart.snapshot.isDemo?'演示':'原采集行情'}。图表版本 {r.chart.revision}，快照 {r.chart.snapshotId}。副本随计划和导出保存，不受原会话删除或新行情影响。</p><ul>{r.chart.objects.map(d=><li key={d.id}>{d.label} · {d.type}：{d.points.map(p=>`${new Date(p.time*1000).toISOString()} / ${price(p.price)}`).join(' → ')}</li>)}</ul></details>:<p>此历史计划未保存原图副本，不能用新行情重建当时的锚点。</p>}</details>
 </section>;
}
