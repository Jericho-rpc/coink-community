import type { MarketPriceScale } from './market-data.ts';
import { formatMarketPrice } from './price-format.ts';

export type NumericDisplayOptions = { peers?: readonly unknown[]; scale?: MarketPriceScale; digits?: number };
const formatters = new Map<string, Intl.NumberFormat>();
const numeric = (value: unknown): number | null => {
  if (typeof value !== 'number' && !(typeof value === 'string' && value.trim())) return null;
  const result = Number(value);
  return Number.isFinite(result) ? result : null;
};

function concise(value: number, digits: number, scale?: MarketPriceScale): string {
  const magnitude = Math.abs(value);
  const scientific = magnitude > 0 && (magnitude < 1e-8 || magnitude >= 1e15);
  const key = `${digits}:${scientific}`;
  let formatter = formatters.get(key);
  if (!formatter) {
    formatter = new Intl.NumberFormat('en-US', { maximumSignificantDigits: digits, notation: scientific ? 'scientific' : 'standard' });
    formatters.set(key, formatter);
  }
  const label = formatter.format(value);
  // Only pad exchange decimals. Never snap research coordinates to an order grid.
  return scientific ? label : formatMarketPrice(Number(label.replaceAll(',', '')), scale);
}

/** Presentation only. Callers must keep their original numbers for inputs and arithmetic. */
export function numericDisplay(value: unknown, options: NumericDisplayOptions = {}) {
  const number = numeric(value);
  if (number === null) return { text: '—', exact: '—', approximate: false, digits: 0 };
  const exact = formatMarketPrice(number, options.scale);
  let digits = Number.isFinite(options.digits) ? Math.min(17, Math.max(1, Math.trunc(options.digits!))) : 8;
  const peers = [number, ...(options.peers ?? []).map(numeric).filter((n): n is number => n !== null)];
  // Increase the whole comparison group's precision together until distinct stored
  // prices have distinct labels. 17 significant digits distinguish all doubles.
  for (; digits < 17; digits++) {
    const labels = new Map<string, number>();
    let collision = false;
    for (const peer of peers) {
      const label = concise(peer, digits, options.scale);
      if (labels.has(label) && labels.get(label) !== peer) { collision = true; break; }
      labels.set(label, peer);
    }
    if (!collision) break;
  }
  const text = concise(number, digits, options.scale);
  const approximate = Number(text.replaceAll(',', '')) !== number;
  return { text, exact, approximate, digits };
}
