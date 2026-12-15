import type { AiDrawing, ChartState } from './chart.ts';
import { drawingSnapshotNote, drawingSnapshotSource } from './drawing-provenance.ts';
import { priceActionStateNames } from './price-action.ts';

type Context = Pick<ChartState, 'runId' | 'snapshotId' | 'snapshot'>;
export function drawingVisibility(hidden: boolean | undefined, layerEnabled = true) {
  return hidden ? '对象已隐藏' + (layerEnabled ? '' : '；AI标注全局关闭') : layerEnabled ? '显示已开启' : 'AI标注全局关闭';
}

/** Presentation of saved facts only. Appearance and old provenance never imply validity. */
export function drawingSemantics(state: Context, drawing: AiDrawing, layerEnabled = true) {
  const source = drawingSnapshotSource(state, drawing);
  const mathematical = Boolean(drawing.gann || drawing.gannBox || drawing.gannSquareNine || drawing.gannTimeCycles);
  const category = drawing.planLevel ? '计划价位' : drawing.priceAction ? '裸K规则形态'
    : drawing.category === 'price-action' ? '裸K依据未知' : mathematical ? '数学参考'
    : drawing.structureId || drawing.category || drawing.basis || drawing.assessment ? '规则结构' : '类别未记录';
  const role = drawing.planLevel ? drawing.planLevel.role === 'entry' ? '参考入场'
    : drawing.planLevel.role === 'stop' ? '测算止损' : `测算目标${(drawing.planLevel.targetIndex ?? 0) + 1}` : undefined;
  const status = drawing.planLevel ? '假设测算 · 未确认入场' : drawing.priceAction ? priceActionStateNames[drawing.priceAction.lifecycle.state]
    : drawing.category === 'price-action' ? '原形态依据未知' : mathematical ? '数学参考 · 非市场确认'
    : drawing.status === 'tentative' ? '候选 / 待确认' : drawing.status === 'confirmed' ? '规则已确认（记录当时）' : '未记录确认状态';
  const provenance = source.status === 'current' ? '本快照' : source.status === 'retained' ? '沿用旧分析'
    : source.status === 'unknown' ? '原快照未知' : '来源未记录';
  const note = drawingSnapshotNote(state, drawing) || (source.status === 'current'
    ? '形成依据对应本记录快照；保存判定不代表当前仍然有效。' : '未保存可核对的形成来源，不根据名称、坐标或外观推定作者和市场状态。');
  const visibility = drawingVisibility(drawing.hidden, layerEnabled);
  const description = `AI图层 · ${category}${role ? ' · ' + role : ''} · ${status} · ${provenance} · ${visibility}`;
  return { author: 'AI图层', category, role, status, provenance, sourceStatus: source.status, note, visibility, description };
}
