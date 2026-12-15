import { scenarioContextIssue } from '../shared/analysis-scenarios.ts';
import { screenshotCoordinateIssue } from '../shared/attachment-evidence.ts';
import { createHash, randomUUID } from 'node:crypto';
import { z } from 'zod';
import { closedContinuousBars, findPivots } from './market-geometry.ts';
import { declinesChartAnnotations, drawingFocusedRequest } from './intent.ts';
import { chartSelectionMarkdown, focusedChartContext } from './chart-report.ts';
import { drawingSources } from '../shared/drawing-provenance.ts';
import { kindNames } from './chart-evidence.ts';
import { schoolDrawingPlan } from './chart-schools.ts';
import { chartEditClauses, planChartEdits } from './chart-edit.ts';
import { drawingRequestBody, isChartExplanationRequest, preservesDrawingLayer } from '../shared/chart-edit.ts';
import { matchesChanCenterRequest, matchesChanSegmentRequest, matchesHarmonicRequest, harmonicFamily, chanSegmentLevel, requestedChanCenterLevels, requestedChanSegmentLevels, requestedChanMovementLevels, requestedStructureKinds, unsupportedWyckoffRequests, matchesWyckoffRequest, matchesChartPatternRequest, unsupportedChartPatternRequests, matchesElliottRequest, matchesChanRequest, matchesSupportedDrawingRequest, unsupportedDrawingRequests } from '../shared/chart-request.ts';
import { analysisSnapshotIssue } from '../shared/market-time.ts';
import { analysisTimeDisplay, type AnalysisTimeSettings } from './analysis-time.ts';
import { chartSnapshotValues } from '../shared/chart-snapshot.ts';
import { deskRequestSchema } from '../shared/desk-review.ts';
import { savedMarketIdentitySchema } from '../shared/market-metadata.ts';
import { marketRequestMatches, marketSymbolSchema } from '../shared/market-symbol.ts';
import { chartSourceMatches } from '../shared/chart.ts';
import { readExplicitChartPrices } from '../shared/chart-price.ts';
import { requestedLineExtent } from '../shared/line-request.ts';
import { FreeDrawingRequestError, readFreeDrawingRequest, stripDrawingQuotes, type FreeDrawingRequest } from '../shared/free-drawing-request.ts';
import { drawingLineExtentIssue, lineExtents, orderedLinePoints } from '../shared/line-geometry.ts';
import type { Analysis, MarketData, Session } from '../shared/types.ts';
import type { AiDrawing, ChartEvidence, ChartOperation, ChartSnapshotInput, ChartState, ChartStructure } from '../shared/chart.ts';
import { chartSelectionReceiptSchema, chartSelectionReceiptsSchema } from '../shared/chart-selection.ts';
import { formatPrice } from '../shared/price-format.ts';
import { chartEditObjects } from '../shared/chart-edit-receipt.ts';
import type { ChartEditStep } from '../shared/chart.ts';
import { summarizeChartTrades } from './order-flow.ts';
import { orderFlowTradeId } from '../shared/order-flow-audit.ts';

const point = z.object({ time: z.number().int().positive().max(1e11), open: z.number().finite().positive(), high: z.number().finite().positive(), low: z.number().finite().positive(), close: z.number().finite().positive(), volume: z.number().finite().nonnegative() }).strict().refine(c => c.high >= Math.max(c.open, c.close) && c.low <= Math.min(c.open, c.close), 'K线高低价不合法');
const capture = z.object({ capturedAt: z.number().int().positive().max(1e11), candles: z.array(point).min(1).max(1000) });
const trade = z.object({ id: z.string().regex(orderFlowTradeId), time: z.number().int().positive(), price: z.number().finite().positive(), size: z.number().finite().positive(), side: z.enum(['buy', 'sell']) }).strict();
const clientMarketIdentity = savedMarketIdentitySchema.refine(market => market.type === 'perpetual' || market.exchangeSymbol === (market.exchange === 'okx' ? `${market.base}-${market.quote}` : `${market.base}${market.quote}`), '交易所现货标识须与基础币和计价币对应');
const referenceSnapshot = capture.extend({ symbol: marketSymbolSchema, market: clientMarketIdentity }).strict();
function chartSeriesIssue(snapshot: Pick<ChartSnapshotInput, 'interval' | 'capturedAt' | 'candles'>) {
  if (snapshot.candles.some((c, i) => i > 0 && c.time <= snapshot.candles[i - 1].time)) return 'K线必须按时间严格递增';
  return analysisSnapshotIssue(snapshot) || (!chartSnapshotValues(snapshot.candles) ? 'K线统计或指标数值无效，请刷新行情后重新发送' : undefined);
}

export const chartSnapshotSchema = z.object({
  ...capture.shape, symbol: marketSymbolSchema, interval: z.enum(['1m', '5m', '15m', '1h', '4h', '1d', '1w', '1M']), source: z.enum(['binance', 'okx', 'bybit', 'demo']), isDemo: z.boolean(),
  market: clientMarketIdentity.optional(), snapshotToken: z.string().uuid().optional(),
  // Keep the opt-in inside this strict envelope: older servers must reject an
  // evidence-only request rather than strip its mode and run ordinary chat.
  desk: deskRequestSchema.optional(),
  trades: z.array(trade).max(500).optional(), reference: referenceSnapshot.optional(),
  visibleRange: z.object({ from: z.number().finite(), to: z.number().finite() }).strict().refine(r => r.to >= r.from).optional(),
}).strict().refine(s => s.isDemo === (s.source === 'demo'), '行情来源与演示标识不匹配')
  .superRefine((snapshot, context) => {
    const { market, trades, reference } = snapshot;
    const issue = chartSeriesIssue(snapshot);
    if (issue) context.addIssue({ code: 'custom', message: issue });
    if (market && (market.exchange !== snapshot.source || !marketRequestMatches(snapshot, market.unifiedSymbol)))
      context.addIssue({ code: 'custom', path: ['market'], message: '市场身份与图表交易对或交易所不一致' });
    if (trades?.length && (!market || market.type !== 'spot' || market.quote !== 'USDT' || new Set(trades.map(row => row.id)).size !== trades.length
      || trades.some((row, i) => row.time > snapshot.capturedAt * 1000 || !Number.isFinite(row.price * row.size) || i > 0 && row.time < trades[i - 1].time)))
      context.addIssue({ code: 'custom', path: ['trades'], message: '主动成交样本必须属于同一现货 USDT 市场，按时间排序，编号唯一并止于图表采集时间' });
    if (reference) {
      const referenceIssue = chartSeriesIssue({ ...reference, interval: snapshot.interval });
      if (referenceIssue || !market || reference.market.exchange !== market.exchange || reference.market.type !== market.type || reference.market.quote !== market.quote
        || reference.market.base === market.base || !marketRequestMatches(reference, reference.market.unifiedSymbol) || Math.abs(reference.capturedAt - snapshot.capturedAt) > 90)
        context.addIssue({ code: 'custom', path: ['reference'], message: referenceIssue ?? 'SMT 参考必须是同交易所、同类型、同计价币的不同交易对，采集时间差不超过 90 秒' });
    }
  });

