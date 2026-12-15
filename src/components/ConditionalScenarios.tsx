import { scenarioNotice, scenarioTrackingNotice, scenarioMethodNotice, scenarioContextSchema, referenceScenarios, type ScenarioContext, type ConditionalScenario } from '../../shared/analysis-scenarios';
import { formatMarketTime, marketTimeZoneLabel } from '../../shared/market-time';
import { formatPrice } from '../../shared/price-format';

type Scenario = ConditionalScenario & { probability?: number };

export function LegacyScenarioNotice({ scenarios }: { scenarios: readonly Scenario[] }) {
  return scenarios.some(scenario => scenario.probability !== undefined)
    ? <p className="legacy-scenario-notice" role="note">历史分析中的情景百分比未经校准，请勿视为发生概率。原回答保留供核对。</p>
    : null;
}

export default function ConditionalScenarios({ scenarios, context, originalSeriesAvailable=false }: { scenarios: readonly Scenario[]; context?: ScenarioContext; originalSeriesAvailable?:boolean }) {
  const parsed=scenarioContextSchema.safeParse(context),c=parsed.success?parsed.data:undefined;
  const visible=c?referenceScenarios(c):scenarios;
  return <section className="conditional-scenarios" aria-label="条件情景"><h4>条件情景</h4><p>{scenarioNotice}</p>
    {c?<>
      <p>{c.symbol} · {c.interval} · {c.method} · {c.source}{c.isDemo?'（演示）':''} · 计价 {c.quote??'未知'}</p>
      <p>快照采集：{formatMarketTime(c.capturedAt,'snapshot')} {marketTimeZoneLabel}<br/>连续已收盘截止：{formatMarketTime(c.sample.lastCloseAt,'snapshot')} {marketTimeZoneLabel} · {c.sample.count} 根</p>
      <p>{scenarioTrackingNotice}</p><p>{scenarioMethodNotice}</p>
      {!originalSeriesAvailable&&<p role="note">此窗口未提供原K线序列；以下仅展示保存的条件，无法在此核对原样本。</p>}
    </>:<p role="note">{context?'情景原上下文格式无效。':'本记录未保存结构化触发、退出条件与原截止。'}以下为原说明，未自动重建，也未核验当前效力。</p>}
    <dl>{visible.map((scenario,index)=><div key={index}><dt>{scenario.label}</dt><dd>{scenario.description}</dd></div>)}</dl>
    {c&&<details><summary>原参考位与快照依据</summary>
      <p>规则 {c.rule}；快照价 {formatPrice(c.snapshotPrice)} {c.quote??'报价单位未知'} 可能来自未收盘K线，不作为触发依据。</p>
      <p>已收盘样本从 {formatMarketTime(c.sample.firstOpenAt,'snapshot')} {marketTimeZoneLabel} 至 {formatMarketTime(c.sample.lastOpenAt,'snapshot')} {marketTimeZoneLabel}（开盘时间）；最后收盘 {formatPrice(c.sample.lastClose)} {c.quote??'报价单位未知'}。</p>
      {Object.values(c.references).map(ref=>ref&&<p key={ref.id}>通用{ref.kind==='support'?'支撑':'阻力'} {formatPrice(ref.price)} {c.quote??'报价单位未知'}；原拐点 {formatMarketTime(ref.anchor.time,'snapshot')} {marketTimeZoneLabel}；最早可观测 {formatMarketTime(ref.observedAt,'snapshot')} {marketTimeZoneLabel}。参考 ID：{ref.id}</p>)}
      <p>本记录图表快照：{c.snapshotId??'未保存标识'}。这些字段用于一致性核对，不证明整份行情真实。</p>
    </details>}
  </section>;
}
