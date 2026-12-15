import type { ChartPoint } from '../../shared/chart';
import type { PriceActionGeometry } from '../../shared/price-action';

/** Outline the source bodies and wicks at their own timestamps. */
export default function PriceActionDrawing({ geometry, project, color }: {
  geometry: PriceActionGeometry; project: (point: ChartPoint) => { x: number; y: number } | null; color: string;
}) {
  return <g data-price-action-rule={geometry.rule} data-price-action-family={geometry.family} pointerEvents="none">
    {geometry.candles.map(c => {
      const high = project({ time: c.time, price: c.high }), low = project({ time: c.time, price: c.low }),
        open = project({ time: c.time, price: c.open }), close = project({ time: c.time, price: c.close });
      if ([high, low, open, close].some(p => !p || !Number.isFinite(p.x) || !Number.isFinite(p.y))) return null;
      const width = 8, top = Math.min(open!.y, close!.y), height = Math.abs(open!.y - close!.y);
      return <g key={c.time} data-price-action-candle={c.time}>
        <line x1={high!.x} y1={high!.y} x2={low!.x} y2={low!.y} stroke={color} strokeWidth={3} opacity={.65}/>
        {height === 0 ? <line x1={open!.x - width / 2} y1={top} x2={open!.x + width / 2} y2={top} stroke={color} strokeWidth={2}/>
          : <rect x={open!.x - width / 2} y={top} width={width} height={height} fill={color} fillOpacity={.12} stroke={color} strokeWidth={2}/>}
      </g>;
    })}
  </g>;
}
