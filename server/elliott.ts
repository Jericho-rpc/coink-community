import { nextCandleTime } from '../shared/market-intervals.ts';
import { createHash } from 'node:crypto';
import type { MarketData } from '../shared/types.ts';
import type { ChartStructure, ElliottGeometry, ElliottSubdivisionGeometry } from '../shared/chart.ts';
import { elliottSubdivisionLabel, elliottSubdivisionParentName } from '../shared/elliott-labels.ts';
import { atr } from '../shared/indicators.ts';
import { alternatingPivots, closedContinuousBars, findPivots, type Pivot } from './market-geometry.ts';
import { observedPivotWindows, pivotPoint } from './pattern-observation.ts';
import type { PatternResult } from './pattern-analysis.ts';
import { elliottSubdivisions } from './elliott-subdivisions.ts';
import { elliottFlatPatterns } from './elliott-flat.ts';
import { elliottTrianglePatterns } from './elliott-triangle.ts';
import { elliottZigzagPatterns } from './elliott-zigzag.ts';
import { elliottDiagonalPatterns } from './elliott-diagonal.ts';
import { elliottMultipleZigzagPatterns } from './elliott-multiple-zigzag.ts';
import { elliottTruncatedPatterns } from './elliott-truncated.ts';

type Candidate = { turns: Pivot[]; width: 2 | 5 | 10; observedIndex: number; scale: number; parent?: Candidate };
const lengths = (turns: Pivot[]) => turns.slice(1).map((p, i) => Math.abs(p.price - turns[i].price));
const key = (turns: Pivot[]) => turns.map(p => p.index).join(':');
const latest = (a: Candidate, b: Candidate) => b.turns.at(-1)!.index - a.turns.at(-1)!.index || a.observedIndex - b.observedIndex;
const fmt = (v: number) => Number(v.toPrecision(12)).toString();

