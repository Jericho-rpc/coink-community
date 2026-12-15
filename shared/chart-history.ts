import { chartEditReceiptIssue } from './chart-edit-receipt.ts';
import { z } from 'zod';
import type { AiDrawing, ChartState } from './chart.ts';

const command = /^(?:(?:请|帮我|麻烦)\s*)*撤销(?:(?:上一步|上一次|最近一次)(?:的)?)?(?:\s*AI\s*)?(?:图形操作|图形编辑|画线操作|图形修改)[。！!\s]*$|^(?:(?:请|帮我|麻烦)\s*)*恢复(?:到)?(?:上一步|上一次)(?:的)?\s*(?:AI\s*)?图形(?:版本)?[。！!\s]*$|^(?:please\s+)?undo\s+(?:the\s+)?(?:last\s+)?(?:ai\s+)?(?:chart|drawing)\s+(?:edit|operation)[.!\s]*$/i;
export const isChartUndoRequest = (message: string) => command.test(message.trim())||/^(?:请|帮我)?(?:把)?(?:刚才那条|刚刚那条|上一条)(?:AI)?线撤销[。！!]*$/.test(message.trim());
const redoCommand = /^(?:(?:请|帮我|麻烦)\s*)*重做(?:(?:上一步|上一次|最近一次)(?:的)?)?(?:\s*AI\s*)?(?:图形操作|图形编辑|画线操作|图形修改)[。！!\s]*$|^(?:please\s+)?redo\s+(?:the\s+)?(?:last\s+)?(?:ai\s+)?(?:chart|drawing)\s+(?:edit|operation)[.!\s]*$/i;
export const isChartRedoRequest = (message: string) => redoCommand.test(message.trim());
export const chartHistoryAction = (message: string) => isChartUndoRequest(message) ? 'undo' as const : isChartRedoRequest(message) ? 'redo' as const : undefined;
export const isChartHistoryRequest = (message: string) => Boolean(chartHistoryAction(message));
export function chartUndoCommandIssue(message: string): string | undefined {
  if (isChartHistoryRequest(message)) return;
  if (((/撤销|重做|\b(?:undo|redo)\b/i.test(message) || /恢复(?:到)?(?:上一步|上一次)/.test(message)) && /图形|图表|画线|绘图|手绘|\b(?:chart|drawing)\b/i.test(message))
    || /^(?:(?:请|帮我|麻烦)\s*)*(?:撤销|重做)(?:上一步|上一次|最近一次)?(?:操作)?[？?。！!\s]*$/.test(message.trim()))
    return '请单独发送“撤销上一次AI图形操作”或“重做上一次AI图形操作”；不能与分析、补画或其他操作混合。手绘请使用图表中的手绘撤销/重做。';
}

export const chartUndoBindingSchema = z.object({
  expectedRevision: z.number().int().positive().safe(), snapshotId: z.string().min(1).max(200),
  source: z.enum(['binance', 'okx', 'bybit', 'demo']), isDemo: z.boolean(), marketId: z.string().min(1).max(200).nullable(),
}).strict();
export type ChartUndoBinding = z.infer<typeof chartUndoBindingSchema>;

const canonical = (value: unknown): string => {
  if (Array.isArray(value)) return '[' + value.map(canonical).join(',') + ']';
  if (value && typeof value === 'object') return '{' + Object.entries(value).filter(([,v])=>v!==undefined).sort(([a],[b])=>a.localeCompare(b)).map(([k,v])=>JSON.stringify(k)+':'+canonical(v)).join(',') + '}';
  return JSON.stringify(value) ?? 'null';
};
/** A repeated style/visibility command is not a new user-visible edit merely
 * because its audit run changed. Preserve all other drawing/evidence fields. */
export function chartObjectsDiffer(before: AiDrawing[], after: AiDrawing[]): boolean {
  const semantic = (objects: AiDrawing[]) => objects.map(({updatedRunId: _audit, ...object})=>({...object,hidden:Boolean(object.hidden)}));
  return canonical(semantic(before)) !== canonical(semantic(after));
}

export const chartHistoryReceiptSchema = z.object({
  schema: z.literal(1), action: z.enum(['undo', 'redo']),
  fromRunId: z.string().min(1).max(200), targetRunId: z.string().min(1).max(200), operationRunId: z.string().min(1).max(200),
}).strict();
export type ChartHistoryReceipt = z.infer<typeof chartHistoryReceiptSchema>;
type Entry = { method: string; chart?: ChartState };
export type ChartHistoryStep = { beforeRunId: string; afterRunId: string };
export type ChartHistory = { undo: ChartHistoryStep[]; redo: ChartHistoryStep[]; issue?: string };
export const sameChartHistoryScope = (a: Entry, b: Entry) => Boolean(a.chart && b.chart && a.method === b.method
  && a.chart.sessionId === b.chart.sessionId && a.chart.symbol === b.chart.symbol && a.chart.interval === b.chart.interval
  && a.chart.snapshotId === b.chart.snapshotId && canonical(a.chart.snapshot) === canonical(b.chart.snapshot)
  && a.chart.drawingMethod?.id === b.chart.drawingMethod?.id && a.chart.drawingMethod?.school === b.chart.drawingMethod?.school);

