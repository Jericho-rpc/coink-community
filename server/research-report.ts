import { coinkEnv } from '../shared/legacy-coink.ts';
import { resolveModelSettings } from './model-config.ts';
import { z } from 'zod';
import type { Settings } from '../shared/types.ts';
import type { MultiTimeframeReport, ResearchEvidence, SavedResearchReport } from '../shared/research.ts';
import { marketObservationMarkdown } from '../shared/market-observation.ts';
import { reportFactualClaimIssues } from '../shared/factual-claims.ts';
import { materialActionClaimIssues } from '../shared/material-action-claims.ts';
import { memoryCompletenessNarrativeIssues, memoryContentIntegrityIssue } from '../shared/memory-integrity.ts';
import { memoryPriorityNarrativeIssues } from '../shared/memory-priority.ts';
import { memoryExclusionNarrativeIssues } from '../shared/memory-exclusion.ts';
import { draftResearchWithModel } from './model.ts';
import { RuntimeError } from './runtime-error.ts';
import type { Store } from './store.ts';
import { reportArgumentSchema, reportArgumentIssue } from '../shared/research-balance.ts';
import { timeframeReportSchema, timeframeConflictText, timeframeConditions, timeframeSampleText, timeframeQuote } from '../shared/timeframe-report.ts';

const text = (max: number) => z.string().trim().min(1).max(max);
const citations = z.array(text(32)).min(1).max(30);
const draftSchema = z.object({
  title: text(120), summary: text(1500),
  argument: reportArgumentSchema,
  findings: z.array(z.object({ heading: text(120), detail: text(1500), evidenceIds: citations }).strict()).min(1).max(8),
  scenarios: z.array(z.object({ condition: text(400), implication: text(1000), evidenceIds: citations }).strict()).max(4),
  nextSteps: z.array(text(600)).min(1).max(6), limitations: z.array(text(600)).min(1).max(6),
}).strict();

export const MAX_RESEARCH_REPORTS = 250;
const reportSlots = new Map<string, Set<symbol>>();
/** Manual and automated reports share capacity before either dispatches a model request. */
export function reserveResearchReportSlot(store: Store): () => void {
  const path = store.path, slots = reportSlots.get(path) ?? new Set<symbol>();
  if (store.data.reports.length + slots.size >= MAX_RESEARCH_REPORTS)
    throw new RuntimeError(409, 'report_limit', '报告库已满或剩余位置已被生成中的报告占用。请等待生成完成，或先导出并删除不再需要的报告。');
  const token = Symbol(); slots.add(token); reportSlots.set(path, slots);
  return () => { slots.delete(token); if (!slots.size && reportSlots.get(path) === slots) reportSlots.delete(path); };
}
export function timeframeEvidence(data: MultiTimeframeReport): ResearchEvidence[] {
  if(!timeframeReportSchema.safeParse(data).success)throw new RuntimeError(422,'research_timeframe_invalid','多周期方向、样本或市场身份不一致，未生成模型依据。');
  return [{ id: 'S0', label: '周期比较规则与数据边界', detail: `${data.comparisonReason}\n${data.method}\n${timeframeConflictText(data)}\n报告整理时间：${new Date(data.createdAt * 1000).toISOString()}。\n共同观察点：${data.alignment.commonAt===null?'未建立':new Date(data.alignment.commonAt*1000).toISOString()}；采集跨度：${data.alignment.maxSkewSeconds??'未知'}秒；容忍范围：${data.alignment.toleranceSeconds}秒。${data.alignment.reason}` },
    ...data.rows.map((row, i) => ({ id: `S${i + 1}`, label: `${data.symbol} ${row.interval}`,
      detail: (row.status === 'unavailable' ? `本周期不可用：${row.error}；采集时间：${row.updatedAt?new Date(row.updatedAt*1000).toISOString():'未取得'}。`
        : `来源：${row.source}${row.isDemo ? '（演示行情）' : ' 公开现货'}；最近已收盘价：${row.price}；EMA20：${row.ema20}；EMA50：${row.ema50}；RSI14：${row.rsi}；规则排列：${row.trend}。价格单位：${timeframeQuote(row,data.symbol)}；连续样本：${row.sampleBars}根；指标截至观察点：${new Date(row.asOf*1000).toISOString()}；样本收盘时间：${new Date(row.closedAt * 1000).toISOString()}；实际采集时间：${new Date(row.updatedAt*1000).toISOString()}。${row.warning ?? ''}`)+'\n'+timeframeSampleText(row)+'\n'+timeframeConditions(row,data.symbol)+(row.observation?'\n原采集快照口径（可能晚于比较指标截至点）：\n'+marketObservationMarkdown(row.observation):'') }))];
}

