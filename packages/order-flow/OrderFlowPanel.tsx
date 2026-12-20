import { useContext, useEffect, useMemo, useState } from 'react';
import { X } from 'lucide-react';
import type { AvailableOrderFlow, OrderFlowSnapshot, OrderFlowSource, FootprintOptions } from '../../shared/order-flow';
import { summarizeChartTrades } from '../../shared/order-flow-sample';
import { splitMarketSymbol } from '../../shared/market-symbol';
import { formatMarketTime, marketTimeZoneLabel } from '../../shared/market-time';
import OrderFlowFootprint from '../../src/components/OrderFlowFootprint';
import OrderFlowStructure from '../../src/components/OrderFlowStructure';
import { usePlotWidth } from '../../src/components/usePlotWidth';
import OrderFlowAudit from '../../src/components/OrderFlowAudit';
import { readOrderFlowAudit } from '../../shared/order-flow-audit';
import { MarketContext } from '../../src/components/useLiveMarket';
import '../../src/components/OrderFlowPanel.css';

const number = (n: number) => n !== 0 && Math.abs(n) < .00001 ? n.toExponential(2) : n.toLocaleString('en-US', { maximumFractionDigits: 5 });
const time = (n: number) => formatMarketTime(n / 1000, 'snapshot');
const clock = (n: number) => formatMarketTime(n / 1000, 'clock');
const duration = (ms: number) => ms < 1000 ? `${ms} 毫秒` : ms < 60_000 ? `${(ms / 1000).toLocaleString('zh-CN', { maximumFractionDigits: 2 })} 秒` : `${(ms / 60_000).toLocaleString('zh-CN', { maximumFractionDigits: 1 })} 分钟`;
const signed = (n: number) => (n > 0 ? '+' : '') + number(n);
const percent = (n: number) => (n > 0 ? '+' : '') + n.toLocaleString('zh-CN', { maximumFractionDigits: 2 });

