import { z } from 'zod';
import { numberInput } from '../shared/number-input.ts';
import type { Alert, AlertClause, AlertConditionState, AlertTrigger, MarketData } from '../shared/types.ts';
import {describeAlert} from '../shared/alert-labels.ts';
import { liveSnapshotIssue } from '../shared/market-time.ts';
import { alertConsistencyIssue } from '../shared/alert-consistency.ts';
import { computeIndicators } from './engine.ts';
import { getMarket, INTERVALS } from './market.ts';
import { savedMarketIdentitySchema } from '../shared/market-metadata.ts';
import { alertEvidenceMarketIssue, alertMarketKey, freezeAlertEvidence } from '../shared/alert-evidence.ts';
import { marketRequestMatches,marketSymbolSchema } from '../shared/market-symbol.ts';
import { nextCandleTime } from '../shared/market-intervals.ts';
import type { Store } from './store.ts';
import {addNotification} from './notifications.ts';
import { afterBackgroundCursor, advanceBackgroundCursor, backgroundCursors, type BackgroundBudget } from './background-budget.ts';
import { RuntimeError } from './runtime-error.ts';
import { withResourceLease } from './resource-lease.ts';
import { alertTrendlineSchema, lineDomainContains, linePriceAt } from '../shared/line-geometry.ts';

const now = () => Math.floor(Date.now() / 1000);
const condition = z.enum(['above', 'below', 'cross_above', 'cross_below', 'rsi_above', 'rsi_below', 'change_above', 'macd_cross_above', 'macd_cross_below', 'volume_breakout', 'trendline_cross_above', 'trendline_cross_below']);
const point = z.object({ time: z.number().finite().positive().max(1e11), price: z.number().finite().positive() });
const trendline = alertTrendlineSchema;
const clauseShape = { condition, value: numberInput(z.number().finite()).optional(), trendline: trendline.optional() };
function checkClause(clause: AlertClause, ctx: z.RefinementCtx, path: (string | number)[] = []) {
  const needsValue = ['above', 'below', 'cross_above', 'cross_below', 'rsi_above', 'rsi_below', 'change_above'].includes(clause.condition);
  if (needsValue && (clause.value === undefined || (clause.condition.startsWith('rsi_') ? clause.value < 0 || clause.value > 100 : clause.condition !== 'change_above' && clause.value <= 0))) ctx.addIssue({ code: 'custom', path: [...path, 'value'], message: '价格阈值必须为正数，RSI阈值为0–100，涨幅阈值为有限数值' });
  if (clause.condition.startsWith('trendline_') && !clause.trendline) ctx.addIssue({ code: 'custom', path: [...path, 'trendline'], message: '趋势线穿越条件需要两个时间/价格锚点' });
}
const clauseSchema = z.object(clauseShape).superRefine((value, ctx) => checkClause(value, ctx));
export const alertSchema = z.object({
  symbol: marketSymbolSchema,
  source: z.enum(['binance','okx','bybit']).default('binance'), market: savedMarketIdentitySchema.optional(),
  condition: condition.optional(), value: numberInput(z.number().finite()).optional(), trendline: trendline.optional(),
  conditions: z.array(clauseSchema).min(1).max(4).optional(), interval: z.enum(INTERVALS).default('1h'),
  enabled: z.boolean().default(true), title: z.string().max(120).default('价格提醒'),
}).superRefine((value, ctx) => {
  if (value.market && (value.market.exchange !== value.source || !marketRequestMatches({symbol:value.market.base+value.market.quote,market:value.market},value.symbol))) ctx.addIssue({code:'custom',path:['market'],message:'预警市场身份必须与所选来源及交易对一致'});
  const clauses = value.conditions ?? (value.condition ? [{ condition: value.condition, value: value.value, trendline: value.trendline }] : []);
  if (!clauses.length) { ctx.addIssue({ code: 'custom', path: ['condition'], message: '至少需要一个提醒条件' }); return; }
  if (!value.conditions) checkClause(clauses[0], ctx);
  const issue = alertConsistencyIssue(clauses);
  if (issue) ctx.addIssue({ code: 'custom', path: value.conditions ? ['conditions'] : ['condition'], message: issue });
}).transform(value => {
  const first = value.conditions?.[0] ?? { condition: value.condition!, value: value.value, trendline: value.trendline };
  return { ...value, condition: first.condition, value: first.value ?? 0, trendline: first.trendline };
});

