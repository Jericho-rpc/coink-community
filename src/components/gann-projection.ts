import type { AiDrawing, ChartPoint } from '../../shared/chart';
import type { XY } from './ai-drawing-labels';
import { drawingLineGeometry, lineVisiblePoints } from '../../shared/line-geometry';

const finite = (p: XY | null): p is XY => Boolean(p && Number.isFinite(p.x) && Number.isFinite(p.y));
const midpoint = (a: ChartPoint, b: ChartPoint): ChartPoint => ({ time: (a.time + b.time) / 2, price: (a.price + b.price) / 2 });

// Preserve the arithmetic price/time formula on any price scale. In logarithmic
// coordinates its image is curved; joining just the endpoints changes the math.
export function projectGannFan(drawing: AiDrawing, project: (point: ChartPoint) => XY | null, width: number, height: number): XY[] {
  if (!drawing.gann) return [];
  return projectArithmeticLine(drawing, project, width, height, 33);
}

export function projectArithmeticLine(drawing: Pick<AiDrawing, 'points' | 'lineExtent'>, project: (point: ChartPoint) => XY | null, width: number, height: number, topInset = 0, visible?: { from: number; to: number }): XY[] {
  if (drawing.points.length !== 2 || width <= 0 || height <= topInset + 2) return [];
  const line = drawingLineGeometry({ ...drawing, type: 'trend' });
  const points = drawing.lineExtent && drawing.lineExtent !== 'segment' ? line && visible ? lineVisiblePoints(line, visible) : [] : drawing.points;
  if (points.length !== 2) return [];
  const [a, b] = points, pa = project(a), pb = project(b);
  if (!finite(pa) || !finite(pb)) return [];
  const samples: XY[] = [pa];
  const divide = (from: ChartPoint, to: ChartPoint, p: XY, q: XY, depth: number) => {
    const middle = midpoint(from, to), m = project(middle);
    if (!finite(m)) return;
    const dx = q.x - p.x, dy = q.y - p.y, length = Math.hypot(dx, dy);
    const error = length ? Math.abs(dx * (p.y - m.y) - (p.x - m.x) * dy) / length : Math.hypot(m.x - p.x, m.y - p.y);
    if (error > 0.35 && depth < 12) { divide(from, middle, p, m, depth + 1); divide(middle, to, m, q, depth + 1); }
    else samples.push(q);
  };
  divide(a, b, pa, pb, 0);
  // Clip only the projected path. The stored price formula and endpoints remain
  // unchanged. Captions attach to the last visible point, never a long callout.
  const output: XY[] = [];
  for (let i = 1; i < samples.length; i++) {
    const p = samples[i - 1], q = samples[i], dx = q.x - p.x, dy = q.y - p.y;
    let enter = 0, exit = 1, visible = true;
    for (const [rate, distance] of [[-dx, p.x], [dx, width - p.x], [-dy, p.y - topInset], [dy, height - 2 - p.y]]) {
      if (rate === 0) { if (distance < 0) visible = false; continue; }
      const t = distance / rate;
      if (rate < 0) enter = Math.max(enter, t); else exit = Math.min(exit, t);
      if (enter > exit) visible = false;
    }
    if (!visible) continue;
    const start = { x: p.x + dx * enter, y: p.y + dy * enter }, end = { x: p.x + dx * exit, y: p.y + dy * exit };
    if (!output.length || Math.hypot(output.at(-1)!.x - start.x, output.at(-1)!.y - start.y) > 1e-5) output.push(start);
    output.push(end);
  }
  return output;
}
