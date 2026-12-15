import { nextCandleTime } from '../shared/market-intervals.ts';
import { createHash } from 'node:crypto';
import type { MarketData } from '../shared/types.ts';
import type { ChanSegmentGeometry, ChartPoint, ChartStructure } from '../shared/chart.ts';
import { recursiveChanSegments } from './chan-segments.ts';
import { chanCenters } from './chan-centers.ts';
import { chanCandleCenters } from './chan-candle-centers.ts';
import { chanMovementCandidates } from './chan-movements.ts';
import { chanExcursionPaths } from './chan-excursion-paths.ts';
import { chanMovementNames } from '../shared/chart.ts';
import { chanMovementPointLabels } from '../shared/chan-movement.ts';
import { chanStrengthMeasurer, compareChanStrengths } from './chan-strength.ts';
import { closedContinuousBars } from './market-geometry.ts';

const green = '#209d82', red = '#d95868';
const utc = (time: number) => new Date(time * 1000).toISOString().replace('T', ' ').replace('.000Z', ' UTC');
export const chanConvention = '方向包含处理；三根合并K线顶底分型；顶底中心至少相距4根合并K线（含端点至少5根），分型不共用K线且端点为区间极值；未成反向笔即越过前笔起点时回退合并；末笔可延伸；特征序列包含处理与分型划分线段，无缺口直接确认，有缺口须反向标准特征分型确认，第二序列普通包含保留各元素合并方向及已处理区间，顶底分型高低点均严格高于或低于两侧，且不再次区分缺口，所用笔未定型则线段待确认；线段结构端点不强制为全段极值，另存实际覆盖低高点及其时间，上层特征序列和中枢使用实际区间；默认中枢输入为第一层已确认线段，笔级重叠只作单独请求的对照；连续三根同层已确认单位形成正宽初始核心，ZD/ZG固定；同形成方向的隔一单位为Z段，后续Z段与固定核心有交集（含边界相接）才连同其前接反向单位计入延伸；单独反向连接段不扩大覆盖范围，第一条不相交Z段终止延伸；DD/GG及D/G只遍历已纳入Z段；D/G是全部Z段低点的最大值与高点的最小值，不重新定义初始ZD/ZG；逐步记录初次形成、接纳新Z段和停止延伸的依赖单位及可观测时间；同层前后中枢按双方形成及延伸的依赖时间逐步比较DD/GG，保留实际同向Z段交集或分离证据，同一时刻合并可观测步骤，不把后来重叠回填到早先；层级指同周期结构递归，不是完整走势类型递归。';
type Merged = { high: number; low: number; highTime: number; lowTime: number; end: number; sealedAt?: number; bootstrap?: boolean };
export type ChanFractal = { index: number; kind: 'high' | 'low'; point: ChartPoint; confirmedAt: number };
export type ChanStroke = { from: ChanFractal; to: ChanFractal; tentative: boolean; confirmedAt: number };

