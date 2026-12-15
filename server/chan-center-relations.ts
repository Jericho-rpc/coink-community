import type { ChanCenterEvolution, ChanCenterRelationStep, ChanCenterUnit, ChanCenterZRange } from '../shared/chart.ts';
import type { ChanCenter } from './chan-centers.ts';
import { chanUnitHigh as high, chanUnitLow as low } from '../shared/chan-range.ts';

type Frame = { observedAt: number; range: ChanCenterZRange; first: ChanCenterUnit; low: ChanCenterUnit; high: ChanCenterUnit };

function frames(events: ChanCenterEvolution[]): Frame[] {
  const result: Frame[] = [];
  let first: ChanCenterUnit | undefined, minimum: ChanCenterUnit | undefined, maximum: ChanCenterUnit | undefined;
  for (const event of events) {
    if (event.kind === 'extension-stopped') continue;
    // Formed: A, B, C. Extended: reverse connector, then admitted Z.
    const waves = event.kind === 'formed' ? [event.basis[0], event.basis[2]] : [event.basis[1]];
    for (const wave of waves) {
      first ??= wave;
      if (!minimum || low(wave) < low(minimum)) minimum = wave;
      if (!maximum || high(wave) > high(maximum)) maximum = wave;
    }
    result.push({ observedAt: event.observedAt, range: { ...event.zWaves }, first: first!, low: minimum!, high: maximum! });
  }
  return result;
}

/** Lesson 20's numeric relation, on the actual structural input level only.
 * Merge dependency times so later admitted Z waves cannot alter earlier steps.
 * This does not synthesize a completed higher-level movement or center. */
export function compareChanCenters(previous: ChanCenter, current: ChanCenter) {
  if (previous.unitLevel !== current.unitLevel) throw new Error('只能比较同层中枢');
  const left = frames(previous.detail.evolution ?? []), right = frames(current.detail.evolution ?? []);
  const steps: ChanCenterRelationStep[] = [];
  let i = 0, j = 0, a: Frame | undefined, b: Frame | undefined;
  while (i < left.length || j < right.length) {
    const observedAt = Math.min(left[i]?.observedAt ?? Infinity, right[j]?.observedAt ?? Infinity);
    // A delayed dependency can make several admissions observable together.
    while (i < left.length && left[i].observedAt === observedAt) a = left[i++];
    while (j < right.length && right[j].observedAt === observedAt) b = right[j++];
    if (!a || !b) continue;
    const above = current.low > previous.high, below = current.high < previous.low;
    const relation = above && b.range.low > a.range.high ? 'above-separated'
      : below && b.range.high < a.range.low ? 'below-separated'
      : above || below ? 'ranges-overlap'
      : current.low === previous.high || current.high === previous.low ? 'cores-touch' : 'cores-overlap';
    // When cores are disjoint, these two extreme Z waves witness the exact
    // inequality. With touching/overlapping cores, each first Z contains its core.
    const witnesses = { previous: above ? a.high : below ? a.low : a.first,
      current: above ? b.low : below ? b.high : b.first };
    const overlapLow = Math.max(a.range.low, b.range.low), overlapHigh = Math.min(a.range.high, b.range.high);
    const step: ChanCenterRelationStep = { observedAt, relation,
      previous: { ...a.range }, current: { ...b.range }, witnesses: structuredClone(witnesses) };
    if (overlapLow <= overlapHigh) step.overlap = { low: overlapLow, high: overlapHigh,
      witnessLow: Math.max(low(witnesses.previous), low(witnesses.current)),
      witnessHigh: Math.min(high(witnesses.previous), high(witnesses.current)) };
    else {
      const lowBoundary = Math.min(a.range.high, b.range.high), highBoundary = Math.max(a.range.low, b.range.low);
      step.separation = { low: lowBoundary, high: highBoundary, distance: highBoundary - lowBoundary };
    }
    steps.push(step);
  }
  return { rule: 'z-wave-relations-v1' as const, steps };
}
