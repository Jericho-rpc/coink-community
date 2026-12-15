import type { AvailableOrderFlow } from '../../shared/order-flow';
import { orderFlowAuditExport, orderFlowSideBasis, readOrderFlowAudit } from '../../shared/order-flow-audit';
import { download } from '../api';

export default function OrderFlowAudit({ flow }: { flow: AvailableOrderFlow }) {
  const result = readOrderFlowAudit(flow);
  if (result.status !== 'available') return <p className="flow-caution">{result.reason}</p>;
  const { audit, totals } = result;
  const rows = audit.trades.slice(-20), complete = audit.scope === 'whole-sample';
  return <details className="flow-audit"><summary>逐笔主动成交追溯 · {audit.trades.length} 笔</summary>
    <p>{orderFlowSideBasis(flow.source)}</p>
    <p>{complete ? `覆盖本次汇总全部 ${flow.records} 笔去重样本，可复算上方买卖量与 Delta。` : `仅保留最近 ${audit.trades.length} 笔子集，上方累计共 ${flow.records} 笔；子集不能复算整个采集段。`}最多保留最近 {audit.limit} 笔，不代表交易所全部成交。</p>
    <p>样本截至 {new Date(flow.asOfMs).toISOString()}（UTC，毫秒）。同源成交编号去重，截止时刻的成交计入，之后成交排除；编号相同但内容冲突时该次数据不计入。</p>
    <p>追溯样本主动买量 {String(totals.buyVolume)} {flow.unit}，主动卖量 {String(totals.sellVolume)} {flow.unit}；Delta（买减卖）{String(totals.delta)} {flow.unit}，主动买卖成交额差 {String(totals.quoteDelta)} USDT。</p>
    <button onClick={()=>download(`Coink-order-flow-${flow.source}-${flow.symbol}-${flow.asOfMs}.json`,JSON.stringify(orderFlowAuditExport(flow),null,2),'application/json')}>下载逐笔追溯 JSON</button>
    {audit.trades.length > rows.length && <p>表格展示最近 {rows.length} 笔；下载包含保留的全部 {audit.trades.length} 笔及汇总口径。</p>}
    {!rows.length ? <p>当前没有保留的逐笔样本，无法逐笔复核本段累计。</p> : <div className="flow-table"><table aria-label="逐笔主动成交追溯"><thead><tr><th>成交编号</th><th>成交时间（UTC，毫秒）</th><th>主动方向</th><th>价格（USDT）</th><th>数量（{flow.unit}）</th><th>Delta（{flow.unit}）</th></tr></thead><tbody>{rows.map(t=><tr key={t.id}><td>{t.id}</td><td>{new Date(t.timeMs).toISOString()}</td><td>{t.side==='buy'?'主动买入':'主动卖出'}</td><td>{String(t.price)}</td><td>{String(t.quantity)}</td><td>{t.side==='buy'?'+':'−'}{String(t.quantity)}</td></tr>)}</tbody></table></div>}
  </details>;
}