export const alertClauses = (alert: Alert): AlertClause[] => alert.conditions?.length ? alert.conditions : [{ condition: alert.condition, value: alert.value, trendline: alert.trendline }];
function freshStates(alert: Alert): AlertConditionState[] {
  return alertClauses(alert).map((clause, index) => ({ index, condition: clause.condition, baseline: null, sampleTime: null, monitoringGap: true, lastMatched: false }));
}
export function resetAlertMonitoring(alert: Alert, time = now(), reason = '监控重启') {
  alert.baseline = null; alert.monitoringGap = true;
  alert.lastGap = { from: alert.lastCheckedAt ?? time, to: null, reason };
  alert.lastError = `${reason}，等待真实行情重建基线，不补触发。`;
  alert.conditionStates = freshStates(alert).map(state => ({ ...state, lastGap: { ...alert.lastGap! }, lastError: alert.lastError }));
}
function gapState(state: AlertConditionState, time: number, reason: string) {
  if (!state.monitoringGap || !state.lastGap) state.lastGap = { from: state.lastCheckedAt ?? time, to: null, reason };
  state.baseline = null; state.sampleTime = null; state.sampleEvidence=undefined; state.monitoringGap = true; state.lastMatched = false; state.lastError = `${reason}，等待新基线，不补触发。`; state.lastCheckedAt = time;
}
function markUnavailable(alert: Alert, time: number, reason: string) {
  if (!alert.conditionStates?.length) alert.conditionStates = freshStates(alert);
  for (const state of alert.conditionStates) gapState(state, time, reason);
  if (!alert.monitoringGap || !alert.lastGap) alert.lastGap = { from: alert.lastCheckedAt ?? time, to: null, reason };
  alert.baseline = null; alert.monitoringGap = true; alert.lastCheckedAt = time; alert.lastError = `${reason}；提醒暂停，不补触发。`;
}

type Sample = { value: number; time: number; candle: boolean; basis: NonNullable<AlertTrigger['conditions'][number]['sampleBasis']> };
function readSample(clause: AlertClause, market: MarketData, time: number): Sample | null {
  if (clause.condition === 'change_above' && market.ticker.window !== '24h') return null;
  if (clause.condition.startsWith('macd_') || clause.condition === 'volume_breakout') {
    const closed = market.candles.filter(c => nextCandleTime(c.time, market.interval) <= time), latest = closed.at(-1);
    if (!latest || nextCandleTime(nextCandleTime(latest.time, market.interval), market.interval) <= time) return null;
    if (clause.condition === 'volume_breakout') {
      const four = closed.slice(-4);
      if (four.length !== 4 || four.some((c, i) => !Number.isFinite(c.volume) || c.volume < 0 || i > 0 && c.time !== nextCandleTime(four[i - 1].time, market.interval))) return null;
      return { value: latest.volume - Math.max(...four.slice(0, 3).map(c => c.volume)), time: latest.time, candle: true, basis: 'closed-candle' };
    }
    if (closed.length < 35 || closed.slice(-35).some((c, i, list) => i > 0 && c.time !== nextCandleTime(list[i - 1].time, market.interval))) return null;
    const histogram = computeIndicators(closed).series.macdHistogram.at(-1);
    return histogram?.time === latest.time && Number.isFinite(histogram.value) ? { value: histogram.value, time: latest.time, candle: true, basis: 'closed-candle' } : null;
  }
  if(clause.condition.startsWith('rsi_')) {
    if(market.candles.length<15)return null;
    const value=computeIndicators(market.candles).rsi;
    return value!==null&&Number.isFinite(value)&&value>=0&&value<=100?{value,time,candle:false,basis:'forming-rsi'}:null;
  }
  const quote=market.quality?.ticker;
  if(quote&&(quote.status!=='live'||quote.window!=='24h'||market.ticker.window!=='24h'||quote.exchangeTime===null||quote.exchangeTime>time||time-quote.exchangeTime>90))return null;
  const sampleTime=quote?.exchangeTime??time;
  let value = clause.condition === 'change_above' ? market.ticker.change : market.ticker.price;
  if(clause.condition!=='change_above'&&value<=0)return null;
  if (clause.condition.startsWith('trendline_')) {
    const line = clause.trendline;
    const price = line && linePriceAt(line, sampleTime, 'infinite');
    if (price === undefined || price <= 0) return null;
    value -= price;
  }
  return Number.isFinite(value) ? { value, time:sampleTime, candle: false, basis:clause.condition==='change_above'?'ticker-24h':'exchange-quote' } : null;
}
function matched(clause: AlertClause, previous: number, current: number) {
  if (clause.condition === 'volume_breakout') return current > 0;
  if (clause.condition === 'macd_cross_above' || clause.condition === 'trendline_cross_above') return previous < 0 && current >= 0;
  if (clause.condition === 'macd_cross_below' || clause.condition === 'trendline_cross_below') return previous > 0 && current <= 0;
  const threshold = clause.value!;
  if (clause.condition === 'above' || clause.condition === 'rsi_above' || clause.condition === 'change_above') return current > threshold;
  if (clause.condition === 'below' || clause.condition === 'rsi_below') return current < threshold;
  return clause.condition === 'cross_above' ? previous < threshold && current >= threshold : previous > threshold && current <= threshold;
}

