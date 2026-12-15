import { useText } from '../language';
import { currentStorageKey } from '../../shared/legacy-coink';
import { advanceManualHistory, readManualHistory, manualHistoryDrawings, type ManualHistory, type ManualHistoryOperation } from '../manual-drawing-history';
import { useCallback, useEffect, useMemo, useRef, useState, type PointerEvent as ReactPointerEvent } from 'react';
import {
  CandlestickSeries, ColorType, CrosshairMode, HistogramSeries, LineSeries,
  LineStyle, PriceScaleMode, createChart, createTextWatermark,
  type AutoscaleInfo, type IChartApi, type IPriceLine, type ISeriesApi, type Logical,
  type UTCTimestamp, type Time, type TickMarkType,
} from 'lightweight-charts';
import { BellPlus, Camera, Crosshair, Eraser, Info, ListFilter, LocateFixed, Maximize2, Minus, Settings2, Square, Trash2, TrendingUp } from 'lucide-react';
import './MarketChart.css';
import { getScopedItem, onStorageScopeChange, scopedStorageKey, setScopedItem, storageScopeVersion } from '../storage';
import AiDrawingPlayback from './AiDrawingPlayback';
import AiDrawingInspector from './AiDrawingInspector';
import { projectArithmeticLine } from './gann-projection';
import type { ChartReceipt, ChartState } from '../../shared/chart';
import { chartCrosshairTime, chartTickTime } from '../chart-time';
import { currentTimeDisplay, formatMarketTime, marketTimeZoneLabel } from '../../shared/market-time';
import { formatPrice, formatMarketPrice, chartPriceFormat } from '../../shared/price-format';
import NumericValue from './NumericValue';
import {refreshNarrowPriceAxis,type NarrowPriceAxis} from '../price-axis';
import type { MarketPriceScale } from '../../shared/market-data';
import { annotationExtent } from './annotation-viewport';
import { useMarketHistory } from './useMarketHistory';
import type { MarketHistoryTarget } from '../market-history';
import { DEFAULT_MAIN_PARAMETERS, type MainIndicatorParameters } from '../../shared/chart-indicator-settings';
import { formatIndicator, indicatorUnit, indicatorMinMove } from '../indicator-format';
import { calculateSubIndicator, calculateKDJ as kdj, calculateStochastic as stochastic, calculateCCI as cci, calculateADX as adx } from '../../shared/sub-indicators';
import IndicatorCalculationDetails from './IndicatorCalculationDetails';
import ManualDrawingControls, { manualDrawingLabel, manualDrawingName, type ManualDrawing } from './ManualDrawingControls';
import { type LineExtent } from '../../shared/line-geometry';
import { chartExportPng, freezeChartExport, type ChartExportContext } from '../chart-export';
import ChartLayerLegend from './ChartLayerLegend';
import MarketAutoOverlay from './MarketAutoOverlay';
import { autoDrawingObservation, marketAutoDrawings } from './market-auto-drawings';

export interface MarketCandle {
  time: number;
  open: number;
  high: number;
  low: number;
  close: number;
  volume: number;
}

export interface MarketChartProps {
  focus?:import('../../shared/market-study').StudyFocus;
  onStudyPick?:(from:number,to:number)=>void;
  onStudyDrawing?:(id:string)=>void;
  exportContext?: ChartExportContext;
  aiChart?: ChartState;
  animateAi?: boolean;
  replayAi?: number;
  playbackSpeed?: number;
  playbackPaused?: boolean;
  onAiReceipt?: (receipt: ChartReceipt) => void;
  onPrepareDelete?: (id: string) => void;
  onVisibleRange?: (range: { from: number; to: number } | undefined) => void;
  history?: MarketHistoryTarget;
  candles: MarketCandle[];
  priceScale?: MarketPriceScale;
  drawings?: { price: number; label: string; color: string }[];
  chartPatterns?: {
    type: 'trend' | 'rectangle';
    first: { time: number; price: number };
    second: { time: number; price: number };
    label?: string;
    color?: string;
  }[];
  storageKey?: string;
  storageWarning?: string;
  onCreateTrendAlert?: (trend: { first: { time: number; price: number }; second: { time: number; price: number }; extent: LineExtent; kind: 'horizontal' | 'trend' }) => void;
  showVolume?: boolean;
  showEMA?: boolean;
  showMA?: boolean;
  showBBI?: boolean;
  showBoll?: boolean;
  indicatorParameters?: MainIndicatorParameters;
  quoteUnit?: string;
  volumeUnit?: string;
  subIndicator?: 'none' | 'RSI' | 'MACD' | 'ATR' | 'VWAP' | 'KDJ' | 'STOCH' | 'CCI' | 'ADX';
  height?: number;
  theme?: 'light' | 'dark';
  onPriceSelect?: (price: number) => void;
  drawingTool?: MarketDrawingTool;
  onDrawingToolChange?: (tool: MarketDrawingTool) => void;
}

export type MarketDrawingTool = 'cursor' | 'horizontal' | 'trend' | 'ray' | 'rectangle' | 'fib' | 'eraser';
type Tool = MarketDrawingTool;
type DrawTool = Exclude<Tool, 'cursor' | 'eraser'>;
type Point = { logical: number; price: number; time?: number };
type Drawing = ManualDrawing;
type PlotLayout = { width: number; height: number; plotWidth: number; mainHeight: number; volumeHeight: number };
type AnnotationView = {
  time: ReturnType<ReturnType<IChartApi['timeScale']>['getVisibleLogicalRange']>;
  minBarSpacing: number;
  autoScale: boolean;
};
type IndicatorSeries = ISeriesApi<'Line'> | ISeriesApi<'Histogram'>;
type IndicatorPoint = { time: UTCTimestamp; value: number };

const TOOLS = [
  { id: 'cursor', label: '十字线', english: 'Crosshair', icon: Crosshair },
  { id: 'horizontal', label: '水平线 · 单击图表绘制', english: 'Horizontal line · Click the chart to draw', icon: Minus },
  { id: 'trend', label: '线段（趋势线）· 两端之间，不延伸', english: 'Trend line segment · Choose two endpoints', icon: TrendingUp },
  { id: 'ray', label: '向右射线 · 从较早锚点向右延伸', english: 'Right ray · Extends right from the earlier anchor', icon: TrendingUp },
  { id: 'rectangle', label: '矩形区域 · 依次选择两个角', english: 'Rectangle · Choose two opposite corners', icon: Square },
  { id: 'fib', label: '斐波那契回撤 · 依次选择高低点', english: 'Fibonacci retracement · Choose the high and low', icon: ListFilter },
  { id: 'eraser', label: '橡皮擦 · 点击绘图删除', english: 'Eraser · Click a drawing to delete it', icon: Eraser },
] as const;

