import { useContext, useEffect, useMemo, useRef, useState } from 'react';
import { AlertCircle, Columns2, Grid2X2, Maximize2, Minimize2, RefreshCw, SlidersHorizontal } from 'lucide-react';
import { useText } from '../language';
import { coin, price, quoteCoin, type Market, type Analysis } from '../api';
import MarketChart, { type MarketChartProps, type MarketDrawingTool } from './MarketChart';
import './MultiChart.css';
import { chartSourceMatches, type ChartReceipt, type ChartState } from '../../shared/chart';
import { getScopedItem, setScopedItem } from '../storage';
import { missingChartSnapshotMessage, savedChartMarket } from '../../shared/chart-snapshot';
import { formatMarketTime, marketTimeZoneLabel } from '../../shared/market-time';
import { marketResearchStorage } from '../market-research-storage';
import { MarketContext, useLiveMarket } from './useLiveMarket';
import { marketRequestMatches, marketSymbolSyntax } from '../../shared/market-symbol';
import type { MarketIdentity } from '../../shared/market-data';
import type { MarketChoice } from '../feeds/mapper';
import type { LiveMarketStatus } from '../market-polling';
import MainIndicatorControls from './MainIndicatorControls';
import { DEFAULT_MAIN_PARAMETERS, readMainParameters, type MainIndicatorParameters } from '../../shared/chart-indicator-settings';

export const MULTI_CHART_INTERVALS = ['1m', '5m', '15m', '1h', '4h', '1d', '1w', '1M'] as const;
type Interval = typeof MULTI_CHART_INTERVALS[number];
type MainIndicator = 'EMA' | 'MA' | 'BBI' | 'BOLL';
type Trend = Parameters<NonNullable<MarketChartProps['onCreateTrendAlert']>>[0];
export type MultiChartContext = { symbol: string; interval: string; paneIndex: number; marketType: MarketIdentity['type']; market: MarketIdentity };
export type MultiChartAnalysisTarget = {
  paneIndex: number; interval: string; market: Market | null; status?: LiveMarketStatus;
  loading: boolean; error?: string; disabled?: boolean; refresh: () => void;
  onSelect: (paneIndex: number, interval: string) => void;
};
export interface MultiChartProps {
  analysisTarget?: MultiChartAnalysisTarget;
  active?: boolean;
  analysis?: Analysis | null; aiChart?: ChartState; animateAi?: boolean; replayAi?: number; playbackSpeed?: number; playbackPaused?: boolean; onAiReceipt?: (receipt: ChartReceipt) => void; onPrepareDelete?: (id: string) => void;
  symbol: string;
  layout?: 2 | 4;
  onLayoutChange?: (layout: 2 | 4) => void;
  initialIntervals?: string[];
  theme?: 'light' | 'dark';
  height?: number;
  refreshMs?: number;
  onCreateTrendAlert?: (trend: Trend, context: MultiChartContext) => void;
}

type PanePreferences = { interval: Interval; main: MainIndicator[]; sub: NonNullable<MarketChartProps['subIndicator']>; volume: boolean; parameters: MainIndicatorParameters };
const STORAGE_KEY = 'coink:multi-chart:v1';
const DEFAULT_INTERVALS: Interval[] = ['15m', '1h', '4h', '1d'];
const MAIN_INDICATORS: MainIndicator[] = ['EMA', 'MA', 'BBI', 'BOLL'];
const SUB_INDICATORS = ['none', 'RSI', 'MACD', 'ATR', 'VWAP', 'KDJ', 'STOCH', 'CCI', 'ADX'] as const;
const EMPTY_CANDLES: Market['candles'] = [];
const isInterval = (value: unknown): value is Interval => MULTI_CHART_INTERVALS.includes(value as Interval);
const sameSymbol = (data: { symbol: string; market?: MarketIdentity }, symbol: string) =>
  symbol.length >= 3 && marketSymbolSyntax.test(symbol) && marketRequestMatches(data, symbol);
