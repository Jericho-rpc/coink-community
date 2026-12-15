import { LEGACY_PRODUCT_NAME } from '../shared/legacy-coink';
import { z } from 'zod';
import type { PersonalStrategy, StrategyEvent } from '../shared/runtime';
import { STRATEGY_RULE_COUNT, type PendingStrategyCreation } from '../shared/strategy-material';
import { strategyRuleSchema, strategySpecSchema } from '../shared/strategy-rule-schema';
import { STRATEGY_TEMPLATES } from '../shared/strategy-templates';
import { candleDistance, isCandleTimeAligned, nextCandleTime, shiftCandleTime } from '../shared/market-intervals';
import { strategyEventSchema, strategyMonitorSchema } from '../shared/strategy-signal';
import {strategyMaterialReviewSchema,strategyReviewMatches} from '../shared/strategy-review';

const text = z.string().refine(value => Boolean(value.trim())), id = text.max(200);
const time = z.number().int().positive().max(8640000000000), revision = z.number().int().positive().max(Number.MAX_SAFE_INTEGER - 1);
const interval = z.enum(['1m', '5m', '15m', '1h', '4h', '1d', '1w', '1M']), source = z.enum(['binance', 'okx', 'bybit', 'demo']);
const specSchema = strategySpecSchema.extend({ entryRules: z.array(strategyRuleSchema).max(STRATEGY_RULE_COUNT) });
const sourceSchema = z.object({ id, kind: z.enum(['text', 'url', 'attachment']), name: text, text: z.string(), url: z.string().url().refine(value => ['http:', 'https:'].includes(new URL(value).protocol)).optional(), status: z.enum(['ready', 'error']), warning: z.string().optional(), hash: text });
const tradeSchema = z.object({ entryTime: time, exitTime: time, entry: z.number().positive(), exit: z.number().positive(), direction: z.enum(['long', 'short']), reason: text, bars: z.number().int().positive(), grossReturnPercent: z.number(), netReturnPercent: z.number(), equity: z.number().nonnegative() });
const simulationSchema = z.object({ id, revision, specHash: text, candleHash: text, createdAt: time, source, isDemo: z.boolean(), symbol: text, interval,
  candleCount: z.number().int().min(100).max(1000), period: z.object({ from: time, to: time }), feeBps: z.number().min(0).max(500), initialBalance: z.number().positive(), finalBalance: z.number().nonnegative(), returnPercent: z.number(), maxDrawdownPercent: z.number().min(0).max(100), winRate: z.number().min(0).max(100), tradeCount: z.number().int().nonnegative(), trades: z.array(tradeSchema).max(1000), equity: z.array(z.object({ time, value: z.number().nonnegative() })).max(1000), assumptions: z.array(z.string()) });
