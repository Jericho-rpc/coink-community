import type { FlowDivergence, FlowPricePoint, OrderFlowStructure as Structure } from '../../shared/order-flow';
import { matchesCoinkKey } from '../../shared/legacy-coink';
import { flowDivergenceLabel } from '../../shared/order-flow';
import { formatMarketTime, marketTimeZoneLabel } from '../../shared/market-time';
import { usePlotWidth } from '../../src/components/usePlotWidth';

const value = (n: number) => n !== 0 && Math.abs(n) < .00001 ? n.toExponential(2) : n.toLocaleString('en-US', { maximumSignificantDigits: 7 });
const time = (ms: number) => formatMarketTime(ms / 1000, 'clock');
const signed = (n: number) => (n > 0 ? '+' : '') + value(n);
const exact = (n: number) => String(n);
const exactTime = (ms: number) => Number.isFinite(ms) && !Number.isNaN(new Date(ms).getTime()) ? new Date(ms).toISOString() : `${ms} ms（时间不可用）`;
type AvailableStructure = Extract<Structure, { status: 'available' }>;

export default function OrderFlowStructure({ structure, unit }: { structure?: Structure; unit: string }) {
  const data = structure?.status === 'available' ? structure : undefined;
  return <details className="flow-structure">
    <summary>价格 / CVD · 背离候选{data ? ` · ${data.barSeconds}秒` : ''}</summary>
    {!data ? <p role="status">{structure?.status === 'unavailable' ? structure.reason : '本轮未保存价格/CVD结构；历史快照不补造当前数据。'}</p> : <>
      <p role="status">{data.reason}</p>
      <p className="flow-window">同源逐笔价格与CVD · {time(data.firstTradeMs)} — {time(data.lastTradeMs)} · {marketTimeZoneLabel} · {data.records}条 · 区间与足迹时间设置一致</p>
      <StructurePlot structure={data} unit={unit}/>
      <p className="flow-caution">CVD从本分析窗口0起算，独立于上方采集段累计。曲线保留各区间首末笔及价格、CVD极值，省略中间成交；空区间断开。右侧2个完整区间结束后才可观测背离。</p>
      {data.divergences.length > 0 && <div className="flow-divergences">{[...data.divergences].reverse().map(d => <details className="flow-divergence" key={d.id} data-divergence-status={d.status}>
        <summary>
        <strong className={d.status === 'invalidated' ? 'flow-caution' : d.direction === 'bullish' ? 'positive' : 'negative'}>{flowDivergenceLabel(d)} · {d.status === 'invalidated' ? '已失效' : '几何候选'}</strong>
        <span>{time(d.from.timeMs)} → {time(d.to.timeMs)}：价格 {value(d.from.price)} → {value(d.to.price)} USDT；对应CVD {signed(d.from.cvd)} → {signed(d.to.cvd)} {unit}</span>
        <span>可观测于 {time(d.observedAtMs)} · 展开计算依据、样本与失效条件</span>
        </summary>
        <SignalExplanation structure={data} divergence={d} unit={unit}/>
      </details>)}</div>}
      <details className="foot-basis"><summary>背离计算依据</summary>{data.warnings.map(w => <p key={w}>{w}</p>)}</details>
    </>}
  </details>;
}

