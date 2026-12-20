import {replay172} from './replay172.ts';
import {investigate} from './agent.ts';
import {agentInput} from '../shared/agent.ts';
import {mountAgentReads} from './agent-bridge.ts';
import { coinkEnv } from '../shared/legacy-coink.ts';
import express, { type NextFunction, type Request, type Response } from 'express';
import { newSessionTitle } from '../shared/sessions.ts';
import { createHash, randomUUID } from 'node:crypto';
import { selectModelHistory } from './history-context.ts';
import { isIP } from 'node:net';
import ipaddr from 'ipaddr.js';
import { z, ZodError } from 'zod';
import { analyzeMarket, backtest, intervalSeconds, METHODS, normalizeMethod } from './engine.ts';
import { conditionalScenarios } from '../shared/analysis-scenarios.ts';
import { createAnalysisEvolution, analysisEvolutionIssue, analysisEvolutionMarkdown } from '../shared/analysis-evolution.ts';
import {createAnalysisAuthority,analysisAuthorityIssue,analysisAuthorityMarkdown} from '../shared/analysis-authority.ts';
import { regionChartIssue } from '../shared/region-geometry.ts';
import { smcChartIssue } from '../shared/smc-structure.ts';
import { getMarket, serverMarketDisabled, INTERVALS, SYMBOLS } from './market.ts';
import { isUsdtLedgerSymbol, marketRequestMatches, marketSymbolSchema } from '../shared/market-symbol.ts';
import { nextCandleTime } from '../shared/market-intervals.ts';
import type { OrderFlowProvider } from './order-flow.ts';
import { appPageContentSecurityPolicy, ORDER_FLOW_TERMINAL_PATH } from '../shared/order-flow-terminal.ts';
import productPackage from '../package.json' with { type: 'json' };
import { endpointUrl, modelAnalysis, modelTeaching, testModelConnection, ModelResponseError } from './model.ts';
import { resolveAnalysisRequest, requestScopeMarkdown, analysisRequestScopeSchema } from '../shared/analysis-request.ts';
import { finishAnalysisTasks, analysisTasksMarkdown, analysisTasksIssue } from '../shared/analysis-tasks.ts';
import { journalPnl, Store, PersistenceError, isStoreWriteBlocked } from './store.ts';
import { installWorkspaceHandlerLeases } from './workspace-handler-leases.ts';
import { ResearchRequestError, RuntimeError } from './runtime-error.ts';
import { hasUnresolvedMemoryConflicts, memoryConflictWarning } from '../shared/memory-conflicts.ts';
import { chartUndoBindingSchema, chartUndoCommandIssue, chartHistoryAction, isStudyAppend } from '../shared/chart-history.ts';
import { chartSourceMatches } from '../shared/chart.ts';
import { restoreLatestChartEdit } from './chart-history.ts';
import {correctSavedChart,correctionAgainstPlanSource} from './chart-correction.ts';
import {isChartCorrectionRequest,chartCorrectionIssue} from '../shared/chart-correction.ts';
import { alertSchema, resetAlertMonitoring } from './alerts.ts';
import { mountWire, type WireConfig } from './wire-routes.ts';
import { WireService } from './wire.ts';
import {chartSnapshotValues} from '../shared/chart-snapshot.ts';
import {dataMarket} from './data-market.ts';
import {workspaceId} from './workspace-context.ts';
import {mountInspection} from './study-bridge.ts';
import {studyRequest,validStudy,type MarketStudy} from '../shared/market-study.ts';
import {appendStudyNews,checkStudyData,chartKey,collectFacts,makeStudy,studyNews} from './study-facts.ts';
import {runStudy,studySummary,studyReport} from './study-review.ts';
import {checkBlocks} from './study-check.ts';
import {reserveResearchReportSlot} from './research-report.ts';
import {chosenRoute} from './model-routing.ts';
import {studyModels,supportsStudyEffort} from './study-models.ts';
import {outputIssue,researchNotice} from '../shared/research-output.ts';
import {schoolDrawingPlan} from './chart-schools.ts';
import { assertRequestAccess } from './request-access.ts';
import { buildAnalysisContext, contextMarkdown, mvpExchangeSnapshot } from './context.ts';
import { analysisIntent, declinesChartAnnotations, drawingFocusedRequest, requestedTradeDirection } from './intent.ts';
import { chartSelectionMarkdown, drawingReportMarkdown, userPriceReportMarkdown } from './chart-report.ts';
import { drawingSourceNotices } from '../shared/drawing-provenance.ts';
import { ChartRun, appendsStructures, chartSnapshotSchema, marketFromChart, referenceFromChart } from './chart-assistant.ts';
import { attachDeepRuntimeRoutes, createLocalRuntime } from './deep-runtime.ts';
import { attachResearchRoutes } from './research.ts';
import { attachMemoryRoutes } from './memory.ts';
import { attachMemoryCandidateRoutes } from './memory-candidates.ts';
import {attachJournalReviewRoutes} from './journal-review.ts';
import {ledgerImportIdentity} from '../shared/ledger-csv.ts';
import { attachSessionRoutes } from './sessions.ts';
import { instructionOptionsSchema, instructionScopeBoundary } from '../shared/instruction-scope.ts';
import { prepareScopedInstructions, assertScopedInstructionsCurrent, assertScopedChartContext } from './instruction-scope.ts';
import { attachLedgerRoutes, prepareLedgerDelete, syncEditedPosition, validateLedgerEdit } from './ledger.ts';
import { applyExecutionPreferences, executionPreferencesMarkdown } from './analysis-preferences.ts';
import { applyTradeRequest, tradePlanMarkdown } from './trade-plan.ts';
import { calculatePlan, samePlanNumber, planNumbersChanged } from '../shared/plan-calculation.ts';
import { availableAnalysisTrade } from '../shared/analysis-plan.ts';
import { analysisTradeIssue } from '../shared/plan-record.ts';
import {planChartEvidenceSchema} from '../shared/plan-evidence.ts';
import {planPolicyIssue,planPolicyReceiptSchema} from '../shared/plan-policy.ts';
import type {ResearchMemoryContext} from '../shared/memory.ts';
import { analysisMemoryOptions, memoryRequestOptions, savedMemoryScopeIssue } from '../shared/memory-scope.ts';
import { memoryEntryExpired } from '../shared/memory-lifecycle.ts';
import { confirmedAnalysisPresentation } from './analysis-presentation.ts';
import { assertModelDestination, modelCapabilityStatus } from './model-config.ts';
import { sameModelEndpoint } from '../shared/model-endpoint.ts';
import { hostedRuntimeSettings } from './hosted-model.ts';
import { isModelGovernanceError } from './model-governance.ts';
import { createDiagnostics } from './diagnostics.ts';
import { API_CONTRACT_VERSION } from '../shared/api-contract.ts';
import { attachResearchArchive } from './research-archive.ts';
import { displayLocales, validTimeZone } from '../shared/market-time.ts';
import { marketObservationMarkdown, requestedMarketIndicators, requestedIndicatorsMarkdown } from '../shared/market-observation.ts';
import { analysisSnapshotIssue } from '../shared/market-time.ts';
import { numberInput } from '../shared/number-input.ts';
import { ledgerImportFieldIssue } from '../shared/ledger.ts';
import { attachmentSchema, attachmentPrompt } from '../shared/attachment.ts';
import { createAttachmentReceipt, attachmentReceiptMarkdown } from '../shared/attachment-evidence.ts';
import { gannConfigSchema, resolveGannRequest } from '../shared/gann.ts';
import { requestedAnalysisMethod } from '../shared/analysis-method.ts';
import { requestedChartTarget } from '../shared/chart-request.ts';
import { chartEditConflict, isChartEditRequest, isChartExplanationRequest, chartExplanationConflict, chartPriceRequestIssue } from '../shared/chart-edit.ts';
import { FreeDrawingRequestError } from '../shared/free-drawing-request.ts';
import { missingChartSnapshotMessage, savedChartMarket } from '../shared/chart-snapshot.ts';
import type { ProductEdition, PublicEditionInfo } from './edition.ts';
import { mountLocalHistory } from './local-history.ts';
import { MAP_ROOT, MAP_ENTRY, MAP_TUNNEL, mapPolicy } from '../shared/liquidity-map.ts';
import { attachCommunityResearch, createCommunityResearchService } from './research-api.ts';
import { attachResearchMcp } from './research-mcp.ts';
import { researchOpenApi } from './research-openapi.ts';
import type { Alert, ChatMessage, JournalEntry, Plan, Position, Session, Settings } from '../shared/types.ts';

const now = () => Math.floor(Date.now() / 1000);
const symbol = marketSymbolSchema;
const ledgerSymbol = symbol.refine(isUsdtLedgerSymbol, '手工台账仅支持 USDT 报价；其他报价币请在行情研究中查看，不能作为 USDT 金额保存。');
const positive = z.number().finite().positive(), nonNegative = z.number().finite().nonnegative();
const positiveValue = numberInput(positive);
const positiveFinite = (value: number) => Number.isFinite(value) && value > 0;
const direction = z.enum(['long', 'short']);
const method = z.string().refine(x => METHODS.some(m => normalizeMethod(m) === normalizeMethod(x)), '不支持的分析流派').transform(x => METHODS.find(m => normalizeMethod(m) === normalizeMethod(x))!);
const planSchema = z.object({ symbol: ledgerSymbol, direction, entry: positiveValue, stopLoss: positiveValue, takeProfit: positiveValue, takeProfits: z.array(z.object({ price: positiveValue, allocation: numberInput(positive.max(1)) })).min(1).max(3).nullable().optional().transform(x => x ?? undefined), quantity: positiveValue, status: z.enum(['watching', 'active', 'completed', 'cancelled']).default('watching'), notes: z.string().max(10000).default(''), method: z.string().max(50).default('道氏理论'), roundTripCostBps: numberInput(nonNegative.max(200)).nullable().optional(), sourceRequestId:z.string().uuid().optional() })
  .refine(x => x.direction === 'long' ? x.stopLoss < x.entry && x.takeProfit > x.entry : x.stopLoss > x.entry && x.takeProfit < x.entry, '止损和止盈必须位于入场价的正确方向')
  .refine(x => !x.takeProfits || (Math.abs(x.takeProfits.reduce((sum, tp) => sum + tp.allocation, 0) - 1) < 0.000001 && x.takeProfits.every((tp, index, values) => x.direction === 'long' ? tp.price > x.entry && (!index || tp.price > values[index - 1].price) : tp.price < x.entry && (!index || tp.price < values[index - 1].price))), '最多三档止盈，分配比例之和必须为1，目标应按盈利距离递增排列')
  .refine(x => !x.takeProfits || samePlanNumber(x.takeProfit, (x.takeProfits[1] ?? x.takeProfits[0]).price), '多档计划的兼容止盈价必须等于目标2（仅一档时为目标1）')
  .refine(x => [x.entry * x.quantity, Math.abs(x.entry - x.stopLoss) * x.quantity, ...[x.takeProfit, ...(x.takeProfits?.map(tp => tp.price) ?? [])].flatMap(target => [Math.abs(target - x.entry) * x.quantity, Math.abs(target - x.entry) / Math.abs(x.entry - x.stopLoss)])].every(positiveFinite), '计划金额、风险或盈亏比超出可计算范围，请检查价格和数量');
const positionSchema = z.object({ symbol: ledgerSymbol, direction, entry: positiveValue, quantity: positiveValue, leverage: numberInput(positive.min(1).max(125)).default(1), entryFees: numberInput(nonNegative).default(0), openedAt: z.number().int().positive().nullable().optional().transform(value => value ?? undefined), notes: z.string().max(10000).default('') })
  .refine(x => x.openedAt === undefined || x.openedAt <= now() + 60, '开仓时间不能在未来')
  .refine(x => positiveFinite(x.entry * x.quantity) && positiveFinite(x.entry * x.quantity / x.leverage), '持仓金额超出可计算范围，请检查入场价和数量');
const journalSchema = z.object({ symbol: ledgerSymbol, direction, entry: positiveValue, exit: positiveValue, quantity: positiveValue, fees: numberInput(nonNegative).default(0), notes: z.string().max(10000).default(''), tags: z.array(z.string().max(50)).max(20).default([]), createdAt: z.number().int().positive().optional() })
  .refine(x => x.createdAt === undefined || x.createdAt <= now() + 60, '成交时间不能在未来')
  .refine(x => positiveFinite(x.entry * x.quantity) && positiveFinite(x.exit * x.quantity) && Object.values(journalPnl(x)).every(Number.isFinite), '交易金额或盈亏超出可计算范围，请检查价格、数量和费用');
const settingsSchema = z.object({ provider: z.enum(['local', 'openai-compatible']).optional(), baseUrl: z.string().max(2048).optional(), model: z.string().trim().max(200).optional(), apiKey: z.string().max(4096).optional(), clearApiKey: z.boolean().optional(), riskPercent: numberInput(positive.min(0.1).max(20)).optional(), accountBalance: numberInput(positive.min(1).max(1e12)).optional(), theme: z.enum(['light', 'dark']).optional() }).extend({budgetConfirmed:z.boolean().optional(), displayLocale: z.enum(displayLocales).optional(), timeZone: z.string().max(80).refine(value => value === 'auto' || validTimeZone(value), '时区无效').optional() });
const configurationRevision = z.number().int().nonnegative().max(Number.MAX_SAFE_INTEGER - 1);
const checkSettingsRevision = (store: Store, body: unknown) => {
  const expected = z.object({expectedRevision: configurationRevision}).parse(body).expectedRevision;
  if(expected !== (store.data.settings.revision ?? 0)) throw new RuntimeError(409, 'settings_changed', '设置已在其他窗口更新，未覆盖新配置。请保留草稿，重新打开后核对。');
  return expected;
};
const analyzeSchema = z.object({ symbol, interval: z.enum(INTERVALS).default('1h'), method, intent: z.enum(['general', 'strategy', 'position']).optional(), gann: gannConfigSchema.optional(), message: z.string().max(20000).default(''), sessionId: z.string().uuid().optional(), requestId: z.string().uuid().optional(), delivery: z.enum(['json', 'events']).default('json'), chartSnapshot: chartSnapshotSchema.optional(), context: z.unknown().optional(), attachment: attachmentSchema.optional(), memoryOptions: z.object({ personalDataMode: z.enum(['include', 'exclude-all']).default('include'), reconfirmHistoricalConstraints: z.boolean().default(false), notesEnabled: z.boolean().default(true), excludeEntryIds: z.array(z.string().uuid()).max(100).default([]) }).strict().optional() });