const unique = (rows: { id: string }[]) => new Set(rows.map(row => row.id)).size === rows.length;
const same = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b);
const near = (a: number, b: number) => Math.abs(a - b) <= 1e-7 * Math.max(1, Math.abs(a), Math.abs(b));
export const personalStrategySchema = z.object({ id, name: text.max(120), symbol: text, interval, status: z.enum(['draft', 'active', 'paused']), revision, version: revision.optional(), sources: z.array(sourceSchema), spec: specSchema, simulation: simulationSchema.nullable(), createdAt: time, updatedAt: time, confirmedAt: time.nullable(), lastCheckAt: time.nullable(), lastCandle: time.nullable(), lastSource: source.nullable(), lastMatched: z.boolean(), lastError: z.string().nullable(), modelWarning: z.string().optional(), materialReview:strategyMaterialReviewSchema.optional(), monitorState: strategyMonitorSchema.optional() }).refine(strategy => {
  if (!unique(strategy.sources) || strategy.updatedAt < strategy.createdAt || (strategy.version ?? strategy.revision) < strategy.revision) return false;
  if(strategy.materialReview&&(strategy.materialReview.revision>strategy.revision||!strategyReviewMatches(strategy)))return false;
  if (strategy.status !== 'draft' && (!strategy.confirmedAt || !strategy.simulation || !strategy.spec.entryRules.length || strategy.spec.questions.length)) return false;
  const simulation = strategy.simulation; if (!simulation) return true;
  if (simulation.revision !== strategy.revision || simulation.symbol !== strategy.symbol || simulation.interval !== strategy.interval || simulation.isDemo !== (simulation.source === 'demo')
    || simulation.tradeCount !== simulation.trades.length || simulation.period.to < simulation.period.from
    || candleDistance(simulation.period.from, simulation.period.to, strategy.interval) !== simulation.candleCount - 1
    || !near(simulation.returnPercent, (simulation.finalBalance / simulation.initialBalance - 1) * 100)
    || !near(simulation.winRate, simulation.trades.length ? simulation.trades.filter(trade => trade.netReturnPercent > 0).length / simulation.trades.length * 100 : 0)) return false;
  let balance = simulation.initialBalance, previousExit = 0;
  for (const trade of simulation.trades) {
    const gross = (strategy.spec.direction === 'long' ? 1 : -1) * (trade.exit / trade.entry - 1), net = gross - simulation.feeBps / 10000 * (1 + trade.exit / trade.entry);
    if (trade.direction !== strategy.spec.direction || trade.entryTime <= previousExit || trade.entryTime < nextCandleTime(simulation.period.from, strategy.interval) || trade.exitTime < trade.entryTime || trade.exitTime > simulation.period.to
      || !isCandleTimeAligned(trade.entryTime, strategy.interval) || !isCandleTimeAligned(trade.exitTime, strategy.interval)
      || trade.bars !== candleDistance(trade.entryTime, trade.exitTime, strategy.interval) + 1
      || !near(trade.grossReturnPercent, gross * 100) || !near(trade.netReturnPercent, net * 100) || !near(trade.equity, Math.max(0, balance * (1 + net)))) return false;
    balance = trade.equity; previousExit = trade.exitTime;
  }
  if (!near(balance, simulation.finalBalance) || simulation.equity.length !== simulation.candleCount - 1) return false;
  let peak = simulation.initialBalance, drawdown = 0;
  for (const [index, point] of simulation.equity.entries()) {
    if (point.time !== shiftCandleTime(simulation.period.from, strategy.interval, index + 1)) return false;
    peak = Math.max(peak, point.value); drawdown = Math.max(drawdown, (peak - point.value) / peak * 100);
  }
  return near(drawdown, simulation.maxDrawdownPercent) && near(simulation.equity.at(-1)!.value, simulation.finalBalance);
});
const eventSchema = strategyEventSchema;
const responseError = () => new Error('策略响应不完整或与原请求不一致，原请求和草稿已保留，请重新核对。');
export function readStrategyList(value: unknown): { strategies: PersonalStrategy[]; runtime: { running: boolean; notice?: string } } {
  const parsed = z.object({ strategies: z.array(personalStrategySchema), runtime: z.object({ running: z.boolean(), notice: z.string().optional() }) }).safeParse(value);
  if (!parsed.success || !unique(parsed.data.strategies)) throw new Error('策略列表响应不完整，请重新读取；尚未确认列表为空。');
  return parsed.data;
}
export function readStrategyEvents(value: unknown, strategyId: string): { events: StrategyEvent[] } {
  const parsed = z.object({ events: z.array(eventSchema) }).safeParse(value);
  if (!parsed.success || !unique(parsed.data.events) || parsed.data.events.some(event => event.strategyId !== strategyId || event.kind === 'signal' && (!event.candleTime || !event.checks?.length || event.checks.some(check => !check.matched)))) throw new Error('策略事件与所选策略不一致或响应不完整，请重新读取。');
  return parsed.data;
}
function createdStrategy(strategy: PersonalStrategy, request: PendingStrategyCreation) {
  if (strategy.id !== request.requestId) throw responseError();
  if (strategy.revision !== 1) return;
  const template = request.kind === 'template' ? STRATEGY_TEMPLATES.find(row => row.id === request.input.templateId) : undefined;
  if (strategy.name !== (request.input.name?.trim() ?? template?.name) || strategy.symbol !== request.input.symbol.trim().toUpperCase().replace(/[-/]/g, '') || strategy.interval !== request.input.interval) throw responseError();
  if (request.kind === 'template' && (!template || !same(strategy.spec, strategySpecSchema.parse(template.spec)))) throw responseError();
  if (request.kind === 'material') {
    const clean = (value: string) => value.replace(/\u0000/g, '').trim();
    const text = clean(request.input.text ?? ''), attachments = request.input.attachments ?? [];
    if (text && !strategy.sources.some(row => row.kind === 'text' && row.text === text)
      || strategy.sources.filter(row => row.kind === 'attachment').length !== attachments.length
      || attachments.some((item, index) => { const saved = strategy.sources.filter(row => row.kind === 'attachment')[index]; return saved.name !== item.name || saved.text !== item.text.trim(); })) throw responseError();
  }
}
export function readStrategyCreated(value: unknown, request: PendingStrategyCreation): { strategy: PersonalStrategy; replayed: boolean } {
  const parsed = z.object({ strategy: personalStrategySchema, replayed: z.boolean() }).safeParse(value);
  if (!parsed.success) throw responseError();
  createdStrategy(parsed.data.strategy, request);
  if (!parsed.data.replayed && (parsed.data.strategy.revision !== 1 || (parsed.data.strategy.version ?? 1) !== 1 || parsed.data.strategy.status !== 'draft' || parsed.data.strategy.simulation !== null)) throw responseError();
  return parsed.data;
}
export function readStrategyCreationStatus(value: unknown, original: PendingStrategyCreation) {
  const parsed = z.object({ request: z.object({ id, kind: z.enum(['material', 'template']), status: z.enum(['running', 'completed', 'failed', 'interrupted', 'deleted']), error: z.string().optional() }), strategy: personalStrategySchema.nullable() }).safeParse(value);
  if (!parsed.success || parsed.data.request.id !== original.requestId || parsed.data.request.kind !== original.kind || (parsed.data.request.status === 'completed') !== (parsed.data.strategy !== null)) throw responseError();
  if (parsed.data.strategy) createdStrategy(parsed.data.strategy, original);
  return parsed.data;
}
const version = (strategy: PersonalStrategy) => strategy.version ?? strategy.revision;
export function readStrategyMutation(value: unknown, original: PersonalStrategy, action: string, body: Record<string, unknown> = {}): { strategy: PersonalStrategy } {
  const parsed = z.object({ strategy: personalStrategySchema }).safeParse(value); if (!parsed.success) throw responseError();
  const strategy = parsed.data.strategy, edited = action === 'edit' || action === 'understand';
  if (strategy.id !== original.id || version(strategy) !== version(original) + (action === 'check' ? 0 : 1) || strategy.revision !== original.revision + (edited ? 1 : 0)
    || strategy.createdAt !== original.createdAt || !same(strategy.sources, original.sources)) throw responseError();
  if (action === 'edit') {
    if (strategy.name !== (typeof body.name === 'string' ? body.name.trim() : original.name) || strategy.symbol !== (body.symbol ?? original.symbol) || strategy.interval !== (body.interval ?? original.interval)
      || !same(strategy.spec, body.spec ? specSchema.parse(body.spec) : original.spec)) throw responseError();
  } else if (strategy.name !== original.name || strategy.symbol !== original.symbol || strategy.interval !== original.interval || action !== 'understand' && !same(strategy.spec, original.spec)) throw responseError();
  if (edited && (strategy.status !== 'draft' || strategy.simulation !== null || strategy.confirmedAt !== null || strategy.lastCandle !== null || strategy.lastSource !== null || strategy.lastMatched || strategy.lastError !== null)) throw responseError();
  if (!edited && (strategy.status !== ({ confirm: 'active', pause: 'paused', resume: 'active', simulate: 'draft', check: 'active' } as Record<string, string>)[action]
    || action !== 'confirm' && strategy.confirmedAt !== original.confirmedAt || action === 'confirm' && !strategy.confirmedAt
    || action !== 'simulate' && !same(strategy.simulation, original.simulation))) throw responseError();
  if (action === 'simulate') {
    const response = z.object({ simulation: simulationSchema }).safeParse(value);
    if (!strategy.simulation || !response.success || !same(strategy.simulation, response.data.simulation)) throw responseError();
  }
  if (action === 'check') readStrategyEvents(value, original.id);
  return parsed.data;
}
export function readStrategyExport(value: unknown, strategyId: string) {
  const parsed = z.object({ product: z.enum(['Coink', LEGACY_PRODUCT_NAME]), exportedAt: time, strategy: personalStrategySchema, events: z.array(eventSchema) }).safeParse(value);
  if (!parsed.success || parsed.data.strategy.id !== strategyId) throw responseError(); readStrategyEvents(parsed.data, strategyId); return parsed.data;
}
export function readStrategyDeleted(value: unknown) {
  if (!z.object({ ok: z.literal(true) }).safeParse(value).success) throw responseError();
}
