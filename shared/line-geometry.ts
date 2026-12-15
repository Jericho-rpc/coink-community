import { z } from 'zod';

export const lineExtents = ['segment', 'ray-right', 'infinite'] as const;
export type LineExtent = typeof lineExtents[number];
export type LinePoint = { time: number; price: number };
export type LineGeometry = { start: LinePoint; end: LinePoint; extent?: LineExtent };
export const lineExtentNames: Record<LineExtent, string> = { segment: '线段', 'ray-right': '向右射线', infinite: '无限直线' };
const point = z.object({ time: z.number().finite().positive().max(1e11), price: z.number().finite().positive() }).strict();
export const alertTrendlineSchema = z.object({ start: point, end: point, extent: z.enum(lineExtents).optional() }).strict()
  .refine(line => line.end.time > line.start.time, '终点时间必须晚于起点；反向点选请按时间先后排列');

export function validLineExtent(value: unknown): value is LineExtent {
  return lineExtents.includes(value as LineExtent);
}
export function lineDomainContains(line: LineGeometry, time: number, fallback: LineExtent = 'segment'): boolean {
  const extent = line.extent ?? fallback;
  return validLineExtent(extent) && [time, line.start.time, line.end.time, line.start.price, line.end.price].every(Number.isFinite)
    && line.end.time > line.start.time && (extent === 'infinite' || time >= line.start.time && (extent === 'ray-right' || time <= line.end.time));
}
/** UTC time and arithmetic price are authoritative on every display scale. */
export function linePriceAt(line: LineGeometry, time: number, fallback: LineExtent = 'segment'): number | undefined {
  if (!lineDomainContains(line, time, fallback)) return;
  if (time === line.start.time) return line.start.price;
  if (time === line.end.time) return line.end.price;
  const span = line.end.time - line.start.time;
  const ratio = (time - line.start.time) / span;
  // Retain the historical arithmetic order for ordinary prices: saved alert
  // readings are recomputed exactly. Use weighted positive endpoints only
  // when their magnitude difference can erase the smaller price.
  const illConditioned = Math.min(line.start.price, line.end.price) < Math.max(line.start.price, line.end.price) * Number.EPSILON * 8;
  const price = illConditioned && ratio > 0 && ratio < 1
    ? line.start.price * ((line.end.time - time) / span) + line.end.price * ratio
    : line.start.price + (line.end.price - line.start.price) * ratio;
  return Number.isFinite(price) ? price : undefined;
}
export function orderedLinePoints(first: LinePoint, second: LinePoint): [LinePoint, LinePoint] {
  if (![first.time, second.time, first.price, second.price].every(Number.isFinite) || first.time <= 0 || second.time <= 0 || first.price <= 0 || second.price <= 0 || first.time === second.time)
    throw Error('线段和射线需要两个时间不同、价格为正的有效锚点。');
  return first.time < second.time ? [{ ...first }, { ...second }] : [{ ...second }, { ...first }];
}
export function lineVisiblePoints(line: LineGeometry, visible: { from: number; to: number }, fallback: LineExtent = 'segment'): LinePoint[] {
  if (!Number.isFinite(visible.from) || !Number.isFinite(visible.to) || visible.to <= visible.from || !lineDomainContains(line, line.start.time, fallback)) return [];
  const extent = line.extent ?? fallback;
  let from = extent === 'infinite' ? visible.from : Math.max(visible.from, line.start.time);
  let to = extent === 'segment' ? Math.min(visible.to, line.end.time) : visible.to;
  if (to <= from) return [];
  let a = linePriceAt(line, from, fallback), b = linePriceAt(line, to, fallback);
  if (a === undefined || b === undefined || a <= 0 && b <= 0) return [];
  // Logarithmic axes cannot project nonpositive prices. Clip only the visible
  // sample interval, keeping the original anchors and the arithmetic formula.
  const floor = Math.min(line.start.price, line.end.price) * 1e-9;
  if (a <= 0 || b <= 0) {
    const boundary = line.start.time + (floor - line.start.price) * (line.end.time - line.start.time) / (line.end.price - line.start.price);
    if (a <= 0) { from = boundary; a = floor; } else { to = boundary; b = floor; }
  }
  return to > from ? [{ time: from, price: a }, { time: to, price: b }] : [];
}
const utc = (time: number) => new Date(time * 1000).toISOString().replace('T', ' ').replace('.000Z', ' UTC');
export function lineGeometryDescription(line: LineGeometry, fallback: LineExtent = 'segment'): string {
  const extent = line.extent ?? fallback;
  return extent === 'segment' ? `线段；有效区间 ${utc(line.start.time)} 至 ${utc(line.end.time)}，含两端，不向外延伸`
    : extent === 'ray-right' ? `向右射线；从 ${utc(line.start.time)} 起，经过第二锚点，仅向时间增大方向延伸`
    : `无限直线；向时间两侧延伸${line.extent === undefined && fallback === 'infinite' ? '（旧预警沿用原外推语义）' : ''}`;
}
export function drawingLineGeometry(drawing: { type: string; points: LinePoint[]; lineExtent?: LineExtent }): LineGeometry | undefined {
  if (drawing.type === 'horizontal' && drawing.points.length === 1) return { start: drawing.points[0], end: { ...drawing.points[0], time: drawing.points[0].time + 1 }, extent: 'infinite' };
  if (drawing.type !== 'trend' || drawing.points.length !== 2) return;
  const [start, end] = drawing.points[0].time < drawing.points[1].time ? drawing.points : drawing.points.toReversed();
  return { start, end, extent: drawing.lineExtent ?? 'segment' };
}
export function drawingLineExtentIssue(drawing: { type: string; lineExtent?: unknown }): string | undefined {
  if (drawing.lineExtent === undefined) return;
  if (!validLineExtent(drawing.lineExtent) || drawing.type !== 'trend' && drawing.type !== 'horizontal' || drawing.type === 'horizontal' && drawing.lineExtent !== 'infinite')
    return '图形的延伸类型与绘图类型不匹配';
}