type DeploymentEnvironment = WireConfig & { COINK_HOST?: string; COINK_PUBLIC_ORIGIN?: string; COINK_TRUSTED_PROXIES?: string };

export function deploymentConfig(edition?: ProductEdition, environment: DeploymentEnvironment = process.env) {
  const commercial = edition?.id === 'commercial', host = coinkEnv(environment, 'COINK_HOST') ?? '127.0.0.1';
  const loopback = ['127.0.0.1', 'localhost', '::1'].includes(host);
  if (!loopback && (!commercial || !isIP(host))) throw new Error('COINK_HOST 无效；社区版仅支持本机绑定，商业版可显式绑定其他 IP。');
  let publicOrigin: string | undefined;
  const publicOriginSetting = coinkEnv(environment, 'COINK_PUBLIC_ORIGIN');
  if (publicOriginSetting !== undefined) {
    if (!commercial) throw new Error('COINK_PUBLIC_ORIGIN 仅适用于商业扩展。');
    try {
      const value = publicOriginSetting, url = new URL(value);
      if (!/^https:\/\/[^/?#]+\/?$/i.test(value) || /[\s\\@]/.test(value) || url.protocol !== 'https:' || url.username || url.password || url.pathname !== '/' || url.search || url.hash || !/^(?:[a-z0-9.-]+|\[[0-9a-f:]+\])$/i.test(url.hostname)) throw new Error();
      publicOrigin = url.origin;
    } catch { throw new Error('COINK_PUBLIC_ORIGIN 必须为 HTTPS origin，不能包含凭据、路径、查询参数或片段。'); }
  }
  const configuredProxies = coinkEnv(environment, 'COINK_TRUSTED_PROXIES')?.trim();
  const trustedProxies = configuredProxies ? configuredProxies.split(',').map(value => value.trim()) : [];
  if (trustedProxies.length) {
    if (!commercial || !publicOrigin) throw new Error('COINK_TRUSTED_PROXIES 仅用于已设置 HTTPS COINK_PUBLIC_ORIGIN 的网站版。');
    try {
      if (trustedProxies.length > 32) throw new Error();
      for (const value of trustedProxies) {
        const [address, prefix, extra] = value.split('/'), family = isIP(address);
        if (!family || address.includes('%') || extra !== undefined || prefix !== undefined && !/^\d{1,3}$/.test(prefix)) throw new Error();
        const bits = prefix === undefined ? family === 4 ? 32 : 128 : Number(prefix);
        if (bits < 1 || bits > (family === 4 ? 32 : 128)) throw new Error();
        const parsed = ipaddr.parse(address);
        if (parsed.kind() === 'ipv6' && (parsed as ipaddr.IPv6).isIPv4MappedAddress() && bits <= 96) throw new Error();
      }
    } catch { throw new Error('COINK_TRUSTED_PROXIES 必须为逗号分隔的代理 IP 或 CIDR，不能信任全部地址、主机名或代理跳数。'); }
  }
  return { host, publicOrigin, trustedProxies };
}

export function createApp(store = new Store(), _legacyExchangeDeps: unknown = {}, marketSnapshot = getMarket, edition?: ProductEdition, deploymentEnvironment: DeploymentEnvironment = process.env, orderFlowSnapshot?: OrderFlowProvider, _legacyCollector?: unknown, mountRuntimeRoutes?: (app: express.Application) => void, _legacyMarketStreamOptions?: unknown) {
  const app = express();
  installWorkspaceHandlerLeases(app);
  const diagnostics = createDiagnostics();
  const analysisRuns = new Set<string>();
  const streams=new Map<string,ReturnType<typeof replay172>>();
  const analysisRequests = new Set<string>();
  const deployment = deploymentConfig(edition, deploymentEnvironment), publicOrigin = deployment.publicOrigin ? new URL(deployment.publicOrigin) : undefined;
  app.disable('x-powered-by');
  app.set('trust proxy', deployment.trustedProxies.length ? deployment.trustedProxies : false);
  app.use('/api', diagnostics.middleware);
  app.get('/api/health/live', (_req, res) => res.json({ ok: true, apiContract: API_CONTRACT_VERSION, time: now(), checks: ['http-handler'], externalCalls: 0 }));
  app.use((req, res, next) => {
    const map = req.path.startsWith(MAP_ROOT + '/');
    const terminal = req.path === ORDER_FLOW_TERMINAL_PATH || req.path === MAP_ENTRY;
    res.set({ 'X-Content-Type-Options': 'nosniff', 'X-Frame-Options': terminal ? 'SAMEORIGIN' : 'DENY', 'Referrer-Policy': terminal ? 'no-referrer' : 'strict-origin-when-cross-origin', 'Permissions-Policy': 'geolocation=(), camera=()' });
    if (process.env.NODE_ENV === 'production' || coinkEnv(process.env, 'COINK_RUNTIME_PRODUCTION') === '1' || process.argv.includes('--production')) {
      const localFrame = !edition && !publicOrigin && !terminal ? MAP_TUNNEL : '';
      res.setHeader('Content-Security-Policy', map ? mapPolicy : appPageContentSecurityPolicy(terminal,!!deploymentEnvironment.COINK_TURNSTILE_SITE_KEY,localFrame));
      if (publicOrigin) res.setHeader('Strict-Transport-Security', 'max-age=31536000');
    }
    next();
  });
  app.use('/api', (req, res, next) => {
    const authority = req.get('host');
    let expectedOrigin: string | undefined;
    try {
      if (!authority || !/^(?:[a-z0-9.-]+|\[[0-9a-f:]+\])(?::\d{1,5})?$/i.test(authority)) throw new Error();
      if (publicOrigin && new URL(`${publicOrigin.protocol}//${authority}`).host === publicOrigin.host) expectedOrigin = publicOrigin.origin;
      else if (edition?.allowOrigin?.(authority, publicOrigin?.origin)) expectedOrigin = 'https://' + authority;
      else if (/^(?:127\.0\.0\.1|localhost|\[::1\])(?::\d{1,5})?$/i.test(authority)) expectedOrigin = new URL(`${req.protocol}://${authority}`).origin;
    } catch { /* Malformed authorities are rejected with unknown hosts below. */ }
    if (!expectedOrigin) { res.status(403).json({ error: '不允许访问此 Host' }); return; }
    const origin = req.get('origin');
    if (origin !== undefined) { try { if (new URL(origin).origin !== origin || origin !== expectedOrigin) { res.status(403).json({ error: '不允许跨站请求' }); return; } } catch { res.status(403).json({ error: 'Origin 无效' }); return; } }
    res.setHeader('Cache-Control', 'no-store');
    next();
  });
  const parseJson = express.json({ limit: '8mb' });
  app.use((req, res, next) => parseJson(req, res, (error?: unknown) => {
    if (!error) { next(); return; }
    // Classify body-parser failures at the parser boundary; an application or
    // upstream error carrying a status must still reach the normal error handler.
    const status = typeof error === 'object' && 'status' in error ? error.status : undefined;
    if (status === 413) { next(new RuntimeError(413, 'request_too_large', '请求内容过大，最大 8 MB')); return; }
    if (status === 415) { next(new RuntimeError(415, 'unsupported_request_encoding', '请求字符集或压缩编码不受支持，请使用 UTF-8 JSON 和受支持的压缩格式。')); return; }
    if (status === 400) { next(new RuntimeError(400, 'invalid_request_body', error instanceof SyntaxError ? 'JSON 格式无效' : '请求正文无法解析，请检查 JSON 格式或压缩内容。')); return; }
    next(error);
  }));
  const editionInfo: PublicEditionInfo = { edition: edition ? 'commercial' : 'community', product: 'Coink', accountRequired: Boolean(edition), accountEnabled: Boolean(edition) };
  app.locals.edition = editionInfo;
  app.get('/api/edition', (_req, res) => res.json(editionInfo));
  if (!edition) {
    // The local research API has no hosted identity or billing gate. Never
    // expose the selected model through a public/proxied community deployment.
    app.use('/api/v1', (req, res, next) => {
      if (publicOrigin || deployment.trustedProxies.length || req.get('forwarded') || req.get('x-forwarded-for') ||
          !['127.0.0.1', '::1', '::ffff:127.0.0.1'].includes(req.socket.remoteAddress ?? '')) {
        res.status(403).json({ code: 'loopback_required', error: '社区版研究接口仅支持本机直连。' });
        return;
      }
      next();
    });
    const publicResearch = createCommunityResearchService(marketSnapshot, () => store.data.settings, orderFlowSnapshot);
    attachCommunityResearch(app, publicResearch);
    app.get('/api/v1/openapi.json', (_request,response) => response.json(researchOpenApi('community')));
    attachResearchMcp(app, publicResearch, () => ({ allow() {} }));
  }
  if (edition?.gate) app.use('/api',edition.gate);
  const wire = new WireService(deploymentEnvironment.COINK_1MS_API_KEY);
  const mountEditor = mountWire(app,store.path,deploymentEnvironment,req=>edition ? edition.canEditNews?.(req)===true :
    !publicOrigin && !deployment.trustedProxies.length && ['127.0.0.1','::1','::ffff:127.0.0.1'].includes(req.socket.remoteAddress??'') &&
    !req.get('forwarded') && !req.get('x-forwarded-for'),wire);
  const attachMarket=dataMarket(app,store.path,req=>edition?edition.canEditNews?.(req)===true:
    !publicOrigin&&!deployment.trustedProxies.length&&['127.0.0.1','::1','::ffff:127.0.0.1'].includes(req.socket.remoteAddress??'')&&
    ['127.0.0.1','localhost','[::1]'].includes(req.hostname)&&!req.get('forwarded')&&!req.get('x-forwarded-for'),edition?req=>Boolean(workspaceId())&&(edition.allows?.(req,'payment')??true):undefined,edition?.allows,edition?.marketFilter,edition?.configureMarket);
  if (edition) Object.assign(app.locals, {marketAccess:attachMarket, wire, newsKey:deploymentEnvironment.COINK_1MS_API_KEY});
  edition?.mount(app, store);
  if (edition?.authenticate) app.use('/api', edition.authenticate);
  app.use('/api', (_req, _res, next) => { try { store.assertAvailable(); diagnostics.observe('storage', true); next(); } catch (error) { diagnostics.observe('storage', false, 'storage_unavailable'); throw error; } });
  app.get('/api/health', (_req, res) => res.json({ ok: true, version: edition?.version??productPackage.version, apiContract: API_CONTRACT_VERSION, time: now(), mode: coinkEnv(process.env, 'COINK_CLOUDFLARE') === '1' ? 'cloud-research' : 'local-research', executionEnabled: false,
    layers: { http: { status: 'available' }, authentication: { status: edition ? 'not-verified-by-this-probe' : 'local-only' },
      storage: { ...diagnostics.observation('storage'), validation: 'current-workspace-readability; not backup or recovery proof' },
      market: { status: 'unavailable', code: 'server_market_disabled', validation: 'browser-provided-chart-snapshots' },
      model: { ...modelCapabilityStatus(store.data.settings), validation: 'last versioned capability observation; health never calls a model' },
      email: { status: edition ? 'not-probed' : 'not-applicable' }, scheduler: diagnostics.observation('scheduler') }, externalCalls: 0 }));
  app.use(['/api/market', '/api/tickers', '/api/derivatives', '/api/order-flow', '/api/order-flow-terminal'], () => { throw serverMarketDisabled(); });
  if (!edition && !publicOrigin) mountLocalHistory(app);
  mountEditor();
  const visibleAlerts = (alerts: Alert[]) => marketSnapshot === getMarket ? alerts.map(alert => alert.enabled
    ? { ...alert, baseline: null, monitoringGap: true, lastError: '服务端行情已停用，价格预警暂停。' } : alert) : alerts;
  app.get('/api/bootstrap', (_req, res) => {
    const data = store.publicData();
    res.json({ ...data, alerts: visibleAlerts(data.alerts) });
  });
  // Preserve legacy stored credentials without exposing a private adapter path.
  app.use('/api/exchange', (_req, _res) => {
    throw new RuntimeError(403, 'mvp_private_exchange_disabled', '交易所私有账户未接入。请使用手工台账记录资产和交易。');
  });
  app.get('/api/settings', (_req, res) => res.json(store.publicSettings()));
  function mergedSettings(payload: z.infer<typeof settingsSchema>): Settings {
    const { clearApiKey, apiKey, ...fields } = payload;
    const previous = store.data.settings;
    const result = { ...previous, ...fields, apiKey: '' };
    if((payload.accountBalance!==undefined&&payload.accountBalance!==previous.accountBalance)||(payload.riskPercent!==undefined&&payload.riskPercent!==previous.riskPercent))result.budgetConfirmed=payload.budgetConfirmed===true;
    else if(payload.budgetConfirmed!==undefined)result.budgetConfirmed=payload.budgetConfirmed;
    if (result.baseUrl) result.baseUrl = endpointUrl(result.baseUrl);
    const destinationChanged = previous.baseUrl !== result.baseUrl && !sameModelEndpoint(previous.baseUrl, result.baseUrl);
    result.apiKey = clearApiKey ? '' : apiKey || (destinationChanged ? '' : previous.apiKey);
    if (result.provider !== 'local' && (!result.baseUrl || !result.model)) throw new Error('启用远程模型时必须配置模型地址和模型名称');
    if (result.provider !== 'local') assertModelDestination(result.baseUrl, Boolean(edition));
    return result;
  }
  app.put('/api/settings', (req, res) => { const revision = checkSettingsRevision(store, req.body), input = settingsSchema.parse(req.body); store.data.settings = {...mergedSettings(input), revision: revision + 1}; store.save(); res.json(store.publicSettings()); });
  app.post('/api/settings/test', async (req, res) => {
    checkSettingsRevision(store, req.body);
    const settings = mergedSettings(settingsSchema.parse(req.body));
    let connection;
    try { connection = await testModelConnection(settings); }
    catch (error) { checkSettingsRevision(store, req.body); if (isModelGovernanceError(error)) throw error; const message = error instanceof Error && /^模型/.test(error.message) ? error.message : '模型连接失败，请检查地址、模型名称、密钥和网络。'; res.status(502).json({ ok: false, error: message }); return; }
    checkSettingsRevision(store, req.body);
    res.json({ ok: true, model: settings.model, ...connection, message: '模型强制工具调用与工具结果回放已验证；设置尚未保存。网关报告的模型标识不能证明底层供应商或内部路由。' });
  });
  attachMarket.mount(()=>store.path);
  const freezeRead=mountAgentReads(app,()=>store.path);
  const agentEnabled=(req:express.Request)=>process.env.COINK_STUDY_ENABLED!=='0'&&process.env.COINK_AGENT_V4!=='0'&&(!edition||edition.allows?.(req,'agent')===true);
  const browserRead=mountInspection(app,()=>store.path);
  attachSessionRoutes(app, store);
  app.get('/api/study/models',(req,res)=>{
    const enabled=process.env.COINK_STUDY_ENABLED!=='0';
    res.set('Cache-Control','no-store');
    const route=enabled&&edition?chosenRoute():undefined;
    const personal=route?{mainModel:route.model,defaultEffort:route.effort}:{};
    let mainEffort=false;
    try{mainEffort=enabled&&supportsStudyEffort(edition?hostedRuntimeSettings(store.data.settings):store.data.settings);}catch{/* Hosted model paused. */}
    try{res.json({version:3,agentV4:agentEnabled(req),enabled,stream:true,mainEffort,...personal,models:enabled?studyModels():[]});}
    catch{res.json({version:3,agentV4:agentEnabled(req),enabled,stream:true,mainEffort,models:[],configurationError:true});}
  });
  const savedAnalysis = (requestId: string) => {
    for (const session of store.data.sessions) {
      const message = session.messages.find(message => message.role === 'assistant' && (message.analysis?.chart?.runId === requestId || message.teaching?.requestId === requestId || message.agent?.requestId===requestId || message.study?.requestId===requestId));
      if (message) return { requestId, sessionId: session.id, message, ...(message.analysis ? {analysis: message.analysis} : {}), ...(message.teaching ? {teaching: message.teaching} : {}) };
    }
  };
  app.post('/api/study/:requestId/recheck',(req,res)=>{
    assertRequestAccess();
    const id=z.string().uuid().parse(req.params.requestId),saved=savedAnalysis(id),s=saved?.message.study;
    if(!saved||!s||!validStudy(s,saved.sessionId,id)||!s.audit)throw new RuntimeError(404,'study_missing','研究轨迹不可用 / Trace unavailable');
    // Replay the exact evidence visible before each reply. Never fetch, regenerate or edit a saved answer.
    const checks=s.audit.turns.flatMap(turn=>{
      if(!turn.reply||!['repair','partial','answer'].includes(turn.state))return [];
      let raw;
      try{raw=JSON.parse(turn.reply.trim().replace(/^```(?:json)?\s*|\s*```$/gi,''));}catch{raw={};}
      const seen=new Set(s.lookups?.filter(q=>(q.round??0)<turn.round).flatMap(q=>q.refs));
      const visible=new Map(s.facts.filter(f=>seen.has(f.id)).map(f=>[f.id,f]));
      const {errors}=checkBlocks(raw&&typeof raw==='object'?raw:{},visible,s.language==='zh');
      return [{round:turn.round,errors}];
    });
    res.set('Cache-Control','no-store').json({requestId:id,checks});
  });
  app.post('/api/study/:requestId/report',(req,res)=>{
    assertRequestAccess();
    const id=z.string().uuid().parse(req.params.requestId),saved=savedAnalysis(id),study=saved?.message.study;
    if(!saved||!study||!validStudy(study,saved.sessionId,id))throw new RuntimeError(404,'study_missing','研究记录不可用 / Study unavailable');
    const prior=store.data.reports.find(r=>r.requestKey==='study:'+id);
    if(prior){res.json({id:prior.id,requestId:id});return;}
    const release=reserveResearchReportSlot(store);
    try{
      const report=studyReport(study);store.data.reports.unshift(report);store.save();
      res.status(201).json({id:report.id,requestId:id});
    }finally{release();}
  });
  const analysisReceipt = (requestId: string) => {
    const receipt = store.data.analysisRequests?.find(row => row.id === requestId);
    if (receipt?.status === 'running' && !analysisRequests.has(store.path + ':' + requestId)) {
      return { ...receipt, status: 'interrupted' as const, error: (receipt.operation === 'chart-undo' || receipt.operation === 'chart-redo') ? '本地图形撤销/重做期间服务中断或完整结果未保存；本轮没有调用模型或行情服务。请核对保存的图形版本，未自动重复操作。' : '服务在分析期间中断或完整结果未保存，原模型请求结果未知；未自动再次调用模型。请核对分析记录与模型用量后再决定是否新建分析。' };
    }
    return receipt;
  };
  app.post('/api/analysis-requests/:requestId/stop',(req,res)=>{const id=z.string().uuid().parse(req.params.requestId);const task=streams.get(store.path+':'+id);task?.abort();res.json({stopped:!!task})});
  app.get('/api/analysis-requests/:requestId', (req, res) => {
    const requestId = z.string().uuid().parse(req.params.requestId), result = savedAnalysis(requestId);
    if (result) { res.setHeader('Cache-Control','private,no-store');res.json({ status: 'saved', ...result }); return; }
    const receipt = analysisReceipt(requestId);
    const task=streams.get(store.path+':'+requestId);res.setHeader('Cache-Control','no-store');
    const checkpoint=receipt?.checkpoint;
    res.json({requestId,...(task&&req.query.after!==undefined?task.read(z.coerce.number().int().nonnegative().parse(req.query.after)):{}),...(checkpoint&&checkpoint.at>Date.now()-86400000?{draft:checkpoint.answer,canResume:!checkpoint.restricted}:{}),status: receipt?.status === 'completed' ? 'deleted' : receipt?.status ?? 'not_found', ...(receipt?.error ? { error: receipt.error } : {}), ...(receipt?.operation ? {operation:receipt.operation} : {}) });
  });
  app.get('/api/analysis-results/:requestId', (req, res) => {
    const requestId = z.string().uuid().parse(req.params.requestId);
    const result = savedAnalysis(requestId);
    if (result) { res.json(result); return; }
    res.status(404).json({ error: '未找到已保存的分析结果', code: 'analysis_result_missing' });
  });
  // Legacy 'local' settings mean disconnected. They never authorize a generated answer.
  function requireAnalysisModel(settings: Settings) {
    if(settings.provider==='local'||!settings.model.trim()||!settings.baseUrl.trim())
      throw new RuntimeError(409,'model_not_configured','请先在偏好与模型中连接模型 / Connect a model in Settings first.');
  }
  function modelFailure(error:unknown) {
    if(error instanceof RuntimeError||isModelGovernanceError(error))return error;
    return new RuntimeError(502,'model_incomplete', (error instanceof ModelResponseError?error.message:'模型未完成回答 / Model request failed')+'。未保存回答或图形，未自动重试。 / No answer or drawings saved. No automatic retry.');
  }
  function checkedText(content:string,zh=true){
    if(outputIssue(content))throw new RuntimeError(422,'research_output_invalid',zh?'回答含收益承诺或格式无效，未采用。':'Invalid format or promised returns. Answer rejected.');
    return content+'\n\n> '+researchNotice(zh);
  }
  app.post('/api/analyze', async (req, res) => {
    const agentStart=Date.now();const agent=req.body?.delivery==='agent-v4'?agentInput.parse(req.body.agent):undefined;
    if(agent){
      if(!agentEnabled(req))throw new RuntimeError(409,'agent_paused','研究引擎已暂停，请刷新 / Agent paused');
      if(!req.body.requestId||!req.body.message?.trim()||req.body.study||req.body.chartSnapshot||req.body.chartRunId||req.body.chartUndo||req.body.chartCorrection||req.body.attachment||req.body.context||req.body.instructionOptions||req.body.memoryOptions?.personalDataMode!=='exclude-all')throw new RuntimeError(400,'agent_scope','Invalid agent request');
      req.body.delivery='events';
    }
    // The v1 server rejects this delivery value instead of stripping study and billing an ordinary analysis.
    if(req.body?.delivery==='study-events'&&[2,3].includes(req.body.study?.version))req.body.delivery='events';
    const input = analyzeSchema.extend({ study:studyRequest.optional(),instructionOptions: instructionOptionsSchema.optional(), chartRunId: z.string().min(1).max(200).optional(), chartUndo: chartUndoBindingSchema.optional(),chartCorrection:chartUndoBindingSchema.optional() }).parse(req.body), existingSession = input.sessionId ? store.data.sessions.find(s => s.id === input.sessionId) : undefined;
    const desk=input.chartSnapshot?.desk;
    const study=input.study,studyOnly=!!agent||!!study&&!study.draw;
    if(study?.mode==='deep'||desk?.mode==='model')throw new RuntimeError(409,'multi_agent_pending','多智能体待开发，请使用单模型调查 / Multi-agent research is on hold. Use single-model research.');
    if(desk)throw new RuntimeError(409,'desk_retired','旧研判仅支持回看，请使用市场研究中的核对数据 / Legacy reviews are read-only. Use Evidence in Research.');
    const priorStudy=study&&(study.reuse||study.compare)?existingSession?.messages.find(m=>m.study?.requestId===(study.reuse??study.compare))?.study:undefined;
    const pinned=study?.chartRef,studyChart=pinned?existingSession?.messages.find(m=>m.analysis?.chart?.runId===pinned.runId)?.analysis?.chart:undefined;
    if(study){
      if(process.env.COINK_STUDY_ENABLED==='0')throw new RuntimeError(503,'study_paused','市场研究已暂停 / Research paused');
      if(!input.message.trim()||!input.requestId||input.chartRunId||input.chartUndo||input.chartCorrection||input.attachment||input.instructionOptions||input.context||input.memoryOptions?.personalDataMode!=='exclude-all'||input.intent&&input.intent!=='general'||study.draw&&(!input.chartSnapshot||study.mode!=='local')||studyOnly&&study.reuse&&input.chartSnapshot)
        throw new RuntimeError(400,'study_scope','仅使用公开行情和问题 / Public evidence only');
      if(study.reuse||study.compare){if(!priorStudy||!existingSession||!validStudy(priorStudy,existingSession.id)||priorStudy.symbol!==input.symbol||priorStudy.interval!==input.interval)throw new RuntimeError(409,'study_missing','原研究快照不可用 / Study unavailable');}
      if(study.receipt&&!attachMarket.receipt(study.receipt,store.path,req))throw new RuntimeError(409,'purchase_expired','数据解读凭证已过期 / Expired data');
      if(study.data){
        checkStudyData(study.data,input.symbol,Date.now(),input.chartSnapshot);
        if(input.interval!==(study.data.interval==='30m'?'1m':study.data.interval))throw new RuntimeError(409,'study_interval','周期不一致 / Interval mismatch');
        const snap=input.chartSnapshot;
        if(snap&&(!snap.market||snap.isDemo||chartKey(snap.market)!==study.data.market.id||snap.interval!==study.data.interval||Math.floor(study.data.observed/1000)!==snap.capturedAt))throw new RuntimeError(409,'study_source','图表和证据来源不一致 / Chart and study mismatch');
        if(pinned&&(!studyChart||studyChart.interval!==study.data.interval||studyChart.revision!==pinned.revision||studyChart.snapshotId!==pinned.snapshotId||!studyChart.snapshot.market||chartKey(studyChart.snapshot.market)!==study.data.market.id||pinned.object&&!studyChart.objects.some(o=>o.id===pinned.object&&!o.hidden)))throw new RuntimeError(409,'study_chart','原图已更改 / Original chart changed');
      }
    }
    const resolution = agent?undefined:resolveAnalysisRequest(studyOnly?'核对当前行情':input.message,{...input,marketType:input.chartSnapshot?.market?.type});
    if (resolution?.issue) { res.status(400).json({error:resolution.issue,code:resolution.code}); return; }
    const originalMessage=input.message,taskPlan=resolution?.taskPlan;
    if(!studyOnly)input.message=resolution?.normalizedMessage??input.message;
    const requestScope = analysisRequestScopeSchema.parse(agent?{schema:1,purpose:'market',method:input.method,symbol:input.symbol,interval:input.interval,noDrawing:true,horizons:[],notices:[]}:resolution?.scope);
    if (requestScope.purpose === 'teaching' && (input.chartRunId || input.chartUndo || input.attachment)) { res.status(400).json({error:'概念教学不读取原图或附件，请移除附件与原图操作后单独提问。',code:'teaching_material_unsupported'}); return; }
    const teachingOnly = requestScope.purpose === 'teaching';
    const historyAction = teachingOnly||studyOnly ? undefined : chartHistoryAction(input.message), undoing = Boolean(historyAction), undoIssue = teachingOnly||studyOnly ? undefined : chartUndoCommandIssue(input.message);
    if (undoIssue || input.chartUndo && !undoing) { res.status(400).json({error:undoIssue || '图形历史目标只能用于单独的AI撤销或重做指令。',code:'chart_undo_command_invalid'}); return; }
    if (undoing && (!input.sessionId || !input.chartRunId || !input.chartUndo)) { res.status(409).json({error:'请从本会话最近的已保存图形发起撤销/重做，核对图形版本与市场。',code:'chart_undo_target_required'}); return; }
    if (undoing && (input.attachment || input.chartSnapshot)) { res.status(400).json({error:'AI图形撤销/重做只使用已保存版本，请移除附件；无需上传或更新行情。',code:'chart_undo_command_invalid'}); return; }
    const requestedMethod = requestedAnalysisMethod(studyOnly?'':input.message, input.method);
    if (!teachingOnly && requestedMethod.issue) { res.status(400).json({ error: requestedMethod.issue, code: 'ambiguous_analysis_method' }); return; }
    input.method = (requestScope.purpose === 'teaching' ? input.method : requestedMethod.method) as typeof input.method;
    const target = requestScope;
    if (target.symbol !== input.symbol || target.interval !== input.interval) { res.status(400).json({ error: `提问要求 ${target.symbol} ${target.interval}，但当前请求为 ${input.symbol} ${input.interval}；请切换到对应图表后再提交。`, code: 'analysis_target_mismatch' }); return; }
    if (input.sessionId && !existingSession) { res.status(404).json({ error: '会话不存在，请创建新会话' }); return; }
    if (!agent && existingSession && existingSession.symbol.replace('/', '') !== input.symbol.replace('/', '')) { res.status(409).json({ error: '会话品种已变化，请新建分析' }); return; }
    if (input.chartSnapshot && (input.chartSnapshot.symbol !== input.symbol || input.chartSnapshot.interval !== input.interval)) { res.status(400).json({ error: '图表快照与分析目标不匹配' }); return; }
    const correcting=!teachingOnly&&!studyOnly&&isChartCorrectionRequest(input.message);
    if(correcting&&(!input.sessionId||!input.chartRunId||!input.chartCorrection)){res.status(409).json({error:'请先打开要纠错的原图，绑定图形版本和原快照后再发送。',code:'chart_correction_target_required'});return;}
    if(input.chartCorrection&&!correcting||correcting&&(input.chartUndo||input.chartSnapshot||input.attachment)){res.status(400).json({error:'原图纠错只核对已保存快照与版本，请移除附件、新行情和其他历史操作后单独发送。',code:'chart_correction_scope_invalid'});return;}
    const editing = !teachingOnly && !studyOnly && isChartEditRequest(input.message), explaining = !teachingOnly && !studyOnly && isChartExplanationRequest(input.message), usingSavedChart = editing || explaining, editConflict = teachingOnly||studyOnly ? undefined : chartEditConflict(input.message);
    if (!teachingOnly) {
      const previous = existingSession?.messages.findLast(row => row.analysis)?.analysis;
      const inherited = previous ? analysisMemoryOptions(previous) : null;
      if (!input.memoryOptions && previous && !inherited)
        throw new RuntimeError(409, 'memory_scope_review_required', '原分析没有可核对的个人资料选择。请明确核对本次范围再发送，未按默认允许资料处理。');
      input.memoryOptions = { ...memoryRequestOptions(input.memoryOptions ?? inherited ?? {}), reconfirmHistoricalConstraints: input.memoryOptions?.reconfirmHistoricalConstraints === true };
    }
    const excludePersonal = input.memoryOptions?.personalDataMode === 'exclude-all';
    const sessionId = existingSession?.id ?? randomUUID();
    // Task normalization may consume phrases such as “本次不做空”. Scope is
    // bound to the original message that will be saved, so later history cannot
    // reintroduce a temporary instruction after its normalized text is gone.
    const scopedInstructions = teachingOnly||studyOnly ? prepareScopedInstructions(undefined, sessionId, '', undefined, true)
      : prepareScopedInstructions(existingSession, sessionId, originalMessage, input.instructionOptions, excludePersonal);
    const runMemoryOptions = { ...input.memoryOptions, excludeScopedHistory: scopedInstructions.historyExcluded };
    let instructionAttempts = 0;
    let frozenMemory: ResearchMemoryContext | undefined;
    const instructionGuard = () => {
      if (existingSession && !store.data.sessions.includes(existingSession)) throw new RuntimeError(409, 'instruction_scope_changed', '会话在处理期间已删除，未继续投递或保存结果。此前模型处理与用量可能已发生，未自动重试。');
      assertScopedInstructionsCurrent(existingSession, scopedInstructions, instructionAttempts);
      if (frozenMemory?.selection.priority) {
        const current = app.locals.researchMemory?.(input.symbol, input.message, input.memoryOptions) as ResearchMemoryContext | undefined;
        if (current?.selection.sourceVersion !== frozenMemory.selection.sourceVersion)
          throw new RuntimeError(409, 'memory_context_changed', '个人资料在处理期间已改变，未继续投递或保存新结果。' + (instructionAttempts ? '此前模型处理和用量可能已经发生。' : '尚未向模型投递。') + '请重新核对资料后新建请求；原请求不会自动重发。');
        if (JSON.stringify(current?.selection.priority) !== JSON.stringify(frozenMemory.selection.priority))
          throw new RuntimeError(409, 'memory_priority_changed', '记忆替代决定或其有效状态在处理期间发生变化，未继续投递或保存新结果。' + (instructionAttempts ? '此前模型处理和用量可能已发生。' : '尚未向模型投递本轮资料。') + '请重新核对后发起新请求；旧快照保留。');
      }
      if (frozenMemory?.entries.some(entry => memoryEntryExpired(entry, Math.floor(Date.now() / 1000)))) {
        throw new RuntimeError(409, 'memory_context_expired', '本次选中的研究记忆已在处理期间到期，未继续投递或保存新结果。' + (instructionAttempts ? '此前模型请求已尝试发出，处理和用量可能已经发生。' : '尚未向模型投递这份记忆。') + '请重新发起分析以选择当前有效资料；原笔记与旧分析保留，没有自动重试。');
      }
      if (!agent && !teachingOnly && !usingSavedChart && !undoing && analysisIntent(input.message, input.intent) === 'strategy'
        && hasUnresolvedMemoryConflicts(app.locals.researchMemory?.(input.symbol, input.message, input.memoryOptions))) {
        throw new RuntimeError(409, 'memory_conflicts_unresolved', memoryConflictWarning + '本轮交易计划已停止，请核对后重新请求。');
      }
    };
    const beforeInstructionDispatch = () => { instructionGuard(); instructionAttempts++; scopedInstructions.delivery = { model: 'submitted', reason: '已尝试将冻结的补充说明随本轮模型请求提交；不代表模型采用，外部已发生的处理无法撤回。' }; };
    const requestedMemory = memoryRequestOptions(input.memoryOptions);
    const assertMemoryChart = (source: import('../shared/types.ts').Analysis) => {
      const current = app.locals.researchMemory?.(input.symbol, input.message, input.memoryOptions) as ResearchMemoryContext | undefined;
      const issue = current ? savedMemoryScopeIssue(source, current, requestedMemory) : '当前资料范围无法核对';
      if (issue) throw new RuntimeError(409, 'memory_saved_chart_scope', issue + '。本轮未调用模型或沿用旧图，请保留原结果并发起新的行情分析；也可明确恢复原范围后核对。');
    };
    if (!agent && !teachingOnly && !usingSavedChart && !undoing && analysisIntent(input.message, input.intent) === 'strategy'
      && hasUnresolvedMemoryConflicts(app.locals.researchMemory?.(input.symbol, input.message, input.memoryOptions))) {
      res.status(409).json({ error: memoryConflictWarning + '未计算交易计划、未调用模型。普通行情研究仍可继续。', code: 'memory_conflicts_unresolved' }); return;
    }
    if (!teachingOnly && !excludePersonal && !usingSavedChart && !undoing && analysisIntent(input.message, input.intent) === 'strategy'
      && selectModelHistory(existingSession?.messages ?? [], runMemoryOptions, app.locals.researchMemory?.(input.symbol, input.message, input.memoryOptions)).receipt.omittedCount > 0
      && !input.memoryOptions?.reconfirmHistoricalConstraints) {
      res.status(409).json({ error: '本轮有历史消息未投递，可能包含早先交易限制。未计算或生成个性化计划，也未调用模型。请在当前问题重申必要限制，并勾选“本次已重申历史交易限制”，或发起普通行情研究。', code: 'history_constraints_reconfirmation_required' }); return;
    }
    if (editConflict) { res.status(400).json({ error: editConflict, code: 'mixed_chart_edit' }); return; }
    const explanationConflict = teachingOnly||studyOnly ? undefined : chartExplanationConflict(input.message);
    if (explanationConflict) { res.status(400).json({ error: explanationConflict, code: 'mixed_chart_explanation' }); return; }
    const priceIssue = teachingOnly||studyOnly ? undefined : chartPriceRequestIssue(input.message);
    if (priceIssue) { res.status(400).json({ error: priceIssue, code: 'invalid_chart_price' }); return; }
    if (input.chartRunId && !usingSavedChart) { res.status(400).json({ error: '历史图形ID仅用于编辑或解释；新的行情分析请使用当前行情。', code: 'chart_edit_target_only' }); return; }
    const editIndex = usingSavedChart && existingSession ? existingSession.messages.findLastIndex(m => m.analysis?.chart?.symbol === input.symbol
      && m.analysis.chart.interval === input.interval && (!input.chartRunId || m.analysis.chart.runId === input.chartRunId)) : -1;
    const editSource = editIndex >= 0 ? existingSession!.messages[editIndex].analysis : undefined;
    if (editSource) assertMemoryChart(editSource);
    if (editSource) assertScopedChartContext(editSource, scopedInstructions);
    if(editSource?.chart && smcChartIssue(editSource.chart)) {
      res.status(409).json({error:'局部结构事件与原始行情不一致，未编辑或补造方向；请保留原记录并核对。',code:'chart_smc_evidence_inconsistent'});return;
    }
    if(editSource?.chart && regionChartIssue(editSource.chart,new Map(existingSession!.messages.flatMap(m=>m.analysis?.chart?[[m.analysis.chart.snapshotId,m.analysis.chart] as const]:[])))) {
      res.status(409).json({error:'区域依据与原始行情不一致，未编辑或从当前行情重建；请保留原记录并核对。',code:'chart_region_evidence_inconsistent'});return;
    }
    if (undoing && existingSession) {
      const latestScopedChart = existingSession.messages.findLast(row => Boolean(row.analysis?.chart))?.analysis;
      if (latestScopedChart) assertMemoryChart(latestScopedChart);
      if (latestScopedChart) assertScopedChartContext(latestScopedChart, scopedInstructions);
    }
    const editMarket = !undoing && editSource?.chart ? savedChartMarket(editSource.chart) : undefined;
    if (usingSavedChart) {
      if (!editSource?.chart) { res.status(input.chartRunId ? 404 : 409).json({ error: explaining ? '未找到要解释的分析图形；请先打开本会话对应品种和周期的分析图形。' : '未找到要编辑的分析图形；请先打开本会话对应品种和周期的分析图形。', code: 'chart_edit_target_missing' }); return; }
      if (!undoing && !editMarket) { res.status(409).json({ error: missingChartSnapshotMessage + ' 未使用实时行情替换原图。', code: 'chart_snapshot_unavailable' }); return; }
      const editMethod = requestedAnalysisMethod(input.message, editSource.method);
      if (editMethod.issue || editMethod.method !== editSource.method) { res.status(400).json({ error: '图形编辑与解释沿用原图流派；切换流派请另发一次新分析。', code: 'chart_edit_method_mismatch' }); return; }
      input.method = editSource.method as typeof input.method;
    }
    if(correcting){const chart=editSource!.chart!,binding=input.chartCorrection!;if(chart.revision!==binding.expectedRevision||chart.snapshotId!==binding.snapshotId||chart.snapshot.source!==binding.source||chart.snapshot.isDemo!==binding.isDemo||(chart.snapshot.market?.id??null)!==binding.marketId){res.status(409).json({error:'原图版本、快照或市场已改变，请重新打开并核对纠错目标。',code:'chart_correction_target_changed'});return;}}
    const runId = input.requestId ?? randomUUID(), runKey = store.path + ':' + (input.sessionId ?? runId), requestKey = store.path + ':' + runId;
    const priorRequest = analysisReceipt(runId);
    if (priorRequest || savedAnalysis(runId)) { res.status(409).json({ error: priorRequest?.error || '此请求已处理或正在处理，请先核对原结果；未重复执行分析。', code: 'analysis_request_used' }); return; }
    if (!studyOnly && !teachingOnly && !usingSavedChart && !undoing && !correcting && !input.chartSnapshot)
      throw new RuntimeError(400, 'chart_snapshot_required', '请等当前图表加载后重新发送。本轮分析需要提交图表快照。');
    // Reject unusable public snapshots before starting NDJSON or recording a possibly billed request.
    if (analysisRuns.has(runKey) || analysisRequests.has(requestKey)) { res.status(409).json({ error: '该会话或请求已在处理，请勿重复发送' }); return; }
    if (analysisRuns.size >= 8 || [...analysisRuns].filter(key => key.startsWith(store.path + ':')).length >= 2) { res.setHeader('Retry-After', '10'); res.status(429).json({ error: '当前分析任务较多，请等待已有任务完成后重试' }); return; }
    const prior=agent?.resume?analysisReceipt(agent.resume):undefined,cp=prior?.checkpoint;
    const questionHash=createHash('sha256').update(originalMessage).digest('hex');
    if(agent?.resume&&(!cp||cp.restricted||cp.questionHash!==questionHash||!prior||!['failed','interrupted'].includes(prior.status)||cp.at<Date.now()-86400000||cp.market!==agent.market||cp.tf!==agent.tf||cp.session!==input.sessionId||!agent.freeOnly||agent.receipt||agent.reuse||agent.compare))throw new RuntimeError(409,'checkpoint_changed','请核对原会话和市场 / Check session and market');
    analysisRuns.add(runKey);
    analysisRequests.add(requestKey);
    const controller = new AbortController(), signal = controller.signal;
    const point:import('../shared/types.ts').StudyCheckpoint={questionHash,restricted:!!agent?.receipt,at:Date.now(),seq:0,market:agent?.market??'',tf:agent?.tf??'',session:input.sessionId,answer:cp?.answer??'',evidence:cp?.evidence??[]};
    const task=agent&&edition?replay172(controller,point,()=>{assertRequestAccess();store.save()}):undefined;
    if(task){streams.set(requestKey,task);const lease=app.locals.researchLease as undefined|((p:Promise<void>)=>void);if(lease){const ended=new Promise<void>(resolve=>{controller.signal.addEventListener('abort',()=>resolve(),{once:true});res.once('finish',resolve);app.locals.researchEnds.set(requestKey,resolve)});lease(ended)}}
    const disconnect = () => { if(!task&&!res.writableEnded)controller.abort() };
    res.on('close', disconnect); req.on('aborted', disconnect);
    const emit=(type:string,payload:object)=>{if(input.delivery!=='events'||signal.aborted)return;const line=task?task.append(type,payload,runId):JSON.stringify({type,requestId:runId,...payload});if(line&&!res.destroyed&&!res.writableEnded)res.write(line+'\n')};
    if (input.delivery === 'events') { res.status(200).set({ 'Content-Type': 'application/x-ndjson; charset=utf-8', 'X-Accel-Buffering': 'no' }); res.flushHeaders(); }
    const heartbeat = input.delivery === 'events' ? setInterval(() => emit('heartbeat', {}), 10000) : undefined;
    heartbeat?.unref();
    const initialCount = existingSession?.messages.length ?? 0;
    const studyRevision=store.data.settings.revision;
    const checkResearch=()=>{
      signal.throwIfAborted();assertRequestAccess();
      if(studyRevision!==store.data.settings.revision||existingSession&&(!store.data.sessions.includes(existingSession)||existingSession.messages.length!==initialCount))throw new RuntimeError(409,'study_changed','会话或模型设置已变化 / Session or model changed');
    };
    const research=async(chart=studyChart,structures=chart?.structures):Promise<MarketStudy>=>{
      checkResearch();
      const request=study!;
      const settings:Settings=request.mode==='local'?{...store.data.settings,provider:'local'}:edition?hostedRuntimeSettings(store.data.settings):{...store.data.settings};
      if(request.mode!=='local'&&!request.preferences?.modelId)requireAnalysisModel(settings);
      emit('status',{stage:'study',text:request.language==='zh'?'核对行情与事件时间…':'Checking markets and event times…'});
      if(request.mode!=='agent'&&!chart&&input.chartSnapshot&&request.data&&!request.data.event){
        const source=marketFromChart(input.chartSnapshot,input.symbol,input.interval);
        if(source.candles.length>=51){
          const result=analyzeMarket(source,input.method,null,referenceFromChart(input.chartSnapshot),resolveGannRequest(input.gann,input.message));
          structures=schoolDrawingPlan(source,result,input.message,[]).structures;
        }
      }
      const news=request.data&&request.mode!=='agent'?await studyNews(request.data,wire):undefined;
      checkResearch();
      const result=makeStudy({request,sessionId,requestId:runId,symbol:input.symbol,interval:input.interval,question:originalMessage,news,chart,structures,previous:priorStudy});
      const snapshot=input.chartSnapshot,scanned=new Set<string>();
      await runStudy(result,request,settings,signal,checkResearch,text=>emit('status',{stage:'study',text}),undefined,false,
        request.stream&&input.delivery==='events'?delta=>emit('study-delta',{delta}):undefined,{
          purchasable:request.freeOnly===false&&!request.reuse&&!request.receipt?attachMarket.available(req):[],
          offerRoute:path=>attachMarket.offerRoute(req,path),
          paid:request.receipt?attachMarket.receipt(request.receipt,store.path,req):undefined,
          read:request.version===3&&input.delivery==='events'?(task,stop)=>browserRead(result,task,stop,challenge=>emit('study-read',{challenge})):undefined,
          around:wire.around.bind(wire),detail:wire.detail.bind(wire),
          loadSchool:request.data&&(snapshot||request.data.event)?(target,school)=>{
            if(scanned.has(school))return;
            scanned.add(school);checkResearch();
            const cap=target.event?target.to:target.observed;
            const history=()=>{
              const exchange=target.market.id.split(':')[0].replace(/spot$/,'');
              if(exchange!=='binance'&&exchange!=='bybit'&&exchange!=='okx')return;
              const candles=target.series.filter(b=>b[0]+60000<=cap).map(([at,open,high,low,close,volume])=>({time:at/1000,open,high,low,close,volume}));
              if(candles.length<51||candles.some((c,i)=>i&&c.time-candles[i-1].time!==60))return;
              const values=chartSnapshotValues(candles);if(!values)return;
              return {...values,symbol:target.symbol,interval:'1m' as const,candles,updatedAt:Math.floor(cap/1000),source:exchange as 'binance'|'okx'|'bybit',isDemo:false};
            };
            const source=target.event?history():marketFromChart(snapshot!,input.symbol,input.interval,Math.floor(cap/1000));if(!source)return;
            if(source.candles.length<51||school==='SMT背离'&&!snapshot?.reference)return;
            const analysis=analyzeMarket(source,school,null,school==='SMT背离'?referenceFromChart(snapshot!):undefined,school==='江恩理论'?resolveGannRequest(input.gann,''):undefined);
            const {structures}=schoolDrawingPlan(source,analysis,'',[]);
            const seen=new Set<string>();
            for(const item of structures.slice().sort((a,b)=>b.confirmedAt-a.confirmedAt)){
              if(item.confirmedAt*1000>cap)continue;
              for(const p of item.points){
                if(seen.size>=40||target.facts.length>=800)return;
                const from=p.time*1000,key=`${item.kind}:${from}:${p.price}`;
                if(seen.has(key)||from>target.observed||!Number.isSafeInteger(from)||from<=0||!Number.isFinite(p.price)||p.price<=0)continue;
                seen.add(key);
                const zh=target.language==='zh',confirmed=item.status==='confirmed';
                target.facts.push({id:`f${target.facts.length+1}`,market:target.market.id,group:'structure',metric:`school:${school}`,
                  label:`${school} · ${zh?item.label:item.kind}`.slice(0,200),value:`${confirmed?(zh?'已确认':'Confirmed'):(zh?'候选':'Candidate')} · ${p.price} ${target.market.quote}`,
                  tone:'flat',coverage:confirmed?'full':'partial',price:p.price,from,to:from+1});
              }
            }
          }:undefined,
          loadNews:request.data?async target=>{
            checkResearch();const fresh=await studyNews(request.data!,wire);checkResearch();
            appendStudyNews(target.facts,request.data!,target.language==='zh',fresh);
          }:undefined,
          history:request.reuse?[]:existingSession?.messages.flatMap(m=>m.study?[m.study]:[])??[]
        });
      checkResearch();
      if(!validStudy(result,sessionId,runId))throw new RuntimeError(500,'invalid_study','研究结果不完整 / Invalid study');
      return result;
    };
    try {
      // Keep a durable receipt before any async work or potentially billed model
      // call. Consume the original checkpoint in the same write as its successor.
      if(agent?.resume){const original=store.data.analysisRequests?.find(r=>r.id===agent.resume);if(original)delete original.checkpoint}
      for(const old of store.data.analysisRequests??[])if(old.checkpoint&&old.checkpoint.at<Date.now()-86400000)delete old.checkpoint;
      (store.data.analysisRequests ??= []).unshift({...(task?{checkpoint:point}:{}), id: runId, status: 'running', createdAt: now(), ...(undoing?{operation:historyAction === 'redo' ? 'chart-redo' as const : 'chart-undo' as const}:{}) });
      store.save();
      if(agent){
        checkResearch();
        const session:Session=existingSession??{id:sessionId,title:newSessionTitle(input.symbol,input.interval,'CoinK AI',originalMessage),symbol:input.symbol,interval:input.interval,method:input.method,createdAt:now(),updatedAt:now(),messages:[]};
        const settings=edition?hostedRuntimeSettings(store.data.settings):{...store.data.settings};
        if(!agent.preferences.modelId)requireAnalysisModel(settings);
        if(agent.receipt&&(agent.reuse||!attachMarket.receipt(agent.receipt,store.path,req)))throw new RuntimeError(409,'purchase_expired','数据解读凭证已过期 / Expired data');
        const result=await investigate({input:agent,question:originalMessage,resume:cp?{answer:cp.answer,evidence:cp.evidence,at:cp.at}:undefined,checkpoint:items=>{point.evidence=items},session:{...session,symbol:input.symbol,interval:input.interval,method:input.method},runId,settings,signal,guard:checkResearch,wire,
          localReview:!edition,directory:()=>attachMarket.directory(req,store.path),querySource:(id,params,signal)=>{point.restricted=true;point.evidence=[];point.answer='';return attachMarket.research(req,store.path,id,params,signal)},stepLimit:edition?.researchSteps?.(),paid:agent.receipt?()=>attachMarket.receipt(agent.receipt!,store.path,req):undefined,
          authorizeChart:source=>{if(!existingSession?.messages.some(m=>m.agent&&m.analysis===source)){assertMemoryChart(source);assertScopedChartContext(source,scopedInstructions)}},
          send:delta=>emit('study-delta',{delta}),progress:(text,tools)=>emit('status',{stage:'study',text,tools}),
          freeze:(range,stop)=>freezeRead({request:runId,market:agent.market,tf:agent.tf,observed:agent.observed!,range},input.symbol,agentStart,stop,challenge=>emit('agent-read',{challenge})),
          sources:s=>({offerRoute:path=>attachMarket.offerRoute(req,path),purchasable:agent.freeOnly?[]:attachMarket.available(req),read:(task,stop)=>browserRead(s,task,stop,challenge=>emit('study-read',{challenge}))})});
        checkResearch();
        try{edition?.researchStats?.(runId,result.agent)}catch{console.warn('Research metrics unavailable')}
        const message:ChatMessage={id:randomUUID(),role:'assistant',createdAt:now(),...result};
        if(existingSession&&!store.data.sessions.includes(existingSession))throw new RuntimeError(409,'session_deleted','会话已删除');
        if(input.symbol!==session.symbol)session.multiMarket=true;
        if(session.archived){session.archived=false;session.metadataRevision=(session.metadataRevision??0)+1}
        session.messages.push({id:randomUUID(),role:'user',content:originalMessage,createdAt:now()},message);session.updatedAt=now();
        if(!existingSession)store.data.sessions.unshift(session);
        const done=store.data.analysisRequests!.find(r=>r.id===runId)!;done.status='completed';delete done.checkpoint;if(prior)delete prior.checkpoint;store.save();
        emit('result',{requestId:runId,sessionId,message,analysis:message.analysis});res.end();return;
      }
      if(studyOnly){
        const resultStudy=await research();checkResearch();
        const message:ChatMessage={id:randomUUID(),role:'assistant',content:studySummary(resultStudy),createdAt:now(),study:resultStudy};
        // Market questions never install a new chart or move the saved drawing revision.
        const session:Session=existingSession??{id:sessionId,title:newSessionTitle(input.symbol,resultStudy.tf,'市场研究',originalMessage),symbol:input.symbol,interval:input.interval,method:input.method,createdAt:now(),updatedAt:now(),messages:[]};
        session.messages.push({id:randomUUID(),role:'user',content:originalMessage,createdAt:now()},message);session.updatedAt=now();
        if(!existingSession)store.data.sessions.unshift(session);
        store.data.analysisRequests!.find(r=>r.id===runId)!.status='completed';store.save();
        const result={requestId:runId,sessionId,message};
        if(input.delivery==='events'){emit('result',result);res.end();}else res.json(result);
        return;
      }
      if (requestScope.purpose === 'teaching') {
        emit('status', {stage:'teaching',text:'正在解释概念；不读取行情与个人资料，也不修改图形…'});
        const settings = edition ? hostedRuntimeSettings(store.data.settings) : {...store.data.settings};
        requireAnalysisModel(settings);
        const notice = '本轮没有读取行情、账户、持仓、个人记忆、历史对话或会话补充说明，没有生成交易参数或修改图形。';
        const content = await modelTeaching(settings,input.message,requestScope,signal).catch(error=>{
          signal.throwIfAborted();throw modelFailure(error);
        });
        signal.throwIfAborted();
        if (existingSession && (!store.data.sessions.includes(existingSession) || existingSession.messages.length !== initialCount)) throw new Error('会话在处理期间已删除或更新，本轮未保存');
        const teaching = {requestId:runId,scope:requestScope,mode:'model' as const,model:edition?'Coink AI':settings.model,notice};
        const message: ChatMessage = {id:randomUUID(),role:'assistant',content:requestScopeMarkdown(requestScope)+'\n\n'+checkedText(content)+'\n\n> '+notice,createdAt:now(),teaching};
        const session: Session = existingSession ?? {id:sessionId,title:newSessionTitle(input.symbol,input.interval,'概念教学',input.message),symbol:input.symbol,interval:input.interval,method:input.method,createdAt:now(),updatedAt:now(),messages:[]};
        session.messages.push({id:randomUUID(),role:'user',content:input.message,createdAt:now()},message); session.updatedAt=now();
        if(!existingSession)store.data.sessions.unshift(session);
        store.data.analysisRequests!.find(row=>row.id===runId)!.status='completed';
        emit('status',{stage:'save',text:'概念回复已生成，正在保存对话；尚未确认保存，本轮没有修改图形…'});
        store.save();
        const result={requestId:runId,sessionId:session.id,message,teaching};
        if(input.delivery==='events'){emit('result',result);res.end();}else res.json(result);
        return;
      }
      if (undoing) {
        signal.throwIfAborted();
        emit('status', {stage:'chart-history',text:'正在核对已保存版本与撤销/重做历史…'});
        const restored = restoreLatestChartEdit(existingSession!, runId, input.chartRunId!, input.chartUndo!, historyAction!);
        assertMemoryChart(restored.analysis);
        restored.analysis.memoryLineage = { schema: 'coink-memory-lineage-v1', sourceRunIds: [input.chartRunId!, restored.analysis.chart!.restoredFromRunId!] };
        delete restored.analysis.taskResults;
        delete restored.analysis.evidenceBalance;
        delete restored.analysis.evolution;
        assertScopedChartContext(restored.analysis, scopedInstructions); instructionGuard();
        restored.analysis.scopedInstructions = scopedInstructions;
        if (!store.data.sessions.includes(existingSession!) || existingSession!.messages.length !== initialCount) throw new RuntimeError(409,'chart_undo_target_changed','会话已更新，未覆盖新版本。');
        const user: ChatMessage = {id:randomUUID(),role:'user',content:input.message,createdAt:now(), ...(scopedInstructions.historyExcluded ? {contextBoundary:instructionScopeBoundary} : {})};
        const message: ChatMessage = {id:randomUUID(),role:'assistant',content:checkedText(restored.content),analysis:restored.analysis,createdAt:now(), ...(scopedInstructions.historyExcluded ? {contextBoundary:instructionScopeBoundary} : {})};
        signal.throwIfAborted();
        existingSession!.messages.push(user,message); existingSession!.updatedAt = now();
        existingSession!.method = restored.analysis.method; existingSession!.interval = restored.analysis.interval;
        store.data.analysisRequests!.find(row => row.id === runId)!.status = 'completed';
        emit('status',{stage:'save',text:'恢复结果已生成，正在保存对话与图形；尚未确认保存，图表显示需另行确认…'});
        store.save();
        emit('chart',{chart:restored.analysis.chart});
        const result = {requestId:runId,sessionId:existingSession!.id,message,analysis:restored.analysis};
        if (input.delivery === 'events') { emit('result',result); res.end(); } else res.json(result);
        return;
      }
      if(correcting){
        signal.throwIfAborted();instructionGuard();
        emit('status',{stage:'chart-correction',text:'正在按原快照重核锚点、文字、情景与计划前提；不调用模型…'});
        const result=correctSavedChart(editSource!,existingSession!,runId,input.message,store.data.plans);
        result.analysis.memoryLineage = { schema: 'coink-memory-lineage-v1', sourceRunIds: [editSource!.chart!.runId] };
        result.analysis.requestScope={...requestScope,purpose:'saved-chart',method:editSource!.method};
        result.analysis.scopedInstructions=scopedInstructions;
        const selection=result.analysis.context?.researchMemory?.selection;if(selection)selection.delivery={model:'not-sent',reason:'原图纠错仅重核冻结数据和原计划假设，未向模型投递资料。'};
        if(chartCorrectionIssue(result.analysis,editSource!))throw new RuntimeError(500,'invalid_chart_correction','纠错版本未通过保存前核对。');
        if(!store.data.sessions.includes(existingSession!)||existingSession!.messages.length!==initialCount)throw new RuntimeError(409,'chart_correction_target_changed','会话已更新，本轮纠错未覆盖新结果。');
        const at=now(),boundary=scopedInstructions.historyExcluded?{contextBoundary:instructionScopeBoundary}:{},user:ChatMessage={id:randomUUID(),role:'user',content:originalMessage,createdAt:at,...boundary},message:ChatMessage={id:randomUUID(),role:'assistant',content:requestScopeMarkdown(result.analysis.requestScope)+'\n\n'+result.content,createdAt:at,analysis:result.analysis,...boundary};
        message.content=checkedText(message.content);
        signal.throwIfAborted();existingSession!.messages.push(user,message);existingSession!.updatedAt=at;
        for(const plan of store.data.plans.filter(plan=>result.affectedPlanIds.includes(plan.id))){plan.researchReview={status:'needs-review',sourceRequestId:plan.analysisReference!.requestId,correctedRequestId:runId,at,reason:'该计划引用的原图锚点或分析依据已被纠正；原计划数值与实际台账保留，请核对新研究版本后另建计划。'};plan.revision=(plan.revision??0)+1;plan.updatedAt=at;}
        store.data.analysisRequests!.find(receipt=>receipt.id===runId)!.status='completed';
        emit('status',{stage:'save',text:'纠错核对已完成，正在保存新版本与来源复核提示；尚未确认保存…'});store.save();
        emit('chart',{chart:result.analysis.chart});const payload={requestId:runId,sessionId:existingSession!.id,message,analysis:result.analysis};
        if(input.delivery==='events'){emit('result',payload);res.end();}else res.json(payload);return;
      }
      emit('status', { stage: 'snapshot', text: editSource ? '正在读取所选图形的原始行情快照…' : '正在冻结本轮行情与图表上下文…' });
      const market = structuredClone(editMarket ?? marketFromChart(input.chartSnapshot!, input.symbol, input.interval));
      signal.throwIfAborted();
      if (!marketRequestMatches(market, input.symbol) || market.interval !== input.interval)
        throw new RuntimeError(503, 'inconsistent_market_snapshot', '主行情的交易对或周期与请求不一致；本轮未调用模型或保存分析。');
      input.symbol = market.symbol;
      if (existingSession && existingSession.symbol !== market.symbol) throw new RuntimeError(409, 'analysis_market_identity_changed', '会话与解析后的市场身份不一致，请新建分析；未调用模型。');
      if (!editSource && market.isDemo) throw new RuntimeError(503, 'demo_market_disabled', '演示行情入口已关闭，请取得真实公共行情后再分析。历史记录仍可查看。');
      if (!editSource) {
        const issue = analysisSnapshotIssue({ capturedAt: market.updatedAt, interval: market.interval, candles: market.candles });
        if (issue || market.quality?.status === 'stale' || market.quality?.status === 'unavailable') throw new RuntimeError(503, 'market_evidence_unavailable', issue || '行情已陈旧或不可用，本轮未调用模型。');
      }
      if (!editSource && normalizeMethod(input.method) === '订单流' && !market.orderFlow)
        market.orderFlow = { schema: 1, symbol: market.symbol, source: market.source, asOfMs: market.updatedAt * 1000, fetchedAtMs: Date.now(), status: 'unavailable', reason: '本次图表没有提交可用的主动成交样本，Delta/CVD 未知。' };
      const smt = !editSource && normalizeMethod(input.method) === 'SMT背离';
      const reference = smt ? referenceFromChart(input.chartSnapshot!) : undefined;
      signal.throwIfAborted();
      const intent = analysisIntent(input.message, input.intent);
      const focused = drawingFocusedRequest(input.message, intent);
      const currentMemory = app.locals.researchMemory?.(input.symbol, input.message, input.memoryOptions);
      frozenMemory = currentMemory;
      if (!editSource && intent === 'strategy' && hasUnresolvedMemoryConflicts(currentMemory)) throw new RuntimeError(409, 'memory_conflicts_unresolved', memoryConflictWarning + '未计算交易计划、未调用模型。');
      const presentation = confirmedAnalysisPresentation(currentMemory);
      const settings:Settings = edition && !editing ? hostedRuntimeSettings(store.data.settings) : { ...store.data.settings };
      if(!editing)requireAnalysisModel(settings);
      const analysis = editSource ? structuredClone(editSource) : analyzeMarket(market, input.method, excludePersonal ? null : settings, reference, resolveGannRequest(input.gann, input.message), requestedTradeDirection(input.message, intent));
      if(!editSource) analysis.requestedIndicators=requestedMarketIndicators(input.message,market);
      analysis.requestScope = {...requestScope,...(focused?{purpose:'drawing' as const}:{}),symbol:market.symbol,interval:market.interval,method:input.method};
      if(!editSource&&!excludePersonal&&!scopedInstructions.historyExcluded){
        const prior=existingSession?.messages.findLast(m=>m.analysis&&m.analysis.symbol===analysis.symbol&&m.analysis.interval===analysis.interval&&m.analysis.requestScope?.purpose!=='drawing'&&m.analysis.requestScope?.purpose!=='saved-chart'&&!m.analysis.chart?.editedFromRunId&&!m.analysis.chart?.explainedFromRunId&&!m.analysis.chart?.restoredFromRunId&&!m.analysis.chart?.undoneRunId)?.analysis;
        if(prior&&prior.method!==analysis.method){
          const notice=`本轮使用${analysis.method}对当前行情创建新的独立研究；原${prior.method}图形及定义保留，不将原对象改称${analysis.method}结构。两份快照的时点与来源分别记录，本轮不是同数据映射或同口径方向变化。`;
          analysis.requestScope.notices=[...analysis.requestScope.notices,notice];analysis.limitations.push(notice);
        }
      }
      if(editSource){delete analysis.taskResults;delete analysis.evidenceBalance;delete analysis.evolution;delete analysis.authority;delete analysis.attachmentReceipt;}
      if(taskPlan?.tasks.some(task=>task.kind==='risk')&&!taskPlan.tasks.some(task=>task.kind==='risk'&&!task.issue))delete analysis.trade;
      analysis.scenarios = conditionalScenarios(analysis.scenarios);
      if (smt && !reference) analysis.limitations.push('本次图表没有提交同交易所、同市场类型、同周期的同步参考快照，SMT 保持中性。');
      if (reference) analysis.limitations.push(`SMT 参考 ${reference.market!.unifiedSymbol} 来自本轮提交的图表快照，未经服务端核验。`);
      if (editSource) {
        analysis.intent = 'general';
        delete analysis.correction;
        delete analysis.modelProvider; delete analysis.modelFallback;
      } else {
        analysis.intent = intent;
        analysis.context = buildAnalysisContext(store.data, { ...market, ticker: { ...market.ticker, price: analysis.price } }, null, market.updatedAt, !excludePersonal);
        if (currentMemory) analysis.context.researchMemory = currentMemory;
        applyTradeRequest(analysis, input.message, excludePersonal ? null : settings);
        if (!excludePersonal) applyExecutionPreferences(analysis, settings);
        else analysis.limitations.push('本次未使用任何已保存个人资料，未计算个性化仓位、政策校验或持仓复盘。需要个性化计划时，请另次明确恢复个人资料；当前问题中提供的条件只供本轮研究，不自动保存。');
        if (market.warning) analysis.limitations.push(market.warning);
      }
      if (analysis.context) analysis.context.exchangeSnapshot = mvpExchangeSnapshot();
      if (analysis.context && currentMemory) analysis.context.researchMemory = currentMemory;
      analysis.historyContext = selectModelHistory(existingSession?.messages ?? [], runMemoryOptions, currentMemory).receipt;
      const memorySelection = analysis.context?.researchMemory?.selection;
      if (memorySelection) memorySelection.delivery = { model: 'not-sent', reason: editing ? '本轮仅执行图形编辑，未调用模型。' : '本轮尚未向模型投递。' };
      analysis.scopedInstructions = scopedInstructions;
      const session: Session = existingSession ?? { id: sessionId, title: newSessionTitle(input.symbol,input.interval,input.method,input.message), symbol: input.symbol, interval: input.interval, method: input.method, createdAt: now(), updatedAt: now(), messages: [] };
      emit('status', { stage: 'structure', text: '正在计算关键价位与可验证的绘图锚点…' });
      // Historical edits branch from the chart the user selected, never from a
      // later answer in the same session or a caller-supplied replacement series.
      const compatibleMessages = editSource ? session.messages.slice(0, editIndex + 1) : scopedInstructions.historyExcluded ? []
        : session.messages.filter(row => row.analysis && currentMemory && !savedMemoryScopeIssue(row.analysis, currentMemory, requestedMemory));
      const copiedSource = compatibleMessages.findLast(row => row.analysis?.chart?.symbol === market.symbol && row.analysis.chart.interval === market.interval && chartSourceMatches(row.analysis.chart, market))?.analysis?.chart;
      if(study?.draw&&appendsStructures(input.message)){
        const original=session.messages.findLast(row=>row.analysis?.chart)?.analysis;
        if(original?.chart){
          if(original.chart.runId!==copiedSource?.runId||pinned&&pinned.runId!==copiedSource.runId)
            throw new RuntimeError(409,'study_chart_scope','原图市场或资料范围不同，请在原图中补画。原图未修改。 / Return to the original chart to add drawings. The market or context differs.');
          assertScopedChartContext(original,scopedInstructions);
        }
      }
      analysis.memoryLineage = { schema: 'coink-memory-lineage-v1', sourceRunIds: copiedSource ? [copiedSource.runId] : [] };
      const chart = new ChartRun(market, analysis, { ...session, messages: compatibleMessages }, runId, input.message, input.chartSnapshot);
      if (editSource?.chart) {
        const source = editSource.chart;
        chart.state.snapshot = structuredClone(source.snapshot); chart.state.snapshotId = source.snapshotId;
        // ChartRun binds a provisional snapshot; saved edits restore the original
        // series and its scenario binding together, including visible range.
        if(editSource.scenarioContext) analysis.scenarioContext=structuredClone(editSource.scenarioContext);
        if (!chart.combiningEditsAndDrawing) { chart.state.structures = structuredClone(source.structures); chart.state.drawingMethod = structuredClone(source.drawingMethod); }
        chart.state.selectionReceipts = structuredClone(source.selectionReceipts);
        chart.state.revision = Math.max(source.revision, ...session.messages.flatMap(m => m.analysis?.chart?.symbol === input.symbol && m.analysis.chart.interval === input.interval ? [m.analysis.chart.revision] : [])) + 1;
        if (explaining) chart.state.explainedFromRunId = source.runId;
        else chart.state.editedFromRunId = source.runId;
        chart.state.notices = [explaining ? '本轮仅解释所选图形，沿用原始行情快照及流派；不修改图形，不代表最新行情分析。' : chart.combiningEditsAndDrawing ? '本轮在所选图形的原始行情快照上编辑并补画；沿用原流派，原分析记录保留，不代表最新行情分析。' : '本轮仅编辑所选图形，沿用原始行情快照及流派；原分析记录保留，不代表最新行情分析。'];
      }
      const originalChart = structuredClone(chart.state);
      chart.hasImageAttachment = Boolean(input.attachment?.dataUrl);
      if (input.attachment) analysis.attachmentReceipt = createAttachmentReceipt(input.attachment, analysis.symbol, analysis.interval);
      chart.prepareOperations();
      // Compound edits that also add structures still require a model response.
      if (editing) chart.editOnly = !chart.combiningEditsAndDrawing;
      analysis.chart = chart.state;
      if (declinesChartAnnotations(input.message)) { analysis.drawings = []; analysis.chartPatterns = []; }
      const combinedFlow=study?.draw?collectFacts(study.data!,study.language).filter(f=>['flow','book','derivatives'].includes(f.group)&&f.coverage!=='missing').slice(0,150):undefined;
      const chartEvent = () => emit('chart', { chart: chart.state });
      let content:string;
      if (chart.editOnly) {
        content = chart.summary();
      } else {
        if (editing && edition) Object.assign(settings,hostedRuntimeSettings(store.data.settings));
        requireAnalysisModel(settings);
        emit('status', { stage: 'model', text: chart.handledLocally ? '图形操作已准备，正在解释依据…' : '正在由模型选择结构并准备画线…' });
        try {
          instructionGuard();
          content = await modelAnalysis(settings, analysis, input.message, combinedFlow?[]:session.messages, input.attachment, chart, signal, chartEvent, presentation, runMemoryOptions, beforeInstructionDispatch, instructionGuard,combinedFlow);
          if (analysis.historyContext) analysis.historyContext.delivery = 'submitted';
          if (memorySelection) memorySelection.delivery = { model: 'submitted', reason: '模型已响应，本份记忆包含在该请求的只读上下文中；不代表逐条采用。' };
          if (analysis.attachmentReceipt) { analysis.attachmentReceipt.delivery = 'submitted'; analysis.attachmentReceipt.reason = '附件原文或原图随本轮请求提交；模型已响应，逐条采用与视觉识别正确性未核验。'; }
          analysis.modelProvider = edition ? 'Coink AI' : settings.model;
          content += explaining || focused ? '\n\n' + drawingReportMarkdown(chart.state, input.message, false, explaining ? 'explanation' : 'prepared') + '\n\n模型：' + (edition ? 'Coink AI' : settings.model) + '。'
            : (analysis.intent === 'strategy' ? '\n\n' + tradePlanMarkdown(analysis) + '\n\n' + executionPreferencesMarkdown(analysis) : '') + (analysis.context ? '\n\n' + contextMarkdown(analysis.context) : '') + '\n\n---\n计算依据：' + analysis.dataSource + (analysis.isDemo ? ' 演示数据' : ' 图表行情快照') + '；情景为条件观察，不提供发生概率。模型：' + (edition ? 'Coink AI' : settings.model) + '。';
        } catch (error) {
          signal.throwIfAborted();
          chart.state = originalChart; analysis.chart = originalChart; chartEvent();
          throw modelFailure(error);
        }
      }
      analysis.chart = chart.state;
      if (!explaining) {
        const userPrices = userPriceReportMarkdown(chart.state);
        if (userPrices) content += '\n\n' + userPrices;
      }
      if (!chart.editOnly && !focused && !explaining) {
        const selection = chartSelectionMarkdown(chart.state);
        if (selection) content += '\n\n' + selection;
      }
      const chartNotices = [...new Set([...chart.state.notices, ...drawingSourceNotices(chart.state)])];
      if (chartNotices.length && !chart.editOnly && !focused && !explaining) content += '\n\n### 图表说明\n' + chartNotices.join('\n\n');
      if (analysis.attachmentReceipt) {
        if (chart.editOnly) analysis.attachmentReceipt.reason = '本轮图形编辑未调用模型，未解析附件；附件已随对话保存。';
        analysis.limitations.push(analysis.attachmentReceipt.reason);
        content += '\n\n' + attachmentReceiptMarkdown(analysis.attachmentReceipt);
      }
      signal.throwIfAborted();
      instructionGuard();
      if (existingSession && (!store.data.sessions.includes(existingSession) || existingSession.messages.length !== initialCount)) throw new Error('会话在处理期间已删除或更新，本轮未保存');
      if(analysisTradeIssue(analysis)) throw new RuntimeError(500,'invalid_plan_calculation','计划计算记录未通过一致性检查，本轮未保存。');
      if(analysis.modelProvider) {
        if(analysis.observation) content += '\n\n'+marketObservationMarkdown(analysis.observation);
        if(analysis.requestedIndicators?.length) content+='\n\n'+requestedIndicatorsMarkdown(analysis.requestedIndicators);
      }
      if(taskPlan){
        signal.throwIfAborted();instructionGuard();
        if(existingSession&&(!store.data.sessions.includes(existingSession)||existingSession.messages.length!==initialCount))throw new Error('会话在子任务处理期间已删除或更新，本轮未保存');
        analysis.taskResults=finishAnalysisTasks(taskPlan,analysis);
        if(analysisTasksIssue(analysis))throw new RuntimeError(500,'invalid_task_results','子任务结果未通过一致性核对，本轮未保存。');
        content=analysisTasksMarkdown(analysis.taskResults)+'\n\n'+content;
      }
      if(!chart.editOnly&&!focused&&!explaining){
        analysis.evolution=createAnalysisEvolution(analysis,session.messages,!scopedInstructions.historyExcluded&&!excludePersonal&&analysis.historyContext?.scope==='recent-history');
        if(analysisEvolutionIssue(analysis,session.messages))throw new RuntimeError(500,'invalid_analysis_evolution','分析变化记录未通过一致性检查，本轮未保存。');
        content=analysisEvolutionMarkdown(analysis.evolution)+'\n\n'+content;
        analysis.authority=createAnalysisAuthority(analysis);
        if(analysisAuthorityIssue(analysis))throw new RuntimeError(500,'invalid_analysis_authority','行情与个人资料来源未通过一致性检查，本轮未保存。');
        content=analysisAuthorityMarkdown(analysis)+'\n\n'+content;
      }
      content = requestScopeMarkdown(analysis.requestScope) + '\n\n' + content;
      if(analysis.context?.account?.riskSelection?.settingsConfirmed!==true&&analysis.context?.account){
        const warning='参考预算尚未由你明确确认；以下金额与数量只是基于工作区假设的研究测算，不是你的实际资产或个性化仓位建议。请在“偏好与模型”核对预算和默认风险比例。';
        content='> '+warning+'\n\n'+content;analysis.limitations.push(warning);
      }
      const user: ChatMessage = { id: randomUUID(), role: 'user', content: originalMessage || (input.attachment ? attachmentPrompt : '使用' + input.method + '分析 ' + input.symbol + ' ' + input.interval), createdAt: now(), ...(input.attachment ? {attachment: input.attachment} : {}), ...(scopedInstructions.historyExcluded ? {contextBoundary:instructionScopeBoundary} : {}) };
      const message: ChatMessage = { id: randomUUID(), role: 'assistant', content:checkedText(content), createdAt: now(), analysis, ...(scopedInstructions.historyExcluded ? {contextBoundary:instructionScopeBoundary} : {}) };
      if(study?.draw){
        if(copiedSource&&appendsStructures(input.message)){
          const next={...chart.state,researchAppendFrom:copiedSource.runId};
          if(isStudyAppend(copiedSource,next))chart.state.researchAppendFrom=copiedSource.runId;
          else if(chart.state.changes.length)throw new RuntimeError(409,'study_append','无法确认仅新增图形，原图未修改。 / Could not verify an append-only operation.');
        }
        message.study=await research(chart.state);instructionGuard();checkResearch();
      }
      session.messages.push(user, message); session.method = input.method; session.interval = input.interval; session.updatedAt = now(); if (!existingSession) store.data.sessions.unshift(session);
      store.data.analysisRequests!.find(row => row.id === runId)!.status = 'completed';
      emit('status',{stage:'save',text:'结果已生成，正在保存对话与图形；尚未确认保存，图表显示需另行确认…'});
      store.save();
      const result = { requestId: runId, sessionId: session.id, message, analysis };
      if (input.delivery === 'events') { emit('result', result); res.end(); } else res.json(result);
    } catch (error) {
      if (!isStoreWriteBlocked(error)) {
        const receipt = store.data.analysisRequests?.find(row => row.id === runId);
        if (receipt?.status === 'running') {
          receipt.status = signal.aborted ? 'interrupted' : 'failed';
          receipt.error = error instanceof FreeDrawingRequestError ? error.message + ' 本轮未调用模型，未保存部分图形。' : correcting ? '本地原图纠错未完成；未调用模型或行情服务，请核对原保存结果后再决定是否重试。' : undoing ? '本地图形撤销/重做未完成；本轮没有调用模型或行情服务。请核对保存的图形版本，未自动重复操作。' : error instanceof RuntimeError && error.code === 'inconsistent_market_snapshot' ? error.message : signal.aborted ? '分析连接已停止或中断，未保存完整结果；模型可能已处理请求，未自动重试。请核对分析记录与模型用量后再决定是否新建分析。' : '本次分析未完成，未保存完整结果；模型可能已处理请求，未自动重试。请核对分析记录与模型用量后再决定是否新建分析。';
          try { store.save(); } catch (saveError) { error = saveError; }
        }
      }
      if (!signal.aborted && !res.destroyed) {
        const message = error instanceof Error ? error.message : '分析未完成';
        const code = error instanceof FreeDrawingRequestError ? {code:error.code} : error instanceof RuntimeError ? { code: error.code, ...(error.retryAfterSeconds ? { retryAfterSeconds: error.retryAfterSeconds } : {}) } : {};
        if (error instanceof RuntimeError && error.retryAfterSeconds && !res.headersSent) res.setHeader('Retry-After', String(error.retryAfterSeconds));
        if (input.delivery === 'events') { emit('error', { error: message, ...code, diagnosticId: res.locals.diagnosticId }); res.end(); } else res.status(error instanceof PersistenceError ? 503 : error instanceof RuntimeError ? error.status : 400).json({ error: message, ...code });
      }
    } finally { if (heartbeat) clearInterval(heartbeat); app.locals.researchEnds?.get(requestKey)?.();app.locals.researchEnds?.delete(requestKey);streams.delete(requestKey);analysisRuns.delete(runKey); analysisRequests.delete(requestKey); res.off('close', disconnect); req.off('aborted', disconnect); }
  });
  type Collection = 'plans' | 'alerts' | 'positions' | 'journal';
  attachLedgerRoutes(app, store);
  const schemas = { plans: planSchema, alerts: alertSchema, positions: positionSchema, journal: journalSchema };
  const makeItem = (collection: Collection, body: unknown, existing?: Plan | Alert | Position | JournalEntry) => {
    const merged = existing ? { ...existing, ...(body as Record<string, unknown>) } : body;
    if(collection==='alerts'&&existing){
      const next=merged as Record<string,unknown>,prior=existing as Alert;
      if(next.symbol!==prior.symbol||next.source!==prior.source)delete next.market;
    }
    const input = schemas[collection].parse(merged), time = now();
    const metadata = { id: existing?.id ?? randomUUID(), createdAt: existing?.createdAt ?? ('createdAt' in input ? input.createdAt : undefined) ?? time, updatedAt: time };
    const recordRevision = existing && 'revision' in existing ? existing.revision ?? 0 : 0;
    if (collection === 'journal') return { ...input, ...metadata, revision: recordRevision + 1, settlement: (existing as JournalEntry | undefined)?.settlement,review:(existing as JournalEntry|undefined)?.review, ...journalPnl(input as z.infer<typeof journalSchema>) } as JournalEntry;
    if (collection === 'alerts') {
      const prior = existing as Alert | undefined, enabled = (input as z.infer<typeof alertSchema>).enabled;
      if (enabled && marketSnapshot === getMarket) throw new RuntimeError(503, 'server_market_disabled', '服务端行情已停用。可将此预警保存为已暂停。');
      const reenabled = enabled && prior && !prior.enabled;
      const alert = { ...input, ...metadata, revision: recordRevision + 1, baseline: null, triggeredAt: reenabled ? null : prior?.triggeredAt ?? null, lastTrigger: prior?.lastTrigger } as Alert;
      resetAlertMonitoring(alert, time, prior ? reenabled ? '重新启用' : '配置更新' : '新建预警');
      return alert;
    }
    if (collection === 'positions') { const prior = existing as Position | undefined; return { ...input, ...metadata, revision: recordRevision + 1, remainingEntryFees: prior?.remainingEntryFees ?? (input as z.infer<typeof positionSchema>).entryFees, planId: prior?.planId, planSnapshot: prior?.planSnapshot } as Position; }
    const values = input as z.infer<typeof planSchema>, previous = existing as Plan | undefined;
    if (!previous && values.status !== 'watching') throw new RuntimeError(400,'plan_initial_status','新计划先保存为观察中；实际开仓与平仓请通过手工台账记录。');
    if (previous && !previous.execution && values.status !== previous.status && ['active','completed'].includes(values.status)) throw new RuntimeError(409,'plan_status_requires_ledger','执行与完成状态由关联开仓、平仓记录产生；不能只修改计划状态冒充成交。');
    let analysisReference = previous?.analysisReference;
    if (values.sourceRequestId && (!previous || values.sourceRequestId !== previous.analysisReference?.requestId)) {
      if (previous) throw new RuntimeError(409,'plan_source_locked','已保存计划的原分析引用不能替换；请新建另一份研究计划。');
      const source = store.data.sessions.flatMap(session=>session.messages).find(message=>message.role==='assistant'&&message.analysis?.chart?.runId===values.sourceRequestId)?.analysis;
      const original = source && availableAnalysisTrade(source);
      if (!source || !original || source.symbol!==values.symbol || source.method!==values.method) throw new RuntimeError(409,'plan_source_unavailable','原分析已删除或与计划不符，请保留草稿并重新核对。');
      if(correctionAgainstPlanSource(source,store.data.sessions))throw new RuntimeError(409,'plan_source_corrected','该来源的原图锚点已被纠正，不能继续采用旧依据；请打开新纠错版本核对并另建计划。');
      if (source.policyEvaluation?.status==='not_recommended') throw new RuntimeError(409,'plan_source_blocked','原分析未满足已保存规则，不能据此采用计划。请调整条件并重新分析。');
      const chartEvidence=planChartEvidenceSchema.safeParse(source.chart);
      if(!chartEvidence.success)throw new RuntimeError(409,'plan_source_snapshot_unavailable','原分析缺少可复现的冻结K线副本，不能补造来源；请保留草稿并重新分析。');
      analysisReference = {requestId:values.sourceRequestId,method:source.method,bias:source.bias,original:structuredClone(original),adjusted:false,chart:structuredClone(source.chart!),...(source.observation?{observation:structuredClone(source.observation)}:{})};
      if (values.status!=='watching') throw new RuntimeError(400,'plan_source_status','分析生成的计划应先保存为观察中，不能自动确认入场。');
    }
    if(previous?.researchReview&&values.status!=='cancelled'&&(!['watching','active'].includes(previous.status)||planNumbersChanged(values,previous)))throw new RuntimeError(409,'plan_source_corrected','原计划来源已纠正，请核对新研究后另建计划；原计划可保留、取消或修改笔记。');
    if (analysisReference && (values.symbol!==previous?.symbol && previous || values.method!==analysisReference.method)) throw new RuntimeError(409,'plan_source_identity','原分析的交易对与方法必须保留；请另建手动计划。');
    const roundTripCostBps = values.roundTripCostBps !== undefined ? values.roundTripCostBps : (previous ? previous.roundTripCostBps : analysisReference?.original.roundTripCostBps) ?? null;
    const calculation = calculatePlan({...values,roundTripCostBps});
    if (!calculation) throw new RuntimeError(400,'invalid_plan_calculation','计划的数值或分配无法有效计算。');
    let policyReceipt=previous?.policyReceipt;
    const requiresGate=!previous||planNumbersChanged({...values,roundTripCostBps},previous)
      ||values.status!==previous.status&&['watching','active'].includes(values.status);
    if(requiresGate){
      const memory=app.locals.researchMemory?.(values.symbol,'',{notesEnabled:false}) as ResearchMemoryContext|undefined;
      const policy=memory?.preferencesConfirmed?memory.preferences?.executionPolicy??null:null;
      const issue=planPolicyIssue({...values,roundTripCostBps},store.data.settings.accountBalance,policy);
      if(issue)throw new RuntimeError(400,'plan_rules_blocked',issue+' 本次未保存；研究假设仍可在分析中查看，实际已发生的成交请如实记入手工台账。');
      policyReceipt=planPolicyReceiptSchema.parse({schema:1,rule:'confirmed-plan-numerics-v1',checkedAt:time,
        settingsRevision:store.data.settings.revision??0,preferencesRevision:memory?.selection?.preferencesRevision??0,
        referenceBalanceUsdt:store.data.settings.accountBalance,policy:structuredClone(policy),
        riskBudgetUsdt:policy?store.data.settings.accountBalance*policy.riskPercent/100:null,
        status:policy?'numerical-rules-passed':'no-confirmed-policy',
        unknown:policy?['入场确认与实际成交未验证；计划不会下单。','亏损加仓、趋势、重大事件及追涨杀跌纪律需额外证据，不能仅凭本数值回执确认。']:['未启用已确认结构化规则；这不是用户风险纪律通过或真实账户预算。'],
      });
    }
    if (analysisReference) analysisReference={...analysisReference,adjusted:planNumbersChanged({...values,roundTripCostBps},analysisReference.original)};
    const {sourceRequestId:_sourceRequestId,...stored}=values;
    return { ...stored,roundTripCostBps,calculation,analysisReference,policyReceipt,researchReview:previous?.researchReview,...metadata, revision: recordRevision + 1, execution: previous?.execution } as Plan;
  };
  for (const collection of ['plans', 'alerts', 'positions', 'journal'] as const) {
    app.get(`/api/${collection}`, (_req, res) => res.json({ items: collection === 'alerts' ? visibleAlerts(store.data.alerts) : store.data[collection] }));
    app.post(`/api/${collection}`, (req, res) => {
      const requestId = z.string().uuid().parse(req.body?.requestId), input = schemas[collection].parse(req.body);
      const fingerprint = createHash('sha256').update(JSON.stringify({collection,input})).digest('hex');
      const prior = store.data.recordRequests?.find(row => row.id === requestId);
      if (prior) {
        if (prior.collection !== collection || prior.fingerprint !== fingerprint) throw new RuntimeError(409, 'record_request_changed', '该创建请求已用于其他内容，请核对原记录后重新创建。');
        const item = store.data[collection].find(row => row.id === prior.resourceId);
        if (!item) throw new RuntimeError(409, 'record_deleted', '此请求创建的记录已删除，未重新创建。');
        res.setHeader('Idempotency-Replayed', 'true'); res.json({ ...item, mutation: { kind: collection, id: item.id, operation: 'create', requestId, replayed: true } }); return;
      }
      if (store.data[collection].some(row => row.id === requestId)) throw new RuntimeError(409, 'record_request_expired', '该请求编号已存在，请刷新核对记录。');
      const item = {...makeItem(collection, req.body), id: requestId};
      (store.data[collection] as (Plan | Alert | Position | JournalEntry)[]).unshift(item);
      // Deleted records still need their receipt to reject a delayed replay.
      (store.data.recordRequests ??= []).unshift({id:requestId,collection,fingerprint,resourceId:item.id});
      store.save(); res.status(201).json({ ...item, mutation: { kind: collection, id: item.id, operation: 'create', requestId, replayed: false } });
    });
    app.patch(`/api/${collection}/:id`, (req, res) => {
      const items = store.data[collection] as (Plan | Alert | Position | JournalEntry)[], index = items.findIndex(x => x.id === req.params.id);
      if (index < 0) { res.status(404).json({ error: '记录不存在' }); return; }
      const previous = items[index], expected = z.number().int().nonnegative().max(Number.MAX_SAFE_INTEGER - 1).parse(req.body?.expectedRevision);
      if (expected !== (previous.revision ?? 0)) throw new RuntimeError(409, collection === 'alerts' ? 'alert_changed' : 'ledger_changed', collection === 'alerts' ? '预警配置或监控状态已变化，未覆盖当前设置。请保留草稿，刷新后重新核对。' : '记录已变化，请保留草稿并刷新后核对最新数量及状态。');
      const next = makeItem(collection, req.body, previous);
      if (collection !== 'alerts') validateLedgerEdit(store, collection, previous as Plan | Position | JournalEntry, next as Plan | Position | JournalEntry);
      items[index] = next; if (collection === 'positions') syncEditedPosition(store, next as Position);
      store.save(); res.json({ ...items[index], mutation: { kind: collection, id: items[index].id, operation: 'update', expectedRevision: expected, replayed: false } });
    });
    app.delete(`/api/${collection}/:id`, (req, res) => { const items = store.data[collection], index = items.findIndex(x => x.id === req.params.id); if (index < 0) { res.status(404).json({ error: '记录不存在' }); return; } const expected = z.number().int().nonnegative().max(Number.MAX_SAFE_INTEGER - 1).parse(req.body?.expectedRevision); if(expected!==(items[index].revision??0))throw new RuntimeError(409,collection==='alerts'?'alert_changed':'ledger_changed','记录已变化，未执行删除。请刷新后重新核对。'); if (collection !== 'alerts') prepareLedgerDelete(store, collection, items[index] as Plan | Position | JournalEntry); const id=items[index].id;items.splice(index, 1); store.save(); res.json({ ok: true, kind: collection, id, revision: expected }); });
  }
  app.get('/api/alerts/export', (_req,res) => res.json({product:'Coink',exportedAt:now(),alerts:store.data.alerts,notifications:store.data.notifications.filter(row=>row.kind==='alert')}));
  app.get('/api/plans/export', (_req,res) => res.json({product:'Coink',exportedAt:now(),plans:store.data.plans,positions:store.data.positions.filter(row=>row.planId),journal:store.data.journal.filter(row=>row.settlement?.planId)}));
  app.post('/api/import', (req, res) => {
    const input = z.object({kind:z.enum(['positions','journal']),rows:z.array(z.record(z.string(),z.unknown())).min(1).max(200),requestId:z.string().uuid().optional()}).parse(req.body);
    const requestKey=createHash('sha256').update(JSON.stringify({kind:input.kind,rows:input.rows})).digest('hex');
    const prior=input.requestId?store.data.importBatches?.find(batch=>batch.id===input.requestId):undefined;
    if(prior){
      if(prior.kind!==input.kind||prior.requestKey!==requestKey)throw new RuntimeError(409,'import_changed','这次导入的内容已变化，请重新选择文件。');
      const items=store.data[input.kind].filter(item=>prior.recordIds.includes(item.id));
      res.json({items,imported:prior.recordIds.length,replayed:true,missing:prior.recordIds.length-items.length,receipt:{id:prior.id,kind:prior.kind,recordIds:prior.recordIds}});return;
    }
    const seen=new Set<unknown>();
    const items=input.rows.map((row,index)=>{
      if(row.planId||row.positionId||row.settlement||row.execution||row.source==='position-close'||row.source==='linked'||row.status==='reversed'||row.reversedAt)
        throw new RuntimeError(400,'import_linked_record',`第 ${index+1} 条是关联或撤销记录；请保留原始账本，CSV 只能追加独立手动记录。`);
      const fieldIssue=ledgerImportFieldIssue(input.kind,row);if(fieldIssue)throw new RuntimeError(400,'import_kind_mismatch',`第 ${index+1} 条记录${fieldIssue}`);
      if(input.kind==='journal'&&!Number.isSafeInteger(row.createdAt))throw new RuntimeError(400,'import_time_required',`第 ${index+1} 条复盘缺少实际成交时间，请填写 createdAt（Unix 秒）。`);
      if(input.kind==='positions'&&row.remainingEntryFees!==undefined&&row.remainingEntryFees!==''&&Number(row.remainingEntryFees)!==Number(row.entryFees??0))throw new RuntimeError(400,'import_linked_fees',`第 ${index+1} 条已有费用分摊，不能作为独立持仓重新导入。`);
      if(row.id&&(seen.has(row.id)||store.data[input.kind].some(item=>item.id===row.id)))throw new RuntimeError(409,'import_duplicate',`第 ${index+1} 条记录 ID 已存在，请核对已有记录。`);
      if(row.id)seen.add(row.id);
      try{const item=makeItem(input.kind,row);return row.id?{...item,id:z.string().uuid().parse(row.id)}:item}catch(error){if(error instanceof ZodError)throw new RuntimeError(400,'import_invalid',`第 ${index+1} 条记录无效：${error.issues.find(issue=>issue.code==='custom')?.message??'请检查 ID、方向、价格、数量、费用和成交时间。'}`);throw error}
    });
    const importedFacts=new Map<string,{index:number;hasId:boolean}>();
    for(const [index,item] of items.entries()){
      const key=ledgerImportIdentity(input.kind,item),previous=importedFacts.get(key),hasId=Boolean(input.rows[index].id);
      const known=!hasId&&store.data[input.kind].some(existing=>!('planId' in existing&&existing.planId)&&!('settlement' in existing&&existing.settlement)&&ledgerImportIdentity(input.kind,existing)===key);
      if(known||previous&&(!hasId||!previous.hasId))throw new RuntimeError(409,'import_possible_duplicate',`第 ${index+1} 条与${known?'已有台账':`第 ${previous!.index+1} 条`}成交关键字段相同且缺少独立 ID；本批未导入。如确为不同成交，请提供各自不同的 UUID。`);
      importedFacts.set(key,{index,hasId});
    }
    (store.data[input.kind] as (Position|JournalEntry)[]).unshift(...items as (Position|JournalEntry)[]);
    // Keep import receipts so an older, unconfirmed browser request cannot
    // append the same trades again after many later imports.
    if(input.requestId){const batches=store.data.importBatches??=[];batches.unshift({id:input.requestId,requestKey,kind:input.kind,recordIds:items.map(item=>item.id),createdAt:now()})}
    store.save();res.status(201).json({items,imported:items.length,replayed:false,receipt:{id:input.requestId??null,kind:input.kind,recordIds:items.map(item=>item.id)}});
  });
  app.post('/api/backtest', async (req, res) => {
    const input = z.object({ symbol, interval: z.enum(INTERVALS).default('1h'), strategy: z.enum(['ema_cross', 'rsi_reversal']), initialBalance: numberInput(positive.min(1).max(1e12)).default(10000), feePercent: numberInput(nonNegative.max(2)).default(0.1) }).parse(req.body);
    const market = await marketSnapshot(input.symbol, input.interval, 1000), candles = market.candles.filter(c => nextCandleTime(c.time, input.interval) <= Math.min(now(), market.updatedAt));
    if (candles.length < 2) throw new RuntimeError(503, 'backtest_sample_unavailable', '已收盘 K 线不足，暂无法进行规则检验。请稍后重试。');
    res.json({ ...backtest(candles, input.strategy, input.initialBalance, input.feePercent), symbol: input.symbol, interval: input.interval, source: market.source, isDemo: market.isDemo, updatedAt: market.updatedAt, candleCount: candles.length, period: { from: candles[0].time, to: candles.at(-1)!.time }, warning: market.isDemo ? '演示行情回测，仅用于验证工具流程，不能评估市场策略。' : market.warning });
  });
  app.locals.deepRuntime = attachDeepRuntimeRoutes(app, store, marketSnapshot);
  attachResearchRoutes(app, store, { market: marketSnapshot });
  attachMemoryCandidateRoutes(app, store);
  attachMemoryRoutes(app, store);
  attachJournalReviewRoutes(app,store);
  attachResearchArchive(app, store);
  mountRuntimeRoutes?.(app);
  app.use('/api', (_req, res) => res.status(404).json({ error: 'API 不存在' }));
  app.use((error: unknown, _req: Request, res: Response, _next: NextFunction) => {
    if (error instanceof PersistenceError) { res.status(503).json({ error: error.message, code: 'storage_unavailable' }); return; }
    if (error instanceof RuntimeError) {
      if (error.retryAfterSeconds !== undefined) res.set('Retry-After', String(error.retryAfterSeconds));
      res.status(error.status).json({ error: error.message, code: error.code, ...(error.retryAfterSeconds === undefined ? {} : { retryAfterSeconds: error.retryAfterSeconds }), ...(error instanceof ResearchRequestError?{requestId:error.requestId,requestStatus:error.requestStatus,retryable:error.retryable}:{}) }); return;
    }
    if (error instanceof ZodError) {
      const snapshotIssue = error.issues.find(issue => issue.path[0] === 'chartSnapshot' && issue.code === 'custom');
      const ruleIssue = error.issues.find(issue => issue.code === 'custom');
      res.status(400).json({ error: snapshotIssue ? `图表快照无效：${snapshotIssue.message}` : ruleIssue ? `输入参数无效：${ruleIssue.message}` : '输入参数无效', ...(snapshotIssue ? { code: 'invalid_chart_snapshot' } : {}), details: error.issues.map(x => ({ path: x.path.join('.'), message: x.message })) }); return;
    }
    if (error && typeof error === 'object' && 'type' in error && error.type === 'entity.too.large') { res.status(413).json({ error: '请求内容过大，最大 8 MB' }); return; }
    if (error instanceof SyntaxError) { res.status(400).json({ error: 'JSON 格式无效' }); return; }
    const message = error instanceof Error && /^(模型地址|启用远程模型)/.test(error.message) ? error.message : '请求失败，请检查配置或稍后重试';
    res.status(message.startsWith('请求失败') ? 500 : 400).json({ error: message });
  });
  return app;
}

export { startAlertMonitor } from './alerts.ts';
