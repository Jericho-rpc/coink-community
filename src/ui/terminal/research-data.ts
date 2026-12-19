import type { AgentRecord } from '../../../shared/agent';
import { steps } from '../../../shared/market-study.ts';
export type Series = {
  id: string;
  market: string;
  unit: string;
  interval: string;
  oi: boolean;
  points: { time: number; value: number }[];
};
type Evidence = AgentRecord['evidence'][number];
// The server can store an excerpt instead of the payload. Never interpolate the omitted rows.
export function seriesFor(item: Evidence): Series | undefined {
  if (!['get_candles', 'get_open_interest'].includes(item.name) || !item.data.startsWith('{')) return;
  try {
    const obj = JSON.parse(item.data),
      oi = item.name === 'get_open_interest';
    if (typeof obj.market !== 'string' || !obj.market || obj.gaps?.length) return;
    let interval = '',
      unit = '';
    const points: Series['points'] = [];
    if (oi) {
      if (!Array.isArray(obj.values)) return;
      for (const fact of obj.values) {
        if (fact.metric !== 'inspect:oi' || fact.market !== obj.market) continue;
        const pair = /^(\d+(?:\.\d+)?(?:e[+-]?\d+)?) ([A-Za-z0-9]{1,20})$/.exec(fact.value),
          tf = fact.label.split(' · ').at(-1);
        if (!pair || !tf || (unit && pair[2] !== unit) || (interval && tf !== interval)) return;
        unit = pair[2];
        interval = tf;
        points.push({ time: fact.from, value: Number(pair[1]) });
      }
    } else {
      if (!Array.isArray(obj.candles) || (obj.count != null && obj.count !== obj.candles.length)) return;
      interval = obj.tf;
      unit = typeof obj.unit === 'string' ? obj.unit : '';
      for (const bar of obj.candles) {
        if (!Array.isArray(bar) || bar.length < 5 || !(bar[4] > 0)) return;
        points.push({ time: bar[0], value: bar[4] });
      }
    }
    const step = steps[interval as keyof typeof steps];
    if (
      typeof interval !== 'string' ||
      !Number.isFinite(step) ||
      step <= 0 ||
      points.length < 2 ||
      points.length > 500
    )
      return;
    points.sort((a, b) => a.time - b.time);
    if (
      points.some(
        (p, i) =>
          !Number.isFinite(p.value) ||
          !Number.isSafeInteger(p.time) ||
          p.time < 1e11 ||
          p.time > 8640000000000000 ||
          (i > 0 && p.time - points[i - 1].time !== step),
      )
    )
      return;
    return { id: item.id, market: obj.market, interval, unit, oi, points };
  } catch {
    return;
  }
}
export function comparable(a: Series, b: Series) {
  return (
    a.oi !== b.oi &&
    a.market === b.market &&
    a.interval === b.interval &&
    a.points.length === b.points.length &&
    a.points.every((p, i) => p.time === b.points[i].time)
  );
}
