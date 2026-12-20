import { useEffect, useRef, useState } from 'react';
import type { FootprintOptions, OrderFlowFootprint as Footprint } from '../../shared/order-flow';
import { formatMarketTime, marketTimeZoneLabel } from '../../shared/market-time';

const volume = (n: number) => n !== 0 && Math.abs(n) < .00001 ? n.toExponential(2) : n.toLocaleString('en-US', { maximumFractionDigits: 5 });
const timestamp = (n: number) => formatMarketTime(n / 1000, 'clock');
const exactTime = (n: number) => Number.isFinite(n) && Math.abs(n) <= 8_640_000_000_000_000 ? new Date(n).toISOString() : '时间不可用';
type AvailableFootprint = Extract<Footprint, { status: 'available' }>;

export default function OrderFlowFootprint({ footprint, unit, frozen, options, onChange, asOfMs }: {
  footprint?: Footprint; unit: string; frozen: boolean; options: FootprintOptions; onChange: (options: FootprintOptions) => void; asOfMs?: number;
}) {
  const [draft, setDraft] = useState(options.priceStep === undefined ? '' : String(options.priceStep));
  const [selection, setSelection] = useState<{ data: AvailableFootprint; barTime: number; price: number }>();
  const detail = useRef<HTMLElement>(null);
  useEffect(() => { setDraft(options.priceStep === undefined ? '' : String(options.priceStep)); }, [options.priceStep]);
  const data = footprint?.status === 'available' ? footprint : undefined;
  // A refreshed sample must be selected again, even when its grid is unchanged.
  const selectedBar = data && selection?.data === data ? data.bars.find(bar => bar.timeMs === selection.barTime) : undefined;
  const selectedCell = selectedBar?.cells.find(cell => cell.price === selection?.price);
  useEffect(() => {
    if (!selectedCell) return;
    detail.current?.scrollIntoView({ block: 'nearest' });
    detail.current?.focus({ preventScroll: true });
  }, [selectedBar, selectedCell]);
  const price = (value: number) => value.toLocaleString('en-US', { maximumFractionDigits: Math.min(12, Math.max(2, Math.ceil(-Math.log10(data?.priceStep ?? 1)) + 2)) });
  return <details className="flow-footprint">
    <summary>价格足迹 · 买卖失衡</summary>
    <form className="foot-controls" onSubmit={event => {
      event.preventDefault();
      if (frozen) return;
      const priceStep = draft.trim() === '' ? undefined : Number(draft);
      if (priceStep !== undefined && (!Number.isFinite(priceStep) || priceStep < 1e-12 || priceStep > 1e9)) return;
      onChange({ ...options, priceStep });
    }}>
      <label>足迹区间<select aria-label="足迹区间" disabled={frozen} value={frozen && data ? data.barSeconds : options.barSeconds ?? 60} onChange={event => onChange({ ...options, barSeconds: Number(event.target.value) as FootprintOptions['barSeconds'] })}>
        <option value={10}>10秒</option><option value={30}>30秒</option><option value={60}>1分钟</option><option value={300}>5分钟</option><option value={900}>15分钟</option>
      </select></label>
      <label>价格间隔<input aria-label="足迹价格间隔" type="number" step="any" min="0.000000000001" max="1000000000" disabled={frozen} value={frozen && data ? data.autoStep ? '' : data.priceStep : draft} placeholder="自动" onChange={event => setDraft(event.target.value)}/></label>
      <button disabled={frozen} type="submit">应用</button>
      <span>{data ? `${data.autoStep ? '自动' : '固定'}间隔 ${price(data.priceStep)} USDT` : '留空使用自动间隔'}</span>
    </form>
    {!data ? <p role="status">{footprint?.status === 'unavailable' ? footprint.reason : '本轮未保存逐价足迹；可切换实时窗口读取。'}</p> : <>
      <p className="foot-legend">卖量在左 · 买量在右 · 单位 {unit} · 彩色边线：≥{data.imbalanceRatio}:1 对角失衡 · 粗边线：连续{data.stackedLevels}层 · POC：区间内最大成交量价格组</p>
      <p className="flow-window">足迹实际成交 {timestamp(data.firstTradeMs)} — {timestamp(data.lastTradeMs)} · {marketTimeZoneLabel} · {data.records}条 · 最近最多6个{data.barSeconds}秒区间{!data.signalsAvailable ? ' · 数据滞后或断档，暂停失衡识别' : ''}</p>
      <p>点击任一买量或卖量，可查看该时间桶、价格组的两侧成交量、Delta、笔数与边界；也可用 Tab 和 Enter 打开。</p>
      <p>未收到成交的时间桶不新增列；已展示时间桶内的空价格组显示 0。两者都只说明当前收到的样本，不代表该时段或价格没有市场成交。</p>
      {selectedBar && selectedCell && <section ref={detail} tabIndex={-1} className="foot-cell-detail" aria-label="足迹单元格详情" aria-live="polite">
        <div><strong>单元格成交明细</strong><button type="button" onClick={() => setSelection(undefined)}>关闭单元格详情</button></div>
        <p>价格区间 [{String(selectedCell.price)}, {String(selectedCell.priceUpper)}) USDT，下界包含，上界不含。{data.autoStep ? '自动' : '固定'}价格间隔 {String(data.priceStep)} USDT。</p>
        <p>时间桶 [{exactTime(selectedBar.timeMs)}, {exactTime(selectedBar.timeMs + data.barSeconds * 1000)})，UTC 毫秒，下界包含，上界不含。{selectedBar.partialStart ? '样本起点截断；' : ''}{selectedBar.closed ? '该时间桶已结束。' : '该时间桶尚未结束，只汇总已收到且不晚于截止时刻的成交。'}</p>
        {asOfMs !== undefined && <p>本轮截止 {exactTime(asOfMs)}，截止时刻成交计入，之后成交排除。</p>}
        <dl><div><dt>主动卖量</dt><dd>{String(selectedCell.sellVolume)} {unit}</dd></div><div><dt>主动买量</dt><dd>{String(selectedCell.buyVolume)} {unit}</dd></div><div><dt>单元格 Delta（买减卖）</dt><dd>{selectedCell.buyVolume > selectedCell.sellVolume ? '+' : ''}{String(selectedCell.buyVolume - selectedCell.sellVolume)} {unit}</dd></div><div><dt>成交笔数</dt><dd>{selectedCell.records}</dd></div></dl>
        <p>Delta = 主动买量 − 主动卖量；数量按基础币 {unit} 相加，成交笔数按收到的去重成交记录计数，聚合成交不展开为多笔。仅覆盖当前样本；{selectedCell.records ? '单元格量差不代表完整市场方向。' : '该组没有收到成交，0 表示样本内为空，不证明市场无人交易。'}</p>
      </section>}
      <div className="foot-grid" tabIndex={0} aria-label="可滚动的逐价足迹表">
        <table aria-label="逐价主动买卖足迹">
          <thead><tr><th scope="col">价格区间<br/><small>USDT · 下界含，上界不含</small></th>{data.bars.map(bar => <th scope="colgroup" colSpan={2} key={bar.timeMs}>{timestamp(bar.timeMs)}<small>{[bar.partialStart && '起点截断', !bar.closed && '未收盘'].filter(Boolean).join(' · ') || '区间已结束'}</small><span>卖量　×　买量</span></th>)}</tr></thead>
          <tbody>{[...data.priceLevels.keys()].reverse().map(index => <tr key={data.priceLevels[index]}><th scope="row">{price(data.priceLevels[index])}–{price(data.bars[0].cells[index].priceUpper)}</th>{data.bars.map(bar => {
            const cell = bar.cells[index], maximum = Math.max(...bar.cells.flatMap(c => [c.buyVolume, c.sellVolume]), Number.EPSILON);
            const poc = cell.price === bar.pocPrice, valueArea = cell.price >= bar.valueAreaLow && cell.priceUpper <= bar.valueAreaHigh;
            const common = `${price(cell.price)}–${price(cell.priceUpper)} USDT；${poc ? 'POC；' : ''}${valueArea ? '70%价值区内；' : ''}`;
            return <CellPair key={bar.timeMs} sell={cell.sellVolume} buy={cell.buyVolume} maximum={maximum} unit={unit} title={common} poc={poc} valueArea={valueArea} sellImbalance={cell.sellImbalance} buyImbalance={cell.buyImbalance} stackedSell={cell.stackedSell} stackedBuy={cell.stackedBuy} records={cell.records} timeLabel={timestamp(bar.timeMs)} selected={selectedBar === bar && selectedCell === cell} onSelect={() => setSelection({ data, barTime: bar.timeMs, price: cell.price })}/>;
          })}</tr>)}</tbody>
          <tfoot><tr><th scope="row">区间 Delta</th>{data.bars.map(bar => <td colSpan={2} key={bar.timeMs} className={bar.delta >= 0 ? 'positive' : 'negative'}>{bar.delta > 0 ? '+' : ''}{volume(bar.delta)} {unit}</td>)}</tr><tr><th scope="row">POC / VA70%</th>{data.bars.map(bar => <td colSpan={2} key={bar.timeMs}>{price(bar.pocPrice)}<small>{price(bar.valueAreaLow)}–{price(bar.valueAreaHigh)}</small></td>)}</tr></tfoot>
        </table>
      </div>
      <details className="foot-basis"><summary>足迹计算依据</summary>{data.warnings.map(warning => <p key={warning}>{warning}</p>)}<p>这里显示成交分布和量比；CVD背离另见价格/CVD面板。不检测挂单吸收；失衡不等于趋势反转或入场信号。</p></details>
    </>}
  </details>;
}

