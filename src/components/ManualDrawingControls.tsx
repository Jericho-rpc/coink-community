import { useEffect, useRef, useState, type FormEvent } from 'react';
import './ManualDrawingControls.css';
import { lineExtentNames, lineExtents, validLineExtent, lineGeometryDescription, type LineExtent } from '../../shared/line-geometry';
import { useText } from '../language';

export type ManualPoint = { logical: number; price: number; time?: number };
export type ManualDrawing = { id: string; type: 'horizontal' | 'trend' | 'rectangle' | 'fib'; first: ManualPoint; second: ManualPoint; color: string; lineExtent?: LineExtent };
export const MANUAL_DRAWING_NAMES = { horizontal: '水平线', trend: '趋势线', rectangle: '矩形', fib: '斐波那契' } as const;
export const manualDrawingName = (d: ManualDrawing) => d.type === 'trend' ? lineExtentNames[d.lineExtent ?? 'segment'] : d.type === 'horizontal' ? '无限水平线' : MANUAL_DRAWING_NAMES[d.type];
const extentLabels: Record<LineExtent, string> = { segment: 'Line segment', 'ray-right': 'Right ray', infinite: 'Infinite line' };
const drawingLabels = { horizontal: 'Infinite horizontal line', rectangle: 'Rectangle', fib: 'Fibonacci retracement' };
export const manualDrawingLabel = (drawing: ManualDrawing, t: ReturnType<typeof useText>) => t(
  manualDrawingName(drawing), drawing.type === 'trend' ? extentLabels[drawing.lineExtent ?? 'segment'] : drawingLabels[drawing.type],
);
const editorErrors: Readonly<Record<string, string>> = {
  '价格须为有限数值。': 'Enter a finite number for the price.',
  '请填写完整的锚点时间或 K 线位置。': 'Enter the anchor time or candle position.',
  '锚点时间或 K 线位置无效。': 'The anchor time or candle position is invalid.',
  '线段和射线须有不同的锚点时间、正价位及有效延伸类型。': 'Choose different anchor times, positive prices, and a valid line extent.',
  '图形历史已更新；输入仍保留，请取消后重新选择，避免覆盖恢复结果。': 'Drawing history changed. Your edits are still here. Cancel and reselect the drawing before editing.',
  '图形已在其他视图更新或删除，请取消后重新选择。': 'This drawing was updated or deleted in another view. Cancel and reselect it.',
  '原手绘已更新，请取消后重新选择。': 'This drawing changed. Cancel and reselect it.',
};
const pointTime = (p: ManualPoint) => {
  if (p.time === undefined) return String(p.logical);
  const date = new Date(p.time * 1000);
  return Number.isFinite(date.getTime()) ? date.toISOString().slice(0, -1) : '';
};
type Fields = { firstPrice: string; firstTime: string; secondPrice: string; secondTime: string; extent?: LineExtent };
const fieldsOf = (d: ManualDrawing): Fields => ({ firstPrice: String(d.first.price), firstTime: pointTime(d.first), secondPrice: String(d.second.price), secondTime: pointTime(d.second), ...(d.type === 'trend' ? { extent: d.lineExtent ?? 'segment' } : {}) });

