import { nextCandleTime } from '../shared/market-intervals.ts';
import { createHash } from 'node:crypto';
import type { Candle, MarketData } from '../shared/types.ts';
import type { ChartPoint, ChartStructure } from '../shared/chart.ts';
import type { PatternResult } from './pattern-analysis.ts';
import { closedContinuousBars } from './market-geometry.ts';
import { wyckoffBreakoutEvents, breakoutConvention } from './wyckoff-breakout.ts';

// Concept reference, not a numerical scanner or copied implementation:
// https://chartschool.stockcharts.com/table-of-contents/market-analysis/wyckoff-analysis-articles/the-wyckoff-method-a-tutorial
// The thresholds and bounded event lifecycle below are Coink conventions.
export const wyckoffConvention = '先用24根连续已收盘K线识别区间：上下沿各至少2次交替触及、首末触及相隔至少12根，宽度至少为中位真实波幅3倍，前后半窗均价差不超过宽度25%，收盘净位移/路径不超过35%。边界及波幅在形成时冻结；越沿至少0.12倍中位真实波幅或区间宽度0.5%的较大值，最多3根内收回，穿透不超过区间宽度25%，才标Spring/Upthrust候选。先离开边沿20%区间宽度，再回访边沿10%以内；测试极值须高于Spring低点/低于Upthrust高点，量及振幅均不超过扫回极值K线80%，随后3根内收盘越过测试K线另一端才通过本地测试。';
const lifecycle = '事件极值再被影线越过容差、或收回后超过32根时撤销；连续3根收盘越出区间及容差，或形成后超过160根，停止延伸区间并撤下事件。双侧扫回不推断盘中顺序；缺少正成交量数据不确认缩量测试。';
const limitations = [
  '区间与事件扫描最近320根连续已收盘K线；数值门槛、3根收回/跟随窗口及有效期均为本地研究口径，不是威科夫理论规定的固定参数。',
  '威科夫识别采用公开教程概念与本地量化阈值，不是原站私有算法。覆盖价格区间、Spring/Upthrust及测试、区间突破型SOS/SOW及突破后LPS/LPSY回测；不覆盖所有区间内部强弱事件，不确认吸筹/派发A–E阶段或UTAD，未进行P&F目标计数。',
  '测试通过只表示所列已收盘量价条件成立，不证明主力意图、反转或买卖点。普通候选保持中性；双侧事件并存时也不输出单向倾向。',
  lifecycle,
  breakoutConvention,
];
const fmt = (n: number) => n.toLocaleString('en-US', { maximumFractionDigits: n < 1 ? 6 : 3 });
const mean = (values: number[]) => values.reduce((sum, n) => sum + n, 0) / values.length;
const median = (values: number[]) => { const ordered = [...values].sort((a, b) => a - b), n = ordered.length; return n % 2 ? ordered[(n - 1) / 2] : (ordered[n / 2 - 1] + ordered[n / 2]) / 2; };
type Test = { index: number; departure: number; confirmed?: number };
type Event = { side: 1 | -1; start: number; extreme: number; reclaim: number; value: number; departure?: number; test?: Test };
type Excursion = Pick<Event, 'side' | 'start' | 'extreme' | 'value'>;
type Range = { start: number; formed: number; low: number; high: number; width: number; tolerance: number; visits: number; ended?: number; ending?: '上破' | '下破' | '到期' };

function formation(bars: Candle[], end: number): Range | undefined {
  const start = end - 23, window = bars.slice(start, end + 1);
  const low = Math.min(...window.map(c => c.low)), high = Math.max(...window.map(c => c.high)), width = high - low;
  const volatility = median(window.map((c, i) => i ? Math.max(c.high - c.low, Math.abs(c.high - window[i - 1].close), Math.abs(c.low - window[i - 1].close)) : c.high - c.low));
  const travel = window.slice(1).reduce((sum, c, i) => sum + Math.abs(c.close - window[i].close), 0);
  if (volatility <= 0 || width < volatility * 3 || !travel || Math.abs(window.at(-1)!.close - window[0].close) / travel > 0.35) return;
  if (Math.abs(mean(window.slice(0, 12).map(c => c.close)) - mean(window.slice(12).map(c => c.close))) > width * 0.25) return;
  const band = Math.min(width * 0.15, Math.max(width * 0.08, volatility * 0.35));
  const visits: { side: 1 | -1; index: number }[] = [];
  window.forEach((c, index) => {
    const lower = c.low <= low + band, upper = c.high >= high - band;
    if (lower === upper) return;
    const side = lower ? 1 : -1, previous = visits.at(-1);
    if (!previous || previous.side !== side && index - previous.index >= 2) visits.push({ side, index });
  });
  if (visits.filter(v => v.side === 1).length < 2 || visits.filter(v => v.side === -1).length < 2 || visits.at(-1)!.index - visits[0].index < 12) return;
  return { start, formed: end, low, high, width, tolerance: Math.max(volatility * 0.12, width * 0.005), visits: visits.length };
}

