import { formatMarketEvidenceTime } from '../../shared/market-time';
import type { AiDrawing, ChartPoint } from '../../shared/chart';
import type { DrawingLabel, XY } from './ai-drawing-labels';
import { ChartLabelBudget, LABEL_FONT_SIZE } from './chart-label-layout';

const price = (value: number) => value.toLocaleString('en-US', { maximumSignificantDigits: 7 });
const precisePrice = (value: number) => value.toLocaleString('en-US', { maximumSignificantDigits: 15 });
const unitName = { bars: '根', hours: '时', days: '日', weeks: '周' };
const valid = (p: XY | null): p is XY => Boolean(p && Number.isFinite(p.x) && Number.isFinite(p.y));

/** Share one label budget across both reference tools and ordinary captions. */
export function gannReferenceLabels(objects: AiDrawing[], project: (point: ChartPoint) => XY | null, width: number, height: number, reserved: DrawingLabel[], budget = new ChartLabelBudget(width, height, undefined, reserved)) {
  const result = new Map<string, DrawingLabel>();
  const add = (id: string, objectId: string, text: string, anchor: XY, positions: (w: number) => XY[]) => {
    const label = budget.place(id, objectId, text, anchor, positions);
    if (label) result.set(id, label);
  };
  for (const object of objects) {
    const square = object.gannSquareNine;
    if (square) for (const level of square.levels) for (const side of ['lower', 'upper'] as const) {
      if (side === 'lower' && square.direction === 'above' || side === 'upper' && square.direction === 'below') continue;
      const value = level[side]; if (value === null) continue;
      const a = project({ time: square.fromTime, price: value }), b = project({ time: square.toTime, price: value });
      if (!valid(a) || !valid(b) || a.y < 33 || a.y > height - 2 || b.x < 0 || a.x > width) continue;
      const text = `SQ9 ${level.angle}° ${side === 'upper' ? '↑' : '↓'} ${price(value)}`;
      const right = Math.min(width - 4, b.x), left = Math.max(4, a.x);
      add(`${object.id}:${level.angle}:${side}`, object.id, text, { x: right, y: a.y }, w => right - left < w ? [] : [{ x: right - w, y: a.y - 4 }, { x: left, y: a.y - 4 }]);
    }
    const cycles = object.gannTimeCycles;
    if (cycles) for (const event of cycles.events) {
      const p = project({ time: event.time, price: cycles.anchor.point.price });
      if (!valid(p) || p.x < 0 || p.x > width) continue;
      const text = `T ${event.offset > 0 ? '+' : ''}${event.offset}${unitName[cycles.unit]}`;
      add(`${object.id}:${event.time}`, object.id, text, { x: p.x, y: 33 }, w => [54, height - 54].flatMap(y => [{ x: p.x + 4, y }, { x: p.x - w - 4, y }]));
    }
  }
  return result;
}

export default function GannReferenceDrawing({ object, project, width, height, color, lineWidth, dashed, amount, labels, quote }: {
  object: AiDrawing; project: (point: ChartPoint) => XY | null; width: number; height: number;
  color: string; lineWidth: number; dashed: boolean; amount: number; labels: Map<string, DrawingLabel>;
  quote?: string;
}) {
  const caption = (id: string) => {
    const label = labels.get(id);
    return amount < 1 || !label ? null : <g data-gann-reference-label={id}><rect x={label.x} y={label.y - 14} width={label.width} height={20} rx={3} fill="var(--ai-label-bg, #fff)" fillOpacity=".92"/><text x={label.x + 5} y={label.y} fontSize={LABEL_FONT_SIZE} fill={color}>{label.text}</text></g>;
  };
  const square = object.gannSquareNine, cycles = object.gannTimeCycles;
  return <g data-gann-reference={square ? 'square-nine' : 'time-cycles'} opacity={Math.min(1, amount * 2)} pointerEvents="visiblePainted">
    {square && square.levels.flatMap(level => (['lower', 'upper'] as const).map(side => {
      if (side === 'lower' && square.direction === 'above' || side === 'upper' && square.direction === 'below') return null;
      const value = level[side]; if (value === null) return null;
      const a = project({ time: square.fromTime, price: value }), b = project({ time: square.toTime, price: value });
      if (!valid(a) || !valid(b) || a.y < 33 || a.y > height - 2) return null;
      const left = Math.max(0, a.x), right = Math.min(width, b.x); if (right <= left) return null;
      const id = `${object.id}:${level.angle}:${side}`;
      return <g key={id} data-gann-square-angle={level.angle} data-gann-square-side={side} data-gann-square-price={value}>
        <title>{`九方图 ${level.angle}° ${side === 'upper' ? '上方' : '下方'} ${precisePrice(value)}；固定参考价 ${precisePrice(square.anchor.point.price)}；U=${precisePrice(square.priceUnit)} ${quote || '（原报价单位未记录）'}；数学价位，不确认转折。`}</title>
        <line x1={left} x2={left + (right - left) * amount} y1={a.y} y2={a.y} stroke={color} strokeWidth={lineWidth} strokeDasharray={dashed ? '5 3' : undefined}/>{caption(id)}
      </g>;
    }))}
    {cycles && cycles.events.map(event => {
      const p = project({ time: event.time, price: cycles.anchor.point.price });
      if (!valid(p) || p.x < 0 || p.x > width) return null;
      const id = `${object.id}:${event.time}`;
      return <g key={id} data-gann-cycle-time={event.time} data-gann-cycle-offset={event.offset}>
        <title>{`${formatMarketEvidenceTime(event.time)}；${event.counts.map(count => `${count.period}×${count.repeat}`).join(' / ')} ${unitName[cycles.unit]}；${event.time < cycles.anchor.observedAt ? '早于参考点确认，不是当时已知信号' : event.time <= cycles.checkedAt ? '时间已到达，未确认转折' : '尚未到达的计划参考'}`}</title>
        <line x1={p.x} x2={p.x} y1={33} y2={33 + Math.max(0, height - 35) * amount} stroke={color} strokeWidth={lineWidth} strokeDasharray={dashed ? '5 3' : undefined}/>{caption(id)}
      </g>;
    })}
  </g>;
}