/** Conservative closed-bar variant. The last merged bar is unsealed and cannot confirm a fractal. */
export function analyzeChan(market: MarketData) {
  const bars = closedContinuousBars(market);
  const candleCenters = chanCandleCenters(market);
  const merged: Merged[] = [];
  let direction = 0;
  for (const bar of bars) {
    const next: Merged = { high: bar.high, low: bar.low, highTime: bar.time, lowTime: bar.time, end: nextCandleTime(bar.time, market.interval) };
    const previous = merged.at(-1);
    if (!previous) { merged.push(next); continue; }
    const included = (next.high <= previous.high && next.low >= previous.low) || (next.high >= previous.high && next.low <= previous.low);
    if (!included) { direction = next.high > previous.high ? 1 : -1; previous.sealedAt = next.end; merged.push(next); continue; }
    // Before a first direction exists, retain an envelope only as a bootstrap; never use it in fractals.
    if (!direction) previous.bootstrap = true;
    const higher = direction >= 0;
    const takeHigh = direction ? higher ? next.high >= previous.high : next.high <= previous.high : next.high >= previous.high;
    const takeLow = direction ? higher ? next.low >= previous.low : next.low <= previous.low : next.low <= previous.low;
    if (takeHigh) { previous.high = next.high; previous.highTime = next.highTime; }
    if (takeLow) { previous.low = next.low; previous.lowTime = next.lowTime; }
    previous.end = next.end;
  }
  const fractals: ChanFractal[] = [];
  for (let i = 1; i < merged.length - 2; i++) {
    const [left, middle, right] = merged.slice(i - 1, i + 2);
    if (left.bootstrap || middle.bootstrap || right.bootstrap) continue;
    const top = middle.high > left.high && middle.high > right.high && middle.low > left.low && middle.low > right.low;
    const bottom = middle.low < left.low && middle.low < right.low && middle.high < left.high && middle.high < right.high;
    if (top || bottom) fractals.push({ index: i, kind: top ? 'high' : 'low', point: { time: top ? middle.highTime : middle.lowTime, price: top ? middle.high : middle.low }, confirmedAt: right.sealedAt! });
  }
  const endpoints: ChanFractal[] = [];
  const validSpan = (a: ChanFractal, b: ChanFractal) => {
    if (b.index - a.index < 4 || a.kind === b.kind) return false;
    const span = merged.slice(a.index, b.index + 1);
    return a.kind === 'low'
      ? b.point.price > a.point.price && span.every(c => c.low >= a.point.price && c.high <= b.point.price)
      : b.point.price < a.point.price && span.every(c => c.high <= a.point.price && c.low >= b.point.price);
  };
  for (const fractal of fractals) {
    let previous = endpoints.at(-1);
    if (!previous) { endpoints.push(fractal); continue; }
    // A too-close reverse fractal that exceeds the prior origin destroys the latest provisional turn.
    // Roll back before extending the preceding stroke, rather than leaving the chain stuck at an old pivot.
    if (endpoints.length >= 2 && previous.kind !== fractal.kind && !validSpan(previous, fractal)) {
      const origin = endpoints.at(-2)!;
      const exceedsOrigin = fractal.kind === 'high' ? fractal.point.price > origin.point.price : fractal.point.price < origin.point.price;
      if (exceedsOrigin) { endpoints.pop(); previous = endpoints.at(-1)!; }
    }
    if (previous.kind === fractal.kind) {
      const extreme = fractal.kind === 'high' ? fractal.point.price > previous.point.price : fractal.point.price < previous.point.price;
      if (extreme && (endpoints.length === 1 || validSpan(endpoints.at(-2)!, fractal))) endpoints[endpoints.length - 1] = fractal;
    } else if (validSpan(previous, fractal)) endpoints.push(fractal);
  }
  const strokes: ChanStroke[] = endpoints.slice(1).map((to, i) => ({ from: endpoints[i], to, tentative: i === endpoints.length - 2,
    confirmedAt: endpoints[i + 2]?.confirmedAt ?? to.confirmedAt }));
  const segmentLevels = recursiveChanSegments(strokes.map(s => ({ from: s.from.point, to: s.to.point, tentative: s.tentative, confirmedAt: s.confirmedAt })));
  const segments = segmentLevels[0] ?? [];
  const fixed = strokes.filter(s => !s.tentative);
  const measureStrength = chanStrengthMeasurer(bars, market.interval);
  const movementLevels = chanMovementCandidates(segmentLevels, measureStrength);
  const centers = chanCenters(strokes.map(s => ({ from: s.from.point, to: s.to.point, tentative: s.tentative, confirmedAt: s.confirmedAt })), 0, measureStrength)
    .map(center => ({ ...center, strokes: center.units }));
  const segmentCenterLevels = segmentLevels.map((items, i) => chanCenters(items, i + 1, measureStrength));
  const strokeStrengths = strokes.map(s => ({ from: { ...s.from.point }, to: { ...s.to.point }, tentative: s.tentative,
    observedAt: s.confirmedAt, strength: measureStrength({ from: s.from.point, to: s.to.point, tentative: s.tentative, confirmedAt: s.confirmedAt }) }));
  const strengthComparison = compareChanStrengths(strokeStrengths);
  const structures: ChartStructure[] = [];
  const add = (kind: ChartStructure['kind'], key: string, label: string, type: ChartStructure['type'], points: ChartPoint[], color: string, confirmedAt: number, factors: string[], invalidation: string, tentative = false) => {
    const id = createHash('sha256').update(`${market.symbol}:${market.interval}:chan:${kind}:${key}`).digest('hex').slice(0, 18);
    structures.push({ id, kind, label, type, points, color, confirmedAt, status: tentative ? 'tentative' : 'confirmed', score: 0,
      ...(kind === 'chan-fractal' ? { fractalKind: key.startsWith('high:') ? 'high' as const : 'low' as const } : {}),
      explanation: factors.join('；'), evidenceIds: points.map((_, n) => `structure:${id}:${n}`),
      basis: { method: '缠论', convention: chanConvention, factors, invalidation } });
  };
  for (const center of candleCenters.slice(-3)) {
    add('chan-candle-center', String(center.candles[0].time), `缠论${center.interval}K线中枢 · 初始三根`, 'rectangle',
      [{ time: center.candles[0].time, price: center.low }, { time: center.candles[2].time, price: center.high }], '#bd8c40', center.formedAt,
      [`当前${center.interval}图作为本次最低观察级别；三根连续已收盘原始K线的重叠区间为${center.low}–${center.high}`,
        '下界取三根低点的最大值，上界取三根高点的最小值；全部三根收盘后才可观测，原始时间见K线明细',
        '每项保留三根原始K线，不做包含合并；价格仅相接不形成正宽区域'],
      '只记录这三根K线形成的最低级别重叠；不表示盘整终结，不据此确认上层走势、背驰或买卖点。');
    structures.at(-1)!.basis!.convention = '缠论第17课的有限递归底层：以明确指定的当前图表周期为最低观察级别，至少三根该级别单位K线的重叠部分。此处枚举每个初始三根的正宽交集，未合并相邻组或推断延伸终结；与线段结构中枢独立。';
    structures.at(-1)!.chanCandleCenter = structuredClone(center);
  }
  if (fixed.length) {
    const recent = fixed.slice(-12), points = [recent[0].from.point, ...recent.map(s => s.to.point)];
    add('chan-stroke', String(points[0].time), `缠论笔 · 已定型${recent.length}笔`, 'path', points, '#687fce', strokes.at(-1)!.to.confirmedAt,
      ['包含处理后顶底分型交替，端点间含至少5根合并K线', '端点为该笔区间最高/最低点；当前已有后续反向笔，排除末笔'], '记录当前快照成笔结果；新分型导致笔破坏时可回退重算，不承诺永久不变。最新可延伸末笔另行展示。');
    const legs = strokeStrengths.filter(s => !s.tentative).slice(-12);
    const comparison = compareChanStrengths(legs);
    structures.at(-1)!.chanStroke = { kind: 'chan-strokes', strokes: legs, ...(comparison ? { strengthComparison: comparison } : {}) };
  }
  const tail = strokes.at(-1);
  if (tail) add('chan-stroke', `tail:${tail.from.point.time}`, `缠论末笔 ${tail.to.kind === 'high' ? '↑' : '↓'} · 可延伸`, 'trend', [tail.from.point, tail.to.point], tail.to.kind === 'high' ? green : red, tail.to.confirmedAt,
    ['末端分型已由封闭的右邻合并K线确认', '下一反向笔尚未确立，末端遇同向更极端有效分型可延伸；虚线表示未定型'], '形成下一有效反向笔后定型；同向更极端分型将更新末端，不将末笔当作确定买卖点。', true);
  if (tail) structures.at(-1)!.chanStroke = { kind: 'chan-strokes', strokes: [strokeStrengths.at(-1)!] };
  for (const [level, items] of segmentLevels.entries()) {
    const prefix = level ? `缠论递归${level + 1}层线段` : '缠论线段';
    const fixedSegments = items.filter(s => !s.tentative).slice(-8), color = level ? '#bb8250' : '#a26ca9';
    const factors = [`第${level + 1}层，以${level ? '下一层线段' : '笔'}为输入；至少三单位且前三单位重叠，首尾输入同向且端点净方向一致；内部极值可以超出连线端点，实际覆盖区间另存并用于后续计算`, '反向特征序列经包含处理形成分型；无缺口直接确认，有缺口等待反向标准特征分型；第二序列按普通包含保留各元素合并方向，高低点均严格高于或低于两侧才形成分型，不再次递归缺口；全部确认依据须已定型', '递归只在同一周期的已有结构上运算，不等同于跨周期级别或严格递归中枢；样本左边界不足时不补造起点'];
    const geometry = (segments: typeof items): ChanSegmentGeometry => {
      const legs = segments.map(s => ({ from: { ...s.from }, to: { ...s.to }, tentative: s.tentative,
        observedAt: s.confirmedAt, strength: measureStrength(s), ...(s.range ? { range: structuredClone(s.range) } : {}) }));
      const comparison = compareChanStrengths(legs);
      return { kind: 'feature-sequence', level: level + 1,
        segments: segments.map((s, i) => ({ from: legs[i].from, to: legs[i].to, ...(s.range ? { range: structuredClone(s.range) } : {}), inputUnits: s.end - s.start + 1,
          observedAt: s.confirmedAt, confirmation: s.confirmation, strength: legs[i].strength, ...(s.proof ? { proof: structuredClone(s.proof) } : {}) })), ...(comparison ? { strengthComparison: comparison } : {}) };
    };
    if (fixedSegments.length) {
      add('chan-segment', `level:${level + 1}:${fixedSegments[0].from.time}`, `${prefix} · 已确认${fixedSegments.length}段`, 'path', [fixedSegments[0].from, ...fixedSegments.map(s => s.to)], color, Math.max(...fixedSegments.map(s => s.confirmedAt)),
        [...factors, ...fixedSegments.map((s, i) => `第${i + 1}段：${s.confirmation === 'gap-reversal' ? '缺口经反向分型确认' : '无缺口特征分型确认'}；端点和依据可观测时间见线段明细`)], '确认是当前快照按本版本划分规则成立；底层笔重算时整条递归链重算，不作为确定买卖信号。');
      structures.at(-1)!.chanSegment = geometry(fixedSegments);
    }
    const pending = items.at(-1);
    if (pending?.tentative) {
      add('chan-segment', `level:${level + 1}:tail:${pending.from.time}`, `${prefix}末段 · 待确认`, 'trend', [pending.from, pending.to], color, pending.confirmedAt,
        [...factors, '特征分型、实际突破或反向缺口确认尚不充分，或使用了未定型末端；以虚线表示，不参与上层确定结构'], '出现完整且已定型的确认依据后才转为实线；此前端点可延伸或候选可撤销。', true);
      structures.at(-1)!.chanSegment = geometry([pending]);
    }
  }
  for (const level of [centers, ...segmentCenterLevels]) for (const center of level.slice(-3)) {
    const unit = center.unitLevel === 0 ? '笔' : center.unitLevel === 1 ? '线段' : `递归${center.unitLevel}层线段`;
    const { zWaves, extension, departure, previous } = center.detail;
    const relationNames = { 'above-separated': '后中枢在上且Z段波动范围分离', 'below-separated': '后中枢在下且Z段波动范围分离', 'ranges-overlap': '中枢核心分离，但Z段波动范围接触或重叠', 'cores-touch': '中枢核心仅边界相接', 'cores-overlap': '中枢核心有正宽重叠' };
    add('chan-center', `${center.unitLevel ? `level:${center.unitLevel}:` : ''}${center.from}`, `缠论${unit}中枢${center.unitLevel === 0 ? ' · 笔级对照' : ''}`, 'rectangle', [{ time: center.from, price: center.low }, { time: center.to, price: center.high }], center.unitLevel ? '#9b6b9f' : '#b28a42', center.confirmedAt,
      [`输入为本周期${unit}，连续三根已定型单位的正宽重叠 ZD=${center.low.toFixed(5)}，ZG=${center.high.toFixed(5)}`, `初始ZD/ZG保持不变，仅同形成方向的后续Z段与核心有交集才延伸，边界相接计入；反向单位须与下一有效Z段一起纳入，当前覆盖${center.units}个单位`, `形成方向${zWaves.direction === 'up' ? '向上' : '向下'}，同向Z段${zWaves.units}个；DD=${zWaves.low.toFixed(5)}，GG=${zWaves.high.toFixed(5)}，未将反向单位纳入该波动范围`, departure ? `首条不相交的已确认Z段全部在核心${departure.direction === 'above' ? '上' : '下'}方，停止延伸；前接反向连接段与该Z段均未计入原中枢覆盖；终止依据最早可观测于${utc(departure.observedAt)}` : extension?.state === 'waiting-z-wave' ? '已有反向连接段，等待下一已确认同向Z段；当前矩形不提前延伸到连接段终点' : '尚无已确认的不相交Z段，末端保持可延伸；不表示当前价格仍在中枢内', ...(previous ? [`与同层前中枢的当前几何关系：${relationNames[previous.relation]}；关系可观测于${utc(previous.observedAt)}。这不是完整走势类型或高级别中枢确认`] : []), `最初成立时间${utc(center.formedAt)}；当前覆盖范围可观测时间${utc(center.confirmedAt)}；延伸终止依据另记，不回填历史端点确认时间`, center.unitLevel === 0 ? '笔级重叠为对照结构，不作为原文线段构成的最小中枢，也不用于默认趋势评分' : '第一层线段是最小中枢的输入单位；更高层线段重叠只作本层结构对照，未将其冒称完整走势类型递归中枢', '各输入层独立计算；未定型末笔和末段不参与确认或延伸'], '第一条已确认同向Z段与固定核心无交集才停止延伸，保留历史覆盖；反向连接段和终止Z段独立记录，不据此确认完整走势类型、走势背驰或第三类买卖点。');
    structures.at(-1)!.chanCenter = { kind: 'overlap', unitLevel: center.unitLevel, units: center.units, formedAt: center.formedAt, observedAt: center.confirmedAt, detail: structuredClone(center.detail) };
  }
  for (const level of [centers, ...segmentCenterLevels]) for (const path of chanExcursionPaths(level.slice(-3)).slice(-6)) {
    const { geometry, points, outcome, pending } = path;
    const { center, attempt } = geometry;
    const unit = center.unitLevel === 0 ? '笔级对照' : `${center.unitLevel}层线段`;
    add('chan-excursion', `${center.unitLevel}:${center.from}:${attempt.exit.from.time}:${attempt.exit.to.time}`,
      `缠论${unit}中枢离开与首次回试 · ${outcome}`, 'path', points, '#438dba', geometry.observedAt,
      [`固定核心 ZD=${center.low}，ZG=${center.high}；起点${utc(center.from)}，初次成立于${utc(center.formedAt)}`,
        `同层已确认连接单位端点${attempt.direction === 'up' ? '上越ZG' : '下越ZD'} ${attempt.boundary}；路径只连接真实结构端点`,
        attempt.retest ? `紧接的已确认回试单位实际${attempt.direction === 'up' ? '最低' : '最高'} ${attempt.retest.extreme.price}；${outcome}，边界相等计入触及。菱形另标实际范围极值，不把它当作结构端点或首次穿越时刻`
          : '紧接反向回试尚未确认，不补画待确认单位或推测返回路径',
        '记录仅证明本层单位的端点越界及实际区间关系，不确认完整次级别走势、背驰或第三类买卖点'],
      '保留当次回试结果和首次后续触及记录；底层结构重算时重新计算，不将后续触及追写为当时已经返回。', pending);
    structures.at(-1)!.chanExcursion = geometry;
    structures.at(-1)!.pointLabels = ['离开起点', attempt.direction === 'up' ? '端点上越ZG' : '端点下越ZD', ...(attempt.retest ? ['首次回试终点'] : [])];
  }
  for (const candidates of movementLevels) for (const { segment, geometry } of candidates.slice(-3)) {
    const title = `缠论第${geometry.level}层递归走势候选 · ${chanMovementNames[geometry.classification]}`;
    const children = geometry.children;
    const points = [children[0].from, ...children.map(child => child.to)];
    add('chan-movement', `${geometry.level}:${segment.from.time}`, title, 'path', points, '#438dba', geometry.observedAt,
      [`以第${geometry.boundary.segmentLevel}层特征序列线段为外边界，内部连续${children.length}个第${geometry.level}层${geometry.level === 1 ? '线段' : '走势候选'}；逐层保留子结构，不跨越缺失单位`,
        `边界内按与外层运动相反的${geometry.centerDirection === 'up' ? '向上' : '向下'}Z方向独立计算${geometry.centers.length}个中枢；排除进入段，不将离开连接段作为下一中枢的Z段。一个中枢记单中枢盘整候选，至少两个全部同向且DD/GG严格分离才记中枢上移或下移候选，接触或重叠不算分离`,
        `外边界${geometry.checks.boundaryFixed ? '已按特征序列确认' : '仍待确认'}，完整走势终结尚未核验；候选本身保持虚线，不用于方向评分或买卖点`, ...geometry.unresolved],
      '完整走势类型与终结条件尚未核验；新输入或底层划分变化时重算，不将结构分类候选冒称完整趋势、背驰或买卖点。', true);
    structures.at(-1)!.chanMovement = structuredClone(geometry);
    structures.at(-1)!.pointLabels = chanMovementPointLabels(geometry);
  }
  for (const fractal of fractals.slice(-8)) {
    add('chan-fractal', `${fractal.kind}:${fractal.point.time}`, fractal.kind === 'high' ? '顶分型' : '底分型', 'text', [fractal.point], fractal.kind === 'high' ? red : green, fractal.confirmedAt,
      [`包含处理后的三根合并K线，中间K线高低点均${fractal.kind === 'high' ? '高' : '低'}于两侧`, '右侧确认K线已经闭合并封闭；分型不必然成笔'], '历史分型记录；若与前端距离不足或不是区间极值，不用于连接新笔。');
    structures.at(-1)!.fractalKind = fractal.kind;
  }
  return { bars, candleCenters, merged, fractals, strokes, segments, segmentLevels, movementLevels, centers, segmentCenterLevels, strokeStrengths, strengthComparison, structures };
}
