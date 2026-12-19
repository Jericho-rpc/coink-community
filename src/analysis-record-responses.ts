import {agentRecord} from '../shared/agent';
import { chartHistoryReceiptSchema, chartHistoryAt } from '../shared/chart-history';
import { scenarioContextSchema, scenarioObservationSchema, scenarioContextIssue } from '../shared/analysis-scenarios';
import { evidenceBalanceSchema, evidenceBalanceIssue } from '../shared/research-balance';
import { analysisEvolutionSchema, analysisEvolutionIssue } from '../shared/analysis-evolution';
import {analysisAuthoritySchema,analysisAuthorityIssue} from '../shared/analysis-authority';
import { z } from 'zod';
import { scopedInstructionsSchema, sessionInstructionStateSchema } from '../shared/instruction-scope';
import { archivedAttachmentSchema as attachmentSchema } from '../shared/attachment';
import { compareSessions, type SessionLibraryResult, type SessionSummary } from '../shared/sessions';
import type { ChatMessage, Session } from '../shared/types';
import {validDeskReview} from '../shared/desk-review';
import {validStudy} from '../shared/market-study';
import {matchesArchiveFact} from '../shared/archive-facts';
import { priceActionGeometrySchema, priceActionMatchesSnapshot, priceActionDrawingGeometry } from '../shared/price-action';
import { samePriceActionValue } from '../shared/price-action-context';
import type { ChartState } from '../shared/chart';
import { inResearchDateRange } from '../shared/research-search';
import { teachingResultSchema, analysisRequestScopeSchema } from '../shared/analysis-request';
import { marketObservationSchema } from '../shared/market-observation';
import { analysisTradeIssue } from '../shared/plan-record';
import { lineExtents, drawingLineExtentIssue } from '../shared/line-geometry';
import { regionGeometrySchema, regionGeometryIssue, regionChartIssue } from '../shared/region-geometry';
import { analysisTaskResultsSchema, analysisTasksIssue } from '../shared/analysis-tasks';
import { attachmentReceiptSchema, attachmentReceiptIssue } from '../shared/attachment-evidence';
import { chartEditReceiptSchema, chartEditReceiptIssue } from '../shared/chart-edit-receipt';
import { chartCorrectionSchema, chartCorrectionIssue } from '../shared/chart-correction';

const id = z.string().uuid(), text = z.string().min(1), count = z.number().int().nonnegative().safe();
const time = z.number().int().positive().max(8_640_000_000_000);
const interval = z.enum(['1m', '5m', '15m', '1h', '4h', '1d', '1w', '1M']);
const metadata = z.object({ id, title: z.string(), symbol: text, interval, method: z.string(), createdAt: time, updatedAt: time,
  multiMarket:z.boolean().optional(),archived:z.boolean().optional(),favorite:z.boolean().optional(),pinnedAt: time.nullable().optional(), metadataRevision: count.optional() });
