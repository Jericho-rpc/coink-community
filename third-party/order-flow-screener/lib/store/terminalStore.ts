// ============================================================
// ZUSTAND STORE — Per-session market settings + market data
// UI preferences (theme, panels, profiles) live in uiStore.
// ============================================================

import { venueForMarket, venuesForSelection } from "@/lib/adapters/capabilities";
import { create } from "zustand";
import { subscribeWithSelector } from "zustand/middleware";
import type {
  Venue,
  VenueSelection,
  MarketType,
  Timeframe,
  NormalizedTrade,
  NormalizedOrderBook,
  AggregatedOrderBook,
  FootprintCandle,
  VolumeProfile,
  OBISnapshot,
  FlowBar,
  SessionStats,
  VenueConnection,
  MarketTicker,
  NormalizedLiquidation,
  DerivativesAggregate,
  OpenInterestPoint,
  BigTrade,
} from "@/lib/types/market";
import type { MicroEvent } from "@/lib/engine/microstructure";
import type { VenueBucket } from "@/lib/engine/venues";
import type { RecordingStatus, ReplayStatus } from "@/lib/recording/types";
import { RingBuffer } from "@/lib/session/RingBuffer";
import { isForexVenue } from "@/lib/config/venues";
import { venuesWithData } from "@/lib/config/instruments";
import { coinkMarket, terminalStorageKey } from "@/lib/coink";
import { countHistory, liquidationKey, type RestoredHistory, type TerminalHistory } from "@/lib/history/archive";

export type OrderBookMode = "single" | "aggregated" | "compact";

// ----------------------------------------------------------
// Terminal Settings
// ----------------------------------------------------------
export interface TerminalSettings {
  symbol: string;
  venue: VenueSelection;
  selectedVenues: Venue[];
  marketType: MarketType;
  timeframe: Timeframe;
  tickSize: number;
  imbalanceThreshold: number;
  stackedImbalanceLevels: number;
  orderBookMode: OrderBookMode;
  valueAreaPct: number;
}

// ----------------------------------------------------------
// Market Data State
// ----------------------------------------------------------
export interface MarketDataState {
  candles: FootprintCandle[];
  liveCandles: FootprintCandle[];
  currentCandle: FootprintCandle | null;
  volumeProfile: VolumeProfile | null;
  recentTrades: NormalizedTrade[];
  orderBook: NormalizedOrderBook | null;
  aggregatedBook: AggregatedOrderBook | null;
  obiHistory: OBISnapshot[];
  currentOBI: number;
  flowBars: FlowBar[]; // completed 1-second bars
  liveFlowBars: FlowBar[];
  liveBar: FlowBar | null; // bar still being built
  session: SessionStats | null;
  connections: Record<string, VenueConnection>;
  ticker: MarketTicker | null;
  liquidations: NormalizedLiquidation[]; // oldest first
  liveLiquidations: NormalizedLiquidation[];
  derivatives: DerivativesAggregate | null;
  oiHistory: OpenInterestPoint[]; // 1-second samples of total open interest
  liveOIPoints: OpenInterestPoint[];
  restoredHistory: RestoredHistory | null;
  bigTrades: BigTrade[]; // oldest first; prints ≥ BIG_TRADE_MIN_RATIO × average
  marketClock: number; // wall time when live, virtual time during replay
  depthVersion: number; // bumps when the manager's depth history gains a snapshot
  microEvents: MicroEvent[]; // absorption / iceberg detections, oldest first
  venueBuckets: Partial<Record<Venue, VenueBucket[]>>; // per-venue 250 ms buckets
  crosshairTime: number | null;
  crosshairPrice: number | null;
}

// ----------------------------------------------------------
// Actions
// ----------------------------------------------------------
export interface TerminalActions {
  selectMarkets: (market: 'spot'|'perpetual', venues: Venue[]) => void;
  setSymbol: (s: string) => void;
  setVenue: (v: VenueSelection) => void;
  setSelectedVenues: (venues: Venue[]) => void;
  setMarketType: (m: MarketType) => void;
  setTimeframe: (t: Timeframe) => void;
  setTickSize: (ts: number) => void;
  setImbalanceThreshold: (t: number) => void;
  setOrderBookMode: (m: OrderBookMode) => void;
  setValueAreaPct: (pct: number) => void;

