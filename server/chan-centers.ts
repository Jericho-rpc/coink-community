import type { ChanUnit } from './chan-segments.ts';
import type { ChanCenterEvolution, ChanCenterGeometry, ChanCenterUnit, ChanCenterZRange } from '../shared/chart.ts';
import type { ChanStrengthMeasurer } from './chan-strength.ts';
import { compareChanCenters } from './chan-center-relations.ts';
import { chanCenterExpansion } from './chan-center-expansion.ts';
import { chanCenterExcursions } from './chan-center-excursions.ts';
import { chanUnitHigh as high, chanUnitLow as low, validChanRange } from '../shared/chan-range.ts';

export type ChanCenter = {
  low: number; high: number; from: number; to: number;
  start: number; end: number; units: number; unitLevel: number;
  formedAt: number; confirmedAt: number;
  detail: NonNullable<ChanCenterGeometry['detail']>;
};

/** Structural centers on continuous endpoint units, not recursion of completed movement types. */
export function chanCenters(lines: ChanUnit[], unitLevel = 0, measureStrength?: ChanStrengthMeasurer, formationDirection?: 1 | -1): ChanCenter[] {
  if (!Number.isInteger(unitLevel) || unitLevel < 0) throw new Error('中枢输入层级必须为非负整数');
  if (formationDirection !== undefined && formationDirection !== 1 && formationDirection !== -1) throw new Error('中枢形成方向必须为向上或向下');
  for (const [i, line] of lines.entries()) {
    const previous = lines[i - 1];
    if (![line.from.time, line.from.price, line.to.time, line.to.price, line.confirmedAt].every(Number.isFinite)
      || line.from.time >= line.to.time || line.from.price === line.to.price || line.confirmedAt < line.to.time || !validChanRange(line)
      || line.tentative && i !== lines.length - 1
      || previous && (line.from.time !== previous.to.time || line.from.price !== previous.to.price
        || Math.sign(line.to.price - line.from.price) === Math.sign(previous.to.price - previous.from.price))) {
      throw new Error('中枢输入须首尾连续且方向交替，仅末端可待确认；不得跨越缺失单位');
    }
  }
  // Slice the fixed prefix, rather than filtering and possibly joining separated units.
  const pending = lines.findIndex(line => line.tentative);
  const fixed = pending < 0 ? lines : lines.slice(0, pending), centers: ChanCenter[] = [];
  const evidence = (line: ChanUnit): ChanCenterUnit => ({ from: { ...line.from }, to: { ...line.to }, observedAt: line.confirmedAt,
    ...(line.range ? { range: structuredClone(line.range) } : {}) });
  for (let start = 0; start + 2 < fixed.length;) {
    if (formationDirection && Math.sign(fixed[start].to.price - fixed[start].from.price) !== formationDirection) { start++; continue; }
    const initial = fixed.slice(start, start + 3);
    const zd = Math.max(...initial.map(low)), zg = Math.min(...initial.map(high));
    // A single touching price is not an area in this explicit positive-width convention.
    if (zd >= zg) { start++; continue; }
    let end = start + 2;
    // Lesson 20: only Zn in the formation direction determine extension.
    // Commit a reverse connector together with the next accepted Z wave.
    // A dangling connector can leave the core; it is not an extension by itself.
    while (end + 2 < fixed.length && low(fixed[end + 2]) <= zg && high(fixed[end + 2]) >= zd) end += 2;
    const members = fixed.slice(start, end + 1);
    // Zn are only the alternating units in the formation direction (A, C,
    // E...). The intervening reverse units do not redefine GG or DD.
    const zWaves = members.filter((_, i) => i % 2 === 0);
    const confirmedAt = Math.max(...members.map(line => line.confirmedAt));
    const evolution: ChanCenterEvolution[] = [];
    let dependencyAt = Math.max(...initial.map(line => line.confirmedAt));
    let range: ChanCenterZRange = {
      units: 2, low: Math.min(low(initial[0]), low(initial[2])), high: Math.max(high(initial[0]), high(initial[2])),
      maximumLow: Math.max(low(initial[0]), low(initial[2])), minimumHigh: Math.min(high(initial[0]), high(initial[2])),
    };
    for (let through = start + 2; through <= end; through += 2) {
      const admitted = through === start + 2 ? initial : fixed.slice(through - 1, through + 1);
      if (through > start + 2) {
        const wave = fixed[through];
        dependencyAt = Math.max(dependencyAt, ...admitted.map(line => line.confirmedAt));
        range = { units: range.units + 1, low: Math.min(range.low, low(wave)), high: Math.max(range.high, high(wave)),
          maximumLow: Math.max(range.maximumLow, low(wave)), minimumHigh: Math.min(range.minimumHigh, high(wave)) };
      }
      evolution.push({ kind: through === start + 2 ? 'formed' : 'extended', observedAt: dependencyAt,
        coveredThrough: fixed[through].to.time, coveredUnits: through - start + 1,
        zWaves: { ...range }, basis: admitted.map(evidence) });
    }
    const detail: ChanCenter['detail'] = { zWaves: {
      direction: fixed[start].to.price > fixed[start].from.price ? 'up' : 'down',
      ...range, members: zWaves.map(evidence),
    }, evolution };
    const connector = fixed[end + 1], departure = fixed[end + 2];
    detail.extension = { rule: 'z-waves-v1', boundary: 'inclusive',
      state: departure ? 'stopped' : connector ? 'waiting-z-wave' : 'open',
      ...(connector ? { connector: { ...evidence(connector), observedAt: Math.max(confirmedAt, connector.confirmedAt) } } : {}) };
    if (departure) {
      const observedAt = Math.max(confirmedAt, connector.confirmedAt, departure.confirmedAt);
      detail.departure = { ...evidence(departure), direction: low(departure) > zg ? 'above' : 'below', observedAt };
      evolution.push({ kind: 'extension-stopped', observedAt, coveredThrough: fixed[end].to.time,
        coveredUnits: members.length, zWaves: { ...range }, basis: [connector, departure].map(evidence) });
    }
    const center: ChanCenter = { low: zd, high: zg, from: fixed[start].from.time, to: fixed[end].to.time,
      start, end, units: end - start + 1, unitLevel,
      formedAt: Math.max(...initial.map(line => line.confirmedAt)), confirmedAt, detail };
    detail.excursions = chanCenterExcursions(fixed, center, measureStrength);
    const previous = centers.at(-1);
    if (previous) {
      const above = zd > previous.high, below = zg < previous.low;
      const relation = above && detail.zWaves.low > previous.detail.zWaves.high ? 'above-separated'
        : below && detail.zWaves.high < previous.detail.zWaves.low ? 'below-separated'
        : above || below ? 'ranges-overlap'
        : zd === previous.high || zg === previous.low ? 'cores-touch' : 'cores-overlap';
      detail.previous = { from: previous.from, to: previous.to, low: previous.low, high: previous.high,
        zLow: previous.detail.zWaves.low, zHigh: previous.detail.zWaves.high, relation,
        observedAt: Math.max(confirmedAt, previous.confirmedAt), comparison: compareChanCenters(previous, center) };
      const expansion = chanCenterExpansion(previous, center, detail.previous.comparison!.steps);
      if (expansion) detail.previous.expansion = expansion;
    }
    centers.push(center);
    // Within a direction-bounded candidate, centers form against its movement
    // direction. Skip the exiting connector and resume from the next Z wave.
    // The unbounded structural scan retains its original independent convention.
    start = end + (formationDirection ? 2 : 1);
  }
  return centers;
}
