import { coinkEnv } from '../../shared/legacy-coink.ts';
import { scenarioContextIssue } from '../../shared/analysis-scenarios.ts';
import {marketRequestMatches,marketSymbolSchema} from '../../shared/market-symbol.ts';
import { randomUUID } from 'node:crypto';
import type { Application, Request } from 'express';
import { z } from 'zod';
import { INTERVALS, SYMBOLS, getMarket, serverMarketDisabled } from '../../server/market.ts';
import { METHODS } from '../../server/engine.ts';
import { publicMarketSnapshotId, runPublicAnalysis } from '../../server/public-analysis.ts';
import { derivativesSymbolSchema } from '../../shared/derivatives.ts';
import { RuntimeError } from '../../server/runtime-error.ts';
import type { MarketData, Settings } from '../../shared/types.ts';
import { modelApiKey } from '../../server/model-config.ts';
import { liveSnapshotIssue } from '../../shared/market-time.ts';
import { researchResponseSchemas } from '../../shared/research-response.ts';
import { normalizeMethod, requestedAnalysisMethod } from '../../shared/analysis-method.ts';
import { requestedChartTarget } from '../../shared/chart-request.ts';
import type { OrderFlowProvider } from '../../server/order-flow.ts';
import { resolveAnalysisRequest } from '../../shared/analysis-request.ts';
import { DEVELOPER_REQUEST_POLICY } from '../../shared/developer-request.ts';
import { publicDerivatives, publicOrderFlow, publicSpot } from '../market-data/public-market.ts';
import { marketCapabilities } from '../market-data/capabilities.ts';

