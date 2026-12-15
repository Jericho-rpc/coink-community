import { nextCandleTime } from '../shared/market-intervals.ts';
import { createHash } from 'node:crypto';
import type { ChartPoint, ChartStructure, HarmonicGeometry, HarmonicRatio } from '../shared/chart.ts';
import type { MarketData } from '../shared/types.ts';
import { atr } from '../shared/indicators.ts';
import { harmonicNames, harmonicRatioMatches } from '../shared/harmonic.ts';
import { closedContinuousBars, type Pivot } from './market-geometry.ts';
import { observedPivotWindows, pivotPoint } from './pattern-observation.ts';
import type { PatternResult } from './pattern-analysis.ts';

// Independently implemented numerical geometry; no vendor scanner or artwork.
// Primary definitions and diagrams: harmonictrader.com/harmonic-patterns/
// shark-pattern/, 5-0/, three-drives-pattern/.
// Pivot confirmation, tolerances, symmetry and removal are local conventions.
type Family = 'shark' | '5-0' | 'three-drives';
type Zone = { low: number; high: number };
const zone = (a: number, b: number): Zone => ({ low: Math.min(a, b), high: Math.max(a, b) });
const intersect = (a: Zone, b: Zone): Zone | undefined => {
  const low = Math.max(a.low, b.low), high = Math.min(a.high, b.high);
  return low <= high ? { low, high } : undefined;
};
const inside = (price: number, z: Zone) => price >= z.low - 1e-10 && price <= z.high + 1e-10;
const near = (target: number) => ({ minimum: target * .95, maximum: target * 1.05 });
const ratio = (name: HarmonicRatio['name'], value: number, minimum: number, maximum: number): HarmonicRatio => ({ name, value, minimum, maximum });
const spread = (values: number[]) => Math.max(...values) / Math.min(...values);
const fmt = (value: number) => Number(value.toPrecision(10)).toString();
const common = '连续已收盘K线、左右各2根确认的交替拐点，排除同根双侧极值；按当时已知前缀扫描，真实端点间不得存在超出该腿端点的价格。最小腿长取终点确认时冻结ATR(14)的0.25倍与价格绝对值1e-7的较大者。首次通过几何条件的终点冻结；此后越过本地撤下边界不以新终点复活同一前缀。仅为几何候选，不确认反转。';
export const advancedHarmonicConventions: Record<Family, string> = {
  shark: common + 'Shark用0-X-A-B-C命名，A在0X内部，B越过X；AB/XA为1.13–1.618、BC/AB为1.618–2.24、XC/0X为0.886–1.13，三个区间均不额外放宽。完成区为X回撤0X与B投射AB两区间的交集；不能把XC/0X误写为0C/0X。后续严格越过两投射交集的外沿撤下，边界相等仍属允许范围。',
  '5-0': common + '5-0用X-A-B-C-D五点，前导0点不是必要端点；B越过X、C越过A。AB/XA为1.13–1.618，BC/AB为1.618–2.24，BC是最长腿；CD/BC取0.5并允许相对±5%的本地容差。分别计算C−方向×0.5BC与C−方向×AB；反向AB等长投射允许相对±5%，与半回撤区的交集及D是否落入交集独立列示。原定义未给两投射价差统一阈值，不把CD/AB强制为1，也不把无交集的几何候选称为完成区共位。后续严格越过0.525BC回撤外沿撤下，不套用X点边界。',
  'three-drives': common + '三驱动用0-1-A-2-B-3六点，三个驱动创新低或新高且两个修正点同向移动；第二驱动/第一修正与第三驱动/第二修正须同时接近同一个1.13、1.27或1.618倍，固定倍数相对±5%。三个驱动的价格长度和时间、两个修正的价格长度和时间，四组最大/最小均不超过本地1.25倍；时间按连续K线间隔计算，非原文固定数值。最终完成区用第二修正投射所选倍数±5%；后续严格越过投射外沿撤下。',
};

export const sharkPatterns = (market: MarketData) => scan(market, 'shark');
export const fiveZeroPatterns = (market: MarketData) => scan(market, '5-0');
export const threeDrivePatterns = (market: MarketData) => scan(market, 'three-drives');