// A research append can create a new method/snapshot. Restoring this specific step
// switches whole saved versions, never applying old drawings to a different series.
export function isStudyAppend(before:ChartState,after:ChartState){
  return after.researchAppendFrom===before.runId&&after.sessionId===before.sessionId&&after.symbol===before.symbol&&after.interval===before.interval&&
    after.revision===before.revision+1&&!after.snapshot.isDemo&&!before.snapshot.isDemo&&!!after.snapshot.market?.id&&
    before.snapshot.market?.id===after.snapshot.market.id&&before.snapshot.source===after.snapshot.source&&
    !after.editReceipt&&!after.historyReceipt&&!after.editedFromRunId&&!after.explainedFromRunId&&!after.restoredFromRunId&&
    after.objects.length>before.objects.length&&canonical(after.objects.slice(0,before.objects.length))===canonical(before.objects)&&
    after.objects.slice(before.objects.length).every(o=>o.originRunId===after.runId)&&
    canonical(after.changes)===canonical(chartHistoryChanges(before,after));
}
export function onStudyAppendStep(entries:readonly Entry[],step:ChartHistoryStep,current:Entry,action:'undo'|'redo'){
  const before=entries.find(e=>e.chart?.runId===step.beforeRunId),after=entries.find(e=>e.chart?.runId===step.afterRunId);
  const expected=action==='undo'?after:before;
  return !!(before?.chart&&after?.chart&&expected?.chart&&current.chart&&isStudyAppend(before.chart,after.chart)&&
    sameChartHistoryScope(current,expected)&&canonical(current.chart.objects)===canonical(expected.chart.objects));
}
export function chartHistoryChanges(before: ChartState, after: ChartState): ChartState['changes'] {
  return [...before.objects.filter(o => !after.objects.some(p => p.id === o.id)).map(o => ({action:'remove' as const,id:o.id,label:o.label})),
    ...after.objects.flatMap(o => { const old = before.objects.find(p => p.id === o.id); return !old || chartObjectsDiffer([old],[o]) ? [{action:old?'update' as const:'create' as const,id:o.id,label:o.label}] : []; })];
}

/** Reconstruct stacks from trusted saved versions. The client supplies only a
 * current-version binding; it cannot supply objects, a cursor or a redo stack. */
export function chartHistoryAt(entries: readonly Entry[], runId?: string): ChartHistory {
  const known = new Map<string, {entry: Entry; history: ChartHistory}>();
  let latest: Entry | undefined;
  for (const entry of entries) {
    const c = entry.chart;
    if (!c) continue;
    let history: ChartHistory = {undo:[],redo:[]};
    const invalid = () => { history = {undo:[],redo:[],issue:'图形撤销/重做历史不完整或与保存版本不一致，请核对原记录。'}; };
    const receipt = c.historyReceipt;
    if (receipt) {
      const parsed = chartHistoryReceiptSchema.safeParse(receipt), source = known.get(receipt.fromRunId), target = known.get(receipt.targetRunId);
      const stack = source?.history[receipt.action], step = stack?.at(-1);
      const targetId = receipt.action === 'undo' ? step?.beforeRunId : step?.afterRunId;
      if (!parsed.success || !source || !target || source.history.issue || latest?.chart?.runId !== receipt.fromRunId
        || !sameChartHistoryScope(entry, target.entry)
        || !sameChartHistoryScope(entry,source.entry)&&(!step||!onStudyAppendStep(entries,step,source.entry,receipt.action))
        || !step || targetId !== receipt.targetRunId || step.afterRunId !== receipt.operationRunId
        || c.revision !== source.entry.chart!.revision + 1 || c.restoredFromRunId !== receipt.targetRunId
        || c.editReceipt || c.editedFromRunId || c.explainedFromRunId
        || canonical(c.objects) !== canonical(target.entry.chart!.objects)
        || canonical(c.drawingMethod) !== canonical(target.entry.chart!.drawingMethod)
        || canonical(c.structures) !== canonical(target.entry.chart!.structures)
        || canonical(c.selectionReceipts) !== canonical(target.entry.chart!.selectionReceipts)
        || canonical(c.changes) !== canonical(chartHistoryChanges(source.entry.chart!,c))) invalid();
      else history = receipt.action === 'undo' ? {undo:source.history.undo.slice(0,-1),redo:[...source.history.redo,step]}
        : {undo:[...source.history.undo,step],redo:source.history.redo.slice(0,-1)};
    } else if(c.researchAppendFrom){
      const parent=known.get(c.researchAppendFrom);
      if(!parent?.entry.chart||parent.history.issue||parent.entry!==latest||!isStudyAppend(parent.entry.chart,c))invalid();
      else history={undo:[...parent.history.undo,{beforeRunId:c.researchAppendFrom,afterRunId:c.runId}],redo:[]};
    } else {
      const parentId = c.editedFromRunId ?? c.explainedFromRunId;
      const parent = parentId ? known.get(parentId) : undefined;
      if (parentId && (!parent || parent.history.issue || !sameChartHistoryScope(entry,parent.entry) || c.revision <= parent.entry.chart!.revision)) invalid();
      else if (parent) {
        if (c.explainedFromRunId && chartObjectsDiffer(parent.entry.chart!.objects,c.objects)) invalid();
        else history = chartObjectsDiffer(parent.entry.chart!.objects,c.objects)
          ? {undo:[...parent.history.undo,{beforeRunId:parentId!,afterRunId:c.runId}],redo:[]}
          : {undo:[...parent.history.undo],redo:[...parent.history.redo]};
      }
      // Historical single-step restores have no repeatable navigation receipt.
      // Keep their content as a new boundary; never invent a redo source.
    }
    if (chartEditReceiptIssue(c,c.editedFromRunId ? known.get(c.editedFromRunId)?.entry.chart : undefined)) invalid();
    if (known.has(c.runId)) invalid();
    known.set(c.runId,{entry,history}); latest = entry;
  }
  return runId ? known.get(runId)?.history ?? {undo:[],redo:[],issue:'未找到对应的已保存图形版本。'} : latest ? known.get(latest.chart!.runId)!.history : {undo:[],redo:[]};
}
