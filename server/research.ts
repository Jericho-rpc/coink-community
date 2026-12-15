import {marketSymbolSchema,marketRequestMatches} from '../shared/market-symbol.ts';
import type { Express } from 'express';
import { z } from 'zod';
import { numberInput } from '../shared/number-input.ts';
import type { Store } from './store.ts';
import { getMarket, serverMarketDisabled } from './market.ts';
import { getNews } from './news.ts';
import { readNewsResponse } from '../shared/news-response.ts';
import { computeIndicators } from '../shared/indicators.ts';
import { intervalSeconds, analysisSnapshotIssue } from '../shared/market-time.ts';
import { observeMarket } from '../shared/market-observation.ts';
import { closedContinuousBars } from './market-geometry.ts';
import type { Interval, MarketData } from '../shared/types.ts';
import type { MultiTimeframeReport, ResearchTimeframeRow } from '../shared/research.ts';
import { attachSavedReportRoutes } from './research-routes.ts';
import type { draftResearchWithModel } from './model.ts';
import { RuntimeError } from './runtime-error.ts';
import { activeJournalEntries } from '../shared/ledger.ts';
import type { ResearchMemoryContext } from '../shared/memory.ts';
import { reportMemoryOptionsSchema, publicReportMemory } from '../shared/report-memory.ts';
import { captureReportMemory, requireReportScope } from './report-memory.ts';
import {floorCandleTime} from '../shared/market-intervals.ts';
import {RESEARCH_TIMEFRAMES,timeframeCaptureWindow,assessTimeframeAlignment,compareTimeframes} from '../shared/timeframe-alignment.ts';

export function timeframeRow(market: MarketData, symbol: string, interval: Interval, capturedNow: number,asOf=market.updatedAt): ResearchTimeframeRow {
  if (!marketRequestMatches(market,symbol) || market.interval !== interval || market.market&&market.market.exchange!==market.source) throw new Error('行情品种、市场身份或周期与报告不一致。');
  if (!['binance', 'okx', 'bybit', 'demo'].includes(market.source) || market.isDemo !== (market.source === 'demo')) throw new Error('行情来源标记不一致。');
  if(market.quality&&['stale','unavailable'].includes(market.quality.status))throw new Error('本周期行情已陈旧或不可用，不用旧样本判断当前周期方向。');
  const issue = analysisSnapshotIssue({ capturedAt: market.updatedAt, interval, candles: market.candles }, capturedNow);
  if (issue) throw new Error(issue);
  if (market.candles.some((c, i) => ![c.open, c.high, c.low, c.close, c.volume].every(Number.isFinite)
    || c.low <= 0 || c.volume < 0 || c.high < Math.max(c.open, c.close) || c.low > Math.min(c.open, c.close)
    || i > 0 && c.time <= market.candles[i - 1].time)) throw new Error('K线数据格式无效。');
  if(!Number.isSafeInteger(asOf)||asOf<=0||asOf>market.updatedAt||asOf>capturedNow)throw new Error('共同观察时间超出本周期采集范围。');
  const bars = closedContinuousBars({...market,updatedAt:asOf}), last = bars.at(-1), step = intervalSeconds[interval];
  if (bars.length < 50) throw new Error('最近连续已收盘K线不足50根，无法计算EMA50。');
  if (!last || last.time + step !== floorCandleTime(asOf,interval)) throw new Error('共同观察点之前的最近已收盘K线缺失，暂不判断本周期方向。');
  // Compare one closed-bar sample, never a live ticker with indicators from another instant.
  const { ema20, ema50, rsi } = computeIndicators(bars), price = last.close;
  if (ema20===null||ema50===null||rsi===null||![price, ema20, ema50, rsi].every(Number.isFinite) || price <= 0 || ema20 <= 0 || ema50 <= 0 || rsi < 0 || rsi > 100) throw new Error('指标计算结果无效。');
  const trend = price > ema20 && ema20 > ema50 ? 'bullish' : price < ema20 && ema20 < ema50 ? 'bearish' : 'mixed';
  return { interval, status: 'available', price, ema20, ema50, rsi, trend, source: market.source, isDemo: market.isDemo,
    updatedAt: market.updatedAt, asOf, closedAt: last.time + step, sampleBars: bars.length, warning: market.warning, observation:observeMarket(market),
    sample:{firstOpenAt:bars[0].time,lastOpenAt:last.time,bars:bars.length,excludedBars:market.candles.length-bars.length} };
}