// Necessary outer price rules, not full internal Elliott subdivisions:
// https://chartschool.stockcharts.com/table-of-contents/market-analysis/elliott-wave-analysis-articles/identifying-elliott-wave-patterns
export function elliottPatterns(market: MarketData, _volatility?: number): PatternResult {
  const bars = closedContinuousBars(market), scales = atr(bars);
  const structures: ChartStructure[] = [], impulses = new Map<string, Candidate>(), corrections = new Map<string, Candidate>();
  const point = pivotPoint.bind(null, bars);
  const convention = '只用连续已收盘K线，分别按左右各2、5、10根确认的拐点，在当时可知的交替序列中扫描；同根双向极值因先后未知而排除。每个候选在末端点右侧确认K线收盘时冻结ATR(14)，单腿至少0.25倍该ATR，区间内影线不得越过该腿端点。2浪不完全回撤1浪、3浪不为1/3/5中严格最短、4浪不触及1浪区域，5浪超过3浪。ABC从同尺度、相同六端点的1–5候选接续，B未越5端点、C越A且未越1浪起点。末端替换不回写较早候选，ABC独立选择，不被较新1–5遮掉。仅扫描非截短、非对角线外层必要条件，不以斐波那契常见比例为硬规则；拐点宽度不是艾略特浪级。';
  const epsilon = (turns: Pivot[], scale: number) => Math.max(Number.EPSILON * 32 * Math.max(...turns.map(p => Math.abs(p.price))), scale * 1e-8);
  const boundedLegs = (turns: Pivot[], tolerance: number) => turns.slice(1).every((p, i) => {
    const a = turns[i], low = Math.min(a.price, p.price), high = Math.max(a.price, p.price);
    return bars.slice(a.index, p.index + 1).every(c => c.low >= low - tolerance && c.high <= high + tolerance);
  });
  const retain = (map: Map<string, Candidate>, identity: string, candidate: Candidate) => {
    const previous = map.get(identity);
    if (!previous || candidate.observedIndex < previous.observedIndex) map.set(identity, candidate);
  };
  for (const width of [2, 5, 10] as const) {
    const sameWidth = new Map<string, Candidate>();
    for (const { group: turns, observedIndex } of observedPivotWindows(bars, 6, width)) {
      const scale = scales[observedIndex];
      if (!(scale !== null && scale > 0)) continue;
      const e = epsilon(turns, scale), dir = turns[0].kind === 'low' ? 1 : -1, price = turns.map(p => dir * p.price), leg = lengths(turns);
      if (leg.some(v => v < scale * .25) || !boundedLegs(turns, e)) continue;
      if (!(price[2] > price[0] + e && price[3] > price[1] + e && price[4] > price[1] + e && price[5] > price[3] + e)) continue;
      if (leg[2] + e < Math.min(leg[0], leg[4])) continue;
      const candidate: Candidate = { turns, width, observedIndex, scale }, identity = key(turns);
      sameWidth.set(identity, candidate);
      retain(impulses, identity, candidate);
    }
    for (const { group, observedIndex } of observedPivotWindows(bars, 9, width)) {
      const parent = sameWidth.get(key(group.slice(0, 6))), turns = group.slice(5), scale = scales[observedIndex];
      if (!parent || !(scale !== null && scale > 0)) continue;
      const e = epsilon(turns, scale), dir = parent.turns[0].kind === 'low' ? 1 : -1;
      if (lengths(turns).some(v => v < scale * .25) || !boundedLegs(turns, e)) continue;
      const [start, a, b, c] = turns.map(p => dir * p.price);
      if (!(a < start - e && b < start - e && b > a + e && c < a - e && c > dir * parent.turns[0].price + e)) continue;
      retain(corrections, `${key(parent.turns)}:${key(turns)}`, { turns, width, observedIndex, scale, parent });
    }
  }
  const id = (kind: ChartStructure['kind'], turns: Pivot[], parentId = '') => createHash('sha256')
    .update(`${market.symbol}:${market.interval}:${kind}:${turns.map(p => bars[p.index].time).join(':')}${parentId ? ':' + parentId : ''}`).digest('hex').slice(0, 18);
  const add = (kind: ChartStructure['kind'], label: string, candidate: Candidate, pointLabels: string[], factors: string[], parent?: ChartStructure) => {
    const { turns, width, observedIndex, scale } = candidate, points = turns.map(point), identity = id(kind, turns, parent?.id), known = nextCandleTime(bars[observedIndex].time, market.interval);
    const leg = lengths(turns), impulse = kind === 'elliott-impulse';
    const elliott: ElliottGeometry = { kind: impulse ? 'impulse-outer' : 'abc-outer', direction: turns[0].kind === 'low' ? 'up' : 'down',
      pivotWidth: width, observedAt: known, formationScale: { atr: scale, period: 14, closedAt: known }, legLengths: leg,
      ratios: impulse ? [{ name: '2/1', value: leg[1] / leg[0] }, { name: '4/3', value: leg[3] / leg[2] }]
        : [{ name: 'B/A', value: leg[1] / leg[0] }, { name: 'C/A', value: leg[2] / leg[0] }],
      ...(parent ? { parent: { id: parent.id, start: { ...parent.points[0] }, end: { ...parent.points[5] }, observedAt: parent.confirmedAt } } : {}) };
    elliott.subdivisions = elliottSubdivisions(bars, turns, width, observedIndex, market.interval, impulse);
    const matched = elliott.subdivisions.legs.filter(leg => leg.state === 'matched').length;
    factors.push(`一级内部必要条件${matched}/${elliott.subdivisions.legs.length}段匹配（${elliott.subdivisions.expected.join('-')}）；只使用外层首次可观测前缀，未解析不等于结构必然无效，更深细分未知`);
    const structure: ChartStructure = { id: identity, kind, label, type: 'path', points, pointLabels, color: '#8b72cf', status: 'tentative', score: 0,
      confirmedAt: known, evidenceIds: points.map((_, n) => `structure:${identity}:${n}`), explanation: factors.join('；'), elliott,
      basis: { method: '波浪理论', convention, factors: [...factors, `形成时ATR(14)=${fmt(scale)}；最小腿长=${fmt(scale * .25)}；可观测时间${new Date(known * 1000).toISOString()}，后续波动不重新拟合该容差`],
        invalidation: `每个端点须等待右侧${width}根K线收盘才可观测，这里的确认时间只表示几何可观测，不是浪型确认。保留的外层候选是历史几何：后续新极值可能要求其他计数，不改写原端点和冻结ATR；不能据此认定5浪/调整终结或后续反转。内部只核对额外一层必要价格条件，更深细分与更大级别未知，不外推未来端点。` } };
    structures.push(structure);
    return structure;
  };
  const addImpulse = (candidate: Candidate, contextOnly = false) => {
    const existing = structures.find(s => s.id === id('elliott-impulse', candidate.turns));
    if (existing) return existing;
    const { turns, width } = candidate, leg = lengths(turns), direction = turns[0].kind === 'low' ? '上行' : '下行';
    return add('elliott-impulse', contextOnly ? `${direction}1–5候选 · ABC原上下文` : `${direction}1–5外层候选`, candidate, ['0', '1', '2', '3', '4', '5'], [
      ...(contextOnly ? ['这条较早路径仅保留该ABC的原1–5上下文，不与另一个较新1–5串接，也不声称仍为唯一计数'] : []),
      `${direction}1–5外层候选；六端点均为左右各${width}根K线确认的真实高低点`,
      `1/3/5浪价格幅度${[leg[0], leg[2], leg[4]].map(fmt).join(' / ')}，3浪不是严格最短；2/1回撤${(leg[1] / leg[0] * 100).toFixed(2)}%，4/3回撤${(leg[3] / leg[2] * 100).toFixed(2)}%`,
      `2浪未触及起点${fmt(turns[0].price)}；4浪未触及1浪终点${fmt(turns[1].price)}；5浪超过3浪终点${fmt(turns[3].price)}`,
      '外层必要价格条件通过；内部5-3-5-3-5逐段核验结果见依据表，只增加一层必要价格条件，更深结构与更大级别未知，不能认定为已确认推动浪或终结信号',
    ]);
  };
  const chosen = [...impulses.values()].sort(latest)[0], correction = [...corrections.values()].sort(latest)[0];
  if (chosen) addImpulse(chosen);
  if (correction) {
    // An ABC belongs to its own observed predecessor, not whichever impulse is
    // latest now. Keep that parent so the numbered context remains inspectable.
    const parent = addImpulse(impulses.get(key(correction.parent!.turns))!, true), parts = lengths(correction.turns);
    add('elliott-correction', 'ABC外层调整候选', correction, ['5', 'A', 'B', 'C'], [
      `接续同一六端点1–5候选的${correction.turns[0].kind === 'high' ? '下行' : '上行'}ABC外层候选，B未越过5浪端点，C超过A端点且未越本次1浪起点`,
      `A/B/C价格幅度${parts.map(fmt).join(' / ')}，B/A=${(parts[1] / parts[0]).toFixed(3)}，C/A=${(parts[2] / parts[0]).toFixed(3)}`,
      '外层三段几何通过；A/C五段、B三段的一级内部核验见依据表，更深结构未知，不声称已确认锯齿调整，不包含平台、三角形和组合调整',
    ], parent);
  }
  const flats = elliottFlatPatterns(market);
  const triangles = elliottTrianglePatterns(market);
  const zigzags = elliottZigzagPatterns(market);
  const diagonals = elliottDiagonalPatterns(market);
  const multiples = elliottMultipleZigzagPatterns(market);
  const truncated = elliottTruncatedPatterns(market);
  for (const zigzag of zigzags.structures) {
    const context = structures.find(s => s.kind === 'elliott-correction' && s.confirmedAt <= zigzag.confirmedAt
      && JSON.stringify(s.points) === JSON.stringify(zigzag.points));
    // The independent scan does not require this predecessor. Preserve it
    // only when the exact same contextual ABC was already knowable then.
    if (context?.elliott?.parent) zigzag.elliott!.parent = structuredClone(context.elliott.parent);
  }
  structures.push(...flats.structures, ...triangles.structures, ...zigzags.structures, ...diagonals.structures, ...multiples.structures, ...truncated.structures);
  for (const parent of multiples.structures) for (const part of parent.elliott!.multipleZigzag!.parts) {
    const composite = parent.elliott!.multipleZigzag!, identity = `${parent.id}:part:${part.wave}`;
    const lengths = part.points.slice(1).map((p, i) => Math.abs(p.price - part.points[i].price));
    structures.push({ id: identity, kind: 'elliott-zigzag-part', type: 'path', points: structuredClone(part.points),
      pointLabels: ['0', 'A', 'B', 'C'].map((label, i) => i ? `${part.wave}.${label}` : ''),
      label: `${composite.count === 2 ? '双重' : '三重'}锯齿${part.wave}浪组成候选`, color: '#ac7cba', status: 'tentative', score: 0,
      confirmedAt: parent.confirmedAt, evidenceIds: part.points.map((_, i) => `structure:${identity}:${i}`),
      explanation: `属于固定${parent.id}的${part.wave}组成浪；真实ABC和一级5-3-5全部匹配，端点、ATR和内部证据冻结于该组成自身首次可观测时点；外层归属直到${new Date(parent.confirmedAt * 1000).toISOString()}才可观测。`,
      elliott: { kind: 'zigzag-outer', direction: part.points[3].price > part.points[0].price ? 'up' : 'down',
        pivotWidth: part.pivotWidth, observedAt: part.observedAt, formationScale: structuredClone(part.formationScale),
        legLengths: lengths, ratios: [{ name: 'B/A', value: lengths[1] / lengths[0] }, { name: 'C/A', value: lengths[2] / lengths[0] }],
        subdivisions: structuredClone(part.subdivisions), multipleZigzagPart: { parentId: parent.id, count: composite.count, wave: part.wave, parentDirection: parent.elliott!.direction, associatedAt: parent.confirmedAt } },
      basis: { method: '波浪理论', convention: parent.basis!.convention,
        factors: [`外层归属${parent.id}；组成浪${part.wave}；该组成首次可观测${new Date(part.observedAt * 1000).toISOString()}`, `形成时ATR(14)=${fmt(part.formationScale.atr)}；价格浮点容差${fmt(part.priceTolerance)}`],
        invalidation: '组成的历史证据冻结于自身首次可观测前缀；归属另在整个多重结构可观测时建立，不能倒称当时已知后续组合，不能跨父路径替代。' } });
  }
  for (const parent of [...structures]) {
    const geometry = parent.elliott;
    if (!geometry?.subdivisions) continue;
    for (const leg of geometry.subdivisions.legs) {
      const match = leg.match;
      if (!match) continue;
      const identity = `${parent.id}:sub:${leg.wave}`, points = structuredClone(match.points);
      const subpath: ElliottSubdivisionGeometry = { parentId: parent.id, parentKind: geometry.kind, parentDirection: geometry.direction,
        ...(geometry.flat ? { flatVariant: geometry.flat.variant } : {}),
        ...(geometry.triangle ? { triangleVariant: geometry.triangle.variant, triangleRunning: geometry.triangle.running, triangleBarrierSide: geometry.triangle.barrierSide } : {}),
        ...(geometry.diagonal ? { diagonalRole: geometry.diagonal.role, diagonalVariant: geometry.diagonal.variant } : {}),
        ...(geometry.truncatedFifth ? { truncatedFifth: true } : {}),
        ...(geometry.multipleZigzagPart ? { multipleZigzagPart: structuredClone(geometry.multipleZigzagPart) } : {}),
        wave: leg.wave, checkedAt: Math.max(parent.confirmedAt, geometry.subdivisions.checkedAt), expected: leg.expected, match: structuredClone(match) };
      structures.push({ id: identity, kind: 'elliott-subdivision', type: 'path', points,
        pointLabels: match.pointLabels.map((name, index) => index ? `${geometry.multipleZigzagPart ? geometry.multipleZigzagPart.wave + '.' : ''}${leg.wave}.${name}` : ''),
        label: elliottSubdivisionLabel(subpath), color: '#ac7cba', status: 'tentative', score: 0,
        confirmedAt: Math.max(parent.confirmedAt, geometry.subdivisions.checkedAt), evidenceIds: points.map((_, index) => `structure:${identity}:${index}`),
        elliottSubdivision: subpath,
        explanation: `属于固定外层路径${parent.id}的${leg.wave}浪；${leg.expected}段必要价格条件匹配，端点不跨越所属外层腿；不确认更深细分或浪型终结`,
        basis: { method: '波浪理论', convention: '外层首次可观测前缀内，按小于外层宽度的1/2/5根确认拐点逐段核验；首尾必须等于外层腿端点，不跳过已知交替拐点，双侧同根极值因顺序未知而不采用。五段只核对非截短推动外层必要条件，三段只核对非平台三段必要条件；非完整递归浪型识别。',
          factors: [`${elliottSubdivisionParentName(subpath)}，外层归属${parent.id}，${leg.wave}浪`, `内部拐点宽度${match.pivotWidth}；实际端点${points.length}个；内部可观测${new Date(match.observedAt * 1000).toISOString()}；归属核验${new Date(subpath.checkedAt * 1000).toISOString()}`],
          invalidation: '该子路径随所属外层首次观测一起冻结，只核验一层必要条件；后续计数改变不回写此历史证据，不生成目标、胜率或反转确认。' } });
    }
  }
  const turns = alternatingPivots(findPivots(bars)).slice(-8);
  if (turns.length >= 2) {
    const points = turns.map(point), identity = id('swing', turns), known = nextCandleTime(bars[turns.at(-1)!.index + 2].time, market.interval);
    structures.push({ id: identity, kind: 'swing', label: '确认摆动 · 非浪型计数', type: 'path', points, pointLabels: [], color: '#8b72cf', status: 'tentative', score: 0,
      confirmedAt: known, evidenceIds: points.map((_, n) => `structure:${identity}:${n}`), explanation: '交替连接确认拐点，同向保留更极端者；摆动不等同于缠论笔、线段或已确认艾略特浪型',
      basis: { method: '波浪理论', convention: '连续已收盘K线，左右各2根确认；同根双向拐点因先后未知而排除；展示当前交替链最近8点',
        factors: ['这里只展示实际价格转折，不进行浪型编号；同向更强拐点会更新当前摆动链，不表示原点从未可观测'], invalidation: '当前摆动链会随已确认新拐点更新，不用于确认推动浪、调整浪、趋势反转或买卖点。' } });
  }
  return { structures, score: 0,
    evidence: [chosen ? `按三个拐点宽度的当时可知前缀找到${impulses.size}组1–5外层候选、${corrections.size}组接续ABC外层候选；展示终点最近的1–5、独立最近ABC及其原1–5上下文，平台另行分类，不代表唯一计数。`
      : '当前连续样本未找到同时满足端点极值、形成时ATR幅度、2浪、3浪及4浪约束的普通非截短1–5外层候选；截短另行核验，不强行编号。', ...flats.evidence, ...triangles.evidence, ...zigzags.evidence, ...diagonals.evidence, ...multiples.evidence, ...truncated.evidence, ...structures.filter(s => s.kind !== 'swing').map(s => s.explanation)],
    limitations: ['编号图形只验证必要价格条件，均保持候选与中性；不据5浪/ABC外形直接给出做多、做空或反转倾向。依据表明确逐段一级核验，未匹配不等于浪型必然无效，更深子浪与更大级别未知。',
      '目前支持非截短普通1–5、普通推动的截短第五浪、接续ABC、独立简单锯齿及普通/扩散/奔走平台候选；截短必须第5腿一级五段匹配，其他腿逐段报告；独立锯齿仅在一级5-3-5三腿均匹配时输出；分别核对一级5-3-5-3-5、5-3-5、3-3-5必要条件，不等同于完整递归浪型识别。三角调整另核对一级3-3-3-3-3；对角线独立要求五腿一级细分全部匹配，位置仍未知。双重/三重锯齿仅有限解析各组成及X全部为简单5-3-5的情况。内部复合三段与嵌套三角、更深递归、扩展、截短对角线与其他组合调整尚未实现。',
      ...flats.limitations, ...triangles.limitations, ...zigzags.limitations, ...diagonals.limitations, ...multiples.limitations, ...truncated.limitations,
      '候选端点与ATR在首次可观测时冻结；后续计数可以不同，历史几何保留不表示计数仍是当前唯一解释。样本边界以最近连续已收盘区间为限，三个拐点宽度不代表正式艾略特浪级。'] };
}
