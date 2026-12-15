import { nextCandleTime } from '../shared/market-intervals.ts';
import { createHash } from 'node:crypto';
import type { MarketData } from '../shared/types.ts';
import type { ChartPoint, ChartStructure, HarmonicRatio } from '../shared/chart.ts';
import { harmonicNames, harmonicRules, harmonicRatioMatches } from '../shared/harmonic.ts';
import { closedContinuousBars, type Pivot } from './market-geometry.ts';
import { atr } from '../shared/indicators.ts';
import { observedPivotWindows } from './pattern-observation.ts';
import { headShoulderPatterns } from './head-shoulders.ts';
import { trianglePatterns, wedgePatterns } from './triangles.ts';
import { doublePatterns } from './double-patterns.ts';
import { triplePatterns } from './triple-patterns.ts';
import { flagPatterns } from './flags.ts';
import { rectanglePatterns } from './rectangles.ts';
import { cupHandlePatterns } from './cup-handle.ts';
import { invertedCupHandlePatterns } from './inverted-cup-handle.ts';
import { roundingBottomPatterns } from './rounding-bottom.ts';
import { roundingTopPatterns } from './rounding-top.ts';
import { broadeningPatterns, diamondPatterns } from './envelope-patterns.ts';
import { patternGroups } from '../shared/pattern-groups.ts';
import { abcdPatterns } from './abcd.ts';
import { alternateAbcdPatterns } from './alternate-abcd.ts';
import { sharkPatterns, fiveZeroPatterns, threeDrivePatterns } from './advanced-harmonics.ts';
export { doublePatterns } from './double-patterns.ts';

const green = '#209d82', red = '#d95868';
const ratioText = (v: number) => v.toFixed(3);
const priceText = (v: number) => Number(v.toPrecision(12)).toString();
export type PatternResult = { structures: ChartStructure[]; evidence: string[]; limitations: string[]; score: number };

export function chartPatterns(market: MarketData, volatility: number): PatternResult {
  const doubles = doublePatterns(market, volatility), heads = headShoulderPatterns(market, volatility), triangles = trianglePatterns(market);
  // Keep complete patterns adjacent, including a flag's pole and two edges.
  const results = [doubles, triplePatterns(market), heads, triangles, wedgePatterns(market), flagPatterns(market), rectanglePatterns(market), cupHandlePatterns(market), invertedCupHandlePatterns(market), roundingBottomPatterns(market), roundingTopPatterns(market), broadeningPatterns(market), diamondPatterns(market)];
  const pairs = results.flatMap(result => patternGroups(result.structures))
    .sort((a, b) => a[0].confirmedAt - b[0].confirmedAt);
  const conflict = results.some(s => s.score > 0) && results.some(s => s.score < 0);
  return { structures: pairs.flat(), score: conflict ? 0 : results.reduce((best, s) => Math.abs(s.score) > Math.abs(best) ? s.score : best, 0),
    evidence: [...results.flatMap(s => s.evidence), ...(conflict ? ['当前价格形态的方向条件相反，保持中性，不累加成确定方向。'] : [])],
    limitations: results.flatMap(s => s.limitations) };
}

function detector(market: MarketData, method: string) {
  const bars = closedContinuousBars(market);
  const structures: ChartStructure[] = [];
  const point = (p: Pivot): ChartPoint => ({ time: bars[p.index].time, price: p.price });
  const add = (key: string, kind: ChartStructure['kind'], label: string, type: ChartStructure['type'], points: ChartPoint[], color: string, confirmedAt: number, factors: string[], convention: string, invalidation: string, status: ChartStructure['status']) => {
    const id = createHash('sha256').update(`${market.symbol}:${market.interval}:${method}:${key}`).digest('hex').slice(0, 18);
    structures.push({ id, kind, label, type, points, color, confirmedAt, status, score: 0, evidenceIds: points.map((_, i) => `structure:${id}:${i}`),
      explanation: factors.join('；'), basis: { method, factors, convention, invalidation } });
  };
  return { bars, structures, point, add };
}