export function marketFromChart(snapshot: ChartSnapshotInput, symbol: string, interval: string, receivedAt = Math.floor(Date.now() / 1000)): MarketData {
  if (snapshot.symbol !== symbol || snapshot.interval !== interval) throw new Error('图表快照与请求品种/周期不匹配');
  const issue = analysisSnapshotIssue(snapshot, Math.min(snapshot.capturedAt, receivedAt));
  if (issue) throw new Error(issue);
  if (!['binance', 'okx', 'bybit', 'demo'].includes(snapshot.source) || snapshot.isDemo !== (snapshot.source === 'demo')) throw new Error('行情来源与演示标识不匹配');
  const values = chartSnapshotValues(snapshot.candles);
  if (!values) throw new Error('图表快照的K线统计或指标数值无效');
  const candles = snapshot.candles.map(c => ({ ...c }));
  const market = snapshot.market, trades = snapshot.trades;
  const orderFlow = market?.type === 'spot' && market.quote === 'USDT' && trades?.length
    ? summarizeChartTrades(trades.map(row => ({ id: row.id, timeMs: row.time, price: row.price, quantity: row.size, side: row.side })), symbol, market.base, market.exchange, Math.min(snapshot.capturedAt, receivedAt) * 1000, receivedAt * 1000)
    : undefined;
  return { symbol, interval: snapshot.interval, candles, source: snapshot.source, isDemo: snapshot.isDemo, updatedAt: Math.min(snapshot.capturedAt, receivedAt),
    ...values, ...(market ? { market: structuredClone(market) } : {}), ...(orderFlow ? { orderFlow } : {}),
    provenance: { adapter: 'client-snapshot', adapterVersion: '1', endpoint: '', verification: 'user-provided', snapshotId: createHash('sha256').update(JSON.stringify({ symbol, interval, source: snapshot.source, marketId: market?.id, capturedAt: snapshot.capturedAt, candles })).digest('hex'), fetchedAt: receivedAt },
    warning: '行情来自用户提交的图表快照，未经服务端核验。报价统计只覆盖提交的 K 线窗口。' };
}

export function referenceFromChart(snapshot: ChartSnapshotInput): MarketData | undefined {
  const reference = snapshot.reference;
  return reference && marketFromChart({ ...reference, interval: snapshot.interval, source: reference.market.exchange, isDemo: false }, reference.symbol, snapshot.interval);
}