function CellPair({ sell, buy, maximum, unit, title, poc, valueArea, sellImbalance, buyImbalance, stackedSell, stackedBuy, records, timeLabel, selected, onSelect }: {
  sell: number; buy: number; maximum: number; unit: string; title: string; poc: boolean; valueArea: boolean; sellImbalance: boolean; buyImbalance: boolean; stackedSell: boolean; stackedBuy: boolean; records: number; timeLabel: string; selected: boolean; onSelect: () => void;
}) {
  const classes = `${poc ? ' foot-poc' : ''}${valueArea ? ' foot-value-area' : ''}`;
  const explanation = `${timeLabel}；${title}主动卖量 ${String(sell)} ${unit}；主动买量 ${String(buy)} ${unit}；Delta（买减卖）${String(buy - sell)} ${unit}；${records}笔；点击查看聚合边界`;
  return <>
    <td className={`foot-sell${classes}${sellImbalance ? ' foot-imbalance' : ''}${stackedSell ? ' foot-stacked' : ''}`} style={{ backgroundColor: sell ? `rgba(217,88,104,${.04 + sell / maximum * .22})` : undefined }} title={`${explanation}${sellImbalance ? '；达到卖方对角失衡阈值' : ''}${stackedSell ? '；连续堆叠' : ''}`}><button type="button" className="foot-cell-button" aria-label={`查看卖量单元格：${explanation}`} aria-pressed={selected} onClick={onSelect}>{volume(sell)}{poc && <small>POC</small>}</button></td>
    <td className={`foot-buy${classes}${buyImbalance ? ' foot-imbalance' : ''}${stackedBuy ? ' foot-stacked' : ''}`} style={{ backgroundColor: buy ? `rgba(39,154,128,${.04 + buy / maximum * .22})` : undefined }} title={`${explanation}${buyImbalance ? '；达到买方对角失衡阈值' : ''}${stackedBuy ? '；连续堆叠' : ''}`}><button type="button" className="foot-cell-button" aria-label={`查看买量单元格：${explanation}`} aria-pressed={selected} onClick={onSelect}>{volume(buy)}</button></td>
  </>;
}
