import { scenarioContextIssue } from '../shared/analysis-scenarios';
import { analysisMemoryOptions, memoryRequestOptions } from '../shared/memory-scope';
import { evidenceBalanceIssue } from '../shared/research-balance';
import { analysisEvolutionIssue } from '../shared/analysis-evolution';
import { analysisTradeIssue } from '../shared/plan-record';
import { teachingResultSchema, analysisRequestScopeSchema } from '../shared/analysis-request';
import { attachmentReceiptIssue } from '../shared/attachment-evidence';
import { accountSessionVersion, requestWorkspaceId, storageScopeVersion } from './storage';
import { formatPrice } from '../shared/price-format';
import { formatAmount } from '../shared/number-format';
import {formatMarketTime} from '../shared/market-time';
import {splitMarketSymbol} from '../shared/market-symbol';
import { validScopedReceipt } from './instruction-responses';
import { API_CONTRACT_HEADER, API_CONTRACT_VERSION } from '../shared/api-contract';
import { regionChartIssue } from '../shared/region-geometry';
import { analysisTasksIssue } from '../shared/analysis-tasks';
import { chartCorrectionIssue } from '../shared/chart-correction';

const requireCurrentScope = (version: number) => {
  if (version !== storageScopeVersion()) throw new DOMException('账户已切换，请重新操作。', 'AbortError');
};

const requestHeaders = (input?: HeadersInit) => {
  const headers = new Headers(input);
  if (!headers.has('X-Coink-Language') && typeof document!=='undefined') headers.set('X-Coink-Language',document.documentElement.lang==='en'?'en':'zh');
  headers.set(API_CONTRACT_HEADER, API_CONTRACT_VERSION);
  if (!headers.has('Content-Type')) headers.set('Content-Type', 'application/json');
  const workspace = requestWorkspaceId();
  if (workspace) headers.set('X-Coink-Workspace', workspace);
  return headers;
};
const reportAccountChange = (status: number, data: any) => {
  if (status === 409 && data?.code === 'account_changed') window.dispatchEvent(new Event('coink:account-changed'));
};
const withDiagnostic = (message: string, data: any) => typeof data?.diagnosticId === 'string' && /^[0-9a-f-]{36}$/i.test(data.diagnosticId)
  ? message + '（诊断码 ' + data.diagnosticId + '）' : message;

let authenticationChanges = 0;
let unauthorizedTimer: ReturnType<typeof setTimeout> | undefined;
const unauthorizedVersions = new Set<number>();
const flushUnauthorized = () => {
  if (authenticationChanges || unauthorizedTimer !== undefined || !unauthorizedVersions.size) return;
  // Let the successful login/email-change caller accept its new session first.
  unauthorizedTimer = setTimeout(() => {
    unauthorizedTimer = undefined;
    if (authenticationChanges) return;
    const current = unauthorizedVersions.has(accountSessionVersion());
    unauthorizedVersions.clear();
    if (current) window.dispatchEvent(new Event('coink:unauthorized'));
  }, 0);
};
const reportUnauthorized = (version: number) => { unauthorizedVersions.add(version); flushUnauthorized(); };
const authenticationPaths = new Set(['/auth/owner/login', '/auth/owner/reset/complete', '/auth/otp/verify', '/auth/register/complete', '/auth/email/change/verify', '/auth/reauth/verify', '/auth/refresh', '/auth/logout']);

export class ApiError extends Error {
  constructor(message: string, readonly status: number, readonly data: any) { super(message); this.name = 'ApiError'; }
}
/** A pre-acceptance HTTP rejection cannot have started this new analysis request. */
export class AnalysisRejectedError extends ApiError {
  constructor(message:string,status:number,data:unknown) {super(message,status,data);this.name='AnalysisRejectedError';}
}
export class ApiTimeoutError extends Error {
  constructor(readonly mayHaveCommitted: boolean) {
    super(mayHaveCommitted ? '请求超时，尚未确认操作结果。请刷新查看后再决定是否重试。' : '请求超时，请检查网络连接后重试。');
    this.name = 'ApiTimeoutError';
  }
}
const apiDeadlineMs = (path: string) => {
  const route = path.split('?')[0];
  // Import can read three public sources (12 seconds each) before a model
  // draft (60 seconds). Keep its budget separate from ordinary UI requests.
  if (route === '/strategies/prepare') return 120000;
  if (route === '/research/reports') return 120000;
  if (route === '/memory/candidates') return 75000;
  if (/^\/automations\/[^/]+\/run$/.test(route)) return 120000;
  if (/^\/strategies\/[^/]+\/understand$/.test(route)) return 75000;
  return 30000;
};
export class AnalysisDeliveryError extends Error {
  constructor(readonly timedOut = false) {
    super(timedOut ? '分析等待超时，保存状态待确认；请查看最近分析后再决定是否重试。' : '连接中断，未收到完整分析；保存状态待确认，请恢复连接后查看最近分析，再决定是否重试。');
    this.name = 'AnalysisDeliveryError';
  }
}