export function editedManualDrawing(original: ManualDrawing, fields: Fields, logicalAtTime: (time: number) => number): ManualDrawing {
  const point = (old: ManualPoint, priceText: string, timeText: string): ManualPoint => {
    if (!priceText.trim() || !Number.isFinite(Number(priceText))) throw Error('价格须为有限数值。');
    if (!timeText.trim()) throw Error('请填写完整的锚点时间或 K 线位置。');
    const time = old.time === undefined ? undefined : timeText === pointTime(old) ? old.time : Date.parse(timeText + 'Z') / 1000;
    const logical = time === undefined ? Number(timeText) : logicalAtTime(time);
    if (!Number.isFinite(logical) || time !== undefined && !Number.isFinite(time)) throw Error('锚点时间或 K 线位置无效。');
    return { ...old, logical, price: Number(priceText), ...(time === undefined ? {} : { time }) };
  };
  const first = point(original.first, fields.firstPrice, fields.firstTime);
  const second = original.type === 'horizontal' ? { ...first } : point(original.second, fields.secondPrice, fields.secondTime);
  if (original.type !== 'trend') return { ...original, first, second };
  if (!validLineExtent(fields.extent ?? original.lineExtent ?? 'segment') || first.price <= 0 || second.price <= 0 || (first.time ?? first.logical) === (second.time ?? second.logical)) throw Error('线段和射线须有不同的锚点时间、正价位及有效延伸类型。');
  const ordered = (first.time ?? first.logical) < (second.time ?? second.logical) ? [first, second] : [second, first];
  return { ...original, first: ordered[0], second: ordered[1], lineExtent: fields.extent ?? original.lineExtent ?? 'segment' };
}

