import type { Analysis, Session } from '../shared/types.ts';
import type { ChartState } from '../shared/chart.ts';
import type { ChartUndoBinding } from '../shared/chart-history.ts';
import { chartHistoryAt, chartHistoryChanges, onStudyAppendStep, sameChartHistoryScope } from '../shared/chart-history.ts';
import { savedChartMarket } from '../shared/chart-snapshot.ts';
import { RuntimeError } from './runtime-error.ts';
import { drawingLineExtentIssue } from '../shared/line-geometry.ts';
import { regionGeometryIssue, regionChartIssue } from '../shared/region-geometry.ts';
import { smcEventIssue, smcChartIssue } from '../shared/smc-structure.ts';

function fail(code: string, message: string): never { throw new RuntimeError(409, code, message); }
function validObjects(chart: ChartState) {
  return !regionChartIssue(chart) && !smcChartIssue(chart) && Array.isArray(chart.objects) && chart.objects.length <= 48 && new Set(chart.objects.map(o => o?.id)).size === chart.objects.length
    && chart.objects.every(o => o && typeof o.id === 'string' && o.id.length > 0 && o.id.length <= 100
      && ['horizontal','trend','rectangle','arrow','text','path'].includes(o.type)
      && !drawingLineExtentIssue(o)
      && !regionGeometryIssue(o) && !smcEventIssue(o)
      && typeof o.label === 'string' && typeof o.color === 'string' && /^#[0-9a-f]{6}$/i.test(o.color)
      && typeof o.originRunId === 'string' && typeof o.updatedRunId === 'string'
      && (o.hidden === undefined || typeof o.hidden === 'boolean')
      && Array.isArray(o.evidenceIds) && o.evidenceIds.every(id => typeof id === 'string')
      && Array.isArray(o.points) && (['horizontal','text'].includes(o.type) ? o.points.length === 1 : o.type === 'path' ? o.points.length >= 2 && o.points.length <= 64 : o.points.length === 2)
      && o.points.every(p => p && Number.isFinite(p.time) && p.time > 0 && p.time <= 1e11 && Number.isFinite(p.price) && p.price > 0));
}

/** Save a new version copied from a trusted history target. Stack movement is
 * derived only from saved messages, so a failed store save consumes no step. */
export function restoreLatestChartEdit(session: Session, runId: string, chartRunId: string, binding: ChartUndoBinding, action: 'undo' | 'redo' = 'undo'): { analysis: Analysis; content: string } {
  const verb = action === 'undo' ? '撤销' : '重做';
  const entries = session.messages.flatMap(m => m.analysis?.chart ? [m.analysis] : []);
  const currentAnalysis = entries.at(-1), current = currentAnalysis?.chart;
  if (!current?.snapshot || current.runId !== chartRunId || current.sessionId !== session.id || current.symbol !== session.symbol
    || current.revision !== binding.expectedRevision || current.snapshotId !== binding.snapshotId
    || current.snapshot.source !== binding.source || current.snapshot.isDemo !== binding.isDemo
    || (current.snapshot.market?.id ?? null) !== binding.marketId)
    fail('chart_undo_target_changed', `当前图形版本或市场已改变；未${verb}。请返回本会话最近分析图形后重新核对。`);
  const history = chartHistoryAt(entries, current.runId), step = history[action].at(-1);
  if (history.issue) fail('chart_undo_history_unavailable', history.issue);
  if (!step) fail('chart_undo_unavailable', `当前没有可${verb}的AI图形操作。新分析建立独立历史；手绘请使用手绘撤销/重做。`);
  const targetId = action === 'undo' ? step.beforeRunId : step.afterRunId;
  const targetAnalysis = entries.find(a => a.chart!.runId === targetId), target = targetAnalysis?.chart;
  if (!target || (!sameChartHistoryScope(currentAnalysis!,targetAnalysis!) && !onStudyAppendStep(entries,step,currentAnalysis!,action)) || !savedChartMarket(target) || !savedChartMarket(current)
    || !validObjects(target) || !validObjects(current) || !Number.isSafeInteger(current.revision) || current.revision >= Number.MAX_SAFE_INTEGER
    || !Number.isSafeInteger(target.revision) || target.revision >= current.revision)
    fail('chart_undo_history_unavailable', '原图形或行情快照缺失、不完整或不匹配，未猜测恢复，也未使用当前行情替换。');
  const analysis = structuredClone(targetAnalysis!), chart = structuredClone(target);
  chart.runId = runId; chart.revision = current.revision + 1;
  delete chart.editedFromRunId; delete chart.explainedFromRunId; delete chart.undoneRunId;
  delete chart.editReceipt; delete chart.historyReceipt; delete chart.researchAppendFrom;
  chart.restoredFromRunId = target.runId;
  chart.historyReceipt = {schema:1,action,fromRunId:current.runId,targetRunId:target.runId,operationRunId:step.afterRunId};
  chart.changes = chartHistoryChanges(current,chart);
  const notice = `已${verb}一步AI图形操作，恢复 R${target.revision} 的完整图形并保存为 R${chart.revision}。沿用原始行情快照；手绘不变。本轮未调用模型或行情服务。`;
  chart.notices = [...chart.notices, notice]; analysis.chart = chart; analysis.intent = 'general';
  delete analysis.modelProvider; delete analysis.modelFallback; delete analysis.attachmentReceipt;
  delete analysis.taskResults; delete analysis.evidenceBalance; delete analysis.evolution;
  delete analysis.correction;
  const selection = analysis.context?.researchMemory?.selection;
  if (selection) selection.delivery = {model:'not-sent',reason:'本轮只恢复原图；保留的是原分析记忆快照，未向模型投递。'};
  analysis.limitations = [...analysis.limitations, notice];
  const content = `### AI图形${verb}\n\n${notice}\n\n恢复来源：${target.runId}。操作来源：${step.afterRunId}。\n\n恢复 ${chart.objects.length} 个对象（含隐藏对象），对象的坐标、样式、依据、解释及原对象版本随来源一起恢复。下面显示的解释沿用该来源记录，原始完整回答可在本对话查看；这不是新的行情判断。\n\n${analysis.summary}`;
  if (chartHistoryAt([...entries,analysis],runId).issue) fail('chart_undo_history_unavailable','恢复结果未通过历史一致性检查，未保存。');
  return {analysis,content};
}
