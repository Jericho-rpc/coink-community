import type { ChanCenterExcursion, ChanCenterExcursions, ChanCenterUnit, ChanStrengthLeg } from '../shared/chart.ts';
import { chanUnitRange } from '../shared/chan-range.ts';
import type { ChanUnit } from './chan-segments.ts';
import { compareChanStrengths, type ChanStrengthMeasurer } from './chan-strength.ts';

/** Endpoint crossings and actual-range retests on the center's existing input
 * layer. They supply evidence, not completed movement types or buy/sell points.
 * Inputs have already passed chanCenters' continuity/range validation. */
export function chanCenterExcursions(fixed: ChanUnit[], center: {
  start: number; end: number; low: number; high: number; formedAt: number;
}, measureStrength?: ChanStrengthMeasurer): ChanCenterExcursions {
  const unit = (line: ChanUnit): ChanCenterUnit => ({ from: { ...line.from }, to: { ...line.to },
    observedAt: line.confirmedAt, ...(line.range ? { range: structuredClone(line.range) } : {}) });
  const attempts: ChanCenterExcursion[] = [];
  let throughAt = center.formedAt;
  for (let i = center.start; i < fixed.length; i++) throughAt = Math.max(throughAt, fixed[i].confirmedAt);
  let dependencyAt = center.formedAt;
  for (let through = center.start + 2; through <= center.end; through += 2) {
    // A preceding extension must already be observable before its next exit.
    for (let i = through === center.start + 2 ? center.start : through - 1; i <= through; i++) {
      dependencyAt = Math.max(dependencyAt, fixed[i].confirmedAt);
    }
    const exit = fixed[through + 1];
    if (!exit) break;
    const up = exit.from.price <= center.high && exit.to.price > center.high;
    const down = exit.from.price >= center.low && exit.to.price < center.low;
    if (!up && !down) continue;
    const boundary = up ? center.high : center.low;
    const attempt: ChanCenterExcursion = { direction: up ? 'up' : 'down', boundary, exit: unit(exit),
      observedAt: Math.max(dependencyAt, exit.confirmedAt) };
    if (measureStrength) {
      const leg = (line: ChanUnit): ChanStrengthLeg => ({ ...unit(line), tentative: false, strength: measureStrength(line) });
      const entry = fixed[center.start - 1], entryLeg = entry ? leg(entry) : undefined, exitLeg = leg(exit);
      const comparison = entryLeg ? compareChanStrengths([entryLeg, exitLeg]) : undefined;
      // The middle core/extension must also be observable; the two outer
      // endpoint samples alone do not establish when this pairing was known.
      if (comparison) comparison.observedAt = Math.max(attempt.observedAt, comparison.observedAt);
      const middle = entry && measureStrength.middle
        ? measureStrength.middle(entry, exit.from, Math.max(attempt.observedAt, entry.confirmedAt)) : undefined;
      attempt.strength = { rule: 'center-adjacent-units-v1', ...(entryLeg ? { entry: entryLeg } : {}), exit: exitLeg,
        ...(comparison ? { comparison } : {}), ...(middle ? { middle } : {}) };
    }
    const retest = fixed[through + 2];
    if (retest) {
      const range = chanUnitRange(retest), extreme = up ? range.low : range.high;
      const returned = up ? extreme.price <= boundary : extreme.price >= boundary;
      attempt.retest = { unit: unit(retest), extreme: { ...extreme }, state: returned ? 'returned' : 'outside',
        observedAt: Math.max(attempt.observedAt, retest.confirmedAt) };
      if (!returned) {
        let observedAt = attempt.retest.observedAt;
        for (let i = through + 3; i < fixed.length; i++) {
          const next = fixed[i], range = chanUnitRange(next), point = up ? range.low : range.high;
          observedAt = Math.max(observedAt, next.confirmedAt);
          if (up ? point.price <= boundary : point.price >= boundary) {
            attempt.laterReturn = { unit: unit(next), extreme: { ...point }, observedAt };
            break;
          }
        }
      }
    }
    attempts.push(attempt);
  }
  return { rule: 'confirmed-unit-excursions-v1', checkedAt: throughAt, attempts };
}
