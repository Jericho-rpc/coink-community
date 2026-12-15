import { formatMarketEvidenceTime } from '../../shared/market-time';
import { useId } from 'react';
import type { AiDrawing, ChartPoint, GannBoxGeometry } from '../../shared/chart';
import type { DrawingLabel, XY } from './ai-drawing-labels';
import { projectArithmeticLine } from './gann-projection';
import { ChartLabelBudget, LABEL_FONT_SIZE } from './chart-label-layout';

/** Every box consumes the same pane budget, before any SVG is painted. */
export function gannBoxLabels(objects: AiDrawing[], project: (point: ChartPoint) => XY | null, width: number, height: number, budget: ChartLabelBudget) {
  const labels = new Map<string, DrawingLabel>();
  for (const object of objects) {
    const box = object.gannBox; if (!box) continue;
    const [first, second] = box.anchors, a = project(first), b = project(second);
    if (!a || !b || ![a.x, a.y, b.x, b.y].every(Number.isFinite)) continue;
    const left = Math.min(a.x, b.x), top = Math.min(a.y, b.y), right = Math.max(a.x, b.x), bottom = Math.max(a.y, b.y);
    for (const level of box.priceLevels.slice(1, -1)) {
      const p = project({ time: first.time, price: level.price });
      if (!p || p.y < 33 || p.y > height || right < 0 || left > width) continue;
      const id = `${object.id}:price:${level.fraction}`, text = `P ${level.fraction * 100}%`;
      const label = budget.place(id, object.id, text, { x: left, y: p.y }, () => bottom - top >= box.partitions * 20 && right - left >= 100 ? [{ x: Math.max(4, left + 4), y: p.y - 4 }] : []);
      if (label) labels.set(id, label);
    }
    for (const level of box.timeLevels.slice(1, -1)) {
      const p = project({ time: level.time, price: first.price });
      if (!p || p.x < 0 || p.x > width || bottom < 33 || top > height) continue;
      const id = `${object.id}:time:${level.fraction}`, text = `T ${level.fraction * 100}%`;
      const label = budget.place(id, object.id, text, { x: p.x, y: top }, () => right - left >= box.partitions * 48 && bottom - top >= 60 ? [{ x: p.x + 4, y: top + 18 }] : []);
      if (label) labels.set(id, label);
    }
  }
  return labels;
}

export default function GannBoxDrawing({ geometry: box, objectId, project, width, height, color, lineWidth, dashed, amount, labels }: {
  geometry: GannBoxGeometry; project: (point: ChartPoint) => XY | null; width: number; height: number;
  color: string; lineWidth: number; dashed: boolean; amount: number; objectId: string;
  labels: Map<string, DrawingLabel>;
}) {
  const clipId = 'gann-box-' + useId().replace(/:/g, '');
  const [first, second] = box.anchors, a = project(first), b = project(second);
  if (!a || !b || ![a.x, a.y, b.x, b.y].every(Number.isFinite)) return null;
  const left = Math.min(a.x, b.x), top = Math.min(a.y, b.y), boxWidth = Math.abs(b.x - a.x), boxHeight = Math.abs(b.y - a.y);
  const caption = (id: string) => {
    const label = labels.get(id);
    return !label || amount < 1 ? null : <g data-gann-box-label={id}><rect x={label.x} y={label.y - 14} width={label.width} height={20} rx={3} fill="var(--ai-label-bg, #fff)" fillOpacity=".92"/><text x={label.x + 5} y={label.y} fontSize={LABEL_FONT_SIZE} fill={color}>{label.text}</text></g>;
  };
  const diagonals: [ChartPoint, ChartPoint][] = box.diagonals ? [box.anchors, [{ time: first.time, price: second.price }, { time: second.time, price: first.price }]] : [];
  return <g data-ai-gann-box="true" opacity={Math.min(1, amount * 2)} pointerEvents="visiblePainted">
    <defs><clipPath id={clipId}><rect x={0} y={33} width={Math.max(0, width)} height={Math.max(0, height - 35)}/></clipPath></defs>
    <g clipPath={`url(#${clipId})`}>
      <rect x={left} y={top} width={boxWidth} height={boxHeight} fill={color} fillOpacity="0.035" stroke={color} strokeWidth={lineWidth} strokeDasharray={dashed ? '5 3' : undefined}/>
      {box.priceLevels.slice(1, -1).map(level => {
        const p = project({ time: first.time, price: level.price });
        if (!p || !Number.isFinite(p.y)) return null;
        return <g key={level.fraction} data-gann-price-fraction={level.fraction} data-gann-price={level.price}>
          <title>{`价格 ${level.fraction * 100}% · ${level.price.toLocaleString('en-US', { maximumSignificantDigits: 10 })}`}</title>
          <line x1={left} y1={p.y} x2={left + boxWidth} y2={p.y} stroke={color} strokeWidth={level.fraction === .5 ? 1.1 : .7} opacity={level.fraction === .5 ? .85 : .5}/>
          {caption(`${objectId}:price:${level.fraction}`)}
        </g>;
      })}
      {box.timeLevels.slice(1, -1).map(level => {
        const p = project({ time: level.time, price: first.price });
        if (!p || !Number.isFinite(p.x)) return null;
        return <g key={level.fraction} data-gann-time-fraction={level.fraction} data-gann-time={level.time}>
          <title>{`时间 ${level.fraction * 100}% · ${formatMarketEvidenceTime(level.time)}`}</title>
          <line x1={p.x} y1={top} x2={p.x} y2={top + boxHeight} stroke={color} strokeWidth={level.fraction === .5 ? 1.1 : .7} opacity={level.fraction === .5 ? .85 : .5}/>
          {caption(`${objectId}:time:${level.fraction}`)}
        </g>;
      })}
      {diagonals.map((points, i) => <polyline key={i} data-gann-diagonal={i} points={projectArithmeticLine({ points }, project, width, height, 33).map(p => `${p.x},${p.y}`).join(' ')} fill="none" stroke={color} strokeWidth={lineWidth} strokeDasharray="3 3"/>)}
    </g>
  </g>;
}
