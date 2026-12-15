/** Footprint bar types shared by data sources and pure calculators without importing the canvas pane. */

export type Row = [number, number, number];
/** Trade counts and USD by size bucket (see SIZE_BUCKET_LABELS); only present for bars whose executions were recorded with stats. */
export interface TradeStats { buyN: number; sellN: number; buy: number[]; sell: number[] }
/** One market's part of a footprint row: its instrument, the USD it bought and sold at market there. */
export type VenuePart = [id: string, buy: number, sell: number];
export interface Bar {
  t: number; rows: Row[]; buyUsd: number; sellUsd: number;
  /** Recorded minutes inside the bar; a candle seen only in part has fewer than its length. Absent from servers that predate it. */
  minutes?: number;
  stats?: TradeStats;
  /** USD of the market orders from each size line the bars were loaded with (`FootprintData.cuts`), bought then sold; absent where the source does not know them. */
  over?: number[];
  /** On the wire, venues added together: each row's markets as [place in the answer's `venues`, buy, sell, ...] (`readBar` turns them into `parts`). */
  venueRows?: number[][];
  /** Each row's markets with volume there (aligned to `rows`), the most volume of the answer first. */
  parts?: VenuePart[][];
  /**
   * A bar without rows from a source that knows them (`FootprintData.coins`): the coins bought and sold, each of its rows' dollars over the
   * price in its middle on the finest step recorded, so the Bar stats in coins need neither its rows nor a candle's price (`barPrice`).
   */
  buyCoin?: number; sellCoin?: number;
  /** From the older history's files (archive/chart-history.ts), which hold no size lines: `over` never comes. */
  older?: boolean;
}
