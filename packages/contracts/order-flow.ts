import type { LegacyMethod } from '../../shared/legacy-coink.ts';

type StructureMethod = 'coink-cvd-pivots-v1' | 'coink-cvd-pivots-v2';
export type OrderFlowSource = 'binance' | 'okx' | 'bybit' | 'demo';
export type FlowAuditTrade = { id: string; timeMs: number; price: number; quantity: number; side: 'buy' | 'sell' };
export type OrderFlowTrade = FlowAuditTrade;
export type OrderFlowAudit = { schema: 1; scope: 'whole-sample' | 'recent-subset'; limit: 1000; trades: FlowAuditTrade[] };
export type FlowBucket = {
  timeMs: number; buyVolume: number; sellVolume: number; delta: number; cvd: number;
  quoteDelta: number; quoteCvd: number; records: number;
};
export type FlowContinuityIssue = {
  detectedAtMs: number;
  kind: 'gap' | 'conflict' | 'order' | 'interruption' | 'day-boundary' | 'source-error';
  reason: string;
  previousTradeId: string; previousTradeMs: number;
  receivedFirstId?: string; receivedLastId?: string;
  missingFromId?: string; missingToId?: string;
  resolvedAtMs?: number; resolution?: 'resumed' | 'new-segment';
};
export type FootprintOptions = { barSeconds?: 10 | 30 | 60 | 300 | 900; priceStep?: number };
export type FootprintCell = {
  price: number; priceUpper: number; buyVolume: number; sellVolume: number; records: number;
  buyImbalance: boolean; sellImbalance: boolean; stackedBuy: boolean; stackedSell: boolean;
};
export type FootprintBar = {
  timeMs: number; closed: boolean; partialStart: boolean; records: number;
  buyVolume: number; sellVolume: number; delta: number; cells: FootprintCell[];
  pocPrice: number; valueAreaLow: number; valueAreaHigh: number;
};
export type OrderFlowFootprint = { status: 'unavailable'; reason: string } | {
  status: 'available'; barSeconds: number; priceStep: number; autoStep: boolean;
  firstTradeMs: number; lastTradeMs: number; records: number;
  imbalanceRatio: number; stackedLevels: number; signalsAvailable: boolean;
  priceLevels: number[]; bars: FootprintBar[]; warnings: string[];
};
export type FlowPricePoint = { tradeId: string; timeMs: number; price: number; cvd: number };
export type FlowPriceBar = {
  timeMs: number; closed: boolean; partialStart: boolean; records: number;
  open: number; high: number; low: number; close: number;
  delta: number; cvdOpen: number; cvdClose: number;
  highPoint: FlowPricePoint; lowPoint: FlowPricePoint;
};
export type FlowDivergence = {
  id: string; direction: 'bullish' | 'bearish'; status: 'candidate' | 'invalidated';
  // Snapshots from v1 omitted kind and contain regular divergences only.
  kind?: 'regular' | 'hidden';
  from: FlowPricePoint; to: FlowPricePoint; observedAtMs: number; invalidatedAtMs?: number;
  // Older frozen snapshots lack this provenance; readers must not reconstruct it from live data.
  evidence?: {
    schema: 1; windowStartMs: number; asOfMs: number;
    buyVolume: number; sellVolume: number; volume: number;
    pivotBarTimesMs: [number, number];
    priceTolerance: number; volumeTolerance: number;
    invalidation?: { tradeId: string; timeMs: number; price: number };
  };
};
export const flowDivergenceLabel = (d: Pick<FlowDivergence, 'direction' | 'kind'>) => `${d.direction === 'bullish' ? '看涨' : '看跌'}${d.kind === 'hidden' ? '隐藏' : '常规'}背离`;
export type OrderFlowStructure = { status: 'unavailable'; reason: string } | {
  status: 'available'; method: StructureMethod | LegacyMethod<StructureMethod>; barSeconds: number; pivotSpan: 2;
  firstTradeMs: number; lastTradeMs: number; records: number;
  signalState: 'ready' | 'insufficient-sample' | 'paused'; reason: string;
  bars: FlowPriceBar[]; path: FlowPricePoint[]; divergences: FlowDivergence[]; warnings: string[];
};
type FlowBase = {
  schema: 1; symbol: string; source: OrderFlowSource; asOfMs: number; fetchedAtMs: number;
};
export type AvailableOrderFlow = FlowBase & {
  status: 'available'; sampleKind: 'aggregate-trades' | 'trades';
  unit: string; quoteUnit?: string; firstTradeMs: number; lastTradeMs: number; records: number;
  buyVolume: number; sellVolume: number; delta: number; buyQuote: number; sellQuote: number;
  quoteDelta: number; deltaRatio: number; bucketSeconds: number; buckets: FlowBucket[];
  idGapDetected: boolean; warnings: string[];
  footprint?: OrderFlowFootprint;
  structure?: OrderFlowStructure;
  audit?: OrderFlowAudit;
} & ({ coverage: 'bounded-sample' } | { coverage: 'collected-session'; collection: {
  sessionId: string; startedAtMs: number; verifiedThroughMs: number;
  continuity: 'consecutive-ids' | 'overlapping-samples';
  health: 'live' | 'catching-up' | 'stale'; restarts: number; restartReason?: string; error?: string;
  continuityIssues?: FlowContinuityIssue[];
} });
export type OrderFlowSnapshot = AvailableOrderFlow | FlowBase & {
  status: 'unavailable'; reason: string;
};