function DrawingEditor({ drawing, removed, quoteUnit, logicalAtTime, onApply, onCancel, onDelete, onDirtyChange }: {
  drawing: ManualDrawing; quoteUnit: string; logicalAtTime: (time: number) => number;
  removed: boolean;
  onApply: (drawing: ManualDrawing, original: ManualDrawing) => string | undefined; onCancel: () => void; onDelete: () => void;
  onDirtyChange: (dirty: boolean) => void;
}) {
  const t = useText();
  const [original, setOriginal] = useState(drawing), [fields, setFields] = useState(() => fieldsOf(drawing)), [error, setError] = useState('');
  const dirty = JSON.stringify(fields) !== JSON.stringify(fieldsOf(original));
  const stale = removed || JSON.stringify(original) !== JSON.stringify(drawing);
  useEffect(() => { onDirtyChange(dirty); return () => onDirtyChange(false); }, [dirty, onDirtyChange]);
  const change = (key: keyof Fields, value: string) => { setFields(current => ({ ...current, [key]: value })); setError(''); };
  const submit = (event: FormEvent) => {
    event.preventDefault();
    if (stale) { setError('图形历史已更新；输入仍保留，请取消后重新选择，避免覆盖恢复结果。'); return; }
    try {
      const next = editedManualDrawing(original, fields, logicalAtTime), issue = onApply(next, original);
      if (issue) { setError(issue); return; }
      setOriginal(next); setFields(fieldsOf(next)); setError('');
    } catch (reason) { setError((reason as Error).message); }
  };
  const anchors = original.type === 'horizontal' ? ['first'] as const : ['first', 'second'] as const;
  const extent = original.lineExtent ?? 'segment';
  const englishGeometry = extent === 'ray-right' ? `Right ray: starts at ${pointTime(original.first).replace('T', ' ')} UTC and extends forward through the second anchor.` : extent === 'infinite' ? 'Infinite line: extends in both directions.' : `Line segment: from ${pointTime(original.first).replace('T', ' ')} to ${pointTime(original.second).replace('T', ' ')} UTC, including both endpoints.`;
  return <form className="mc-manual-form" onSubmit={submit} noValidate aria-label={t('编辑手绘图形', 'Edit manual drawing')}>
    <strong>{t('编辑', 'Edit ')}{manualDrawingLabel(original, t)}</strong>
    {original.type === 'trend' && <label>{t('几何类型', 'Line extent')}<select aria-label={t('手绘线的几何类型', 'Manual line extent')} value={fields.extent} onChange={e => change('extent', e.target.value)}>{lineExtents.map(extent => <option key={extent} value={extent}>{t(lineExtentNames[extent], extentLabels[extent])}</option>)}</select></label>}
    {original.type === 'horizontal' ? <p>{t('无限水平线：固定价格，向时间两侧延伸。', 'Infinite horizontal line at a fixed price. It extends in both directions.')}</p> : original.type === 'trend' && <p>{original.first.time !== undefined && original.second.time !== undefined ? t(lineGeometryDescription({start:original.first as Required<ManualPoint>,end:original.second as Required<ManualPoint>,extent}), englishGeometry) : t('旧图形沿用K线索引；线段仅在两点间显示，向右射线只从较早锚点向右延伸。', 'Older drawings use candle indexes. A segment stays between its anchors. A right ray extends forward from the earlier anchor.')}</p>}
    {anchors.map((anchor, index) => <fieldset key={anchor}><legend>{original.type === 'horizontal' ? t('水平位置', 'Horizontal position') : t(`锚点 ${index + 1}`, `Anchor ${index + 1}`)}</legend>
      <label>{t(`价格（${quoteUnit}）`, `Price (${quoteUnit})`)}<input aria-label={t(`锚点 ${index + 1} 价格`, `Anchor ${index + 1} price`)} type="number" step="any" value={fields[`${anchor}Price`]} onChange={e => change(`${anchor}Price`, e.target.value)} /></label>
      {original.type !== 'horizontal' && <label>{original[anchor].time === undefined ? t('K 线位置（旧图形索引）', 'Candle position (legacy index)') : t('时间（UTC）', 'Time (UTC)')}<input aria-label={t(`锚点 ${index + 1} ${original[anchor].time === undefined ? 'K线位置' : '时间UTC'}`, `Anchor ${index + 1} ${original[anchor].time === undefined ? 'candle position' : 'time (UTC)'}`)} type={original[anchor].time === undefined ? 'number' : 'datetime-local'} step="any" value={fields[`${anchor}Time`]} onChange={e => change(`${anchor}Time`, e.target.value)} /></label>}
    </fieldset>)}
    {error && <p role="alert">{t(error, editorErrors[error] ?? error)}</p>}
    {removed && <p role="alert">{t('所选手绘已被其他视图的历史操作移除。未保存输入仍保留；请取消编辑或重新选择，不能用旧草稿重新创建它。', 'The selected drawing was removed in another view. Your unsaved edits are still here. Cancel or choose another drawing.')}</p>}
    {stale && <p role="alert">{t('图形已在其他视图或历史操作中更新。未保存输入仍在此处，请取消后重新选择。', 'This drawing changed in another view or through undo or redo. Your unsaved edits are still here. Cancel and select it again.')}</p>}
    {dirty && <p>{t('有未保存输入，手绘撤销和重做暂不可用。请先保存或取消编辑。', 'Save or cancel your edits before using undo or redo.')}</p>}
    <p>{t('输入在“保存修改”后才生效。取消、Esc、切换对象或工具会放弃未保存输入。旧图形没有时间锚点时沿用其 K 线索引。', 'Click Save changes to apply edits. Cancel, Esc, or switching drawings or tools discards unsaved edits. Older drawings use candle indexes when time anchors are unavailable.')}</p>
    <div className="mc-manual-buttons"><button type="submit">{t('保存修改', 'Save changes')}</button><button type="button" onClick={onCancel}>{t('取消编辑', 'Cancel editing')}</button><button type="button" onClick={onDelete}>{t('删除所选图形', 'Delete selected drawing')}</button></div>
  </form>;
}