const summary = metadata.extend({ messageCount: count, preview: z.string() });
const point = z.object({ time: z.number().finite().positive().max(1e11), price: z.number().positive() });
const chart = z.object({ schema: z.literal(1), sessionId: id, symbol: text, interval, revision: count.positive(), runId: text, snapshotId: text,
  objects: z.array(z.object({ id: text, type: z.enum(['horizontal', 'trend', 'rectangle', 'arrow', 'text', 'path']), points: z.array(point), label: z.string(), color: z.string(), evidenceIds: z.array(z.string()), originRunId: text, updatedRunId: text, region: regionGeometrySchema.optional(), priceAction: priceActionGeometrySchema.optional(), lineExtent: z.enum(lineExtents).optional() }).passthrough().refine(d => !drawingLineExtentIssue(d) && !regionGeometryIssue(d))),
  structures: z.array(z.object({ region: regionGeometrySchema.optional(), priceAction: priceActionGeometrySchema.optional() }).passthrough()).optional(),
  snapshot: z.object({ source: z.enum(['binance', 'okx', 'bybit', 'demo']), isDemo: z.boolean(), capturedAt: time, firstTime: time, lastTime: time, candleCount: count }).passthrough(),
  changes: z.array(z.object({ action: z.enum(['create', 'update', 'remove']), id: text, label: z.string() })), notices: z.array(z.string()),
  editReceipt: chartEditReceiptSchema.optional(), historyReceipt: chartHistoryReceiptSchema.optional(),
}).passthrough();
const analysis = z.object({ taskResults:analysisTaskResultsSchema.optional(), requestScope: analysisRequestScopeSchema.optional(), scopedInstructions: scopedInstructionsSchema.optional(), symbol: text, interval, method: z.string(), bias: z.enum(['bullish', 'bearish', 'neutral']), summary: z.string(), price: z.number().positive(),
  support: z.array(z.number()), resistance: z.array(z.number()), indicators: z.record(z.string(), z.number().nullable()), observation:marketObservationSchema.optional(),
  scenarioContext: scenarioContextSchema.optional(), correction:chartCorrectionSchema.optional(),
  evidenceBalance: evidenceBalanceSchema.optional(),
  evolution: analysisEvolutionSchema.optional(),
  authority:analysisAuthoritySchema.optional(),
  attachmentReceipt: attachmentReceiptSchema.optional(),
  scenarios: z.array(z.object({ label: z.string(), probability: z.number().min(0).max(100).optional(), description: z.string(), observation: scenarioObservationSchema.optional() }).passthrough()),
  drawings: z.array(z.object({ price: z.number(), label: z.string(), color: z.string() })),
  dataSource: z.enum(['binance', 'okx', 'bybit', 'demo']), isDemo: z.boolean(), limitations: z.array(z.string()), evidence: z.array(z.string()), chart: chart.optional(),
}).passthrough();
const message = z.object({ id: text, role: z.enum(['user', 'assistant']), content: z.string(), createdAt: time, analysis: analysis.optional(), teaching: teachingResultSchema.optional(), attachment: attachmentSchema.optional() }).passthrough();
const detail = metadata.extend({ instructionState: sessionInstructionStateSchema.optional(), messages: z.array(message) }).passthrough();
const fail = (): never => { throw new Error('分析记录响应不完整或与当前操作不符，请保留当前内容并重新核对。'); };
const requireMatch = (ok: boolean) => { if (!ok) fail(); };
const unique = (values: string[]) => new Set(values).size === values.length;
const orderedJson = (value: unknown): string | undefined => {
  if (Array.isArray(value)) return '[' + value.map(orderedJson).join(',') + ']';
  if (value && typeof value === 'object') return '{' + Object.entries(value).filter(([, child]) => child !== undefined)
    .sort(([a], [b]) => a.localeCompare(b)).map(([key, child]) => JSON.stringify(key) + ':' + orderedJson(child)).join(',') + '}';
  return JSON.stringify(value);
};
// Response validation can change object key order. Recovery compares JSON
// values, while preserving array order and every saved message field.
export function analysisRecordHasMessage(session: Session, expected: ChatMessage): boolean {
  return session.messages.some(message => message.id === expected.id && orderedJson(message) === orderedJson(expected));
}

export type SessionListRequest = { query: string; symbol: string; method: string; interval?: string; from?: string; to?: string; pinned: boolean; page: number; pageSize: number };
export function readAnalysisRecords(value: unknown, request: SessionListRequest): SessionLibraryResult {
  const parsed = z.object({ items: z.array(summary), total: count, allCount: count, page: count.positive(), pageSize: count.positive(), pageCount: count.positive(),
    search: z.object({query:z.string(),symbol:z.string(),method:z.string(),interval:z.string(),from:z.string(),to:z.string(),pinned:z.boolean()}),
    facets: z.object({ symbols: z.array(text), methods: z.array(z.string()) }) }).safeParse(value);
  if (!parsed.success) return fail();
  const r = parsed.data;
  requireMatch(r.search.query === request.query.trim() && r.search.symbol === request.symbol.trim() && r.search.method === request.method.trim()
    && r.search.interval === (request.interval ?? '') && r.search.from === (request.from ?? '') && r.search.to === (request.to ?? '') && r.search.pinned === request.pinned);
  requireMatch(r.total <= r.allCount && r.pageSize === request.pageSize && r.pageCount === Math.max(1, Math.ceil(r.total / r.pageSize))
    && r.page === Math.min(request.page, r.pageCount) && r.items.length === Math.min(r.pageSize, r.total - (r.page - 1) * r.pageSize)
    && unique(r.items.map(row => row.id)) && unique(r.facets.symbols) && unique(r.facets.methods));
  if (!request.query.trim() && !request.symbol.trim() && !request.method.trim() && !request.interval && !request.from && !request.to && !request.pinned) requireMatch(r.total === r.allCount);
  requireMatch(r.items.every((row, index) => (!request.symbol.trim() || row.symbol === request.symbol.trim())
    && (!request.method.trim() || row.method === request.method.trim()) && (!request.pinned || Boolean(row.pinnedAt))
    && (!request.interval || row.interval === request.interval) && inResearchDateRange(row.createdAt, request.from, request.to)
    && r.facets.symbols.includes(row.symbol) && r.facets.methods.includes(row.method) && (!index || compareSessions(r.items[index - 1], row) <= 0)));
  return r;
}

