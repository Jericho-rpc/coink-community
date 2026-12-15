const fixedFormatters = new Map<number, Intl.NumberFormat>();
const smallNumber = new Intl.NumberFormat('en-US', { maximumSignificantDigits: 6 });
const tinyNumber = new Intl.NumberFormat('en-US', { notation: 'scientific', maximumSignificantDigits: 6 });

/** Display amounts without turning a nonzero balance, fee or loss into zero. */
export function formatAmount(value: unknown, digits = 2): string {
  if (typeof value !== 'number' && !(typeof value === 'string' && value.trim() !== '')) return '—';
  const number = Number(value);
  if (!Number.isFinite(number)) return '—';
  const precision = Number.isFinite(digits) ? Math.min(20, Math.max(0, Math.trunc(digits))) : 2;
  const magnitude = Math.abs(number);
  if (magnitude > 0 && magnitude < 10 ** -precision) {
    return (magnitude < 1e-8 ? tinyNumber : smallNumber).format(number);
  }
  let formatter = fixedFormatters.get(precision);
  if (!formatter) {
    formatter = new Intl.NumberFormat('en-US', { minimumFractionDigits: precision, maximumFractionDigits: precision });
    fixedFormatters.set(precision, formatter);
  }
  return formatter.format(number === 0 ? 0 : number);
}
