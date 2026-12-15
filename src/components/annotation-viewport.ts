import type { AiDrawing, ChartPoint } from '../../shared/chart';
import { chanExcursionWitnesses } from '../../shared/chan-excursion';
import { fractalSide } from './ai-drawing-labels';

export type AnnotationExtent = { prices: number[]; times: number[] };

/** Finite rendered geometry only; horizontal prices have no time constraint. */
export function annotationExtent(objects: AiDrawing[]): AnnotationExtent {
  const extent: AnnotationExtent = { prices: [], times: [] };
  const add = (point: ChartPoint) => {
    if (Number.isFinite(point.price)) extent.prices.push(point.price);
    if (Number.isFinite(point.time)) extent.times.push(point.time);
  };
  for (const object of objects) {
    if (object.hidden) continue;
    if (fractalSide(object)) {
      if (object.points[0]) add(object.points[0]);
    } else if (object.gannSquareNine) {
      const square = object.gannSquareNine;
      for (const level of square.levels) {
        if (square.direction !== 'above' && level.lower !== null) add({ time: square.fromTime, price: level.lower });
        if (square.direction !== 'below') add({ time: square.toTime, price: level.upper });
      }
      extent.times.push(square.fromTime, square.toTime);
    } else if (object.gannTimeCycles) {
      const cycles = object.gannTimeCycles;
      for (const event of cycles.events) add({ time: event.time, price: cycles.anchor.point.price });
    } else if (object.gannBox) {
      const box = object.gannBox;
      box.anchors.forEach(add);
      extent.prices.push(...box.priceLevels.map(level => level.price));
      extent.times.push(...box.timeLevels.map(level => level.time));
    } else if (object.type === 'horizontal') {
      if (object.points[0]) extent.prices.push(object.points[0].price);
    } else {
      object.points.forEach(add);
    }
    if (object.chanExcursion) chanExcursionWitnesses(object.chanExcursion).forEach(witness => add(witness.point));
    if (object.elliott?.triangle) [...object.elliott.triangle.ac, ...object.elliott.triangle.bd].forEach(add);
    if (object.elliott?.diagonal) [...object.elliott.diagonal.oneThree, ...object.elliott.diagonal.twoFour].forEach(add);
  }
  return { prices: extent.prices.filter(Number.isFinite), times: extent.times.filter(Number.isFinite) };
}
