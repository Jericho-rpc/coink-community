import { z } from 'zod';
import { marketSymbolSchema } from '../shared/market-symbol';
import { newsItemSchema, newsResponseShape, consistentNews } from '../shared/news-response';
import type { MultiTimeframeReport } from '../shared/research';
import { timeframeReportSchema } from '../shared/timeframe-report';

export type ResearchPreviewKind = 'multi-timeframe' | 'review' | 'news-signals';
const text = z.string().refine(value => Boolean(value.trim()));
const timestamp = z.number().int().positive().max(8640000000000);
const count = z.number().int().nonnegative().max(Number.MAX_SAFE_INTEGER);
const positive = z.number().positive();
const symbol = marketSymbolSchema;
// Allow rounding noise without hiding meaningful discrepancies in monetary totals.
function equalAmount(actual: number, expected: number, scale = Math.abs(expected)) {
  return [actual, expected, scale].every(Number.isFinite)
    && Math.abs(actual - expected) <= Math.max(1e-8, Number.EPSILON * 32 * Math.max(Math.abs(actual), Math.abs(expected), scale));
}
const journalSchema = z.object({
  id: text, symbol, direction: z.enum(['long', 'short']), entry: positive, exit: positive, quantity: positive,
  fees: z.number().nonnegative(), pnl: z.number(), pnlPercent: z.number(), createdAt: timestamp, updatedAt: timestamp,
  notes: z.string(), tags: z.array(z.string()), revision: count.optional(),
  settlement: z.object({ reversedAt: timestamp.optional() }).passthrough().optional(),
}).passthrough().refine(row => {
  const notional = row.entry * row.quantity, gross = (row.exit - row.entry) * row.quantity * (row.direction === 'short' ? -1 : 1);
  const pnl = gross - row.fees;
  return notional > 0 && Number.isFinite(notional) && Number.isFinite(row.exit * row.quantity)
    && equalAmount(row.pnl, pnl, Math.abs(gross) + row.fees) && equalAmount(row.pnlPercent, pnl / notional * 100)
    && row.settlement?.reversedAt === undefined;
});
const reviewSchema = z.object({
  from: timestamp, to: timestamp, days: count.min(1).max(3650), trades: count, wins: count, winRate: z.number().min(0).max(100).nullable(),
  netPnl: z.number(), fees: z.number().nonnegative(), groups: z.array(z.object({ symbol, trades: count.min(1), pnl: z.number() })),
  entries: z.array(journalSchema), discipline: z.array(z.object({ label: text, status: z.enum(['within', 'exceeded', 'unknown']), detail: text })),
  source: z.literal('manual-journal'), notice: text,
}).refine(data => {
  if (data.to - data.from !== data.days * 86400 || data.trades !== data.entries.length
    || data.wins !== data.entries.filter(row => row.pnl > 0).length
    || (data.trades ? data.winRate === null || !equalAmount(data.winRate, data.wins / data.trades * 100) : data.winRate !== null)
    || new Set(data.entries.map(row => row.id)).size !== data.entries.length
    || data.entries.some((row, i) => row.createdAt < data.from || row.createdAt > data.to || i > 0 && row.createdAt > data.entries[i - 1].createdAt)) return false;
  const pnl = data.entries.reduce((sum, row) => sum + row.pnl, 0), fees = data.entries.reduce((sum, row) => sum + row.fees, 0);
  const scale = data.entries.reduce((sum, row) => sum + Math.abs(row.pnl), 0);
  if (!equalAmount(data.netPnl, pnl, scale) || !equalAmount(data.fees, fees)) return false;
  const groups = new Map<string, { trades: number; pnl: number; scale: number }>();
  for (const row of data.entries) {
    const group = groups.get(row.symbol) ?? { trades: 0, pnl: 0, scale: 0 };
    group.trades++; group.pnl += row.pnl; group.scale += Math.abs(row.pnl); groups.set(row.symbol, group);
  }
  return data.groups.length === groups.size && new Set(data.groups.map(row => row.symbol)).size === groups.size
    && data.groups.every(row => { const group = groups.get(row.symbol); return group && row.trades === group.trades && equalAmount(row.pnl, group.pnl, group.scale); });
});

const newsSchema = z.object({
  ...newsResponseShape,
  items: z.array(newsItemSchema.extend({ signal: z.enum(['positive', 'negative', 'neutral']), method: z.literal('headline-keywords') })).max(100),
  counts: z.object({ positive: count, negative: count, neutral: count }), notice: text,
}).refine(data => consistentNews(data)
  && (['positive', 'negative', 'neutral'] as const).every(signal => data.counts[signal] === data.items.filter(row => row.signal === signal).length));

export type ReviewPreview = z.infer<typeof reviewSchema>;
export type NewsPreview = z.infer<typeof newsSchema>;
export type ResearchPreview = { kind: 'multi-timeframe'; data: MultiTimeframeReport }
  | { kind: 'review'; data: ReviewPreview } | { kind: 'news-signals'; data: NewsPreview };
export function readResearchPreview(value: unknown, expected: { kind: ResearchPreviewKind; symbol: string; days: number }): ResearchPreview {
  if (expected.kind === 'multi-timeframe') {
    const result = timeframeReportSchema.safeParse(value);
    if (!result.success || result.data.symbol !== expected.symbol) throw new Error('多周期资料不完整，或与所选交易对、周期结论不一致。请刷新资料。');
    return { kind: expected.kind, data: result.data };
  }
  if (expected.kind === 'review') {
    const result = reviewSchema.safeParse(value);
    if (!result.success || result.data.days !== expected.days) throw new Error('复盘资料不完整，或区间、笔数、盈亏统计与成交记录不一致。请刷新资料。');
    return { kind: expected.kind, data: result.data };
  }
  const result = newsSchema.safeParse(value);
  if (!result.success) throw new Error('资讯资料不完整，或分类计数与来源条目不一致。请刷新资料。');
  return { kind: expected.kind, data: result.data };
}