export async function createResearchDocument(settings: Settings,
  input: Omit<SavedResearchReport, 'draft' | 'model' | 'createdAt'>,
  deps: { model?: typeof draftResearchWithModel; signal?: AbortSignal; validateScope?: () => void; beforeDispatch?: () => void; followup?: { reportId: string; originalFocus: string; draft: import('../shared/research.ts').ResearchDraft } } = {}): Promise<SavedResearchReport> {
  settings = resolveModelSettings(settings);
  if (settings.provider === 'local' || !settings.baseUrl || !settings.model)
    throw new RuntimeError(409, 'research_model_required', '请先在模型设置中连接真实模型，再生成 AI 报告。');
  if (!input.evidence.length) throw new RuntimeError(422, 'research_data_missing', '本次没有可用研究资料，未请求模型。');
  if (input.personalContext && memoryContentIntegrityIssue(input.personalContext.memory))
    throw new RuntimeError(409, 'memory_context_integrity', '笔记完整性回执不一致，未请求模型；请重新预览资料。');
  let raw: unknown;
  try {
    deps.validateScope?.();
    raw = await (deps.model ?? draftResearchWithModel)(settings, { kind: input.kind, focus: input.focus, evidence: input.evidence, ...(input.personalContext ? { researchMemory: input.personalContext.memory } : {}), ...(deps.followup ? { followup: deps.followup } : {}) }, deps.signal, deps.beforeDispatch);
    deps.validateScope?.();
  }
  catch (error) {
    if (deps.signal?.aborted) throw deps.signal.reason;
    // Capacity/pause rejections happen before dispatch and retain their safe
    // status, code and retry hint instead of looking like a provider failure.
    if (error instanceof RuntimeError) throw error;
    throw new RuntimeError(502, 'research_model_failed', 'AI 报告生成失败，未保存不完整报告。请检查模型连接后重试。');
  }
  const draft = draftSchema.safeParse(raw), ids = new Set(input.evidence.map(row => row.id));
  if (!draft.success || [...draft.data.findings, ...draft.data.scenarios].some(row => row.evidenceIds.some(id => !ids.has(id))))
    throw new RuntimeError(502, 'research_response_invalid', '模型报告格式或引用无效，未保存该报告。');
  const argumentIssue=reportArgumentIssue(draft.data.argument,input.evidence,true);
  if(argumentIssue)throw new RuntimeError(502,'research_response_invalid',argumentIssue+'；未保存该报告。');
  const narrative = [
    draft.data.title, draft.data.summary, ...draft.data.findings.flatMap(row => [row.heading, row.detail]),
    ...draft.data.scenarios.flatMap(row => [row.condition, row.implication]), ...draft.data.nextSteps, ...draft.data.limitations,
    ...Object.values(draft.data.argument).filter(value => typeof value === 'string'),
  ].join('\n');
  const claimIssues = [...reportFactualClaimIssues(draft.data, input.evidence, input.kind), ...materialActionClaimIssues(narrative),
    ...memoryCompletenessNarrativeIssues(narrative, input.personalContext?.memory), ...memoryPriorityNarrativeIssues(narrative, input.personalContext?.memory), ...memoryExclusionNarrativeIssues(narrative, input.personalContext?.memory)];
  if (claimIssues.length)
    throw new RuntimeError(502, 'research_response_invalid', '模型报告包含超出本轮资料的事实或来源，未保存该报告。' + claimIssues.join(' '));
  if (input.isDemo) {
    draft.data.summary = `演示行情研究。${draft.data.summary}`;
    draft.data.limitations.unshift('本报告行情来自演示样本，不代表当前真实市场。');
  }
  return { ...input, draft: draft.data, model: coinkEnv(process.env, 'COINK_EDITION') === 'commercial' ? 'Coink AI' : settings.model, createdAt: Math.floor(Date.now() / 1000) };
}