// Mathematical references: https://harmonictrader.com/harmonic-patterns/
// gartley-pattern/, bat-pattern/, butterfly-pattern/, crab-pattern/, deep-crab-pattern/
// alternate-bat-pattern/; Cypher:
// https://www.tradingview.com/support/solutions/43000791680-cypher-harmonic-pattern-drawing-tool/
// No upstream images, prose, code or proprietary scanner are copied. Numerical
// tolerance and the scanning/invalidation rules below are Coink conventions.
export function harmonicPatterns(market: MarketData, _volatility?: number): PatternResult {
  const { bars, structures, point, add } = detector(market, '谐波形态'), scales = atr(bars);
  const convention = '连续已收盘K线、左右各2根确认的交替拐点；按当时已知前缀扫描连续XABCD；最小腿长取D确认时冻结ATR(14)的0.25倍与A绝对价1e-7的较大者，后续行情不重拟。固定目标比率相对容差5%，Gartley的CD/AB等长相对容差10%，区间边界不额外放宽；逐项实际比例与允许范围见明细，全部条件同时满足才列为比例候选。Bat采用AB/XA为0.382至小于0.618的本地范围；Butterfly仅取AD/XA约1.27的变体，Deep Crab的CD/BC采用2.24–3.618。Alternate Bat要求B不超过0.382、BC投射2–3.618、AD/XA约1.13且AB=CD扩展，不强制等于常见1.618。Cypher独立要求AB/XA为0.382–0.618、C越A且XC/XA为1.13–1.414、CD/XC约0.786，不套用其他类型的BC/AB或AD/XA。每个XABC按首次通过全部比例的D冻结；触及撤下边界后不以新的D复活同一XABC。';
  const retainedKeys = new Set<string>(), scores = new Map<string, number>();
  let matched = 0;
  for (const { group, observedIndex } of observedPivotWindows(bars, 5)) {
    const [x, a, b, c, d] = group, dir = x.kind === 'low' ? 1 : -1, volatility = scales[observedIndex];
    if (!(volatility !== null && volatility > 0)) continue;
    const xa = dir * (a.price - x.price), ab = dir * (a.price - b.price), bc = dir * (c.price - b.price), cd = dir * (c.price - d.price), ad = dir * (a.price - d.price);
    if (Math.min(xa, ab, bc, cd) <= Math.max(volatility * 0.25, Math.abs(a.price) * 1e-7)) continue;
    // All supported families keep B inside XA and D beyond B. Cypher's C
    // extends beyond A, unlike the retracing C in the other six families.
    if (!(ab < xa && dir * (b.price - d.price) > 0)) continue;
    const xc = dir * (c.price - x.price);
    const ratios = { ab: ab / xa, bc: bc / ab, cd: cd / bc, ad: ad / xa, equal: cd / ab, xc: xc / xa, dc: cd / xc };
    for (const family of Object.keys(harmonicRules) as (keyof typeof harmonicRules)[]) {
      const rule = harmonicRules[family];
      if (rule.cBeyondA ? dir * (c.price - a.price) <= 0 : dir * (a.price - c.price) <= 0) continue;
      if (rule.extension ? dir * (d.price - x.price) >= 0 : dir * (d.price - x.price) <= 0) continue;
      const measurements: HarmonicRatio[] = ([['AB/XA', 'ab'], ['BC/AB', 'bc'], ['CD/BC', 'cd'], ['AD/XA', 'ad'], ['CD/AB', 'equal'], ['XC/XA', 'xc'], ['CD/XC', 'dc']] as const)
        .flatMap(([name, key]) => rule[key] ? [{ name, value: ratios[key], ...rule[key]! }] : []);
      if (!measurements.every(r => harmonicRatioMatches(r.value, r))) continue;
      const boundary = rule.extension ? a.price - dir * xa * rule.ad!.maximum! : x.price;
      if (!Number.isFinite(boundary) || boundary <= 0) continue;
      // Freeze the first valid D before checking later survival. Otherwise a
      // breached XABC could silently resurrect at a later same-side D.
      const formationKey = `${family}:${x.index}:${a.index}:${b.index}:${c.index}`;
      if (retainedKeys.has(formationKey)) continue;
      retainedKeys.add(formationKey);
      // Extension patterns already cross X; remove at the frozen XA envelope.
      if (bars.slice(d.index + 1).some(bar => dir === 1 ? bar.low <= boundary : bar.high >= boundary)) continue;
      matched++;
      const observedAt = nextCandleTime(bars[observedIndex].time, market.interval), name = harmonicNames[family];
      const factors = [`${dir === 1 ? '看涨' : '看跌'} ${name} XABCD 比例候选；五个端点均来自确认拐点`, measurements.map(r => `${r.name}=${ratioText(r.value)}`).join('，'),
        ...(rule.cBeyondA ? ['C越过A；XC/XA按X至C的距离除以XA计算，D回撤使用CD/XC，不用AD/XA代替'] : family === 'alternate-bat' ? ['B回撤不超过XA的0.382，CD至少为BC的2倍；AB=CD须扩展，常见1.618不是本版本强制等式'] : []),
        `X=${priceText(x.price)}，A=${priceText(a.price)}，B=${priceText(b.price)}，C=${priceText(c.price)}，D=${priceText(d.price)}`, `D确认时ATR(14)=${priceText(volatility)}并冻结；最小腿长不受后续波动改变`, 'D右侧两根K线收盘后，形态几何才可观测；匹配比例不代表反转已确认'];
      const invalidation = rule.extension
        ? `后续影线${dir === 1 ? '跌至或跌破' : '升至或升破'}冻结XA扩展容差外沿${priceText(boundary)}则撤下；该边界取AD/XA允许上限${rule.ad!.maximum!.toFixed(4)}，是Coink本地撤下规则，不是通用止损。扩展型D本就越过X，不以越X判失效。`
        : `后续影线触及或越过X=${priceText(x.price)}则撤销该候选；D之后的反应、成交量和风险须另行判断。`;
      add(`${family}:${bars[x.index].time}:${bars[d.index].time}`, 'harmonic', `${dir === 1 ? '看涨' : '看跌'} ${name} 比例候选`, 'path', group.map(point), dir === 1 ? green : red, observedAt, factors, convention, invalidation, 'tentative');
      const structure = structures.at(-1)!;
      structure.pointLabels = ['X', 'A', 'B', 'C', 'D'];
      structure.harmonic = { family, evidence: { direction: dir === 1 ? 'bullish' : 'bearish', observedAt, formationScale: { atr: volatility, period: 14, closedAt: observedAt }, ratios: measurements, invalidation: { price: boundary, direction: dir === 1 ? 'below' : 'above', basis: rule.extension ? 'xa-envelope' : 'x' } } };
      scores.set(structure.id, bars.length - 1 - d.index <= 12 && Math.abs(bars.at(-1)!.close - d.price) <= volatility * 2 ? dir : 0);
    }
  }
  // Keep recent results per family so a requested older family cannot be lost
  // merely because another family occupied the global display budget.
  const abcd = abcdPatterns(market);
  const alternate = alternateAbcdPatterns(market);
  const advanced = [sharkPatterns(market), fiveZeroPatterns(market), threeDrivePatterns(market)];
  structures.push(...abcd.structures, ...alternate.structures, ...advanced.flatMap(r => r.structures));
  structures.sort((a, b) => a.confirmedAt - b.confirmedAt);
  matched += abcd.structures.length + alternate.structures.length + advanced.reduce((n, r) => n + r.structures.length, 0);
  const familyKey = (s: ChartStructure) => `${s.harmonic!.family}:${s.harmonic!.alternateAbcd?.projection.abMultiple ?? ''}`;
  const recent = structures.filter((s, i) => structures.slice(i + 1).filter(next => familyKey(next) === familyKey(s)).length < 4);
  const values = recent.map(s => scores.get(s.id) ?? 0), score = values.some(s => s > 0) && values.some(s => s < 0) ? 0 : values.findLast(s => s !== 0) ?? 0;
  return { structures: recent, score, evidence: matched ? [`当前连续样本找到${matched}个仍满足本地存续条件的谐波比例候选，每类最多保留最近4个。`, ...recent.slice(-2).map(s => s.explanation)] : ['当前连续已收盘样本没有同时满足全部比例及存续条件的谐波候选；未用普通连线替代。'], limitations: ['当前覆盖Gartley、Bat、Butterfly、Crab、Deep Crab、Alternate Bat、Cypher、独立标准AB=CD与1.27/1.618扩展AB=CD的明确本地比例范围；另覆盖Shark、5-0与三驱动的独立数值几何；并未覆盖全部变体，也不等同于原站私有扫描器。', 'Gartley/Bat/Cypher以触及X撤下；五点扩展型（含Alternate Bat）以冻结AD/XA容差外沿撤下，四点标准/扩展AB=CD以各自AB投射外沿撤下；该边界不是通用止损。候选方向仅表示终点附近潜在反应方向；匹配比例不证明反转或未来收益，远离终点或形成时间较久时不再提供方向倾向。', ...abcd.limitations, ...alternate.limitations, ...advanced.flatMap(r => r.limitations)] };
}

