import { z } from 'zod';

export const EXCHANGE_SNAPSHOT_FRESH_SECONDS = 300;
export function exchangeSnapshotTiming(updatedAt: number, evaluatedAt = Math.floor(Date.now() / 1000)) {
  const ageSeconds = Math.max(0, evaluatedAt - updatedAt);
  return { ageSeconds, stale: ageSeconds > EXCHANGE_SNAPSHOT_FRESH_SECONDS };
}

const revision = z.number().int().nonnegative().safe();
const timestamp = z.number().int().positive().max(8_640_000_000_000);
const amount = z.number().finite().nonnegative();
const asset = z.string().regex(/^[A-Z0-9]{1,30}$/);
const configSchema = z.object({
  exchange: z.literal('binance'), configured: z.boolean(), hasApiKey: z.boolean(), hasApiSecret: z.boolean(),
  label: z.string().max(80), lastSyncAt: timestamp.nullable(),
  lastStatus: z.enum(['never', 'success', 'error', 'rejected']), revision, connectionRevision: revision,
}).strict().refine(value => value.configured === (value.hasApiKey && value.hasApiSecret)
  && (value.lastStatus !== 'success' || value.configured && value.lastSyncAt !== null));
export type ExchangeConnection = z.infer<typeof configSchema>;

export function readExchangeConfig(value: unknown): ExchangeConnection {
  const result = configSchema.safeParse(value);
  if (!result.success) throw new Error('交易所连接响应不完整，请重新读取连接设置。');
  return result.data;
}

export type ExchangeConfigInput = {
  expectedRevision: number; apiKey?: string; apiSecret?: string; label?: string; clearCredentials?: boolean;
};
export function readExchangeSaved(value: unknown, previous: ExchangeConnection, input: ExchangeConfigInput): ExchangeConnection {
  const row = readExchangeConfig(value), hasKey = Boolean(input.apiKey?.trim()), hasSecret = Boolean(input.apiSecret?.trim());
  const cleared = input.clearCredentials === true, credentialsChanged = cleared || hasKey || hasSecret;
  const expectedKey = cleared ? false : hasKey || previous.hasApiKey;
  const expectedSecret = cleared ? false : hasSecret || previous.hasApiSecret;
  if (!Number.isSafeInteger(input.expectedRevision) || input.expectedRevision < 0 || input.expectedRevision >= Number.MAX_SAFE_INTEGER
    || input.expectedRevision !== previous.revision || hasKey !== hasSecret || cleared && (hasKey || hasSecret)
    || row.revision !== input.expectedRevision + 1 || row.connectionRevision !== previous.connectionRevision + Number(credentialsChanged)
    || row.label !== (cleared || input.label === undefined ? previous.label : input.label.trim())
    || row.hasApiKey !== expectedKey || row.hasApiSecret !== expectedSecret || row.configured !== (expectedKey && expectedSecret)
    || credentialsChanged && (row.lastStatus !== 'never' || row.lastSyncAt !== null))
    throw new Error('连接保存结果与本次操作不符，尚未确认是否保存。请保留草稿并重新打开连接设置核对。');
  return row;
}

const balanceSchema = z.object({
  asset, free: amount, locked: amount, total: amount.positive(),
  priceUsdt: amount.positive().nullable(), valueUsdt: amount.positive().nullable(),
}).refine(row => row.total === row.free + row.locked
  && (row.priceUsdt === null ? row.valueUsdt === null : row.valueUsdt === row.total * row.priceUsdt)
  && (row.asset !== 'USDT' || row.priceUsdt === 1));
const snapshotSchema = z.object({
  exchange: z.literal('binance'), updatedAt: timestamp, connectionRevision: revision,
  permissionVerified: z.literal(true), canTrade: z.literal(false), accountCanTrade: z.boolean(),
  balances: z.array(balanceSchema), estimatedTotalUsdt: amount, unpricedAssets: z.array(asset),
  accountType: z.string().optional(), permissions: z.record(z.string(), z.boolean()), warnings: z.array(z.string()),
}).refine(value => value.permissions.enableReading === true
  && value.permissions.enableSpotAndMarginTrading === false && value.permissions.enableWithdrawals === false
  && Object.entries(value.permissions).every(([key, enabled]) => key === 'enableReading' || !enabled)
  && new Set(value.balances.map(row => row.asset)).size === value.balances.length
  && value.estimatedTotalUsdt === value.balances.reduce((sum, row) => sum + (row.valueUsdt ?? 0), 0)
  && JSON.stringify([...value.unpricedAssets].sort()) === JSON.stringify(value.balances.filter(row => row.valueUsdt === null).map(row => row.asset).sort()));
export type ExchangeAccountSnapshot = z.infer<typeof snapshotSchema>;

export function readExchangeSnapshot(value: unknown, connection: ExchangeConnection): ExchangeAccountSnapshot {
  const result = snapshotSchema.safeParse(value);
  if (!result.success) throw new Error('资产同步响应不完整或只读权限、余额估值不一致，未展示资产。请重新同步。');
  if (!connection.configured || connection.lastStatus !== 'success'
    || connection.lastSyncAt !== result.data.updatedAt || connection.connectionRevision !== result.data.connectionRevision)
    throw new Error('账户连接或同步状态已变化，请重新同步。');
  return result.data;
}
