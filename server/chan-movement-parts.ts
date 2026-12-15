import type { ChanMovementDecomposition, ChanMovementPart, ChanStrengthLeg } from '../shared/chart.ts';
import { coveredChanRange, validChanRange } from '../shared/chan-range.ts';
import type { ChanUnit } from './chan-segments.ts';
import type { ChanCenter } from './chan-centers.ts';
import { compareChanStrengths, type ChanStrengthMeasurer } from './chan-strength.ts';

/** Partition an existing bounded candidate without changing its boundary or
 * center convention. These are continuous input spans, not completed movement
 * types. In a two-center a+A+b+B+c, compare b with c around B, never a with c. */
export function chanMovementParts(inputs: ChanUnit[], centers: ChanCenter[], observedAt: number,
  measureStrength?: ChanStrengthMeasurer): ChanMovementDecomposition {
  if (!inputs.length || !Number.isFinite(observedAt) || inputs.some((unit, i) =>
    ![unit.from.time, unit.from.price, unit.to.time, unit.to.price, unit.confirmedAt].every(Number.isFinite)
    || unit.from.time >= unit.to.time || unit.from.price === unit.to.price || !validChanRange(unit)
    || unit.confirmedAt < unit.to.time || unit.confirmedAt > observedAt
    || unit.tentative && i !== inputs.length - 1
    || i > 0 && (inputs[i - 1].to.time !== unit.from.time || inputs[i - 1].to.price !== unit.from.price
      || Math.sign(inputs[i - 1].to.price - inputs[i - 1].from.price) === Math.sign(unit.to.price - unit.from.price)))) {
    throw new Error('走势组成需要连续交替的有效输入及完整确认依赖');
  }
  const parts: ChanMovementPart[] = [];
  const append = (start: number, end: number, role: ChanMovementPart['role'], centerIndex?: number) => {
    if (start > end) return;
    const members = inputs.slice(start, end + 1), from = members[0].from, to = members.at(-1)!.to;
    const confirmedAt = Math.max(...members.map(unit => unit.confirmedAt));
    const tentative = members.some(unit => unit.tentative), range = coveredChanRange(members);
    const part: ChanMovementPart = { role, inputStart: start, inputEnd: end,
      from: { ...from }, to: { ...to }, range, observedAt: confirmedAt, tentative,
      ...(centerIndex === undefined ? {} : { centerIndex }) };
    if (measureStrength && role !== 'center' && role !== 'unclassified' && !tentative && from.price !== to.price) {
      part.strength = measureStrength({ from, to, range, tentative, confirmedAt });
    }
    parts.push(part);
  };
  let next = 0;
  for (const [index, center] of centers.entries()) {
    if (!Number.isInteger(center.start) || !Number.isInteger(center.end) || center.start < next
      || center.end < center.start + 2 || center.end >= inputs.length || center.units !== center.end - center.start + 1
      || center.from !== inputs[center.start].from.time || center.to !== inputs[center.end].to.time
      || inputs.slice(center.start, center.end + 1).some(unit => unit.tentative)
      || center.confirmedAt > observedAt) throw new Error('走势组成的中枢边界或确认依赖与连续输入不一致');
    append(next, center.start - 1, index ? 'connector' : 'entry');
    append(center.start, center.end, 'center', index);
    next = center.end + 1;
  }
  append(next, inputs.length - 1, centers.length ? 'exit' : 'unclassified');
  const result: ChanMovementDecomposition = { rule: 'bounded-center-parts-v1', parts };
  const centerPartIndex = parts.findLastIndex(part => part.role === 'center');
  const beforePartIndex = centerPartIndex - 1, afterPartIndex = centerPartIndex + 1;
  const before = parts[beforePartIndex], center = parts[centerPartIndex], after = parts[afterPartIndex];
  if (!before?.strength || !after?.strength || center.tentative || after.role !== 'exit'
    || before.role !== 'entry' && before.role !== 'connector') return result;
  const leg = (part: ChanMovementPart): ChanStrengthLeg => ({ from: part.from, to: part.to,
    observedAt: part.observedAt, tentative: part.tentative, range: part.range, strength: part.strength! });
  const comparison = compareChanStrengths([leg(before), leg(after)]);
  if (!comparison) return result;
  comparison.observedAt = observedAt;
  const middle = measureStrength?.middle?.({ from: before.from, to: before.to, range: before.range,
    tentative: before.tentative, confirmedAt: before.observedAt }, after.from, observedAt);
  result.lastCenter = { centerPartIndex, beforePartIndex, afterPartIndex, comparison, ...(middle ? { middle } : {}) };
  return result;
}
