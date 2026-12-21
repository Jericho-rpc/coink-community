import type { OrderFlowSnapshot, OrderFlowSource, OrderFlowTrade, FlowBucket, FootprintOptions } from './order-flow.ts';
import { buildOrderFlowFootprint } from './order-flow-footprint.ts';
import { buildOrderFlowStructure } from './order-flow-structure.ts';
import { createOrderFlowAudit, orderFlowTradeId } from './order-flow-audit.ts';

type LiveFlowSource = Exclude<OrderFlowSource, 'demo'>;
type SampleOptions = FootprintOptions & { fromBrowser?: boolean; publicBinanceQuote?: string };
const failed = (symbol: string, source: OrderFlowSource, asOfMs: number, fetchedAtMs: number, reason: string): OrderFlowSnapshot => ({ schema: 1, symbol, source, asOfMs, fetchedAtMs, status: 'unavailable', reason });

/** Aggregate the exact trade sample submitted with the chart. */
export function summarizeChartTrades(trades: OrderFlowTrade[], symbol: string, base: string, source: LiveFlowSource, asOfMs: number, fetchedAtMs: number, options: SampleOptions = {}): OrderFlowSnapshot {
  const ordered = trades.filter(t => t.timeMs <= asOfMs).sort((a, b) => a.timeMs - b.timeMs);
  if (!ordered.length) return failed(symbol, source, asOfMs, fetchedAtMs, '暂无可用主动成交。');
  if (ordered.some(row => !orderFlowTradeId.test(row.id) || !Number.isSafeInteger(row.timeMs) || row.timeMs <= 0 || !Number.isFinite(row.price) || row.price <= 0
    || !Number.isFinite(row.quantity) || row.quantity <= 0 || row.side !== 'buy' && row.side !== 'sell') || new Set(ordered.map(row => row.id)).size !== ordered.length)
    return failed(symbol, source, asOfMs, fetchedAtMs, '收到无效成交样本。');
  const firstTradeMs = ordered[0].timeMs, lastTradeMs = ordered.at(-1)!.timeMs;
  if (asOfMs - lastTradeMs > 30_000) return failed(symbol, source, asOfMs, fetchedAtMs, '最近成交已超过 30 秒。');
  const numericIds = ordered.every(t => /^(?:0|[1-9]\d{0,29})$/.test(t.id));
  const byId = source === 'binance' && numericIds ? ordered.map(t => BigInt(t.id)).sort((a, b) => a < b ? -1 : a > b ? 1 : 0) : [];
  const idGapDetected = byId.some((value, i) => i > 0 && value !== byId[i - 1] + 1n);
  const bucketSeconds = Math.max(1, Math.ceil((lastTradeMs - firstTradeMs + 1) / 1000 / 100));
  const buckets = new Map<number, FlowBucket>();
  let buyVolume = 0, sellVolume = 0, buyQuote = 0, sellQuote = 0;
  for (const trade of ordered) {
    const buy = trade.side === 'buy', quote = trade.price * trade.quantity;
    if (buy) { buyVolume += trade.quantity; buyQuote += quote; } else { sellVolume += trade.quantity; sellQuote += quote; }
    const timeMs = Math.floor(trade.timeMs / (bucketSeconds * 1000)) * bucketSeconds * 1000;
    const bucket = buckets.get(timeMs) ?? { timeMs, buyVolume: 0, sellVolume: 0, delta: 0, cvd: 0, quoteDelta: 0, quoteCvd: 0, records: 0 };
    bucket.buyVolume += buy ? trade.quantity : 0; bucket.sellVolume += buy ? 0 : trade.quantity;
    bucket.delta += (buy ? 1 : -1) * trade.quantity; bucket.quoteDelta += (buy ? 1 : -1) * quote; bucket.records++;
    buckets.set(timeMs, bucket);
  }
  const points = [...buckets.values()];
  let cvd = 0, quoteCvd = 0;
  for (const bucket of points) { bucket.cvd = cvd += bucket.delta; bucket.quoteCvd = quoteCvd += bucket.quoteDelta; }
  if (![buyVolume + sellVolume, buyQuote + sellQuote, cvd, quoteCvd].every(Number.isFinite) || buyQuote + sellQuote <= 0)
    return failed(symbol, source, asOfMs, fetchedAtMs, '成交量超出可计算范围，Delta/CVD 未知。');
  const warnings = [options.publicBinanceQuote ? 'Binance 现货聚合成交样本，按主动方统计；CVD 从样本起点累计，不代表整根 K 线或全天。'
    : options.fromBrowser ? '仅统计浏览器收到的成交，CVD 从样本起点累计。' : '成交样本由用户图表提交，未经服务端核验。CVD 从样本起点累计。'];
  if (idGapDetected) warnings.push('聚合成交编号存在断档；仅汇总收到的记录，不据此给出订单流方向。');
  return { schema: 1, status: 'available', symbol, source, asOfMs, fetchedAtMs, coverage: 'bounded-sample', sampleKind: source === 'bybit' ? 'trades' : 'aggregate-trades', unit: base, firstTradeMs, lastTradeMs, records: ordered.length, buyVolume, sellVolume, delta: cvd, buyQuote, sellQuote, quoteDelta: quoteCvd, deltaRatio: Math.max(-1, Math.min(1, cvd / (buyVolume + sellVolume))), bucketSeconds, buckets: points, idGapDetected, warnings,
    ...(options.publicBinanceQuote ? { quoteUnit: options.publicBinanceQuote } : {}),
    audit: createOrderFlowAudit(ordered, ordered.length),
    structure: buildOrderFlowStructure(ordered, asOfMs, options.barSeconds, !idGapDetected),
    footprint: buildOrderFlowFootprint(ordered, asOfMs, options, !idGapDetected) };
}