export async function collectMultiTimeframe(symbol: string, marketSnapshot:typeof getMarket=getMarket) {
    if (marketSnapshot === getMarket) throw serverMarketDisabled();
    const intervals = RESEARCH_TIMEFRAMES;
    const snapshots = await Promise.allSettled(intervals.map(interval => marketSnapshot(symbol, interval)));
    const createdAt = Math.floor(Date.now() / 1000);
    const window=timeframeCaptureWindow(snapshots.map(result=>result.status==='fulfilled'?result.value.updatedAt:undefined),createdAt);
    const rows: ResearchTimeframeRow[] = snapshots.map((result, i) => {
      const interval = intervals[i];
      if (result.status === 'rejected') return { interval, status: 'unavailable', error: '本周期行情获取失败，请刷新重试。' };
      try { return timeframeRow(result.value, symbol, interval, createdAt,window.commonAt??result.value.updatedAt); }
      catch (error) { let observation;try { if(marketRequestMatches(result.value,symbol)&&result.value.interval===interval&&(!result.value.market||result.value.market.exchange===result.value.source))observation=observeMarket(result.value); } catch {} return { interval, status: 'unavailable', error: error instanceof Error ? error.message : '本周期行情不可用。', ...(Number.isSafeInteger(result.value.updatedAt)&&result.value.updatedAt>0?{updatedAt:result.value.updatedAt}:{}), ...(observation?{observation}:{}) }; }
    });
    const alignment=assessTimeframeAlignment(rows,createdAt);
    const report: MultiTimeframeReport = { symbol, rows,alignment,...compareTimeframes(rows,alignment),
      method: '共同观察点取实际采集中最早时刻，采集跨度最多30秒；超出范围只保留各周期独立结果。指标仅用各自截至时点之前连续已收盘样本，EMA20/50比较为规则观察；各周期自然收盘时间不同，一致性不代表同步共振或方向概率。', createdAt };
    return report;
}

