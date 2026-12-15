import type { AiDrawing, ChartState } from '../../shared/chart';
import { formatPrice } from '../../shared/price-format';
import { drawingSnapshotSource } from '../../shared/drawing-provenance';
import { chanExcursionCaption } from '../../shared/chan-excursion';
import { ChartLabelBudget, type DrawingLabel, type XY } from './chart-label-layout';

export type { DrawingLabel, XY } from './chart-label-layout';
export const fractalSide = (drawing: AiDrawing) => {
  // Older saved point annotations did not always include a category. Only
  // recover an exact, single-point fractal; a trend caption mentioning one
  // must keep its original geometry.
  const legacyPoint = !drawing.category && drawing.type === 'text' && drawing.points.length === 1
    && (drawing.fractalKind || /^(顶|底)分型$/.test(drawing.label));
  if (drawing.category !== 'chan-fractal' && !legacyPoint) return undefined;
  const kind = drawing.fractalKind ?? (/顶/.test(drawing.label) ? 'high' : /底/.test(drawing.label) ? 'low' : undefined);
  return kind === 'high' ? 'top' : kind === 'low' ? 'bottom' : undefined;
};
const inside = (p: XY, width: number, height: number) => p.x >= 0 && p.x <= width && p.y >= 0 && p.y <= height;

