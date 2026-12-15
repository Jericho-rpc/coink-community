import type { Ref } from 'react';
import type { LinePoint } from '../../shared/line-geometry';
import { ChartLabelBudget, type XY } from './chart-label-layout';
import { projectArithmeticLine } from './gann-projection';
import type { AutoDrawing } from './market-auto-drawings';
import './MarketAutoOverlay.css';

export default function MarketAutoOverlay({ drawings, project, width, height, overlayRef }: {
  drawings: AutoDrawing[];
  project: (point: LinePoint) => XY | null;
  width: number;
  height: number;
  overlayRef: Ref<SVGSVGElement>;
}) {
  if (!drawings.length || width <= 0 || height <= 0) return null;
  const budget = new ChartLabelBudget(width, height);
  return <svg ref={overlayRef} className="mc-pattern-overlay mc-auto-overlay" width={width} height={height} viewBox={`0 0 ${width} ${height}`} role="img" aria-label="自动画线">
    {drawings.map(drawing => {
      const { first, last, kind, side } = drawing;
      const key = `${kind}:${side}:${first.time}`;
      const text = kind === 'fvg' ? side === 'support' ? '看涨 FVG' : '看跌 FVG'
        : `${side === 'support' ? '支撑' : '阻力'}${kind === 'trend' ? '趋势线' : ''}`;
      const a = project(first), b = project(last);
      if (!a || !b || ![a.x, a.y, b.x, b.y].every(Number.isFinite)) return null;
      const path = kind !== 'fvg' ? projectArithmeticLine({ points: [first, last] }, project, width, height) : [];
      const left = Math.max(0, Math.min(a.x, b.x)), right = Math.min(width, Math.max(a.x, b.x));
      const top = Math.max(0, Math.min(a.y, b.y)), bottom = Math.min(height, Math.max(a.y, b.y));
      if (kind === 'fvg' ? right <= left || bottom <= top : path.length < 2) return null;
      const end = kind === 'fvg' ? { x: right, y: top } : path.at(-1)!;
      const label = budget.place(key, key, text, end, w => {
        const x = Math.min(end.x - w - 5, width - w - 5);
        const y = end.y;
        return [{ x, y: y - 5 }, { x, y: y + 16 }];
      });
      return <g key={key} className={`mc-auto-${side}`} data-auto-drawing={kind}>
        <title>{text}</title>
        {kind === 'fvg'
          ? <rect className="mc-auto-gap" x={left} y={top} width={right - left} height={bottom - top} />
          : <polyline className={kind === 'level' ? 'mc-auto-level' : 'mc-auto-trend'} points={path.map(point => `${point.x},${point.y}`).join(' ')} />}
        {label && <text className="mc-auto-label" x={label.x} y={label.y}>{label.text}</text>}
      </g>;
    })}
  </svg>;
}
