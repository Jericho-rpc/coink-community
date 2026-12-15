// Numeric indicators can be signed and much smaller than a market's price tick.
// Display precision must never turn a finite nonzero observation into zero.
export function formatIndicator(value: unknown): string {
  if (typeof value !== 'number' || !Number.isFinite(value)) return '—';
  if (value === 0) return '0';
  const magnitude = Math.abs(value);
  if (magnitude < 0.000001 || magnitude >= 1e12) return value.toExponential(5);
  return value.toLocaleString('en-US', { maximumFractionDigits: Math.min(12, Math.max(2, 7 - Math.floor(Math.log10(magnitude)))) });
}
export function indicatorUnit(indicator: string, quote = '报价币'): string {
  return ['MACD', 'ATR', 'VWAP'].includes(indicator) ? quote : '指标值（无量纲）';
}
export function indicatorMinMove(values: number[]): number {
  const magnitudes = values.filter(value => Number.isFinite(value) && value !== 0).map(Math.abs);
  if (!magnitudes.length) return 0.0001;
  return Math.min(0.0001, 10 ** Math.max(-300, Math.floor(Math.log10(Math.min(...magnitudes))) - 3));
}
