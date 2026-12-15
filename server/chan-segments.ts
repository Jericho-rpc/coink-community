import type { ChanFeatureSequence, ChanFeatureUnit, ChanPriceRange, ChanSegmentProof, ChartPoint } from '../shared/chart.ts';
import { chanUnitHigh as high, chanUnitLow as low, coveredChanRange, validChanRange } from '../shared/chan-range.ts';

// Feature-sequence rules adapted from chan.py (Memos, MIT), commit
// f8ca3b5e44d7166e2abd756a8e7fa816c79faebe: Seg/EigenFX.py,
// Seg/Eigen.py and Combiner/KLine_Combiner.py. Full notice in THIRD_PARTY_NOTICES.md.
export type ChanUnit = { from: ChartPoint; to: ChartPoint; tentative: boolean; confirmedAt: number; range?: ChanPriceRange };
export type ChanSegment = ChanUnit & {
  start: number; end: number; direction: 1 | -1; confirmation: 'feature' | 'gap-reversal' | 'pending';
  evidenceEnd: number; feature: { low: number; high: number; members: number[] }[];
  proof?: ChanSegmentProof;
};
type Direction = 1 | -1;
type Feature = { low: number; high: number; members: number[] };
const direction = (line: ChanUnit): Direction => line.to.price > line.from.price ? 1 : -1;
const feature = (lines: ChanUnit[], index: number): Feature => ({ low: low(lines[index]), high: high(lines[index]), members: [index] });

