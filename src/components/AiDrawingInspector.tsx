import type { ChartState } from '../../shared/chart';
import { drawingSnapshotNote, drawingSnapshotSource } from '../../shared/drawing-provenance';
import { formatMarketTime, marketTimeZoneLabel } from '../../shared/market-time';
import { formatPrice } from '../../shared/price-format';
import { drawingSemantics } from '../../shared/drawing-semantics';
import { splitMarketSymbol } from '../../shared/market-symbol';
import AiDrawingEvidence from './AiDrawingEvidence';
import { fractalSide } from './ai-drawing-labels';
import { Modal } from './UI';
import './AiDrawingInspector.css';
import { drawingLineGeometry, lineGeometryDescription, lineExtentNames } from '../../shared/line-geometry';
import RegionEvidence from './RegionEvidence';
import SmcEvidence from './SmcEvidence';

export default function AiDrawingInspector({ state, drawingId, onSelect, onClose, layerEnabled = true, onPrepareDelete }: {
  state: ChartState; drawingId: string; onSelect: (id: string) => void; onClose: () => void; layerEnabled?: boolean; onPrepareDelete?: (id: string) => void;
}) {
  const drawing = state.objects.find(object => object.id === drawingId);
  if (!drawing) return null;
  const source = drawingSnapshotSource(state, drawing), note = drawingSnapshotNote(state, drawing);
  const hasOriginalSeries = source.status === 'current' && Boolean(state.snapshot.candles?.length);
  const semantics = drawingSemantics(state, drawing, layerEnabled);
  const primitive = drawing.type === 'trend' ? lineExtentNames[drawing.lineExtent ?? 'segment'] : { horizontal: '无限水平线', rectangle: '矩形区域', arrow: '箭头', text: '文字', path: '多点路径' }[drawing.type];
  const line = drawingLineGeometry(drawing);
  const hasStroke = drawing.type !== 'text' && !fractalSide(drawing);
  const color = /^#[0-9a-f]{6}$/i.test(drawing.color) ? drawing.color : '#5277d5';
  const dashed = drawing.lineStyle ? drawing.lineStyle === 'dashed' : drawing.status === 'tentative';
  return <Modal title="图形依据" onClose={onClose} wide>
    <div className="ai-drawing-inspector">
      <label className="ai-inspector-select">选择图形
        <select aria-label="选择要查看依据的图形" value={drawing.id} onChange={event => onSelect(event.target.value)}>
          {state.objects.map(object => <option key={object.id} value={object.id}>{object.label || object.type}{object.hidden ? ' · 已隐藏' : ''}</option>)}
        </select>
      </label>
      <h3>{drawing.label || drawing.type}</h3>
      <dl className="ai-inspector-meta">
        <div><dt>图表</dt><dd>{state.symbol} · {state.interval}</dd></div>
        <div><dt>生成图层</dt><dd>{semantics.author}</dd></div>
        <div><dt>证据类别</dt><dd>{semantics.category}{semantics.role ? ' · ' + semantics.role : ''}</dd></div>
        <div><dt>保存判定</dt><dd>{semantics.status}</dd></div>
        <div><dt>形成来源</dt><dd>{semantics.provenance}</dd></div>
        <div><dt>行情来源</dt><dd>{state.snapshot.source.toUpperCase()}{state.snapshot.isDemo ? ' · 演示数据' : ''}</dd></div>
        <div><dt>本图采集于</dt><dd>{formatMarketTime(state.snapshot.capturedAt, 'snapshot')} {marketTimeZoneLabel}</dd></div>
      </dl>
      <p className={'ai-inspector-source' + (note ? ' has-warning' : '')}>{note || (source.status === 'current'
        ? '本图形按这份快照计算；确认状态只对应当时的规则判断，不代表当前仍然有效。'
        : semantics.note)}</p>
      <section className="ai-inspector-properties" aria-label="所选图形属性">
        <h4>图形属性</h4>
        <dl className="ai-inspector-meta">
          <div><dt>绘图类型</dt><dd>{fractalSide(drawing) ? '分型点标记' : primitive}</dd></div>
          <div><dt>实际锚点</dt><dd>{drawing.points.length} 点</dd></div>
          {line && <div><dt>延伸方向与有效区间</dt><dd>{drawing.type === 'horizontal' ? '固定价格，向时间两侧无限延伸' : lineGeometryDescription(line)}</dd></div>}
          <div><dt>颜色</dt><dd><span className="ai-inspector-color" style={{ backgroundColor: color }} aria-hidden="true"/>{color}</dd></div>
          <div><dt>显示状态</dt><dd>{semantics.visibility}</dd></div>
          {hasStroke && <><div><dt>主线线型</dt><dd>{dashed ? '虚线' : '实线'}</dd></div><div><dt>主线线宽</dt><dd>{drawing.lineWidth ?? 1.6} px</dd></div></>}
        </dl>
        <p>属性对应当前所选图形；复杂结构的辅助线、点标记和文字按各自规则显示。</p>
      </section>
      <RegionEvidence drawing={drawing}/>
      <SmcEvidence drawing={drawing}/>
      <section className="ai-inspector-edit" aria-label="修改所选图形的方法">
        <h4>如何修改此图形</h4>
        {onPrepareDelete && <p><button type="button" onClick={() => onPrepareDelete(drawing.id)}>准备删除此图形</button><span>将明确指向此图形的指令填入消息框，核对后发送才会删除。</span></p>}
        <p>关闭此窗口后，在分析消息框发送以下任意一条指令。图形 ID 已指定当前对象，每次发送一条，再查看保存后的新版本。</p>
        <ul>
          <li><span>修改颜色（支持红、蓝、绿、紫）</span><code>把 {drawing.id} 改成蓝色</code></li>
          {hasStroke && <><li><span>修改主线线型（实线或虚线）</span><code>把 {drawing.id} 改成虚线</code></li><li><span>修改主线线宽（1–4 的整数）</span><code>把 {drawing.id} 线宽改为 2</code></li></>}
          <li><span>{drawing.hidden ? '重新显示' : '隐藏此图形'}</span><code>{drawing.hidden ? '显示' : '隐藏'}图形 {drawing.id}</code></li>
          <li><span>删除此图形</span><code>删除图形 {drawing.id}</code></li>
        </ul>
        <p>这里按单个对象查看；上面的指令只指定此图形。已计算结构的标签、锚点与形成依据遵循原规则，需要改变结构判断时请重新分析。隐藏或修改样式会保留形成依据。</p>
      </section>
      {drawing.priceAction && !hasOriginalSeries && <p className="ai-inspector-missing">此窗口未提供与本图形计算快照匹配的原K线序列；以下仅展示已存形态元数据，当前无法核对前序语境，不能用本图行情替代或补造原行情。</p>}
      {drawing.explanation && !drawing.priceAction && <p className="ai-inspector-explanation">{drawing.explanation}</p>}
      <AiDrawingEvidence key={drawing.id} drawing={drawing} expanded/>
      {!drawing.basis && !drawing.assessment && <p className="ai-inspector-missing">此图形没有保存进一步的形成规则，不能从绘图坐标补造确认依据。</p>}
      <details className="ai-inspector-coordinates">
        <summary>绘图坐标 · {drawing.points.length} 点</summary>
        <p>以下是实际绘图坐标。延伸端点不是目标价，真实拐点和确认条件请以形成依据为准。</p>
        <div className="ai-inspector-table"><table aria-label="图形绘图坐标"><thead><tr><th>坐标</th><th>时间（{marketTimeZoneLabel}）</th><th>价格（{drawing.priceAction?.quote ?? state.snapshot.market?.quote ?? splitMarketSymbol(state.symbol)?.quote ?? '单位未知'}）</th></tr></thead><tbody>
          {drawing.points.map((point, index) => <tr key={index}><th scope="row">{drawing.pointLabels?.[index] || `点 ${index + 1}`}</th><td>{formatMarketTime(point.time, 'snapshot')}</td><td>{formatPrice(point.price)}</td></tr>)}
        </tbody></table></div>
      </details>
      <details className="ai-inspector-identifiers"><summary>图形标识</summary><dl><div><dt>图形 ID</dt><dd>{drawing.id}</dd></div><div><dt>证据 ID</dt><dd>{drawing.evidenceIds.length ? drawing.evidenceIds.join('、') : '未保存'}</dd></div></dl></details>
    </div>
  </Modal>;
}
