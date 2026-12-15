import type { DataSource, Interval } from './types.ts';
import { reportPersonalMarkdown, type ReportPersonalContext } from './report-memory.ts';
import { reportArgumentMarkdown } from './research-balance.ts';
import { researchDateText, researchSearchPreview } from './research-search.ts';
import { timeframeConflictText, timeframeConditions, timeframeSampleText } from './timeframe-report.ts';

export type ResearchTrend = 'bullish' | 'bearish' | 'mixed';
export type ResearchTimeframeRow = { interval: Interval; updatedAt?:number; observation?:import('./market-observation.ts').MarketObservation } & (
  | { status: 'available'; price: number; ema20: number; ema50: number; rsi: number; trend: ResearchTrend;
      source: DataSource; isDemo: boolean; updatedAt: number; asOf:number; closedAt: number; sampleBars: number; warning?: string;
      sample?: { firstOpenAt:number; lastOpenAt:number; bars:number; excludedBars:number } }
  | { status: 'unavailable'; error: string }
);
export type MultiTimeframeReport = {
  symbol: string; rows: ResearchTimeframeRow[]; agreement: ResearchTrend | 'unknown';
  comparison: 'live' | 'demo' | 'unavailable'; comparisonReason: string; method: string; createdAt: number;
  alignment:import('./timeframe-alignment.ts').TimeframeAlignment;
};

