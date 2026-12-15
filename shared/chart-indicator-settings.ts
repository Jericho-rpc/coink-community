export type MainIndicatorParameters = {
  ema: [number, number];
  ma: [number, number];
  bbi: [number, number, number, number];
  boll: { period: number; deviations: number };
};
export const DEFAULT_MAIN_PARAMETERS: MainIndicatorParameters = {
  ema: [20, 50], ma: [20, 50], bbi: [3, 6, 12, 24], boll: { period: 20, deviations: 2 },
};
const period = (value: unknown): value is number => typeof value === 'number' && Number.isInteger(value) && value >= 1 && value <= 500;
export function readMainParameters(value: unknown): MainIndicatorParameters | null {
  if (!value || typeof value !== 'object') return null;
  const v = value as MainIndicatorParameters;
  if (![v.ema, v.ma].every(items => Array.isArray(items) && items.length === 2 && items.every(period))
    || !Array.isArray(v.bbi) || v.bbi.length !== 4 || !v.bbi.every(period)
    || !period(v.boll?.period) || typeof v.boll.deviations !== 'number' || !Number.isFinite(v.boll.deviations)
    || v.boll.deviations < 0.1 || v.boll.deviations > 10) return null;
  return { ema: [...v.ema], ma: [...v.ma], bbi: [...v.bbi], boll: { ...v.boll } };
}
