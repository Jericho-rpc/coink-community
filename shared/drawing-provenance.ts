import type { AiDrawing, ChartState } from './chart.ts';
import { formatMarketTime, marketTimeZoneLabel } from './market-time.ts';

type SnapshotContext = Pick<ChartState, 'runId' | 'snapshotId' | 'snapshot'>;
type DrawingSource = { status: 'current' | 'retained' | 'unknown' | 'auxiliary'; capturedAt?: number };

/** Editing a drawing's appearance does not recalculate the evidence behind it. */
export function drawingSnapshotSource(state: SnapshotContext, drawing: AiDrawing): DrawingSource {
  const source = drawing.evidenceSnapshot;
  if (source?.snapshotId && Number.isFinite(source.capturedAt) && source.capturedAt > 0 && source.capturedAt <= 1e11) {
    return { status: source.snapshotId === state.snapshotId && source.capturedAt === state.snapshot.capturedAt ? 'current' : 'retained', capturedAt: source.capturedAt };
  }
  if (!(drawing.structureId || drawing.category || drawing.basis || drawing.assessment || drawing.status)) return { status: 'auxiliary' };
  return { status: drawing.updatedRunId === state.runId ? 'unknown' : 'retained' };
}

export const drawingSources = (state: SnapshotContext & { objects: AiDrawing[] }, objects = state.objects) =>
  objects.map(drawing => ({ id: drawing.id, ...drawingSnapshotSource(state, drawing) }));

export function drawingSourceNotices(state: SnapshotContext & { objects: AiDrawing[] }): string[] {
  const sources = drawingSources(state), retained = sources.filter(source => source.status === 'retained').length, unknown = sources.filter(source => source.status === 'unknown').length;
  return [
    ...(retained ? [`${retained} 项图形沿用旧分析，未按本图快照重新计算；不能把原确认状态当作本轮确认。`] : []),
    ...(unknown ? [`${unknown} 项历史图形未记录计算快照，无法核对其计算来源。`] : []),
  ];
}

export function drawingSnapshotNote(state: SnapshotContext, drawing: AiDrawing): string {
  const source = drawingSnapshotSource(state, drawing);
  if (source.status === 'retained') return `沿用旧分析标注，${source.capturedAt === undefined ? '原计算快照未记录' : `计算于 ${formatMarketTime(source.capturedAt, 'snapshot')} ${marketTimeZoneLabel}`}；未按本图快照重新计算。`;
  if (source.status === 'unknown') return '此历史记录未保存计算快照，无法核对它与本图行情是否一致。';
  return '';
}