export const API_SCOPES = ['market:read', 'evidence:read', 'analysis:run'] as const;
export type ApiScope = typeof API_SCOPES[number];
export const researchQuery = z.object({
  symbol: marketSymbolSchema.default('BTCUSDT'), interval: z.enum(INTERVALS).default('1h'),
  limit: z.coerce.number().int().min(60).max(500).default(300),
}).strict();
export const evidenceQuery = researchQuery.extend({ method: z.enum(METHODS).default('道氏理论') });
export const analysisBody = evidenceQuery.extend({ message: z.string().trim().max(8000).default('分析当前市场结构并画出有依据的关键位'), requestId: z.string().uuid().optional() });
export const derivativeQuery = z.object({ symbol: derivativesSymbolSchema.default('BTCUSDT') }).strict();
export type ResearchKind = 'market' | 'derivatives' | 'evidence' | 'analysis';
export const RESEARCH_ROUTES: { kind: ResearchKind; method: 'GET' | 'POST'; path: string; scope: ApiScope; label: string }[] = [
  { kind: 'market', method: 'GET', path: '/api/v1/market', scope: 'market:read', label: '现货行情快照' },
  { kind: 'derivatives', method: 'GET', path: '/api/v1/derivatives', scope: 'market:read', label: '永续合约资金费率与持仓量' },
  { kind: 'evidence', method: 'GET', path: '/api/v1/evidence', scope: 'evidence:read', label: '市场结构、关键位与绘图证据' },
  { kind: 'analysis', method: 'POST', path: '/api/v1/analysis', scope: 'analysis:run', label: 'AI 分析与经校验的绘图指令' },
];
export function researchInput(kind: ResearchKind, input: unknown) {
  const parsed = (kind === 'analysis' ? analysisBody : kind === 'evidence' ? evidenceQuery : kind === 'derivatives' ? derivativeQuery : researchQuery).parse(input);
  if (kind === 'analysis') {
    const analysis = parsed as z.infer<typeof analysisBody>;
    const resolution = resolveAnalysisRequest(analysis.message, analysis);
    if (resolution.issue) throw new RuntimeError(400, resolution.code!, resolution.issue);
    if (resolution.scope!.purpose === 'teaching') throw new RuntimeError(400, 'research_teaching_unsupported', '公共市场分析接口仅研究行情；概念教学请使用工作台聊天。本次未读取行情或调用模型。');
    const target = requestedChartTarget(analysis.message, analysis);
    if (target.symbol !== analysis.symbol || target.interval !== analysis.interval)
      throw new RuntimeError(400, 'research_target_mismatch', `提问要求 ${target.symbol} ${target.interval}，但请求参数为 ${analysis.symbol} ${analysis.interval}；请统一 symbol、interval 与提问后再提交。`);
    const method = requestedAnalysisMethod(analysis.message, analysis.method);
    if (method.issue) throw new RuntimeError(400, 'invalid_analysis_method', method.issue);
  }
  return parsed;
}
export function publicModelSettings(): Settings {
  return { provider: 'openai-compatible', baseUrl: coinkEnv(process.env, 'COINK_MODEL_BASE_URL') ?? '', model: coinkEnv(process.env, 'COINK_MODEL_ID') ?? '', apiKey: coinkEnv(process.env, 'COINK_MODEL_API_KEY') ?? '', accountBalance: 1, riskPercent: 1, theme: 'light' };
}
export function researchCatalog(edition: 'community' | 'commercial', payment: unknown = null, analysisConfigured = false, marketEnabled = edition === 'community', orderFlowEnabled = marketEnabled) {
  const channels = marketCapabilities(marketEnabled, edition === 'community', orderFlowEnabled);
  return { schemaVersion: '1.0', product: 'Coink', edition, symbols: SYMBOLS, intervals: INTERVALS, methods: METHODS,
    endpoints: RESEARCH_ROUTES, scopes: API_SCOPES, mcp: { path: '/api/v1/mcp', transport: 'streamable-http', tools: ['coink_market', 'coink_derivatives', 'coink_evidence', 'coink_analysis'], auth: edition === 'commercial' ? 'bearer' : 'loopback' },
    marketCatalog: null, marketAvailability: marketEnabled
      ? { status: 'enabled', sources: { spot: ['binance'], derivatives: ['binance', 'okx'] }, browserChart: true, channels }
      : { status: 'unavailable', code: 'server_market_disabled', browserChart: true, channels },
    personalData: { mode: 'public-only', savedMemory: false, chatHistory: false, accountBudget: false, privatePositions: false, notice: 'API 与 MCP 只研究公共市场；密钥归属用于鉴权计量，不授权读取个人记忆。个人资料范围参数不受支持并会在执行前拒绝。' },
    units: { candleTime: 'unix-seconds', drawingTime: 'unix-seconds-fractional', generatedAt: 'ISO-8601 UTC', prices: 'market.quote (see response market identity)', fundingRate: 'decimal-per-funding-period' },
    payment, analysisConfigured,
    analysisRequests: edition==='commercial'?{...DEVELOPER_REQUEST_POLICY,requiredInput:'requestId (UUID)',statusPath:'/api/v1/analysis-requests/{requestId}',conflictStatus:409,removedStatus:410,afterReceiptExpiry:'same ID may execute again; always generate a new UUID for a new task',quotaMeaning:'one admission, including failed/uncertain execution; replay and rejected admission do not add usage'}:null,
    limits: { maxCandles: 500, requestPerMinute: edition === 'commercial' ? 60 : null, aiPerKeyPerDay: edition === 'commercial' ? 20 : null },
    unavailable: [...(!marketEnabled ? ['新的服务端行情及研究请求'] : []), '跨交易所清算热力图', '交易所私人账户数据', '下单与资金操作'],
  };
}
export type ResearchService = ReturnType<typeof createResearchService>;
export function createCommunityResearchService(marketProvider = getMarket, modelSettings = publicModelSettings, orderFlowProvider?: OrderFlowProvider) {
  const spot = marketProvider === getMarket ? publicSpot : marketProvider;
  return createResearchService(spot, modelSettings, orderFlowProvider ?? (spot === publicSpot ? publicOrderFlow : undefined), publicDerivatives);
}
type SpotProvider = (symbol: string, interval: MarketData['interval'], limit?: number,
  options?: NonNullable<Parameters<typeof getMarket>[3]> & { signal?: AbortSignal }) => Promise<MarketData>;
