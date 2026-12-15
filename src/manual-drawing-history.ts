import type { ManualDrawing } from './components/ManualDrawingControls';
import { drawingLineExtentIssue } from '../shared/line-geometry';

export const MANUAL_HISTORY_LIMIT = 50;
export type ManualHistory = { schema: 1; revision: number; cursor: number; entries: { id: string; drawings: ManualDrawing[] }[] };
export type ManualHistoryOperation = { action: 'undo' | 'redo' } | { action: 'edit'; update: (drawings: ManualDrawing[]) => ManualDrawing[] };
const validDrawings = (value: unknown): value is ManualDrawing[] => Array.isArray(value) && value.length <= 1000
  && new Set(value.map(d => d?.id)).size === value.length && value.every(d => d && typeof d.id === 'string' && d.id.length > 0
    && ['horizontal','trend','rectangle','fib'].includes(d.type) && !drawingLineExtentIssue(d) && typeof d.color === 'string'
    && [d.first?.logical,d.first?.price,d.second?.logical,d.second?.price].every(Number.isFinite)
    && (d.first?.time === undefined || Number.isFinite(d.first.time)) && (d.second?.time === undefined || Number.isFinite(d.second.time)));
export function readManualHistory(raw: string | null): ManualHistory {
  const value: unknown = raw === null ? [] : JSON.parse(raw);
  // Legacy arrays are the known starting content, never invented earlier steps.
  if (validDrawings(value)) return {schema:1,revision:0,cursor:0,entries:[{id:'legacy-base',drawings:value}]};
  const h = value as ManualHistory;
  if (!h || h.schema !== 1 || !Number.isSafeInteger(h.revision) || h.revision < 1 || !Number.isSafeInteger(h.cursor)
    || !Array.isArray(h.entries) || !h.entries.length || h.entries.length > MANUAL_HISTORY_LIMIT + 1
    || h.cursor < 0 || h.cursor >= h.entries.length || new Set(h.entries.map(e=>e?.id)).size !== h.entries.length
    || !h.entries.every(e=>e && typeof e.id === 'string' && e.id.length > 0 && validDrawings(e.drawings)))
    throw Error('手绘图形或撤销历史无法完整识别，原始资料已保留；请先导出或恢复资料再操作。');
  return h;
}
export const manualHistoryDrawings = (history: ManualHistory) => history.entries[history.cursor].drawings;
export function advanceManualHistory(history: ManualHistory, operation: ManualHistoryOperation): ManualHistory {
  if (history.revision >= Number.MAX_SAFE_INTEGER) throw Error('手绘历史版本已到上限，请先导出资料。');
  if (operation.action !== 'edit') {
    const cursor = history.cursor + (operation.action === 'undo' ? -1 : 1);
    if (cursor < 0 || cursor >= history.entries.length) throw Error('当前没有可撤销或重做的手绘操作。');
    return {...history,revision:history.revision+1,cursor};
  }
  const current = manualHistoryDrawings(history), next = operation.update(structuredClone(current));
  if (!validDrawings(next)) throw Error('手绘修改包含无效或过多图形，未保存。');
  if (JSON.stringify(current) === JSON.stringify(next)) return history;
  const entries = [...history.entries.slice(0,history.cursor+1),{id:crypto.randomUUID(),drawings:next}].slice(-MANUAL_HISTORY_LIMIT-1);
  return {schema:1,revision:history.revision+1,cursor:entries.length-1,entries};
}
