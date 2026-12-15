import type { StrategyEvent } from '../../shared/runtime';
import { formatMarketTime, marketTimeZoneLabel } from '../../shared/market-time';

export default function StrategySignalEvidence({ event }: { event: StrategyEvent }) {
  const e = event.evidence;
  if (!e) return event.kind === 'signal' ? <p className="note">旧信号未保存完整市场身份、规则版本或计算样本；以下原始条件记录不能补推为完整可复核证据。</p> : null;
  return <section className="result-evidence" aria-label="策略信号冻结依据">
    <h4>{e.market.unifiedSymbol} · {e.market.exchange.toUpperCase()} 现货 · {e.strategy.interval} · 报价 {e.market.quote}</h4>
    <p>规则 v{e.strategy.revision} · 配置 v{e.strategy.version} · {e.strategy.spec.direction === 'long' ? '做多' : '做空'}条件<br />
      信号 K 线收盘 {formatMarketTime(e.closedAt, 'snapshot')} {marketTimeZoneLabel}<br />
      行情采集 {formatMarketTime(e.capturedAt, 'snapshot')} · 检查 {formatMarketTime(e.checkedAt, 'snapshot')} {marketTimeZoneLabel}</p>
    <p className="note">只在已收盘条件由未全部满足变为全部满足时发出站内研究信号；首次、停机缺口与恢复先建立基线，持续满足不重复通知。不会提交订单或发送外部执行信号。</p>
    <details><summary>本次逐项入场条件（全部满足）</summary>{event.checks?.map((check, i) => <p key={i}><b>条件 {i + 1} · {check.matched ? '满足' : '未满足'}</b><br />{check.detail}<br /><code>{JSON.stringify(check.rule)}</code></p>)}</details>
    <details><summary>冻结计算样本 · {e.candles.length} 根已收盘 K 线</summary>
      <p>市场身份：<code>{e.market.id}</code><br />计算版本：<code>{e.evaluatorVersion}</code><br />规则指纹：<code>{e.strategy.specHash}</code><br />样本 SHA-256：<code>{e.sampleHash}</code><br />事件去重标识：<code>{e.eventKey}</code></p>
      <p>这是本次指标实际使用的完整固定窗口；EMA/RSI 从该窗口初始化。未使用窗口外历史，也不表示真实成交。</p>
      <div className="table-wrap"><table><thead><tr><th>开盘时间 · {marketTimeZoneLabel}</th><th>开</th><th>高</th><th>低</th><th>收</th><th>量 · {e.market.base}</th></tr></thead><tbody>{e.candles.map(c => <tr key={c.time}><td>{formatMarketTime(c.time, 'snapshot')}</td><td>{c.open}</td><td>{c.high}</td><td>{c.low}</td><td>{c.close}</td><td>{c.volume}</td></tr>)}</tbody></table></div>
    </details>
  </section>;
}
