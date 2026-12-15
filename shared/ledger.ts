import type { JournalEntry, Position } from './types.ts';

/** Reject populated fields that would otherwise be silently discarded on import. */
export function ledgerImportFieldIssue(kind: 'positions' | 'journal', row: Record<string, unknown>): string | null {
  const populated = (value: unknown) => value !== undefined && value !== null && (typeof value !== 'string' || Boolean(value.trim())) && (!Array.isArray(value) || value.length > 0);
  if (kind === 'positions' && populated(row.createdAt)) return '的 createdAt 不能作为实际开仓时间；持仓请使用 openedAt，未填写时开仓时间保持未知。';
  const fields = kind === 'positions' ? ['exit', 'closedAt', 'fees', 'exitFees', 'pnl', 'pnlPercent', 'tags'] : ['leverage', 'entryFees', 'remainingEntryFees', 'exitFees', 'openedAt'];
  const incompatible = fields.filter(field => populated(row[field]));
  if (!incompatible.length) return null;
  return kind === 'positions' ? `包含复盘字段 ${incompatible.join('、')}，不能作为当前持仓导入；已平仓交易请选择复盘导入，持仓开仓费用请填写 entryFees。`
    : `包含持仓或拆分费用字段 ${incompatible.join('、')}，不能静默忽略；复盘请使用 exit、总费用 fees 和实际平仓时间。`;
}

export function activeJournalEntries<T extends { settlement?: { reversedAt?: number } }>(entries: T[]): T[] {
  return entries.filter(entry => !entry.settlement?.reversedAt);
}
// Decimal subtraction avoids leaving a 0.19999999999999998 balance after 0.3 - 0.1.
export function decimalSubtract(left: number, right: number): number {
  const parts = (value: number) => {
    const [coefficient, exponent = '0'] = value.toString().toLowerCase().split('e'), [whole, fraction = ''] = coefficient.split('.');
    return { value: BigInt(whole + fraction), scale: fraction.length - Number(exponent) };
  };
  const a = parts(left), b = parts(right), scale = Math.max(a.scale, b.scale);
  return Number(`${a.value * 10n ** BigInt(scale - a.scale) - b.value * 10n ** BigInt(scale - b.scale)}e${-scale}`);
}
export function closePositionFigures(position: Position, quantity: number, exit: number, exitFees: number) {
  const feeBalance = position.remainingEntryFees ?? position.entryFees ?? 0;
  const entryFees = quantity === position.quantity ? feeBalance : feeBalance * (quantity / position.quantity);
  const remainingQuantity = decimalSubtract(position.quantity, quantity), remainingEntryFees = decimalSubtract(feeBalance, entryFees);
  const fees = entryFees + exitFees, grossPnl = (exit - position.entry) * quantity * (position.direction === 'short' ? -1 : 1);
  const pnl = grossPnl - fees, pnlPercent = pnl / (position.entry * quantity) * 100;
  return { entryFees, exitFees, fees, remainingQuantity, remainingEntryFees, grossPnl, pnl, pnlPercent };
}
export const hasPositionSettlements = (journal: JournalEntry[], positionId: string) =>
  activeJournalEntries(journal).some(entry => entry.settlement?.positionId === positionId);

// Reversed settlements still belong to the plan's audit history.
export const hasPlanTradeHistory = (positions: Pick<Position, 'planId'>[], journal: Pick<JournalEntry, 'settlement'>[], planId: string) =>
  positions.some(position => position.planId === planId) || journal.some(entry => entry.settlement?.planId === planId);