  finalizeCandle: (candle: FootprintCandle) => void;
  /** Replace the last finalized candle (a late print from a slower venue amended it). */
  amendLastCandle: (candle: FootprintCandle) => void;
  updateConnection: (conn: VenueConnection) => void;
  applyMarketDataBatch: (batch: MarketDataBatch) => void;
  setCrosshair: (time: number | null, price: number | null) => void;
  resetMarketData: () => void;
  restoreHistory: (history: TerminalHistory) => void;
}

/** Recording / replay state; deliberately not part of the market-data reset. */
export interface SessionModeState {
  recording: RecordingStatus | null;
  replay: ReplayStatus | null;
}

export type TerminalStore = TerminalSettings & MarketDataState & TerminalActions & SessionModeState;

export interface MarketDataBatch {
  trades: NormalizedTrade[];
  orderBook: NormalizedOrderBook | null;
  aggregatedBook: AggregatedOrderBook | null;
  candle: FootprintCandle | null;
  volumeProfile: VolumeProfile | null;
  ticker: MarketTicker | null;
  obi: OBISnapshot | null;
  flowBars: FlowBar[];
  liveBar: FlowBar | null;
  session: SessionStats | null;
  connections: VenueConnection[];
  liquidations: NormalizedLiquidation[];
  derivatives: DerivativesAggregate | null;
  oiPoints: OpenInterestPoint[];
  bigTrades: BigTrade[];
  clock: number;
  depthVersion: number; // 0 = unchanged
  microEvents: MicroEvent[];
  venueBuckets: Partial<Record<Venue, VenueBucket[]>> | null;
}

export const MAX_FLOW_BARS = 7200; // two hours of 1-second bars
const MAX_CANDLES = 500;
const MAX_OBI_POINTS = 600;
export const MAX_LIQUIDATIONS = 5000;
export const MAX_OI_POINTS = 7200; // two hours of 1-second samples
export const MAX_BIG_TRADES = 3000;
export const MAX_MICRO_EVENTS = 500;

const INITIAL_SETTINGS: TerminalSettings = {
  symbol: "BTCUSDT",
  venue: "bybit-futures",
  selectedVenues: ["bybit-futures"],
  marketType: "perpetual",
  timeframe: "5m",
  tickSize: 10,
  imbalanceThreshold: 3,
  stackedImbalanceLevels: 3,
  orderBookMode: "single",
  valueAreaPct: 0.7,
};

const INITIAL_MARKET: MarketDataState = {
  candles: [],
  liveCandles: [],
  currentCandle: null,
  volumeProfile: null,
  recentTrades: [],
  orderBook: null,
  aggregatedBook: null,
  obiHistory: [],
  currentOBI: 0,
  flowBars: [],
  liveFlowBars: [],
  liveBar: null,
  session: null,
  connections: {},
  ticker: null,
  liquidations: [],
  liveLiquidations: [],
  derivatives: null,
  oiHistory: [],
  liveOIPoints: [],
  restoredHistory: null,
  bigTrades: [],
  marketClock: 0,
  depthVersion: 0,
  microEvents: [],
  venueBuckets: {},
  crosshairTime: null,
  crosshairPrice: null,
};

/** Keep the archive prefix strictly before a potentially overlapping live bar. */
function before<T>(list: T[], time: number, timestamp: (item: T) => number): T[] {
  if (!list.length || timestamp(list[list.length - 1]) < time) return list;
  return list.filter((item) => timestamp(item) < time);
}

const flowTime = (bar: FlowBar) => bar.time;
const oiTime = (point: OpenInterestPoint) => point.time;
const candleTime = (candle: FootprintCandle) => candle.openTime;