/** Evaluate a single observed sample. Crosses are events in this poll; AND does not latch earlier events. */
export function evaluateAlert(alert: Alert, market: MarketData, time = now()) {
  if (!alert.enabled) return false;
  const clauses = alertClauses(alert), consistency = alertConsistencyIssue(clauses);
  if (consistency) { markUnavailable(alert, time, consistency); return false; }
  if (market.isDemo || market.source === 'demo') { markUnavailable(alert, time, '真实行情不可用，演示行情不触发提醒'); return false; }
  if (!marketRequestMatches(market,alert.symbol) || market.interval !== (alert.interval ?? '1h')) { markUnavailable(alert, time, '行情周期或交易对不匹配'); return false; }
  if(alert.source&&market.source!==alert.source){markUnavailable(alert,time,'行情来源与预警固定来源不匹配');return false;}
  let evidence:AlertTrigger['evidence'];
  if(market.market||market.quality||market.provenance){
    try{evidence=freezeAlertEvidence(market);}catch{markUnavailable(alert,time,'行情市场身份或来源证据不完整');return false;}
    const evidenceIssue=alertEvidenceMarketIssue(evidence,{symbol:alert.symbol,interval:alert.interval??'1h',source:market.source,checkedAt:time,capturedAt:market.updatedAt});
    if(evidenceIssue){markUnavailable(alert,time,evidenceIssue);return false;}
  }else if(alert.source){markUnavailable(alert,time,'固定来源预警需要完整公开市场身份和采样证据');return false;}
  const marketKey=evidence?alertMarketKey(evidence.market):undefined;
  if(alert.market&&(!evidence||alertMarketKey(alert.market)!==marketKey)){markUnavailable(alert,time,'行情完整市场身份与预警绑定不一致');return false;}
  if(alert.source&&evidence&&!alert.market)alert.market=structuredClone(evidence.market);
  const issue = liveSnapshotIssue({ capturedAt: market.updatedAt, interval: market.interval, candles: market.candles }, time);
  if (issue) { markUnavailable(alert, time, issue); return false; }
  // A captured forming candle cannot become closed just because the next poll is later.
  const observedAt = Math.min(time, market.updatedAt);
  if (!alert.conditionStates || alert.conditionStates.length !== clauses.length || alert.conditionStates.some((state, index) => state.condition !== clauses[index].condition)) resetAlertMonitoring(alert, time, '条件状态初始化');
  let allMatched = true, anyBaseline = false;
  const observations: AlertTrigger['conditions'] = [];
  for (let index = 0; index < clauses.length; index++) {
    const clause = clauses[index], state = alert.conditionStates![index], sample = readSample(clause, market, observedAt), previousChecked = state.lastCheckedAt;
    state.lastMatched = false;
    if (!sample) { gapState(state, time, clause.condition.startsWith('trendline_') && clause.trendline && !lineDomainContains(clause.trendline, market.quality?.ticker.exchangeTime ?? observedAt, 'infinite') ? '报价时刻不在图形有效区间内，不建立或沿用穿越基线' : clause.condition === 'change_above' ? '新鲜24小时统计不可用，不能使用K线样本涨幅代替' : clause.condition.startsWith('macd_')||clause.condition==='volume_breakout'||clause.condition.startsWith('rsi_')?'K线样本不足、缺失或数值无效':'新鲜交易所报价或图形投影不可用，不使用K线样本价代替'); allMatched = false; continue; }
    const sourceSwitch = state.source !== undefined && state.source !== market.source;
    const identitySwitch = state.marketKey !== undefined && state.marketKey !== marketKey;
    const skippedCandles = sample.candle && state.sampleTime !== null && sample.time > nextCandleTime(state.sampleTime, market.interval);
    const observationGap = !sample.candle && state.sampleTime !== null && sample.time - state.sampleTime > 90;
    const backwards = state.sampleTime !== null && sample.time < state.sampleTime;
    if (sourceSwitch || identitySwitch || skippedCandles || observationGap || backwards) {
      const reason = sourceSwitch ? '数据源切换' : identitySwitch?'完整市场身份变化':skippedCandles ? 'K线采样存在空档' : observationGap ? '行情观测存在空档' : '行情时间回退';
      state.lastGap = { from: previousChecked ?? time, to: null, reason }; state.monitoringGap = true;
    }
    if (state.baseline === null || state.monitoringGap || state.source === undefined || evidence&&!state.sampleEvidence) {
      state.baseline = sample.value; state.sampleTime = sample.time; state.source = market.source; state.marketKey=marketKey; state.monitoringGap = false; state.lastCheckedAt = time; state.lastError = '';
      if (state.lastGap?.to === null) state.lastGap.to = time;
      if (state.lastGap) alert.lastGap = { ...state.lastGap };
      state.sampleEvidence=evidence?{snapshot:evidence,checkedAt:time}:undefined;
      allMatched = false; anyBaseline = true; continue;
    }
    state.lastCheckedAt = time; state.lastError = '';
    if (sample.time === state.sampleTime) {
      if(sample.value!==state.baseline)gapState(state,time,'同一采样时刻的数值已修正');
      allMatched = false; continue;
    }
    state.lastMatched = matched(clause, state.baseline, sample.value); allMatched &&= state.lastMatched;
    if (state.lastMatched && state.sampleTime !== null) observations.push({ ...structuredClone(clause), previousValue: state.baseline, sampleValue: sample.value, previousSampleTime: state.sampleTime, sampleTime: sample.time, sampleKind: sample.candle ? 'candle' : 'quote', sampleBasis:sample.basis, ...(state.sampleEvidence?{previousEvidence:state.sampleEvidence}:{}), matched: true });
    state.baseline = sample.value; state.sampleTime = sample.time; state.source = market.source;
    state.sampleEvidence=evidence?{snapshot:evidence,checkedAt:time}:undefined;
  }
  const states = alert.conditionStates!;
  alert.baseline = states[0].baseline; alert.lastCheckedAt = time; alert.monitoringGap = states.some(state => state.monitoringGap);
  alert.lastError = states.filter(state => state.lastError).map(state => `条件${state.index + 1}：${state.lastError}`).join('；');
  if (alert.monitoringGap) {
    const currentGap = states.find(state => state.monitoringGap)?.lastGap;
    if (currentGap) alert.lastGap = { ...currentGap };
  } else if (alert.lastGap?.to === null) alert.lastGap.to = time;
  if (allMatched && !anyBaseline && !alert.monitoringGap) {
    alert.triggeredAt = time; alert.enabled = false; alert.updatedAt = time;
    alert.lastTrigger = { alertId: alert.id, revision: alert.revision ?? 0, title: alert.title, symbol: evidence?evidence.market.base+evidence.market.quote:alert.symbol, interval: alert.interval ?? '1h', source: market.source, checkedAt: time, capturedAt: market.updatedAt,
      ...(Number.isFinite(market.ticker.price) && market.ticker.price > 0 ? { marketPrice: market.ticker.price } : {}), ...(evidence?{evidence}:{}), conditions: observations };
    alert.revision = (alert.revision ?? 0) + 1;
    return true;
  }
  return false;
}