export function createResearchService(marketProvider: SpotProvider = getMarket, modelSettings = publicModelSettings,
  orderFlowProvider?: OrderFlowProvider, derivatives?: typeof publicDerivatives) {
  function assertAvailable(kind: ResearchKind) {
    if (kind === 'derivatives' ? !derivatives : marketProvider === getMarket) throw serverMarketDisabled();
  }
  return {
    assertAvailable,
    modelConfigured() { if (marketProvider === getMarket) return false; const settings = modelSettings(); return settings.provider !== 'local' && Boolean(modelApiKey(settings) && settings.model && settings.baseUrl); },
    async run(kind: ResearchKind, raw: unknown, signal?: AbortSignal) {
      const requestId = kind === 'analysis' ? analysisBody.parse(raw).requestId ?? randomUUID() : randomUUID();
      signal?.throwIfAborted();
      assertAvailable(kind);
      if (kind === 'derivatives' && derivatives) {
        const data = await derivatives(derivativeQuery.parse(raw).symbol, signal);
        return validateResearchResponse(kind, { schemaVersion: '1.0', requestId, generatedAt: new Date().toISOString(), data, warnings: data.warnings });
      }
      const input = analysisBody.parse(researchInput(kind, raw));
      const resolved = requestedAnalysisMethod(input.message, input.method);
      if (resolved.issue) throw new RuntimeError(400, 'invalid_analysis_method', resolved.issue);
      const method = resolved.method;
      const settings = kind === 'analysis' ? modelSettings() : { provider: 'local' as const, baseUrl: '', model: '', apiKey: '', accountBalance: 1, riskPercent: 1, theme: 'light' as const };
      if (kind === 'analysis' && (settings.provider === 'local' || !modelApiKey(settings) || !settings.baseUrl || !settings.model))
        throw new RuntimeError(503, 'model_not_configured', 'AI 分析服务尚未配置。');
      const market = structuredClone(await marketProvider(input.symbol, input.interval, input.limit, { signal }));
      signal?.throwIfAborted();
      assertLiveMarket(market);
      if (!marketRequestMatches(market, input.symbol) || market.interval !== input.interval)
        throw new RuntimeError(503, 'inconsistent_market_snapshot', '主行情的交易对或周期与请求不一致；未运行后续分析或返回其他市场的数据。');
      const snapshotId = publicMarketSnapshotId(market);
      const provenance = { source: market.source, market: 'spot', symbol: market.symbol, interval: market.interval, snapshotId, capturedAt: new Date(market.updatedAt * 1000).toISOString(), lastCandleOpenAt: market.candles.at(-1)!.time, lastCandleMayBeOpen: true, isDemo: false };
      let data: unknown = market;
      if (kind !== 'market') {
        let referenceMarket: MarketData | undefined;
        if (normalizeMethod(method) === 'SMT背离') {
          const symbol = market.symbol === 'BTCUSDT' ? 'ETHUSDT' : 'BTCUSDT';
          try {
            const reference = structuredClone(await marketProvider(symbol, input.interval, input.limit, { signal }));
            signal?.throwIfAborted();
            assertLiveMarket(reference);
            if (reference.symbol !== symbol || reference.source !== market.source || reference.interval !== market.interval
              || Math.abs(reference.updatedAt - market.updatedAt) > 90) throw new Error('参考快照不匹配');
            referenceMarket = reference;
          } catch {
            signal?.throwIfAborted();
            market.warning = [market.warning, '同来源、同周期且同步的参考行情暂不可用；SMT保持中性，不补造跨资产证据。'].filter(Boolean).join('');
          }
        }
        if (normalizeMethod(method) === '订单流') {
          const cutoff = Math.min(market.updatedAt * 1000, Date.now());
          try {
            if (!orderFlowProvider) throw serverMarketDisabled();
            const flow = await orderFlowProvider(market.symbol, market.source, cutoff, signal, undefined, market.market);
            if (flow.symbol !== market.symbol || flow.source !== market.source || flow.asOfMs !== cutoff
              || flow.status === 'available' && (flow.lastTradeMs > cutoff || cutoff - flow.lastTradeMs > 30000 ||
                !flow.records || !flow.buckets.length || !Number.isFinite(flow.delta) || !Number.isFinite(flow.buckets.at(-1)?.cvd) ||
                market.market && (market.market.base !== flow.unit || flow.quoteUnit && market.market.quote !== flow.quoteUnit)))
              throw new Error('成交快照不匹配');
            market.orderFlow = flow;
          }
          catch {
            signal?.throwIfAborted();
            market.orderFlow = { schema: 1, symbol: market.symbol, source: market.source, asOfMs: cutoff,
              fetchedAtMs: Date.now(), status: 'unavailable', reason: '主动成交快照不可用；本轮Delta/CVD未知。' };
          }
          const flow = market.orderFlow;
          if (flow.status === 'unavailable' || flow.idGapDetected) {
            const reason = flow.status === 'unavailable' ? flow.reason : '聚合成交存在断档，不能据此判断订单流方向。';
            if (kind === 'analysis') throw new RuntimeError(503, 'order_flow_unavailable', `${reason} 本次未调用模型。`);
            market.warning = [market.warning, reason].filter(Boolean).join(' ');
          }
        }
        signal?.throwIfAborted();
        try {
          data = await runPublicAnalysis({ market, method, settings, referenceMarket,
            message: kind === 'analysis' ? input.message : undefined, requestId, signal, includeModel: kind === 'analysis' });
        } catch (error) {
          signal?.throwIfAborted();
          if (error instanceof RuntimeError) throw error;
          throw new RuntimeError(503, 'research_analysis_unavailable', kind === 'analysis'
            ? '本次 AI 分析未完成或未通过证据校验；模型可能已处理请求，未自动重试。请核对调用记录后再决定是否新建请求。'
            : '本次规则分析未完成或未通过证据校验，请稍后重试。');
        }
      }
      return validateResearchResponse(kind,{ schemaVersion: '1.0', requestId, generatedAt: new Date().toISOString(), provenance, data, warnings: market.warning ? [market.warning] : [] });
    },
  };
}
export function validateResearchResponse<T>(kind: ResearchKind, value: T): T {
  const result=researchResponseSchemas[kind].safeParse(value);
  if(!result.success)throw new RuntimeError(503,'invalid_research_response','研究结果未通过返回格式校验，未返回成功结果。');
  if(kind==='evidence'||kind==='analysis') {
    const output=result.data as z.infer<typeof researchResponseSchemas.evidence>|z.infer<typeof researchResponseSchemas.analysis>;
    const {analysis,evidence,requestId,referenceMarket}=output.data,chart=analysis.chart,provenance=output.provenance;
    if(scenarioContextIssue(analysis))throw new RuntimeError(503,'inconsistent_scenario_evidence','情景条件与原快照不一致，未返回成功结果。');
    const ids=new Set(evidence.map(item=>item.id));
    if(requestId!==output.requestId||chart.runId!==requestId||chart.sessionId!==requestId||chart.snapshotId!==provenance.snapshotId||chart.symbol!==provenance.symbol||chart.interval!==provenance.interval||analysis.symbol!==provenance.symbol||analysis.interval!==provenance.interval||analysis.dataSource!==provenance.source||chart.snapshot.source!==provenance.source||chart.snapshot.capturedAt!==Date.parse(provenance.capturedAt)/1000||chart.objects.some(object=>object.evidenceIds.some(id=>!ids.has(id))))
      throw new RuntimeError(503,'inconsistent_research_evidence','研究结果与行情快照或绘图证据不一致，未返回成功结果。');
    if(referenceMarket && (referenceMarket.symbol===provenance.symbol||referenceMarket.interval!==provenance.interval
      ||referenceMarket.source!==provenance.source||Math.abs(referenceMarket.capturedAt-Date.parse(provenance.capturedAt)/1000)>90
      ||publicMarketSnapshotId({...referenceMarket,isDemo:false,updatedAt:referenceMarket.capturedAt})!==referenceMarket.snapshotId))
      throw new RuntimeError(503,'inconsistent_research_evidence','参考行情与本轮来源、时间或快照标识不一致，未返回成功结果。');
  }
  if(kind==='market') {
    const output=result.data as z.infer<typeof researchResponseSchemas.market>,{data,provenance}=output;
    if(data.symbol!==provenance.symbol||data.interval!==provenance.interval||data.source!==provenance.source||data.updatedAt!==Date.parse(provenance.capturedAt)/1000||data.candles.some((c,i)=>c.high<Math.max(c.open,c.close)||c.low>Math.min(c.open,c.close)||i>0&&c.time<=data.candles[i-1].time))
      throw new RuntimeError(503,'inconsistent_market_snapshot','行情返回值与来源、时间或 OHLC 结构不一致，未返回成功结果。');
  }
  return value;
}
function assertLiveMarket(market: MarketData) {
  if (market.market && market.market.type !== 'spot') throw new RuntimeError(503, 'inconsistent_market_snapshot', '旧版研究接口仅支持现货行情。');
  const issue = liveSnapshotIssue({ capturedAt: market.updatedAt, interval: market.interval, candles: market.candles });
  if (issue || market.quality?.status === 'stale' || market.quality?.status === 'unavailable') throw new RuntimeError(503, 'market_evidence_unavailable', issue || '行情已陈旧或不可用。');
  if (market.isDemo || market.source === 'demo') throw new RuntimeError(503, 'live_data_unavailable', '实时行情源暂不可用，本接口不返回演示数据。');
  if (!Number.isFinite(market.updatedAt) || Date.now() / 1000 - market.updatedAt > 90 || market.updatedAt > Date.now() / 1000 + 60)
    throw new RuntimeError(503, 'stale_data', '行情快照已过期，请稍后重试。');
}
export function requestSignal(request: Request) {
  const controller = new AbortController();
  request.res?.once('close', () => { if (!request.res?.writableEnded) controller.abort(); });
  return AbortSignal.any([controller.signal, AbortSignal.timeout(180000)]);
}
export function attachCommunityResearch(app: Application, service: ResearchService) {
  app.get('/api/v1/catalog', (_request, response) => response.json(researchCatalog('community', null, service.modelConfigured())));
  for (const route of RESEARCH_ROUTES) app[route.method === 'GET' ? 'get' : 'post'](route.path, async (request, response) => {
    response.json(await service.run(route.kind, route.method === 'GET' ? request.query : request.body, requestSignal(request)));
  });
}