/** Independent transparent reports, rather than claims about private HaoLo services. */
export function attachResearchRoutes(app: Express, store: Store, deps: { market?: typeof getMarket; news?: typeof getNews; model?: typeof draftResearchWithModel } = {}) {
  const marketSnapshot = deps.market ?? getMarket, newsSnapshot = deps.news ?? getNews;
  const multiTimeframe=(symbol:string)=>collectMultiTimeframe(symbol,marketSnapshot);
  function review(days: number, memory: ResearchMemoryContext) {
    requireReportScope('review', { ...publicReportMemory(), personalDataMode: memory.selection.personalDataMode ?? 'include' });
    const to = Math.floor(Date.now() / 1000), from = to - days * 86400;
    const entries = activeJournalEntries(store.data.journal).filter(row => row.createdAt >= from && row.createdAt <= to).sort((a, b) => b.createdAt - a.createdAt);
    const net = entries.reduce((sum, row) => sum + row.pnl, 0), wins = entries.filter(row => row.pnl > 0).length;
    const fees = entries.reduce((sum, row) => sum + row.fees, 0);
    const groups = [...new Set(entries.map(row => row.symbol))].map(symbol => ({ symbol, trades: entries.filter(row => row.symbol === symbol).length, pnl: entries.filter(row => row.symbol === symbol).reduce((sum, row) => sum + row.pnl, 0) }));
    if (![net, fees, ...groups.map(row => row.pnl)].every(Number.isFinite)) throw new RuntimeError(422, 'review_amount_invalid', '复盘金额超出可计算范围，请先检查交易记录。');
    const preferences = memory?.preferencesConfirmed ? memory.preferences : undefined;
    const discipline = [{ label: '持仓数量上限', status: preferences ? store.data.positions.length <= preferences.maxOpenPositions ? 'within' : 'exceeded' : 'unknown', detail: preferences ? `当前手动台账 ${store.data.positions.length} 条；已确认偏好上限 ${preferences.maxOpenPositions} 条。此项不能推断历史持仓数量。` : '尚未保存个人偏好。' }, { label: '交易规则遵守情况', status: 'unknown', detail: '已记录的成交时间和关联计划可供核对，但缺少完整盘中行为证据，不能仅凭盈亏判定纪律。' }];
    return { from, to, days, trades: entries.length, wins, winRate: entries.length ? wins / entries.length * 100 : null, netPnl: net, fees, groups, entries, discipline, source: 'manual-journal', notice: '按有效复盘记录汇总，已撤销平仓不计入；分批平仓每批为一条记录，胜率是记录胜率。时间取交易时间，不能当作完整交易所业绩。' };
  }
  async function newsSignals() {
    const news = readNewsResponse(await newsSnapshot());
    const positive = /\b(rall(?:y|ies)|surge|gain|approval|inflow|bullish|record high|adoption)\b|上涨|流入|获批|新高/i;
    const negative = /\b(crash|drop|hack|outflow|bearish|lawsuit|liquidation|plunge)\b|下跌|流出|被盗|清算/i;
    const items = news.items.map(item => {
      const text = `${item.title} ${item.description}`, up = positive.test(text), down = negative.test(text);
      return { ...item, signal: up === down ? 'neutral' : up ? 'positive' : 'negative', method: 'headline-keywords' };
    });
    return { ...news, items, counts: { positive: items.filter(row => row.signal === 'positive').length, negative: items.filter(row => row.signal === 'negative').length, neutral: items.filter(row => row.signal === 'neutral').length }, notice: '以下计数为标题及摘要关键词分类；点击“生成 AI 报告”可另行生成有来源引用的中文研判。' };
  }
  app.get('/api/research/multi-timeframe', async (req, res) => res.json(await multiTimeframe(marketSymbolSchema.parse(req.query.symbol ?? 'BTCUSDT'))));
  app.get('/api/research/review', (req, res) => {
    const mode = z.enum(['include', 'exclude-all']).default('exclude-all').parse(req.query.personalDataMode);
    const scope = captureReportMemory({ kind: 'review', symbol: '', focus: '', options: { ...publicReportMemory(), personalDataMode: mode }, automatic: true }, app.locals.researchMemory);
    res.json(review(numberInput(z.number().int().min(1).max(3650)).default(7).parse(req.query.days), scope.context.memory));
  });
  app.post('/api/research/memory-preview', (req, res) => {
    const body = z.object({ kind: z.enum(['multi-timeframe', 'review', 'news-signals', 'market-observation']), symbol: marketSymbolSchema.default('BTCUSDT'), focus: z.string().trim().max(8000).default(''), memoryOptions: reportMemoryOptionsSchema }).strict().parse(req.body);
    const scope = captureReportMemory({ ...body, symbol: ['multi-timeframe','market-observation'].includes(body.kind) ? body.symbol : '', options: body.memoryOptions, automatic: true }, app.locals.researchMemory);
    res.json({ context: scope.context });
  });
  app.get('/api/research/news-signals', async (_req, res) => res.json(await newsSignals()));
  attachSavedReportRoutes(app, store, { multiTimeframe, review, newsSignals, model: deps.model });
}
export type ReviewSnapshot = { from: number; to: number; days: number; trades: number; wins: number; winRate: number | null; netPnl: number; fees: number; groups: { symbol: string; trades: number; pnl: number }[]; entries: Store['data']['journal']; discipline: { label: string; status: string; detail: string }[]; source: string; notice: string };
