import { z } from 'zod';

/** The spot chart's symbol is only a lookup key; no quote or multiplier conversion. */
export const derivativesSymbolSchema = z.string().trim().toUpperCase()
  .regex(/^[A-Z0-9]{1,24}(?:\/)?USDT$/, '合约观测仅支持 USDT 永续，不能将其他报价币静默转换为 USDT');
const iso = z.iso.datetime();
const fieldSource = z.object({ endpoint: z.url(), field: z.string(), timeField: z.string(), unitDescription: z.string() }).strict();
const observation = z.object({ value: z.number().finite(), unit: z.string(), observedAt: iso }).strict();
const fundingInterval = z.object({
  hours: z.number().finite().positive().max(24), observedAt: iso,
  timeBasis: z.enum(['exchange', 'received']), kind: z.enum(['exchange-config', 'schedule-difference']),
  fromAt: iso.nullable(), toAt: iso.nullable(), endpoints: z.array(z.url()).min(1), fields: z.array(z.string()).min(1), rule: z.string(),
}).strict();
export const derivativesSchema = z.object({
  symbol: z.string(), market: z.literal('USDT-linear-perpetual'), warnings: z.array(z.string()),
  venues: z.array(z.object({
    venue: z.enum(['okx', 'binance']), instrument: z.string(),
    fundingRate: observation.extend({ unit: z.literal('decimal-per-funding-period') }).nullable(),
    fundingRateBasis: z.enum(['upcoming-estimate', 'exchange-last-rate']),
    nextFundingAt: iso.nullable(), fundingInterval: fundingInterval.nullable(),
    openInterest: observation.extend({ value: z.number().finite().nonnegative() }).nullable(),
    openInterestBasis: z.enum(['coin', 'native-quantity']),
    markPrice: observation.extend({ value: z.number().finite().positive(), unit: z.literal('USDT') }).nullable(),
    sources: z.object({ fundingRate: fieldSource, nextFundingAt: fieldSource, openInterest: fieldSource, markPrice: fieldSource }).strict(),
    warnings: z.array(z.string()),
  }).strict()).min(1).max(2),
}).strict();
export type Derivatives = z.infer<typeof derivativesSchema>;
export type DerivativesVenue = Derivatives['venues'][number];
