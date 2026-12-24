// One unit for every return on the news, radar and analysis pages: percent, so 5 means +5%.
// Thresholds, API payloads and stored observations use the same unit; nothing converts on the way to the screen.

/** Drops binary rounding noise: 0.1 to 0.105 is exactly 5%, so it must meet a 5% threshold. */
const tidy = (value: number) => Number(value.toPrecision(12));
export const percentOf = (from: number, to: number) => tidy(((to - from) / from) * 100);
/** Percentage points above BTC. Both sides must come from one venue, market type and window. */
export const excessOf = (own?: number, btc?: number) => own === undefined || btc === undefined ? undefined : tidy(own - btc);
export const signed = (value?: number, digits = 2) => {
  if (value === undefined || !Number.isFinite(value)) return '—';
  const shown = Number(value.toFixed(digits)) || 0;
  return `${shown > 0 ? '+' : ''}${shown.toFixed(digits)}%`;
};
/** A move that prints as 0.00% has no direction. */
export const toneOf = (percent?: number) => percent === undefined || Math.abs(percent) < 0.005 ? undefined : percent > 0 ? 'up' : 'down';
