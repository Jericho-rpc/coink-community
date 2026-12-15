import {floorCandleTime} from './market-intervals.ts';
import type {ResearchTimeframeRow,MultiTimeframeReport} from './research.ts';

export const RESEARCH_TIMEFRAMES = ['15m','1h','4h','1d'] as const;
export const TIMEFRAME_CAPTURE_TOLERANCE_SECONDS = 30;
export type TimeframeAlignment = {
  status:'aligned'|'skewed'|'incomplete'; commonAt:number|null;
  oldestCapturedAt:number|null; newestCapturedAt:number|null; maxSkewSeconds:number|null;
  toleranceSeconds:number; reason:string;
};

/** A shared historical cutoff, bounded by the oldest actual capture. */
export function timeframeCaptureWindow(captures:(number|undefined)[],createdAt:number):TimeframeAlignment {
  const recorded=captures.filter((t):t is number=>typeof t==='number'&&Number.isSafeInteger(t)&&t>0);
  const oldestCapturedAt=recorded.length?Math.min(...recorded):null,newestCapturedAt=recorded.length?Math.max(...recorded):null;
  const maxSkewSeconds=oldestCapturedAt!==null&&newestCapturedAt!==null?newestCapturedAt-oldestCapturedAt:null;
  const base={oldestCapturedAt,newestCapturedAt,maxSkewSeconds,toleranceSeconds:TIMEFRAME_CAPTURE_TOLERANCE_SECONDS};
  if(captures.length!==4||recorded.length!==4||recorded.some(t=>t>createdAt||createdAt-t>90))return {...base,status:'incomplete',commonAt:null,reason:'存在缺失、过期或未来采集时间，无法确定共同观察点。'};
  if(maxSkewSeconds!==null&&maxSkewSeconds>TIMEFRAME_CAPTURE_TOLERANCE_SECONDS)return {...base,status:'skewed',commonAt:null,reason:`各周期采集相差 ${maxSkewSeconds} 秒，超过 ${TIMEFRAME_CAPTURE_TOLERANCE_SECONDS} 秒容忍范围；保留单周期结果，暂不判断一致性。`};
  return {...base,status:'aligned',commonAt:oldestCapturedAt,reason:`采集跨度 ${maxSkewSeconds} 秒，在 ${TIMEFRAME_CAPTURE_TOLERANCE_SECONDS} 秒容忍范围内；各周期指标统一使用共同观察点之前已收盘的K线。`};
}

export function assessTimeframeAlignment(rows:ResearchTimeframeRow[],createdAt:number):TimeframeAlignment {
  const window=timeframeCaptureWindow(rows.map(row=>row.updatedAt),createdAt);
  if(rows.length!==4||rows.some((row,i)=>row.interval!==RESEARCH_TIMEFRAMES[i]||row.status!=='available'))return {...window,status:'incomplete',commonAt:null,reason:'部分周期资料不足，保留可用结果，暂不判断四周期一致性。'};
  if(window.status==='aligned'&&rows.some(row=>row.status==='available'&&(row.asOf!==window.commonAt||row.closedAt!==floorCandleTime(row.asOf,row.interval))))return {...window,status:'incomplete',commonAt:null,reason:'各周期指标未对齐共同观察点，暂不判断四周期一致性。'};
  return window;
}

export function compareTimeframes(rows:ResearchTimeframeRow[],alignment:TimeframeAlignment):Pick<MultiTimeframeReport,'comparison'|'comparisonReason'|'agreement'> {
  const available=rows.filter(row=>row.status==='available');
  if(alignment.status!=='aligned')return {comparison:'unavailable',agreement:'unknown',comparisonReason:alignment.reason};
  if(new Set(available.map(row=>row.source)).size!==1)return {comparison:'unavailable',agreement:'unknown',comparisonReason:'各周期行情来源不同，不能合并为同一市场的周期一致性结论。'};
  const identities=available.map(row=>row.observation?.market);
  if(identities.some(Boolean)&&(identities.some(identity=>!identity)||new Set(identities.map(identity=>identity?.id)).size!==1))return {comparison:'unavailable',agreement:'unknown',comparisonReason:'各周期市场身份缺失或不一致，不能合并不同现货市场的周期结果。'};
  const comparison=available[0].isDemo?'demo':'live';
  return {comparison,agreement:available.every(row=>row.trend===available[0].trend)?available[0].trend:'mixed',
    comparisonReason:comparison==='demo'?'全部周期均为演示数据；以下一致性只描述共同观察点的演示样本，不代表真实市场。':'四个周期来自同一行情源，采集时间在容忍范围内，并已按共同观察点对齐最近已收盘K线。'};
}
