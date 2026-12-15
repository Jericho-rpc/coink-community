import { z } from 'zod';
import { blockText,studyFactDetail,studyFactLabel,studyPresentation,studyTextLimit } from '../shared/market-study';
import type { SavedResearchReport, ResearchReportSummary, ReportLibrarySearch } from '../shared/research';
import { inResearchDateRange, isResearchDate } from '../shared/research-search';
import type { ReportRequest, ResearchRecoveryRequest } from './research-recovery';
import { reportPersonalContextSchema } from './report-memory-responses';
import { reportMemoryOptions } from '../shared/report-memory';
import { reportArgumentSchema, reportArgumentIssue } from '../shared/research-balance';
import { reportFactualClaimIssues } from '../shared/factual-claims';
import { timeframeReportSchema } from '../shared/timeframe-report';
import { reportFollowupSchema } from '../shared/report-followup';

export type PublicResearchReport = Omit<SavedResearchReport, 'requestKey'>;
const text = z.string().refine(value => Boolean(value.trim()));
const timestamp = z.number().positive().max(8640000000000);
const citation = z.string().regex(/^[A-Za-z0-9_-]{1,32}$/);
const metadata = z.object({
  followup: reportFollowupSchema.optional(),
  id: z.string().uuid(), kind: z.enum(['multi-timeframe', 'review', 'news-signals', 'market-observation']),
  symbol: text.nullable(), days: z.number().int().min(1).max(3650).nullable(), focus: z.string().max(8000),
  model: text.max(200), createdAt: timestamp, snapshotAt: timestamp, isDemo: z.boolean(),
  origin: z.discriminatedUnion('type', [z.object({ type: z.literal('manual') }), z.object({ type: z.literal('automation'), jobId: text, jobName: text.optional() })]),
});
const consistentMetadata = (row: z.infer<typeof metadata>) =>
  (['multi-timeframe', 'market-observation'].includes(row.kind) ? row.symbol !== null : row.symbol === null)
  && (row.kind === 'review' ? row.days !== null : row.days === null);
