import { createHash } from 'node:crypto';
import type { Candle, Interval } from '../shared/types.ts';
import { nextCandleTime, shiftCandleTime } from '../shared/market-intervals.ts';
import type { ChartPoint, ChartStructure, WyckoffBreakoutGeometry } from '../shared/chart.ts';

export type FrozenWyckoffRange = { start: number; formed: number; low: number; high: number; width: number; tolerance: number; ended?: number; ending?: '上破' | '下破' | '到期' };
// Concept reference: StockCharts ChartSchool, The Wyckoff Method: A Tutorial.
// This scanner covers range-breakout events, not every possible SOS/SOW within a TR.
export const breakoutConvention = '区间突破型SOS/SOW：收盘首次跨过冻结边沿及容差，方向实体、收盘在当根外侧25%，振幅至少为此前20根中位振幅1.3倍、量至少为此前20根均量1.5倍。随后3根内收盘越过信号当根极值及容差才记跟随成立。跟随后先整根离开边沿20%区间宽度，再回访边沿±10%宽度；反向回撤的量及振幅不超过信号根80%、量低于此前20根均量且收盘仍在区间外，才列LPS/LPSY候选。随后3根内收盘越过回测另一端及容差才记回测跟随。数值均为Coink口径，非理论固定参数。';
const mean = (xs: number[]) => xs.reduce((n, x) => n + x, 0) / xs.length;
const median = (xs: number[]) => { const sorted = [...xs].sort((a, b) => a - b), n = sorted.length; return n % 2 ? sorted[(n - 1) / 2] : (sorted[n / 2 - 1] + sorted[n / 2]) / 2; };
type Retest = { index: number; departure: number; baselineVolume: number; followed?: number };
type Signal = { side: 1 | -1; index: number; baselineVolume: number; baselineSpread: number; inside: number; followed?: number; departure?: number; retest?: Retest };

