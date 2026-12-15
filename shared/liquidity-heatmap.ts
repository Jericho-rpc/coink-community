import type { MarketData } from './types.ts';
import type { MarketIdentity } from './market-data.ts';
import { savedMarketIdentitySchema } from './market-metadata.ts';

export const LIQUIDITY_LIMITS = { depth: 20, snapshots: 40, retentionSeconds: 1200, rows: 32, staleSeconds: 90 } as const;
export type LiquidityInput = Pick<MarketData, 'symbol' | 'isDemo' | 'market' | 'orderbook' | 'quality'> & { source: string };
export type LiquiditySnapshot = {
  key: string; market: MarketIdentity; observedAt: number; exchangeTime: number | null;
  bids: [number, number][]; asks: [number, number][];
};
export type LiquidityRead = { snapshot: LiquiditySnapshot; reason?: never } | { snapshot?: never; reason: string };
const validTime = (value: unknown): value is number => typeof value === 'number' && Number.isSafeInteger(value) && value > 0;

/** Independent observations only. Ticker, frame receipt and content hashes are not book clocks. */
export function readLiquiditySnapshot(input: LiquidityInput | null, now: number): LiquidityRead {
  if (!input || input.isDemo !== false || input.source === 'demo') return { reason: '尚无真实公共订单簿，不生成示例挂单。' };
  const identity = savedMarketIdentitySchema.safeParse(input.market);
  if (!identity.success || identity.data.exchange !== input.source
    || (input.symbol !== identity.data.base + identity.data.quote && input.symbol !== identity.data.unifiedSymbol))
    return { reason: '订单簿市场身份不完整或与当前交易对不一致。' };
  const q = input.quality?.orderbook, book = input.orderbook;
  if (!q || q.status !== 'live' || !book) return { reason: q?.status === 'stale' ? '订单簿已陈旧，等待新的有效快照。' : '当前来源没有有效订单簿快照。' };
  if (!validTime(q.observedAt) || q.observedAt > now + 5 || now - q.observedAt > LIQUIDITY_LIMITS.staleSeconds
    || q.exchangeTime !== null && (!validTime(q.exchangeTime) || q.exchangeTime > Math.min(now, q.observedAt) + 5 || now - q.exchangeTime > LIQUIDITY_LIMITS.staleSeconds))
    return { reason: '订单簿采样时间异常或已超过90秒，未作为新快照。' };
  function side(rows: unknown, descending: boolean): rows is [number, number][] {
    if (!Array.isArray(rows) || !rows.length || rows.length > LIQUIDITY_LIMITS.depth) return false;
    return rows.every((r, i) => Array.isArray(r) && r.length >= 2 && typeof r[0] === 'number' && Number.isFinite(r[0]) && r[0] > 0
      && typeof r[1] === 'number' && Number.isFinite(r[1]) && r[1] > 0 && Number.isFinite(r[0] * r[1]) && r[0] * r[1] > 0
      && (!i || (descending ? r[0] < rows[i - 1][0] : r[0] > rows[i - 1][0])));
  }
  if (!side(book.bids, true) || !side(book.asks, false) || book.bids[0][0] >= book.asks[0][0]
    || q.depth !== Math.min(book.bids.length, book.asks.length)) return { reason: '订单簿数量、排序、档数或买卖价校验失败。' };
  return { snapshot: { key: identity.data.id, market: identity.data, observedAt: q.observedAt, exchangeTime: q.exchangeTime,
    bids: book.bids.map(r => [r[0], r[1]]), asks: book.asks.map(r => [r[0], r[1]]) } };
}

export function retainLiquiditySnapshots(previous: LiquiditySnapshot[], next: LiquiditySnapshot | undefined, now: number) {
  let samples = previous.filter(p => now - p.observedAt <= LIQUIDITY_LIMITS.retentionSeconds);
  if (next && samples.some(p => p.key !== next.key)) samples = [];
  if (next && (!samples.length || next.observedAt > samples.at(-1)!.observedAt)) samples = [...samples, next];
  return samples.slice(-LIQUIDITY_LIMITS.snapshots);
}

export type LiquidityCell = { bidBase: number; askBase: number; bidQuote: number; askQuote: number; bidLevels: number; askLevels: number };
export type LiquidityGrid = {
  low: number; high: number; step: number; rows: number;
  columns: { snapshot: LiquiditySnapshot; cells: LiquidityCell[] }[];
};
export type LiquidityUnit = 'base' | 'quote';
export function liquidityValue(cell: LiquidityCell, side: 'bid' | 'ask', unit: LiquidityUnit) {
  return side === 'bid' ? unit === 'base' ? cell.bidBase : cell.bidQuote : unit === 'base' ? cell.askBase : cell.askQuote;
}

/** One common linear price grid and one colour scale across the retained observations. No interpolation. */
export function buildLiquidityGrid(samples: LiquiditySnapshot[]): LiquidityGrid | undefined {
  if (!samples.length || samples.length > LIQUIDITY_LIMITS.snapshots || samples.some(s => s.key !== samples[0].key)) return;
  const low = Math.min(...samples.map(s => s.bids.at(-1)![0])), high = Math.max(...samples.map(s => s.asks.at(-1)![0]));
  const rows = LIQUIDITY_LIMITS.rows, step = (high - low) / rows;
  if (!Number.isFinite(step) || step <= 0 || low + step === low) return;
  const columns = samples.map(snapshot => {
    const cells: LiquidityCell[] = Array.from({ length: rows }, () => ({ bidBase: 0, askBase: 0, bidQuote: 0, askQuote: 0, bidLevels: 0, askLevels: 0 }));
    for (const side of ['bid', 'ask'] as const) for (const [p, amount] of side === 'bid' ? snapshot.bids : snapshot.asks) {
      const cell = cells[Math.min(rows - 1, Math.max(0, Math.floor((p - low) / step)))];
      if (side === 'bid') { cell.bidBase += amount; cell.bidQuote += p * amount; cell.bidLevels++; }
      else { cell.askBase += amount; cell.askQuote += p * amount; cell.askLevels++; }
    }
    return { snapshot, cells };
  });
  if (columns.some(c => c.cells.some(cell => Object.values(cell).some(n => !Number.isFinite(n))))) return;
  return { low, high, step, rows, columns };
}

export function liquidityIntensity(value: number, maximum: number) {
  if (!Number.isFinite(value) || !Number.isFinite(maximum) || value <= 0 || maximum <= 0) return 0;
  return Math.min(1, Math.log1p(value) / Math.log1p(maximum));
}

/** Display quantities without binary floating-point tails; calculations keep the original values. */
export function formatLiquidityNumber(value: number) {
  return Number.isFinite(value) ? String(Number(value.toPrecision(14))) : '不可显示';
}

/** Round-trip representation keeps even neighbouring double-precision price edges distinct. */
export function formatLiquidityPrice(value: number) {
  return Number.isFinite(value) ? String(value) : '不可显示';
}
