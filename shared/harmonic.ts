import type { HarmonicFamily, HarmonicRatio } from './chart.ts';

type Limit = Omit<HarmonicRatio, 'name' | 'value'>;
const near = (target: number, tolerance = 0.05): Limit => ({ minimum: target * (1 - tolerance), maximum: target * (1 + tolerance) });
export const harmonicNames: Record<HarmonicFamily, string> = { gartley: 'Gartley', bat: 'Bat', butterfly: 'Butterfly', crab: 'Crab', 'deep-crab': 'Deep Crab', 'alternate-bat': 'Alternate Bat', cypher: 'Cypher', abcd: 'AB=CD', 'alternate-abcd': '扩展AB=CD', shark: 'Shark', '5-0': '5-0', 'three-drives': '三驱动' };
// Independent numeric rules. Sources describe several variants; these explicit
// local ranges define this scanner, rather than claiming universal PRZ rules.
type HarmonicRule = { ab: Limit; bc?: Limit; cd?: Limit; ad?: Limit; equal?: Limit; xc?: Limit; dc?: Limit; extension: boolean; cBeyondA?: boolean };
export const harmonicRules: Record<Exclude<HarmonicFamily, 'abcd' | 'alternate-abcd' | 'shark' | '5-0' | 'three-drives'>, HarmonicRule> = {
  gartley: { ab: near(0.618), bc: { minimum: 0.382, maximum: 0.886 }, cd: { minimum: 1.27, maximum: 1.618 }, ad: near(0.786), equal: near(1, 0.1), extension: false },
  bat: { ab: { minimum: 0.382, maximum: 0.618, maximumExclusive: true }, bc: { minimum: 0.382, maximum: 0.886 }, cd: { minimum: 1.618, maximum: 2.618 }, ad: near(0.886), equal: { minimum: 1 }, extension: false },
  butterfly: { ab: near(0.786), bc: { minimum: 0.382, maximum: 0.886 }, cd: { minimum: 1.618, maximum: 2.618 }, ad: near(1.27), equal: { minimum: 1, maximum: 1.618 }, extension: true },
  crab: { ab: { minimum: 0.382, maximum: 0.618 }, bc: { minimum: 0.382, maximum: 0.886 }, cd: { minimum: 2.618, maximum: 3.618 }, ad: near(1.618), equal: { minimum: 1 }, extension: true },
  'deep-crab': { ab: near(0.886), bc: { minimum: 0.382, maximum: 0.886 }, cd: { minimum: 2.24, maximum: 3.618 }, ad: near(1.618), equal: { minimum: 1 }, extension: true },
  // Carney's source specifies B <= .382, BC projection 2–3.618, XA 1.13,
  // and an extended AB=CD. 1.618 AB=CD is usual, not a mandatory equality.
  'alternate-bat': { ab: { minimum: 0, maximum: 0.382 }, bc: { minimum: 0.382, maximum: 0.886 }, cd: { minimum: 2, maximum: 3.618 }, ad: near(1.13), equal: { minimum: 1 }, extension: true },
  // TradingView's drawing-tool definition permits XC/XA 1.13–1.414.
  // C exceeds A; D retraces XC, so the other families' BC/AD rules do not apply.
  cypher: { ab: { minimum: 0.382, maximum: 0.618 }, xc: { minimum: 1.13, maximum: 1.414 }, dc: near(0.786), extension: false, cBeyondA: true },
};
export const harmonicRatioMatches = (value: number, limit: Limit) => Number.isFinite(value) && value >= limit.minimum - 1e-10
  && (limit.maximum === undefined || (limit.maximumExclusive ? value < limit.maximum : value <= limit.maximum + 1e-10));
