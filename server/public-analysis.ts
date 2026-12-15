import { createHash, randomUUID } from 'node:crypto';
import { z } from 'zod';
import type { Analysis, MarketData, Session, Settings } from '../shared/types.ts';
import type { ChartEvidence } from '../shared/chart.ts';
import { METHODS, normalizeMethod, requestedAnalysisMethod } from '../shared/analysis-method.ts';
import { chartSnapshotValues } from '../shared/chart-snapshot.ts';
import { chartSnapshotSchema, ChartRun } from './chart-assistant.ts';
import { analyzeMarket } from './engine.ts';
import { modelAnalysis, ModelResponseError } from './model.ts';
import { drawingReportMarkdown } from './chart-report.ts';
import { drawingSourceNotices } from '../shared/drawing-provenance.ts';
import { resolveGannRequest } from '../shared/gann.ts';
import { conditionalScenarios } from '../shared/analysis-scenarios.ts';
import { marketSymbolSchema } from '../shared/market-symbol.ts';
import { resolveAnalysisRequest, requestScopeMarkdown } from '../shared/analysis-request.ts';

export type PublicAnalysisInput = {
  market: MarketData;
  method: string;
  settings: Settings;
  message?: string;
  requestId?: string;
  signal?: AbortSignal;
  includeModel?: boolean;
  referenceMarket?: MarketData;
};
export type PublicAnalysisResult = {
  requestId: string;
  mode: 'rules' | 'model';
  analysis: Analysis;
  content: string;
  evidence: ChartEvidence[];
  referenceMarket?: Pick<MarketData, 'symbol' | 'interval' | 'source' | 'candles'> & { capturedAt: number; snapshotId: string };
};

export function publicMarketSnapshotId(market: Pick<MarketData, 'symbol' | 'interval' | 'source' | 'isDemo' | 'updatedAt' | 'candles' | 'market'>): string {
  return createHash('sha256').update(JSON.stringify({ symbol: market.symbol, interval: market.interval,
    source: market.source, isDemo: market.isDemo, capturedAt: market.updatedAt, candles: market.candles, marketId: market.market?.id })).digest('hex');
}

/** The caller provides fetched public data. No account, workspace, or history is read here. */
export async function runPublicAnalysis(input: PublicAnalysisInput): Promise<PublicAnalysisResult> {
  input.signal?.throwIfAborted();
  const requestId = z.string().uuid().parse(input.requestId ?? randomUUID());
  const message = z.string().trim().max(8000).parse(input.message ?? '分析当前市场结构并画出有依据的关键位');
  const resolution = resolveAnalysisRequest(message, {...input.market,method:input.method});
  if(resolution.issue)throw new Error(resolution.issue);
  const requestScope=resolution.scope!;
  if(requestScope.purpose==='teaching')throw new Error('公共行情研究不执行概念教学，请在工作台单独提问。');
  if(requestScope.symbol!==input.market.symbol||requestScope.interval!==input.market.interval)throw new Error('提问目标与传入行情不一致，未采用其他市场或周期代替。');
  const resolved = requestedAnalysisMethod(message, input.method);
  if (resolved.issue) throw new Error(resolved.issue);
  const method = METHODS.find(value => normalizeMethod(value) === normalizeMethod(resolved.method));
  if (!method) throw new Error('不支持的分析流派');
  const market = publicMarketSnapshot(input.market);
  const reference = input.referenceMarket ? publicMarketSnapshot(input.referenceMarket) : undefined;
  if (reference && (reference.interval !== market.interval || reference.source !== market.source || reference.isDemo !== market.isDemo))
    throw new Error('参考行情必须与主行情同周期、同来源且演示标识一致');
  const analysis = analyzeMarket(market, method, { accountBalance: 1, riskPercent: 1 }, reference, resolveGannRequest(undefined, message));
  // Public evidence is not a personalized account or portfolio recommendation.
  analysis.intent = 'general';
  analysis.requestScope = {...requestScope,purpose:'market'};
  delete analysis.trade;
  delete analysis.policyEvaluation;
  delete analysis.context;
  analysis.scenarios = conditionalScenarios(analysis.scenarios);
  if (market.warning) analysis.limitations.push(market.warning);
  analysis.limitations.push('公开研究接口不读取账户、持仓或研究记忆，不输出个人仓位测算或未经校准的涨跌概率。');
  if (normalizeMethod(method) === 'SMT背离' && !reference) analysis.limitations.push('本次未提供同来源参考资产快照；SMT保持中性，不补造跨资产证据。');
  const session: Session = { id: requestId, title: 'Public research', symbol: market.symbol, interval: market.interval,
    method, createdAt: market.updatedAt, updatedAt: market.updatedAt, messages: [] };
  const chart = new ChartRun(market, analysis, session, requestId, message);
  if (input.includeModel) chart.prepareOperations();
  analysis.chart = chart.state;
  let content: string;
  if (input.includeModel) {
    if (input.settings.provider === 'local' || !input.settings.baseUrl || !input.settings.model)
      throw new ModelResponseError('本次请求需要真实模型，但模型服务未配置；未将规则结果冒充AI分析');
    // A failed billed AI operation is an error, never a successful rule fallback.
    content = await modelAnalysis(input.settings, analysis, message, [], undefined, chart, input.signal);
    analysis.modelProvider = input.settings.model;
  } else content = '仅返回市场快照和可核对的绘图锚点，未生成分析。';
  input.signal?.throwIfAborted();
  analysis.chart = chart.state;
  analysis.limitations.push(...new Set([...chart.state.notices, ...drawingSourceNotices(chart.state)]));
  if (input.includeModel) content += '\n\n' + drawingReportMarkdown(chart.state, message, false, 'prepared');
  content = requestScopeMarkdown(analysis.requestScope)+'\n\n'+content;
  return { requestId, mode: input.includeModel ? 'model' : 'rules', analysis, content, evidence: chart.context().evidence,
    ...(reference ? { referenceMarket: { symbol: reference.symbol, interval: reference.interval, source: reference.source,
      capturedAt: reference.updatedAt, snapshotId: publicMarketSnapshotId({ ...reference, market: undefined }), candles: reference.candles } } : {}) };
}

function publicMarketSnapshot(market: MarketData): MarketData {
  const snapshot = chartSnapshotSchema.parse({ symbol: market.symbol, interval: market.interval, source: market.source,
    isDemo: market.isDemo, capturedAt: market.updatedAt, candles: market.candles, market: market.market });
  if (!marketSymbolSchema.safeParse(snapshot.symbol).success) throw new Error('交易对格式无效');
  const values = chartSnapshotValues(snapshot.candles);
  if (!values) throw new Error('行情数值无效，未生成研究结果');
  // Do not trust stale indicators supplied alongside a different candle series.
  return { ...structuredClone(market), ...values, candles: snapshot.candles };
}