function SignalExplanation({ structure: s, divergence: d, unit }: { structure: AvailableStructure; divergence: FlowDivergence; unit: string }) {
  const e = d.evidence;
  const bullish = d.direction === 'bullish';
  const relation = d.kind === 'hidden' ? (bullish ? '价格低点抬高，极值处CVD降低' : '价格高点降低，极值处CVD升高') : (bullish ? '价格更低低点，极值处CVD升高' : '价格更高高点，极值处CVD降低');
  return <div className="flow-signal-detail" role="region" aria-label={`${flowDivergenceLabel(d)}计算依据`}>
    <p>信号编号 {d.id} · 保存方法 {s.method}。{relation}；CVD = 本分析窗口内主动买量 − 主动卖量，从0累计，取价格极值那笔成交之后的值。</p>
    <dl className="flow-signal-values">
      <div><dt>第一价格极值</dt><dd>#{d.from.tradeId} · {exactTime(d.from.timeMs)}<br/>{exact(d.from.price)} USDT · CVD {exact(d.from.cvd)} {unit}</dd></div>
      <div><dt>第二价格极值</dt><dd>#{d.to.tradeId} · {exactTime(d.to.timeMs)}<br/>{exact(d.to.price)} USDT · CVD {exact(d.to.cvd)} {unit}</dd></div>
      <div><dt>第二减第一</dt><dd>价格差 {exact(d.to.price - d.from.price)} USDT<br/>CVD差 {exact(d.to.cvd - d.from.cvd)} {unit}</dd></div>
      <div><dt>最早可观测时刻</dt><dd>{exactTime(d.observedAtMs)}<br/>右侧2个完整区间结束后可观测</dd></div>
    </dl>
    {!e || e.schema !== 1 || !matchesCoinkKey(s.method, 'coink-cvd-pivots-v2') ? <p role="status">历史快照未保存逐信号窗口、容差和失效逐笔依据；仅展示已保存的极值与可观测时刻，无法完整复核，不补造当前数据。</p> : <>
      <p><strong>本信号依赖的样本</strong>：理论120桶窗口 [{exactTime(e.windowStartMs)}, {exactTime(e.asOfMs)}]，起点与截止均计入。实际收到 {exactTime(s.firstTradeMs)} — {exactTime(s.lastTradeMs)}，共{s.records}笔；主动买 {exact(e.buyVolume)} {unit}，主动卖 {exact(e.sellVolume)} {unit}，逐笔累加总量 {exact(e.volume)} {unit}。这是本次收到的有限样本。</p>
      <p><strong>拐点确认窗口</strong>：[{exactTime(e.pivotBarTimesMs[0] - s.pivotSpan * s.barSeconds * 1000)}, {exactTime(e.pivotBarTimesMs[1] + (s.pivotSpan + 1) * s.barSeconds * 1000)})。下表区间均为左闭右开；两个拐点之间及左右各2个区间须连续、已结束且起点未截断。价格须严格{bullish ? '低于' : '高于'}各自左右肩部，每次价差须大于该肩部和拐点价格绝对值较大值 × Number.EPSILON × 32；同价极值取最后一笔，不要求CVD同时形成独立拐点。</p>
      <div className="flow-table flow-signal-table" tabIndex={0} role="region" aria-label="两处价格拐点及确认肩部数据">
        <table><thead><tr><th>位置</th><th>UTC区间 [起, 止)</th><th>{bullish ? '最低价' : '最高价'} (USDT)</th><th>Delta ({unit})</th><th>笔数</th><th>区间状态</th></tr></thead>
          <tbody>{e.pivotBarTimesMs.flatMap((pivot, index) => Array.from({ length: s.pivotSpan * 2 + 1 }, (_, i) => {
            const offset = i - s.pivotSpan, at = pivot + offset * s.barSeconds * 1000, bar = s.bars.find(b => b.timeMs === at);
            return <tr key={`${index}:${at}`}><td>拐点{index + 1} · {offset === 0 ? '极值区间' : `${offset < 0 ? '左' : '右'}肩${Math.abs(offset)}`}</td><td>{exactTime(at)} → {exactTime(at + s.barSeconds * 1000)}</td><td>{bar ? exact(bullish ? bar.low : bar.high) : '未保存'}</td><td>{bar ? exact(bar.delta) : '未保存'}</td><td>{bar?.records ?? '未保存'}</td><td>{bar ? `${bar.closed ? '已结束' : '未结束'} / ${bar.partialStart ? '起点截断' : '起点未截断'}` : '无法复核'}</td></tr>;
          }))}</tbody></table>
      </div>
      <p><strong>数值判定</strong>：{relation}，两极值价格变动绝对值须大于 {exact(e.priceTolerance)} USDT，CVD变动绝对值须大于 {exact(e.volumeTolerance)} {unit}。两极值价格容差 = 两价格绝对值的较大值 × Number.EPSILON × 32；CVD容差 = 本轮截至截止的全部样本成交量 × 1e-10，包含可观测时刻之后的成交，并非仅拐点确认窗口。肩部及失效的价格容差各按实际两价格重算。浮点容差不代表统计显著性。</p>
      <p><strong>失效条件</strong>：从 {exactTime(d.observedAtMs)} 起，收到的后续成交价格{bullish ? '跌破第二低点' : '突破第二高点'} {exact(d.to.price)} USDT，且价差大于两价格绝对值较大值 × Number.EPSILON × 32，即按本地规则标记失效。{e.invalidation ? `已失效：首笔触发成交 #${e.invalidation.tradeId}，${exactTime(e.invalidation.timeMs)}，价格 ${exact(e.invalidation.price)} USDT。` : `截至 ${exactTime(e.asOfMs)} 的收到样本未触发该规则；未触发不代表未来有效。`}</p>
    </>}
    <p className="flow-caution">样本不足8个连续完整区间、出现断档或采集滞后时暂停生成；未结束或起点截断区间不作为拐点和肩部。最多120个区间、5000笔，连续采集逐笔另限10分钟；仅保留最近4条，窗口移动会移除旧记录。{d.kind === 'hidden' ? '隐藏背离未独立验证既有趋势。' : ''}几何候选不证明机构吸筹、挂单吸收或真实成交意图，也不确认反转、延续或入场。</p>
  </div>;
}

