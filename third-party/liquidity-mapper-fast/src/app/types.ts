/** Primitive market and series shapes shared across the client without pulling in `store.ts`. */

/** Whether an instrument is a spot or a perpetual market. */
export type Kind = 'spot' | 'perp';
export interface Market { id?: string; instrumentId?: string; venue?: string; base?: string; quote?: string; marketType?: string; tickSize?: number; symbol?: string }
/**
 * [start, open, high, low, close, volume, sourceRows, takerBuys, trades, quoteVolume, quoteBought]: the taker buys only on the candles read with
 * them, where the venue reports them, and the trades and quote volumes (Binance's) only beside them (`shared/series.ts` `Candle`).
 */
export type CandleRow = [number, number, number, number, number, number, number?, number?, number?, number?, number?];
/** [start, open, high, low, close] */
export type OiBar = [number, number, number, number, number];
export interface LayerLevel { id: string; side: string; price: number; notionalUsd: number; active?: boolean; amount?: number }