function scan(market: MarketData, family: Family): PatternResult {
  const bars = closedContinuousBars(market), scales = atr(bars);
  const structures: ChartStructure[] = [], frozen = new Set<string>();
  const point = (p: Pivot): ChartPoint => pivotPoint(bars, p);
  for (const { group, observedIndex } of observedPivotWindows(bars, family === 'three-drives' ? 6 : 5)) {
    const scale = scales[observedIndex];
    if (!(scale !== null && scale > 0)) continue;
    const minimum = Math.max(scale * .25, Math.max(...group.map(p => Math.abs(p.price))) * 1e-7);
    const lengths = group.slice(1).map((p, i) => Math.abs(p.price - group[i].price));
    if (lengths.some(length => length <= minimum)) continue;
    // Retain the real extreme of every leg, including plateaus omitted by
    // strict pivot detection. No visual shortcut across an unrepresented high.
    if (group.slice(1).some((p, i) => bars.slice(group[i].index, p.index + 1).some(c =>
      c.high > Math.max(group[i].price, p.price) + 1e-10 || c.low < Math.min(group[i].price, p.price) - 1e-10))) continue;
    let direction: number, boundary: number, labels: string[], completion: Zone;
    let details: Pick<HarmonicGeometry, 'shark' | 'fiveZero' | 'threeDrives'>;
    let ratios: HarmonicRatio[], factors: string[], keySuffix = '';
    if (family === 'shark') {
      const [o, x, a, b, c] = group;
      direction = o.kind === 'low' ? 1 : -1;
      const [ox, xa, ab, bc] = lengths;
      if (!(direction * (a.price - o.price) > 0 && direction * (x.price - a.price) > 0 && direction * (b.price - x.price) > 0)) continue;
      ratios = [ratio('AB/XA', ab / xa, 1.13, 1.618), ratio('BC/AB', bc / ab, 1.618, 2.24), ratio('XC/0X', direction * (x.price - c.price) / ox, .886, 1.13)];
      if (!ratios.every(r => harmonicRatioMatches(r.value, r))) continue;
      const oxZone = zone(x.price - direction * ox * .886, x.price - direction * ox * 1.13);
      const abZone = zone(b.price - direction * ab * 1.618, b.price - direction * ab * 2.24);
      const overlap = intersect(oxZone, abZone);
      if (!overlap || !inside(c.price, overlap)) continue;
      completion = overlap; boundary = direction === 1 ? overlap.low : overlap.high; labels = ['0', 'X', 'A', 'B', 'C'];
      details = { shark: { legs: { ox, xa, ab, bc }, projections: { ox: oxZone, ab: abZone }, completionZone: completion } };
      factors = ['五点命名为0-X-A-B-C，终点是C；A在0X内部，B越过X', `完成区${fmt(completion.low)}–${fmt(completion.high)}为0X回撤与AB投射交集；不是已验证反转区`];
    } else if (family === '5-0') {
      const [x, a, b, c, d] = group;
      direction = x.kind === 'low' ? 1 : -1;
      const [xa, ab, bc, cd] = lengths;
      if (!(direction * (x.price - b.price) > 0 && direction * (c.price - a.price) > 0 && bc >= Math.max(xa, ab, cd))) continue;
      ratios = [ratio('AB/XA', ab / xa, 1.13, 1.618), ratio('BC/AB', bc / ab, 1.618, 2.24), { name: 'CD/BC', value: cd / bc, ...near(.5) }];
      if (!ratios.every(r => harmonicRatioMatches(r.value, r))) continue;
      const halfRetracement = c.price - direction * bc * .5, reciprocalPrice = c.price - direction * ab;
      const halfZone = zone(c.price - direction * bc * .475, c.price - direction * bc * .525);
      const reciprocalZone = zone(c.price - direction * ab * .95, c.price - direction * ab * 1.05);
      const overlap = intersect(halfZone, reciprocalZone), terminalInside = !!overlap && inside(d.price, overlap);
      completion = halfZone; boundary = c.price - direction * bc * .525; labels = ['X', 'A', 'B', 'C', 'D'];
      details = { fiveZero: { legs: { xa, ab, bc, cd }, halfRetracement, reciprocalPrice, reciprocalRatio: cd / ab, halfZone, reciprocalZone,
        confluence: { relativeGap: Math.abs(halfRetracement - reciprocalPrice) / ab, tolerance: .05, ...(overlap ? { overlap } : {}), terminalInside } } };
      factors = ['B越过X、C越过A，BC为最长腿；前导0点不是必需端点', `BC半回撤价${fmt(halfRetracement)}，反向AB等长投射${fmt(reciprocalPrice)}，CD/AB=${fmt(cd / ab)}`,
        terminalInside ? 'D同时落入半回撤与反向等长容差交集；只是本地数学共位' : '仅满足半回撤几何；D未落入两投射容差交集，不能称为完成区共位'];
    } else {
      direction = group[0].kind === 'high' ? 1 : -1;
      if (!(direction * (group[0].price - group[2].price) > 0 && direction * (group[1].price - group[3].price) > 0 && direction * (group[3].price - group[5].price) > 0
        && direction * (group[2].price - group[4].price) > 0)) continue;
      const durations = group.slice(1).map((p, i) => p.index - group[i].index);
      const drives = [0, 2, 4].map(i => ({ length: lengths[i], bars: durations[i] }));
      const corrections = [1, 3].map(i => ({ length: lengths[i], bars: durations[i] }));
      const symmetry = { drivePrice: spread(drives.map(l => l.length)), correctionPrice: spread(corrections.map(l => l.length)),
        driveTime: spread(drives.map(l => l.bars)), correctionTime: spread(corrections.map(l => l.bars)), maximum: 1.25 };
      if ([symmetry.drivePrice, symmetry.correctionPrice, symmetry.driveTime, symmetry.correctionTime].some(r => r > symmetry.maximum + 1e-10)) continue;
      const actual = [lengths[2] / lengths[1], lengths[4] / lengths[3]];
      const multiple = ([1.13, 1.27, 1.618] as const).find(m => actual.every(v => harmonicRatioMatches(v, near(m))));
      if (multiple === undefined) continue;
      ratios = [{ name: '第二驱动/第一修正', value: actual[0], ...near(multiple) }, { name: '第三驱动/第二修正', value: actual[1], ...near(multiple) }];
      const b = group[4];
      completion = zone(b.price - direction * lengths[3] * multiple * .95, b.price - direction * lengths[3] * multiple * 1.05);
      boundary = b.price - direction * lengths[3] * multiple * 1.05; labels = ['0', '1', 'A', '2', 'B', '3']; keySuffix = ':' + multiple;
      details = { threeDrives: { multiple, drives, corrections, symmetry, completionZone: completion } };
      factors = [`六点0-1-A-2-B-3，三个驱动持续创新${direction === 1 ? '低' : '高'}；连续两次投射均接近${multiple}倍`,
        `驱动价格/时间最大最小比${fmt(symmetry.drivePrice)}/${fmt(symmetry.driveTime)}；修正价格/时间比${fmt(symmetry.correctionPrice)}/${fmt(symmetry.correctionTime)}，均不超过本地1.25倍`,
        `第三驱动完成区${fmt(completion.low)}–${fmt(completion.high)}仅为比例容差区`];
    }
    if (!(boundary > 0 && Number.isFinite(boundary))) continue;
    const terminal = group.at(-1)!;
    const key = family + ':' + group.slice(0, -1).map(p => bars[p.index].time).join(':') + keySuffix;
    if (frozen.has(key)) continue;
    frozen.add(key); // Freeze before future survival, including confirmation bars.
    const crossed = (value: number) => direction * (value - boundary) < -1e-10;
    if (bars.slice(terminal.index + 1).some(c => crossed(direction === 1 ? c.low : c.high))) continue;
    const observedAt = nextCandleTime(bars[observedIndex].time, market.interval), points = group.map(point);
    const id = createHash('sha256').update(`${market.symbol}:${market.interval}:${key}:${points.at(-1)!.time}`).digest('hex').slice(0, 18);
    const invalidation = `后续影线严格${direction === 1 ? '跌破' : '升破'}冻结边界${fmt(boundary)}撤下，边界相等仍在容差内；这是本地候选撤下规则，不是通用交易止损。`;
    factors.push(ratios.map(r => `${r.name}=${fmt(r.value)}`).join('，'), `终点${labels.at(-1)}右侧两根收盘后于${new Date(observedAt * 1000).toISOString()}可观测，ATR(14)=${fmt(scale)}并冻结`, '几何与比例符合不代表反转已确认，不生成目标价或胜率');
    structures.push({ id, kind: 'harmonic', type: 'path', points, pointLabels: labels,
      label: `${direction === 1 ? '看涨' : '看跌'} ${harmonicNames[family]} 结构候选`, color: direction === 1 ? '#209d82' : '#d95868', status: 'tentative', score: 0, confirmedAt: observedAt,
      explanation: factors.join('；'), evidenceIds: points.map((_, i) => `structure:${id}:${i}`),
      basis: { method: '谐波形态', convention: advancedHarmonicConventions[family], factors, invalidation },
      harmonic: { family, ...details, evidence: { direction: direction === 1 ? 'bullish' : 'bearish', observedAt,
        ratios, formationScale: { atr: scale, period: 14, closedAt: observedAt },
        invalidation: { price: boundary, direction: direction === 1 ? 'below' : 'above', basis: family === 'shark' ? 'shark-envelope' : family === '5-0' ? 'bc-retracement' : 'drive-projection', inclusive: false } } } });
  }
  return { structures, score: 0, evidence: structures.length ? structures.slice(-2).map(s => s.explanation) : [`当前连续样本没有满足${harmonicNames[family]}全部本地几何及存续条件的候选。`],
    limitations: [advancedHarmonicConventions[family]] };
}