export default function ManualDrawingControls({ drawings, selectedId, open, scope, enabled, quoteUnit, logicalAtTime, onOpen, onSelect, onApply, onCancel, onDelete, onDirtyChange, undoCount, redoCount, historyBlocked, onHistory }: {
  drawings: ManualDrawing[]; selectedId?: string; open: boolean; scope: string; enabled: boolean; quoteUnit: string; logicalAtTime: (time: number) => number;
  onOpen: () => void; onSelect: (id: string) => void; onApply: (next: ManualDrawing, original: ManualDrawing) => string | undefined; onCancel: () => void; onDelete: () => void;
  onDirtyChange: (dirty: boolean) => void; undoCount: number; redoCount: number; historyBlocked: boolean; onHistory: (action: 'undo' | 'redo') => void;
}) {
  const t = useText();
  const selected = drawings.find(drawing => drawing.id === selectedId);
  const lastSelected = useRef<{scope: string; drawing: ManualDrawing} | null>(null);
  if (selected) lastSelected.current = {scope,drawing:selected};
  const cached = lastSelected.current?.scope === scope && lastSelected.current.drawing.id === selectedId ? lastSelected.current.drawing : undefined;
  const editorDrawing = selected ?? cached;
  return <div className="mc-manual-controls"><button type="button" className="mc-manual-trigger" aria-label={t('手绘管理', 'Manage drawings')} aria-expanded={open} onClick={onOpen}>{t('手绘', 'Drawings')}{drawings.length ? ` ${drawings.length}` : ''}</button>
    <button type="button" aria-label={t('撤销手绘操作', 'Undo manual drawing change')} title={t(`仅手绘，可撤销 ${undoCount} 步；不影响AI图形`, `${undoCount} manual changes to undo. AI drawings are kept.`)} disabled={!enabled || historyBlocked || !undoCount} onClick={()=>onHistory('undo')}>{t('撤销手绘', 'Undo drawing')}</button>
    <button type="button" aria-label={t('重做手绘操作', 'Redo manual drawing change')} title={t(`仅手绘，可重做 ${redoCount} 步；不影响AI图形`, `${redoCount} manual changes to redo. AI drawings are kept.`)} disabled={!enabled || historyBlocked || !redoCount} onClick={()=>onHistory('redo')}>{t('重做手绘', 'Redo drawing')}</button>
    {open && <section className="mc-manual-body" aria-label={t('手绘管理面板', 'Manual drawing controls')}><div className="mc-manual-heading"><strong>{t('手绘管理', 'Manage drawings')}</strong><button type="button" onClick={onCancel} aria-label={t('关闭手绘管理', 'Close manual drawing controls')}>{t('关闭', 'Close')}</button></div>
      <p>{t('十字线模式下点击图形可选中，也可从下方列表选择。重叠处优先选中最后创建的图形。', 'In crosshair mode, click a drawing or select it from the list. When drawings overlap, clicking selects the newest one.')}</p>
      <p>{t(`手绘独立历史：可撤销 ${undoCount} 步，可重做 ${redoCount} 步；最多保留最近50步。仅保存在当前浏览器同账户、交易所、市场和周期中。`, `Drawing history: ${undoCount} to undo, ${redoCount} to redo. The latest 50 steps are stored in this browser for the same account, exchange, market, and interval.`)}</p>
      {!enabled ? <p>{t('手绘显示已关闭。请在图表设置中启用“显示手绘”后操作。', 'Turn on Show manual drawings in chart settings to use these controls.')}</p> : <><label>{t('选择图形', 'Select a drawing')}<select aria-label={t('选择手绘图形', 'Select a manual drawing')} value={editorDrawing?.id ?? ''} onChange={e => onSelect(e.target.value)}><option value="">{drawings.length ? t('请选择图形', 'Choose a drawing') : t('暂无手绘，请先用左侧工具创建', 'Use the drawing toolbar to create a drawing')}</option>{!selected && cached && <option value={cached.id}>{t('已移除 · ', 'Removed · ')}{manualDrawingLabel(cached, t)}{t('（草稿保留）', ' (draft kept)')}</option>}{drawings.map((drawing, i) => <option key={drawing.id} value={drawing.id}>{t('图形', 'Drawing')} {i + 1} · {manualDrawingLabel(drawing, t)}</option>)}</select></label>
        {editorDrawing && <DrawingEditor key={scope + ':' + editorDrawing.id} drawing={editorDrawing} removed={!selected} quoteUnit={quoteUnit} logicalAtTime={logicalAtTime} onApply={onApply} onCancel={onCancel} onDelete={onDelete} onDirtyChange={onDirtyChange} />}</>}
    </section>}
  </div>;
}