/** Receives only the caller's continuous closed bars and already frozen range. */
export function wyckoffBreakoutEvents(bars: Candle[], r: FrozenWyckoffRange, symbol: string, interval: Interval) {
  let signals: Signal[] = [], revoked = 0, failedRetests = 0;
  const hasVolume = (i: number) => i >= 20 && bars[i].volume > 0 && bars.slice(i - 20, i).every(c => c.volume > 0);
  for (let i = r.formed + 1; i < bars.length; i++) {
    const c = bars[i], previous = bars[i - 1], tol = r.tolerance;
    const dualSweep = c.low < r.low - tol && c.high > r.high + tol;
    signals = signals.filter(s => {
      const source = bars[s.index], edge = s.side === 1 ? r.high : r.low;
      s.inside = (s.side === 1 ? c.close < edge - tol : c.close > edge + tol) ? s.inside + 1 : 0;
      if (dualSweep || i - s.index > 32 || s.inside >= 2 || (s.side === 1 ? c.low < source.low - tol : c.high > source.high + tol)) { revoked++; return false; }
      if (s.followed === undefined) {
        if (i - s.index > 3) { revoked++; return false; }
        if (s.side === 1 ? c.close > source.high + tol : c.close < source.low - tol) s.followed = i;
        else return true;
      }
      // The follow-through candle may be the first full-bar departure. A retest
      // must be a later candle; its own high cannot count as prior departure.
      if (s.departure === undefined) {
        if (s.side === 1 ? c.low > edge + r.width * .2 : c.high < edge - r.width * .2) s.departure = i;
        return true;
      }
      if (s.retest) {
        const test = bars[s.retest.index];
        if ((s.side === 1 ? c.low < test.low - tol : c.high > test.high + tol) || s.retest.followed === undefined && i - s.retest.index > 3) {
          failedRetests++; s.retest = undefined; s.departure = undefined; return true;
        }
        if (s.retest.followed === undefined && (s.side === 1 ? c.close > test.high + tol : c.close < test.low - tol)) s.retest.followed = i;
        return true;
      }
      const contact = s.side === 1 ? c.low >= edge - r.width * .1 && c.low <= edge + r.width * .1 && c.close > edge
        : c.high <= edge + r.width * .1 && c.high >= edge - r.width * .1 && c.close < edge;
      const reaction = s.side === 1 ? c.close < previous.close && c.low < previous.low : c.close > previous.close && c.high > previous.high;
      const baselineVolume = mean(bars.slice(i - 20, i).map(c => c.volume));
      if (contact && reaction && hasVolume(i) && c.volume <= source.volume * .8 && c.volume < baselineVolume && c.high - c.low <= (source.high - source.low) * .8) {
        s.retest = { index: i, departure: s.departure, baselineVolume };
      }
      return true;
    });
    // New events are created only while this range is under observation.
    // Its historical end can still be followed by an outside backup/retest.
    if (dualSweep || i - r.formed > 160 || r.ended !== undefined && i > r.ended || !hasVolume(i)) continue;
    const spread = c.high - c.low, baselineVolume = mean(bars.slice(i - 20, i).map(c => c.volume));
    const baselineSpread = median(bars.slice(i - 20, i).map(c => c.high - c.low));
    if (baselineSpread <= 0 || spread < baselineSpread * 1.3 || c.volume < baselineVolume * 1.5) continue;
    const up = previous.close <= r.high + tol && c.close > r.high + tol && c.close > c.open && c.close >= c.high - spread * .25;
    const down = previous.close >= r.low - tol && c.close < r.low - tol && c.close < c.open && c.close <= c.low + spread * .25;
    const side = up ? 1 : down ? -1 : undefined;
    if (side && !signals.some(s => s.side === side)) signals.push({ side, index: i, baselineVolume, baselineSpread, inside: 0 });
  }
  const structures: ChartStructure[] = [], evidence: string[] = [];
  const point = (i: number, price: number): ChartPoint => ({ time: bars[i].time, price });
  const closedAt = (i: number) => nextCandleTime(bars[i].time, interval);
  const fmt = (n: number) => n.toLocaleString('en-US', { maximumFractionDigits: 6 });
  const range = { low: r.low, high: r.high, formedAt: closedAt(r.formed) };
  for (const s of signals) {
    const source = bars[s.index], up = s.side === 1, name = up ? 'SOS' : 'SOW', testName = up ? 'LPS' : 'LPSY';
    const signal: WyckoffBreakoutGeometry['signal'] = { point: point(s.index, source.close), closedAt: closedAt(s.index), followedAt: s.followed === undefined ? undefined : closedAt(s.followed),
      volume: source.volume, baselineVolume: s.baselineVolume, volumeRatio: source.volume / s.baselineVolume, spread: source.high - source.low, baselineSpread: s.baselineSpread, spreadRatio: (source.high - source.low) / s.baselineSpread };
    const invalidation: WyckoffBreakoutGeometry['invalidation'] = { extreme: up ? source.low : source.high, buffer: r.tolerance, insideCloses: 2, expiresAt: shiftCandleTime(closedAt(s.index), interval, 32) };
    const withdrawal = `后续影线${up ? '低于' : '高于'}信号极值 ${fmt(invalidation.extreme)} 并越过容差 ${fmt(r.tolerance)}，或连续2根收盘返回边沿 ${fmt(up ? r.high : r.low)} 内侧并越过容差时撤下；信号后32根到期。待跟随3根到期。回测极值再越过容差时只撤下回测，重新等待整根离开边沿。`;
    const geometry: WyckoffBreakoutGeometry = { kind: 'breakout', direction: up ? 'bullish' : 'bearish', range, signal, invalidation };
    const add = (suffix: string, kind: ChartStructure['kind'], label: string, points: ChartPoint[], labels: string[], known: number, metadata: WyckoffBreakoutGeometry, factors: string[], followed: boolean) => {
      const id = createHash('sha256').update(`${symbol}:${interval}:wyckoff-breakout:${bars[r.formed].time}:${r.low}:${r.high}:${bars[s.index].time}:${suffix}`).digest('hex').slice(0, 18);
      structures.push({ id, kind, label, type: 'path', points, pointLabels: labels, color: up ? '#209d82' : '#d95868', status: followed ? 'confirmed' : 'tentative', score: 0, confirmedAt: closedAt(known), wyckoffBreakout: metadata,
        evidenceIds: points.map((_, i) => `structure:${id}:${i}`), explanation: factors.join('；'), basis: { method: '威科夫', convention: breakoutConvention, factors, invalidation: withdrawal } });
    };
    const factors = [`${name}为区间突破型量价${s.followed === undefined ? '候选' : '本地跟随条件成立'}：收盘 ${fmt(source.close)} 跨过此前冻结${up ? '上' : '下'}沿 ${fmt(up ? r.high : r.low)} 及容差`,
      `信号量/此前20根均量 ${signal.volumeRatio.toFixed(3)}倍；振幅/此前20根中位振幅 ${signal.spreadRatio.toFixed(3)}倍；基准不包含信号本根`,
      s.followed === undefined ? '尚无后续3根内收盘越过信号极值及容差，不输出单向倾向' : `后续第${s.followed - s.index}根收盘越过信号${up ? '高' : '低'}点及容差；不表示完整威科夫阶段或趋势反转已确认`,
      '不要求先有Spring/Upthrust；缺少前趋势和完整周期时，吸筹、派发及A–E阶段仍未知'];
    add(name, up ? 'wyckoff-sos' : 'wyckoff-sow', `${name} · ${s.followed === undefined ? '突破候选' : '跟随成立'}`,
      [point(s.index - 1, bars[s.index - 1].close), signal.point, point(s.followed ?? s.index, bars[s.followed ?? s.index].close)], ['', name, ''], s.followed ?? s.index, geometry, factors, s.followed !== undefined);
    evidence.push(...factors.slice(0, 3));
    if (s.retest) {
      const t = s.retest, c = bars[t.index], followed = t.followed !== undefined;
      const retest: NonNullable<WyckoffBreakoutGeometry['retest']> = { point: point(t.index, up ? c.low : c.high), closedAt: closedAt(t.index), followedAt: t.followed === undefined ? undefined : closedAt(t.followed), departure: point(t.departure, bars[t.departure].close), departureClosedAt: closedAt(t.departure),
        volume: c.volume, baselineVolume: t.baselineVolume, volumeRatioToSignal: c.volume / source.volume, spread: c.high - c.low, spreadRatioToSignal: (c.high - c.low) / signal.spread };
      const facts = [`${testName}为突破后缩量回测${followed ? '本地跟随条件成立' : '候选'}；回测极值 ${fmt(retest.point.price)} 位于旧${up ? '阻力' : '支撑'}边沿±10%区间宽度，收盘仍在区间外`,
        `回测量/信号量 ${(retest.volumeRatioToSignal * 100).toFixed(1)}%，回测振幅/信号振幅 ${(retest.spreadRatioToSignal * 100).toFixed(1)}%，量低于回测前20根均量；此前已有整根K线离开边沿20%区间宽度`,
        followed ? `回测后第${t.followed! - t.index}根收盘越过回测另一端及容差，仅确认本地跟随；不是收益或延续保证` : '等待后续3根内收盘越过回测另一端及容差，不把当根影线当成跟随'];
      add(`${testName}:${bars[t.index].time}`, up ? 'wyckoff-lps' : 'wyckoff-lpsy', `${testName} · ${followed ? '回测跟随' : '回测候选'}`,
        [retest.departure, retest.point, point(t.followed ?? t.index, bars[t.followed ?? t.index].close)], ['', testName, ''], t.followed ?? t.index,
        { ...geometry, kind: 'retest', retest, invalidation: { ...invalidation, retestExtreme: retest.point.price } }, facts, followed);
      evidence.push(...facts);
    }
  }
  if (revoked) evidence.push(`${revoked}项突破候选因越界、缺少跟随、双侧扫回或到期撤下。`);
  if (failedRetests) evidence.push(`${failedRetests}项突破后回测因极值越界或缺少跟随撤下，未继续推荐。`);
  const scores = signals.map(s => s.retest?.followed !== undefined && bars.length - 1 - s.retest.followed <= 8 ? s.side * 1.5 : s.followed !== undefined && bars.length - 1 - s.followed <= 8 ? s.side : 0);
  const score = scores.some(n => n > 0) && scores.some(n => n < 0) ? 0 : scores.reduce((n, value) => n + value, 0);
  return { structures, evidence, score };
}