function StructurePlot({ structure, unit }: { structure: Extract<Structure, { status: 'available' }>; unit: string }) {
  const { ref, width: plotWidth } = usePlotWidth();
  const { path, divergences, bars } = structure;
  if (!path.length) return null;
  const left = 90, right = plotWidth - 14, width = Math.max(1, right - left);
  const x = (p: FlowPricePoint) => left + (p.timeMs - structure.firstTradeMs) / Math.max(1, structure.lastTradeMs - structure.firstTradeMs) * width;
  const priceLow = Math.min(...path.map(p => p.price)), priceHigh = Math.max(...path.map(p => p.price));
  const cvdLow = Math.min(0, ...path.map(p => p.cvd)), cvdHigh = Math.max(0, ...path.map(p => p.cvd));
  const scale = (v: number, low: number, high: number, top: number) => top + (high > low ? (high - v) / (high - low) * 72 : 36);
  const priceY = (p: FlowPricePoint) => scale(p.price, priceLow, priceHigh, 35);
  const cvdY = (p: FlowPricePoint) => scale(p.cvd, cvdLow, cvdHigh, 176);
  const segments: FlowPricePoint[][] = [];
  for (const point of path) {
    const last = segments.at(-1)?.at(-1);
    if (!last || Math.floor(point.timeMs / (structure.barSeconds * 1000)) - Math.floor(last.timeMs / (structure.barSeconds * 1000)) > 1) segments.push([]);
    segments.at(-1)!.push(point);
  }
  return <svg ref={ref} className="flow-structure-plot" viewBox={`0 0 ${plotWidth} 278`} role="img" aria-label={`同一逐笔样本价格与CVD背离图；价格单位USDT，CVD单位${unit}，两者纵轴独立`}>
    <text x={left} y={16}>价格 · USDT</text><text x={left} y={157}>CVD · {unit} · 本窗口累计</text>
    {[{ low: priceLow, high: priceHigh, top: 35 }, { low: cvdLow, high: cvdHigh, top: 176 }].map(({ low, high, top }) => <g key={top}>{(high > low ? [high, low + (high - low) / 2, low] : [low]).map((n, i) => <g key={i}><line x1={left} x2={right} y1={scale(n, low, high, top)} y2={scale(n, low, high, top)} className="flow-grid"/><text x={left - 8} y={scale(n, low, high, top) + 4} textAnchor="end">{value(n)}</text></g>)}</g>)}
    {bars.filter(b => !b.closed || b.partialStart).map(b => {
      const from = Math.max(structure.firstTradeMs, b.timeMs), to = Math.min(structure.lastTradeMs, b.timeMs + structure.barSeconds * 1000);
      const startX = x({ timeMs: from } as FlowPricePoint), endX = x({ timeMs: to } as FlowPricePoint);
      return <g key={b.timeMs}><rect x={startX} y={30} width={Math.max(0, endX - startX)} height={82} fill="currentColor" opacity=".05"/><rect x={startX} y={171} width={Math.max(0, endX - startX)} height={82} fill="currentColor" opacity=".05"/><title>{`${time(b.timeMs)} ${b.partialStart ? '样本起点截断；' : ''}${!b.closed ? '区间未结束；' : ''}不作为确认拐点或肩部`}</title></g>;
    })}
    {segments.map((points, i) => <g key={i}><polyline points={points.map(p => `${x(p)},${priceY(p)}`).join(' ')} stroke="#6b8792" fill="none" strokeWidth="1.5"/><polyline points={points.map(p => `${x(p)},${cvdY(p)}`).join(' ')} stroke="#718bdd" fill="none" strokeWidth="1.5"/></g>)}
    {divergences.map(d => <g key={d.id} data-flow-divergence={d.id} opacity={d.status === 'invalidated' ? .4 : 1}>
      <title>{`${flowDivergenceLabel(d)}${d.status === 'invalidated' ? '已失效' : '几何候选'}；可观测于${time(d.observedAtMs)}`}</title>
      {[priceY, cvdY].map((y, i) => <g key={i} stroke={d.direction === 'bullish' ? '#279a80' : '#d95868'}><line x1={x(d.from)} y1={y(d.from)} x2={x(d.to)} y2={y(d.to)} strokeWidth="2" strokeDasharray={d.status === 'invalidated' ? '3 4' : '6 3'}/>{[d.from, d.to].map(p => <circle key={p.tradeId} cx={x(p)} cy={y(p)} r="3" fill="var(--surface,#fff)" strokeWidth="1.5"/>)}</g>)}
    </g>)}
    <text x={left} y={273}>{time(structure.firstTradeMs)}</text><text x={right} y={273} textAnchor="end">{time(structure.lastTradeMs)}</text>
  </svg>;
}
