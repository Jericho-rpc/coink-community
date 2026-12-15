import type { Candle, DataSource, Interval } from './types.ts';
import type { PriceActionGeometry } from './price-action.ts';
import type { LegacyMethod } from './legacy-coink.ts';

export type ChartPoint = { time: number; price: number };
export type TrendLineGeometry = {
  rule: 'confirmed-pivots-v1'; side: 'support' | 'resistance'; pivotWidth: 2 | 5;
  anchors: [ChartPoint, ChartPoint]; observedAt: number;
};
export type AiDrawing = {
  smc?: import('./smc-structure').SmcEvent;
  region?: import('./region-geometry').RegionGeometry;
  planLevel?: { schema: 1; requestId: string; role: 'entry' | 'stop' | 'target'; targetIndex?: number; price: number };
  priceAction?: PriceActionGeometry;
  id: string; type: 'horizontal' | 'trend' | 'rectangle' | 'arrow' | 'text' | 'path';
  points: ChartPoint[]; label: string; color: string;
  lineExtent?: import('./line-geometry').LineExtent;
  evidenceIds: string[]; originRunId: string; updatedRunId: string;
  evidenceSnapshot?: { snapshotId: string; capturedAt: number };
  structureId?: string; category?: StructureKind; explanation?: string;
  status?: 'tentative' | 'confirmed'; lineStyle?: 'solid' | 'dashed'; lineWidth?: number; hidden?: boolean;
  assessment?: StructureAssessment;
  basis?: StructureBasis;
  trendLine?: TrendLineGeometry;
  fractalKind?: 'high' | 'low';
  pointLabels?: string[];
  comparison?: SmtComparison;
  gann?: GannGeometry;
  gannBox?: GannBoxGeometry;
  gannSquareNine?: GannSquareNineGeometry;
  gannTimeCycles?: GannTimeCyclesGeometry;
  chanCenter?: ChanCenterGeometry;
  chanCandleCenter?: ChanCandleCenterGeometry;
  chanSegment?: ChanSegmentGeometry;
  chanStroke?: ChanStrokeGeometry;
  chanMovement?: ChanMovementGeometry;
  chanExcursion?: ChanExcursionGeometry;
  harmonic?: HarmonicGeometry;
  headShoulders?: HeadShouldersGeometry;
  doublePattern?: DoublePatternGeometry;
  triplePattern?: TriplePatternGeometry;
  wyckoffBreakout?: WyckoffBreakoutGeometry;
  triangle?: TriangleGeometry;
  wedge?: WedgeGeometry;
  flag?: FlagGeometry;
  rectanglePattern?: RectanglePatternGeometry;
  cupHandle?: CupHandleGeometry;
  invertedCupHandle?: InvertedCupHandleGeometry;
  roundingBottom?: RoundingBottomGeometry;
  roundingTop?: RoundingTopGeometry;
  envelopePattern?: EnvelopePatternGeometry;
  elliott?: ElliottGeometry;
  elliottSubdivision?: ElliottSubdivisionGeometry;
};
export type BroadeningVariant = 'symmetrical' | 'right-ascending' | 'right-descending' | 'wedge-ascending' | 'wedge-descending';
export type EnvelopePatternGeometry = {
  patternId: string; family: 'broadening' | 'diamond';
  variant?: BroadeningVariant;
  horizontal?: { side: 'upper' | 'lower'; price: number };
  part: 'upper' | 'lower' | 'upper-left' | 'lower-left' | 'upper-right' | 'lower-right';
  observedAt: number; startTime: number; formationScale: PatternFormationScale;
  upper: [ChartPoint, ChartPoint]; lower: [ChartPoint, ChartPoint];
  expansion?: { upper: [ChartPoint, ChartPoint]; lower: [ChartPoint, ChartPoint] };
  touches: { point: ChartPoint; side: 'high' | 'low' }[];
  highest: ChartPoint; lowest: ChartPoint; height: number;
  width: { initial: number; observed: number }; apexTime?: number;
  priorTrend: { direction: 'up' | 'down' | 'undetermined'; highs: ChartPoint[]; lows: ChartPoint[] };
  formationVolume: { earlyMean?: number; lateMean?: number; ratio?: number };
  breakout?: NonNullable<TriangleGeometry['breakout']> & {
    reference?: { rule: 'dynamic-height' | 'highest-height' | 'lowest-height' | 'horizontal-height' | 'opposite-extreme'; base: number; delta: number };
  };
  invalidation: { buffer: number; touchTolerance: number; reclaimCloses: number; expiresAt: number; retentionBars: number };
};
export type ElliottFlatVariant = 'regular' | 'expanded' | 'running';
export const elliottFlatNames: Record<ElliottFlatVariant, string> = { regular: '普通平台', expanded: '扩散平台', running: '奔走平台' };
export type ElliottTriangleVariant = 'contracting' | 'barrier' | 'expanding';
export const elliottTriangleNames: Record<ElliottTriangleVariant, string> = { contracting: '收敛三角调整', barrier: '障碍三角调整', expanding: '扩张三角调整' };
export type ElliottDiagonalRole = 'leading' | 'ending';
export type ElliottDiagonalVariant = 'contracting' | 'expanding';
export const elliottDiagonalNames: Record<ElliottDiagonalRole, string> = { leading: '引导对角线', ending: '终结对角线' };
export type ElliottMultipleZigzagWave = 'W' | 'X1' | 'Y' | 'X2' | 'Z';
export type ElliottMultipleZigzagPart = {
  parentId: string; count: 2 | 3; wave: ElliottMultipleZigzagWave; parentDirection: 'up' | 'down'; associatedAt: number;
};
export type ElliottGeometry = {
  kind: 'impulse-outer' | 'abc-outer' | 'flat-outer' | 'triangle-outer' | 'zigzag-outer' | 'diagonal-outer' | 'multiple-zigzag'; direction: 'up' | 'down';
  pivotWidth: 2 | 5 | 10; observedAt: number; formationScale: PatternFormationScale;
  legLengths: number[]; ratios: { name: '2/1' | '4/3' | 'B/A' | 'C/A'; value: number }[];
  parent?: { id: string; start: ChartPoint; end: ChartPoint; observedAt: number };
  subdivisions?: ElliottSubdivisions;
  truncatedFifth?: {
    rule: 'truncated-fifth-one-level-v1'; thirdEnd: ChartPoint; fifthEnd: ChartPoint;
    shortfall: number; priceTolerance: number;
  };
  multipleZigzagPart?: ElliottMultipleZigzagPart;
  multipleZigzag?: { rule: 'multiple-simple-zigzag-v1'; count: 2 | 3; position: 'unverified'; priceTolerance: number;
    connectorProfile: 'simple-5-3-5';
    parts: { wave: ElliottMultipleZigzagWave; points: ChartPoint[]; subdivisions: ElliottSubdivisions;
      observedAt: number; pivotWidth: 2 | 5 | 10; formationScale: PatternFormationScale; priceTolerance: number }[] };
  zigzag?: { rule: 'zigzag-one-level-v1'; priceTolerance: number; bRetracement: number;
    cBeyondA: true; internalProfile: 'simple-5-3-5'; priorTrend: PatternPriorTrend };
  flat?: { rule: 'flat-outer-v1'; variant: ElliottFlatVariant; minimumBRetracement: number;
    priceTolerance: number; bBeyondStart: boolean; cBeyondA: boolean; priorTrend: PatternPriorTrend };
  triangle?: { rule: 'triangle-outer-v1'; variant: ElliottTriangleVariant; running: boolean;
    priceTolerance: number; barrierTolerance: number; bBeyondStart: boolean; barrierSide?: 'upper' | 'lower';
    ac: [ChartPoint, ChartPoint]; bd: [ChartPoint, ChartPoint];
    eVsAC: { linePrice: number; delta: number; position: 'inside' | 'on-line' | 'overshoot' } };
  diagonal?: { rule: 'diagonal-one-level-v1'; role: ElliottDiagonalRole; variant: ElliottDiagonalVariant;
    internalProfile: '5-3-5-3-5' | '3-3-3-3-3'; priceTolerance: number;
    // Larger-degree 1/A or 5/C placement is not established by a local wedge.
    position: 'unverified'; overlap: { low: number; high: number };
    oneThree: [ChartPoint, ChartPoint]; twoFour: [ChartPoint, ChartPoint];
    width: { first: number; later: number }; apexTime: number;
    fifthVsBoundary: { linePrice: number; signedDelta: number; position: 'inside' | 'on-line' | 'throw-over' } };
};
export type ElliottSubwaveMatch = {
  pivotWidth: 1 | 2 | 5; observedAt: number; formationScale: PatternFormationScale;
  pattern: 'five-outer' | 'three-outer'; points: ChartPoint[]; pointLabels: string[];
};
export type ElliottSubdivisionLeg = {
  wave: string; expected: 3 | 5; from: ChartPoint; to: ChartPoint;
  state: 'matched' | 'unresolved'; match?: ElliottSubwaveMatch;
  scans: { pivotWidth: 1 | 2 | 5; pivots: number; outcome: 'matched' | 'endpoint-unresolved' | 'count-mismatch' | 'price-rule-mismatch' | 'amplitude-insufficient' | 'ambiguous-order' }[];
};
export type ElliottSubdivisions = {
  rule: 'one-level-v1'; checkedAt: number; depth: 1;
  state: 'matched' | 'partial' | 'unresolved'; expected: (3 | 5)[]; legs: ElliottSubdivisionLeg[];
};
export type ElliottSubdivisionGeometry = {
  parentId: string; parentKind: ElliottGeometry['kind']; parentDirection?: 'up' | 'down'; flatVariant?: ElliottFlatVariant;
  triangleVariant?: ElliottTriangleVariant; triangleRunning?: boolean; triangleBarrierSide?: 'upper' | 'lower'; wave: string;
  diagonalRole?: ElliottDiagonalRole; diagonalVariant?: ElliottDiagonalVariant;
  truncatedFifth?: boolean;
  multipleZigzagPart?: ElliottMultipleZigzagPart;
  checkedAt: number; expected: 3 | 5; match: ElliottSubwaveMatch;
};
export type RectanglePatternGeometry = {
  patternId: string; part: 'upper' | 'lower'; observedAt: number;
  upper: [ChartPoint, ChartPoint]; lower: [ChartPoint, ChartPoint];
  touches: { point: ChartPoint; side: 'high' | 'low' }[];
  startTime: number; height: number; formationScale: PatternFormationScale;
  formationVolume: { earlyMean?: number; lateMean?: number; ratio?: number };
  breakout?: NonNullable<TriangleGeometry['breakout']>;
  invalidation: { buffer: number; touchTolerance: number; reclaimCloses: number; expiresAt: number; retentionBars: number };
};
export type CupHandleGeometry = {
  patternId: string; part: 'shape' | 'rim'; observedAt: number;
  leftRim: ChartPoint; bottom: ChartPoint; rightRim: ChartPoint; handleLow: ChartPoint;
  resistance: number; height: number; formationScale: PatternFormationScale;
  cup: { bars: number; floorBars: number; minimumFloorBars: number; floorCeiling: number; rimDifference: number };
  priorTrend: PatternPriorTrend & { advance: number; retracement: number };
  handle: { bars: number; retracement: number; cupMeanVolume?: number; meanVolume?: number; volumeRatioToCup?: number };
  breakout?: NonNullable<TriangleGeometry['breakout']>;
  invalidation: { buffer: number; handleFloor: number; maxHandleBars: number; expiresAt: number; reclaimCloses: number; retentionBars: number };
};
export type InvertedCupHandleGeometry = {
  patternId: string; part: 'shape' | 'rim'; observedAt: number;
  leftRim: ChartPoint; top: ChartPoint; rightRim: ChartPoint;
  support: number; height: number; formationScale: PatternFormationScale;
  cup: { bars: number; crestBars: number; minimumCrestBars: number; crestFloor: number; rimDifference: number };
  // Cup geometry is frozen at first observation. A still-forming handle
  // accumulates actual closed highs until the first closing breakdown.
  handle: { high: ChartPoint; height: number; bars: number; observedThrough: number; retracement: number; inCommonBand: boolean;
    volumeBars: number; volumeObservedThrough: number; cupMeanVolume?: number; meanVolume?: number; volumeRatioToCup?: number };
  breakout?: NonNullable<TriangleGeometry['breakout']>;
  invalidation: { buffer: number; cupCeiling: number; maxHandleBars: number; expiresAt: number; reclaimCloses: number; retentionBars: number };
};
export type RoundingBottomGeometry = {
  patternId: string; part: 'shape' | 'resistance'; observedAt: number;
  leftHigh: ChartPoint; bottom: ChartPoint; recovery: ChartPoint;
  resistance: number; height: number; formationScale: PatternFormationScale;
  bowl: { bars: number; declineBars: number; advanceBars: number; floorBars: number; minimumFloorBars: number; floorCeiling: number; floorFrom: number; floorTo: number; recoveryFraction: number; largestAdvanceStep: number; maximumAdvanceStep: number };
  priorTrend: PatternPriorTrend;
  formationVolume: { declineMean?: number; floorMean?: number; advanceMean?: number; floorToDecline?: number; advanceToFloor?: number };
  breakout?: Omit<NonNullable<TriangleGeometry['breakout']>, 'target' | 'reachedAt'>;
  invalidation: { buffer: number; bottomFloor: number; maxWaitBars: number; expiresAt: number; reclaimCloses: number; retentionBars: number };
};
export type RoundingTopGeometry = {
  patternId: string; part: 'shape' | 'support'; observedAt: number;
  leftLow: ChartPoint; top: ChartPoint; rollover: ChartPoint;
  support: number; height: number; formationScale: PatternFormationScale;
  dome: { bars: number; advanceBars: number; declineBars: number; crestBars: number; minimumCrestBars: number; crestFloor: number; crestFrom: number; crestTo: number; returnFraction: number; largestDeclineStep: number; maximumDeclineStep: number };
  priorTrend: PatternPriorTrend;
  formationVolume: { advanceMean?: number; crestMean?: number; declineMean?: number; crestToAdvance?: number; declineToCrest?: number };
  breakout?: NonNullable<TriangleGeometry['breakout']>;
  invalidation: { buffer: number; topCeiling: number; maxWaitBars: number; expiresAt: number; reclaimCloses: number; retentionBars: number };
};
export type TriangleGeometry = {
  family: 'ascending' | 'descending' | 'symmetrical'; observedAt: number;
  upper: [ChartPoint, ChartPoint]; lower: [ChartPoint, ChartPoint];
  touches: { point: ChartPoint; side: 'high' | 'low' }[];
  startTime: number; apexTime: number; height: number; remainingWidth: number;
  formationVolume: { earlyMean?: number; lateMean?: number; ratio?: number; contracted: boolean };
  breakout?: { point: ChartPoint; closedAt: number; direction: 'up' | 'down'; boundary: number; target?: number; reachedAt?: number;
    volume: { baselineBars: number; baselineMean?: number; actual: number; ratio?: number; expanded: boolean } };
  invalidation: { buffer: number; reclaimCloses: number };
};
export type WedgeGeometry = Omit<TriangleGeometry, 'family' | 'breakout'> & {
  family: 'rising' | 'falling'; formationScale: PatternFormationScale;
  // Wedges have no universal triangle-style measured target. Record only
  // the actual breakout, including breaks opposite to the shape's bias.
  breakout?: Omit<NonNullable<TriangleGeometry['breakout']>, 'target' | 'reachedAt'>;
};
export type FlagGeometry = {
  patternId: string; part: 'pole' | 'upper' | 'lower'; family: 'flag' | 'pennant'; direction: 'bullish' | 'bearish';
  observedAt: number; formationScale: PatternFormationScale;
  pole: { from: ChartPoint; to: ChartPoint; bars: number; height: number; efficiency: number;
    brokenLevel: ChartPoint; breakClosedAt: number; baselineFrom: number; baselineTo: number;
    volume: { baselineBars: number; baselineMean?: number; mean?: number; ratio?: number; expanded: boolean } };
  upper: [ChartPoint, ChartPoint]; lower: [ChartPoint, ChartPoint];
  touches: { point: ChartPoint; side: 'high' | 'low' }[];
  consolidation: { bars: number; retracement: number; meanVolume?: number; volumeRatioToPole?: number; contracted: boolean; expiresAt: number };
  apexTime?: number;
  breakout?: NonNullable<TriangleGeometry['breakout']>;
  invalidation: { buffer: number; reclaimCloses: number; maxRetracement: number; retentionBars: number };
};
export type WyckoffBreakoutGeometry = {
  kind: 'breakout' | 'retest'; direction: 'bullish' | 'bearish';
  range: { low: number; high: number; formedAt: number };
  signal: { point: ChartPoint; closedAt: number; followedAt?: number; volume: number; baselineVolume: number; volumeRatio: number; spread: number; baselineSpread: number; spreadRatio: number };
  retest?: { point: ChartPoint; closedAt: number; followedAt?: number; departure: ChartPoint; departureClosedAt: number; volume: number; baselineVolume: number; volumeRatioToSignal: number; spread: number; spreadRatioToSignal: number };
  invalidation: { extreme: number; buffer: number; insideCloses: number; expiresAt: number; retestExtreme?: number };
};
export type PatternPriorTrend = { status: 'supported' | 'unsupported' | 'insufficient'; highs: ChartPoint[]; lows: ChartPoint[] };
export type PatternVolume = { baselineBars: number; baselineMean?: number; breakVolume?: number; ratio?: number; expanded: boolean };
export type PatternFormationScale = { atr: number; period: 14; closedAt: number };
export type DoublePatternGeometry = {
  direction: 'top' | 'bottom'; observedAt: number; formationScale: PatternFormationScale;
  turns: [ChartPoint, ChartPoint, ChartPoint]; neckline: number; height: number; endpointDifference: number;
  priorTrend: PatternPriorTrend; volume: PatternVolume;
  breakout?: { point: ChartPoint; closedAt: number; target?: number; reachedAt?: number };
  invalidation: { outerBoundary: number; buffer: number; reclaimCloses: number; expiresAt: number };
};
export type TriplePatternGeometry = Omit<DoublePatternGeometry, 'turns' | 'endpointDifference'> & {
  patternId: string; part: 'shape' | 'neck';
  turns: [ChartPoint, ChartPoint, ChartPoint, ChartPoint, ChartPoint];
  endpointSpread: number; necklineSource: ChartPoint;
  formationVolume: { earlyBars: number; lateBars: number; earlyMean?: number; lateMean?: number; ratio?: number; contracted: boolean };
};
export type HeadShouldersGeometry = {
  direction: 'top' | 'bottom'; observedAt: number;
  formationScale?: PatternFormationScale;
  neckline: [ChartPoint, ChartPoint]; height: number; shoulderDifference: number;
  priorTrend: PatternPriorTrend;
  volume: PatternVolume;
  breakout?: { time: number; closedAt: number; neckline: number; target?: number; reachedAt?: number };
  invalidation: { headBoundary: number; buffer: number; reclaimCloses: number; expiresAt?: number };
};
export type HarmonicFamily = 'gartley' | 'bat' | 'butterfly' | 'crab' | 'deep-crab' | 'alternate-bat' | 'cypher' | 'abcd' | 'alternate-abcd' | 'shark' | '5-0' | 'three-drives';
export type HarmonicRatio = { name: 'AB/XA' | 'BC/AB' | 'CD/BC' | 'AD/XA' | 'CD/AB' | 'XC/XA' | 'CD/XC' | 'XC/0X' | '第二驱动/第一修正' | '第三驱动/第二修正'; value: number; minimum: number; maximum?: number; maximumExclusive?: boolean };
export type HarmonicGeometry = {
  family: HarmonicFamily;
  abcd?: {
    legs: { ab: number; bc: number; cd: number };
    equalityPrice: number;
    completionZone: { low: number; high: number };
    duration: { abBars: number; cdBars: number; ratio: number };
  };
  alternateAbcd?: {
    legs: { ab: number; bc: number; cd: number };
    projection: { abMultiple: 1.27 | 1.618; bcMultiple: 1.618 | 2.24; abPrice: number; bcPrice: number; relativeGap: number; tolerance: number };
    equalityPrice: number; completionZone: { low: number; high: number };
    duration: { abBars: number; cdBars: number; ratio: number };
  };
  shark?: {
    legs: { ox: number; xa: number; ab: number; bc: number };
    completionZone: { low: number; high: number };
    projections: { ox: { low: number; high: number }; ab: { low: number; high: number } };
  };
  fiveZero?: {
    legs: { xa: number; ab: number; bc: number; cd: number };
    halfRetracement: number; reciprocalPrice: number; reciprocalRatio: number;
    halfZone: { low: number; high: number }; reciprocalZone: { low: number; high: number };
    confluence: { relativeGap: number; tolerance: number; overlap?: { low: number; high: number }; terminalInside: boolean };
  };
  threeDrives?: {
    multiple: 1.13 | 1.27 | 1.618;
    drives: { length: number; bars: number }[]; corrections: { length: number; bars: number }[];
    symmetry: { drivePrice: number; correctionPrice: number; driveTime: number; correctionTime: number; maximum: number };
    completionZone: { low: number; high: number };
  };
  // Old generated snapshots can preserve the family without inventing evidence.
  evidence?: {
    direction: 'bullish' | 'bearish'; observedAt: number; ratios: HarmonicRatio[];
    formationScale?: PatternFormationScale;
    invalidation: { price: number; direction: 'below' | 'above'; basis: 'x' | 'xa-envelope' | 'ab-envelope' | 'shark-envelope' | 'bc-retracement' | 'drive-projection'; inclusive?: boolean };
  };
};
export type ChanLegStrength = {
  direction: 'up' | 'down'; observedAt: number;
  /** secondsPerBar is a legacy duration hint; interval carries calendar-month semantics. */
  sample: { from: number; to: number; bars: number; interval?: Interval; secondsPerBar: number; historyStart: number };
  price: { change: number; changePercent: number; elapsedBars: number; changePerBar: number };
  // Histogram = DIF - DEA, without the optional factor of two. Areas are
  // sums of per-bar heights, including both endpoint bars, not time integrals.
  macd: { status: 'available'; positiveArea: number; negativeArea: number; absoluteArea: number;
    directionArea: number; directionPeak: number; difFrom: number; difTo: number; deaFrom: number; deaTo: number }
    | { status: 'insufficient-history'; validBars: number };
};
export type ChanStrengthLeg = { from: ChartPoint; to: ChartPoint; observedAt: number; tentative: boolean; strength: ChanLegStrength; range?: ChanPriceRange };
export type ChanStrengthComparison = {
  earlierIndex: number; laterIndex: number; direction: 'up' | 'down'; observedAt: number;
  // Structural endpoint comparison; internal segment extremes may differ.
  newPriceExtreme: boolean;
  rangeExtreme?: { earlier: ChartPoint; later: ChartPoint; newExtreme: boolean };
  macd: { status: 'available'; area: { earlier: number; later: number; ratio?: number; relation: 'smaller' | 'equal' | 'larger' };
    peak: { earlier: number; later: number; ratio?: number; relation: 'smaller' | 'equal' | 'larger' } }
    | { status: 'insufficient-history' };
};
export type ChanStrokeGeometry = {
  kind: 'chan-strokes'; strokes: ChanStrengthLeg[]; strengthComparison?: ChanStrengthComparison;
};
export type ChanPriceRange = { low: ChartPoint; high: ChartPoint };
export type ChanFeatureUnit = {
  from: ChartPoint; to: ChartPoint; observedAt: number; tentative: boolean; range?: ChanPriceRange;
};
export type ChanFeatureSequence = {
  fractal: 'top' | 'bottom'; formed: boolean; allInputsFixed: boolean;
  inclusionRule?: 'boundary-v1' | 'ordinary-v2';
  elements: { low: number; high: number; members: ChanFeatureUnit[]; mergeDirection?: 'up' | 'down' }[];
  breakRequired: boolean;
  breakWitness?: { unit: ChanFeatureUnit; threshold: number; extreme: number };
};
export type ChanSegmentProof = {
  primary: ChanFeatureSequence;
  gap?: { low: number; high: number };
  reverse?: ChanFeatureSequence;
  evidenceThrough: number; observedAt: number;
};
export type ChanSegmentGeometry = {
  kind: 'feature-sequence'; level: number;
  segments: {
    from: ChartPoint; to: ChartPoint; inputUnits: number; observedAt: number; range?: ChanPriceRange;
    confirmation: 'feature' | 'gap-reversal' | 'pending';
    strength?: ChanLegStrength;
    proof?: ChanSegmentProof;
  }[];
  strengthComparison?: ChanStrengthComparison;
};
export type ChanCenterUnit = { from: ChartPoint; to: ChartPoint; observedAt: number; range?: ChanPriceRange };
export type ChanMovementClass = 'consolidation' | 'uptrend' | 'downtrend' | 'unresolved';
export const chanMovementNames: Record<ChanMovementClass, string> = {
  consolidation: '单中枢盘整', uptrend: '中枢上移', downtrend: '中枢下移', unresolved: '待分类',
};
export type ChanMovementPart = ChanCenterUnit & {
  role: 'entry' | 'center' | 'connector' | 'exit' | 'unclassified';
  inputStart: number; inputEnd: number; tentative: boolean; centerIndex?: number;
  strength?: ChanLegStrength;
};
export type ChanMovementDecomposition = {
  rule: 'bounded-center-parts-v1'; parts: ChanMovementPart[];
  lastCenter?: {
    centerPartIndex: number; beforePartIndex: number; afterPartIndex: number;
    comparison: ChanStrengthComparison; middle?: ChanMacdMiddle;
  };
};
export type ChanMovementGeometry = {
  rule: 'recursive-center-candidate-v1'; level: number;
  classification: ChanMovementClass; direction: 'up' | 'down';
  centerDirection: 'up' | 'down';
  observedAt: number; completion: 'unverified';
  boundary: { segmentLevel: number; confirmation: 'feature' | 'gap-reversal' | 'pending'; observedAt: number };
  children: (ChanCenterUnit & {
    source: 'segment' | 'movement-candidate'; segmentLevel: number; tentative: boolean;
    classification?: ChanMovementClass;
  })[];
  centers: {
    from: number; to: number; low: number; high: number; zLow: number; zHigh: number;
    inputStart: number; inputEnd: number; formedAt: number; observedAt: number;
    relation?: ChanCenterRelation;
  }[];
  checks: { fixedInputs: number; boundaryFixed: boolean; childrenClassified: boolean; centersAligned: boolean | null };
  decomposition?: ChanMovementDecomposition;
  expansionClusters?: ChanExpansionCluster[];
  unresolved: string[];
};
export type ChanCenterZRange = {
  units: number; low: number; high: number;
  // DD=min(dn), GG=max(gn), D=max(dn), G=min(gn). D may exceed G.
  maximumLow: number; minimumHigh: number;
};
export type ChanCenterEvolution = {
  kind: 'formed' | 'extended' | 'extension-stopped';
  observedAt: number; coveredThrough: number; coveredUnits: number;
  zWaves: ChanCenterZRange;
  // Initial three units, newly admitted connector+Z, or excluded connector+Z.
  basis: ChanCenterUnit[];
};
export type ChanCenterRelation = 'above-separated' | 'below-separated' | 'ranges-overlap' | 'cores-touch' | 'cores-overlap';
export type ChanCenterRelationStep = {
  observedAt: number; relation: ChanCenterRelation;
  previous: ChanCenterZRange; current: ChanCenterZRange;
  // Envelope overlap and the overlap of the actual witness pair are distinct.
  overlap?: { low: number; high: number; witnessLow: number; witnessHigh: number };
  separation?: { low: number; high: number; distance: number };
  witnesses: { previous: ChanCenterUnit; current: ChanCenterUnit };
};
export type ChanCenterExpansion = {
  rule: 'separated-core-expansion-v1'; unitLevel: number; side: 'above' | 'below'; observedAt: number;
  previous: { from: number; low: number; high: number; formedAt: number };
  current: { from: number; low: number; high: number; formedAt: number };
  // Frozen first qualifying observation; later extensions do not replace it.
  first: ChanCenterRelationStep; preceding?: ChanCenterRelationStep;
};
export type ChanExpansionCluster = {
  unitLevel: number; memberIndices: number[]; formedAt: number;
  links: { previousIndex: number; currentIndex: number; expansion: ChanCenterExpansion }[];
};
export type ChanMacdLineWindow = {
  minimum: { time: number; value: number }; maximum: { time: number; value: number };
  closest: { time: number; value: number };
  zeroTouches: number; firstZeroTouch?: number;
  signChanges: number;
  // Actual consecutive close samples. No interpolated intrabar crossing time.
  firstSignChange?: { from: { time: number; value: number }; to: { time: number; value: number } };
};
export type ChanMacdMiddle = {
  rule: 'adjacent-middle-macd-v1'; from: ChartPoint; to: ChartPoint; observedAt: number;
  sample: { bars: number; validBars: number; interval?: Interval; secondsPerBar: number; historyStart: number };
  reference: { from: ChartPoint; to: ChartPoint; bars: number; validBars: number };
  macd: { status: 'insufficient-history' } | {
    status: 'available'; dif: ChanMacdLineWindow; dea: ChanMacdLineWindow;
    // Both line values are taken from this same actual close sample.
    closestTogether: { time: number; dif: number; dea: number; maximumAbsolute: number };
    referencePeaks: { dif: number; dea: number };
    normalizedTogether?: { time: number; dif: number; dea: number; difFraction: number; deaFraction: number; maximumFraction: number };
  };
};
export type ChanCenterExcursion = {
  direction: 'up' | 'down'; boundary: number;
  // An endpoint crossing by a confirmed reverse connector. This is distinct
  // from detail.departure, the same-direction Z that stops extension.
  exit: ChanCenterUnit; observedAt: number;
  // The unit immediately before the initial core versus this exact exit.
  // These are structural inputs, not completed A/C movement types.
  strength?: { rule: 'center-adjacent-units-v1'; entry?: ChanStrengthLeg; exit: ChanStrengthLeg; comparison?: ChanStrengthComparison; middle?: ChanMacdMiddle };
  retest?: { unit: ChanCenterUnit; extreme: ChartPoint; state: 'returned' | 'outside'; observedAt: number };
  // First subsequent confirmed input whose actual range reaches the boundary.
  // The extreme time is not asserted to be the first intrabar crossing time.
  laterReturn?: { unit: ChanCenterUnit; extreme: ChartPoint; observedAt: number };
};
export type ChanCenterExcursions = {
  rule: 'confirmed-unit-excursions-v1'; checkedAt: number; attempts: ChanCenterExcursion[];
};
export type ChanExcursionGeometry = {
  rule: 'center-excursion-path-v1';
  center: { unitLevel: number; from: number; low: number; high: number; formedAt: number };
  attempt: ChanCenterExcursion; sequence: number; checkedAt: number; observedAt: number;
};
export type ChanCenterGeometry = {
  kind: 'overlap'; unitLevel: number; units: number;
  formedAt: number; observedAt: number;
  // Optional so historical snapshots do not acquire invented evidence.
  detail?: {
    zWaves: { direction: 'up' | 'down'; units: number; low: number; high: number;
      maximumLow?: number; minimumHigh?: number;
      members?: ChanCenterUnit[] };
    // Snapshot dependency records, not a promise that lower structures never redraw.
    evolution?: ChanCenterEvolution[];
    excursions?: ChanCenterExcursions;
    // Missing on older snapshots, whose original extension convention is preserved.
    extension?: { rule: 'z-waves-v1'; boundary: 'inclusive'; state: 'open' | 'waiting-z-wave' | 'stopped';
      connector?: ChanCenterUnit };
    departure?: ChanCenterUnit & { direction: 'above' | 'below' };
    previous?: {
      from: number; to: number; low: number; high: number; zLow: number; zHigh: number;
      relation: ChanCenterRelation;
      observedAt: number;
      comparison?: { rule: 'z-wave-relations-v1'; steps: ChanCenterRelationStep[] };
      expansion?: ChanCenterExpansion;
    };
  };
};
export type ChanCandleCenterGeometry = {
  rule: 'minimum-three-candle-overlap-v1'; interval: Interval;
  low: number; high: number; formedAt: number;
  candles: [Pick<Candle, 'time' | 'low' | 'high'>, Pick<Candle, 'time' | 'low' | 'high'>, Pick<Candle, 'time' | 'low' | 'high'>];
};
export type GannGeometry = {
  kind: 'fan'; anchor: ChartPoint; anchorKind: 'low' | 'high'; observedAt: number;
  unitMode: 'swing' | 'manual'; priceUnit: number; secondsPerBar: number;
  calibration?: [ChartPoint, ChartPoint]; ratio: { price: number; time: number };
  // Arithmetic price per time; on a log scale the renderer must draw a curve.
  priceSpace: 'arithmetic';
};
export type GannBoxGeometry = {
  kind: 'box'; anchors: [ChartPoint, ChartPoint]; anchorSource: 'confirmed-swings' | 'user';
  anchorKinds?: ['low', 'high'] | ['high', 'low']; observedAt: number; secondsPerBar: number;
  partitions: 2 | 4 | 8; diagonals: boolean; priceSpace: 'arithmetic'; bars: number;
  priceLevels: { fraction: number; price: number }[];
  timeLevels: { fraction: number; time: number }[];
};
export type GannReferenceAnchor = { point: ChartPoint; source: 'confirmed-swing' | 'user'; kind?: 'high' | 'low'; observedAt: number };
export type GannSquareNineGeometry = {
  kind: 'square-nine'; anchor: GannReferenceAnchor; priceUnit: number; normalizedPrice: number;
  direction: 'both' | 'above' | 'below'; fromTime: number; toTime: number;
  levels: { angle: number; rootIncrement: number; lower: number | null; upper: number }[];
};
export type GannTimeCyclesGeometry = {
  kind: 'time-cycles'; anchor: GannReferenceAnchor; unit: 'bars' | 'hours' | 'days' | 'weeks';
  secondsPerUnit: number; periods: number[]; repeats: number; direction: 'forward' | 'backward' | 'both'; checkedAt: number;
  events: { time: number; offset: number; counts: { period: number; repeat: number }[] }[];
};
export type SmtComparison = {
  kind: 'smt'; interval: Interval; source: DataSource;
  primary: { symbol: string; points: [ChartPoint, ChartPoint]; relation: string; tolerance: number };
  reference: { symbol: string; points: [ChartPoint, ChartPoint]; relation: string; tolerance: number };
  correlation: { windowBars: number; formation: number; current: number; from: number; to: number };
  observedAt: number; expiresAt: number; pairingToleranceBars: number;
  followthrough: { price: number; direction: 'above' | 'below'; confirmedAt?: number };
};
export type StructureBasis = { method: string; convention: string; factors: string[]; invalidation: string };
export type StructureAssessment = {
  method: 'coink-evidence-v1' | LegacyMethod<'coink-evidence-v1'>; score: number;
  components: { geometry: number; retests: number; recency: number; proximity: number; confluence: number };
  independentTests: number; observedRejections: number; closeViolations: number;
  ageBars: number; distanceAtr: number; confluenceKinds: StructureKind[];
  invalidation: string; factors: string[];
};
export type StructureKind = 'gann-square-nine' | 'gann-time-cycles' | 'gann-box' | 'support' | 'resistance' | 'trend' | 'fvg' | 'order-block' | 'structure-break' | 'bos' | 'choch' | 'liquidity-sweep' | 'swing' | 'chan-fractal' | 'chan-stroke' | 'chan-segment' | 'chan-center' | 'chan-candle-center' | 'chan-movement' | 'chan-excursion' | 'harmonic' | 'double-top' | 'double-bottom' | 'triple-top' | 'triple-bottom' | 'head-shoulders-top' | 'head-shoulders-bottom' | 'triangle-ascending' | 'triangle-descending' | 'triangle-symmetrical' | 'wedge-rising' | 'wedge-falling' | 'flag-bullish' | 'flag-bearish' | 'pennant-bullish' | 'pennant-bearish' | 'elliott-impulse' | 'elliott-correction' | 'elliott-zigzag' | 'elliott-flat' | 'elliott-triangle' | 'elliott-diagonal' | 'elliott-multiple-zigzag' | 'elliott-zigzag-part' | 'elliott-subdivision' | 'wyckoff-range' | 'wyckoff-spring' | 'wyckoff-upthrust' | 'wyckoff-test' | 'wyckoff-sos' | 'wyckoff-sow' | 'wyckoff-lps' | 'wyckoff-lpsy' | 'smt-bullish' | 'smt-bearish' | 'smt-followthrough' | 'gann-fan' | 'rectangle-range' | 'cup-handle' | 'inverted-cup-handle' | 'rounding-bottom' | 'rounding-top' | 'broadening-range' | 'broadening-right-ascending' | 'broadening-right-descending' | 'broadening-wedge-ascending' | 'broadening-wedge-descending' | 'diamond-top' | 'diamond-bottom' | 'diamond-range' | 'price-action' | 'method-pattern';
export type ChartStructure = {
  smc?: import('./smc-structure').SmcEvent;
  region?: import('./region-geometry').RegionGeometry;
  priceAction?: PriceActionGeometry;
  id: string; kind: StructureKind; label: string; type: AiDrawing['type']; points: ChartPoint[];
  color: string; status: 'tentative' | 'confirmed'; evidenceIds: string[]; explanation: string;
  score: number; confirmedAt: number;
  assessment?: StructureAssessment;
  basis?: StructureBasis;
  trendLine?: TrendLineGeometry;
  fractalKind?: 'high' | 'low';
  pointLabels?: string[];
  comparison?: SmtComparison;
  gann?: GannGeometry;
  gannBox?: GannBoxGeometry;
  gannSquareNine?: GannSquareNineGeometry;
  gannTimeCycles?: GannTimeCyclesGeometry;
  chanCenter?: ChanCenterGeometry;
  chanCandleCenter?: ChanCandleCenterGeometry;
  chanSegment?: ChanSegmentGeometry;
  chanStroke?: ChanStrokeGeometry;
  chanMovement?: ChanMovementGeometry;
  chanExcursion?: ChanExcursionGeometry;
  harmonic?: HarmonicGeometry;
  headShoulders?: HeadShouldersGeometry;
  doublePattern?: DoublePatternGeometry;
  triplePattern?: TriplePatternGeometry;
  wyckoffBreakout?: WyckoffBreakoutGeometry;
  triangle?: TriangleGeometry;
  wedge?: WedgeGeometry;
  flag?: FlagGeometry;
  rectanglePattern?: RectanglePatternGeometry;
  cupHandle?: CupHandleGeometry;
  invertedCupHandle?: InvertedCupHandleGeometry;
  roundingBottom?: RoundingBottomGeometry;
  roundingTop?: RoundingTopGeometry;
  envelopePattern?: EnvelopePatternGeometry;
  elliott?: ElliottGeometry;
  elliottSubdivision?: ElliottSubdivisionGeometry;
};
export type ChartEvidence = { id: string; label: string; point: ChartPoint; kind: 'support' | 'resistance' | 'low' | 'high' | 'close' | 'pattern' | 'user'; structureId?: string };
export type ChartEditStep = {
  command: string; status: 'prepared' | 'protected' | 'unchanged' | 'declined' | 'cancelled' | 'failed' | 'not-executed';
  targetIds: string[]; operationCount: number; note?: string;
};
export type ChartEditObject = Pick<AiDrawing, 'id' | 'type' | 'label' | 'points' | 'color' | 'lineStyle' | 'lineWidth' | 'hidden' | 'category' | 'originRunId' | 'updatedRunId'>;
export type ChartEditReceipt = {
  schema: 1; status: 'prepared' | 'rejected'; steps: ChartEditStep[];
  before: { revision: number; runId?: string; objects: ChartEditObject[] };
  after: { revision: number; runId: string; objects: ChartEditObject[] };
};
type DrawingMethodId = 'coink-evidence-v1' | 'coink-chan-v1' | 'coink-chan-v2' | 'coink-chan-v3' | 'coink-school-v1';
export type ChartState = {
  schema: 1; sessionId: string; symbol: string; interval: Interval; revision: number;
  runId: string; snapshotId: string; objects: AiDrawing[]; editedFromRunId?: string; explainedFromRunId?: string;
  researchAppendFrom?: string;
  restoredFromRunId?: string; undoneRunId?: string;
  historyReceipt?: import('./chart-history.ts').ChartHistoryReceipt;
  editReceipt?: ChartEditReceipt;
  structures?: ChartStructure[];
  selectionReceipts?: import('./chart-selection.ts').ChartSelectionReceipt[];
  drawingMethod?: { id: DrawingMethodId | LegacyMethod<DrawingMethodId>; school?: string; name: string; description: string; maxDrawings: number; recommendedIds: string[]; notices?: string[] };
  snapshot: { source: DataSource; isDemo: boolean; capturedAt: number; firstTime: number; lastTime: number; candleCount: number; candles?: Candle[]; visibleRange?: { from: number; to: number }; market?: import('./market-data.ts').MarketIdentity; quality?: import('./market-data.ts').MarketQuality; provenance?: import('./market-data.ts').MarketProvenance; ticker?: import('./types.ts').MarketData['ticker']; priceScale?: import('./market-data.ts').MarketPriceScale };
  changes: { action: 'create' | 'update' | 'remove'; id: string; label: string }[];
  notices: string[];
};
export type ChartSnapshotInput = {
  symbol: string; interval: Interval; source: DataSource; isDemo: boolean; capturedAt: number; candles: Candle[];
  market?: import('./market-data').MarketIdentity; snapshotToken?: string; visibleRange?: { from: number; to: number };
  trades?: { id: string; time: number; price: number; size: number; side: 'buy' | 'sell' }[];
  reference?: { symbol: string; market: import('./market-data').MarketIdentity; capturedAt: number; candles: Candle[] };
};
export type ChartOperation =
  | { action: 'create'; type: AiDrawing['type']; anchors: string[]; label: string; color?: string; lineExtent?: import('./line-geometry').LineExtent }
  | { action: 'update'; id: string; anchors?: string[]; label?: string; color?: string; lineStyle?: 'solid' | 'dashed'; lineWidth?: number; hidden?: boolean }
  | { action: 'remove'; id: string };
export type ChartReceipt = { runId: string; revision: number; status: 'drawing' | 'applied' | 'hidden' | 'unavailable'; count: number; reason?: 'no-matching-pane' };

export function chartSourceMatches(chart: ChartState, market: {source: string; isDemo: boolean; market?: {id: string}}) {
  return chart.snapshot.source === market.source && chart.snapshot.isDemo === market.isDemo && chart.snapshot.market?.id === market.market?.id;
}
