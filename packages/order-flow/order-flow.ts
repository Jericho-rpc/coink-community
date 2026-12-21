import type { OrderFlowSnapshot, OrderFlowSource, FootprintOptions } from '../../shared/order-flow.ts';
import { flowDivergenceLabel } from '../../shared/order-flow.ts';

export { summarizeChartTrades } from '../../shared/order-flow-sample.ts';
export type { OrderFlowTrade } from '../../shared/order-flow.ts';
export type OrderFlowProvider = (symbol: string, source: OrderFlowSource, asOfMs?: number, signal?: AbortSignal,
  footprintOptions?: FootprintOptions, identity?: {base: string; quote: string}) => Promise<OrderFlowSnapshot>;

export function flowEvidence(flow?: OrderFlowSnapshot): string[] {
  if (!flow || flow.status !== 'available') return [flow?.reason ?? '没有可用主动成交数据，本轮 Delta/CVD 未知。'];
  const number = (n: number) => n !== 0 && Math.abs(n) < .000001 ? n.toExponential(3) : n.toLocaleString('en-US', { maximumFractionDigits: 6 });
  const utc = (n: number) => new Date(n).toISOString();
  const collected = flow.coverage === 'collected-session';
  const footprint = flow.footprint;
  const footprintEvidence = footprint?.status === 'available' ? [`逐价足迹另覆盖 ${utc(footprint.firstTradeMs)} 至 ${utc(footprint.lastTradeMs)} 的${footprint.records}条成交；${footprint.barSeconds}秒分组、价格间隔${number(footprint.priceStep)}。${footprint.signalsAvailable ? `样本内达到${footprint.imbalanceRatio}:1对角阈值的买/卖价行分别${footprint.bars.reduce((n, b) => n + b.cells.filter(c => c.buyImbalance).length, 0)}/${footprint.bars.reduce((n, b) => n + b.cells.filter(c => c.sellImbalance).length, 0)}个；不是趋势确认。` : '数据断档或滞后，暂停失衡识别。'}`, ...footprint.warnings] : [footprint?.reason ?? '本轮未保存逐价足迹。'];
  const structure = flow.structure;
  const structureEvidence = structure?.status === 'available' ? [`价格/CVD结构另覆盖 ${utc(structure.firstTradeMs)} 至 ${utc(structure.lastTradeMs)} 的${structure.records}条成交；${structure.barSeconds}秒分组。${structure.reason}`, ...structure.divergences.map(d => `${flowDivergenceLabel(d)}${d.status === 'invalidated' ? '已失效' : '候选'}：价格 ${number(d.from.price)} → ${number(d.to.price)}，对应极值成交时CVD ${number(d.from.cvd)} → ${number(d.to.cvd)} ${flow.unit}；可观测于 ${utc(d.observedAtMs)}${d.invalidatedAtMs ? `，后续价格${d.direction === 'bullish' ? '跌破第二低点' : '突破第二高点'}，按本地规则失效于 ${utc(d.invalidatedAtMs)}` : ''}。${d.kind === 'hidden' ? '未独立验证既有趋势，不代表趋势延续。' : ''}不等于反转或入场确认。`), ...structure.warnings] : [structure?.reason ?? '本轮未保存价格/CVD结构。'];
  return [`${flow.source.toUpperCase()} ${flow.symbol} ${collected ? '本次持续采集段' : '近期'}${flow.sampleKind === 'aggregate-trades' ? '聚合' : ''}成交样本${flow.records}条，${utc(flow.firstTradeMs)} 至 ${utc(flow.lastTradeMs)}；截止 ${utc(flow.asOfMs)}，获取于 ${utc(flow.fetchedAtMs)}。`,
    `主动买入 ${number(flow.buyVolume)} ${flow.unit}，主动卖出 ${number(flow.sellVolume)} ${flow.unit}；样本 Delta（买减卖）${number(flow.delta)} ${flow.unit}，占样本总量 ${(flow.deltaRatio * 100).toFixed(2)}%。`,
    `${collected ? '采集段' : '样本'}CVD从0累计，末值 ${number(flow.delta)} ${flow.unit}；按 ${flow.bucketSeconds} 秒分桶。成交额差 ${number(flow.quoteDelta)} ${flow.quoteUnit ?? 'USDT'} 是主动买卖成交额之差，不是资金净流入。`, ...flow.warnings, ...footprintEvidence, ...structureEvidence];
}

export function orderFlowForModel(flow?: OrderFlowSnapshot) {
  if (flow?.status !== 'available') return flow;
  const footprint = flow.footprint?.status === 'available' ? (() => {
    const { priceLevels: _levels, bars, ...summary } = flow.footprint;
    return { ...summary, bars: bars.map(({ cells, ...bar }) => ({ ...bar, imbalanceCells: cells.filter(c => c.buyImbalance || c.sellImbalance) })) };
  })() : flow.footprint;
  const structure = flow.structure?.status === 'available' ? (() => {
    const { path: _path, bars, ...summary } = flow.structure;
    return { ...summary, barCount: bars.length, completeBars: bars.filter(b => b.closed && !b.partialStart).length };
  })() : flow.structure;
  const { audit: _audit, ...summary } = flow;
  return { ...summary, footprint, structure };
}

export function flowDirectionScore(flow?: OrderFlowSnapshot) {
  return flow?.status === 'available' && !flow.idGapDetected && flow.records >= 20 && flow.asOfMs - flow.lastTradeMs <= 30_000 && flow.lastTradeMs - flow.firstTradeMs >= 1000 && (flow.coverage !== 'collected-session' || flow.collection.health === 'live') ? flow.deltaRatio * 3 : 0;
}