const documentSchema = metadata.extend({
  personalContext: reportPersonalContextSchema.optional(),
  timeframe: timeframeReportSchema.optional(),
  evidence: z.array(z.object({ id: citation, label: text, detail: text, url: z.string().url().refine(value => /^https?:\/\//i.test(value)).optional() })).min(1),
  draft: z.object({
    argument: reportArgumentSchema.optional(),
    title: text.max(120), summary: text.max(studyTextLimit),
    presentation:studyPresentation.optional(),
    findings: z.array(z.object({ heading: text.max(120), detail: text.max(1500), evidenceIds: z.array(citation).min(1).max(30) })).max(8),
    scenarios: z.array(z.object({ condition: text.max(400), implication: text.max(1000), evidenceIds: z.array(citation).min(1).max(30) })).max(4),
    nextSteps: z.array(text.max(600)).min(1).max(6), limitations: z.array(text.max(600)).min(1).max(7),
  }),
}).refine(consistentMetadata).refine(report => {
  const ids = new Set(report.evidence.map(row => row.id));
  const doc=report.draft.presentation;
  if(doc){
    if(report.kind!=='market-observation'||report.draft.summary!==blockText(doc.blocks)||report.draft.findings.length)return false;
    const source=new Map(report.evidence.map(row=>[row.id,row]));
    if(!doc.facts.every(f=>{const row=source.get(f.id);return row?.label===studyFactLabel(f)&&row.detail===studyFactDetail(f);}))return false;
  }else if(!report.draft.findings.length)return false;
  if(report.timeframe&&(report.kind!=='multi-timeframe'||report.timeframe.symbol!==report.symbol||report.timeframe.createdAt!==report.snapshotAt||report.timeframe.comparison==='unavailable'||report.timeframe.rows.some(row=>row.status==='available'&&row.isDemo)!==report.isDemo))return false;
  return ids.size === report.evidence.length && [...report.draft.findings, ...report.draft.scenarios].every(row => row.evidenceIds.every(id => ids.has(id)))
    && (!report.draft.argument || !reportArgumentIssue(report.draft.argument,report.evidence))
    && (!report.draft.argument || !reportFactualClaimIssues(report.draft,report.evidence,report.kind).length)
    && (!report.personalContext || report.personalContext.sources.manualJournal === (report.kind === 'review') && report.personalContext.sources.manualPositions === (report.kind === 'review'));
});
const summarySchema = metadata.extend({ title: text.max(120), summary: text.max(studyTextLimit), searchPreview: z.string().max(242).optional() }).refine(consistentMetadata);
export function readResearchReport(value: unknown, expected?: string | ResearchRecoveryRequest): PublicResearchReport {
  const result = z.object({ report: documentSchema }).safeParse(value);
  if (!result.success) throw new Error('报告响应不完整或引用无效，请重新核对原结果。');
  const report = result.data.report;
  if (typeof expected === 'string' && report.id !== expected
    || expected && typeof expected !== 'string' && (report.id !== expected.requestId || report.origin.type !== 'manual'
      || !('metadataMissing' in expected) && (report.kind !== expected.kind
      || report.symbol !== (['multi-timeframe', 'market-observation'].includes(expected.kind) ? expected.symbol : null)
      || report.days !== (expected.kind === 'review' ? expected.days : null)
      || report.focus !== expected.focus.trim()
      || JSON.stringify(report.followup) !== JSON.stringify(expected.followup)
      || expected.memoryOptions !== undefined && (!report.personalContext || JSON.stringify(report.personalContext.options) !== JSON.stringify(reportMemoryOptions(expected.memoryOptions))
      || expected.expectedMemoryVersion !== undefined && report.personalContext.version !== expected.expectedMemoryVersion))))
    throw new Error('报告响应与原请求不一致，原请求已保留，请重新核对。');
  return report;
}
export function readResearchReportList(value: unknown, expected?: ReportLibrarySearch): { reports: ResearchReportSummary[]; limit: number; allCount?: number; search?: ReportLibrarySearch } {
  const result = z.object({ reports: z.array(summarySchema), limit: z.number().int().positive(), allCount: z.number().int().nonnegative().optional(),
    search: z.object({query:z.string().max(200),kind:z.string(),from:z.string().refine(isResearchDate),to:z.string().refine(isResearchDate)}).optional() }).safeParse(value);
  if (!result.success || result.data.reports.length > result.data.limit || new Set(result.data.reports.map(row => row.id)).size !== result.data.reports.length)
    throw new Error('报告列表响应不完整，请刷新列表重试。');
  if (expected) {
    const { search, allCount, reports, limit } = result.data;
    if (!search || allCount === undefined || allCount > limit || reports.length > allCount
      || search.query !== expected.query.trim() || search.kind !== expected.kind || search.from !== expected.from || search.to !== expected.to
      || reports.some((row, index) => expected.kind !== 'all' && row.kind !== expected.kind || !inResearchDateRange(row.createdAt,expected.from,expected.to)
        || index > 0 && (reports[index-1].createdAt < row.createdAt || reports[index-1].createdAt === row.createdAt && reports[index-1].id.localeCompare(row.id) > 0))
      || !expected.query.trim() && expected.kind === 'all' && !expected.from && !expected.to && reports.length !== allCount)
      throw new Error('报告搜索结果与当前筛选不一致，请刷新列表重试。');
  }
  return result.data;
}
export type ResearchRequestResult = { status: 'saved'; report: PublicResearchReport } | { status: 'running' | 'not_found' | 'deleted' | 'failed' | 'interrupted'; error?: string };
export function readResearchRequestResult(value: unknown, request: ResearchRecoveryRequest): ResearchRequestResult {
  const header = z.object({ status: z.enum(['saved', 'running', 'not_found', 'deleted', 'failed', 'interrupted']), requestId: z.string().uuid().optional(), error: z.string().optional() }).safeParse(value);
  if (!header.success || header.data.requestId !== undefined && header.data.requestId !== request.requestId)
    throw new Error('报告恢复响应不完整，请重新核对原请求。');
  if (header.data.status === 'saved') return { status: 'saved', report: readResearchReport(value, request) };
  return { status: header.data.status, ...(header.data.error ? { error: header.data.error } : {}) };
}
export function readResearchCreationResult(value: unknown, request: ReportRequest): ResearchRequestResult {
  if (value && typeof value === 'object' && 'report' in value) return { status: 'saved', report: readResearchReport(value, request) };
  const running = z.object({ status: z.literal('running'), requestId: z.literal(request.requestId) }).safeParse(value);
  if (!running.success) throw new Error('报告生成响应不完整，请核对原结果后再操作。');
  return { status: 'running' };
}
