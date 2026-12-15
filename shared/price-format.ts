import type { MarketPriceScale } from './market-data.ts';

// Keep distinct stored Number values distinct. Display strings never become
// order prices or inputs to arithmetic. Scientific notation keeps tiny labels readable.
const formatter = new Intl.NumberFormat('en-US', { maximumSignificantDigits: 21 });

/** Display the same price in charts, evidence and reports without changing its stored value. */
export function formatPrice(value: unknown): string {
  if (typeof value !== 'number' && !(typeof value === 'string' && value.trim() !== '')) return '—';
  const number = Number(value);
  if (!Number.isFinite(number)) return '—';
  return number !== 0 && (Math.abs(number) < 1e-12 || Math.abs(number) >= 1e21) ? String(number) : formatter.format(number);
}

function decimalPlaces(value: number): number {
  const [coefficient, exponent = '0'] = value.toString().toLowerCase().split('e');
  return Math.max(0, (coefficient.split('.')[1]?.length ?? 0) - Number(exponent));
}

/** Numeric cleanup for generated chart ticks only, never for quotes or research inputs. */
export function chartTickPrice(value: number, resolution: number): number {
  const precision = decimalPlaces(resolution);
  return precision > 100 || !Number.isFinite(value) ? value : Number(value.toFixed(precision));
}

/** Exchange precision supplies trailing zeros, never rounding of research coordinates. */
export function formatMarketPrice(value: unknown, scale?: MarketPriceScale): string {
  const label = formatPrice(value);
  if (!scale || scale.mode !== 'tick-size' || !Number.isFinite(scale.tickSize) || scale.tickSize <= 0
    || label === '—' || /e/i.test(label)) return label;
  const places = decimalPlaces(scale.tickSize);
  if (!places || places > 20) return label;
  const [whole, fraction = ''] = label.split('.');
  return whole + '.' + fraction.padEnd(places, '0');
}

/** Fallback grid inferred from quoted OHLC decimals, explicitly not an exchange tick. */
export function chartPricePrecision(values: Iterable<number>): number {
  let precision = 2;
  for (const value of values) {
    if (!Number.isFinite(value)) continue;
    precision = Math.max(precision, decimalPlaces(value));
  }
  return precision;
}

/** Chart-only resolution. All incoming values and drawing anchors stay unchanged. */
export function chartPriceFormat(values: Iterable<number>, scale?: MarketPriceScale) {
  const quotedValues = [...values];
  const known = scale?.mode === 'tick-size' && Number.isFinite(scale.tickSize) && scale.tickSize > 0;
  const precision = known ? decimalPlaces(scale.tickSize) : chartPricePrecision(quotedValues);
  const minMove = known ? scale.tickSize : Math.max(Number.MIN_VALUE, 10 ** -precision);
  const base = 1 / minMove;
  // Only auto-generated axis ticks need floating-tail cleanup. Quote, crosshair
  // and research-price labels keep the unrounded formatter and stored values.
  const tickLabel = (value: number) => formatMarketPrice(chartTickPrice(value,minMove), known ? scale : undefined);
  return { type: 'custom' as const, formatter: (value: number) => formatMarketPrice(value, known ? scale : undefined),
    tickmarksFormatter: (prices: number[]) => prices.map(tickLabel), minMove,
    ...(Number.isFinite(base) ? { base } : {}) };
}