function mergeLiquidations(older: NormalizedLiquidation[], newer: NormalizedLiquidation[]): NormalizedLiquidation[] {
  const byId = new Map<string, NormalizedLiquidation>();
  for (const liquidation of older) byId.set(liquidationKey(liquidation), liquidation);
  for (const liquidation of newer) byId.set(liquidationKey(liquidation), liquidation);
  return [...byId.values()].sort((a, b) => a.timestamp - b.timestamp).slice(-MAX_LIQUIDATIONS);
}

// ----------------------------------------------------------
// Create the store
// ----------------------------------------------------------
const supported: Timeframe[] = ["1m", "5m", "15m", "30m", "1h", "4h"];
function previousSelection(): Partial<TerminalSettings> | undefined {
  try {
    const saved = JSON.parse(localStorage.getItem(terminalStorageKey('market-selection-v1')) ?? 'null');
    if (!saved || !['spot','perpetual'].includes(saved.marketType) || !supported.includes(saved.timeframe) || typeof saved.symbol !== 'string') return;
    const {symbol, venue, marketType, timeframe, selectedVenues} = saved;
    const valid = venuesWithData(symbol, marketType);
    const aggregate = venue === (marketType === 'spot' ? 'all-spot' : 'all-perps');
    if (!Array.isArray(selectedVenues) || selectedVenues.length === 0 || new Set(selectedVenues).size !== selectedVenues.length ||
        !selectedVenues.every(item => valid.includes(item)) || (!aggregate && (selectedVenues.length !== 1 || venue !== selectedVenues[0]))) return;
    return {symbol, venue, marketType, timeframe, selectedVenues, orderBookMode: aggregate ? 'aggregated' : 'single'};
  } catch { return; }
}
export const createTerminalStore = () => {
  const recentTradeBuffer = new RingBuffer<NormalizedTrade>(500);
  const market = coinkMarket();
  const marketType = market?.type ?? "spot";
  const venues = market ? venuesWithData(market.symbol, marketType) : [];
  const suffix = marketType === "perpetual" ? "futures" : "spot";
  const binance = `binance-${suffix}` as const;
  const venue = market?.sharedVenue ?? (market?.source ? `${market.source}-${suffix}` as const : venues.includes(binance) ? binance : venues[0] ?? binance);
  const interval = market?.interval as Timeframe | undefined;
  const previous = market?.restoreSelection ? previousSelection() : undefined;
  return create<TerminalStore>()(
    subscribeWithSelector((set) => ({
      ...INITIAL_SETTINGS,
      ...(market ? { symbol: market.symbol, venue, selectedVenues: [venue], marketType } : {}),
      timeframe: interval && supported.includes(interval) ? interval : INITIAL_SETTINGS.timeframe,
      ...previous,
      ...INITIAL_MARKET,
      recording: null,
      replay: null,

      setSymbol: (symbol) => set({ symbol, ...INITIAL_MARKET }),

      selectMarkets: (marketType, requested) => set(s => {
        const valid = venuesWithData(s.symbol, marketType);
        const selectedVenues = [...new Set(requested)].filter(value=>valid.includes(value));
        if (s.replay || s.recording || !selectedVenues.length) return s;
        const aggregate = selectedVenues.length > 1;
        const venue:VenueSelection = aggregate ? (marketType === 'spot' ? 'all-spot' : 'all-perps') : selectedVenues[0];
        return {marketType, selectedVenues, venue, orderBookMode:aggregate?'aggregated':'single', ...INITIAL_MARKET};
      }),

      setVenue: (venue) =>
        set((s) => ({
          venue,
          selectedVenues:
            venue === "all-perps" || venue === "all-spot" ? s.selectedVenues : [venue],
          orderBookMode: venue === "all-perps" || venue === "all-spot" ? "aggregated" : "single",
          ...INITIAL_MARKET,
        })),

      setSelectedVenues: (selectedVenues) => set({ selectedVenues, ...INITIAL_MARKET }),

      setMarketType: (marketType) =>
        set((s) => {
          // Perp <-> spot keeps the exchange (Bybit Perp → Bybit Spot, All perps → All spot).
          if (marketType !== "forex" && s.marketType !== "forex" && marketType !== s.marketType) {
            const aggregate = s.venue === "all-perps" || s.venue === "all-spot";
            const venue = aggregate
              ? (marketType === "perpetual" ? "all-perps" : "all-spot")
              : venueForMarket(s.venue as Venue, marketType);
            if (venue) {
              return {
                marketType,
                venue,
                selectedVenues: aggregate ? venuesForSelection(venue, marketType, s.symbol) : [venue as Venue],
                orderBookMode: aggregate ? s.orderBookMode : "single",
                ...INITIAL_MARKET,
              };
            }
          }
          const isValidVenue =
            marketType === "forex"
              ? isForexVenue(s.venue as Venue)
              : marketType === "perpetual"
                ? s.venue.includes("futures") || s.venue === "hyperliquid" || s.venue === "deribit" || s.venue === "all-perps"
                : s.venue.includes("spot");
          const newVenue = isValidVenue
            ? s.venue
            : marketType === "forex"
              ? "finnhub-forex"
              : marketType === "perpetual"
                ? "bybit-futures"
                : "bybit-spot";
          return {
            marketType,
            venue: newVenue as VenueSelection,
            selectedVenues: isValidVenue ? s.selectedVenues : [newVenue as Venue],
            orderBookMode: isValidVenue ? s.orderBookMode : "single",
            ...INITIAL_MARKET,
          };
        }),

      setTimeframe: (timeframe) => set({ timeframe, ...INITIAL_MARKET }),

      setTickSize: (tickSize) => set({ tickSize }),

      setImbalanceThreshold: (imbalanceThreshold) => set({ imbalanceThreshold }),

      setOrderBookMode: (orderBookMode) => set({ orderBookMode }),

      setValueAreaPct: (valueAreaPct) => set({ valueAreaPct }),

      finalizeCandle: (candle) =>
        set((s) => {
          const complete = { ...candle, complete: true };
          return {
            candles: [...before(s.candles, candle.openTime, candleTime), complete].slice(-MAX_CANDLES),
            liveCandles: [...s.liveCandles, complete].slice(-MAX_CANDLES),
            currentCandle: null,
          };
        }),

      amendLastCandle: (candle) =>
        set((s) => {
          const last = s.liveCandles[s.liveCandles.length - 1];
          if (!last || last.openTime !== candle.openTime) return {};
          const complete = { ...candle, complete: true };
          return {
            candles: [...before(s.candles, candle.openTime, candleTime), complete],
            liveCandles: [...s.liveCandles.slice(0, -1), complete],
          };
        }),

      updateConnection: (conn) =>
        set((s) => ({ connections: { ...s.connections, [conn.venue]: conn } })),

      applyMarketDataBatch: (batch) =>
        set((s) => {
          for (const trade of batch.trades) recentTradeBuffer.push(trade);
          const flowStart = batch.flowBars[0]?.time ?? batch.liveBar?.time;
          const candles = batch.candle ? before(s.candles, batch.candle.openTime, candleTime) : s.candles;
          const historicalLiquidations = batch.liquidations.length && s.restoredHistory
            ? new Set(s.liquidations.filter((liquidation) => liquidation.restored).map(liquidationKey))
            : null;
          const newLiquidations = historicalLiquidations
            ? batch.liquidations.filter((liquidation) => !historicalLiquidations.has(liquidationKey(liquidation)))
            : batch.liquidations;
          return {
            recentTrades: batch.trades.length ? recentTradeBuffer.newestFirst() : s.recentTrades,
            orderBook: batch.orderBook ?? s.orderBook,
            aggregatedBook: batch.aggregatedBook ?? s.aggregatedBook,
            currentCandle: batch.candle ?? s.currentCandle,
            candles,
            volumeProfile: batch.volumeProfile ?? s.volumeProfile,
            ticker: batch.ticker ?? s.ticker,
            currentOBI: batch.obi?.value ?? s.currentOBI,
            obiHistory: batch.obi ? [...s.obiHistory, batch.obi].slice(-MAX_OBI_POINTS) : s.obiHistory,
            flowBars: batch.flowBars.length
              ? [...before(s.flowBars, flowStart!, flowTime), ...batch.flowBars].slice(-MAX_FLOW_BARS)
              : flowStart === undefined ? s.flowBars : before(s.flowBars, flowStart, flowTime),
            liveFlowBars: batch.flowBars.length ? [...s.liveFlowBars, ...batch.flowBars].slice(-MAX_FLOW_BARS) : s.liveFlowBars,
            liveBar: batch.liveBar ?? s.liveBar,
            session: batch.session ?? s.session,
            liquidations: newLiquidations.length
              ? mergeLiquidations(s.liquidations, newLiquidations)
              : s.liquidations,
            liveLiquidations: newLiquidations.length
              ? [...s.liveLiquidations, ...newLiquidations].slice(-MAX_LIQUIDATIONS)
              : s.liveLiquidations,
            derivatives: batch.derivatives ?? s.derivatives,
            oiHistory: batch.oiPoints.length
              ? [...before(s.oiHistory, batch.oiPoints[0].time, oiTime), ...batch.oiPoints].slice(-MAX_OI_POINTS)
              : s.oiHistory,
            liveOIPoints: batch.oiPoints.length
              ? [...before(s.liveOIPoints, batch.oiPoints[0].time, oiTime), ...batch.oiPoints].slice(-MAX_OI_POINTS)
              : s.liveOIPoints,
            bigTrades: batch.bigTrades.length
              ? [...s.bigTrades, ...batch.bigTrades].slice(-MAX_BIG_TRADES)
              : s.bigTrades,
            marketClock: batch.clock || s.marketClock,
            depthVersion: batch.depthVersion || s.depthVersion,
            microEvents: batch.microEvents.length
              ? [...s.microEvents, ...batch.microEvents].slice(-MAX_MICRO_EVENTS)
              : s.microEvents,
            venueBuckets: batch.venueBuckets ?? s.venueBuckets,
            connections: batch.connections.length
              ? {
                  ...s.connections,
                  ...Object.fromEntries(batch.connections.map((c) => [c.venue, c])),
                }
              : s.connections,
          };
        }),

      setCrosshair: (crosshairTime, crosshairPrice) => set({ crosshairTime, crosshairPrice }),

      resetMarketData: () => {
        recentTradeBuffer.clear();
        set(INITIAL_MARKET);
      },

      restoreHistory: (history) => set((s) => {
        const activeLiquidations = new Set(s.liveLiquidations.map(liquidationKey));
        const restored = {
          flowBars: before(history.flowBars, s.liveFlowBars[0]?.time ?? s.liveBar?.time ?? Infinity, flowTime),
          candles: before(history.candles, s.liveCandles[0]?.openTime ?? s.currentCandle?.openTime ?? Infinity, candleTime),
          oiPoints: before(history.oiPoints, s.liveOIPoints[0]?.time ?? Infinity, oiTime),
          liquidations: history.liquidations.filter((l) => !activeLiquidations.has(liquidationKey(l))).map((l) => ({ ...l, restored: true as const })),
        };
        const restoredHistory = countHistory(restored);
        if (!restoredHistory) return {};
        const archivedTickSize = restored.candles.at(-1)?.tickSize;
        return {
          restoredHistory,
          tickSize: !s.currentCandle && !s.liveCandles.length && archivedTickSize ? archivedTickSize : s.tickSize,
          flowBars: [...restored.flowBars, ...s.liveFlowBars].slice(-MAX_FLOW_BARS),
          candles: [...restored.candles, ...s.liveCandles].slice(-MAX_CANDLES),
          oiHistory: [...restored.oiPoints, ...s.liveOIPoints].slice(-MAX_OI_POINTS),
          liquidations: mergeLiquidations(restored.liquidations, s.liveLiquidations),
        };
      }),
    }))
  );
};
