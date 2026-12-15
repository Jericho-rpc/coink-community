export {ALERT_LABELS,needsValue,describeAlert} from '../shared/alert-labels';
import type { AlertClause } from '../shared/types';
import { lineExtentNames, type LineExtent, type LinePoint } from '../shared/line-geometry';
export function copiedLineAlert(line: { first: LinePoint; second: LinePoint; extent: LineExtent; kind: 'horizontal' | 'trend' }): { title: string; conditions: AlertClause[] } {
  return line.kind === 'horizontal'
    ? { title: '价格上穿手绘无限水平线', conditions: [{ condition: 'cross_above', value: line.first.price }] }
    : { title: `价格上穿手绘${lineExtentNames[line.extent]}`, conditions: [{ condition: 'trendline_cross_above', trendline: { start: line.first, end: line.second, extent: line.extent } }] };
}