export function checkAlerts(store: Store, snapshot = getMarket, isStopped = () => false, budget?: BackgroundBudget) {
  return snapshot === getMarket ? Promise.resolve() : withResourceLease(() => checkAlertsInLease(store, snapshot, isStopped, budget));
}
async function checkAlertsInLease(store: Store, snapshot: typeof getMarket, isStopped: () => boolean, budget?: BackgroundBudget) {
  if (budget) {
    const active = afterBackgroundCursor(store.data.alerts.filter(alert => alert.enabled), backgroundCursors(store.path).alerts).slice(0, budget.maxAlerts ?? 1);
    const markets = new Map<string, MarketData | null>();
    for (const alert of active) {
      if (isStopped() || budget.shouldContinue?.() === false) break;
      advanceBackgroundCursor(store.path, 'alerts', alert.id);
      const key = `${alert.source??'auto'}:${alert.symbol}:${alert.interval ?? '1h'}`;
      if (!markets.has(key)) {
        try { markets.set(key, await snapshot(alert.symbol, alert.interval ?? '1h', 100,{source:alert.source})); }
        catch { markets.set(key, null); }
      }
      // A deadline stops the next alert, never abandons this completed sample.
      if (isStopped()) return;
      if (!store.data.alerts.includes(alert) || !alert.enabled) continue;
      const market = markets.get(key);
      if (!market) markUnavailable(alert, now(), '行情请求失败');
      else if (evaluateAlert(alert, market) && alert.lastTrigger) {
        const trigger = alert.lastTrigger;
        addNotification(store, { kind: 'alert', title: `预警触发：${alert.title || alert.symbol}`, body: `${alert.symbol} · ${trigger.interval}\n\n${describeAlert({ conditions: trigger.conditions })}\n\n本次检查全部条件满足，已暂停这条一次性预警。可展开消息查看实际采样值及触发依据。`, alertId: alert.id, alertTrigger: structuredClone(trigger) });
      }
      store.save();
      if (!market) throw new RuntimeError(503, 'background_market_unavailable', '预警行情暂不可用，已记录监测缺口。');
    }
    return;
  }
  const active = store.data.alerts.filter(alert => alert.enabled), requests = new Map(active.map(alert => [`${alert.source??'auto'}:${alert.symbol}:${alert.interval ?? '1h'}`, { source:alert.source,symbol: alert.symbol, interval: alert.interval ?? '1h' as const }]));
  const markets = new Map(await Promise.all([...requests].map(async ([key, input]) => {
    try { return [key, await snapshot(input.symbol, input.interval, 100,{source:input.source})] as const; } catch { return [key, null] as const; }
  })));
  if (isStopped()) return;
  for (const alert of active) {
    // A saved edit replaces the object; a sample requested for its old configuration is discarded.
    if (!store.data.alerts.includes(alert) || !alert.enabled) continue;
    const market = markets.get(`${alert.source??'auto'}:${alert.symbol}:${alert.interval ?? '1h'}`);
    if (!market) { markUnavailable(alert, now(), '行情请求失败'); continue; }
    if (evaluateAlert(alert, market) && alert.lastTrigger) {
      const trigger = alert.lastTrigger;
      addNotification(store, { kind: 'alert', title: `预警触发：${alert.title || alert.symbol}`, body: `${alert.symbol} · ${trigger.interval}\n\n${describeAlert({ conditions: trigger.conditions })}\n\n本次检查全部条件满足，已暂停这条一次性预警。可展开消息查看实际采样值及触发依据。`, alertId: alert.id, alertTrigger: structuredClone(trigger) });
    }
  }
  if (active.length) store.save();
}

export function startAlertMonitor(store: Store, snapshot = getMarket, intervalMs = 30000) {
  if (snapshot === getMarket) return () => {};
  for (const alert of store.data.alerts.filter(row => row.enabled)) resetAlertMonitoring(alert, now(), '应用重启');
  if (store.data.alerts.length) store.save();
  let busy = false, stopped = false;
  const poll = async () => {
    if (busy || stopped) return; busy = true;
    try {
      await checkAlerts(store, snapshot, () => stopped);
    } catch { process.stderr.write('预警检查未完成，请检查行情连接及工作区存储状态。\n'); }
    finally { busy = false; }
  };
  const timer = setInterval(() => void poll(), intervalMs); timer.unref(); void poll();
  return () => { stopped = true; clearInterval(timer); };
}
