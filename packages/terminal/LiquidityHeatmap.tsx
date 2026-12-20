import { useEffect, useMemo, useState } from 'react';
import { RefreshCw, X } from 'lucide-react';
import { buildLiquidityGrid, formatLiquidityNumber as num, formatLiquidityPrice as price, LIQUIDITY_LIMITS, liquidityIntensity, liquidityValue, readLiquiditySnapshot, retainLiquiditySnapshots, type LiquidityInput, type LiquiditySnapshot, type LiquidityUnit } from '../../shared/liquidity-heatmap';
import { formatMarketTime, marketTimeZoneLabel } from '../../shared/market-time';
import '../../src/components/LiquidityHeatmap.css';

type Props = { market: LiquidityInput | null; frozen?: boolean; paused?: boolean; error?: string; loading?: boolean; onRefresh: () => void; onClose: () => void };
const clock = (t: number) => formatMarketTime(t, 'clock');
const stamp = (t: number | null) => t === null ? '未知，上游未提供' : formatMarketTime(t, 'snapshot');

export default function LiquidityHeatmap(p: Props) {
  const key = `${p.frozen ? 'frozen' : 'live'}:${p.market?.market?.id ?? p.market?.source ?? ''}:${p.market?.symbol ?? ''}`;
  return <LiquidityView key={key} {...p}/>;
}
function LiquidityView({ market, frozen, paused, error, loading, onRefresh, onClose }: Props) {
  const [now, setNow] = useState(() => Date.now() / 1000);
  const [samples, setSamples] = useState<LiquiditySnapshot[]>([]);
  const [unit, setUnit] = useState<LiquidityUnit>('quote');
  const [pickedTime, setPickedTime] = useState<number | null>(null), [row, setRow] = useState(16);
  useEffect(() => {
    const tick = () => { if (!document.hidden) setNow(Date.now() / 1000); };
    const timer = setInterval(tick, 1000); document.addEventListener('visibilitychange', tick);
    return () => { clearInterval(timer); document.removeEventListener('visibilitychange', tick); };
  }, []);
  const reading = useMemo(() => frozen ? { reason: '本轮分析未保存订单簿；不能用当前挂单补成历史快照。' } : readLiquiditySnapshot(market, now), [market, frozen, now]);
  useEffect(() => {
    if (frozen) return;
    setSamples(previous => {
      const next = retainLiquiditySnapshots(previous, reading.snapshot, now);
      return next.length === previous.length && next.every((s, i) => s === previous[i]) ? previous : next;
    });
  }, [reading, now, frozen]);
  const grid = useMemo(() => buildLiquidityGrid(samples), [samples]);
  const last = samples.at(-1), conflict = Boolean(last && reading.snapshot?.observedAt === last.observedAt && JSON.stringify(reading.snapshot) !== JSON.stringify(last));
  const aged = Boolean(last && now - last.observedAt > LIQUIDITY_LIMITS.staleSeconds);
  const oldResponse = Boolean(last && reading.snapshot && reading.snapshot.observedAt < last.observedAt);
  const status = frozen ? '分析快照未保存盘口' : !last ? '等待有效快照' : aged ? '已陈旧' : paused ? '更新暂停' : error || reading.reason || conflict || oldResponse ? '更新未确认' : '采样观察中';
  const selected = grid?.columns.find(c => c.snapshot.observedAt === pickedTime) ?? grid?.columns.at(-1);
  const cell = selected?.cells[row], m = last?.market ?? market?.market;
  const unitLabel = unit === 'base' ? m?.base ?? '基础币' : m?.quote ?? '报价币';
  const max = grid ? Math.max(...grid.columns.flatMap(c => c.cells.flatMap(v => [liquidityValue(v, 'bid', unit), liquidityValue(v, 'ask', unit)]))) : 0;
  const firstTime = samples[0]?.observedAt ?? 0, lastTime = last?.observedAt ?? 0;
  const span = Math.max(30, lastTime - firstTime), start = firstTime - 8, end = firstTime + span + 8;
  const x = (t: number) => 86 + (t - start) / (end - start) * 600;
  const rowY = (r: number) => 22 + (31 - r) * 5;
  const actual = (t: number) => Math.min(10, ...samples.filter(s => s.observedAt !== t).map(s => Math.abs(x(s.observedAt) - x(t)) * .8));
  return <section className="liquidity-panel" aria-label="挂单流动性快照热力图">
    <header><div><strong>挂单流动性 <small>快照热力图</small></strong><span>{m ? `${m.exchange.toUpperCase()} · ${m.unifiedSymbol} · ${m.type === 'perpetual' ? '永续' : '现货'}` : '等待市场身份'}</span></div><span className={'liquidity-status '+(aged || paused || error || reading.reason || conflict || oldResponse ? 'is-warning' : '')} role="status">{status}</span><button aria-label="刷新挂单快照" title="随主行情刷新，不增加独立轮询" disabled={frozen || paused || loading} onClick={onRefresh}><RefreshCw size={14}/></button><button aria-label="关闭流动性热力图" onClick={onClose}><X size={15}/></button></header>
    <p className="liquidity-intro">颜色表示本页已观察到的限价挂单量；仅覆盖每侧最多20档。挂单可随时撤回，不代表成交、强平位置或必然支撑阻力。</p>
    {!last && <p className="liquidity-empty" role="status">{frozen ? reading.reason : loading ? '正在随主行情读取公开订单簿…' : reading.reason}{frozen && ' 返回实时行情后可观察新的挂单快照。'}</p>}
    {last && <>
      <div className="liquidity-meta"><span>最新采样 {stamp(last.observedAt)} · {Math.max(0, Math.floor(now - last.observedAt))}秒前</span><span>上游时间 {stamp(last.exchangeTime)}</span><span>买 {last.bids.length}档 / 卖 {last.asks.length}档</span><label>量值 <select aria-label="挂单量值单位" value={unit} onChange={e => setUnit(e.target.value as LiquidityUnit)}><option value="quote">名义额 ({m?.quote})</option><option value="base">数量 ({m?.base})</option></select></label></div>
      {(aged || paused || error || reading.reason || conflict || oldResponse) && <p className="liquidity-notice" role="status">{aged ? '超过90秒未取得新有效盘口，旧列仅供回看。' : paused ? '行情更新暂停，保留原采样时间。' : conflict ? '同一采样秒出现冲突快照，保留先前记录。' : oldResponse ? '收到更早的快照，未回退本页观察记录。' : error ? '行情读取失败；当前只显示先前观察。' : reading.reason} 新价格或WebSocket心跳不会刷新挂单时间。</p>}
      {!grid ? <p role="alert">盘口数值跨度或汇总超出可安全显示范围，已暂停绘图。</p> : <>
        <svg className="liquidity-plot" viewBox="0 0 710 210" role="img" aria-label={`挂单快照价格与时间热力图，买方绿色、卖方橙色，${samples.length}份实际快照，量值单位${unitLabel}`}>
          <rect x="86" y="21" width="600" height="162" className="liquidity-plot-bg"/>
          {[0, 8, 16, 24, 32].map(r => <g key={r}><line x1="86" x2="686" y1={22 + (32 - r) * 5} y2={22 + (32 - r) * 5}/><text x="79" y={25 + (32 - r) * 5} textAnchor="end">{price(grid.low + r * grid.step)}</text></g>)}
          <text x="86" y="13">价格 · {m?.quote}</text>
          {grid.columns.flatMap(c => c.cells.flatMap((v, r) => (['bid', 'ask'] as const).map(side => {
            const value = liquidityValue(v, side, unit); if (!value) return null;
            const both = v.bidLevels && v.askLevels, width = Math.max(.05, actual(c.snapshot.observedAt));
            return <rect key={`${c.snapshot.observedAt}:${r}:${side}`} x={x(c.snapshot.observedAt) - width / 2 + (both && side === 'ask' ? width / 2 : 0)} y={rowY(r)} width={both ? width / 2 : width} height="4.8" fill={side === 'bid' ? '#32c6ad' : '#f4ad66'} fillOpacity={.2 + .8 * liquidityIntensity(value, max)} onPointerEnter={() => { setPickedTime(c.snapshot.observedAt); setRow(r); }} onClick={() => { setPickedTime(c.snapshot.observedAt); setRow(r); }}><title>{clock(c.snapshot.observedAt)} · {side === 'bid' ? '买方' : '卖方'} {num(value)} {unitLabel}</title></rect>;
          })))}
          {selected && <rect x={x(selected.snapshot.observedAt) - 6} y={rowY(row) - 1} width="12" height="6" fill="none" stroke="#f1f5f9" strokeWidth=".8" pointerEvents="none"/>}
          <text x="86" y="202">{clock(firstTime)}</text><text x="686" y="202" textAnchor="end">{clock(lastTime)} · {marketTimeZoneLabel}</text>
        </svg>
        <div className="liquidity-legend"><span><i className="bid"/>买方挂单</span><span><i className="ask"/>卖方挂单</span><span className="liquidity-gradient"/><span>少 → 多 · 对数色阶 · 本页共用上限 {num(max)} {unitLabel}</span></div>
        <div className="liquidity-inspector"><label>观察快照 <select aria-label="观察挂单快照" value={selected?.snapshot.observedAt} onChange={e => setPickedTime(Number(e.target.value))}>{grid.columns.map(c => <option key={c.snapshot.observedAt} value={c.snapshot.observedAt}>{clock(c.snapshot.observedAt)}</option>)}</select></label><label>价格区间 <select aria-label="观察挂单价格区间" value={row} onChange={e => setRow(Number(e.target.value))}>{Array.from({ length: grid.rows }, (_, r) => <option key={r} value={r}>{price(grid.low + r * grid.step)} — {price(r === 31 ? grid.high : grid.low + (r + 1) * grid.step)}</option>)}</select></label></div>
        {cell && selected && <p className="liquidity-values" aria-live="polite">{clock(selected.snapshot.observedAt)} · 买方 {cell.bidLevels ? `${num(liquidityValue(cell, 'bid', unit))} ${unitLabel}（${cell.bidLevels}档）` : '无返回档位'} · 卖方 {cell.askLevels ? `${num(liquidityValue(cell, 'ask', unit))} ${unitLabel}（${cell.askLevels}档）` : '无返回档位'}</p>}
      </>}
      <details><summary>采样范围与计算依据 · 本页{samples.length}份快照</summary><p>只保留打开面板后实际收到的最多40份、最近20分钟快照；关闭面板即清空，不补取过去盘口。每列是一个独立采样点，横向间距遵从实际时间，不连接、不插值；空白表示未采样或未返回档位，不能认定挂单量为零。</p><p>价格范围 {price(grid?.low ?? last.bids.at(-1)![0])} — {price(grid?.high ?? last.asks.at(-1)![0])} {m?.quote}。32个等宽价格桶，左闭右开、最顶部含上边界；桶宽 {grid ? price(grid.step) : '不可计算'}。买卖分开相加；数量为每档amount之和，名义额为每档price×amount之和。色阶按本页可见快照归一化，切单位或新采样会调整，颜色不表示胜率。</p><p>采样复用主行情现有REST快照，通常约30–60秒核对；不随ticker/WS逐笔更新。上游序列未保存，未重建增量订单簿；不从离散快照判断撤单、主动买卖或资金流入。此面板仅作指标观察，未新增AI热力图推理。</p><p>当前所选快照：采样 {stamp(selected?.snapshot.observedAt ?? last.observedAt)}；上游 {stamp(selected?.snapshot.exchangeTime ?? null)}；市场 {m?.id}。</p></details>
    </>}
  </section>;
}