const anchors = z.array(z.string().max(100)).min(1).max(64);
const color = z.string().regex(/^#[0-9a-fA-F]{6}$/);
export const appendsStructures = (message: string) => {
  const parsed = chartEditClauses(message);
  return preservesDrawingLayer(message) || parsed.preservations.length > 0 || Boolean(parsed.commands.length && parsed.drawings.length)
    || parsed.clauses.some(clause => /补画|加上|增加|\badd\b|\balso\s+(?:draw|plot|mark|annotate)\b/i.test(clause));
};
function specifiedPrices(message: string) {
  const result = readExplicitChartPrices(message);
  if (result.issue) throw new Error(result.issue);
  return [...new Set(result.prices.map(price => price.value))];
}
const operationSchema = z.discriminatedUnion('action', [
  z.object({ action: z.literal('create'), type: z.enum(['horizontal', 'trend', 'rectangle', 'arrow', 'text', 'path']), anchors, label: z.string().max(120), color: color.optional(), lineExtent: z.enum(lineExtents).optional() }).strict(),
  z.object({ action: z.literal('update'), id: z.string().max(100), anchors: anchors.optional(), label: z.string().max(120).optional(), color: color.optional(), lineStyle: z.enum(['solid', 'dashed']).optional(), lineWidth: z.number().int().min(1).max(4).optional(), hidden: z.boolean().optional() }).strict(),
  z.object({ action: z.literal('remove'), id: z.string().max(100) }).strict(),
]);
const { $schema: _operationSchemaVersion, ...chartOperationParameters } = z.toJSONSchema(z.union(operationSchema.options), { target: 'draft-7' });
export const chartTools = [
  { type: 'function', function: { name: 'select_chart_structures', description: '从已预载的 chart.structures（或再次读取的 get_chart_context.structures）选择结构ID并准备绘图；判定、子类型、层级、方向和父结构遵守系统中的当前流派规则及结构元数据。只选择用户要求且未排除的结构，不存在或尚未支持时不替代、不补造。自主选取有证据的结构，遵守maxDrawings；同一patternId要求成组的边界必须一起选择。replace=true替换当前会话AI层，普通新分析用true，补画用false；补画保留旧图形及原计算来源，不更新原判定或重复叠画。可在analysis中同时提交完整中文Markdown回答，服务器校验所选结构及文字后才会采用；没有匹配结构时用空ids并解释有效数据中未匹配的原因。', parameters: { type: 'object', properties: { ids: { type: 'array', items: { type: 'string' }, maxItems: 12 }, replace: { type: 'boolean' }, analysis: { type: 'string', minLength: 1, maxLength: 8000, description: '基于本次所选结构的完整分析，包括真实形成依据、待观察条件与局限；只称图形已准备。不能编造价位、状态或数值概率。' }, reason: { type: 'string', minLength: 1, maxLength: 2000, description: '面向用户的简短选择理由；说明为何选择这些候选，空ids时说明未匹配原因与仍可观察的资料。不能把规则形成说明冒称内部推理。' } }, required: ['ids', 'replace'], additionalProperties: false } } },
  { type: 'function', function: { name: 'get_chart_context', description: '可选：再次读取服务器已预载的本轮冻结K线、可见范围、已计算证据锚点及已有AI图形ID；不含手绘对象，不会刷新或重新抓取行情。', parameters: { type: 'object', properties: {}, additionalProperties: false } } },
  { type: 'function', function: { name: 'apply_chart_operations', description: '准备AI图形增改删。新增只能引用用户明确给出的价位或明确要求的两个确认拐点；自动结构必须使用select_chart_structures。禁止猜价格/屏幕坐标，禁止移动或重组已有计算结构的锚点；用户明确移动水平线由本地指令处理。改删仅限本轮已选择的图形，并须引用其ID；历史图形使用独立编辑请求。水平线/文字1锚点，趋势线/箭头/矩形2锚点，path为2至64锚点。支持更新颜色、虚实线、线宽、隐藏状态。', parameters: { type: 'object', properties: { operations: { type: 'array', minItems: 1, maxItems: 16, items: chartOperationParameters } }, required: ['operations'], additionalProperties: false } } },
];

// The saved series is for replay. Tools already expose the authoritative
// candles once at the top level; do not duplicate them inside snapshot metadata.
export function chartForModel(state: ChartState) {
  const { candles: _savedSeries, ...snapshot } = state.snapshot;
  return { ...state, snapshot, drawingSources: drawingSources(state) };
}

export class ChartRun {
  state: ChartState;
  evidence: ChartEvidence[] = [];
  readonly disabled: boolean;
  editOnly = false;
  handledLocally = false;
  modelDrew = false;
  hasImageAttachment = false;
  readonly combiningEditsAndDrawing: boolean;
  private lastTouched?: string;
  private recentTargetIds: string[] = [];
  private preserveExisting = false;
  private drawingMessage: string;
  private localAnchorEdits = new Set<string>();
  private previousChart?: ChartState;
  constructor(readonly market: MarketData, readonly analysis: Analysis, session: Session, readonly runId: string, readonly message: string, snapshot?: ChartSnapshotInput) {
    this.drawingMessage = drawingRequestBody(message);
    const parsed = chartEditClauses(message);
    this.combiningEditsAndDrawing = Boolean(parsed.commands.length && parsed.drawings.length || parsed.drawings.length > 1);
    this.disabled = declinesChartAnnotations(message) || isChartExplanationRequest(message);
    const chartHistory = session.messages.flatMap(m => m.analysis?.chart?.symbol === market.symbol && m.analysis.chart.interval === market.interval ? [m.analysis.chart] : []);
    const latestChart = chartHistory.at(-1);
    const previous = chartHistory.findLast(chart => chartSourceMatches(chart, market));
    const latestEdit = chartHistory.findLast(chart => chartSourceMatches(chart, market) && chart.changes.length);
    this.recentTargetIds = [...new Set((latestEdit?.changes ?? []).filter(c => c.action !== 'remove' && previous?.objects.some(d => d.id === c.id)).map(c => c.id))];
    this.lastTouched = this.recentTargetIds.length === 1 ? this.recentTargetIds[0] : undefined;
    this.previousChart = previous;
    if (latestChart && !previous && appendsStructures(message)) throw new Error('交易所或市场类型已改变。请切回原市场补画，或发起一次新分析。');
    this.state = { schema: 1, sessionId: session.id, symbol: market.symbol, interval: market.interval, revision: (latestChart?.revision ?? 0) + 1, runId,
      snapshotId: createHash('sha256').update(JSON.stringify({ symbol: market.symbol, interval: market.interval, source: market.source, isDemo: market.isDemo, capturedAt: market.updatedAt, candles: market.candles, marketId: market.market?.id, visibleRange: snapshot?.visibleRange })).digest('hex'),
      objects: structuredClone(previous?.objects ?? []),
      selectionReceipts: previous?.selectionReceipts !== undefined ? structuredClone(previous.selectionReceipts) : undefined,
      changes: [], notices: latestChart && latestChart !== previous ? ['交易所或市场类型已改变，本轮仅使用当前市场的图形。'] : [],
      snapshot: { source: market.source, isDemo: market.isDemo, capturedAt: market.updatedAt, firstTime: market.candles[0].time, lastTime: market.candles.at(-1)!.time, candleCount: market.candles.length, candles: structuredClone(market.candles), visibleRange: snapshot?.visibleRange,
        ...(market.market ? { market: structuredClone(market.market) } : {}), ...(market.quality ? { quality: structuredClone(market.quality) } : {}), ...(market.provenance ? { provenance: structuredClone(market.provenance) } : {}), ...(market.priceScale ? { priceScale: structuredClone(market.priceScale) } : {}), ticker: structuredClone(market.ticker) } };
    if (analysis.scenarioContext) {
      analysis.scenarioContext = { ...analysis.scenarioContext, snapshotId: this.state.snapshotId };
      const issue = scenarioContextIssue({ ...analysis, chart: this.state });
      if (issue) throw new Error(issue);
    }
    const latest = market.candles.at(-1)!;
    const add = (kind: ChartEvidence['kind'], label: string, time: number, price: number) => { const id = `e${this.evidence.length + 1}`; this.evidence.push({ id, kind, label, point: { time, price } }); return id; };
    if (analysis.referenceLevels) for (const level of analysis.referenceLevels) {
      add(level.kind === 'support' ? 'support' : 'resistance', `通用确认价位 · ${level.label}`, level.points[0].time, level.points[0].price);
    } else {
      analysis.support.forEach((p, i) => add('support', `规则支撑 ${i + 1}`, latest.time, p));
      analysis.resistance.forEach((p, i) => add('resistance', `规则阻力 ${i + 1}`, latest.time, p));
    }
    const closed = closedContinuousBars(market);
    for (const pivot of findPivots(closed).slice(-40)) add(pivot.kind, `已收盘确认${pivot.kind === 'low' ? '低' : '高'}点`, closed[pivot.index].time, pivot.price);
    add('close', '快照末根参考价（收盘状态见观察口径）', latest.time, latest.close);
    for (const p of analysis.chartPatterns ?? []) { add('pattern', p.label ?? '规则形态起点', p.first.time, p.first.price); add('pattern', p.label ?? '规则形态终点', p.second.time, p.second.price); }
    // Only explicit price phrases become user anchors; unrelated numbers are not prices.
    const anchorMessage = parsed.clauses.filter(clause => !parsed.preservations.includes(clause)).join('，');
    for (const price of specifiedPrices(stripDrawingQuotes(anchorMessage))) add('user', '用户指定价位（非计算信号）', latest.time, price);
    const plan = schoolDrawingPlan(market, analysis, this.drawingMessage, this.state.objects.flatMap(o => o.structureId ? [o.structureId] : []));
    this.preserveExisting = plan.preserveExisting;
    this.state.structures = plan.structures;
    this.state.drawingMethod = plan.drawing;
    this.state.notices.push(...plan.notices);
    for (const structure of this.state.structures) structure.points.forEach((point, i) => this.evidence.push({ id: structure.evidenceIds[i], kind: 'pattern', label: structure.label + ' · ' + structure.explanation, point }));
  }
  context(timeSettings: AnalysisTimeSettings = {}) {
    const focused = drawingFocusedRequest(this.message, this.analysis.intent);
    const view = focused ? focusedChartContext(this.state) : chartForModel(this.state);
    const ids = new Set(view.structures?.flatMap(structure => structure.evidenceIds));
    const anchors = new Map(view.structures?.flatMap(structure => structure.evidenceIds.map((id, index) =>
      [id, { structureId: structure.id, label: structure.label + ' · ' + (structure.pointLabels?.[index] ?? `点${index + 1}`) }] as const)));
    const evidence = (focused ? this.evidence.filter(item => ids.has(item.id) || item.kind === 'user' || item.kind === 'close') : this.evidence)
      .map(item => { const anchor = anchors.get(item.id); return anchor ? { ...item, ...anchor } : item; });
    const requested = requestedStructureKinds(this.drawingMessage, this.analysis.method);
    const allowedIds = this.disabled || this.preserveExisting ? [] : (view.structures ?? [])
      .filter(structure => !this.candidateSelectionIssue(structure, requested)).map(structure => structure.id);
    return { snapshot: view.snapshot, snapshotId: this.state.snapshotId, timeDisplay: analysisTimeDisplay(timeSettings, view.snapshot.capturedAt), school: this.analysis.method, symbol: this.market.symbol, interval: this.market.interval, candles: this.market.candles, evidence, structures: view.structures, drawingMethod: view.drawingMethod, drawings: view.objects, notices: view.notices, drawingSources: drawingSources(this.state, view.objects), selection: { replace: !appendsStructures(this.message), allowedIds }, maxObjects: 48, disabled: this.disabled };
  }
  // The model sees the same per-structure eligibility enforced by select().
  // Keep the full catalog for analysis; eligibility does not waive group rules.
  private candidateSelectionIssue(s: ChartStructure, requested: ChartStructure['kind'][]): string | undefined {
    if (this.auxiliaryRequest()) return '本轮明确请求辅助图形，不能用计算结构替代。';
    if (this.analysis.method === '威科夫' && !requested.length && unsupportedWyckoffRequests(this.drawingMessage).length) return '所请求的威科夫事件尚未实现，不能换画其他事件。';
    if (this.analysis.method === '图表形态学' && !requested.length && unsupportedChartPatternRequests(this.drawingMessage).length) return '所请求的图表形态尚未实现，不能换画其他形态。';
    if (requested.length && !requested.includes(s.kind)) return '选中了用户未要求的类别，请只选择本问题明确请求的结构。';
    if (!requested.includes('chan-movement') && s.kind === 'chan-movement') return '递归走势候选须由用户明确请求，不能替代默认笔、线段或中枢。';
    if (!requested.includes('chan-excursion') && s.kind === 'chan-excursion') return '离开与回试路径须由用户明确请求，不能替代默认笔、线段或中枢。';
    if (!matchesChanCenterRequest(s, this.drawingMessage, 1)) return '选中了用户未要求的中枢输入层级；中枢默认采用第一层线段，笔中枢与其他层不能替代。';
    if (!matchesChanRequest(s, this.drawingMessage)) return '选中了用户排除的缠论结构，或用已有结构替代了尚未实现的背驰、买卖点或走势类型。';
    if (!matchesSupportedDrawingRequest(s, this.drawingMessage, this.analysis.method)) return '所选结构不属于明确支持的独立请求，不能替代尚未实现的功能。';
    if (!matchesChanSegmentRequest(s, this.drawingMessage)) return '选中了用户未要求的线段递归层级；不能用其他层线段替代。';
    if (!matchesWyckoffRequest(s, this.drawingMessage)) return '选中了用户排除的威科夫事件。';
    if (!matchesChartPatternRequest(s, this.drawingMessage)) return '选中了用户排除的图表形态。';
    if (!matchesElliottRequest(s, this.drawingMessage)) return '选中了已排除或尚未支持的波浪类型；不能用外层候选或摆动冒充完整浪型。';
    if (!matchesHarmonicRequest(s, this.drawingMessage)) return '选中了用户未要求或已排除的谐波类型；不能用其他类型替代。';
  }
  select(raw: unknown, source: 'model' | 'local-rule' = 'local-rule') {
    if (this.disabled) throw new Error('本轮禁止图形操作');
    if (this.auxiliaryRequest()) throw new FreeDrawingRequestError('本轮明确请求辅助图形，不能用计算结构替代。');
    if (this.preserveExisting) throw new Error('所请求功能尚未实现，本轮保留现有图形，不能替换或清空。');
    const input = z.object({ ids: z.array(z.string()).max(12), replace: z.boolean(), analysis: z.string().trim().min(1).max(8000).optional(), reason: z.string().trim().min(1).max(2000).optional() }).strict().parse(raw);
    if (!input.replace && !appendsStructures(this.message)) throw new Error('新分析必须使用 replace=true 选择本轮结构；仅用户明确要求补画时才可保留旧图层。');
    if (input.replace && appendsStructures(this.message)) throw new Error('用户要求补画或保留旧图层，必须使用 replace=false；不能清空原有图形。');
    const ids = [...new Set(input.ids)];
    const selected = ids.map(id => { const structure = this.state.structures?.find(s => s.id === id); if (!structure) throw new Error('未知结构ID，必须先读取当前图表上下文'); return structure; });
    if (selected.length > (this.state.drawingMethod?.maxDrawings ?? 10)) throw new Error('本轮超出绘图预算；请减少所选结构，避免堆叠图形。');
    const requested = requestedStructureKinds(this.drawingMessage, this.analysis.method);
    for (const structure of selected) {
      const issue = this.candidateSelectionIssue(structure, requested);
      if (issue) throw new Error(issue);
    }
    if (['道氏理论', '道氏'].includes(this.analysis.method) && (!requested.length || requested.includes('swing'))) {
      const recommended = new Set(this.state.drawingMethod?.recommendedIds ?? []);
      const missing = this.state.structures?.filter(structure => structure.kind === 'swing' && recommended.has(structure.id) && !ids.includes(structure.id));
      if (missing?.length) throw new Error(`当前快照已有所请求的${missing.map(structure => structure.label).join('、')}，必须一并选择；不能只画水平价位或声称没有连接依据。`);
    }
    if (selected.some(s => s.kind === 'elliott-correction' && selected.some(z => z.kind === 'elliott-zigzag' && JSON.stringify(z.points) === JSON.stringify(s.points)))) throw new Error('接续ABC与独立锯齿在这里是同一条真实路径，请选择其中一项，不要重复叠画。');
    if (selected.some(s => s.elliottSubdivision?.parentKind === 'abc-outer' && selected.some(z => z.elliottSubdivision?.parentKind === 'zigzag-outer' && JSON.stringify(z.points) === JSON.stringify(s.points)))) throw new Error('接续ABC与独立锯齿的内部路径重合，请保留同一父结构的一份子路径。');
    if (this.analysis.method === '缠论' && requested.length) {
      const recommendedIds = new Set(this.state.drawingMethod?.recommendedIds ?? []);
      const available = new Set(this.state.structures?.filter(structure => recommendedIds.has(structure.id)).map(structure => structure.kind));
      const missing = requested.filter(kind => available.has(kind) && !selected.some(structure => structure.kind === kind));
      if (missing.length) throw new Error(`当前快照已有用户明确要求的${missing.map(kind => kindNames[kind]).join('、')}，必须一并选择，不能遗漏或声称没有匹配结构。请参考 drawingMethod.recommendedIds。`);
      const requestedLevels: Partial<Record<ChartStructure['kind'], number[]>> = {
        'chan-segment': requestedChanSegmentLevels(this.drawingMessage),
        'chan-center': requestedChanCenterLevels(this.drawingMessage),
        'chan-excursion': requestedChanCenterLevels(this.drawingMessage),
        'chan-movement': requestedChanMovementLevels(this.drawingMessage),
      };
      const layer = (structure: ChartStructure) => structure.chanSegment?.level ?? structure.chanExcursion?.center.unitLevel
        ?? structure.chanCenter?.unitLevel ?? structure.chanMovement?.level;
      const omitted = this.state.structures?.filter(structure => {
        const levels = requestedLevels[structure.kind], value = layer(structure);
        return recommendedIds.has(structure.id) && value !== undefined && levels?.includes(value)
          && !selected.some(chosen => chosen.kind === structure.kind && layer(chosen) === value);
      });
      if (omitted?.length) throw new Error('当前快照已有用户明确要求的多个缠论层级，必须覆盖各个可用层级；不能只选择其中一层。请参考 drawingMethod.recommendedIds。');
    }
    for (const structure of selected) if (structure.flag) {
      const parts = selected.filter(s => s.flag?.patternId === structure.flag!.patternId).map(s => s.flag!.part);
      if (!(['pole', 'upper', 'lower'] as const).every(part => parts.includes(part))) throw new Error('旗形或三角旗须同时选择同一patternId的旗杆、上沿和下沿，不能只画其中一条线。');
    }
    for (const structure of selected) if (structure.triplePattern) {
      const parts = selected.filter(s => s.triplePattern?.patternId === structure.triplePattern!.patternId).map(s => s.triplePattern!.part);
      if (!(['shape', 'neck'] as const).every(part => parts.includes(part))) throw new Error('三重顶底须同时选择同一patternId的五点路径和水平颈线，不能省略形态依据。');
    }
    for (const structure of selected) if (structure.rectanglePattern) {
      const parts = selected.filter(s => s.rectanglePattern?.patternId === structure.rectanglePattern!.patternId).map(s => s.rectanglePattern!.part);
      if (!(['upper', 'lower'] as const).every(part => parts.includes(part))) throw new Error('矩形形态须同时选择同一patternId的上沿和下沿，不能用单根水平线替代。');
    }
    for (const structure of selected) if (structure.cupHandle) {
      const parts = selected.filter(s => s.cupHandle?.patternId === structure.cupHandle!.patternId).map(s => s.cupHandle!.part);
      if (!(['shape', 'rim'] as const).every(part => parts.includes(part))) throw new Error('杯柄须同时选择同一patternId的真实轮廓和杯沿阻力，不能省略杯或柄的依据。');
    }
    for (const structure of selected) if (structure.invertedCupHandle) {
      const parts = selected.filter(s => s.invertedCupHandle?.patternId === structure.invertedCupHandle!.patternId).map(s => s.invertedCupHandle!.part);
      if (!(['shape', 'rim'] as const).every(part => parts.includes(part))) throw new Error('倒杯柄须同时选择同一patternId的实际轮廓和右沿支撑，不能省略柄高测算依据。');
    }
    for (const structure of selected) if (structure.roundingBottom) {
      const parts = selected.filter(s => s.roundingBottom?.patternId === structure.roundingBottom!.patternId).map(s => s.roundingBottom!.part);
      if (!(['shape', 'resistance'] as const).every(part => parts.includes(part))) throw new Error('圆弧底须同时选择同一patternId的实际轮廓和起跌高点阻力，不能省略确认边界。');
    }
    for (const structure of selected) if (structure.roundingTop) {
      const parts = selected.filter(s => s.roundingTop?.patternId === structure.roundingTop!.patternId).map(s => s.roundingTop!.part);
      if (!(['shape', 'support'] as const).every(part => parts.includes(part))) throw new Error('圆弧顶须同时选择同一patternId的实际轮廓和起涨低点支撑，不能省略确认边界。');
    }
    for (const structure of selected) if (structure.envelopePattern) {
      const g = structure.envelopePattern;
      const parts = selected.filter(s => s.envelopePattern?.patternId === g.patternId).map(s => s.envelopePattern!.part);
      const required = g.family === 'diamond' ? ['upper-left', 'lower-left', 'upper-right', 'lower-right'] : ['upper', 'lower'];
      if (!required.every(part => parts.includes(part as typeof g.part))) throw new Error('扩散须同时选择双边，钻石须同时选择同一patternId的四边；不能省略形成依据。');
    }
    const additions = input.replace ? selected : selected.filter(s => !this.state.objects.some(d => d.structureId === s.id));
    const objects: AiDrawing[] = additions.map(s => {
      const previous = this.state.objects.find(d => d.structureId === s.id);
      return { ...previous, id: previous?.id ?? 'ai:' + createHash('sha256').update(this.state.sessionId + ':' + s.id).digest('hex').slice(0, 24), type: s.type, points: structuredClone(s.points), label: s.label, color: previous?.color ?? s.color, evidenceIds: s.evidenceIds, structureId: s.id, evidenceSnapshot: { snapshotId: this.state.snapshotId, capturedAt: this.state.snapshot.capturedAt }, category: s.kind, explanation: s.explanation, status: s.status, assessment: s.assessment, basis: s.basis, smc: structuredClone(s.smc), region: structuredClone(s.region), priceAction: structuredClone(s.priceAction), trendLine: structuredClone(s.trendLine), fractalKind: s.fractalKind, pointLabels: s.pointLabels, comparison: s.comparison, gann: s.gann, gannBox: structuredClone(s.gannBox), gannSquareNine: structuredClone(s.gannSquareNine), gannTimeCycles: structuredClone(s.gannTimeCycles), chanCenter: structuredClone(s.chanCenter), chanCandleCenter: structuredClone(s.chanCandleCenter), chanSegment: structuredClone(s.chanSegment), chanStroke: structuredClone(s.chanStroke), chanMovement: structuredClone(s.chanMovement), chanExcursion: structuredClone(s.chanExcursion), harmonic: structuredClone(s.harmonic), headShoulders: structuredClone(s.headShoulders), doublePattern: structuredClone(s.doublePattern), triplePattern: structuredClone(s.triplePattern), wyckoffBreakout: structuredClone(s.wyckoffBreakout), triangle: structuredClone(s.triangle), wedge: structuredClone(s.wedge), flag: structuredClone(s.flag), rectanglePattern: structuredClone(s.rectanglePattern), cupHandle: structuredClone(s.cupHandle), invertedCupHandle: structuredClone(s.invertedCupHandle), roundingBottom: structuredClone(s.roundingBottom), roundingTop: structuredClone(s.roundingTop), envelopePattern: structuredClone(s.envelopePattern), elliott: structuredClone(s.elliott), elliottSubdivision: structuredClone(s.elliottSubdivision), originRunId: previous?.originRunId ?? this.runId, updatedRunId: this.runId };
    });
    const next = input.replace ? objects : [...this.state.objects, ...objects];
    if (next.length > 48) throw new Error('图形数量超出上限');
    const reason = source === 'model' ? input.reason ?? null
      : '按所选流派的本地推荐策略及请求范围选择规则候选；候选形成依据见各结构记录。这不是模型选择或收益判断。';
    const receipt = chartSelectionReceiptSchema.parse({ schema: 1, runId: this.runId, snapshotId: this.state.snapshotId,
      source, method: this.analysis.method, selectedIds: ids, replace: input.replace, objectIds: objects.map(object => object.id),
      reasonStatus: source === 'local-rule' ? 'rule-policy' : reason === null ? 'not-provided' : 'provided', reason });
    const retainedIds = new Set(next.filter(object => !objects.some(updated => updated.id === object.id)).map(object => object.id));
    const receipts = chartSelectionReceiptsSchema.parse([...(this.state.selectionReceipts ?? []).filter(item => item.runId === this.runId || item.objectIds.some(id => retainedIds.has(id))), receipt]);
    for (const previous of this.state.objects) if (!next.some(d => d.id === previous.id)) this.state.changes.push({ action: 'remove', id: previous.id, label: previous.label });
    for (const object of objects) {
      const previous = this.state.objects.find(d => d.id === object.id);
      if (!previous || JSON.stringify({ ...previous, updatedRunId: '' }) !== JSON.stringify({ ...object, updatedRunId: '' })) this.state.changes.push({ action: previous ? 'update' : 'create', id: object.id, label: object.label });
    }
    this.state.objects = next;
    this.state.selectionReceipts = receipts;
    if (!input.replace && additions.length < selected.length) this.state.notices.push('部分所选结构已有原标注，本轮沿用原图形及计算来源，没有重复叠画或更新原判定。');
    return { prepared: true, objects: structuredClone(next), drawingSources: drawingSources(this.state), changes: this.state.changes };
  }
  recommended() {
    const requested = requestedStructureKinds(this.drawingMessage, this.analysis.method);
    const chosen = (this.state.drawingMethod?.recommendedIds ?? []).flatMap(id => this.state.structures?.find(s => s.id === id) ?? []);
    for (const kind of requested) if (!chosen.some(s => s.kind === kind)) this.state.notices.push(`当前已收盘样本没有符合规则的${kindNames[kind]}，未补造图形。`);
    return chosen;
  }
  apply(raw: unknown): { prepared: true; objects: AiDrawing[]; drawingSources: ReturnType<typeof drawingSources>; changes: ChartState['changes'] } {
    if (this.disabled) throw new Error('用户要求不要画图，本轮禁止图形操作');
    if (this.preserveExisting && !this.editOnly && !this.auxiliaryRequest()) throw new Error('所请求功能尚未实现，本轮保留现有AI图层，不执行替代操作。');
    const allowedKinds = new Set(this.state.structures?.map(s => s.kind));
    if (!this.editOnly && !this.handledLocally && !appendsStructures(this.message) && this.state.objects.some(d => (d.category && !allowedKinds.has(d.category)) || (d.basis && d.basis.method !== this.analysis.method))) throw new Error('已有图层包含其他流派结构；请先用select_chart_structures替换为当前流派，不能通过编辑沿用不兼容图形。');
    const { operations } = z.object({ operations: z.array(operationSchema).min(1).max(16) }).strict().parse(raw);
    const objects = structuredClone(this.state.objects), changes: ChartState['changes'] = [];
    for (const op of operations) {
      const index = 'id' in op ? objects.findIndex(d => d.id === op.id) : -1;
      if (op.action !== 'create' && index < 0) throw new Error('图形不存在或不属于当前会话AI层');
      if (op.action === 'update' && op.anchors && objects[index].planLevel) throw new Error('计划线绑定原计算记录，不能单独移动价位；请修改计划条件并重新测算。');
      if (op.action !== 'create' && !this.editOnly && !this.handledLocally && objects[index].updatedRunId !== this.runId) throw new Error('只能修改本轮选择的图形；保留的历史图形未重新验证，请用独立编辑指令修改原图。');
      if (op.action === 'remove') { const [item] = objects.splice(index, 1); changes.push({ action: 'remove', id: item.id, label: item.label }); continue; }
      const type = op.action === 'create' ? op.type : objects[index].type;
      const reanchored = op.action === 'update' && op.anchors !== undefined;
      if (reanchored && !this.localAnchorEdits.has(JSON.stringify([op.id, ...op.anchors!]))) throw new Error('不能移动或重组已有计算结构的锚点；只有明确指定目标和价位的水平线移动指令可以调整几何，调整后不再保留原结构判定。');
      if (op.action === 'update' && !reanchored && op.label !== undefined && op.label !== objects[index].label && (objects[index].structureId || objects[index].category || objects[index].basis || objects[index].status)) throw new Error('计算结构的名称与确认描述由规则结果确定，不能通过改名改变判定；可修改颜色、线型、线宽和显隐。');
      if (op.action === 'create') {
        const request = this.auxiliaryRequest();
        if (!request || type !== request.type) throw new FreeDrawingRequestError('新增图形的类型必须与用户明确请求一致；自动结构请使用结构选择工具。');
        const permitted = this.auxiliaryAnchors(request);
        const expected = type === 'trend' ? [...permitted].sort((a,b)=>a.point.time-b.point.time) : permitted;
        const actual = type === 'trend' ? [...op.anchors].sort((a,b)=>(this.evidence.find(e=>e.id===a)?.point.time??0)-(this.evidence.find(e=>e.id===b)?.point.time??0)) : op.anchors;
        const authorized = type === 'horizontal' ? actual.length === 1 && expected.some(e=>e.id===actual[0])
          : JSON.stringify(actual) === JSON.stringify(expected.map(e=>e.id));
        if (!authorized || op.label !== request.label || (op.lineExtent ?? (type==='horizontal'?'infinite':type==='trend'?'segment':undefined)) !== request.lineExtent)
          throw new FreeDrawingRequestError('图形锚点、方向、延伸范围和文字必须与本步骤明确授权的内容一致。');
      }
      let points = op.anchors?.map(id => { const e = this.evidence.find(x => x.id === id); if (!e) throw new Error('未知证据锚点'); return { ...e.point }; }) ?? objects[index].points;
      if (type === 'path' ? points.length < 2 : points.length !== (type === 'horizontal' || type === 'text' ? 1 : 2)) throw new Error('图形锚点数量不匹配');
      if (points.some(p => !Number.isFinite(p.time) || !Number.isFinite(p.price) || p.price <= 0)) throw new Error('无效锚点');
      if ((type === 'trend' || type === 'arrow') && points[0].time === points[1].time) throw new Error('趋势线两个锚点时间不能相同');
      if (op.action === 'create' && type === 'trend') points = orderedLinePoints(points[0], points[1]);
      if (op.action === 'create') {
        const issue = drawingLineExtentIssue({ type, lineExtent: op.lineExtent });
        if (issue) throw Error(issue);
      }
      if (type === 'rectangle' && (points[0].time === points[1].time || points[0].price === points[1].price)) throw new Error('矩形不能退化为线');
      const previous = objects[index];
      const fractalKind = previous?.fractalKind ?? (previous?.category === 'chan-fractal' ? /顶/.test(previous.label) ? 'high' : /底/.test(previous.label) ? 'low' : undefined : undefined);
      const segmentLevel = previous?.category === 'chan-segment' ? chanSegmentLevel(previous) : undefined;
      const chanSegment = previous?.chanSegment ?? (segmentLevel !== undefined ? { kind: 'feature-sequence' as const, level: segmentLevel, segments: [] } : undefined);
      // Reanchored auxiliary geometry starts from core fields only. Copying a
      // computed drawing would retain its confirmation or future proof metadata.
      const drawing: AiDrawing = { ...(op.anchors ? {} : previous), id: op.action === 'create' ? randomUUID() : op.id, type, points, label: reanchored ? '用户调整价位' : op.label ?? previous.label, color: op.color ?? previous?.color ?? '#5277d5', evidenceIds: op.anchors ?? previous.evidenceIds, originRunId: previous?.originRunId ?? this.runId, updatedRunId: this.runId, ...(op.action === 'update' ? { lineStyle: op.lineStyle ?? previous.lineStyle, lineWidth: op.lineWidth ?? previous.lineWidth, hidden: op.hidden ?? previous.hidden } : {}), ...(reanchored ? { explanation: '按用户明确指定价位调整的辅助水平线；原流派判定、确认状态和评分已撤下。' } : {}) };
      if (op.action === 'create') drawing.explanation = '按用户明确请求创建的辅助图形；坐标与文字沿用本步骤授权内容，不代表流派结构确认、评分或交易信号。';
      if (op.action === 'create' && (type === 'trend' || type === 'horizontal')) drawing.lineExtent = op.lineExtent ?? (type === 'horizontal' ? 'infinite' : 'segment');
      if (!op.anchors) {
        drawing.fractalKind = fractalKind;
        drawing.chanSegment = chanSegment;
        const family = previous?.category === 'harmonic' ? harmonicFamily(previous) : undefined;
        drawing.harmonic = previous?.harmonic ?? (family ? { family } : undefined);
      }
      if (op.action === 'create' && objects.some(d => d.type === type && d.label === drawing.label && (type !== 'trend' && type !== 'horizontal' || (d.lineExtent ?? (type === 'horizontal' ? 'infinite' : 'segment')) === drawing.lineExtent) && JSON.stringify(d.points) === JSON.stringify(points))) continue;
      if (op.action === 'create') objects.push(drawing); else objects[index] = drawing;
      changes.push({ action: op.action, id: drawing.id, label: drawing.label });
    }
    if (objects.length > 48 || this.state.changes.length + changes.length > 80) throw new Error('本轮图形数量超出上限');
    this.state.objects = objects; this.state.changes.push(...changes);
    return { prepared: true, objects: structuredClone(objects), drawingSources: drawingSources(this.state), changes };
  }
  /** Prepare explicit chart operations. Research selections belong to the model. */
  prepareOperations() {
    if (this.disabled) { this.state.notices.push('本轮没有修改图形；已有AI图形保留。'); this.handledLocally = true; return; }
    if (this.analysis.intent === 'strategy' && this.analysis.trade?.calculation
      && /(?:画|标注|标出|绘制|\bdraw\b|\bplot\b)[^。；;\n]{0,100}(?:入场|止损|止盈|计划|\bentry\b|\bstop\b|\btargets?\b)|(?:入场|止损|止盈|计划|\bentry\b|\bstop\b|\btargets?\b)[^。；;\n]{0,100}(?:画|标注|标出|绘制|\bdraw\b|\bplot\b)/i.test(this.message)) {
      this.select({ids:this.recommended().map(s=>s.id),replace:!appendsStructures(this.message)});
      const t=this.analysis.trade, time=this.market.candles.at(-1)!.time;
      const levels=[{role:'entry' as const,price:t.entry,name:'参考入场',color:'#5277d5'}, {role:'stop' as const,price:t.stopLoss,name:'测算止损',color:'#d65d66'},
        ...t.takeProfits.map((tp,i)=>({role:'target' as const,targetIndex:i,price:tp.price,name:`测算目标${i+1} · ${formatPrice(tp.allocation*100)}%`,color:'#399975'}))];
      this.state.objects=this.state.objects.filter(object=>!object.planLevel);
      for (const level of levels) {
        const id=`plan:${this.runId}:${level.role}:${'targetIndex' in level?level.targetIndex:''}`;
        const drawing:AiDrawing={id,type:'horizontal',points:[{time,price:level.price}],label:`${t.directionSource==='user-request'?'假设计划':'条件预案'} · ${level.name} ${formatPrice(level.price)}`,color:level.color,
          evidenceIds:[id],originRunId:this.runId,updatedRunId:this.runId,evidenceSnapshot:{snapshotId:this.state.snapshotId,capturedAt:this.state.snapshot.capturedAt},
          status:'tentative',lineStyle:'dashed',lineWidth:1,explanation:'来自本轮同一份冻结交易计划，属于假设价位和风险测算；不是流派结构确认、预测目标或成交指令。',
          planLevel:{schema:1,requestId:this.runId,role:level.role,...('targetIndex' in level?{targetIndex:level.targetIndex}:{}),price:level.price}};
        this.state.objects.push(drawing);this.state.changes.push({action:'create',id,label:drawing.label});
      }
      if(this.state.objects.length>48)throw new Error('计划价位与原图合计超过图形上限，请减少图层后重试。');
      this.state.notices.push('虚线计划价位直接引用本轮冻结计算；与流派结构分开，均未确认入场。改变条件需重新测算，不能单独移动计划线。');
      this.handledLocally=true;return;
    }
    if (this.combiningEditsAndDrawing) { this.runOrderedActions(); return; }
    const apply = (operations: ChartOperation[]) => { for (let i = 0; i < operations.length; i += 16) this.apply({ operations: operations.slice(i, i + 16) }); };
    const edit = planChartEdits(this.message, this.analysis.method, this.state.objects, this.evidence, this.analysis.price, this.lastTouched, this.recentTargetIds);
    if (edit.handled) {
      this.editOnly = edit.editOnly; this.handledLocally = true;
      const original = structuredClone(this.state);
      this.state.notices.push(...edit.notices);
      if (edit.rejected) { this.recordEditReceipt(original, edit.steps, 'rejected'); return; }
      this.localAnchorEdits = new Set(edit.operations.flatMap(op => op.action === 'update' && op.anchors ? [JSON.stringify([op.id, ...op.anchors])] : []));
      let stepIndex = 0, offset = 0;
      try {
        for (; stepIndex < edit.steps.length; stepIndex++) {
          const count = edit.steps[stepIndex].operationCount;
          apply(edit.operations.slice(offset, offset + count)); offset += count;
        }
        if (this.state.changes.length > 80) throw new Error('本轮图形操作超过80项，整组操作未执行。');
        this.recordEditReceipt(original, edit.steps, 'prepared');
      } catch (error) {
        this.state = original;
        const reason = error instanceof Error ? error.message : '图形操作失败。';
        this.state.notices.push(reason + ' 整组操作已取消，图形已恢复到修改前。');
        this.recordEditReceipt(original, edit.steps.map((step, index) => index === stepIndex ? { ...step, status: 'failed', note: reason }
          : step.status === 'protected' || step.status === 'unchanged' || step.status === 'declined' ? step
          : { ...step, status: index < stepIndex ? 'cancelled' : 'not-executed', note: index < stepIndex ? '整组回滚，未保留此步修改。' : '前一步失败，未执行。' }), 'rejected');
      }
      finally { this.localAnchorEdits.clear(); }
      return;
    }
    if (this.preserveExisting && !this.auxiliaryRequest()) {
      this.handledLocally = true;
      this.state.notices.push('本轮未修改现有AI图层；保留的图形不表示所请求功能已完成。');
      return;
    }
    this.drawLocally(false);
  }
  private runOrderedActions() {
    const parsed = chartEditClauses(this.message), original = structuredClone(this.state);
    const originalMessage = this.drawingMessage, originalPreserve = this.preserveExisting;
    const originalEvidence = structuredClone(this.evidence), originalTouched = this.lastTouched;
    const originalRecentIds = [...this.recentTargetIds];
    const catalog = new Map(this.state.structures?.map(structure => [structure.id, structure]));
    const drawnIds = new Set<string>(), conventions = new Set(this.state.drawingMethod?.notices);
    this.editOnly = true; this.handledLocally = true;
    try {
      for (const clause of parsed.clauses) {
        const changeStart = this.state.changes.length;
        if (parsed.commands.includes(clause)) {
          const edit = planChartEdits([clause, ...parsed.preservations].join('，'), this.analysis.method, this.state.objects, this.evidence, this.analysis.price, this.lastTouched, this.recentTargetIds);
          if (edit.rejected) throw new Error(edit.notices.join(' '));
          this.state.notices.push(...edit.notices);
          this.localAnchorEdits = new Set(edit.operations.flatMap(op => op.action === 'update' && op.anchors ? [JSON.stringify([op.id, ...op.anchors])] : []));
          for (let i = 0; i < edit.operations.length; i += 16) this.apply({ operations: edit.operations.slice(i, i + 16) });
          this.localAnchorEdits.clear();
        } else if (parsed.drawings.includes(clause)) {
          this.drawingMessage = [clause, ...parsed.negations].join('，');
          const plan = schoolDrawingPlan(this.market, this.analysis, this.drawingMessage, this.state.objects.flatMap(object => object.structureId ? [object.structureId] : []));
          if (!this.auxiliaryRequest() && (plan.preserveExisting || unsupportedDrawingRequests(this.drawingMessage, this.analysis.method).length)) throw new Error('补画包含尚未实现的结构。');
          this.preserveExisting = false;
          this.state.structures = plan.structures; this.state.drawingMethod = plan.drawing;
          this.state.notices.push(...plan.notices);
          for (const notice of plan.notices) conventions.add(notice);
          for (const structure of plan.structures) {
            catalog.set(structure.id, structure);
            structure.points.forEach((point, index) => {
              if (!this.evidence.some(item => item.id === structure.evidenceIds[index])) this.evidence.push({ id: structure.evidenceIds[index], kind: 'pattern', label: structure.label + ' · ' + structure.explanation, point });
            });
          }
          for (const id of this.drawLocally()) drawnIds.add(id);
        }
        if (this.state.changes.length > 80) throw new Error('本轮图形操作超过80项。');
        const clauseChanges = this.state.changes.slice(changeStart);
        const touched = [...new Set(clauseChanges.filter(change => change.action !== 'remove' && this.state.objects.some(object => object.id === change.id)).map(change => change.id))];
        this.recentTargetIds = clauseChanges.length ? touched : this.recentTargetIds.filter(id => this.state.objects.some(object => object.id === id));
        this.lastTouched = this.recentTargetIds.length === 1 ? this.recentTargetIds[0] : undefined;
      }
      const recommendedIds = [...drawnIds].filter(id => this.state.objects.some(object => object.structureId === id));
      this.state.structures = [...catalog.values()];
      if (original.drawingMethod) this.state.drawingMethod = { ...original.drawingMethod, recommendedIds, maxDrawings: Math.max(original.drawingMethod.maxDrawings, recommendedIds.length), notices: [...conventions] };
      this.state.notices = [...new Set(this.state.notices)];
    } catch (error) {
      this.state = original; this.evidence = originalEvidence; this.lastTouched = originalTouched; this.recentTargetIds = originalRecentIds;
      const message = (error instanceof Error ? error.message : '图形操作失败。').replace(/\s*本轮未改变图形。/g, '');
      const detail = message.includes('整组') ? message : message + ' 整组编辑与补画未执行。';
      if (error instanceof FreeDrawingRequestError) throw new FreeDrawingRequestError(detail);
      throw new Error(detail);
    } finally {
      this.drawingMessage = originalMessage; this.preserveExisting = originalPreserve; this.localAnchorEdits.clear();
    }
  }
  private auxiliaryRequest() {
    return this.disabled ? undefined : readFreeDrawingRequest(this.drawingMessage, this.analysis.method, this.market.candles.at(-1)!.time);
  }
  private auxiliaryAnchors(request: FreeDrawingRequest): ChartEvidence[] {
    const imageIssue = !request.pivot ? screenshotCoordinateIssue(this.drawingMessage, this.hasImageAttachment) : undefined;
    if (imageIssue) throw new FreeDrawingRequestError(imageIssue);
    if (request.pivot) {
      const selected = this.evidence.filter(e=>e.kind===request.pivot).slice(-2);
      if (selected.length !== 2) throw new FreeDrawingRequestError('样本中不足两个已收盘确认拐点，未猜测连线或创建替代图形。');
      return selected;
    }
    return request.points!.map(point=>{
      const existing = this.evidence.find(e=>e.kind==='user'&&e.point.time===point.time&&e.point.price===point.price);
      if (existing) return existing;
      const evidence: ChartEvidence = {id:`e${this.evidence.length+1}`,kind:'user',label:'用户指定时间与价位（非计算信号）',point:{...point}};
      this.evidence.push(evidence); return evidence;
    });
  }
  private drawLocally(selectStructures=true): string[] {
    if (/射线|\bray\b/i.test(stripDrawingQuotes(this.drawingMessage)) && !requestedLineExtent(this.drawingMessage, this.analysis.method)) throw new FreeDrawingRequestError('请明确射线方向；目前支持向右射线，需要两个时间不同的锚点。未创建替代图形。');
    const request = this.auxiliaryRequest();
    if (request) {
      const original = structuredClone(this.state), originalEvidence = structuredClone(this.evidence);
      this.handledLocally = true;
      try {
        const anchors = this.auxiliaryAnchors(request);
        const groups = request.type === 'horizontal' ? anchors.map(anchor=>[anchor]) : [anchors];
        const operations: ChartOperation[] = groups.map(group=>({action:'create',type:request.type,anchors:group.map(e=>e.id),label:request.label,...(request.lineExtent?{lineExtent:request.lineExtent}:{})}));
        for (let i=0;i<operations.length;i+=16) this.apply({operations:operations.slice(i,i+16)});
      } catch(error) { this.state=original; this.evidence=originalEvidence; throw error; }
      return [];
    }
    if (this.analysis.method === '缠论' && /(?:最近|最后).{0,5}(?:两个|两|2).{0,5}(?:低点|高点)/.test(this.drawingMessage)) {
      this.handledLocally = true;
      if (this.combiningEditsAndDrawing) throw new Error('两个同向高点或低点的连线不是缠论笔，整组编辑与补画未执行。');
      this.state.notices.push('两个同向高点或低点的连线不是缠论笔；请选择“画出缠论笔”以连接有效顶底分型。'); return [];
    }
    if (!selectStructures) return [];
    const selected = this.recommended();
    if (this.combiningEditsAndDrawing && (!selected.length || requestedStructureKinds(this.drawingMessage, this.analysis.method).some(kind => !selected.some(structure => structure.kind === kind)))) throw new Error('原图样本没有全部所请求的补画结构，整组编辑与补画未执行。');
    this.select({ ids: selected.map(s => s.id), replace: !appendsStructures(this.message) });
    return selected.map(structure => structure.id);
  }
  private recordEditReceipt(before: ChartState, steps: ChartEditStep[], status: 'prepared' | 'rejected') {
    this.state.editReceipt = { schema: 1, status, steps: structuredClone(steps),
      before: { revision: this.previousChart?.revision ?? before.revision - 1, runId: this.previousChart?.runId, objects: chartEditObjects(before.objects) },
      after: { revision: this.state.revision, runId: this.runId, objects: chartEditObjects(this.state.objects) } };
  }
  summary(includeNotices = true) {
    const changes = this.state.changes;
    const receipt = this.state.editReceipt;
    const labels = { prepared: '已准备', protected: '保持原样', unchanged: '无需修改', declined: '按要求跳过', cancelled: '整组取消', failed: '失败', 'not-executed': '未执行' };
    const steps = receipt?.steps.map((step, index) => `${index + 1}. ${step.command.replace(/[\r\n]+/g, ' ')}：${labels[step.status]}${step.note ? '；' + step.note : ''}`).join('\n');
    return [`### 图表操作`, receipt?.status === 'rejected' ? '整组操作未提交，所有图形及对象版本保持原样。' : `本轮已准备 ${changes.filter(c => c.action === 'create').length} 项新增、${changes.filter(c => c.action === 'update').length} 项更新、${changes.filter(c => c.action === 'remove').length} 项移除；实际显示结果见图表状态。`, steps, receipt ? '展开“逐步结果与改前改后对象”可核对完整ID、属性和对象版本。' : '', ...(includeNotices ? this.state.notices : []), chartSelectionMarkdown(this.state), '仅操作当前会话的 AI 标注，保留手绘。'].filter(Boolean).join('\n\n');
  }
}
