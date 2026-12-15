import type { AvailableOrderFlow, FlowAuditTrade, OrderFlowAudit } from './order-flow.ts';

export const orderFlowAuditLimit = 1000 as const;
export const orderFlowTradeId = /^[\w-]{1,80}$/;
const numericId = /^(?:0|[1-9]\d{0,29})$/;
const compareTrades = (a: Pick<FlowAuditTrade,'timeMs' | 'id'>, b: Pick<FlowAuditTrade,'timeMs' | 'id'>) => {
  if (a.timeMs !== b.timeMs) return a.timeMs - b.timeMs;
  const aNumeric = numericId.test(a.id), bNumeric = numericId.test(b.id);
  if (aNumeric !== bNumeric) return aNumeric ? -1 : 1;
  if (aNumeric && a.id.length !== b.id.length) return a.id.length - b.id.length;
  return a.id < b.id ? -1 : a.id > b.id ? 1 : 0;
};
export function createOrderFlowAudit(trades: FlowAuditTrade[], totalRecords: number): OrderFlowAudit {
  const ordered = [...trades].sort(compareTrades);
  return { schema: 1, scope: ordered.length === totalRecords && ordered.length <= orderFlowAuditLimit ? 'whole-sample' : 'recent-subset', limit: orderFlowAuditLimit,
    trades: ordered.slice(-orderFlowAuditLimit).map(t=>({...t})) };
}
export const orderFlowSideBasis = (source: AvailableOrderFlow['source']) => source === 'binance'
  ? 'Binance m 表示买方是否为挂单方：true 为主动卖出，false 为主动买入；不按价格涨跌推断。'
  : source === 'bybit' ? 'Bybit Buy 为主动买入，Sell 为主动卖出。'
  : 'OKX side 为主动成交方：buy 为主动买入，sell 为主动卖出；不按价格涨跌推断。';
type AuditTotals = { records: number; buyVolume: number; sellVolume: number; delta: number; buyQuote: number; sellQuote: number; quoteDelta: number };
type AuditRead = { status: 'available'; audit: OrderFlowAudit; totals: AuditTotals } | { status: 'legacy' | 'invalid'; reason: string };
const object = (v: unknown): v is Record<string, unknown> => !!v && typeof v === 'object' && !Array.isArray(v);
const positiveTime = (v: unknown): v is number => typeof v === 'number' && Number.isSafeInteger(v) && v > 0 && v <= 8_640_000_000_000_000;
const positiveNumber = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v) && v > 0;
const close = (a: number,b: number,scale: number) => Number.isFinite(a) && Number.isFinite(b) && Math.abs(a-b) <= Math.max(Math.abs(a),Math.abs(b),Math.abs(scale),Number.MIN_VALUE)*Number.EPSILON*256;