export type ResearchReportKind = 'multi-timeframe' | 'review' | 'news-signals' | 'market-observation';
export const researchReportNames: Record<ResearchReportKind, string> = {
  'multi-timeframe': '多周期研究', review: '阶段复盘', 'news-signals': '资讯研判', 'market-observation': '行情观察',
};
export type ResearchEvidence = { id: string; label: string; detail: string; url?: string };
export type ResearchDraft = {
  presentation?: import('./market-study.ts').StudyPresentation;
  argument?: import('./research-balance.ts').ReportArgument;
  title: string; summary: string;
  findings: { heading: string; detail: string; evidenceIds: string[] }[];
  scenarios: { condition: string; implication: string; evidenceIds: string[] }[];
  nextSteps: string[]; limitations: string[];
};
export type SavedResearchReport = {
  followup?: import('./report-followup.ts').ReportFollowup;
  id: string; kind: ResearchReportKind; symbol: string | null; days: number | null; focus: string;
  model: string; createdAt: number; snapshotAt: number; isDemo: boolean;
  origin: { type: 'manual' | 'automation'; jobId?: string; jobName?: string };
  evidence: ResearchEvidence[]; draft: ResearchDraft; requestKey: string;
  personalContext?: ReportPersonalContext;
  timeframe?: MultiTimeframeReport;
};
export type ResearchReportSummary = Omit<SavedResearchReport, 'evidence' | 'draft' | 'requestKey' | 'personalContext' | 'timeframe'> & { title: string; summary: string; searchPreview?: string };
export type ReportLibrarySearch = { query: string; kind: string; from: string; to: string };
export function reportSearchSections(report: SavedResearchReport) {
  return [report.draft.title, report.draft.summary, report.symbol ?? '', researchReportNames[report.kind], report.kind,
    report.focus, report.id, report.origin.jobName ?? '', researchDateText(report.createdAt), researchDateText(report.snapshotAt),
    ...report.draft.findings.flatMap(item => [item.heading, item.detail]),
    ...report.draft.scenarios.flatMap(item => [item.condition, item.implication]),
    ...report.draft.nextSteps, ...report.draft.limitations,
    ...report.evidence.flatMap(item => [item.label, item.detail])];
}
export function summarizeResearchReport(report: SavedResearchReport, query = ''): ResearchReportSummary {
  const { draft, evidence: _evidence, requestKey: _key, personalContext: _context, timeframe: _timeframe, ...metadata } = report;
  return { ...metadata, title: draft.title, summary: draft.summary,
    searchPreview: researchSearchPreview(reportSearchSections(report), query, draft.summary) };
}
export type ResearchRequestReceipt = {
  id: string; requestKey: string;
  // Older receipts were only written after completion; preserve that meaning.
  status?: 'running' | 'completed' | 'failed' | 'interrupted'; createdAt?: number; error?: string;
};
export function researchReportMarkdown(report: Omit<SavedResearchReport, 'requestKey'>): string {
  const timestamp = (value: number) => new Date(value * 1000).toISOString();
  return [
    `# ${report.draft.title}`, '',
    ...(report.draft.limitations.includes('Data: liquiditymapper.com')?['[Data: liquiditymapper.com](https://liquiditymapper.com/)','']:[]),
    `Coink · ${researchReportNames[report.kind]}${report.symbol ? ` · ${report.symbol}` : ''}`,
    `生成时间：${timestamp(report.createdAt)} · 资料时间：${timestamp(report.snapshotAt)} · 模型：${report.model}`,
    ...(report.followup ? [`追问来源：${report.followup.reportId}；沿用原报告的冻结依据与个人资料范围，未刷新资料。`] : []),
    ...(report.isDemo ? ['**演示行情报告：以下行情数据来自演示样本。**'] : []),
    ...(report.origin.type === 'automation' ? [`自动任务：${report.origin.jobName ?? report.origin.jobId}`] : []),
    ...(report.focus ? [`研究重点：${report.focus}`] : []), '', report.draft.presentation?studyMarkdown(report.draft.presentation):report.draft.summary, '', reportArgumentMarkdown(report.draft.argument), '',
    ...(report.timeframe?['## 生成时保存的周期对照','',timeframeConflictText(report.timeframe),'',...report.timeframe.rows.flatMap(row=>[`### ${row.interval}`,timeframeSampleText(row),timeframeConditions(row,report.timeframe!.symbol),''])]:report.kind==='multi-timeframe'?['旧报告没有结构化周期对照；下方保留当时原始依据，未用当前行情补填。','']:[]),
    ...reportPersonalMarkdown(report.personalContext),
    ...report.draft.findings.flatMap(item => [`## ${item.heading}`, '', `${item.detail} ${item.evidenceIds.map(id => `[${id}]`).join(' ')}`, '']),
    ...(report.draft.scenarios.length ? ['## 条件与情景', '', ...report.draft.scenarios.flatMap(item => [`- **${item.condition}**：${item.implication} ${item.evidenceIds.map(id => `[${id}]`).join(' ')}`, ''])] : []),
    '## 后续观察', '', ...report.draft.nextSteps.map(item => `- ${item}`), '',
    '## 资料边界', '', ...report.draft.limitations.map(item => `- ${item}`), '',
    '## 原始依据', '', ...report.evidence.flatMap(item => [`### [${item.id}] ${item.label}`, '', item.detail, ...(item.url ? ['', `来源：${item.url}`] : []), '']),
  ].join('\n');
}

function studyMarkdown(doc:import('./market-study.ts').StudyPresentation){
  const byId=new Map(doc.facts.map(f=>[f.id,f]));
  const clean=(s:string)=>s.replace(/[\r\n]+/g,' ').replace(/([\\|<>\[\]])/g,'\\$1');
  return doc.blocks.map(b=>{
    const rows=b.refs.map(id=>byId.get(id)!).filter(Boolean);
    const detail=b.type==='text'?b.refs.map(id=>`[${id}]`).join(' '):b.type==='table'&&rows.length?
      ['| ID | Market | Field | Value | Coverage |','|---|---|---|---|---|',...rows.map(f=>`| ${f.id} | ${f.market} | ${clean(f.label)} | ${clean(f.value)} | ${f.coverage} |`)].join('\n'):
      rows.map(f=>`- [${f.id}] ${b.type==='timeline'||b.type==='news'?new Date(f.from).toISOString()+' · ':''}${f.market} · ${clean(f.label)} · ${clean(f.value)} (${f.coverage})`).join('\n');
    return [b.text,detail,b.unresolved?`未关联引用：${b.unresolved}`:'',b.compareFlow?'请对照原始成交方向。':''].filter(Boolean).join('\n\n');
  }).join('\n\n');
}
