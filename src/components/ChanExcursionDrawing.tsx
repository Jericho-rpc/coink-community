import { formatMarketEvidenceTime } from '../../shared/market-time';
import type { ChanExcursionGeometry, ChartPoint } from '../../shared/chart';
import { chanExcursionWitnesses } from '../../shared/chan-excursion';
import { formatPrice } from '../../shared/price-format';
import type { XY } from './ai-drawing-labels';

export default function ChanExcursionDrawing({ geometry, project, width, height, color }: {
  geometry: ChanExcursionGeometry; project: (point: ChartPoint) => XY | null;
  width: number; height: number; color: string;
}) {
  const { attempt } = geometry;
  const reference = [attempt.exit.from, attempt.retest?.unit.to ?? attempt.exit.to]
    .map(point => project({ time: point.time, price: attempt.boundary }));
  return <g data-chan-excursion="range-witnesses">
    {reference.every(point => point && Number.isFinite(point.x) && Number.isFinite(point.y)) &&
      <line data-chan-core-boundary={attempt.direction === 'up' ? 'ZG' : 'ZD'} x1={reference[0]!.x} y1={reference[0]!.y}
        x2={reference[1]!.x} y2={reference[1]!.y} stroke={color} strokeWidth="1" strokeDasharray="2 4" opacity="0.6">
        <title>{`原中枢固定${attempt.direction === 'up' ? 'ZG' : 'ZD'} ${formatPrice(attempt.boundary)}`}</title>
      </line>}
    {chanExcursionWitnesses(geometry).map(witness => {
      const point = project(witness.point);
      if (!point || !Number.isFinite(point.x) || !Number.isFinite(point.y)
        || point.x < 0 || point.x > width || point.y < 0 || point.y > height) return null;
      return <g key={witness.kind} data-chan-range-witness={witness.kind} data-anchor-x={point.x} data-anchor-y={point.y} pointerEvents="visiblePainted">
        <title>{`${witness.label} · ${formatPrice(witness.point.price)} · ${formatMarketEvidenceTime(witness.point.time)}；${formatMarketEvidenceTime(witness.observedAt)} 后可观测。极值时间不是首次穿越时间。`}</title>
        <path d={`M${point.x},${point.y - 5} L${point.x + 5},${point.y} L${point.x},${point.y + 5} L${point.x - 5},${point.y} Z`}
          fill="var(--ai-label-bg, #fff)" stroke={witness.kind === 'later-return' ? '#d95868' : color} strokeWidth="1.5"/>
      </g>;
    })}
  </g>;
}