/** The event candle never sets its own range boundary or volume baseline. */
export function wyckoffPatterns(market: MarketData): PatternResult {
  const bars = closedContinuousBars(market).slice(-320);
  const structures: ChartStructure[] = [], evidence: string[] = [];
  let range: Range | undefined, searchStart = 0, events: Event[] = [], excursion: Excursion | undefined;
  let lowerArmed = true, upperArmed = true, above = 0, below = 0, ambiguous = 0, latestAmbiguous = -1, revoked = 0;
  const inside = (c: Candle, r: Range) => c.close > r.low && c.close < r.high;
  const volumeAvailable = (index: number) => index >= 20 && bars[index].volume > 0 && bars.slice(index - 20, index).every(c => c.volume > 0);
  for (let index = 23; index < bars.length; index++) {
    if (!range || range.ended !== undefined) {
      if (index - searchStart < 23) continue;
      const next = formation(bars, index);
      if (!next) continue;
      range = next; events = []; excursion = undefined; lowerArmed = upperArmed = true;
      above = below = ambiguous = revoked = 0; latestAmbiguous = -1;
      continue;
    }
    const c = bars[index], r = range, tol = r.tolerance;
    above = c.close > r.high + tol ? above + 1 : 0;
    below = c.close < r.low - tol ? below + 1 : 0;
    if (above >= 3 || below >= 3 || index - r.formed > 160) {
      r.ended = index; r.ending = above >= 3 ? '上破' : below >= 3 ? '下破' : '到期';
      revoked += events.length; events = []; excursion = undefined; searchStart = index + 1;
      continue;
    }
    const lower = c.low < r.low - tol, upper = c.high > r.high + tol;
    // Failure takes precedence over a same-bar follow-through: OHLC has no tick order.
    events = events.filter(event => {
      if (index - event.reclaim > 32 || (event.side === 1 ? c.low < event.value - tol : c.high > event.value + tol)) { revoked++; return false; }
      if (event.test?.confirmed !== undefined) return true;
      if (lower && upper) { event.test = undefined; event.departure = undefined; return true; }
      if (event.test) {
        const test = bars[event.test.index];
        const failed = event.side === 1 ? c.low < test.low - tol : c.high > test.high + tol;
        if (failed || index - event.test.index > 3) { event.test = undefined; event.departure = undefined; return true; }
        if (event.side === 1 ? c.close > test.high + tol : c.close < test.low - tol) event.test.confirmed = index;
        return true;
      }
      if (event.departure === undefined) {
        if (event.side === 1 ? c.low > r.low + r.width * 0.2 : c.high < r.high - r.width * 0.2) event.departure = index;
        return true;
      }
      const higherLow = event.side === 1 ? c.low > event.value + tol : c.high < event.value - tol;
      const contact = event.side === 1 ? c.low <= r.low + r.width * 0.1 : c.high >= r.high - r.width * 0.1;
      const sweep = bars[event.extreme], baseline = mean(bars.slice(index - 20, index).map(c => c.volume));
      if (inside(c, r) && higherLow && contact && volumeAvailable(index) && volumeAvailable(event.extreme)
        && c.volume <= sweep.volume * 0.8 && c.volume < baseline && c.high - c.low <= (sweep.high - sweep.low) * 0.8) {
        event.test = { index, departure: event.departure };
      }
      return true;
    });
    if (c.low > r.low + r.width * 0.2) lowerArmed = true;
    if (c.high < r.high - r.width * 0.2) upperArmed = true;
    if (lower && upper) { ambiguous++; latestAmbiguous = index; excursion = undefined; lowerArmed = upperArmed = false; continue; }
    if (excursion && (index - excursion.start > 2 || (excursion.side === 1 ? upper : lower))) excursion = undefined;
    if (!excursion && inside(bars[index - 1], r) && (lower && lowerArmed || upper && upperArmed)) {
      const side = lower ? 1 : -1;
      excursion = { side, start: index, extreme: index, value: side === 1 ? c.low : c.high };
      if (side === 1) lowerArmed = false; else upperArmed = false;
    }
    if (!excursion) continue;
    if (excursion.side === 1 ? c.low < excursion.value : c.high > excursion.value) { excursion.value = excursion.side === 1 ? c.low : c.high; excursion.extreme = index; }
    const penetration = excursion.side === 1 ? r.low - excursion.value : excursion.value - r.high;
    if (penetration > r.width * 0.25) { excursion = undefined; continue; }
    if (inside(c, r)) {
      // One current episode per side; a fresh sweep supersedes its older setup.
      events = events.filter(event => event.side !== excursion!.side);
      events.push({ ...excursion, reclaim: index }); excursion = undefined;
    }
  }
  if (!range) return { structures, evidence: ['当前连续样本没有满足重复边沿触及、宽度和横向稳定条件的威科夫价格区间，不把近80根最高最低价直接当作已成立区间。'], limitations, score: 0 };
  const r = range, end = r.ended ?? bars.length - 1;
  const rangeKey = `${bars[r.start].time}:${bars[r.formed].time}:${r.low}:${r.high}`;
  const point = (index: number, price: number): ChartPoint => ({ time: bars[index].time, price });
  const add = (key: string, kind: ChartStructure['kind'], label: string, type: ChartStructure['type'], points: ChartPoint[], color: string, known: number, factors: string[], status: ChartStructure['status'], pointLabels?: string[]) => {
    const id = createHash('sha256').update(`${market.symbol}:${market.interval}:wyckoff:${rangeKey}:${key}`).digest('hex').slice(0, 18);
    structures.push({ id, kind, label, type, points, color, confirmedAt: nextCandleTime(bars[known].time, market.interval), status, score: 0, pointLabels,
      evidenceIds: points.map((_, i) => `structure:${id}:${i}`), explanation: factors.join('；'), basis: { method: '威科夫', convention: wyckoffConvention, factors, invalidation: lifecycle } });
  };
  const rangeFacts = [`区间 ${fmt(r.low)}–${fmt(r.high)}，由24根已收盘K线、${r.visits}次交替边沿触及形成；边界在 ${new Date((nextCandleTime(bars[r.formed].time, market.interval)) * 1000).toISOString()} 冻结，未用后续扫回K线重定边界`,
    r.ended !== undefined ? `区间因${r.ending}在 ${new Date((nextCandleTime(bars[end].time, market.interval)) * 1000).toISOString()} 停止延伸，矩形保留历史范围；突破后量价事件另列` : '区间仍在观察中；位置高低不单独产生方向信号', '吸筹/派发阶段未知，不以区间替代完整威科夫周期'];
  add('range', 'wyckoff-range', r.ended === undefined ? '威科夫价格区间' : `历史区间 · ${r.ending === '到期' ? '已到期' : '已' + r.ending}`, 'rectangle', [point(r.start, r.low), point(end, r.high)], '#ad8b45', r.formed, rangeFacts, 'confirmed');
  evidence.push(...rangeFacts);
  for (const event of events.slice(-2)) {
    const name = event.side === 1 ? 'Spring' : 'Upthrust', isConfirmed = event.test?.confirmed !== undefined;
    const eventStatus = isConfirmed ? '本地测试通过' : event.test ? '已有缩量测试，等待收盘跟随' : '候选，等待后续测试';
    const factors = [`${name}：${fmt(event.value)}越过已冻结${event.side === 1 ? '下' : '上'}沿，在${event.reclaim - event.start + 1}根内以 ${fmt(bars[event.reclaim].close)} 收回区间；${eventStatus}`,
      volumeAvailable(event.extreme) ? `极值K线量/此前20根均量 ${(bars[event.extreme].volume / mean(bars.slice(event.extreme - 20, event.extreme).map(c => c.volume))).toFixed(2)}倍，成交量只是观测，不单独确认扫回方向` : '极值K线或此前20根成交量不足，量价确认未知',
      '路径只连接已知K线端点，不表示盘中逐笔顺序；事件不等于吸筹/派发阶段或UTAD'];
    add(`${name}:${bars[event.start].time}`, event.side === 1 ? 'wyckoff-spring' : 'wyckoff-upthrust', `${name} · ${isConfirmed ? '测试通过' : '候选'}`, 'path',
      [point(event.start - 1, bars[event.start - 1].close), point(event.extreme, event.value), point(event.reclaim, bars[event.reclaim].close)], event.side === 1 ? '#209d82' : '#d95868', event.test?.confirmed ?? event.reclaim, factors, isConfirmed ? 'confirmed' : 'tentative', ['', event.side === 1 ? 'Spring' : 'UT', '']);
    evidence.push(...factors.slice(0, 2));
    // A late failed, high-volume upper sweep with a confirmed weak retest is a
    // candidate only. Distribution and the intentions of holders are not observable.
    if(event.side===-1 && event.test?.confirmed!==undefined && event.start-r.formed>=12 &&
       latestAmbiguous<event.start && events.length===1 && volumeAvailable(event.extreme)) {
      const baseline=mean(bars.slice(event.extreme-20,event.extreme).map(b=>b.volume));
      const ratio=bars[event.extreme].volume/baseline,follow=event.test.confirmed;
      if(ratio>=1.25 && bars[follow].close<r.low+r.width/2 && !bars.slice(follow+1).some(b=>b.close>r.high)) {
        const note=`UTAD 候选：冻结区间后 ${event.start-r.formed} 根（至少 12 根）出现上冲，极值成交量为此前 20 根均量的 ${ratio.toFixed(2)} 倍（至少 1.25），缩量回测后 ${new Date(nextCandleTime(bars[follow].time,market.interval)*1000).toISOString()} 收盘 ${fmt(bars[follow].close)} 低于区间中点 ${fmt(r.low+r.width/2)}。不确认派发阶段。`;
        add(`utad:${bars[event.start].time}`,'wyckoff-upthrust','UTAD 候选','path',
          [point(event.extreme,event.value),point(event.test.index,bars[event.test.index].high),point(follow,bars[follow].close)],
          '#d95868',follow,[note,...factors.slice(0,2)],'tentative',['UT','测试','跟随']);
        evidence.push(note);
      }
    }
    if (event.test) {
      const test = event.test, c = bars[test.index], sweep = bars[event.extreme];
      const testFacts = [`${name}测试极值 ${fmt(event.side === 1 ? c.low : c.high)}，${event.side === 1 ? '高于' : '低于'}扫回极值，收盘回到区间；触及前已经整根K线离开边沿20%区间宽度`,
        `测试量为极值K线 ${(c.volume / sweep.volume * 100).toFixed(1)}%，振幅为 ${(100 * (c.high - c.low) / (sweep.high - sweep.low)).toFixed(1)}%，且量低于测试前20根均量`,
        isConfirmed ? `后续第${test.confirmed! - test.index}根已收盘K线${event.side === 1 ? '上越测试高点' : '下越测试低点'}及容差，本地测试通过；不表示反转已确认` : '后续3根内尚无满足条件的收盘跟随，仍待确认'];
      add(`test:${name}:${bars[event.start].time}`, 'wyckoff-test', `${name}测试 · ${isConfirmed ? '跟随成立' : '待跟随'}`, 'path',
        [point(test.departure, bars[test.departure].close), point(test.index, event.side === 1 ? c.low : c.high), point(test.confirmed ?? test.index, bars[test.confirmed ?? test.index].close)],
        '#8870bd', test.confirmed ?? test.index, testFacts, isConfirmed ? 'confirmed' : 'tentative', ['', '测试', '']);
      evidence.push(...testFacts.slice(1));
    }
  }
  if (!events.length) evidence.push('当前没有仍有效的Spring/Upthrust候选；不从区间位置补造事件或方向。');
  if (ambiguous) evidence.push(`${ambiguous}根K线同时越过上下沿，无法从OHLC判断顺序，未创建单向扫回事件。`);
  if (revoked) evidence.push(`${revoked}项候选因极值越界、到期或区间结束撤销，未继续推荐旧事件。`);
  const sides = new Set(events.map(e => e.side));
  if (sides.size > 1) evidence.push('区间内双侧扫回事件并存，方向冲突，保持中性。');
  const confirmed = events.filter(e => e.test?.confirmed !== undefined).at(-1);
  if (confirmed && latestAmbiguous > confirmed.test!.confirmed!) evidence.push('测试通过后又出现双侧扫回，保留历史测试事实，当前方向保持中性。');
  const sweepScore = r.ended === undefined && sides.size === 1 && confirmed && latestAmbiguous < confirmed.test!.confirmed! ? confirmed.side * 1.5 : 0;
  const breakout = wyckoffBreakoutEvents(bars, r, market.symbol, market.interval);
  const conflict = sweepScore * breakout.score < 0;
  if (conflict) evidence.push('扫回测试与区间突破跟随的方向冲突，本轮保持中性。');
  return { structures: [...structures, ...breakout.structures], evidence: [...evidence, ...breakout.evidence], limitations,
    score: conflict ? 0 : Math.max(-2, Math.min(2, sweepScore + breakout.score)) };
}