const FIB_LEVELS = [0, 0.236, 0.382, 0.5, 0.618, 0.786, 1];
const DRAW_COLOR = '#4779ec';
const EMPTY_DRAWINGS: NonNullable<MarketChartProps['drawings']> = [];
const EMPTY_PATTERNS: NonNullable<MarketChartProps['chartPatterns']> = [];
const DRAWING_STORAGE_PREFIX = 'haolo-market-drawings:';
const DRAWING_CHANGE_EVENT = 'coink:market-drawings-changed';
const SETTINGS_STORAGE_KEY = 'coink:chart-settings:v1';
const AUTO_DRAWINGS_STORAGE_KEY = 'coink:market-auto-drawings:v1';
const AUTO_DRAWINGS_CHANGE_EVENT = 'coink:market-auto-drawings-changed';
const SETTINGS_CHANGE_EVENT = 'coink:chart-settings-changed';
const DEFAULT_SETTINGS = {
  scale: 'linear' as 'linear' | 'logarithmic' | 'percentage', autoScale: true,
  priceLine: true, priceLabel: true, verticalGrid: false, horizontalGrid: true,
  wicks: true, borders: false, hollowRising: false, manualDrawings: true, aiAnnotations: true,
  risingColor: '#18ae86', fallingColor: '#ec6674',
};
type ChartSettings = typeof DEFAULT_SETTINGS;
function readChartSettings(): ChartSettings {
  try {
    const value = JSON.parse(getScopedItem(SETTINGS_STORAGE_KEY) ?? 'null');
    if (!value || typeof value !== 'object') return { ...DEFAULT_SETTINGS };
    const settings = { ...DEFAULT_SETTINGS };
    for (const key of Object.keys(settings) as (keyof ChartSettings)[]) {
      if (typeof settings[key] === 'boolean' && typeof value[key] === 'boolean') Object.assign(settings, { [key]: value[key] });
    }
    if (['linear', 'logarithmic', 'percentage'].includes(value.scale)) settings.scale = value.scale;
    for (const key of ['risingColor', 'fallingColor'] as const) if (/^#[0-9a-f]{6}$/i.test(value[key])) settings[key] = value[key];
    return settings;
  } catch { return { ...DEFAULT_SETTINGS }; }
}
function readAutoDrawingSetting() {
  try { return getScopedItem(AUTO_DRAWINGS_STORAGE_KEY) !== 'off'; } catch { return true; }
}
const indicatorNumber = formatIndicator;

type UserDrawingStore = { key: string | undefined; history: ManualHistory; drawings: Drawing[]; raw: string | null; writable: boolean; warning?: string };
function readUserDrawingStore(storageKey?: string): UserDrawingStore {
  const history = readManualHistory(null);
  const empty = {key:storageKey,history,drawings:manualHistoryDrawings(history),raw:null,writable:!storageKey};
  if (!storageKey || typeof window === 'undefined') return empty;
  try {
    const raw = getScopedItem(DRAWING_STORAGE_PREFIX + storageKey), saved = readManualHistory(raw);
    return {key:storageKey,history:saved,drawings:manualHistoryDrawings(saved),raw,writable:true};
  } catch {
    return {...empty,writable:false,warning:'此图表的手绘资料或历史暂不可读，已保留原始资料，暂停修改。可在设置中导出浏览器研究资料。'};
  }
}

function logicalTime(candles: MarketCandle[], logical: number) {
  if (!candles.length) return 0;
  const left = Math.floor(logical);
  const fraction = logical - left;
  const interval = candles.length > 1 ? candles.at(-1)!.time - candles.at(-2)!.time : 60;
  if (left < 0) return candles[0].time + logical * (candles[1] ? candles[1].time - candles[0].time : interval);
  if (left >= candles.length - 1) return candles.at(-1)!.time + (logical - (candles.length - 1)) * interval;
  return candles[left].time + (candles[left + 1].time - candles[left].time) * fraction;
}

function timeLogical(candles: MarketCandle[], time: number) {
  if (!candles.length) return 0;
  if (candles.length === 1) return (time - candles[0].time) / 60;
  if (time <= candles[0].time) return (time - candles[0].time) / (candles[1].time - candles[0].time);
  const last = candles.length - 1;
  if (time >= candles[last].time) return last + (time - candles[last].time) / (candles[last].time - candles[last - 1].time);
  let low = 0, high = last;
  while (low + 1 < high) {
    const middle = (low + high) >> 1;
    if (candles[middle].time <= time) low = middle;
    else high = middle;
  }
  return low + (time - candles[low].time) / (candles[high].time - candles[low].time);
}
const ema = (values: number[], length: number) => {
  const result: (number | null)[] = values.map(() => null);
  if (values.length < length) return result;
  let average = values.slice(0, length).reduce((sum, value) => sum + value, 0) / length;
  result[length - 1] = average;
  for (let i = length; i < values.length; i++) {
    average += (values[i] - average) * 2 / (length + 1);
    result[i] = average;
  }
  return result;
};

function movingAverage(candles: MarketCandle[], length: number) {
  let sum = 0;
  return candles.flatMap((candle, i) => {
    sum += candle.close;
    if (i >= length) sum -= candles[i - length].close;
    return i >= length - 1 ? [{ time: candle.time as UTCTimestamp, value: sum / length }] : [];
  });
}

export function calculateBBI(candles: MarketCandle[], periods: MainIndicatorParameters['bbi'] = DEFAULT_MAIN_PARAMETERS.bbi): IndicatorPoint[] {
  const averages = periods.map(length => movingAverage(candles, length));
  const maximum = Math.max(...periods), longest = periods.indexOf(maximum);
  return averages[longest].map((point, i) => ({
    time: point.time,
    value: averages.reduce((total, values, index) => total + values[i + maximum - periods[index]].value, 0) / periods.length,
  }));
}

// Preserve the existing public chart helpers while using one formula implementation.
export const calculateKDJ = (candles: MarketCandle[]) => kdj(candles) as {time:UTCTimestamp;k:number;d:number;j:number}[];
export const calculateStochastic = (candles: MarketCandle[]) => stochastic(candles) as {k:IndicatorPoint[];d:IndicatorPoint[]};
export const calculateCCI = (candles: MarketCandle[], length = 20) => cci(candles,length) as IndicatorPoint[];
export const calculateADX = (candles: MarketCandle[], length = 14) => adx(candles,length) as {adx:IndicatorPoint[];plusDI:IndicatorPoint[];minusDI:IndicatorPoint[]};

function exponentialAverage(candles: MarketCandle[], length: number) {
  return ema(candles.map(candle => candle.close), length).flatMap((value, i) => value === null ? [] : [{
    time: candles[i].time as UTCTimestamp,
    value,
  }]);
}

function bollingerBands(candles: MarketCandle[], length = 20, deviations = 2) {
  const average = movingAverage(candles, length);
  return average.map((item, index) => {
    const slice = candles.slice(index, index + length);
    const variance = slice.reduce((total, candle) => total + (candle.close - item.value) ** 2, 0) / length;
    const deviation = Math.sqrt(variance) * deviations;
    return { time: item.time, middle: item.value, upper: item.value + deviation, lower: item.value - deviation };
  });
}

export function calculateMainIndicators(candles: MarketCandle[], parameters: MainIndicatorParameters = DEFAULT_MAIN_PARAMETERS) {
  return {
    ema: parameters.ema.map(period => exponentialAverage(candles, period)),
    ma: parameters.ma.map(period => movingAverage(candles, period)),
    bbi: calculateBBI(candles, parameters.bbi),
    boll: bollingerBands(candles, parameters.boll.period, parameters.boll.deviations),
  };
}

function distanceToSegment(x: number, y: number, ax: number, ay: number, bx: number, by: number) {
  const length = (bx - ax) ** 2 + (by - ay) ** 2;
  const t = length ? Math.max(0, Math.min(1, ((x - ax) * (bx - ax) + (y - ay) * (by - ay)) / length)) : 0;
  return Math.hypot(x - (ax + t * (bx - ax)), y - (ay + t * (by - ay)));
}

export default function MarketChart({
  focus,onStudyPick,onStudyDrawing,
  candles, drawings = EMPTY_DRAWINGS, chartPatterns = EMPTY_PATTERNS, showVolume = true, showEMA = false, showMA = false, showBBI = false,
  showBoll = false, subIndicator = 'none', height = 550, theme = 'light', onPriceSelect,
  storageKey, storageWarning, onCreateTrendAlert, drawingTool, onDrawingToolChange, aiChart, animateAi = true, replayAi = 0, playbackSpeed = 1, playbackPaused = false, onAiReceipt, onPrepareDelete, onVisibleRange, history, priceScale,
  indicatorParameters = DEFAULT_MAIN_PARAMETERS, quoteUnit = '报价币', volumeUnit = '原始数量', exportContext,
}: MarketChartProps) {
  const text = useText();
  const activePriceScale = aiChart?.snapshot.priceScale ?? priceScale;
  const number = (value:unknown) => formatMarketPrice(value,activePriceScale);
  const hostRef = useRef<HTMLDivElement>(null);
  const panelRef = useRef<HTMLElement>(null);
  const svgRef = useRef<SVGSVGElement>(null);
  const patternSvgRef = useRef<SVGSVGElement>(null);
  const autoSvgRef = useRef<SVGSVGElement>(null);
  const chartRef = useRef<IChartApi | null>(null);
  const candleRef = useRef<ISeriesApi<'Candlestick'> | null>(null);
  const volumeRef = useRef<ISeriesApi<'Histogram'> | null>(null);
  const linesRef = useRef<ISeriesApi<'Line'>[]>([]);
  const subSeriesRef = useRef<IndicatorSeries[]>([]);
  const priceLinesRef = useRef<IPriceLine[]>([]);
  const narrowAxisRef = useRef<NarrowPriceAxis>({ prices: [], lines: [] });
  const axisFormatRef = useRef<ReturnType<typeof chartPriceFormat> | null>(null);
  const axisThemeRef = useRef(theme); axisThemeRef.current = theme;
  const frameRef = useRef<number | null>(null);
  const scaleFrameRef = useRef<number | null>(null);
  const selectRef = useRef(onPriceSelect);
  const manualSelectRef = useRef<(point: Point) => boolean>(() => false);
  const toolRef = useRef<Tool>('cursor');
  const toolChangeRef = useRef(onDrawingToolChange);
  const rangeCallback = useRef(onVisibleRange); rangeCallback.current = onVisibleRange;
  const candlesForRange = useRef(candles); candlesForRange.current = candles;
  const autoHistoryArmed = useRef(false);
  const [tool, setTool] = useState<Tool>('cursor');
  const [drawingStore, setDrawingStore] = useState<UserDrawingStore>(() => readUserDrawingStore(storageKey));
  const drawingStoreRef = useRef(drawingStore); drawingStoreRef.current = drawingStore;
  const [manualDraftDirty, setManualDraftDirty] = useState(false);
  const userDrawings = drawingStore.key === storageKey ? drawingStore.drawings : [];
  // Old index-only drawings do not contain enough evidence to shift their
  // anchors safely. Preserve those original records and pause history loading.
  const legacyDrawingAnchors = userDrawings.some(d => d.type !== 'horizontal' && (d.first.time === undefined || d.second.time === undefined));
  const historyTarget = !aiChart && !legacyDrawingAnchors ? history : undefined;
  const historyData = useMarketHistory(candles, historyTarget);
  const historyLoader = useRef(historyData.load); historyLoader.current = historyData.load;
  const changeManualHistory = (operation: ManualHistoryOperation): string | undefined => {
    let target = drawingStoreRef.current.key === storageKey ? drawingStoreRef.current : readUserDrawingStore(storageKey);
    try {
      if (storageKey) {
        const latest = readUserDrawingStore(storageKey);
        if (!latest.writable) throw Error(latest.warning!);
        if (latest.raw !== target.raw) {
          drawingStoreRef.current = latest; setDrawingStore(latest);
          throw Error('手绘历史已在其他视图更新，已读取最新版本；请重新核对后操作。未覆盖其他视图。');
        }
        target = latest;
      }
      const next = advanceManualHistory(target.history, operation);
      if (next === target.history) return;
      const raw = JSON.stringify(next);
      // Persist the content and cursor in one write, before announcing success.
      if (storageKey) localStorage.setItem(scopedStorageKey(DRAWING_STORAGE_PREFIX + storageKey),raw);
      const saved = {...target,history:next,drawings:manualHistoryDrawings(next),raw};
      drawingStoreRef.current = saved; setDrawingStore(saved);
      if (storageKey) window.dispatchEvent(new CustomEvent(DRAWING_CHANGE_EVENT,{detail:{key:scopedStorageKey(DRAWING_STORAGE_PREFIX + storageKey)}}));
      else setNotice(['市场身份未核验：手绘与撤销历史仅保留在当前页面。', 'Market identity is unverified. Manual drawings and undo history are kept on this page only.']);
      return;
    } catch (cause) { const message = cause instanceof Error ? cause.message : '浏览器存储不可用'; setNotice([`${message} 本次手绘操作未保存，图形与历史未推进。`, `Could not save the drawing change. The drawings and undo history were kept. Details: ${message}`]); return message; }
  };
  const setUserDrawings = (update: Drawing[] | ((current: Drawing[]) => Drawing[])) => changeManualHistory({action:'edit',update:typeof update === 'function' ? update : () => update});
  const [start, setStart] = useState<Point | null>(null);
  const [pointer, setPointer] = useState<Point | null>(null);
  const [manualSelection, setManualSelection] = useState<{ key: string | undefined; id: string } | null>(null);
  const [manualPanelOpen, setManualPanelOpen] = useState(false);
  const [layerLegendOpen, setLayerLegendOpen] = useState(false);
  const selectedManualId = manualSelection?.key === storageKey ? manualSelection?.id : undefined;
  const [inspection, setInspection] = useState<{ scope: string; id: string } | null>(null);
  const inspectionScope = aiChart ? `${aiChart.sessionId}:${aiChart.runId}:${aiChart.revision}` : '';
  useEffect(() => setInspection(null), [inspectionScope]);
  const inspectDrawing = (id: string) => {
    if (aiChart?.objects.some(object => object.id === id)) {setInspection({ scope: inspectionScope, id });onStudyDrawing?.(id);}
  };
  const inspectedId = inspection?.scope === inspectionScope ? inspection.id : undefined;
  const [hovered, setHovered] = useState<MarketCandle | null>(null);
  const [layout, setLayout] = useState<PlotLayout>({ width: 0, height: 0, plotWidth: 0, mainHeight: 0, volumeHeight: 0 });
  const [, redraw] = useState(0);
  const [noticeMessage, setNotice] = useState<string | readonly [string, string]>('');
  const notice = typeof noticeMessage === 'string' ? noticeMessage : text(...noticeMessage);
  const [settings, setSettings] = useState(readChartSettings);
  const [autoDrawingEnabled, setAutoDrawingEnabled] = useState(readAutoDrawingSetting);
  const { interval: autoInterval, capturedAt: autoCapturedAt } = (aiChart ? undefined : autoDrawingObservation(exportContext)) ?? {};
  const autoDrawings = useMemo(() => autoDrawingEnabled && autoInterval && autoCapturedAt
    ? marketAutoDrawings(candles, autoInterval, autoCapturedAt) : [], [autoDrawingEnabled, autoInterval, autoCapturedAt, candles]);
  const settingsRef = useRef(settings); settingsRef.current = settings;
  const [annotationView, setAnnotationView] = useState<AnnotationView | null>(null);
  const annotationViewRef = useRef<AnnotationView | null>(null);
  const cleanCandles = useMemo(() => {
    const byTime = new Map<number, MarketCandle>();
    for (const candle of historyData.candles) {
      if (![candle.time, candle.open, candle.high, candle.low, candle.close].every(Number.isFinite) || candle.high < candle.low) continue;
      const time = Math.floor(candle.time > 1e12 ? candle.time / 1000 : candle.time);
      byTime.set(time, { ...candle, time });
    }
    return [...byTime.values()].sort((a, b) => a.time - b.time);
  }, [historyData.candles]);
  const renderedCandles = useRef<MarketCandle[]>([]);
  const chartContext = aiChart ? `snapshot:${aiChart.runId}` : history ? `live:${history.market.id}:${history.interval}` : storageKey ?? 'plain';
  const renderedContext = useRef('');
  const subData = useMemo(() => {
    const result = calculateSubIndicator(cleanCandles, subIndicator, theme === 'dark');
    const point = <T extends {time:number}>(value:T) => ({...value,time:value.time as UTCTimestamp});
    return {...result,lines:result.lines.map(line=>({...line,data:line.data.map(point)})),histogram:result.histogram?.map(point)??null};
  }, [cleanCandles, subIndicator, theme]);
  const mainData = useMemo(() => calculateMainIndicators(cleanCandles, indicatorParameters), [cleanCandles, indicatorParameters]);
  const bbiData = mainData.bbi;
  const validPatterns = useMemo(() => chartPatterns.filter(pattern =>
    (pattern?.type === 'trend' || pattern?.type === 'rectangle')
    && [pattern.first?.time, pattern.first?.price, pattern.second?.time, pattern.second?.price].every(Number.isFinite),
  ), [chartPatterns]);
  const candlesRef = useRef(cleanCandles);
  const annotationBounds = useMemo(() => {
    const extent = annotationExtent(settings.aiAnnotations ? aiChart?.objects ?? [] : []);
    if (settings.aiAnnotations) {
      extent.prices.push(...drawings.map(drawing => drawing.price));
      if (!aiChart) for (const pattern of validPatterns) {
        extent.prices.push(pattern.first.price, pattern.second.price);
        extent.times.push(pattern.first.time, pattern.second.time);
      }
    }
    if (settings.manualDrawings) for (const drawing of userDrawings) {
      extent.prices.push(drawing.first.price);
      if (drawing.type !== 'horizontal') extent.prices.push(drawing.second.price);
      for (const point of drawing.type === 'horizontal' ? [] : [drawing.first, drawing.second]) {
        extent.times.push(point.time ?? logicalTime(cleanCandles, point.logical));
      }
    }
    const prices = extent.prices.filter(Number.isFinite), times = extent.times.filter(Number.isFinite);
    if (!prices.length) return null;
    return { minPrice: prices.reduce((a, b) => Math.min(a, b)), maxPrice: prices.reduce((a, b) => Math.max(a, b)), times };
  }, [aiChart, drawings, validPatterns, userDrawings, cleanCandles, settings.aiAnnotations, settings.manualDrawings]);
  const annotationBoundsRef = useRef(annotationBounds); annotationBoundsRef.current = annotationBounds;
  const fittedRef = useRef(false);
  const showVolumeRef = useRef(showVolume);
  selectRef.current = onPriceSelect;
  toolRef.current = tool;
  toolChangeRef.current = onDrawingToolChange;
  candlesRef.current = cleanCandles;
  showVolumeRef.current = showVolume;

  useEffect(() => { if (drawingTool && TOOLS.some(item => item.id === drawingTool)) setTool(drawingTool); }, [drawingTool]);

  useEffect(() => {
    if (drawingStore.key !== storageKey) {
      setDrawingStore(readUserDrawingStore(storageKey));
      setStart(null);
      setPointer(null);
      setManualSelection(null); setManualPanelOpen(false);
    }
  }, [storageKey, drawingStore.key]);

  useEffect(() => {
    const sync = (event: Event) => {
      const key = event instanceof StorageEvent ? event.key : (event as CustomEvent<{ key: string }>).detail?.key;
      if (!storageKey || (key && currentStorageKey(key) !== scopedStorageKey(DRAWING_STORAGE_PREFIX + storageKey))) return;
      const loaded = readUserDrawingStore(storageKey);
      if (drawingStoreRef.current.raw === loaded.raw && drawingStoreRef.current.writable === loaded.writable) return;
      drawingStoreRef.current = loaded; setDrawingStore(loaded);
    };
    window.addEventListener('storage', sync);
    window.addEventListener(DRAWING_CHANGE_EVENT, sync);
    return () => { window.removeEventListener('storage', sync); window.removeEventListener(DRAWING_CHANGE_EVENT, sync); };
  }, [storageKey]);

  useEffect(() => {
    const sync = (event: Event) => {
      if (event instanceof StorageEvent && event.key && currentStorageKey(event.key) !== scopedStorageKey(SETTINGS_STORAGE_KEY)) return;
      const next = readChartSettings();
      setSettings(current => JSON.stringify(current) === JSON.stringify(next) ? current : next);
    };
    window.addEventListener('storage', sync);
    window.addEventListener(SETTINGS_CHANGE_EVENT, sync);
    return () => { window.removeEventListener('storage', sync); window.removeEventListener(SETTINGS_CHANGE_EVENT, sync); };
  }, []);

  const updateSettings = (patch: Partial<ChartSettings>) => {
    const next = { ...settings, ...patch };
    setSettings(next);
    try {
      setScopedItem(SETTINGS_STORAGE_KEY, JSON.stringify(next));
      window.dispatchEvent(new Event(SETTINGS_CHANGE_EVENT));
    } catch { setNotice(['浏览器存储不可用，设置仅保留在当前页面', 'Browser storage is unavailable. Chart settings apply to this page only.']); }
  };

  useEffect(() => {
    const refresh = () => setAutoDrawingEnabled(readAutoDrawingSetting());
    const sync = (event: StorageEvent) => {
      if (!event.key || currentStorageKey(event.key) === scopedStorageKey(AUTO_DRAWINGS_STORAGE_KEY)) refresh();
    };
    const unsubscribe = onStorageScopeChange(refresh);
    window.addEventListener('storage', sync);
    window.addEventListener(AUTO_DRAWINGS_CHANGE_EVENT, refresh);
    return () => {
      unsubscribe();
      window.removeEventListener('storage', sync);
      window.removeEventListener(AUTO_DRAWINGS_CHANGE_EVENT, refresh);
    };
  }, []);

  const toggleAutoDrawings = () => {
    const enabled = !autoDrawingEnabled;
    setAutoDrawingEnabled(enabled);
    try {
      setScopedItem(AUTO_DRAWINGS_STORAGE_KEY, enabled ? 'on' : 'off');
      window.dispatchEvent(new Event(AUTO_DRAWINGS_CHANGE_EVENT));
    } catch { setNotice(['浏览器存储不可用，设置仅保留在当前页面', 'Browser storage is unavailable. Chart settings apply to this page only.']); }
  };

  const refreshOverlay = useCallback(() => {
    if (frameRef.current !== null) return;
    frameRef.current = requestAnimationFrame(() => {
      frameRef.current = null;
      const chart = chartRef.current;
      const host = hostRef.current;
      if (!chart || !host) return;
      const next = {
        width: host.clientWidth,
        height: host.clientHeight,
        plotWidth: Math.max(0, host.clientWidth - chart.priceScale('right').width()),
        mainHeight: chart.panes()[0]?.getHeight() ?? host.clientHeight - 28,
        volumeHeight: showVolumeRef.current ? chart.panes()[1]?.getHeight() ?? 0 : 0,
      };
      const series = candleRef.current, axisFormat = axisFormatRef.current;
      if (series && axisFormat) {
        narrowAxisRef.current = refreshNarrowPriceAxis(series,next.mainHeight,axisFormat,
          chart.priceScale('right').options().mode,axisThemeRef.current === 'dark',narrowAxisRef.current);
      }
      setLayout(current => Object.keys(next).every(key => current[key as keyof PlotLayout] === next[key as keyof PlotLayout]) ? current : next);
      redraw(value => value + 1);
      const range = chart.timeScale().getVisibleLogicalRange();
      if (range && candlesRef.current.length) {
        const from = logicalTime(candlesRef.current, Number(range.from)), to = logicalTime(candlesRef.current, Number(range.to));
        const base = candlesForRange.current;
        // Browsing older history does not expand the signed analysis snapshot.
        rangeCallback.current?.(base.length && to >= base[0].time && from <= base.at(-1)!.time
          ? { from: Math.max(from, base[0].time), to: Math.min(to, base.at(-1)!.time) } : undefined);
        if (autoHistoryArmed.current && range.from < 20) { autoHistoryArmed.current = false; void historyLoader.current?.(false); }
      }
    });
  }, []);

  const rescalePrices = useCallback((autoScale: boolean) => {
    if (scaleFrameRef.current !== null) cancelAnimationFrame(scaleFrameRef.current);
    scaleFrameRef.current = null;
    const chart = chartRef.current;
    if (!chart) return;
    chart.priceScale('right').setAutoScale(true);
    if (!autoScale) scaleFrameRef.current = requestAnimationFrame(() => {
      scaleFrameRef.current = null;
      if (chartRef.current === chart && !annotationViewRef.current) chart.priceScale('right').setAutoScale(false);
      refreshOverlay();
    });
    refreshOverlay();
  }, [refreshOverlay]);

  const restoreAnnotationView = useCallback((rescale = true) => {
    const saved = annotationViewRef.current, chart = chartRef.current;
    annotationViewRef.current = null;
    setAnnotationView(null);
    if (!saved || !chart) return;
    candleRef.current?.applyOptions({});
    chart.timeScale().applyOptions({ minBarSpacing: saved.minBarSpacing });
    if (saved.time) chart.timeScale().setVisibleLogicalRange(saved.time);
    if (rescale) rescalePrices(saved.autoScale);
    refreshOverlay();
  }, [refreshOverlay, rescalePrices]);

  const fitAnnotationTime = useCallback(() => {
    const chart = chartRef.current, bounds = annotationBoundsRef.current, bars = candlesRef.current;
    if (!chart || !bounds || !bars.length) return;
    let from = 0, to = bars.length - 1;
    for (const time of bounds.times) {
      const logical = timeLogical(bars, time);
      from = Math.min(from, logical); to = Math.max(to, logical);
    }
    const padding = Math.max(2, (to - from) * .04);
    chart.timeScale().applyOptions({ minBarSpacing: Math.min(annotationViewRef.current?.minBarSpacing ?? .1, Math.max(1, chart.timeScale().width()) / (to - from + 2 * padding + 1)) });
    chart.timeScale().setVisibleLogicalRange({ from: from - padding, to: to + padding });
  }, []);

  const locateAnnotations = () => {
    if (annotationViewRef.current) { restoreAnnotationView(); return; }
    const chart = chartRef.current, bounds = annotationBounds;
    if (!chart || !cleanCandles.length || !bounds) return;
    const scale = chart.priceScale('right');
    const saved = { time: chart.timeScale().getVisibleLogicalRange(), minBarSpacing: chart.timeScale().options().minBarSpacing, autoScale: scale.options().autoScale };
    annotationViewRef.current = saved;
    setAnnotationView(saved);
    fitAnnotationTime();
    candleRef.current?.applyOptions({});
    rescalePrices(true);
    refreshOverlay();
  };

  useEffect(() => {
    if (!annotationViewRef.current) return;
    if (!annotationBounds) { restoreAnnotationView(); return; }
    fitAnnotationTime();
    candleRef.current?.applyOptions({});
    refreshOverlay();
  }, [annotationBounds, refreshOverlay, restoreAnnotationView, fitAnnotationTime]);

  // Lightweight Charts settles pane sizes and autoscaling on its own frame.
  // Reproject after that paint so restored/new AI objects use the settled scale.
  useEffect(() => {
    let settledFrame = 0;
    const frame = requestAnimationFrame(() => { settledFrame = requestAnimationFrame(refreshOverlay); });
    return () => { cancelAnimationFrame(frame); cancelAnimationFrame(settledFrame); };
  }, [aiChart, cleanCandles, height, subIndicator, showVolume, theme, refreshOverlay]);

  useEffect(() => {
    const host = hostRef.current;
    if (!host) return;
    const dark = theme === 'dark';
    const chart = createChart(host, {
      width: Math.max(1, host.clientWidth),
      height: Math.max(1, host.clientHeight),
      layout: {
        background: { type: ColorType.Solid, color: dark ? '#0c0c0e' : '#ffffff' },
        textColor: dark ? '#8794a8' : '#8290a3',
        fontFamily: 'Inter, "Segoe UI", "Microsoft YaHei", sans-serif',
        fontSize: 12,
        attributionLogo: false,
        panes: { separatorColor: dark ? '#28313d' : '#edf0f5', separatorHoverColor: '#bcccf4', enableResize: true },
      },
      grid: {
        vertLines: { color: dark ? '#19191c' : '#f2f4f8' },
        horzLines: { color: dark ? '#19191c' : '#edf1f6' },
      },
      crosshair: {
        mode: CrosshairMode.Normal,
        vertLine: { color: '#97a2b5', labelBackgroundColor: '#526078', style: LineStyle.Dashed },
        horzLine: { color: '#97a2b5', labelBackgroundColor: '#526078', style: LineStyle.Dashed },
      },
      rightPriceScale: { borderColor: dark ? '#252528' : '#e9edf4', minimumWidth: 70, scaleMargins: { top: 0.12, bottom: 0.1 } },
      timeScale: { borderColor: dark ? '#252528' : '#e9edf4', timeVisible: true, secondsVisible: false, rightOffset: 7, barSpacing: 7, minBarSpacing: 0.1, tickMarkFormatter: chartTickTime },
      localization: { locale: currentTimeDisplay().locale, timeFormatter: chartCrosshairTime },
    });
    const series = chart.addSeries(CandlestickSeries, {
      upColor: '#18ae86', downColor: '#ec6674', borderVisible: false,
      wickUpColor: '#18ae86', wickDownColor: '#ec6674',
      priceLineColor: '#18ae86', priceLineStyle: LineStyle.Dashed,
      priceFormat: { type: 'price', precision: 2, minMove: 0.01 },
      autoscaleInfoProvider: (original: () => AutoscaleInfo | null) => {
        const base = original(), bounds = annotationViewRef.current && annotationBoundsRef.current;
        if (!bounds) return base;
        return {
          priceRange: {
            minValue: Math.min(base?.priceRange?.minValue ?? bounds.minPrice, bounds.minPrice),
            maxValue: Math.max(base?.priceRange?.maxValue ?? bounds.maxPrice, bounds.maxPrice),
          },
          margins: { above: Math.max(33, base?.margins?.above ?? 0), below: Math.max(12, base?.margins?.below ?? 0) },
        };
      },
    });
    const watermark = createTextWatermark(chart.panes()[0], {
      horzAlign: 'left', vertAlign: 'bottom',
      lines: [{ text: 'Coink', color: dark ? 'rgba(174, 192, 225, 0.3)' : 'rgba(91, 113, 153, 0.24)', fontSize: 24, fontStyle: 'bold', fontFamily: 'Inter, "Segoe UI", sans-serif' }],
    });
    chartRef.current = chart;
    candleRef.current = series;
    fittedRef.current = false;
    const handleCrosshair = (event: Parameters<IChartApi['subscribeCrosshairMove']>[0] extends (arg: infer P) => void ? P : never) => {
      const data = event.seriesData.get(series);
      if (data && 'close' in data) {
        const candle = candlesRef.current.find(item => item.time === Number(data.time));
        if (candle) setHovered(current => current?.time === candle.time && current.close === candle.close ? current : candle);
      } else {
        setHovered(null);
      }
      refreshOverlay();
    };
    const handleClick = (event: Parameters<IChartApi['subscribeClick']>[0] extends (arg: infer P) => void ? P : never) => {
      if (!event.point || toolRef.current !== 'cursor' || event.point.y > (chart.panes()[0]?.getHeight() ?? 0)) return;
      const price = series.coordinateToPrice(event.point.y);
      if (price !== null && Number.isFinite(price)) {
        const logical = chart.timeScale().coordinateToLogical(event.point.x);
        const selected = logical !== null && manualSelectRef.current({ logical: Number(logical), price, time: logicalTime(candlesRef.current, Number(logical)) });
        if (!selected) selectRef.current?.(price);
      }
    };
    chart.subscribeCrosshairMove(handleCrosshair);
    chart.subscribeClick(handleClick);
    chart.timeScale().subscribeVisibleLogicalRangeChange(refreshOverlay);
    const userPan = () => { autoHistoryArmed.current = true; refreshOverlay(); };
    const resize = () => {
      chart.resize(Math.max(1, host.clientWidth), Math.max(1, host.clientHeight));
      refreshOverlay();
    };
    const observer = new ResizeObserver(resize);
    observer.observe(host);
    host.addEventListener('pointermove', refreshOverlay, { passive: true });
    host.addEventListener('pointerdown', userPan, { passive: true });
    host.addEventListener('wheel', userPan, { passive: true });
    window.addEventListener('pointerup', refreshOverlay);
    refreshOverlay();
    return () => {
      observer.disconnect();
      host.removeEventListener('pointermove', refreshOverlay);
      host.removeEventListener('pointerdown', userPan);
      host.removeEventListener('wheel', userPan);
      window.removeEventListener('pointerup', refreshOverlay);
      chart.unsubscribeCrosshairMove(handleCrosshair);
      chart.unsubscribeClick(handleClick);
      chart.timeScale().unsubscribeVisibleLogicalRangeChange(refreshOverlay);
      if (frameRef.current !== null) cancelAnimationFrame(frameRef.current);
      frameRef.current = null;
      if (scaleFrameRef.current !== null) cancelAnimationFrame(scaleFrameRef.current);
      scaleFrameRef.current = null;
      chartRef.current = null;
      candleRef.current = null;
      annotationViewRef.current = null;
      volumeRef.current = null;
      linesRef.current = [];
      subSeriesRef.current = [];
      priceLinesRef.current = [];
      narrowAxisRef.current = { prices: [], lines: [] };
      axisFormatRef.current = null;
      watermark.detach();
      chart.remove();
    };
  }, [theme, refreshOverlay]);

  const displayTime = currentTimeDisplay();
  useEffect(() => {
    chartRef.current?.applyOptions({
      localization: { locale: displayTime.locale, timeFormatter: (time: Time) => chartCrosshairTime(time) },
      timeScale: { tickMarkFormatter: (time: Time, type: TickMarkType) => chartTickTime(time, type) },
    });
  }, [displayTime.locale, displayTime.timeZone, theme]);

  useEffect(() => {
    const dark = theme === 'dark';
    const returning = Boolean(annotationViewRef.current);
    restoreAnnotationView(false);
    const mode = settings.scale === 'logarithmic' ? PriceScaleMode.Logarithmic : settings.scale === 'percentage' ? PriceScaleMode.Percentage : PriceScaleMode.Normal;
    const modeChanged = chartRef.current?.priceScale('right').options().mode !== mode;
    chartRef.current?.applyOptions({
      rightPriceScale: { ...(modeChanged ? { mode } : {}), autoScale: modeChanged || returning || settings.autoScale },
      grid: { vertLines: { visible: settings.verticalGrid, color: dark ? '#19191c' : '#f2f4f8' }, horzLines: { visible: settings.horizontalGrid, color: dark ? '#19191c' : '#edf1f6' } },
    });
    candleRef.current?.applyOptions({
      upColor: settings.hollowRising ? (dark ? '#0c0c0e' : '#ffffff') : settings.risingColor,
      downColor: settings.fallingColor,
      wickUpColor: settings.risingColor, wickDownColor: settings.fallingColor,
      borderUpColor: settings.risingColor, borderDownColor: settings.fallingColor,
      borderVisible: settings.borders || settings.hollowRising, wickVisible: settings.wicks,
      priceLineVisible: settings.priceLine, lastValueVisible: settings.priceLabel,
    });
    if (!settings.manualDrawings) { setTool('cursor'); setStart(null); setPointer(null); }
    // Re-establish the price range in the new coordinate system before freezing
    // it. Reusing a linear/percentage range as logarithmic units corrupts it.
    if (modeChanged || returning) rescalePrices(settings.autoScale);
    refreshOverlay();
  }, [settings, theme, storageKey, aiChart?.sessionId, refreshOverlay, restoreAnnotationView, rescalePrices]);

  useEffect(() => {
    const chart = chartRef.current;
    const series = candleRef.current;
    if (!chart || !series) return;
    if (renderedContext.current !== chartContext) {
      fittedRef.current = false;
      annotationViewRef.current = null; setAnnotationView(null);
      renderedContext.current = chartContext;
    }
    const priorCandles = renderedCandles.current, priorRange = fittedRef.current ? chart.timeScale().getVisibleLogicalRange() : null;
    const priorTimes = priorRange && priorCandles.length ? {
      from: logicalTime(priorCandles, Number(priorRange.from)), to: logicalTime(priorCandles, Number(priorRange.to)),
    } : undefined;
    series.setData(cleanCandles.map(candle => ({ ...candle, time: candle.time as UTCTimestamp })));
    axisFormatRef.current = chartPriceFormat(cleanCandles.flatMap(candle => [candle.open, candle.high, candle.low, candle.close]),activePriceScale);
    series.applyOptions({ priceFormat: axisFormatRef.current });
    for (const indicatorSeries of subSeriesRef.current) chart.removeSeries(indicatorSeries);
    subSeriesRef.current = [];
    for (const line of linesRef.current) chart.removeSeries(line);
    linesRef.current = [];
    const addLine = (color: string, data: { time: UTCTimestamp; value: number }[], width: 1 | 2 = 1, dashed = false) => {
      const line = chart.addSeries(LineSeries, {
        color, lineWidth: width, priceLineVisible: false, lastValueVisible: false,
        crosshairMarkerVisible: false, lineStyle: dashed ? LineStyle.Dashed : LineStyle.Solid,
      }, 0);
      line.setData(data);
      linesRef.current.push(line);
    };
    if (showMA) {
      addLine('#dca642', mainData.ma[0]);
      addLine('#a38bda', mainData.ma[1]);
    }
    if (showEMA) {
      addLine('#dca642', mainData.ema[0]);
      addLine('#a38bda', mainData.ema[1]);
    }
    if (showBBI) addLine('#d77fab', bbiData, 2);
    if (showBoll) {
      const bands = mainData.boll;
      addLine('#97a8cd', bands.map(item => ({ time: item.time, value: item.upper })), 1, true);
      addLine('#718bd0', bands.map(item => ({ time: item.time, value: item.middle })), 1, true);
      addLine('#97a8cd', bands.map(item => ({ time: item.time, value: item.lower })), 1, true);
    }
    if (showVolume) {
      if (!volumeRef.current) {
        volumeRef.current = chart.addSeries(HistogramSeries, { priceFormat: { type: 'volume' }, priceLineVisible: false, lastValueVisible: false }, 1);
      }
      volumeRef.current.setData(cleanCandles.filter(c=>typeof c.volume==='number'&&Number.isFinite(c.volume)&&c.volume>=0).map(candle => ({
        time: candle.time as UTCTimestamp,
        value: candle.volume,
        color: candle.close >= candle.open ? '#18ae8685' : '#ec667485',
      })));
      volumeRef.current.priceScale().applyOptions({ scaleMargins: { top: 0.2, bottom: 0 } });
    } else if (volumeRef.current) {
      chart.removeSeries(volumeRef.current);
      volumeRef.current = null;
    }
    const basePaneCount = showVolume ? 2 : 1;
    while (chart.panes().length > basePaneCount) chart.removePane(chart.panes().length - 1);
    if (subIndicator !== 'none' && subData.lines.length > 0) {
      const paneIndex = showVolume ? 2 : 1;
      const minMove = indicatorMinMove([...subData.lines.flatMap(line => line.data.map(point => point.value)), ...(subData.histogram?.map(point => point.value) ?? [])]);
      while (chart.panes().length <= paneIndex) chart.addPane();
      if (subData.histogram) {
        const histogram = chart.addSeries(HistogramSeries, {
          priceLineVisible: false,
          lastValueVisible: false,
          base: 0,
          priceFormat: { type: 'custom', formatter: indicatorNumber, minMove },
        }, paneIndex);
        histogram.setData(subData.histogram);
        subSeriesRef.current.push(histogram);
      }
      for (const item of subData.lines) {
        const indicatorSeries = chart.addSeries(LineSeries, {
          color: item.color,
          lineWidth: 1,
          priceLineVisible: false,
          lastValueVisible: true,
          crosshairMarkerVisible: false,
          priceFormat: { type: 'custom', formatter: indicatorNumber, minMove },
        }, paneIndex);
        indicatorSeries.setData(item.data);
        indicatorSeries.priceScale().applyOptions({ mode: PriceScaleMode.Normal, autoScale: true });
        subSeriesRef.current.push(indicatorSeries);
      }
      if (subData.levels.length) {
        const referenceTimes = subData.lines[0].data;
        for (const level of subData.levels) {
          const reference = chart.addSeries(LineSeries, {
            color: theme === 'dark' ? '#616168' : '#d7dce5',
            lineWidth: 1,
            lineStyle: LineStyle.Dashed,
            priceLineVisible: false,
            lastValueVisible: false,
            crosshairMarkerVisible: false,
          }, paneIndex);
          reference.setData(referenceTimes.map(item => ({ time: item.time, value: level })));
          subSeriesRef.current.push(reference);
        }
      }
    }
    // Relative pane weights survive container resizing. Absolute setHeight calls
    // left the main price pane squeezed after opening/closing auxiliary panels.
    const hasSubPane = subIndicator !== 'none' && subData.lines.length > 0;
    chart.panes()[0]?.setStretchFactor(1);
    if (showVolume) chart.panes()[1]?.setStretchFactor(hasSubPane ? .2 : .25);
    if (hasSubPane) chart.panes()[showVolume ? 2 : 1]?.setStretchFactor(showVolume ? .25 : .205);
    if (cleanCandles.length && !fittedRef.current) {
      chart.timeScale().fitContent();
      rescalePrices(settingsRef.current.autoScale);
      fittedRef.current = true;
    } else if (cleanCandles.length && priorTimes) {
      chart.timeScale().setVisibleLogicalRange({ from: timeLogical(cleanCandles, priorTimes.from), to: timeLogical(cleanCandles, priorTimes.to) });
      const saved = annotationViewRef.current;
      if (saved?.time && priorCandles.length) {
        const shifted = { ...saved, time: { from: timeLogical(cleanCandles, logicalTime(priorCandles, Number(saved.time.from))) as Logical,
          to: timeLogical(cleanCandles, logicalTime(priorCandles, Number(saved.time.to))) as Logical } };
        annotationViewRef.current = shifted; setAnnotationView(shifted);
      }
    }
    renderedCandles.current = cleanCandles;
    setHovered(null);
    refreshOverlay();
  }, [cleanCandles, chartContext, activePriceScale, showVolume, showEMA, showMA, showBBI, bbiData, mainData, showBoll, subIndicator, subData, theme, height, refreshOverlay, rescalePrices]);

  useEffect(() => {
    const series = candleRef.current;
    if (!series) return;
    for (const line of priceLinesRef.current) series.removePriceLine(line);
    priceLinesRef.current = [];
    const horizontal = settings.manualDrawings ? userDrawings.flatMap((drawing, i) => drawing.type === 'horizontal' ? [{ price: drawing.first.price, label: text(`M${i + 1} 手绘`, `M${i + 1} Drawing`), color: drawing.color }] : []) : [];
    for (const drawing of [...(settings.aiAnnotations ? drawings : []), ...horizontal]) {
      if (!Number.isFinite(drawing.price)) continue;
      priceLinesRef.current.push(series.createPriceLine({
        price: drawing.price, color: drawing.color || DRAW_COLOR, lineWidth: 1,
        lineStyle: LineStyle.Dashed, axisLabelVisible: true, title: drawing.label,
      }));
    }
    refreshOverlay();
  }, [drawings, userDrawings, settings.manualDrawings, settings.aiAnnotations, theme, refreshOverlay]);

  useEffect(() => {
    chartRef.current?.applyOptions({ handleScroll: tool === 'cursor', handleScale: tool === 'cursor' });
    setStart(null);
    setPointer(null);
    if (tool !== 'cursor') { setManualSelection(null); setManualPanelOpen(false); }
  }, [tool, theme]);

  useEffect(() => {
    const escape = (event: KeyboardEvent) => {
      if (event.key === 'Escape') { setTool('cursor'); toolChangeRef.current?.('cursor'); setStart(null); setPointer(null); setManualSelection(null); setManualPanelOpen(false); }
    };
    window.addEventListener('keydown', escape);
    return () => window.removeEventListener('keydown', escape);
  }, []);

  useEffect(() => {
    if (!noticeMessage) return;
    const timer = window.setTimeout(() => setNotice(''), 3500);
    return () => window.clearTimeout(timer);
  }, [noticeMessage]);

  const toScreen = (point: Point) => {
    const logical = point.time !== undefined ? timeLogical(cleanCandles, point.time) : point.logical;
    // Lightweight Charts 5 accepts integer bar indexes here; fractional indexes
    // return x=0. Interpolate adjacent indexes for sub-bar drawings and curves.
    const left = Math.floor(logical), fraction = logical - left;
    const scale = chartRef.current?.timeScale();
    const start = scale?.logicalToCoordinate(left as Logical);
    const end = fraction ? scale?.logicalToCoordinate((left + 1) as Logical) : start;
    const x = start === null || start === undefined || end === null || end === undefined ? null : start + (end - start) * fraction;
    const y = candleRef.current?.priceToCoordinate(point.price);
    return x === null || x === undefined || y === null || y === undefined ? null : { x, y };
  };
  const pickedAt=useRef<number|null>(null);
  const barAt=(x:number)=>{
    const logical=chartRef.current?.timeScale().coordinateToLogical(x);
    return logical==null?undefined:cleanCandles[Math.round(logical)]?.time;
  };
  useEffect(()=>{
    if(!focus||!cleanCandles.length)return;
    const index=cleanCandles.findLastIndex(c=>c.time<=focus.from/1000);
    if(index<0)return;
    const scale=chartRef.current?.timeScale(),visible=scale?.getVisibleLogicalRange();
    const end=cleanCandles.findLastIndex(c=>c.time<=focus.to/1000);
    if(visible&&(index<visible.from||end>visible.to))scale?.setVisibleLogicalRange({from:index-24,to:end+24});
  },[focus]);
  const targetPrice=focus?.price??cleanCandles.at(-1)?.close;
  const startMark=focus&&targetPrice?toScreen({logical:0,time:focus.from/1000,price:targetPrice}):null;
  const endMark=focus&&targetPrice?toScreen({logical:0,time:focus.to/1000,price:targetPrice}):null;

  const fromPointer = (event: ReactPointerEvent<SVGSVGElement>): Point | null => {
    const box = event.currentTarget.getBoundingClientRect();
    const x = event.clientX - box.left;
    const y = event.clientY - box.top;
    const logical = chartRef.current?.timeScale().coordinateToLogical(x);
    const price = candleRef.current?.coordinateToPrice(y);
    return logical === null || logical === undefined || price === null || price === undefined ? null : { logical: Number(logical), price, time: logicalTime(cleanCandles, Number(logical)) };
  };

  const visibleLogical = chartRef.current?.timeScale().getVisibleLogicalRange();
  const visibleTimes = visibleLogical && cleanCandles.length ? { from: logicalTime(cleanCandles, visibleLogical.from), to: logicalTime(cleanCandles, visibleLogical.to) } : undefined;
  const trendPath = (first: Point, second: Point, lineExtent?: LineExtent) => projectArithmeticLine({ lineExtent, points: [first, second].map(point => ({
    time: point.time ?? logicalTime(cleanCandles, point.logical), price: point.price,
  })) }, point => toScreen({ ...point, logical: 0 }), layout.plotWidth, layout.mainHeight, 0, visibleTimes);

  // Ratios are arithmetic prices; map each price through the active scale.
  const fibLevels = (drawing: Drawing) => FIB_LEVELS.flatMap(ratio => {
    const price = drawing.first.price + (drawing.second.price - drawing.first.price) * ratio;
    const y = candleRef.current?.priceToCoordinate(price);
    return y != null && Number.isFinite(y) ? [{ ratio, price, y: Number(y) }] : [];
  });

  const findManualDrawing = (point: Point) => {
    const target = toScreen(point);
    if (!target) return;
    return [...userDrawings].reverse().find(drawing => {
      const a = toScreen(drawing.first);
      const b = toScreen(drawing.second);
      if (!a || !b) return false;
      if (drawing.type === 'horizontal') return Math.abs(a.y - target.y) < 12;
      if (drawing.type === 'trend') {
        const points = trendPath(drawing.first, drawing.second, drawing.lineExtent);
        return points.some((p, i) => i > 0 && distanceToSegment(target.x, target.y, points[i - 1].x, points[i - 1].y, p.x, p.y) < 12);
      }
      if (drawing.type === 'fib') return target.x >= Math.min(a.x, b.x) - 8 && target.x <= Math.max(a.x, b.x) + 8 && fibLevels(drawing).some(level => Math.abs(target.y - level.y) < 10);
      const left = Math.min(a.x, b.x), right = Math.max(a.x, b.x), top = Math.min(a.y, b.y), bottom = Math.max(a.y, b.y);
      return target.x >= left - 8 && target.x <= right + 8 && target.y >= top - 8 && target.y <= bottom + 8;
    });
  };
  const selectManualDrawing = (id: string) => {
    setTool('cursor'); onDrawingToolChange?.('cursor'); setStart(null); setPointer(null);
    setManualSelection(id ? { key: storageKey, id } : null); setManualPanelOpen(Boolean(id)); setNotice('');
  };
  manualSelectRef.current = point => {
    if (!settings.manualDrawings) return false;
    const found = findManualDrawing(point);
    selectManualDrawing(found?.id ?? '');
    return Boolean(found);
  };
  const cancelManualEdit = () => { setManualSelection(null); setManualPanelOpen(false); setNotice(['未保存输入已放弃；已提交图形保留', 'Unsaved edits discarded. Saved drawings were kept.']); };
  const applyManualEdit = (next: Drawing, original: Drawing) => {
    const current = userDrawings.find(drawing => drawing.id === original.id);
    if (!current || JSON.stringify(current) !== JSON.stringify(original)) return '图形已在其他视图更新或删除，请取消后重新选择。';
    const issue = setUserDrawings(items => {
      if (!items.some(item=>item.id === original.id && JSON.stringify(item) === JSON.stringify(original))) throw Error('原手绘已更新，请取消后重新选择。');
      return items.map(item => item.id === next.id ? next : item);
    });
    if (issue) return issue;
    setNotice([`${manualDrawingName(next)}修改已保存`, 'Drawing changes saved.']);
    return undefined;
  };
  const deleteManualDrawing = () => {
    if (!selectedManualId) return;
    if (setUserDrawings(current => current.filter(item => item.id !== selectedManualId))) return;
    setManualSelection(null); setNotice(['所选手绘已删除；其他图形保留', 'Selected drawing deleted. Other drawings were kept.']);
  };
  const eraseAt = (point: Point) => {
    const match = findManualDrawing(point);
    if (match && !setUserDrawings(current => current.filter(item => item.id !== match.id))) { setManualSelection(null); setNotice(['橡皮擦删除已保存，可用撤销手绘恢复。', 'Drawing erased. Use manual drawing undo to restore it.']); }
  };

  const drawAt = (event: ReactPointerEvent<SVGSVGElement>) => {
    if (event.button !== 0) return;
    event.preventDefault();
    const point = fromPointer(event);
    if (!point) return;
    selectRef.current?.(point.price);
    if (tool === 'eraser') { eraseAt(point); return; }
    if (tool === 'cursor') return;
    if (tool === 'horizontal') {
      setUserDrawings(current => [...current, { id: crypto.randomUUID(), type: tool, first: point, second: point, color: DRAW_COLOR }]);
      return;
    }
    if (!start) { setStart(point); setPointer(point); return; }
    if ((tool === 'trend' || tool === 'ray') && ((start.time ?? start.logical) === (point.time ?? point.logical) || start.price <= 0 || point.price <= 0)) { setNotice(['请选择时间不同、价格为正的两个锚点', 'Choose two anchors at different times and positive prices.']); return; }
    const ends = (start.time ?? start.logical) <= (point.time ?? point.logical) ? [start, point] : [point, start];
    setUserDrawings(current => [...current, { id: crypto.randomUUID(), type: tool === 'ray' ? 'trend' : tool, first: tool === 'trend' || tool === 'ray' ? ends[0] : start, second: tool === 'trend' || tool === 'ray' ? ends[1] : point, color: DRAW_COLOR, ...(tool === 'trend' || tool === 'ray' ? { lineExtent: tool === 'ray' ? 'ray-right' as const : 'segment' as const } : {}) }]);
    setStart(null);
    setPointer(null);
  };

  const navigateManualHistory = (action: 'undo' | 'redo') => {
    if (manualDraftDirty) { setNotice(['请先保存或取消手绘未保存输入，再撤销或重做。', 'Save or cancel manual edits before undoing or redoing a drawing.']); return; }
    if (changeManualHistory({action})) return;
    setStart(null); setPointer(null); setManualSelection(null);
    const h = drawingStoreRef.current.history;
    const count = manualHistoryDrawings(h).length;
    setNotice([
      `已${action === 'undo' ? '撤销' : '重做'}手绘一步 · 手绘记录 R${h.revision} · ${count} 个图形。${storageKey ? '图形与历史已一起保存。' : '仅当前页面。'}AI图形不变。`,
      `${action === 'undo' ? 'Undid' : 'Redid'} a manual drawing change · Revision R${h.revision} · ${count} drawings. ${storageKey ? 'Saved drawings and history together.' : 'This page only.'} AI drawings were kept.`,
    ]);
  };

  const renderDrawing = (drawing: Drawing, draft = false) => {
    const a = toScreen(drawing.first);
    const b = toScreen(drawing.second);
    if (!a || !b) return null;
    const left = Math.min(a.x, b.x), top = Math.min(a.y, b.y);
    const width = Math.abs(a.x - b.x), drawingHeight = Math.abs(a.y - b.y);
    const levels = drawing.type === 'fib' ? fibLevels(drawing) : [];
    const selected = !draft && drawing.id === selectedManualId;
    const ordinal = userDrawings.findIndex(item => item.id === drawing.id) + 1;
    const description = `M${ordinal} · ${text('用户手绘', 'Manual drawing')} · ${manualDrawingLabel(drawing, text)} · ${text('手绘参考，无市场确认判定', 'Reference only. Market confirmation unavailable.')}`;
    return <g key={drawing.id} role="group" aria-label={draft ? text('手绘草稿', 'Drawing draft') : description} className={selected ? 'mc-manual-selected' : undefined} data-manual-drawing={drawing.id} data-drawing-type={drawing.type} data-line-extent={drawing.type === 'trend' ? drawing.lineExtent ?? 'segment' : drawing.type === 'horizontal' ? 'infinite' : undefined} data-selected={selected} data-first-price={drawing.first.price} data-second-price={drawing.second.price} data-first-time={drawing.first.time} data-second-time={drawing.second.time} opacity={draft ? 0.7 : 1}>
      <title>{draft ? text('正在绘制手绘草稿', 'Drawing in progress') : description}</title>
      {drawing.type === 'horizontal' && selected && <line x1="0" y1={a.y} x2={layout.plotWidth} y2={a.y} stroke={drawing.color} />}
      {drawing.type === 'trend' && <polyline points={trendPath(drawing.first, drawing.second, drawing.lineExtent).map(p => `${p.x},${p.y}`).join(' ')} fill="none" stroke={drawing.color} strokeWidth="1.5" strokeDasharray={draft ? '5 4' : undefined} />}
      {drawing.type === 'rectangle' && <rect x={left} y={top} width={width} height={drawingHeight} stroke={drawing.color} strokeWidth="1.25" fill={drawing.color} fillOpacity="0.08" strokeDasharray={draft ? '5 4' : undefined} />}
      {levels.map(({ ratio, y, price }, i) => {
        const next = levels[i + 1];
        return <g key={ratio} data-fib-ratio={ratio} data-fib-price={price}>
          {next && <rect x={left} y={Math.min(y, next.y)} width={width} height={Math.abs(next.y - y)} fill={drawing.color} fillOpacity={ratio === 0.5 ? 0.1 : 0.035} />}
          <line x1={left} y1={y} x2={left + width} y2={y} stroke={drawing.color} strokeWidth={ratio === 0.5 || ratio === 0.618 ? 1.2 : 0.8} />
          <text x={left + 4} y={y - 4} fill={drawing.color} fontSize="10" fontFamily="Inter, sans-serif">{ratio.toFixed(3)} · {number(price)}</text>
        </g>;
      })}
      {drawing.type !== 'horizontal' && <><circle cx={a.x} cy={a.y} r="3" fill={theme === 'dark' ? '#0c0c0e' : 'white'} stroke={drawing.color} />
      <circle cx={b.x} cy={b.y} r="3" fill={theme === 'dark' ? '#0c0c0e' : 'white'} stroke={drawing.color} /></>}
      {!draft && drawing.type !== 'horizontal' && a.x >= 0 && a.x <= layout.plotWidth && a.y >= 30 && a.y <= layout.mainHeight - 20 && <text x={Math.max(5, Math.min(layout.plotWidth - 70, a.x + 6))} y={a.y - 8} fill="var(--mc-text)" fontSize="12" stroke="var(--mc-bg)" strokeWidth="3" paintOrder="stroke">M{ordinal} {text('手绘', 'Drawing')}</text>}
    </g>;
  };

  const renderPattern = (pattern: NonNullable<MarketChartProps['chartPatterns']>[number], index: number) => {
    if (!cleanCandles.length) return null;
    const first = toScreen({ ...pattern.first, logical: 0 });
    const second = toScreen({ ...pattern.second, logical: 0 });
    if (!first || !second) return null;
    const color = pattern.color && CSS.supports('color', pattern.color) ? pattern.color : '#d69b35';
    const left = Math.min(first.x, second.x), top = Math.min(first.y, second.y);
    return <g key={index} className="mc-ai-pattern" data-pattern-type={pattern.type}>
      <title>{pattern.label || (pattern.type === 'trend' ? text('AI 趋势连线', 'AI trend line') : text('AI 形态区域', 'AI pattern zone'))}</title>
      {pattern.type === 'trend'
        ? <polyline points={trendPath({ ...pattern.first, logical: 0 }, { ...pattern.second, logical: 0 }).map(p => `${p.x},${p.y}`).join(' ')} fill="none" stroke={color} strokeWidth="1.7" strokeDasharray="6 3" />
        : <rect x={left} y={top} width={Math.abs(first.x - second.x)} height={Math.abs(first.y - second.y)} stroke={color} strokeWidth="1.2" fill={color} fillOpacity="0.1" strokeDasharray="4 3" />}
      {pattern.label && <text x={Math.max(5, left + 5)} y={Math.max(13, top - 5)} fill={color} fontSize="10" fontFamily="Inter, sans-serif" stroke={theme === 'dark' ? '#0c0c0e' : '#ffffff'} strokeWidth="3" paintOrder="stroke" strokeLinejoin="round">{pattern.label}</text>}
    </g>;
  };

  const downloadScreenshot = async () => {
    const chart = chartRef.current, panel = panelRef.current;
    if (!chart || !cleanCandles.length || !panel?.isConnected) return;
    const exportScopeVersion = storageScopeVersion();
    const isCurrentExport = () => storageScopeVersion() === exportScopeVersion && panelRef.current === panel && panel.isConnected;
    try {
      const legendText = (selector: string) => (panel.querySelector(selector) as HTMLElement | null)?.innerText.replace(/\s+/g, ' ').trim() ?? '';
      const scaleLabel = settings.scale === 'percentage' ? text('百分比坐标', 'Percentage scale') : settings.scale === 'logarithmic' ? text('对数坐标', 'Logarithmic scale') : text('线性坐标', 'Linear scale');
      const annotationNames = settings.aiAnnotations ? [...(patternSvgRef.current?.querySelectorAll('[data-drawing-id]') ?? [])].map(element => element.getAttribute('data-label')).filter(Boolean) : [];
      const snapshot = freezeChartExport({
        canvas: chart.takeScreenshot(), overlays: [autoSvgRef.current, patternSvgRef.current, svgRef.current], layout, context: exportContext, theme,
        details: [
          `${text('价格单位：', 'Price unit: ')}${quoteUnit} · ${scaleLabel} · ${text('时间轴：', 'Time axis: ')}${marketTimeZoneLabel}`,
          legendText('.mc-legend'), current ? `${text('所示K线：', 'Selected candle: ')}${formatMarketTime(current.time, 'snapshot')} ${marketTimeZoneLabel} · ${legendText('.mc-ohlc')}` : '',
          legendText('.mc-volume-label'), legendText('.mc-sub-label'),
          annotationNames.length ? text(`图中标注：${annotationNames.join('；')}（位置与当前画线进度见图）`, `Chart annotations: ${annotationNames.join('；')} (current positions and drawing progress are shown on the chart)`) : '',
        ],
      });
      const blob = await chartExportPng(snapshot);
      if (!isCurrentExport()) return;
      const downloadUrl = URL.createObjectURL(blob), anchor = document.createElement('a');
      anchor.download = `market-chart-${new Date().toISOString().replace(/[:.]/g, '-')}.png`;
      anchor.href = downloadUrl;
      document.body.append(anchor);
      try { anchor.click(); } finally { anchor.remove(); setTimeout(() => URL.revokeObjectURL(downloadUrl), 60000); }
      if (isCurrentExport()) setNotice(['已发起 PNG 下载', 'PNG download started.']);
    } catch { if (isCurrentExport()) setNotice(['截图未能生成，请重试', 'Could not create the screenshot. Try again.']); }
  };

  const latestTrend = userDrawings.find(drawing => drawing.id === selectedManualId && ['trend','horizontal'].includes(drawing.type)) ?? [...userDrawings].reverse().find(drawing => ['trend','horizontal'].includes(drawing.type));
  const createTrendAlert = () => {
    if (!latestTrend || !onCreateTrendAlert || !cleanCandles.length) return;
    const endpoints = [latestTrend.first, latestTrend.type === 'horizontal' ? { ...latestTrend.first, time: (latestTrend.first.time ?? logicalTime(cleanCandles, latestTrend.first.logical)) + 1 } : latestTrend.second].map(point => ({
      time: point.time ?? logicalTime(cleanCandles, point.logical),
      price: point.price,
    })).sort((a, b) => a.time - b.time);
    if (!endpoints.every(point => Number.isFinite(point.time) && Number.isFinite(point.price)) || endpoints[0].time === endpoints[1].time) {
      setNotice(['请选择时间不同的两个端点绘制趋势线', 'Choose two endpoints at different times to draw a trend line.']);
      return;
    }
    onCreateTrendAlert({ first: endpoints[0], second: endpoints[1], extent: latestTrend.type === 'horizontal' ? 'infinite' : latestTrend.lineExtent ?? 'segment', kind: latestTrend.type === 'horizontal' ? 'horizontal' : 'trend' });
    setNotice([`已选用${manualDrawingName(latestTrend)}，几何类型与有效区间一并复制`, 'Selected drawing copied with its geometry and active range.']);
  };

  const current = hovered ?? cleanCandles.at(-1);
  const currentBBI = hovered ? bbiData.find(point => point.time === hovered.time) : bbiData.at(-1);
  const change = current && current.open ? (current.close - current.open) / current.open * 100 : 0;
  const help = tool === 'cursor' ? text('点击手绘选中 · 手绘管理可编辑/删除 · Esc 取消', 'Click to select a drawing · Open drawing tools to edit or delete · Esc to cancel') : tool === 'horizontal' ? text('单击价格位置添加水平线 · Esc 退出', 'Click a price to draw a horizontal line · Esc to exit') : tool === 'eraser' ? text('点击绘图删除 · Esc 退出', 'Click a drawing to erase it · Esc to exit') : start ? text('选择第二个端点 · Esc 取消', 'Choose the second endpoint · Esc to cancel') : text('选择第一个端点 · Esc 退出', 'Choose the first endpoint · Esc to exit');

  return <section ref={panelRef} className="mc-panel" data-theme={theme} data-candle-count={cleanCandles.length} data-first-candle-time={cleanCandles[0]?.time} data-last-candle-time={cleanCandles.at(-1)?.time} data-history-phase={historyData.state?.phase} style={{ height: Math.max(280, height) + (userDrawings.length || aiChart?.objects.length ? layerLegendOpen ? 242 : 40 : 0) }} aria-label={text('行情分析图表', 'Market analysis chart')}>
    <div className="mc-topbar">
      <div className="mc-legend" title={text(`主图指标单位：${quoteUnit}；周期为当前图表K线根数`, `Indicator unit: ${quoteUnit}. Periods count candles on this chart.`)}>
        {showEMA && mainData.ema.map((points, index) => <span key={'ema'+index} className={'mc-legend-item '+(index?'mc-ma50':'mc-ma20')}>EMA {indicatorParameters.ema[index]} <b>{indicatorNumber((hovered ? points.find(point => point.time === hovered.time) : points.at(-1))?.value)}</b></span>)}
        {showMA && mainData.ma.map((points, index) => <span key={'ma'+index} className={'mc-legend-item '+(index?'mc-ma50':'mc-ma20')}>MA {indicatorParameters.ma[index]} <b>{indicatorNumber((hovered ? points.find(point => point.time === hovered.time) : points.at(-1))?.value)}</b></span>)}
        {showBBI && <span className="mc-legend-item mc-bbi">BBI {indicatorParameters.bbi.join(', ')} <b>{indicatorNumber(currentBBI?.value)}</b></span>}
        {showBoll && <span className="mc-legend-item mc-boll">BOLL {indicatorParameters.boll.period}, {indicatorParameters.boll.deviations} {(() => { const point = hovered ? mainData.boll.find(point => point.time === hovered.time) : mainData.boll.at(-1); return <>{text('上', 'Upper')} <b>{indicatorNumber(point?.upper)}</b> {text('中', 'Mid')} <b>{indicatorNumber(point?.middle)}</b> {text('下', 'Lower')} <b>{indicatorNumber(point?.lower)}</b></>; })()}</span>}
        {(showEMA||showMA||showBBI||showBoll)&&<span>{quoteUnit}</span>}
      </div>
      <div className="mc-top-actions mc-auto-actions">
        <button type="button" className="mc-icon-button mc-auto-toggle" aria-pressed={autoDrawingEnabled} title={text('显示支撑、阻力、趋势线与 FVG（仅实时已收盘 K 线）', 'Show support, resistance, trend lines, and FVGs using closed live candles')} onClick={toggleAutoDrawings}>{text('自动画线', 'Auto drawings')}</button>
        <ManualDrawingControls drawings={userDrawings} selectedId={settings.manualDrawings ? selectedManualId : undefined} open={manualPanelOpen} scope={storageKey ?? chartContext} enabled={settings.manualDrawings} quoteUnit={quoteUnit} logicalAtTime={time => timeLogical(cleanCandles, time)} onOpen={() => { setTool('cursor'); onDrawingToolChange?.('cursor'); setManualPanelOpen(value => !value); }} onSelect={selectManualDrawing} onApply={applyManualEdit} onCancel={cancelManualEdit} onDelete={deleteManualDrawing} onDirtyChange={setManualDraftDirty} undoCount={drawingStore.history.cursor} redoCount={drawingStore.history.entries.length-1-drawingStore.history.cursor} historyBlocked={manualDraftDirty || !drawingStore.writable || Boolean(start)} onHistory={navigateManualHistory} />
        <IndicatorCalculationDetails candles={cleanCandles} indicator={subIndicator} data={subData} showVolume={showVolume} quoteUnit={quoteUnit} volumeUnit={volumeUnit}/>
        <details className="mc-settings">
          <summary className="mc-icon-button" title={text('图表设置', 'Chart settings')} aria-label={text('图表设置', 'Chart settings')}><Settings2 size={15} /></summary>
          <div className="mc-settings-body">
            <div className="mc-settings-heading"><strong>{text('图表设置', 'Chart settings')}</strong><button type="button" onClick={() => updateSettings(DEFAULT_SETTINGS)}>{text('恢复默认', 'Reset defaults')}</button></div>
            <label className="mc-settings-select">{text('价格坐标', 'Price scale')}<select aria-label={text('价格坐标', 'Price scale')} value={settings.scale} onChange={event => updateSettings({ scale: event.target.value as ChartSettings['scale'] })}><option value="linear">{text('线性坐标', 'Linear scale')}</option><option value="logarithmic">{text('对数坐标', 'Logarithmic scale')}</option><option value="percentage">{text('百分比坐标', 'Percentage scale')}</option></select></label>
            <div className="mc-settings-checks">{([
              ['autoScale', text('自动缩放', 'Auto scale')], ['priceLine', text('最新价格线', 'Last price line')], ['priceLabel', text('最新价格标签', 'Last price label')],
              ['verticalGrid', text('垂直网格', 'Vertical grid')], ['horizontalGrid', text('水平网格', 'Horizontal grid')], ['wicks', text('蜡烛影线', 'Candle wicks')],
              ['borders', text('蜡烛边框', 'Candle borders')], ['hollowRising', text('上涨空心', 'Hollow up candles')], ['manualDrawings', text('显示手绘', 'Show manual drawings')], ['aiAnnotations', text('显示分析标注', 'Show AI annotations')],
            ] as const).map(([key, label]) => <label key={key}><input type="checkbox" checked={key === 'autoScale' && annotationView ? true : settings[key]} onChange={event => updateSettings({ [key]: event.target.checked })} />{label}</label>)}</div>
            <div className="mc-settings-colors"><label>{text('上涨', 'Up')}<input type="color" aria-label={text('上涨颜色', 'Up candle color')} value={settings.risingColor} onChange={event => updateSettings({ risingColor: event.target.value })} /></label><label>{text('下跌', 'Down')}<input type="color" aria-label={text('下跌颜色', 'Down candle color')} value={settings.fallingColor} onChange={event => updateSettings({ fallingColor: event.target.value })} /></label></div>
            <small>{text('设置应用于所有图表', 'Settings apply to all charts')}</small>
          </div>
        </details>
        {aiChart && <button type="button" className="mc-icon-button" title={text('查看 AI 图形依据；也可点击图上标注', 'Review AI drawing evidence. You can also click an annotation.')} aria-label={text('查看 AI 图形依据', 'Review AI drawing evidence')} disabled={!aiChart.objects.length} onClick={() => inspectDrawing(aiChart.objects.find(object => !object.hidden)?.id ?? aiChart.objects[0].id)}><Info size={15}/></button>}
        {onCreateTrendAlert && <button type="button" className="mc-icon-button" title={text('将所选或最近线条设为预警', 'Create alert from the selected or latest line')} aria-label={text('将所选或最近线条设为预警', 'Create alert from the selected or latest line')} onClick={createTrendAlert} disabled={!latestTrend || !current}><BellPlus size={15} /></button>}
        <button type="button" className={`mc-icon-button${annotationView ? ' mc-icon-button-active' : ''}`} title={annotationView ? text('返回行情视图', 'Return to market view') : text('定位全部标注', 'Fit all annotations')} aria-label={annotationView ? text('返回行情视图', 'Return to market view') : text('定位全部标注', 'Fit all annotations')} aria-pressed={Boolean(annotationView)} disabled={!current || (!annotationView && !annotationBounds)} onClick={locateAnnotations}><LocateFixed size={15} /></button>
        <button type="button" className="mc-icon-button" title={text('适应全部数据', 'Fit all data')} aria-label={text('适应全部数据', 'Fit all data')} onClick={() => { restoreAnnotationView(); chartRef.current?.timeScale().fitContent(); refreshOverlay(); }}><Maximize2 size={14} /></button>
        <button type="button" className="mc-icon-button" title={text('下载图表截图 PNG', 'Download chart PNG')} aria-label={text('下载图表截图 PNG', 'Download chart PNG')} onClick={() => void downloadScreenshot()} disabled={!current}><Camera size={15} /></button>
      </div>
    </div>
    {history && !aiChart && <div className="mc-history-status" role="status">
      <span title={legacyDrawingAnchors ? undefined : text(`补载仅供浏览，分析使用最近 ${candles.length} 根`, `Extra history is available for browsing. Analysis uses the latest ${candles.length} candles.`)}>{legacyDrawingAnchors ? text('旧手绘缺少时间锚点，补载已暂停', 'Older drawings lack time anchors. History loading has been paused.') : <>
        {history.market.exchange.toUpperCase()} · {cleanCandles.length} {text('根', ' bars')}
        {!!historyData.state?.gapCount && text(` · 缺口 ${historyData.state.gapCount} 处`, ` · ${historyData.state.gapCount} gaps`)}
        {historyData.state?.phase === 'empty' && text(' · 暂无更早数据', ' · No earlier history')}
        {historyData.state?.phase === 'limit' && text(' · 已到浏览上限', ' · History limit reached')}
      </>}
        {historyData.state?.error && <small> {historyData.state.error}</small>}
      </span>
      <button type="button" disabled={legacyDrawingAnchors || history.active === false || historyData.state?.loading || ['empty','limit'].includes(historyData.state?.phase ?? '')}
        onClick={() => void historyData.load?.()}>{historyData.state?.loading ? text('正在载入…', 'Loading…') : historyData.state?.phase === 'error' ? text('重试更早K线', 'Retry loading earlier candles') : text('载入更早K线', 'Load earlier candles')}</button>
    </div>}
    <div className="mc-main">
      <div className="mc-tools" role="toolbar" aria-label={text('图表绘图工具', 'Chart drawing tools')}>
        {TOOLS.map(item => <button key={item.id} type="button" className={`mc-tool${tool === item.id ? ' mc-tool-active' : ''}`} title={text(item.label, item.english)} aria-label={text(item.label, item.english)} aria-pressed={tool === item.id} disabled={!settings.manualDrawings && item.id !== 'cursor'} onClick={() => { setTool(item.id); onDrawingToolChange?.(item.id); }}><item.icon size={17} strokeWidth={1.6} /></button>)}
        <span className="mc-tool-divider" />
        <button type="button" className="mc-tool" title={text('清除手动画图', 'Clear manual drawings')} aria-label={text('清除手动画图', 'Clear manual drawings')} disabled={userDrawings.length === 0 && !start} onClick={() => { if(setUserDrawings([]))return; setNotice(['手绘已清除，可用撤销手绘恢复。', 'Manual drawings cleared. Use undo to restore them.']); setStart(null); setPointer(null); setManualSelection(null); setManualPanelOpen(false); }}><Trash2 size={16} strokeWidth={1.6} /></button>
      </div>
      <div className="mc-chart-wrap">
        <div className="mc-chart" ref={hostRef} />
        {startMark&&endMark&&<svg className="study-temp-layer" width={layout.plotWidth} height={layout.mainHeight} aria-hidden="true">
          {!focus?.overlay?.length&&<rect x={startMark.x} y={0} width={Math.max(4,endMark.x-startMark.x)} height={layout.mainHeight} fill="currentColor" fillOpacity=".15" stroke="currentColor"/>}
          {projectResearch(focus,layout.plotWidth,([time,price])=>toScreen({logical:0,time:time/1000,price})).map((r,i)=><g key={i}>
            {r.zone?<rect x={r.x1} y={r.y1} width={r.x2-r.x1} height={r.y2-r.y1} fill="currentColor" fillOpacity=".16" stroke="currentColor" strokeDasharray="6 3"/>
              :<line x1={r.x1} x2={r.x2} y1={r.y1} y2={r.y2} stroke="currentColor" strokeWidth={1.6} strokeDasharray="6 3"/>}
            <text x={r.labelX} y={r.labelY} fill="currentColor" fontSize="11" fontWeight="600" stroke="var(--surface)" strokeWidth={3} paintOrder="stroke">{r.label}</text>
          </g>)}
          {focus?.price&&<line x1={0} x2={layout.plotWidth} y1={startMark.y} y2={startMark.y} stroke="currentColor" strokeDasharray="4 4"/>}
          {focus?.label&&endMark.x>=0&&startMark.x<=layout.plotWidth&&<text x={Math.max(5,Math.min(startMark.x+5,layout.plotWidth-220))} y={32} fontSize="12" fill="currentColor" stroke="var(--surface)" strokeWidth={4} paintOrder="stroke">{focus.label.slice(0,24)}</text>}
        </svg>}
        {onStudyPick&&<div className="study-chart-pick" style={{width:layout.plotWidth,height:layout.mainHeight}}
          onPointerDown={e=>{pickedAt.current=barAt(e.clientX-e.currentTarget.getBoundingClientRect().left)??null;e.currentTarget.setPointerCapture(e.pointerId);}}
          onPointerUp={e=>{const from=pickedAt.current,to=barAt(e.clientX-e.currentTarget.getBoundingClientRect().left);if(from&&to)onStudyPick(from,to);pickedAt.current=null;}}/>}
        {renderedCandles.current === cleanCandles && renderedContext.current === chartContext && <MarketAutoOverlay drawings={autoDrawings} project={point => toScreen({ ...point, logical: 0 })} width={layout.plotWidth} height={layout.mainHeight} overlayRef={autoSvgRef} />}
        {current && <div className="mc-ohlc" aria-live="off"><span className="mc-candle-time">{formatMarketTime(current.time)}</span>{(['open','high','low','close'] as const).map((field,i)=><span key={field}>{[text('开', 'O'),text('高', 'H'),text('低', 'L'),text('收', 'C')][i]} <b><NumericValue value={current[field]} peers={[current.open,current.high,current.low,current.close]} scale={activePriceScale} unit={quoteUnit} label={[text('开盘价', 'Open price'),text('最高价', 'High price'),text('最低价', 'Low price'),text('收盘价', 'Close price')][i]}/></b></span>)}<span className={change >= 0 ? 'mc-positive' : 'mc-negative'}>{change >= 0 ? '+' : ''}{change.toFixed(2)}%</span><span title={text('研究参考价保留原值；显示格式不改变计算或绘图坐标。', 'Research keeps the original price. Formatting never changes calculations or drawing coordinates.')}>{activePriceScale?text(`交易所步长 ${formatPrice(activePriceScale.tickSize)}`, `Exchange tick size ${formatPrice(activePriceScale.tickSize)}`):text('参考刻度，交易所步长未记录', 'Reference scale. Exchange tick size was not recorded.')}</span></div>}
        <svg ref={patternSvgRef} className="mc-pattern-overlay" style={{ display: settings.aiAnnotations ? undefined : 'none' }} width={layout.plotWidth} height={layout.mainHeight} viewBox={`0 0 ${Math.max(1, layout.plotWidth)} ${Math.max(1, layout.mainHeight)}`} role={aiChart ? 'group' : 'img'} aria-label={text('AI 分析形态标注', 'AI chart pattern annotations')}>
          {aiChart ? <AiDrawingPlayback state={aiChart} project={p => toScreen({ ...p, logical: 0 })} timeRange={visibleTimes} width={layout.plotWidth} height={layout.mainHeight} ready={layout.plotWidth > 0 && cleanCandles.length > 0} enabled={settings.aiAnnotations} animate={animateAi} replay={replayAi} speed={playbackSpeed} paused={playbackPaused} selectedId={inspectedId} onReceipt={onAiReceipt} onInspect={tool === 'cursor' ? inspectDrawing : undefined}/> : validPatterns.map(renderPattern)}
        </svg>
        <svg ref={svgRef} className={`mc-drawing-overlay${tool !== 'cursor' ? ' mc-drawing-active' : ''}${tool === 'eraser' ? ' mc-erasing' : ''}`} style={{ display: settings.manualDrawings ? undefined : 'none' }} width={layout.plotWidth} height={layout.mainHeight} viewBox={`0 0 ${Math.max(1, layout.plotWidth)} ${Math.max(1, layout.mainHeight)}`} onPointerDown={drawAt} onPointerMove={event => { if (start) setPointer(fromPointer(event)); }} onContextMenu={event => { event.preventDefault(); setStart(null); setPointer(null); }} aria-label={text('交互绘图区域', 'Interactive drawing area')}>
          {userDrawings.map(drawing => renderDrawing(drawing))}
          {start && pointer && tool !== 'cursor' && tool !== 'eraser' && renderDrawing({ id: 'draft', type: tool === 'ray' ? 'trend' : tool, first: start, second: pointer, color: DRAW_COLOR, ...(tool === 'ray' ? { lineExtent: 'ray-right' } : {}) }, true)}
        </svg>
        {!cleanCandles.length && <div className="mc-empty"><div className="mc-empty-bars"><i /><i /><i /><i /><i /></div><strong>{text('等待行情数据', 'Waiting for market data')}</strong><span>{text('选择交易对后显示 K 线与成交量', 'Choose a pair to view candles and volume')}</span></div>}
        {showVolume && current && <span className="mc-volume-label" style={{ top: layout.mainHeight + 8 }}>{text('成交量', 'Volume')} <b>{typeof current.volume==='number'&&Number.isFinite(current.volume)&&current.volume>=0?formatIndicator(current.volume):text('未知（非0）', 'Unknown')}</b> {volumeUnit}</span>}
        {subIndicator !== 'none' && <div className="mc-sub-label" style={{ top: layout.mainHeight + layout.volumeHeight + 8 }}>
          <span className="mc-sub-title">{subData.label} · {indicatorUnit(subIndicator, quoteUnit)}</span>
          {subIndicator==='VWAP'&&subData.value===undefined&&<span>{text('当前数据窗口无正成交量、量有缺失或累计值不可用，无法计算', 'VWAP is unavailable because this window lacks usable positive volume.')}</span>}
          {subData.lines.map(item => {
            const point = hovered ? item.data.find(point => point.time === hovered.time) : item.data.at(-1);
            return <span key={item.name} style={{ color: item.color }}>{item.name} <b>{point ? indicatorNumber(point.value) : '—'}</b></span>;
          })}
          {subData.histogram && <span className="mc-sub-hist">HIST <b>{(() => {
            const point = hovered ? subData.histogram.find(point => point.time === hovered.time) : subData.histogram.at(-1);
            return point ? indicatorNumber(point.value) : '—';
          })()}</b></span>}
        </div>}
      </div>
    </div>
    <ChartLayerLegend state={aiChart} manual={userDrawings} aiEnabled={settings.aiAnnotations} manualEnabled={settings.manualDrawings} open={layerLegendOpen} onOpen={setLayerLegendOpen} onInspect={inspectDrawing} onManual={selectManualDrawing}/>
    {(storageWarning || drawingStore.warning) && <p className="mc-storage-warning" role="status">{[storageWarning, drawingStore.warning].filter(Boolean).join(' ')}</p>}
    <div className="mc-footer"><span className="mc-help">{notice || (annotationView ? text('正在定位全部标注 · 再次点击定位按钮返回行情视图', 'Showing all annotations · Click again to return to market view') : help)}</span><span className="mc-footer-right">{userDrawings.length > 0 && <span>{userDrawings.length} {text('个绘图', ' drawings')}</span>}<span>{marketTimeZoneLabel}</span></span></div>
    {aiChart && inspectedId && <AiDrawingInspector state={aiChart} drawingId={inspectedId} onSelect={inspectDrawing} onClose={() => setInspection(null)} layerEnabled={settings.aiAnnotations} onPrepareDelete={onPrepareDelete ? id => { onPrepareDelete(id); setInspection(null); } : undefined}/>}
  </section>;
}
import {projectResearch} from '../../shared/research-overlay';