export type Candle = {time:number;open:number;high:number;low:number;close:number;volume:number};
export type Item = Record<string, any>;
export type Market = Omit<import('../shared/types').MarketData, 'interval' | 'source'> & {interval:string;source:string;snapshotToken?:string};
export type ChartPattern = {type:'trend'|'rectangle';first:{time:number;price:number};second:{time:number;price:number};label?:string;color?:string};
export type Analysis = {memoryLineage?:import('../shared/memory-scope').MemoryLineage;correction?:import('../shared/chart-correction').ChartCorrection} & Pick<import('../shared/types').Analysis, 'modelProvider' | 'modelFallback'> & {attachmentReceipt?:import('../shared/attachment-evidence').AttachmentReceipt;evolution?:import('../shared/analysis-evolution').AnalysisEvolution;taskResults?:import('../shared/analysis-tasks').AnalysisTaskResult[];observation?:import('../shared/market-observation').MarketObservation;requestedIndicators?:import('../shared/market-observation').RequestedIndicator[];requestScope?:import('../shared/analysis-request').AnalysisRequestScope;scopedInstructions?:import('../shared/instruction-scope').ScopedInstructions;historyContext?:import('../shared/history-context').HistoryContextReceipt;orderFlow?:import('../shared/order-flow').OrderFlowSnapshot;chart?:import('../shared/chart').ChartState;intent?:'general'|'strategy'|'position';symbol:string;interval:string;method:string;bias:string;summary:string;price:number;support:number[];resistance:number[];referenceLevels?:import('../shared/chart').ChartStructure[];indicators:Item;scenarios:(import('../shared/analysis-scenarios').ConditionalScenario&{probability?:number})[];scenarioContext?:import('../shared/analysis-scenarios').ScenarioContext;trade?:{direction:string;directionSource?:'method-bias'|'user-request';entry:number;stopLoss:number;takeProfit:number;takeProfits?:{price:number;allocation:number}[];riskReward:number;quantity:number;riskAmount:number;notional:number;basis?:string;roundTripCostBps?:number|null;calculation?:import('../shared/plan-calculation').PlanCalculation;assumptions?:import('../shared/trade-request').TradeAssumptions};drawings:{price:number;label:string;color:string}[];chartPatterns?:ChartPattern[];context?:import('../shared/types').AnalysisContext;dataSource:string;isDemo:boolean;limitations:string[]};
export type Message = {id:string;role:string;content:string;createdAt:number;analysis?:Analysis;agent?:import('../shared/agent.ts').AgentRecord; study?:import('../shared/market-study').MarketStudy;review?:import('../shared/desk-review').DeskReview;teaching?:import('../shared/analysis-request').TeachingResult;attachment?:import('../shared/attachment').AnalysisAttachment};
import {agentRecord,agentChallenge,type AgentChallenge} from '../shared/agent';
import {challenge,type Challenge} from '../shared/study-inspection';
import {validStudy,studyDelta,studyRunMs,type StudyDelta} from '../shared/market-study';
import {validDeskReview} from '../shared/desk-review';
export type AnalysisEvent = { tools?:{label:string;source:string;ms:number;state:string;params?:string;result?:string;at?:number;reused?:boolean}[]; agentRead?:AgentChallenge; challenge?:Challenge; teaching?: import('../shared/analysis-request').TeachingResult; type: 'status' | 'chart' | 'result' | 'error' | 'heartbeat' | 'study-delta' | 'study-read' | 'agent-read'; delta?:StudyDelta; requestId: string; stage?: string; text?: string; chart?: import('../shared/chart').ChartState; sessionId?: string; message?: Message; analysis?: Analysis; error?: string; diagnosticId?: string; recovered?: boolean };
const isRecord = (value: unknown): value is Record<string, any> => Boolean(value && typeof value === 'object' && !Array.isArray(value));
function readAnalysisEvent(value: unknown, request: unknown): AnalysisEvent {
  const expected = isRecord(request) ? request : {};
  const desk=expected.chartSnapshot?.desk;
  const invalid = () => { throw new Error('分析响应与当前请求不一致或不完整'); };
  if (!isRecord(value) || !['status', 'chart', 'result', 'error', 'heartbeat','study-delta','study-read','agent-read'].includes(value.type)
    || typeof value.requestId !== 'string' || !value.requestId
    || typeof expected.requestId === 'string' && value.requestId !== expected.requestId) return invalid();
  if(value.type==='agent-read'){
    const j=agentChallenge.safeParse(value.challenge);
    if(!j.success||!expected.agent||j.data.request!==value.requestId||j.data.observed!==expected.agent.observed||j.data.market!==expected.agent.market||j.data.tf!==expected.agent.tf||j.data.range&&j.data.range.to>j.data.observed)return invalid();
    return {type:'agent-read',requestId:value.requestId,agentRead:j.data};
  }
  if(value.type==='study-read'){
    const job=challenge.safeParse(value.challenge);
    if(!expected.agent&&expected.study?.version!==3||!job.success||job.data.task.to>job.data.cut||job.data.cut>job.data.observed)return invalid();
    return {type:'study-read',requestId:value.requestId,challenge:job.data};
  }
  if(value.type==='study-delta'){
    const part=studyDelta.safeParse(value.delta);
    if(!expected.agent&&!expected.study?.stream||expected.study?.mode==='local'||!part.success||expected.study?.mode!=='deep'&&part.data.role!=='lead')return invalid();
    return {type:'study-delta',requestId:value.requestId,delta:part.data};
  }
  const matchesTarget = (target: Record<string, any>) =>
    typeof target.symbol === 'string' && typeof target.interval === 'string'
    && (typeof expected.symbol !== 'string' || target.symbol === expected.symbol)
    && (typeof expected.interval !== 'string' || target.interval === expected.interval);
  const validChart = (chart: unknown) => isRecord(chart) && chart.schema === 1
    && chart.runId === value.requestId && typeof chart.sessionId === 'string' && Boolean(chart.sessionId)
    && (typeof expected.sessionId !== 'string' || chart.sessionId === expected.sessionId)
    && matchesTarget(chart) && Number.isInteger(chart.revision) && chart.revision > 0
    && isRecord(chart.snapshot) && typeof chart.snapshotId === 'string'
    && Array.isArray(chart.objects) && Array.isArray(chart.changes) && Array.isArray(chart.notices);
  if (value.type === 'chart' && (!validChart(value.chart) || regionChartIssue(value.chart))) return invalid();
  if (value.type === 'result') {
    const { message, analysis } = value;
    if(expected.agent||message?.agent){
      const parsed=agentRecord.safeParse(message?.agent);
      if(!parsed.success||!expected.agent&&!value.recovered||!matchesTarget(parsed.data)||parsed.data.requestId!==value.requestId||parsed.data.sessionId!==value.sessionId||expected.sessionId&&value.sessionId!==expected.sessionId||message.role!=='assistant'||!message.id||typeof message.content!=='string'||!message.content||message.study||message.review||message.teaching||!!analysis!==!!message.analysis||analysis&&(!validChart(analysis.chart)||analysis.chart.sessionId!==value.sessionId||JSON.stringify(analysis)!==JSON.stringify(message.analysis)))return invalid();
      return value as AnalysisEvent;
    }
    if(message?.study!==undefined||expected.study!==undefined){
      const s=message?.study,r=expected.study;
      if(!isRecord(message)||message.role!=='assistant'||typeof message.id!=='string'||!message.id||typeof message.content!=='string'||!Number.isFinite(message.createdAt)||
        !validStudy(s,value.sessionId,value.requestId)||!matchesTarget(s)||expected.sessionId&&expected.sessionId!==value.sessionId||value.teaching||message.teaching||message.review||
        r&&(s.mode!==r.mode||s.question!==expected.message||!!r.draw!==!!analysis||r.reuse!==s.parent||!r.reuse&&s.comparison!==r.compare||r.data&&(s.market.id!==r.data.market.id||s.tf!==r.data.interval||s.observed!==r.data.observed||s.from!==r.data.from||s.to!==r.data.to||s.event!==r.data.event))||
        analysis&&s.chartRef!==analysis.chart?.runId||!analysis&&message.analysis)return invalid();
      if(!analysis)return value as AnalysisEvent;
    }
    if (value.teaching !== undefined) {
      const teaching = teachingResultSchema.safeParse(value.teaching);
      if (!teaching.success || teaching.data.requestId !== value.requestId || teaching.data.scope.purpose !== 'teaching'
        || !matchesTarget(teaching.data.scope) || typeof value.sessionId !== 'string' || !value.sessionId
        || typeof expected.sessionId === 'string' && value.sessionId !== expected.sessionId
        || !isRecord(message) || message.role !== 'assistant' || typeof message.id !== 'string' || !message.id
        || typeof message.content !== 'string' || !Number.isFinite(message.createdAt) || message.analysis !== undefined || analysis !== undefined
        || JSON.stringify(message.teaching) !== JSON.stringify(value.teaching)) return invalid();
      return value as AnalysisEvent;
    }
    if (typeof value.sessionId !== 'string' || !value.sessionId
      || typeof expected.sessionId === 'string' && value.sessionId !== expected.sessionId
      || !isRecord(message) || typeof message.id !== 'string' || !message.id || message.role !== 'assistant'
      || typeof message.content !== 'string' || !Number.isFinite(message.createdAt)
      || !isRecord(analysis) || !matchesTarget(analysis) || !validChart(analysis.chart) || !validScopedReceipt(analysis.scopedInstructions,value.sessionId)
      || expected.instructionOptions !== undefined && analysis.scopedInstructions === undefined
      || isRecord(expected.instructionOptions) && analysis.scopedInstructions?.requestText !== (expected.instructionOptions.requestText ?? null)
      || isRecord(expected.instructionOptions) && expected.instructionOptions.expectedSessionRevision !== undefined
        && analysis.scopedInstructions?.sessionStatus !== 'excluded' && analysis.scopedInstructions?.sessionRevision !== expected.instructionOptions.expectedSessionRevision
      || expected.memoryOptions !== undefined && (!analysisMemoryOptions(analysis as unknown as import('../shared/types').Analysis) || JSON.stringify(analysisMemoryOptions(analysis as unknown as import('../shared/types').Analysis)) !== JSON.stringify(memoryRequestOptions(expected.memoryOptions)))
      || analysis.chart.sessionId !== value.sessionId || analysis.chart.symbol !== analysis.symbol || analysis.chart.interval !== analysis.interval
      || desk!==undefined && (!message.review || message.review.marketId!==desk.marketId || message.review.observedMs!==desk.observedMs || message.review.language!==desk.language || desk.mode==='local'&&message.review.provider!==null)
      || message.review!==undefined&&!validDeskReview(message.review,analysis as unknown as import('../shared/types').Analysis)
      || regionChartIssue(analysis.chart) !== undefined
      || scenarioContextIssue(analysis) !== undefined
      || evidenceBalanceIssue(analysis as unknown as import('../shared/types').Analysis) !== undefined
      || analysisEvolutionIssue(analysis as unknown as import('../shared/types').Analysis) !== undefined
      || analysisTradeIssue(analysis) !== undefined
      || chartCorrectionIssue(analysis as unknown as import('../shared/types').Analysis) !== undefined
      || expected.chartCorrection !== undefined && (!isRecord(expected.chartCorrection) || !isRecord(analysis.correction)
        || analysis.correction.sourceRunId !== expected.chartRunId || analysis.correction.sourceRevision !== expected.chartCorrection.expectedRevision
        || analysis.correction.snapshotId !== expected.chartCorrection.snapshotId || analysis.chart.snapshot.source !== expected.chartCorrection.source
        || analysis.chart.snapshot.isDemo !== expected.chartCorrection.isDemo || (analysis.chart.snapshot.market?.id ?? null) !== expected.chartCorrection.marketId)
      || analysisTasksIssue(analysis as Analysis) !== undefined
      || expected.attachment !== undefined && analysis.attachmentReceipt === undefined
      || attachmentReceiptIssue(analysis.attachmentReceipt, analysis as unknown as Analysis, isRecord(expected.attachment) ? expected.attachment as import('../shared/attachment').AnalysisAttachment : undefined) !== undefined
      || analysis.requestScope !== undefined && (!analysisRequestScopeSchema.safeParse(analysis.requestScope).success
        || !matchesTarget(analysis.requestScope) || analysis.requestScope.method !== analysis.method || analysis.requestScope.purpose === 'teaching')
      || !isRecord(message.analysis) || JSON.stringify(message.analysis) !== JSON.stringify(analysis)) return invalid();
  }
  if (value.type === 'status' && typeof value.text !== 'string' || value.type === 'error' && typeof value.error !== 'string') return invalid();
  return value as AnalysisEvent;
}
export function readSavedAnalysis(value: unknown, request: unknown): AnalysisEvent {
  return readAnalysisEvent({ ...(isRecord(value) ? value : {}), type: 'result', recovered: true }, request);
}
export async function analyzeEvents(body: unknown, signal: AbortSignal, receive: (event: AnalysisEvent) => void): Promise<AnalysisEvent> {
  const version = storageScopeVersion();
  const sessionVersion = accountSessionVersion();
  signal.throwIfAborted();
  const deadline = new AbortController();
  const transportSignal = AbortSignal.any([signal, deadline.signal]);
  const timer = setTimeout(() => deadline.abort(new AnalysisDeliveryError(true)), isRecord(body)&&(body.agent||body.study?.stream)?studyRunMs+60000:120000);
  let canRecover = true,sequence=0;
  const decode=(data:unknown)=>{requireCurrentScope(version);transportSignal.throwIfAborted();const event=readAnalysisEvent(data,body);
    if(isRecord(data)&&Number.isSafeInteger(data.seq)){if(data.seq<=sequence)return;sequence=data.seq}
    if(event.type==='error'){canRecover=false;throw new Error(withDiagnostic(event.error||'分析未完成',event))}receive(event);return event};
  try {
    const response = await fetch('/api/analyze', { method: 'POST', signal: transportSignal, headers: requestHeaders(), body: JSON.stringify(body) });
    requireCurrentScope(version);
    transportSignal.throwIfAborted();
    if (!response.ok) {
      const error = await response.json().catch(() => ({})); requireCurrentScope(version);
      if (response.status === 401) reportUnauthorized(sessionVersion);
      reportAccountChange(response.status, error);
      // 409 may refer to a previously accepted request; 5xx/408 can hide a committed result.
      // Other explicit input/auth/limit rejections happen before the NDJSON receipt begins.
      const rejected=[400,401,403,404,413,415,422,429].includes(response.status) || response.status === 409 && ['checkpoint_changed','client_contract_mismatch', 'personal_data_saved_chart_excluded', 'memory_saved_chart_scope', 'memory_scope_review_required', 'history_constraints_reconfirmation_required', 'instruction_scope_revision_conflict', 'instruction_scope_saved_chart_retired'].includes(error.code);
      canRecover=!rejected;
      const message=withDiagnostic(typeof error.error==='string'?error.error:`分析请求失败 (${response.status})`,error);
      if(rejected)throw new AnalysisRejectedError(message,response.status,error);
      throw new ApiError(message,response.status,error);
    }
    if (!response.body || !response.headers.get('content-type')?.includes('application/x-ndjson')) throw new Error('服务未提供分阶段分析，请刷新页面后重试');
    const reader = response.body.getReader(), decoder = new TextDecoder(); let pending = '';
    const line=(value:string)=>value.trim()?decode(JSON.parse(value)):undefined;
    try {
      while (true) {
        let guard:ReturnType<typeof setTimeout>|undefined;
        const page=await (isRecord(body)&&body.agent?Promise.race([reader.read(),new Promise<never>((_,reject)=>{guard=setTimeout(()=>reject(new AnalysisDeliveryError(true)),32000)})]).finally(()=>clearTimeout(guard)):reader.read());
        const {done,value}=page;requireCurrentScope(version);transportSignal.throwIfAborted();
        pending += decoder.decode(value, { stream: !done });
        if (pending.length > 8_000_000) throw new Error('分析数据过大');
        const lines = pending.split('\n'); pending = lines.pop()!;
        // A result is emitted only after persistence. Accept it immediately so a
        // delayed close or a later transport error cannot undo saved success.
        for (const value of lines) { const event = line(value); if (event?.type === 'result') return event; }
        if (done) { const event = line(pending); if (event?.type === 'result') return event; break; }
      }
    } finally { await reader.cancel().catch(() => {}); reader.releaseLock(); }
    throw new AnalysisDeliveryError();
  } catch (error) {
    requireCurrentScope(version); signal.throwIfAborted();
    if (!canRecover) throw error;
    const requestId = body && typeof body === 'object' && 'requestId' in body ? body.requestId : undefined;
    if (typeof requestId === 'string' && /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(requestId)) {
      if(isRecord(body)&&body.agent&&!transportSignal.aborted){
        let errors=0;
        while(!transportSignal.aborted&&errors<5){
          requireCurrentScope(version);
          receive({type:'status',requestId,text:body.agent.language==='en'?'Reconnecting to original research · AI_LOST':'正在接回原研究 · AI_LOST'});
          let value;
          try{value=await api('/analysis-requests/'+requestId+'?after='+sequence,{signal:AbortSignal.any([transportSignal,AbortSignal.timeout(8000)])});errors=0}
          catch(e){requireCurrentScope(version);signal.throwIfAborted();if(e instanceof ApiError&&[401,403].includes(e.status))break;errors++}
          if(value){if(value.requestId!==requestId)break;
            if(value.status==='saved'){const result=decode({...value,type:'result',recovered:true});if(result)return result;break}
            if(value.status!=='running'||value.oldest>sequence+1)break;
            for(const event of value.events??[])decode(event);
          }
          await new Promise(resolve=>setTimeout(resolve,[850,1000,2000,5000,10000][errors]??1000));
        }
      }
      try {
        // Read the committed result only; never retry the model POST implicitly.
        const saved = await api<AnalysisEvent>('/analysis-results/' + requestId, { signal: AbortSignal.any([signal, AbortSignal.timeout(5000)]) });
        requireCurrentScope(version); signal.throwIfAborted();
        const result = readAnalysisEvent({ ...saved, type: 'result', recovered: true }, body); receive(result); return result;
      } catch { /* An unavailable lookup cannot establish whether saving finished. */ }
      requireCurrentScope(version); signal.throwIfAborted();
      throw new AnalysisDeliveryError(deadline.signal.aborted);
    }
    throw error;
  } finally { clearTimeout(timer); }
}
export async function api<T = any>(path:string, options:RequestInit = {}):Promise<T> {
  const version = storageScopeVersion();
  const sessionVersion = accountSessionVersion();
  options.signal?.throwIfAborted();
  const method = (options.method ?? 'GET').toUpperCase();
  const deadline = new AbortController();
  const signal = options.signal ? AbortSignal.any([options.signal, deadline.signal]) : deadline.signal;
  const timer = setTimeout(() => deadline.abort(new ApiTimeoutError(!['GET', 'HEAD', 'OPTIONS'].includes(method))), apiDeadlineMs(path));
  const changesAuthentication = authenticationPaths.has(path) && method !== 'GET';
  if (changesAuthentication) authenticationChanges++;
  try {
    const response = await fetch('/api'+path,{...options,signal,headers:requestHeaders(options.headers)});
    requireCurrentScope(version);
    let data: any; try {data=await response.json();} catch (cause) {if(signal.aborted)throw signal.reason;throw new ApiError(`服务响应异常 (${response.status})`,response.status,{});}
    requireCurrentScope(version);
    signal.throwIfAborted();
    if(!response.ok) {
      if(response.status===401&&(data?.code==='account_required'||!path.startsWith('/auth/'))) reportUnauthorized(sessionVersion);
      reportAccountChange(response.status, data);
      throw new ApiError(withDiagnostic(data.error?.message || data.error || data.message || `请求失败 (${response.status})`, data), response.status, data);
    }
    return data;
  } catch (cause) {
    requireCurrentScope(version);
    if (options.signal?.aborted) throw options.signal.reason;
    if (deadline.signal.aborted) throw deadline.signal.reason;
    throw cause;
  } finally { clearTimeout(timer); if (changesAuthentication) authenticationChanges--; flushUnauthorized(); }
}
export const send = (path:string, data:unknown, method='POST') => api(path,{method,body:JSON.stringify(data)});
export const money = formatAmount;
export const price = formatPrice;
export const date = (value:unknown) => {const n=Number(value); return n?formatMarketTime(n<1e12?n:n/1000):'—'};
export function download(name:string,content:string,type='text/plain') {const a=document.createElement('a');a.href=URL.createObjectURL(new Blob([content],{type}));a.download=name;a.click();setTimeout(()=>URL.revokeObjectURL(a.href),1000);}
export const SYMBOLS=['BTCUSDT','ETHUSDT','SOLUSDT','BNBUSDT','XRPUSDT','DOGEUSDT','AVAXUSDT','LINKUSDT','SUIUSDT','TONUSDT'];
export { METHODS } from '../shared/analysis-method';
export const coin=(symbol:string) => splitMarketSymbol(symbol)?.base || symbol;
export const quoteCoin=(symbol:string) => splitMarketSymbol(symbol)?.quote || '未知报价币';
