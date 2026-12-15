import type { ChanExcursionGeometry, ChartPoint } from '../shared/chart.ts';
import type { ChanCenter } from './chan-centers.ts';

/** The connected path uses structural endpoints. Internal range extrema stay
 * separate point witnesses; connecting them would invent an intrabar route. */
export function chanExcursionPaths(centers: ChanCenter[]) {
  return centers.flatMap(center => {
    const monitor = center.detail.excursions;
    if (!monitor) return [];
    return monitor.attempts.map((attempt, index) => {
      const points: ChartPoint[] = [attempt.exit.from, attempt.exit.to];
      if (attempt.retest) points.push(attempt.retest.unit.to);
      const observedAt = Math.max(attempt.observedAt, attempt.retest?.observedAt ?? 0, attempt.laterReturn?.observedAt ?? 0);
      const geometry: ChanExcursionGeometry = {
        rule: 'center-excursion-path-v1',
        center: { unitLevel: center.unitLevel, from: center.from, low: center.low, high: center.high, formedAt: center.formedAt },
        attempt: structuredClone(attempt), sequence: index + 1, checkedAt: monitor.checkedAt, observedAt,
      };
      return { geometry, points: structuredClone(points),
        outcome: !attempt.retest ? '等待已确认回试' : attempt.retest.state === 'returned' ? '回试触及核心'
          : attempt.laterReturn ? '回试在外，后续触及' : '当次回试在核心外',
        pending: !attempt.retest };
    });
  });
}
