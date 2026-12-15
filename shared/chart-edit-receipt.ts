import { z } from 'zod';
import type { AiDrawing, ChartEditObject, ChartEditReceipt, ChartState } from './chart.ts';

const id = z.string().min(1).max(100);
const object = z.object({
  id, type: z.enum(['horizontal', 'trend', 'rectangle', 'arrow', 'text', 'path']), label: z.string(),
  points: z.array(z.object({ time: z.number().finite().positive().max(1e11), price: z.number().finite().positive() }).strict()).min(1).max(64),
  color: z.string(), category: z.string().optional(), lineStyle: z.enum(['solid', 'dashed']).optional(),
  lineWidth: z.number().int().min(1).max(4).optional(), hidden: z.boolean().optional(), originRunId: id, updatedRunId: id,
}).strict();
const collection = { revision: z.number().int().nonnegative(), runId: id.optional(), objects: z.array(object).max(48) };
export const chartEditReceiptSchema = z.object({
  schema: z.literal(1), status: z.enum(['prepared', 'rejected']),
  steps: z.array(z.object({ command: z.string(), status: z.enum(['prepared', 'protected', 'unchanged', 'declined', 'cancelled', 'failed', 'not-executed']),
    targetIds: z.array(id).max(48), operationCount: z.number().int().min(0).max(80), note: z.string().optional() }).strict()).max(160),
  before: z.object(collection).strict(), after: z.object({ ...collection, runId: id }).strict(),
}).strict();

export function chartEditObjects(objects: readonly AiDrawing[]): ChartEditObject[] {
  return objects.map(d => ({ id: d.id, type: d.type, label: d.label, points: d.points.map(p => ({ ...p })), color: d.color,
    ...(d.category ? { category: d.category } : {}), ...(d.lineStyle !== undefined ? { lineStyle: d.lineStyle } : {}),
    ...(d.lineWidth !== undefined ? { lineWidth: d.lineWidth } : {}), ...(d.hidden !== undefined ? { hidden: d.hidden } : {}),
    originRunId: d.originRunId, updatedRunId: d.updatedRunId }));
}

// Compare projected values, rather than property order after JSON/schema reads.
const values = (objects: readonly ChartEditObject[]) => JSON.stringify(objects.map(d => [d.id, d.type, d.label, d.points.map(p => [p.time, p.price]), d.color,
  d.category ?? null, d.lineStyle ?? null, d.lineWidth ?? null, d.hidden ?? null, d.originRunId, d.updatedRunId]));
export function chartEditReceiptIssue(chart: Pick<ChartState, 'editReceipt' | 'runId' | 'revision' | 'objects' | 'changes' | 'editedFromRunId'>, source?: ChartState): string | undefined {
  if (chart.editReceipt === undefined) return;
  const parsed = chartEditReceiptSchema.safeParse(chart.editReceipt);
  if (!parsed.success) return '图形编辑回执格式不完整。';
  const r = parsed.data as ChartEditReceipt, known = new Set([...r.before.objects, ...r.after.objects].map(d => d.id));
  const unique = (ids: string[]) => new Set(ids).size === ids.length;
  if (r.after.runId !== chart.runId || r.after.revision !== chart.revision || r.before.revision >= r.after.revision
    || (chart.editedFromRunId !== undefined && r.before.runId !== chart.editedFromRunId)
    || !unique(r.before.objects.map(d => d.id)) || !unique(r.after.objects.map(d => d.id))
    || values(r.after.objects) !== values(chartEditObjects(chart.objects))
    || r.steps.some(step => !unique(step.targetIds) || step.targetIds.some(id => !known.has(id)))) return '图形编辑回执与保存版本不一致。';
  if (source && (r.before.runId !== source.runId || r.before.revision !== source.revision
    || values(r.before.objects) !== values(chartEditObjects(source.objects)))) return '图形编辑回执的改前对象与原记录不一致。';
  if (r.status === 'rejected') {
    if (chart.changes.length || values(r.before.objects) !== values(r.after.objects) || r.steps.some(step => step.status === 'prepared')
      || !r.steps.some(step => step.status === 'failed')) return '被拒绝的编辑回执不能包含已提交的修改。';
  } else {
    let offset = 0;
    for (const step of r.steps) {
      if (['failed', 'cancelled', 'not-executed'].includes(step.status)
        || (step.status !== 'prepared' && step.operationCount !== 0)
        || chart.changes.slice(offset, offset + step.operationCount).some(change => !step.targetIds.includes(change.id))) return '图形编辑步骤与实际操作目标不一致。';
      offset += step.operationCount;
    }
    if (offset !== chart.changes.length) return '图形编辑步骤与实际操作数量不一致。';
  }
}