/** Labels stay local to their actual anchor. Dense labels yield space; their point markers remain. */
export function drawingLabels(objects: AiDrawing[], projected: Map<string, XY[]>, width: number, height: number, anchors = projected, state?: Pick<ChartState, 'runId' | 'snapshotId' | 'snapshot' | 'drawingMethod'> & Partial<Pick<ChartState, 'objects'>>, options: { budget?: ChartLabelBudget; focusedId?: string } = {}) {
  const labels = new Map<string, DrawingLabel>();
  const budget = options.budget ?? new ChartLabelBudget(width, height);
  // Reserve the point glyphs before placing any text. A caption that yields
  // space must not leave its triangle exposed to another drawing's caption.
  const markers = budget.markers;
  for (const object of objects) {
    const points = anchors.get(object.id);
    if (!points?.length) continue;
    const side = fractalSide(object);
    if (side) {
      const anchor = points[0];
      if (inside(anchor, width, height)) markers.push({ left: anchor.x - 5, right: anchor.x + 5,
        top: anchor.y + (side === 'top' ? -10 : 2), bottom: anchor.y + (side === 'top' ? -2 : 10) });
    } else if (object.pointLabels?.length === points.length) {
      for (const [i, anchor] of points.entries()) if (object.pointLabels[i] && inside(anchor, width, height)) {
        markers.push({ left: anchor.x - 4, right: anchor.x + 4, top: anchor.y - 4, bottom: anchor.y + 4 });
      }
    }
  }
  const save = (object: AiDrawing, anchor: XY, text: string, positions: (w: number) => XY[], key = object.id, suffix = '') => {
    const label = budget.place(key, object.id, text, anchor, positions, { compact: true, suffix });
    if (label) labels.set(key, label);
  };
  // User focus, current principal structures and explicit price levels precede
  // secondary glyph captions. Confirmation alone is not an importance score.
  const recommended = new Set(state?.drawingMethod?.recommendedIds ?? []);
  const priority = (object: AiDrawing) => object.id === options.focusedId ? 1000
    : (state && drawingSnapshotSource(state, object).status === 'retained' ? -100 : 0)
      + (object.structureId && recommended.has(object.structureId) ? 200 : fractalSide(object) ? 10 : object.gannBox || object.gannSquareNine || object.gannTimeCycles ? 20 : object.structureId || object.type === 'horizontal' ? 100 : 60);
  const ordered = [...objects].sort((a, b) => priority(b) - priority(a)
    || (b.points.at(-1)?.time ?? 0) - (a.points.at(-1)?.time ?? 0) || a.id.localeCompare(b.id));
  for (const object of ordered) {
    if (object.gannSquareNine || object.gannTimeCycles) continue;
    const points = projected.get(object.id); if (!points?.length) continue;
    const side = fractalSide(object);
    const xs = points.map(p => p.x), ys = points.map(p => p.y);
    if (Math.max(...xs) < 0 || Math.min(...xs) > width || Math.max(...ys) < 0 || Math.min(...ys) > height) continue;
    if (side) {
      const anchor = points[0]; if (!inside(anchor, width, height)) continue;
      const text = side === 'top' ? '顶' : '底';
      // Never stack fractal captions into successively more distant rows.
      // The marker carries the exact location when its one local slot is full.
      save(object, anchor, text, w => [{ x: Math.max(4, Math.min(width - w - 4, anchor.x - w / 2)), y: anchor.y + (side === 'top' ? -19 : 28) }]);
      continue;
    }
    // These paths already name the exact event vertex (SOS/LPS etc.). Keep
    // status in the tooltip and evidence list instead of a second caption.
    if (object.wyckoffBreakout && object.pointLabels?.length === points.length) continue;
    // Chan paths already convey their structure. Keep status captions short
    // near the endpoint; the complete name/count stays in the tooltip.
    const caption = object.elliott?.truncatedFifth ? '截短第五浪候选'
      : object.elliott?.multipleZigzag ? `${object.elliott.multipleZigzag.count === 2 ? '双重' : '三重'}锯齿候选`
      : object.elliott?.multipleZigzagPart ? `${object.elliott.multipleZigzagPart.wave}组成候选`
      : object.elliott?.diagonal ? `${object.elliott.diagonal.role === 'leading' ? '引导' : '终结'}型候选`
      : object.category === 'chan-stroke' ? (object.status === 'tentative' ? '末笔 · 待定' : '笔')
      : object.category === 'chan-segment' ? `${object.chanSegment?.level && object.chanSegment.level > 1 ? `${object.chanSegment.level}层` : ''}${object.status === 'tentative' ? '末段 · 待定' : '线段'}`
      : object.chanCandleCenter ? `${object.chanCandleCenter.interval}K线中枢`
      : object.chanMovement ? `${object.chanMovement.level}层走势候选`
      : object.chanExcursion ? chanExcursionCaption(object.chanExcursion)
      : object.label;
    const suffix = (object.type === 'horizontal' ? ` ${formatPrice(object.points[0].price)}` : '') + (state && drawingSnapshotSource(state, object).status === 'retained' ? ' · 沿用' : '');
    const text = (state?.objects ? `A${state.objects.findIndex(item => item.id === object.id) + 1} · ` : '') + caption + suffix;
    const anchor = object.type === 'rectangle' ? { x: Math.max(4, Math.min(...xs)), y: Math.min(...ys) }
      : object.type === 'horizontal' ? { x: width - 5, y: points[0].y } : points.at(-1)!;
    if (!inside(anchor, width, height)) continue;
    if (object.type === 'horizontal') {
      // Moving a price caption vertically can make it look attached to a
      // different level. Share the line's y coordinate and yield text if full.
      save(object, anchor, text, w => [{ x: width - w - 4, y: anchor.y - 4 }, { x: 4, y: anchor.y - 4 }], object.id, suffix);
      continue;
    }
    save(object, anchor, text, w => {
      const right = Math.max(4, Math.min(width - w - 4, anchor.x + 8)), left = Math.max(4, anchor.x - w - 8);
      return [-14, 28].flatMap(offset => [{ x: right, y: anchor.y + offset }, { x: left, y: anchor.y + offset }]);
    }, object.id, suffix);
  }
  const namedVertices = new Set<string>();
  for (const object of ordered) {
    if (fractalSide(object)) continue;
    const points = anchors.get(object.id);
    if (!points || object.pointLabels?.length !== points.length) continue;
    for (let i = 0; i < points.length; i++) {
      const anchor = points[i], text = object.pointLabels[i];
      if (!text || !inside(anchor, width, height)) continue;
      const identity = `${object.points[i].time}:${object.points[i].price}:${text}`;
      if (namedVertices.has(identity)) continue;
      namedVertices.add(identity);
      const neighbors = points.filter((_, n) => n === i - 1 || n === i + 1), high = neighbors.length && neighbors.every(p => p.y >= anchor.y);
      const offsets = high ? [-17, 28] : [28, -17];
      save(object, anchor, text, w => offsets.map(offset => ({ x: Math.max(4, Math.min(width - w - 4, anchor.x - w / 2)), y: anchor.y + offset })), `${object.id}:point:${i}`);
    }
  }
  return labels;
}