function readPreferences(initialIntervals?: string[]): PanePreferences[] {
  let saved: unknown;
  try { saved = JSON.parse(getScopedItem(STORAGE_KEY) ?? 'null'); } catch { /* Storage is optional. */ }
  return DEFAULT_INTERVALS.map((interval, index) => {
    const value = Array.isArray(saved) ? saved[index] : undefined;
    return {
      interval: isInterval(value?.interval) ? value.interval : isInterval(initialIntervals?.[index]) ? initialIntervals![index] as Interval : interval,
      main: Array.isArray(value?.main) ? value.main.filter((item: unknown): item is MainIndicator => MAIN_INDICATORS.includes(item as MainIndicator)) : ['EMA'],
      sub: SUB_INDICATORS.includes(value?.sub) ? value.sub : 'none',
      volume: typeof value?.volume === 'boolean' ? value.volume : true,
      parameters: readMainParameters(value?.parameters) ?? readMainParameters(DEFAULT_MAIN_PARAMETERS)!,
    };
  });
}

function ChartPane({ active, symbol, choice, archived, frozen, preferences, onPreferencesChange, index, height, theme, refreshMs, onCreateTrendAlert, drawingTool, onDrawingToolChange, analysis, aiChart, animateAi, replayAi, playbackSpeed, playbackPaused, onAiReceipt, onPrepareDelete, analysisTarget, selected }: {
  active: boolean; choice: MarketChoice; archived?: Market; frozen?: Market;
  analysis?: Analysis | null; aiChart?: ChartState; animateAi?: boolean; replayAi?: number; playbackSpeed?: number; playbackPaused?: boolean; onAiReceipt?: (receipt: ChartReceipt) => void; onPrepareDelete?: (id: string) => void;
  symbol: string; preferences: PanePreferences; onPreferencesChange: (value: PanePreferences) => void;
  index: number; height: number; theme: 'light' | 'dark'; refreshMs: number; onCreateTrendAlert?: MultiChartProps['onCreateTrendAlert'];
  drawingTool: MarketDrawingTool; onDrawingToolChange: (tool: MarketDrawingTool) => void;
  analysisTarget?: MultiChartAnalysisTarget; selected: boolean;
}) {
  const t=useText(), [enlarged,setEnlarged]=useState(false);
  const label=t(`图表 ${index+1}`,`Chart ${index+1}`);
  const marketTypeLabel = (type?: MarketIdentity['type']) => type === 'spot' ? t('现货','Spot') : type === 'perpetual' ? t('永续','Perp') : t('市场类型未知','Unknown market');
  // Use the exact Workspace snapshot for the selected pane, rather than
  // fetching another copy that might differ from the submitted candles.
  const controlled = Boolean(analysisTarget && (selected || preferences.interval===analysisTarget.interval));
  const sameArchiveMarket = !archived || (archived.market?.exchange === choice.source && archived.market?.type === choice.type);
  const pinned = choice.source !== 'auto';
  const liveAllowed = pinned && sameArchiveMarket;
  const current = useLiveMarket({ symbol, interval: preferences.interval, choice, active: active && liveAllowed && !frozen && !controlled, refreshMs, secondary: true });
  const refreshing = !frozen && (controlled ? analysisTarget!.loading : liveAllowed && current.loading);
  const live = controlled ? analysisTarget!.market : current.market;
  const candidate = liveAllowed && live && live.market && live.isDemo === false
    && live.source === choice.source && live.market.exchange === choice.source && live.market.type === choice.type
    && (!archived || live.market.id === archived.market?.id) && sameSymbol(live, symbol) && live.interval === preferences.interval ? live : null;
  const data = frozen ?? candidate;
  const status = frozen ? undefined : controlled ? analysisTarget!.status : liveAllowed ? current.status : undefined;
  const stale = Boolean(data && !frozen && (!active || status?.stale));
  const error = !frozen && (controlled ? analysisTarget!.error : liveAllowed ? current.error : undefined);
  const refresh = controlled ? analysisTarget!.refresh : current.refresh;
  const canRefresh = !frozen && !refreshing && (controlled || liveAllowed && active);
  const waitLabel = !frozen && !data && (!sameArchiveMarket ? t('等待同市场行情','Waiting for matching data') : !pinned && !error ? t('等待主图确认交易所','Waiting for venue') : undefined);
  const drawingStorage = marketResearchStorage(data, symbol, preferences.interval);
  const matching = aiChart && frozen && chartSourceMatches(aiChart, frozen) ? aiChart : undefined;
  const observation = analysis?.observation;
  const legacy = !aiChart && analysis && !analysis.chart && observation?.market && data?.market
    && sameSymbol({ symbol: analysis.symbol, market: observation.market }, symbol) && analysis.interval === preferences.interval
    && observation.capturedAt === data.updatedAt && observation.market.id === data.market.id
    && observation.isDemo === data.isDemo && observation.source === data.source ? analysis : undefined;
  const market = data?.market;
  const marketType = market?.type ?? (frozen ? undefined : choice.type);
  const quote = market?.quote ?? quoteCoin(symbol);
  const trendAlert = market && onCreateTrendAlert ? (trend: Trend) => onCreateTrendAlert(trend, { symbol, interval: preferences.interval, paneIndex: index, marketType: market.type, market }) : undefined;
  const toggleSize=enlarged?t('还原分屏','Restore grid'):t('放大图表','Expand chart');
  return <article className={'multi-chart-pane'+(selected?' is-analysis-target':'')} data-enlarged={enlarged} data-analysis-target={selected} aria-label={label} data-pane-index={index} data-chart-view={frozen?'snapshot':'live'} data-symbol={symbol} data-interval={preferences.interval} data-market-phase={frozen?'snapshot':status?.phase} data-market-source={data?.source} data-market-type={market?.type} data-freshness={frozen?'frozen':stale?'stale':data?'current':'unavailable'}>
    <div className="multi-chart-pane-header">
      <div className="multi-chart-market"><span className="multi-chart-pane-number">{index + 1}</span><strong>{market?.base ?? coin(symbol)}<small>/ {quote}</small></strong><span className="multi-chart-kind">{marketTypeLabel(marketType)}</span></div>
      <div className="multi-chart-pane-actions">
        {analysisTarget && <span className="multi-chart-target"><button type="button" aria-label={t(`将${label} 用于AI分析`,`Analyze ${label}`)} aria-pressed={selected} disabled={analysisTarget.disabled} onClick={() => analysisTarget.onSelect(index, preferences.interval)}>{selected ? t('已选中','Selected') : t('分析此窗','Analyze')}</button></span>}
        <select aria-label={`${label} ${t('周期','interval')}`} disabled={analysisTarget?.disabled} value={preferences.interval} onChange={event => onPreferencesChange({ ...preferences, interval: event.target.value as Interval })}>{MULTI_CHART_INTERVALS.map(interval => <option key={interval} value={interval}>{interval}</option>)}</select>
        <details className="multi-chart-indicators">
          <summary title={t('指标设置','Indicators')} aria-label={`${label} ${t('指标设置','indicators')}`}><SlidersHorizontal size={14} /></summary>
          <div className="multi-chart-indicator-body">
            <strong>{t('主图指标','Overlays')}</strong>
            <div>{MAIN_INDICATORS.map(indicator => <label key={indicator}><input type="checkbox" checked={preferences.main.includes(indicator)} onChange={event => onPreferencesChange({ ...preferences, main: event.target.checked ? [...preferences.main, indicator] : preferences.main.filter(item => item !== indicator) })} />{indicator}</label>)}</div>
            <label className="multi-chart-volume"><input type="checkbox" checked={preferences.volume} onChange={event => onPreferencesChange({ ...preferences, volume: event.target.checked })} />{t('成交量','Volume')}</label>
            <label className="multi-chart-sub">{t('副图指标','Study')}<select aria-label={`${label} ${t('副图指标','study')}`} value={preferences.sub} onChange={event => onPreferencesChange({ ...preferences, sub: event.target.value as PanePreferences['sub'] })}>{SUB_INDICATORS.map(indicator => <option key={indicator} value={indicator}>{indicator === 'none' ? t('无','None') : indicator}</option>)}</select></label>
            <MainIndicatorControls label={`图表 ${index + 1} 主图参数`} value={preferences.parameters} onChange={parameters => onPreferencesChange({ ...preferences, parameters })}/>
          </div>
        </details>
        <button type="button" title={frozen?t('分析快照；返回实时行情后可刷新','Snapshot. Return to live data to refresh.'):t('刷新行情','Refresh')} aria-label={t(`刷新${label}`,`Refresh ${label}`)} disabled={!canRefresh} onClick={() => void refresh()}><RefreshCw size={14} className={refreshing ? 'multi-chart-spinning' : ''} /></button>
        <button type="button" title={toggleSize} aria-label={`${label} · ${toggleSize}`} aria-pressed={enlarged} onClick={()=>{onDrawingToolChange('cursor');setEnlarged(!enlarged)}}>{enlarged?<Minimize2 size={14}/>:<Maximize2 size={14}/>}</button>
      </div>
    </div>
    <div className="multi-chart-quote"><b>{data ? price(data.ticker.price) : '—'}</b>
      {data && <span className={`multi-chart-change ${data.ticker.change >= 0 ? 'multi-chart-positive' : 'multi-chart-negative'}`} title={data.ticker.window === 'sample' ? t('首根开盘价至末根收盘价','First open to last close') : t('24小时涨跌幅','24h change')}><small>{data.ticker.window === 'sample' ? t('窗口','Range') : '24h'}</small>{data.ticker.change >= 0 ? '+' : ''}{data.ticker.change.toFixed(2)}%</span>}
      <span className={`multi-chart-source${data?.isDemo ? ' is-demo' : ''}`} title={data?.warning}>{data ? `${frozen?t('分析快照 · ','Snapshot · '):stale?t('上次快照 · ','Stale · '):''}${data.isDemo ? t('演示 · ','Demo · ') : ''}${data.source}` : refreshing ? t('正在加载行情','Loading') : waitLabel || t('行情不可用','Unavailable')}</span>
    </div>
    <div className="multi-chart-surface">
      <MarketChart exportContext={{symbol,interval:preferences.interval,source:data?.source,isDemo:data?.isDemo,capturedAt:data?.updatedAt,view:frozen?'snapshot':stale?'stale':'current',marketType:market&&marketTypeLabel(market.type),exchangeSymbol:market?.exchangeSymbol,paneIndex:index}} indicatorParameters={preferences.parameters} quoteUnit={quote} volumeUnit={market?.base??'原始数量'} priceScale={data?.priceScale} key={drawingStorage.key ?? `${choice.source}:${choice.type}:${drawingStorage.ephemeralKey}`} history={!frozen&&market?{symbol,interval:preferences.interval,market,active:active&&!stale}:undefined} aiChart={matching} animateAi={animateAi} replayAi={replayAi} playbackSpeed={playbackSpeed} playbackPaused={playbackPaused} onAiReceipt={onAiReceipt} onPrepareDelete={onPrepareDelete} drawings={legacy?.drawings} chartPatterns={legacy?.chartPatterns} candles={data?.candles ?? EMPTY_CANDLES} height={height} theme={theme} storageKey={drawingStorage.key} storageWarning={data ? drawingStorage.warning : undefined} drawingTool={drawingTool} onDrawingToolChange={onDrawingToolChange} showVolume={preferences.volume} showEMA={preferences.main.includes('EMA')} showMA={preferences.main.includes('MA')} showBBI={preferences.main.includes('BBI')} showBoll={preferences.main.includes('BOLL')} subIndicator={preferences.sub} onCreateTrendAlert={trendAlert} />
      {aiChart && !frozen && <p className="multi-chart-storage-warning" role="status">{missingChartSnapshotMessage}</p>}
      {!frozen && !data && refreshing && <div className="multi-chart-status" role="status"><RefreshCw size={19} className="multi-chart-spinning" /><strong>{t(`正在加载 ${preferences.interval} 行情`,`Loading ${preferences.interval} candles`)}</strong></div>}
      {!frozen && !data && error && <div className="multi-chart-status is-error" role="alert"><AlertCircle size={17} /><span>{t(error,controlled ? error : 'Market data unavailable')}</span>{canRefresh && <button type="button" onClick={() => void refresh()}>{t('重新加载','Retry')}</button>}</div>}
    </div>
    {!frozen && stale && <p className="multi-chart-storage-warning" role="status">{status?.notice}{error?` ${error}`:''}</p>}
    {data&&<div className="multi-chart-updated">{data.warning ? <span title={data.warning}>{data.warning}</span> : <span>{data.candles.length} {t('根 K 线','bars')}</span>}<time>{frozen?t('采集于','Captured'):t('更新于','Updated')} {formatMarketTime(data.updatedAt < 1e12 ? data.updatedAt : data.updatedAt / 1000, 'clock')} {marketTimeZoneLabel}</time></div>}
  </article>;
}

