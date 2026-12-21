import { chartHistoryReceiptSchema } from './chart-history.ts';
import { LEGACY_EVIDENCE_METHOD } from './legacy-coink.ts';
import { conditionalScenarioSchema, scenarioContextSchema } from './analysis-scenarios.ts';
import { z } from 'zod';
import { savedMarketMetadataSchema } from './market-metadata.ts';
import { chartSelectionReceiptsSchema } from './chart-selection.ts';
import { priceActionGeometrySchema } from './price-action.ts';
import { derivativesSchema } from './derivatives.ts';
import { lineExtents, drawingLineExtentIssue } from './line-geometry.ts';
import { regionGeometrySchema, regionGeometryIssue, regionChartIssue } from './region-geometry.ts';
import { smcEventSchema, smcEventIssue, smcChartIssue } from './smc-structure.ts';
import { chartEditReceiptSchema, chartEditReceiptIssue } from './chart-edit-receipt.ts';

const finite = z.number().finite();
const price = finite.positive().describe('市场原报价币价格；以 market.quote 为准，不能将非 USDT 报价当成 USDT');
const unix = z.number().int().positive().max(1e11).describe('UTC Unix 秒，非毫秒');
const iso = z.iso.datetime().describe('UTC ISO-8601 时间');
const interval = z.enum(['1m','5m','15m','1h','4h','1d','1w','1M']);
const source = z.enum(['binance','okx','bybit']);
const strings = z.array(z.string());
const candle = z.object({time:unix,open:price,high:price,low:price,close:price,volume:finite.nonnegative().describe('该根 K 线的基础币成交量')}).strict();
const indicatorValues = {
  rsi:finite.min(0).max(100),ema20:price,ema50:price,macd:finite,macdSignal:finite,macdHistogram:finite,
  atr:finite.nonnegative(),vwap:price,bbUpper:price,bbMiddle:price,bbLower:finite.describe('布林带下轨，极端波动下计算值可低于零'),
};
const drawingTime = finite.positive().max(1e11).describe('UTC Unix 秒，非毫秒；几何投影端点可含小数秒，不代表实际成交时间');
const point = z.object({time:drawingTime,price}).strict();
const range = z.object({from:finite,to:finite}).strict();
const drawingType = z.enum(['horizontal','trend','rectangle','arrow','text','path']);
const basis = z.object({method:z.string(),convention:z.string(),factors:strings,invalidation:z.string()}).strict();
const assessment = z.object({
  method:z.enum(['coink-evidence-v1', LEGACY_EVIDENCE_METHOD]),score:finite,
  components:z.object({geometry:finite,retests:finite,recency:finite,proximity:finite,confluence:finite}).strict(),
  independentTests:finite.nonnegative(),observedRejections:finite.nonnegative(),closeViolations:finite.nonnegative(),
  ageBars:finite.nonnegative(),distanceAtr:finite.nonnegative(),confluenceKinds:strings,invalidation:z.string(),factors:strings,
}).strict().describe('结构证据评分，不代表收益率或涨跌概率');
const structure = z.object({
  id:z.string(),kind:z.string(),label:z.string(),type:drawingType,points:z.array(point).min(1),
  color:z.string(),status:z.enum(['tentative','confirmed']),evidenceIds:strings,explanation:z.string(),score:finite,
  confirmedAt:unix,smc:smcEventSchema.optional(),assessment:assessment.optional(),basis:basis.optional(),region:regionGeometrySchema.optional(),priceAction:priceActionGeometrySchema.optional(),
}).passthrough().describe('方法专属几何元数据随流派变化；公共 points/evidenceIds/basis 用于渲染及追溯，额外字段原样保留');
const drawing = z.object({
  id:z.string(),type:drawingType,points:z.array(point).min(1),label:z.string(),color:z.string(),
  evidenceIds:strings,originRunId:z.string(),updatedRunId:z.string(),structureId:z.string().optional(),category:z.string().optional(),
  explanation:z.string().optional(),status:z.enum(['tentative','confirmed']).optional(),lineStyle:z.enum(['solid','dashed']).optional(),
  lineWidth:finite.positive().optional(),hidden:z.boolean().optional(),pointLabels:strings.optional(),lineExtent:z.enum(lineExtents).optional(),
  evidenceSnapshot:z.object({snapshotId:z.string(),capturedAt:unix}).strict().optional(),
  smc:smcEventSchema.optional(),assessment:assessment.optional(),basis:basis.optional(),region:regionGeometrySchema.optional(),priceAction:priceActionGeometrySchema.optional(),
}).passthrough().refine(d=>!drawingLineExtentIssue(d)&&!regionGeometryIssue(d)&&!smcEventIssue(d)).describe('AI 绘图对象。锚点为时间与价格，不能当成屏幕像素。方法专属几何元数据保留在额外字段中');
const chart = z.object({
  schema:z.literal(1),sessionId:z.string(),symbol:z.string(),interval,revision:z.number().int().nonnegative(),
  runId:z.string(),snapshotId:z.string().regex(/^[0-9a-f]{64}$/),objects:z.array(drawing).max(48),
  editedFromRunId:z.string().optional(),explainedFromRunId:z.string().optional(),structures:z.array(structure).optional(),
  selectionReceipts:chartSelectionReceiptsSchema.optional(),
  editReceipt:chartEditReceiptSchema.optional(), historyReceipt:chartHistoryReceiptSchema.optional(),
  restoredFromRunId:z.string().optional(),undoneRunId:z.string().optional(),
  drawingMethod:z.object({id:z.string(),school:z.string().optional(),name:z.string(),description:z.string(),maxDrawings:z.number().int().nonnegative(),recommendedIds:strings,notices:strings.optional()}).strict().optional(),
  snapshot:z.object({source,isDemo:z.literal(false),capturedAt:unix,firstTime:unix,lastTime:unix,candleCount:z.number().int().min(60).max(1000),candles:z.array(candle).optional(),visibleRange:range.optional()}).extend(savedMarketMetadataSchema.shape).strict(),
  changes:z.array(z.object({action:z.enum(['create','update','remove']),id:z.string(),label:z.string()}).strict()),notices:strings,
}).strict().refine(c=>!regionChartIssue(c)&&!smcChartIssue(c)&&!chartEditReceiptIssue(c as import('./chart.ts').ChartState));
const evidence = z.object({id:z.string(),label:z.string(),point,kind:z.enum(['support','resistance','low','high','close','pattern','user']),structureId:z.string().optional()}).strict();
const flowSample = z.object({
  schema: z.literal(1), symbol: z.string(), source, asOfMs: finite.int().positive(), fetchedAtMs: finite.int().positive(),
});
const orderFlow = z.discriminatedUnion('status', [
  flowSample.extend({ status: z.literal('unavailable'), reason: z.string() }),
  flowSample.extend({ status: z.literal('available'), unit: z.string(), quoteUnit: z.string().optional(),
    records: finite.int().positive(), firstTradeMs: finite.int().positive(), lastTradeMs: finite.int().positive(),
    buyVolume: finite.nonnegative(), sellVolume: finite.nonnegative(), delta: finite.describe('样本主动买量减主动卖量，单位为基础币'),
    quoteDelta: finite, idGapDetected: z.boolean(), warnings: strings,
    buckets: z.array(z.object({ timeMs: finite.int().nonnegative(), delta: finite,
      cvd: finite.describe('从本次样本起点由零累计，非全天或整根 K 线') }).passthrough()).min(1),
  }).passthrough(),
]);
const analysis = z.object({
  orderFlow: orderFlow.optional(),
  intent:z.literal('general'),symbol:z.string(),interval,method:z.string(),bias:z.enum(['bullish','bearish','neutral']),summary:z.string(),price,
  support:z.array(price),resistance:z.array(price),indicators:z.object(indicatorValues).strict(),
  scenarioContext:scenarioContextSchema.optional(),
  scenarios:z.array(conditionalScenarioSchema).describe('条件场景；未校准的涨跌概率不对外提供'),
  drawings:z.array(z.object({price,label:z.string(),color:z.string()}).strict()),chart,
  referenceLevels:z.array(structure).optional(),detectedStructures:z.array(structure).optional(),
  dataSource:source,isDemo:z.literal(false),limitations:strings,evidence:strings,modelProvider:z.string().optional(),modelFallback:z.literal(false).optional(),
  context:z.never().optional(),trade:z.never().optional(),policyEvaluation:z.never().optional(),
}).passthrough();
const referenceMarket = z.object({symbol:z.string(),interval,source,capturedAt:unix,snapshotId:z.string().regex(/^[0-9a-f]{64}$/),candles:z.array(candle).min(60).max(500)}).strict().describe('SMT实际使用的参考币冻结K线；不与主图snapshotId混用。缺失表示参考不可用');
const publicAnalysis = z.object({requestId:z.string().uuid(),mode:z.enum(['rules','model']),analysis,content:z.string().describe('Markdown 分析正文'),evidence:z.array(evidence),referenceMarket:referenceMarket.optional()}).strict();
const market = z.object({
  symbol:z.string(),interval,candles:z.array(candle).min(60).max(500),source,isDemo:z.literal(false),updatedAt:unix,warning:z.string().optional(),
  ticker:z.object({price,change:finite.describe('涨跌百分数，例如 1.5 表示 +1.5%'),high:price,low:price,volume:finite.nonnegative(),window:z.enum(['24h','sample']).optional(),observedAtMs:finite.int().positive().optional()}).strict(),
  orderbook:z.object({bids:z.array(z.tuple([price,finite.nonnegative()])),asks:z.array(z.tuple([price,finite.nonnegative()]))}).strict().optional().describe('可选现货订单簿；每行 [市场原报价币价格,基础币数量]；缺失不会以空白值冒充'),
  indicators:z.object({...indicatorValues,series:z.record(z.string(),z.array(z.object({time:unix,value:finite}).strict()))}).strict(),
  market:savedMarketMetadataSchema.shape.market,
  quality:savedMarketMetadataSchema.shape.quality,
  provenance:savedMarketMetadataSchema.shape.provenance,
  priceScale:savedMarketMetadataSchema.shape.priceScale,
}).passthrough();
const derivatives = derivativesSchema;
const provenance = z.object({source,market:z.literal('spot'),symbol:z.string(),interval,snapshotId:z.string().regex(/^[0-9a-f]{64}$/),capturedAt:iso,lastCandleOpenAt:unix,lastCandleMayBeOpen:z.literal(true),isDemo:z.literal(false)}).strict();
const envelope = {schemaVersion:z.literal('1.0'),requestId:z.string().uuid(),generatedAt:iso,warnings:strings};

/** One public contract is shared by the REST service, MCP outputs and OpenAPI. */
export const researchResponseSchemas = {
  market:z.object({...envelope,provenance,data:market}).strict(),
  derivatives:z.object({...envelope,data:derivatives}).strict(),
  evidence:z.object({...envelope,provenance,data:publicAnalysis.extend({mode:z.literal('rules')})}).strict(),
  analysis:z.object({...envelope,provenance,data:publicAnalysis.extend({mode:z.literal('model')})}).strict(),
};
export const researchResponseComponentNames = {market:'MarketResponse',derivatives:'DerivativesResponse',evidence:'EvidenceResponse',analysis:'AnalysisResponse'} as const;

export function researchResponseJsonSchemas() {
  return Object.fromEntries(Object.entries(researchResponseSchemas).map(([kind,schema])=>{
    const {$schema:_dialect,...json}=z.toJSONSchema(schema,{target:'draft-2020-12'});
    return [researchResponseComponentNames[kind as keyof typeof researchResponseSchemas],json];
  }));
}