class FeatureSequence {
  elements: Feature[] = [];
  history: number[] = [];
  evidenceEnd = -1;
  actualBreak = true;
  breakWitness?: { index: number; threshold: number; extreme: number };
  private mergeDirections = new WeakMap<Feature, Direction>();
  constructor(readonly lines: ChanUnit[], readonly dir: Direction, readonly boundarySequence = true) {}
  private element(index: number, dir = this.dir) {
    const item = feature(this.lines, index);
    this.mergeDirections.set(item, dir);
    return item;
  }
  private combine(target: Feature, index: number, excludeIncluded: boolean, allowEqual = false) {
    const next = feature(this.lines, index);
    let merge = target.high >= next.high && target.low <= next.low;
    if (!merge && target.high <= next.high && target.low >= next.low) {
      const separatingEquality = allowEqual && (this.dir === 1 ? target.high === next.high && target.low > next.low : target.low === next.low && target.high < next.high);
      merge = !excludeIncluded && !separatingEquality;
    }
    if (merge) {
      const dir = this.mergeDirections.get(target) ?? this.dir;
      target.high = dir === 1 ? Math.max(target.high, next.high) : Math.min(target.high, next.high);
      target.low = dir === 1 ? Math.max(target.low, next.low) : Math.min(target.low, next.low);
      target.members.push(index);
    }
    return merge;
  }
  reset(): boolean {
    if (!this.boundarySequence) {
      // Ordinary inclusion carries the already normalized middle/right
      // elements forward, including each element's own merge direction.
      // Replaying raw members in the requested fractal direction changes
      // their ranges and can create an earlier, nonexistent reverse fractal.
      this.elements = this.elements.slice(1);
      const begin = this.elements[0].members[0];
      this.history = this.history.filter(index => index >= begin);
      this.evidenceEnd = -1; this.actualBreak = true; this.breakWitness = undefined;
      return false;
    }
    const remaining = this.history.slice(1);
    this.elements = []; this.history = []; this.evidenceEnd = -1; this.actualBreak = true; this.breakWitness = undefined;
    for (const index of remaining) if (this.add(index)) return true;
    return false;
  }
  add(index: number): boolean {
    if (this.elements.length === 3) throw new Error('特征分型已形成，必须先处理结果再继续扫描');
    this.history.push(index);
    if (!this.elements.length) { this.elements.push(this.element(index)); return false; }
    if (this.elements.length === 1) {
      if (this.combine(this.elements[0], index, this.boundarySequence)) return false;
      this.elements.push(this.element(index));
      if (this.dir === 1 ? this.elements[1].high < this.elements[0].high : this.elements[1].low > this.elements[0].low) return this.reset();
      return false;
    }
    this.evidenceEnd = index;
    if (this.combine(this.elements[1], index, false, this.boundarySequence)) return false;
    this.elements.push(this.element(index, high(this.lines[index]) > this.elements[1].high ? 1 : -1));
    const [left, middle, right] = this.elements, lastMiddle = this.lines[middle.members.at(-1)!];
    const broken = this.dir === 1 ? right.low < low(lastMiddle) : right.high > high(lastMiddle);
    const threshold = this.dir === 1 ? low(lastMiddle) : high(lastMiddle);
    this.breakWitness = broken ? { index, threshold, extreme: this.dir === 1 ? right.low : right.high } : undefined;
    if (this.boundarySequence && !broken) {
      const later = this.lines[index + 2], next = this.lines[index + 1];
      if (later && (this.dir === 1 ? low(later) < low(this.lines[index]) : high(later) > high(this.lines[index]))) {
        this.evidenceEnd = index + 2;
        this.breakWitness = { index: index + 2, threshold: this.dir === 1 ? low(this.lines[index]) : high(this.lines[index]), extreme: this.dir === 1 ? low(later) : high(later) };
      }
      else if (later && !later.tentative && this.lines[index + 3]) return this.reset();
      else if (!later && next && (this.dir === 1 ? high(next) > middle.high : low(next) < middle.low)) return this.reset();
      else this.actualBreak = false;
    }
    const fractal = this.boundarySequence ? this.dir === 1
      ? left.high < middle.high && right.high <= middle.high && right.low < middle.low
      : left.low > middle.low && right.low >= middle.low && right.high > middle.high
      : this.dir === 1
        ? left.high < middle.high && right.high < middle.high && left.low < middle.low && right.low < middle.low
        : left.high > middle.high && right.high > middle.high && left.low > middle.low && right.low > middle.low;
    return fractal || this.reset();
  }
  get peak() {
    const middle = this.elements[1];
    return [...middle.members].reverse().find(index => this.dir === 1 ? high(this.lines[index]) === middle.high : low(this.lines[index]) === middle.low)! - 1;
  }
  get gap() { const [left, middle] = this.elements; return this.dir === 1 ? left.high < middle.low : left.low > middle.high; }
  get confirmed() { return this.actualBreak && [...this.history, this.evidenceEnd].every(index => index >= 0 && !this.lines[index].tentative); }
  private unit(index: number): ChanFeatureUnit {
    const line = this.lines[index];
    return { from: { ...line.from }, to: { ...line.to }, observedAt: line.confirmedAt, tentative: line.tentative,
      ...(line.range ? { range: structuredClone(line.range) } : {}) };
  }
  evidence(): ChanFeatureSequence {
    return { fractal: this.dir === 1 ? 'top' : 'bottom', formed: this.elements.length === 3,
      inclusionRule: this.boundarySequence ? 'boundary-v1' : 'ordinary-v2',
      allInputsFixed: this.history.every(index => !this.lines[index].tentative)
        && (this.evidenceEnd < 0 || !this.lines[this.evidenceEnd].tentative),
      elements: this.elements.map(e => ({ low: e.low, high: e.high, members: e.members.map(index => this.unit(index)),
        mergeDirection: (this.mergeDirections.get(e) ?? this.dir) === 1 ? 'up' : 'down' })),
      breakRequired: this.boundarySequence,
      ...(this.boundarySequence && this.breakWitness ? { breakWitness: { unit: this.unit(this.breakWitness.index), threshold: this.breakWitness.threshold, extreme: this.breakWitness.extreme } } : {}) };
  }
  resolve(): { confirmed: boolean; evidenceEnd: number; reverse?: FeatureSequence } {
    if (!this.gap) return { confirmed: this.confirmed, evidenceEnd: this.evidenceEnd };
    const begin = this.peak + 2;
    if (begin >= this.lines.length) return { confirmed: false, evidenceEnd: this.evidenceEnd };
    // Lesson 67/71: the second sequence uses ordinary inclusion. Once its
    // opposite fractal exists, it is not split into gap/no-gap cases again.
    const reverse = new FeatureSequence(this.lines, -direction(this.lines[begin]) as Direction, false);
    for (let index = begin; index < this.lines.length; index += 2) {
      if (!reverse.add(index)) continue;
      return { confirmed: this.confirmed && reverse.confirmed, evidenceEnd: Math.max(this.evidenceEnd, reverse.evidenceEnd), reverse };
    }
    return { confirmed: false, evidenceEnd: Math.max(this.evidenceEnd, this.lines.length - 1), reverse };
  }
}