export default function OrderFlowPanel({ symbol, source, snapshot, onClose }: {
  symbol: string; source: OrderFlowSource; snapshot?: OrderFlowSnapshot; onClose: () => void;
}) {
  const { choice, pulse } = useContext(MarketContext);
  const [mode, setMode] = useState<'live' | 'snapshot'>(snapshot?.symbol === symbol ? 'snapshot' : 'live');
  const [footprintOptions, setFootprintOptions] = useState<FootprintOptions>({ barSeconds: 60 });
  const marketKey = `${symbol}:${source}:${choice.type}`;
  useEffect(() => { setMode(snapshot?.symbol === symbol ? 'snapshot' : 'live'); }, [symbol, snapshot]);
  useEffect(() => { setFootprintOptions({ barSeconds: 60 }); }, [marketKey]);
  const frozen = mode === 'snapshot' && snapshot?.symbol === symbol ? snapshot : undefined;
  const pair = useMemo(() => splitMarketSymbol(symbol), [symbol]);
  const live = useMemo(() => {
    if (mode !== 'live' || !pulse || pair?.quote !== 'USDT' || source === 'demo' || (choice.source !== 'auto' && source !== choice.source)) return;
    const asOfMs = Date.now();
    return summarizeChartTrades(pulse.trades.map(trade => ({ id: trade.id, timeMs: trade.time, price: trade.price, quantity: trade.size, side: trade.side })),
      symbol, pair.base, source, asOfMs, asOfMs, { ...footprintOptions, fromBrowser: true });
  }, [mode, pulse, pair, symbol, source, choice.source, footprintOptions]);
  const rawData = mode === 'snapshot' ? frozen : live;
  const audit = useMemo(() => rawData?.status === 'available' ? readOrderFlowAudit(rawData) : undefined, [rawData]);
  const data: OrderFlowSnapshot | undefined = rawData && audit?.status === 'invalid' ? { schema:1, status:'unavailable', symbol:rawData.symbol, source:rawData.source, asOfMs:rawData.asOfMs, fetchedAtMs:rawData.fetchedAtMs, reason:audit.reason } : rawData;
  const collected = data?.status === 'available' && data.coverage === 'collected-session' ? data.collection : undefined;
  const marketLabel = frozen ? '已保存快照' : choice.type === 'perpetual' ? '永续' : '现货';
  return <section className="order-flow-panel" aria-label="主动成交 Delta/CVD">
    <header><div><strong>订单流</strong><span>{data?.source.toUpperCase() ?? source.toUpperCase()} · {pair ? `${pair.base}/${pair.quote}` : symbol} · {marketLabel}</span></div><nav aria-label="订单流数据模式"><button aria-pressed={mode === 'live'} onClick={() => setMode('live')}>实时样本</button><button disabled={!snapshot || snapshot.symbol !== symbol} aria-pressed={mode === 'snapshot'} onClick={() => setMode('snapshot')}>历史快照</button></nav><button title="关闭订单流" aria-label="关闭订单流" onClick={onClose}><X size={14}/></button></header>
    {!data || data.status === 'unavailable' ? <p role="status">{data?.status === 'unavailable' ? data.reason : mode === 'snapshot' ? '暂无历史成交快照。' : pair?.quote !== 'USDT' ? '订单流目前支持 USDT 交易对。' : '等待主动成交。'}</p> : <>
      {collected && <p className="flow-collection">历史采集段 · {time(collected.startedAtMs)} 至 {time(collected.verifiedThroughMs)}</p>}
      <div className="flow-metrics"><div><span>主动买入</span><b className="positive">{number(data.buyVolume)} <small>{data.unit}</small></b></div><div><span>主动卖出</span><b className="negative">{number(data.sellVolume)} <small>{data.unit}</small></b></div><div><span>{collected ? '采集段' : '窗口'} Delta / CVD 末值</span><b className={data.delta >= 0 ? 'positive' : 'negative'}>{signed(data.delta)} <small>{data.unit}</small></b></div><div><span>Delta / 样本总量</span><b>{percent(data.deltaRatio * 100)}%</b></div></div>
      <FlowPlot flow={data}/>
      <p className="flow-sample-scope"><strong>覆盖 {duration(data.lastTradeMs - data.firstTradeMs)}</strong><span>{data.records} 条{data.sampleKind === 'aggregate-trades' ? '聚合成交' : frozen && data.source === 'okx' ? '成交记录' : '单笔成交'}</span>{!collected && data.lastTradeMs - data.firstTradeMs < 1000 && <span>样本短于 1 秒</span>}</p>
      <p className="flow-window">{time(data.firstTradeMs)} — {time(data.lastTradeMs)} · {marketTimeZoneLabel} · {data.bucketSeconds} 秒分组 · 截至 {time(data.asOfMs)}</p>
      {collected?.restartReason && <p className="flow-caution">最近分段原因：{collected.restartReason}</p>}
      {Boolean(collected?.continuityIssues?.length) && <details className="flow-caution"><summary>接续异常记录 · 最近 {collected!.continuityIssues!.length} 条</summary><p>记录已持久保存，恢复后仍保留；最多保留最近20条。编号缺口只表示缺失身份，不推算缺失成交量。</p>{[...collected!.continuityIssues!].reverse().map((issue,i)=><p key={issue.detectedAtMs+':'+i}>{time(issue.detectedAtMs)} · {issue.reason} 原接续点 #{issue.previousTradeId}（{time(issue.previousTradeMs)}）。{issue.receivedFirstId&&<>收到 #{issue.receivedFirstId} — #{issue.receivedLastId}。</>}{issue.missingFromId&&<>缺失编号 #{issue.missingFromId} — #{issue.missingToId}。</>}{issue.resolution?`${issue.resolution==='new-segment'?'已重新分段，从0累计，未拼接缺口两侧':'已核对接续，恢复原段累计'}（${time(issue.resolvedAtMs!)}）。`:'尚待核对；当前累计不含本次异常数据。'}</p>)}</details>}
      <OrderFlowFootprint footprint={data.footprint} unit={data.unit} frozen={Boolean(frozen)} options={footprintOptions} onChange={setFootprintOptions} asOfMs={data.asOfMs}/>
      <OrderFlowStructure structure={data.structure} unit={data.unit}/>
      <OrderFlowAudit flow={data}/>
      <details><summary>成交样本明细{data.idGapDetected ? ' · 编号断档' : ''}</summary><p>主动买卖成交额差 {signed(data.quoteDelta)} USDT</p>{data.warnings.map(w => <p key={w}>{w}</p>)}<div className="flow-table"><table aria-label="订单流分桶数据"><thead><tr><th>时间</th><th>Delta ({data.unit})</th><th>CVD ({data.unit})</th></tr></thead><tbody>{data.buckets.map(b => <tr key={b.timeMs}><td>{time(b.timeMs)}</td><td>{signed(b.delta)}</td><td>{signed(b.cvd)}</td></tr>)}</tbody></table></div></details>
    </>}
  </section>;
}

function FlowPlot({ flow }: { flow: AvailableOrderFlow }) {
  const { ref, width } = usePlotWidth();
  const points = flow.buckets;
  const left = 82, right = 12, plotWidth = Math.max(1, width - left - right);
  const maxDelta = Math.max(...points.map(p => Math.abs(p.delta)));
  const maxCvd = Math.max(...points.map(p => Math.abs(p.cvd)));
  // Time gaps keep their actual width; missing buckets must not be compressed.
  const bucketMs = flow.bucketSeconds * 1000, slots = (points.at(-1)!.timeMs - points[0].timeMs) / bucketMs + 1;
  const step = plotWidth / slots, x = (i: number) => left + ((points[i].timeMs - points[0].timeMs) / bucketMs + .5) * step;
  const line = [`${left},189`, ...points.map((p, i) => `${x(i)},${189 - p.cvd / (maxCvd || 1) * 38}`)].join(' ');
  const axis = (value: number) => value === 0 ? '0' : Math.abs(value) < .001 || Math.abs(value) >= 1_000_000 ? value.toExponential(1) : value.toLocaleString('en-US', { maximumSignificantDigits: 4 });
  return <svg ref={ref} className="flow-plot" viewBox={`0 0 ${width} 250`} role="img" aria-label={`近期成交样本 Delta 柱状图与从零起算 CVD；单位 ${flow.unit}`}>
    <text x={left} y={17}>Delta · {flow.unit}</text><text x={left} y={137}>CVD · {flow.unit}</text>
    {[{ y: 67, max: maxDelta }, { y: 189, max: maxCvd }].map(({ y, max }) => <g key={y}>{(max ? [-1, 0, 1] : [0]).map(v => <g key={v}><line x1={left} x2={width - right} y1={y - v * 38} y2={y - v * 38} className={v ? 'flow-grid' : 'flow-zero'}/><text x={left - 8} y={y - v * 38 + 3} textAnchor="end">{axis(v * max)}</text></g>)}</g>)}
    {points.map((p, i) => p.delta === 0 ? null : <rect key={p.timeMs} x={x(i) - Math.max(.8, step * .65) / 2} y={Math.min(67, 67 - p.delta / maxDelta * 38)} width={Math.max(.8, step * .65)} height={Math.abs(p.delta) / maxDelta * 38} fill={p.delta > 0 ? '#279a80' : '#d95868'}><title>{time(p.timeMs)} Delta {signed(p.delta)} {flow.unit}</title></rect>)}
    <polyline points={line} fill="none" stroke="#718bdd" strokeWidth={1.8} strokeLinejoin="round"/>
    <text x={left} y={246}>{clock(flow.firstTradeMs)}</text><text x={width - right} y={246} textAnchor="end">{clock(flow.lastTradeMs)}</text>
  </svg>;
}