/** Check the saved sample against its own totals; this does not authenticate exchange data. */
export function readOrderFlowAudit(flow: AvailableOrderFlow): AuditRead {
  if (flow.audit === undefined) return { status: 'legacy', reason: '此快照未保存逐笔追溯样本；原汇总可查看，无法据此逐笔复核主动方向。' };
  const invalid = (): AuditRead => ({ status: 'invalid', reason: '成交追溯样本与汇总不一致，暂停显示本轮订单流；请刷新数据。' });
  const value: unknown = flow.audit;
  if (!object(value) || value.schema !== 1 || value.limit !== orderFlowAuditLimit || !['whole-sample','recent-subset'].includes(String(value.scope)) || !Array.isArray(value.trades) || value.trades.length > orderFlowAuditLimit
    || flow.schema !== 1 || !['binance','okx','bybit'].includes(flow.source) || !Number.isSafeInteger(flow.records) || flow.records < 1 || !positiveTime(flow.asOfMs) || !positiveTime(flow.fetchedAtMs)
    || !positiveTime(flow.firstTradeMs) || !positiveTime(flow.lastTradeMs) || flow.firstTradeMs > flow.lastTradeMs || flow.lastTradeMs > flow.asOfMs || value.trades.length > flow.records) return invalid();
  const totals: AuditTotals = { records: value.trades.length, buyVolume: 0, sellVolume: 0, delta: 0, buyQuote: 0, sellQuote: 0, quoteDelta: 0 };
  const seen = new Set<string>();
  let previous: FlowAuditTrade | undefined;
  for (const row of value.trades) {
    if (!object(row) || typeof row.id !== 'string' || !orderFlowTradeId.test(row.id) || seen.has(row.id) || !positiveTime(row.timeMs)
      || row.timeMs < flow.firstTradeMs || row.timeMs > flow.lastTradeMs || row.timeMs > flow.asOfMs || !positiveNumber(row.price) || !positiveNumber(row.quantity)
      || !Number.isFinite(row.price*row.quantity) || !['buy','sell'].includes(String(row.side))) return invalid();
    if (previous && compareTrades(row as FlowAuditTrade, previous) <= 0) return invalid();
    seen.add(row.id);
    const trade = row as FlowAuditTrade, quote = trade.price * trade.quantity;
    if (trade.side === 'buy') { totals.buyVolume += trade.quantity; totals.buyQuote += quote; }
    else { totals.sellVolume += trade.quantity; totals.sellQuote += quote; }
    totals.delta += (trade.side === 'buy' ? 1 : -1)*trade.quantity;
    totals.quoteDelta += (trade.side === 'buy' ? 1 : -1)*quote;
    previous = trade;
  }
  const volume = flow.buyVolume+flow.sellVolume, quote = flow.buyQuote+flow.sellQuote;
  if (![...Object.values(totals),flow.buyVolume,flow.sellVolume,flow.buyQuote,flow.sellQuote,flow.delta,flow.quoteDelta,flow.deltaRatio,volume,quote].every(Number.isFinite)
    || flow.buyVolume < 0 || flow.sellVolume < 0 || flow.buyQuote < 0 || flow.sellQuote < 0 || volume <= 0 || quote <= 0
    || !close(flow.delta,flow.buyVolume-flow.sellVolume,volume) || !close(flow.quoteDelta,flow.buyQuote-flow.sellQuote,quote)
    || !close(flow.deltaRatio,flow.delta/volume,1) || totals.buyVolume > flow.buyVolume && !close(totals.buyVolume,flow.buyVolume,volume)
    || totals.sellVolume > flow.sellVolume && !close(totals.sellVolume,flow.sellVolume,volume)
    || totals.buyQuote > flow.buyQuote && !close(totals.buyQuote,flow.buyQuote,quote) || totals.sellQuote > flow.sellQuote && !close(totals.sellQuote,flow.sellQuote,quote)) return invalid();
  if (value.scope === 'whole-sample') {
    if (totals.records !== flow.records || !value.trades.length || value.trades[0].timeMs !== flow.firstTradeMs || previous!.timeMs !== flow.lastTradeMs
      || !close(totals.buyVolume,flow.buyVolume,volume) || !close(totals.sellVolume,flow.sellVolume,volume) || !close(totals.delta,flow.delta,volume)
      || !close(totals.buyQuote,flow.buyQuote,quote) || !close(totals.sellQuote,flow.sellQuote,quote) || !close(totals.quoteDelta,flow.quoteDelta,quote)) return invalid();
  } else if (totals.records >= flow.records) return invalid();
  // Bind the chart's Delta/CVD to the same saved sample and cutoff as the table.
  if (!Number.isSafeInteger(flow.bucketSeconds) || flow.bucketSeconds < 1 || !Array.isArray(flow.buckets) || !flow.buckets.length || flow.buckets.length > flow.records) return invalid();
  let records = 0, buy = 0, sell = 0, cvd = 0, quoteCvd = 0, priorTime = -1;
  const bucketMs = flow.bucketSeconds * 1000;
  const samples = new Map<number, AuditTotals>();
  for (const trade of value.trades as FlowAuditTrade[]) {
    const time = Math.floor(trade.timeMs / bucketMs) * bucketMs;
    const sample = samples.get(time) ?? { records: 0, buyVolume: 0, sellVolume: 0, delta: 0, buyQuote: 0, sellQuote: 0, quoteDelta: 0 };
    sample.records++; sample[trade.side === 'buy' ? 'buyVolume' : 'sellVolume'] += trade.quantity;
    sample.quoteDelta += (trade.side === 'buy' ? 1 : -1) * trade.price * trade.quantity;
    samples.set(time, sample);
  }
  for (const bucket of flow.buckets) {
    if (!object(bucket) || !Number.isSafeInteger(bucket.timeMs) || bucket.timeMs < 0 || bucket.timeMs % bucketMs || bucket.timeMs <= priorTime
      || bucket.timeMs < Math.floor(flow.firstTradeMs / bucketMs) * bucketMs || bucket.timeMs > flow.lastTradeMs
      || !Number.isSafeInteger(bucket.records) || bucket.records < 1 || ![bucket.buyVolume,bucket.sellVolume,bucket.delta,bucket.cvd,bucket.quoteDelta,bucket.quoteCvd].every(Number.isFinite)
      || bucket.buyVolume < 0 || bucket.sellVolume < 0 || !close(bucket.delta,bucket.buyVolume-bucket.sellVolume,volume)) return invalid();
    records += bucket.records; buy += bucket.buyVolume; sell += bucket.sellVolume; cvd += bucket.delta; quoteCvd += bucket.quoteDelta;
    if (!close(bucket.cvd,cvd,volume) || !close(bucket.quoteCvd,quoteCvd,quote)) return invalid();
    const sample = samples.get(bucket.timeMs);
    if (value.scope === 'whole-sample') {
      if (!sample || sample.records !== bucket.records || !close(sample.buyVolume,bucket.buyVolume,volume) || !close(sample.sellVolume,bucket.sellVolume,volume)
        || !close(sample.quoteDelta,bucket.quoteDelta,quote)) return invalid();
    } else if (sample && (sample.records > bucket.records || sample.buyVolume > bucket.buyVolume && !close(sample.buyVolume,bucket.buyVolume,volume)
      || sample.sellVolume > bucket.sellVolume && !close(sample.sellVolume,bucket.sellVolume,volume))) return invalid();
    samples.delete(bucket.timeMs); priorTime = bucket.timeMs;
  }
  if (samples.size || records !== flow.records || !close(buy,flow.buyVolume,volume) || !close(sell,flow.sellVolume,volume)
    || !close(cvd,flow.delta,volume) || !close(quoteCvd,flow.quoteDelta,quote)) return invalid();
  return { status: 'available', audit: value as OrderFlowAudit, totals };
}

export function orderFlowAuditExport(flow: AvailableOrderFlow) {
  const read = readOrderFlowAudit(flow);
  if (read.status !== 'available') throw new Error(read.reason);
  return { schema: 'coink.order-flow-audit.v1', symbol: flow.symbol, source: flow.source, coverage: flow.coverage, sampleKind: flow.sampleKind,
    asOfMs: flow.asOfMs, fetchedAtMs: flow.fetchedAtMs, firstTradeMs: flow.firstTradeMs, lastTradeMs: flow.lastTradeMs, unit: flow.unit,
    total: { records: flow.records, buyVolume: flow.buyVolume, sellVolume: flow.sellVolume, delta: flow.delta, buyQuote: flow.buyQuote, sellQuote: flow.sellQuote, quoteDelta: flow.quoteDelta },
    audit: { ...read.audit, totals: read.totals }, sideBasis: orderFlowSideBasis(flow.source), formula: 'Delta = 主动买量 - 主动卖量；成交额差 = 主动买成交额 - 主动卖成交额。',
    scopeNote: read.audit.scope === 'whole-sample' ? '覆盖本次汇总的全部去重成交样本，不代表交易所全部成交。' : '仅保留近期子集，子集数量与量差单独计算，不能复算整个采集段累计。' };
}