export default function MultiChart({ active = true, symbol, layout = 2, onLayoutChange, initialIntervals, height = 390, theme = 'light', refreshMs = 60000, onCreateTrendAlert, analysis, aiChart, animateAi, replayAi, playbackSpeed, playbackPaused, onAiReceipt, onPrepareDelete, analysisTarget }: MultiChartProps) {
  const { choice } = useContext(MarketContext);
  const t=useText();
  const [preferences, setPreferences] = useState(() => {
    const defaults=[...DEFAULT_INTERVALS], at=analysisTarget?.paneIndex??0;
    if(analysisTarget && isInterval(analysisTarget.interval) && !initialIntervals){
      const duplicate=defaults.indexOf(analysisTarget.interval);
      if(duplicate>=0)defaults[duplicate]=defaults[at];
      defaults[at]=analysisTarget.interval;
    }
    return readPreferences(initialIntervals??defaults);
  });
  const [storageWarning, setStorageWarning] = useState(false);
  const [drawingTool, setDrawingTool] = useState<MarketDrawingTool>('cursor');
  const receiptCallback = useRef(onAiReceipt); receiptCallback.current = onAiReceipt;
  const targetCallback = useRef(analysisTarget?.onSelect); targetCallback.current = analysisTarget?.onSelect;
  const targetIndex = analysisTarget ? Math.max(0, Math.min(layout - 1, analysisTarget.paneIndex)) : -1;
  const targetInterval = analysisTarget?.interval;
  useEffect(() => {
    if (targetIndex < 0 || !isInterval(targetInterval)) return;
    setPreferences(current => current[targetIndex].interval === targetInterval ? current : current.map((pane,index) => index === targetIndex ? {...pane,interval:targetInterval} : pane));
    if (analysisTarget?.paneIndex !== targetIndex) targetCallback.current?.(targetIndex,targetInterval);
  }, [targetIndex,targetInterval,analysisTarget?.paneIndex]);
  const normalizedSymbol = symbol.trim().toUpperCase();
  const matchingIndex = aiChart && sameSymbol({ symbol: aiChart.symbol, market: aiChart.snapshot?.market }, normalizedSymbol)
    ? preferences.slice(0, layout).findIndex((pane, index) => pane.interval === aiChart.interval && (targetIndex < 0 || targetIndex === index)) : -1;
  const archived = useMemo(() => matchingIndex >= 0 && aiChart ? savedChartMarket(aiChart) : undefined, [matchingIndex, aiChart]);
  useEffect(() => {
    if (aiChart && matchingIndex < 0) receiptCallback.current?.({ runId: aiChart.runId, revision: aiChart.revision, count: 0, status: 'unavailable', reason: 'no-matching-pane' });
  }, [aiChart?.runId, aiChart?.revision, matchingIndex]);
  useEffect(() => {
    try { setScopedItem(STORAGE_KEY, JSON.stringify(preferences)); setStorageWarning(false); } catch { setStorageWarning(true); }
  }, [preferences]);
  return <section className="multi-chart" data-theme={theme} aria-label={t('多周期行情对照','Multi-timeframe comparison')}>
    {!analysisTarget&&onLayoutChange&&<div className="multi-chart-toolbar"><strong>{normalizedSymbol}</strong><div className="multi-chart-layout" aria-label={t('分屏布局','Layout')}><button type="button" aria-pressed={layout === 2} onClick={() => onLayoutChange(2)}><Columns2 size={14} />{t('双窗','Dual')}</button><button type="button" aria-pressed={layout === 4} onClick={() => onLayoutChange(4)}><Grid2X2 size={14} />{t('四窗','Quad')}</button></div></div>}
    {aiChart && matchingIndex < 0 && <p className="multi-chart-storage-warning" role="status">{t('切换到快照窗口','Switch to snapshot')} · {aiChart.symbol} · {aiChart.interval}</p>}
    {storageWarning && <p className="multi-chart-storage-warning">{t('浏览器存储不可用，周期与指标设置仅保留在当前页面。','Chart preferences are available for this session only.')}</p>}
    <div className="multi-chart-grid" data-layout={layout}>{preferences.slice(0, layout).map((pane, index) => <ChartPane active={active} analysis={targetIndex < 0 || targetIndex === index ? analysis : null} aiChart={matchingIndex === index ? aiChart : undefined} archived={archived} frozen={matchingIndex === index ? archived : undefined} animateAi={animateAi} replayAi={replayAi} playbackSpeed={playbackSpeed} playbackPaused={playbackPaused} onAiReceipt={onAiReceipt} onPrepareDelete={onPrepareDelete} key={index} symbol={normalizedSymbol} choice={choice} index={index} preferences={pane} onPreferencesChange={value => {setPreferences(current => current.map((item,itemIndex) => itemIndex === index ? value : item));if(targetIndex === index)targetCallback.current?.(index,value.interval);}} height={Math.max(280, height)} theme={theme} refreshMs={refreshMs} onCreateTrendAlert={onCreateTrendAlert} drawingTool={drawingTool} onDrawingToolChange={setDrawingTool} analysisTarget={analysisTarget} selected={targetIndex === index} />)}</div>
  </section>;
}