export function readAnalysisRecord(value: unknown, expectedId: string): Session {
  const parsed = detail.safeParse(value); if (!parsed.success) return fail();
  const row = parsed.data;
  requireMatch(row.id === expectedId && unique(row.messages.map(item => item.id)));
  const savedCharts = new Map(row.messages.flatMap(item => item.analysis?.chart ? [[item.analysis.chart.snapshotId, item.analysis.chart as ChartState] as const] : []));
  for (const item of row.messages) {
    requireMatch(!item.attachment || item.role === 'user');
    if(item.review!==undefined)requireMatch(item.role==='assistant'&&validDeskReview(item.review,item.analysis as unknown as import('../shared/types').Analysis));
    if(item.agent!==undefined){
      const parsed=agentRecord.safeParse(item.agent);
      if(!parsed.success||item.role!=='assistant'||item.study||item.review||item.teaching||parsed.data.sessionId!==row.id||(!row.multiMarket&&parsed.data.symbol!==row.symbol)||item.analysis&&(item.analysis.symbol!==parsed.data.symbol||item.analysis.chart?.runId!==parsed.data.requestId))return fail();
    }
    if(item.study!==undefined){
      requireMatch(item.role==='assistant'&&!item.review&&!item.teaching);
      if(!validStudy(item.study,row.id))return fail();
      const s=item.study,prior=row.messages.slice(0,row.messages.indexOf(item));
      requireMatch(s.symbol===row.symbol&&(!item.analysis||s.chartRef===item.analysis.chart?.runId&&s.requestId===item.analysis.chart?.runId));
      requireMatch(!s.chartRef||[...prior,item].some(m=>{const c=m.analysis?.chart;return c&&c.runId===s.chartRef&&c.symbol===s.symbol&&c.interval===s.tf;}));
      if(s.parent||s.comparison){
        const source=prior.map(m=>m.study).find(v=>validStudy(v,row.id)&&v.requestId===(s.parent??s.comparison));
        if(!validStudy(source,row.id))return fail();
        requireMatch(source.market.id===s.market.id&&source.tf===s.tf&&source.observed<=s.observed&&source.question===s.context?.question);
        if(s.parent)requireMatch(s.snapshotId===source.snapshotId&&s.observed===source.observed&&s.from===source.from&&s.to===source.to&&
          orderedJson(s.archive??null)===orderedJson(source.archive??null)&&orderedJson(s.facts.slice(0,source.facts.length))===orderedJson(source.facts)&&
          orderedJson(s.inspections??null)===orderedJson(source.inspections??null)&&
          orderedJson(s.frames??null)===orderedJson(source.frames??null)&&s.facts.slice(source.facts.length).every(f=>{
            if(matchesArchiveFact(s,f))return true;
            const [,tf,field]=f.metric?.split(':')??[];
            const col=({open:1,high:2,low:3,close:4} as Record<string,number>)[field];
            const bar=source.frames?.find(t=>t.tf===tf)?.bars.find(b=>b[0]===f.from);
            return f.metric==='bar:'+tf+':'+field&&f.market===s.market.id&&!!col&&!!bar&&f.price===bar[col]&&f.to<=(s.event?s.to:s.observed)&&f.value===bar[col]+' '+s.market.quote+' · OHLCV '+bar.slice(1).join(' / ');
          }));
      }
    }
    if (item.teaching) requireMatch(item.role === 'assistant' && !item.analysis && item.teaching.scope.purpose === 'teaching' && item.teaching.scope.symbol === row.symbol);
    if (!item.analysis) continue;
    const a = item.analysis;
    const correctionSource=a.correction?row.messages.slice(0,row.messages.indexOf(item)).find(message=>message.analysis?.chart?.runId===a.correction!.sourceRunId)?.analysis:undefined;
    requireMatch(!a.correction||Boolean(correctionSource));
    requireMatch(!chartCorrectionIssue(a as unknown as import('../shared/types').Analysis,correctionSource as unknown as import('../shared/types').Analysis|undefined));
    const previous = row.messages[row.messages.indexOf(item) - 1];
    requireMatch(!a.attachmentReceipt || Boolean(previous?.role === 'user' && previous.attachment));
    requireMatch(!attachmentReceiptIssue(a.attachmentReceipt, a, previous?.role === 'user' ? previous.attachment : undefined));
    requireMatch(!analysisTasksIssue(a as unknown as import('../shared/types').Analysis));
    requireMatch(analysisTradeIssue({trade:a.trade,policyEvaluation:a.policyEvaluation,chart:a.chart})===undefined);
    requireMatch(scenarioContextIssue(a) === undefined);
    requireMatch(evidenceBalanceIssue(a as unknown as import('../shared/types').Analysis) === undefined);
    requireMatch(analysisAuthorityIssue(a as unknown as import('../shared/types').Analysis) === undefined);
    requireMatch(analysisEvolutionIssue(a as unknown as import('../shared/types').Analysis,row.messages.slice(0,row.messages.indexOf(item)) as unknown as ChatMessage[]) === undefined);
    if (a.requestScope) requireMatch(a.requestScope.purpose !== 'teaching' && a.requestScope.symbol === a.symbol && a.requestScope.interval === a.interval && a.requestScope.method === a.method);
    // A conversation can change interval and method between analyses. Bind each
    // saved chart to its own analysis, rather than the latest session settings.
    requireMatch(item.role === 'assistant' && (a.symbol === row.symbol||!!row.multiMarket&&!!item.agent) && (!a.scopedInstructions || a.scopedInstructions.sessionId === row.id));
    if (a.chart) requireMatch(a.chart.sessionId === row.id && a.chart.symbol === a.symbol && a.chart.interval === a.interval
      && unique(a.chart.objects.map(object => object.id)));
    if (a.chart) {
      const state = a.chart as ChartState;
      const editSource = state.editReceipt?.before.runId ? row.messages.slice(0, row.messages.indexOf(item)).find(message => message.analysis?.chart?.runId === state.editReceipt!.before.runId)?.analysis?.chart as ChartState | undefined : undefined;
      requireMatch(!state.editReceipt?.before.runId || Boolean(editSource));
      requireMatch(!chartEditReceiptIssue(state, editSource));
      requireMatch(!state.researchAppendFrom||!!item.study);
      requireMatch(!(state.historyReceipt||state.researchAppendFrom) || !chartHistoryAt(row.messages.slice(0,row.messages.indexOf(item)+1).flatMap(m=>m.analysis?.chart?[m.analysis as unknown as import('../shared/types').Analysis]:[]),state.runId).issue);
      requireMatch(!regionChartIssue(state,savedCharts));
      for (const structure of state.structures ?? []) if (structure.priceAction) {
        const shape = priceActionDrawingGeometry(structure.priceAction);
        requireMatch(structure.kind === 'price-action' && structure.status === 'tentative' && structure.confirmedAt === structure.priceAction.observedAt
          && structure.type === shape.type && samePriceActionValue(structure.points, shape.points) && priceActionMatchesSnapshot(structure.priceAction,
            { ...state.snapshot, symbol: state.symbol, interval: state.interval }));
      }
      for (const object of state.objects) if (object.priceAction) {
        const shape = priceActionDrawingGeometry(object.priceAction);
        requireMatch(object.category === 'price-action' && object.status === 'tentative' && object.type === shape.type && samePriceActionValue(object.points, shape.points));
        const original = state.structures?.find(s => s.id === object.structureId);
        if (object.evidenceSnapshot?.snapshotId === state.snapshotId && original) requireMatch(samePriceActionValue(original.priceAction, object.priceAction));
        const source = object.evidenceSnapshot ? savedCharts.get(object.evidenceSnapshot.snapshotId) : undefined;
        if (source) requireMatch(priceActionMatchesSnapshot(object.priceAction, { ...source.snapshot, symbol: source.symbol, interval: source.interval }));
      }
    }
  }
  return row as Session;
}

export function readAnalysisRecordSaved(value: unknown, original: SessionSummary, input: { title?: string; pinned?: boolean }): SessionSummary {
  const parsed = summary.safeParse(value); if (!parsed.success) return fail();
  const row = parsed.data;
  requireMatch(row.id === original.id && row.metadataRevision === (original.metadataRevision ?? 0) + 1
    && (input.title === undefined || row.title === input.title.trim()) && (input.pinned === undefined || Boolean(row.pinnedAt) === input.pinned));
  return row;
}

export function readAnalysisRecordDeleted(value: unknown, original: Session) {
  const parsed = z.object({ ok: z.literal(true), id, metadataRevision: count, updatedAt: time, messageCount: count }).safeParse(value);
  if (!parsed.success) return fail();
  const row = parsed.data;
  requireMatch(row.id === original.id && row.metadataRevision === (original.metadataRevision ?? 0) && row.updatedAt === original.updatedAt && row.messageCount === original.messages.length);
}