/** Snapshot decomposition. The first incomplete left boundary is never labelled confirmed. */
export function chanSegments(lines: ChanUnit[]): ChanSegment[] {
  if (lines.some((line, index) => ![line.from.time, line.from.price, line.to.time, line.to.price, line.confirmedAt].every(Number.isFinite) || line.from.price === line.to.price || line.from.time >= line.to.time || line.confirmedAt < line.to.time || !validChanRange(line) || line.tentative && index !== lines.length - 1 || index > 0 && (line.from.time !== lines[index - 1].to.time || line.from.price !== lines[index - 1].to.price || direction(line) === direction(lines[index - 1])))) throw new Error('缠论线段输入必须为首尾连续、方向交替的有效笔或线段，实际区间须包含端点且极值时间在段内，仅末端可待确认');
  const segments: ChanSegment[] = [];
  let begin = 0;
  const append = (start: number, end: number, dir: Direction, sequence?: FeatureSequence) => {
    if (end - start < 2 || direction(lines[start]) !== dir || direction(lines[end]) !== dir) return false;
    const initial = lines.slice(start, start + 3), members = lines.slice(start, end + 1);
    if (Math.max(...initial.map(low)) >= Math.min(...initial.map(high))) return false;
    if (dir * (lines[end].to.price - lines[start].from.price) <= 0) return false;
    const range = coveredChanRange(members);
    // The sample's first origin still needs a defensible boundary. Once a
    // continuous chain exists, lesson 78 permits internal extrema beyond
    // its structural endpoints. Carry the real range into subsequent levels.
    if (!segments.length && lines[start].from.price !== (dir === 1 ? range.low.price : range.high.price)) return false;
    const confirmation = sequence?.resolve(), confirmed = Boolean(confirmation?.confirmed);
    const evidenceEnd = Math.max(end, confirmation?.evidenceEnd ?? end);
    const confirmedAt = Math.max(...lines.slice(start, evidenceEnd + 1).map(line => line.confirmedAt));
    const gap = sequence?.gap ? { low: Math.min(sequence.elements[0].high, sequence.elements[1].high), high: Math.max(sequence.elements[0].low, sequence.elements[1].low) } : undefined;
    segments.push({ from: { ...lines[start].from }, to: { ...lines[end].to }, range, start, end, direction: dir, tentative: !confirmed,
      confirmedAt, evidenceEnd,
      confirmation: confirmed ? sequence!.gap ? 'gap-reversal' : 'feature' : 'pending', feature: structuredClone(sequence?.elements ?? []),
      ...(sequence ? { proof: { primary: sequence.evidence(), ...(gap ? { gap } : {}), ...(confirmation?.reverse ? { reverse: confirmation.reverse.evidence() } : {}), evidenceThrough: lines[evidenceEnd].to.time, observedAt: confirmedAt } } : {}) });
    return true;
  };
  while (begin + 2 < lines.length) {
    const expected = segments.length ? -segments.at(-1)!.direction as Direction : undefined;
    const up = new FeatureSequence(lines, 1), down = new FeatureSequence(lines, -1);
    let found = false, restart = false;
    for (let index = begin; index < lines.length; index++) {
      const sequence = direction(lines[index]) === -1 ? up : down;
      if (expected && sequence.dir !== expected || !sequence.add(index)) continue;
      const end = sequence.peak;
      let start = begin;
      if (!segments.length) {
        // No unseen candles are invented to anchor the first segment.
        const possible = lines.slice(begin, end - 1).map((line, n) => ({ line, index: begin + n })).filter(row => direction(row.line) === sequence.dir);
        start = possible.reduce((best, row) => sequence.dir === 1 ? row.line.from.price < lines[best].from.price ? row.index : best : row.line.from.price > lines[best].from.price ? row.index : best, possible[0]?.index ?? begin);
      }
      if (!append(start, end, sequence.dir, sequence)) {
        // An incomplete sample boundary cannot anchor a segment. Restart after
        // that candidate instead of adding a fourth element to a resolved FX.
        // Once a chain exists, stop at an invalid boundary rather than invent
        // a gap in it or silently joining unrelated extrema.
        if (segments.length) return segments;
        begin = Math.max(begin + 1, end + 1); restart = true; break;
      }
      found = true; begin = end + 1; break;
    }
    if (restart) continue;
    if (found) { if (segments.at(-1)!.tentative) break; continue; }
    const dir = expected ?? direction(lines[begin]);
    let peak = -1;
    for (let index = begin + 2; index < lines.length; index++) if (direction(lines[index]) === dir && (peak < 0 || (dir === 1 ? lines[index].to.price >= lines[peak].to.price : lines[index].to.price <= lines[peak].to.price))) peak = index;
    if (peak >= 0) append(begin, peak, dir);
    break;
  }
  return segments;
}

export function recursiveChanSegments(strokes: ChanUnit[]) {
  const levels: ChanSegment[][] = [];
  let inputs = strokes;
  while (inputs.length >= 3) {
    const segments = chanSegments(inputs);
    if (!segments.length) break;
    levels.push(segments);
    if (segments.length >= inputs.length) throw new Error('缠论线段递归没有收敛');
    inputs = segments;
  }
  return levels;
}
