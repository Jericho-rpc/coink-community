/**
 * Curated entry point for the zero-dependency multi-exchange data plane (`src/shared/`).
 * Works in browsers, Web Workers, and Node.js >=22.13 (standard WebSocket, fetch, TextEncoder/TextDecoder).
 */
export {
  Engine, packColumns, BROWSER_RETENTION_MS,
  type EngineBootstrap, type EngineMarket, type EngineOptions, type EngineStores, type EngineTick,
  type FootprintAnswer, type LiveCandle, type OiReading, type OiStore,
  type RecoveryReport, type RecoveryRequest, type VenueState, type VenueStatus,
} from './engine.ts';
export {
  BookConnector, rowsNear,
  type ConnectorState, type ConnectorStatus, type Market, type OiEvent, type TradeEvent,
} from './connector.ts';
export {
  BROWSER_VENUES, browserVenues, restoreSelection,
  type BrowserVenue, type Made,
} from './venues.ts';
export { BookSide } from './book-side.ts';
export {
  MAX_CROSSED_BP, TOUCH_HINT_MS, crossedByBp, inTouch, splitTouch, usableEpoch, usableStep,
  type SideLevels, type ValuedBook,
} from './levels.ts';
export { gridStepFor } from './grid.ts';
export {
  KERNEL_FROM, MAX_DISTANCE, bucketWidth, mergeByDistance, useMergeKernel,
  type MergeKernel,
} from './merge.ts';
export {
  COLUMN_MS, HOT_MS, KEEP_ALWAYS, MIN_BIN_USD, RETENTION_MS, SAMPLE_MS, STALE_MS,
  DepthRecorder, accumulateSide,
  type Column, type ColumnStore, type RecorderOptions,
} from './recorder.ts';
export {
  COLUMNS_PER_REQUEST, CONTIGUOUS_GAP_MS, packLt,
  type ColumnSet, type ColumnsFrame,
} from './columns.ts';
export {
  FootprintRecorder,
  type FootprintMinuteRow, type FootprintStore, type ProfileAnswer, type RangeAnswer,
  type SizesAnswer, type StoredBin, type TradeLike, type TradeStats, type ValueAreaAnswer,
} from './footprint.ts';
export {
  FLOW_MEMORY_MS, FLOW_SEC, FlowRecorder,
  type FlowFrame, type FlowMinuteRow, type FlowMinutesFrame, type FlowStore, type FlowUpdate,
} from './flow.ts';
export {
  OrderBuilder, orderRow,
  type MarketOrder, type TakenFill,
} from './orders.ts';
export {
  TAPE_BATCH_MAX, TAPE_BATCH_MS, checkTape, packTape,
  type TapeBatch,
} from './tape.ts';
export {
  PRINT_FLOOR_USD, PRINTS_PER_ANSWER, PrintStream,
  type Print, type PrintStore,
} from './prints.ts';
export {
  LIQUIDATION_COVERAGE, LIQUIDATION_FLOOR_USD, LIQUIDATIONS_PER_ANSWER, LiquidationStream,
  type Liquidation, type LiquidationEvent, type LiquidationStore,
} from './liquidations.ts';
export {
  ABSORPTION_RETENTION_MS, ABSORPTION_WINDOW_MS, GROUP_FLOOR_USD, GROUPS_PER_MINUTE,
  AbsorptionRecorder,
  type AbsorptionAnswer, type AbsorptionGroup, type AbsorptionMinute,
  type AbsorptionProfileAnswer, type AbsorptionStep, type AbsorptionStore,
} from './absorption.ts';
export {
  TradeCoverage, coverageWindow, coveredMs, depthAnswer, recordedMinutes, tradeAnswer,
  type CoverageAnswer, type CoverageMetric, type CoverageRow, type CoverageStore, type SeamTrade,
} from './coverage.ts';
export {
  RECOVERY_BUDGET, historySource, planRecovery, rebuildOrders, runRecovery, trimUnknown, webHistoryFetch,
  type HistoryFetch, type HistorySource, type HistoryTrade, type RecoveryBudget, type RecoveryResult,
} from './recovery.ts';
export {
  BTC, EARLIER_BROWSER_VENUES, SCALES, instrumentIdFor,
  type Coin, type MarketVenue,
} from './coins.ts';
export {
  TIMEFRAMES, aggregateCandles, aggregateOi, quoteRows, timeframeMs,
  type Candle, type CandleRow, type OiBar, type OiRow,
} from './series.ts';
export {
  hyperliquidBookStep, hyperliquidGroupingBoundsDecimal, hyperliquidLevelBounds, hyperliquidSideStep,
  type HyperliquidGroupingBounds,
} from './hyperliquid-bounds.ts';
export {
  WIRE_COLUMNS, WIRE_LEVELS, WIRE_LT, WIRE_TAPE,
  decodeColumns, decodeLevels, decodeLt, decodeTape,
  encodeColumns, encodeLevels, encodeLt, encodeTape, frameType,
  type ColumnsRequestResult, type LevelsFrame, type LiveBook, type LtFrame, type SideArrays,
} from './wire.ts';
