import {z} from 'zod';
import type {ChartState} from './chart.ts';
import {savedChartMarket} from './chart-snapshot.ts';

const text=z.string().min(1),time=z.number().finite().positive(),point=z.object({time,price:time});
/** Preserve all source chart fields; validate the captured candle series without new prices. */
export const planChartEvidenceSchema=z.object({
  schema:z.literal(1),sessionId:z.string().uuid(),symbol:text,interval:z.enum(['1m','5m','15m','1h','4h','1d','1w','1M']),
  revision:z.number().int().positive(),runId:z.string().uuid(),snapshotId:text,
  snapshot:z.object({source:z.enum(['binance','okx','bybit','demo']),isDemo:z.boolean(),capturedAt:time,firstTime:time,lastTime:time,candleCount:z.number().int().positive()}).passthrough(),
  objects:z.array(z.object({id:text,type:z.enum(['horizontal','trend','rectangle','arrow','text','path']),points:z.array(point),label:z.string(),color:z.string(),evidenceIds:z.array(z.string()),originRunId:text,updatedRunId:text}).passthrough()),
  changes:z.array(z.object({action:z.enum(['create','update','remove']),id:text,label:z.string()})),notices:z.array(z.string()),
}).passthrough().refine(value=>Boolean(savedChartMarket(value as ChartState)),'计划原分析的冻结K线副本无效');
