import type { FlowDivergence, FlowPriceBar, FlowPricePoint, OrderFlowStructure } from './order-flow.ts';
import type { OrderFlowTrade } from './order-flow.ts';
import { orderFlowTradeId } from './order-flow-audit.ts';

const SPAN = 2, MAX_BARS = 120;
const priceTolerance = (a: number, b: number) => Math.max(Math.abs(a), Math.abs(b)) * Number.EPSILON * 32;

/** Compare CVD at the exact price extremes of consecutive, confirmed price pivots. */
export function buildOrderFlowStructure(trades: OrderFlowTrade[], asOfMs: number, barSeconds = 60, signalsAvailable = true): OrderFlowStructure {
  try {
    if (!Number.isSafeInteger(asOfMs) || asOfMs <= 0 || ![10, 30, 60, 300, 900].includes(barSeconds) || trades.length > 5000) throw new Error('价格/CVD分析参数无效。');
    const barMs = barSeconds * 1000, start = Math.floor(asOfMs / barMs) * barMs - (MAX_BARS - 1) * barMs;
    if (trades.some(t => !orderFlowTradeId.test(t.id) || !Number.isSafeInteger(t.timeMs) || t.timeMs <= 0 || !Number.isFinite(t.price) || t.price <= 0 || !Number.isFinite(t.quantity) || t.quantity <= 0 || t.side !== 'buy' && t.side !== 'sell')) throw new Error('价格/CVD逐笔字段无效。');
    if (new Set(trades.map(t => t.id)).size !== trades.length) throw new Error('价格/CVD逐笔编号重复。');
    const ordered = trades.filter(t => t.timeMs <= asOfMs).sort((a, b) => a.timeMs - b.timeMs);
    const observed = ordered.filter(t => t.timeMs >= start);
    if (!observed.length) return { status: 'unavailable', reason: '本窗口没有逐笔价格与主动成交，不能识别CVD背离。' };
    const tradeOrder = new Map(observed.map((trade, index) => [trade.id, index]));
    type WorkingBar = FlowPriceBar & { first: FlowPricePoint; last: FlowPricePoint; cvdHigh: FlowPricePoint; cvdLow: FlowPricePoint };
    const grouped = new Map<number, WorkingBar>();
    let cvd = 0, volume = 0, buyVolume = 0, sellVolume = 0;
    for (const trade of observed) {
      const before = cvd, delta = trade.side === 'buy' ? trade.quantity : -trade.quantity;
      cvd += delta; volume += trade.quantity;
      if (trade.side === 'buy') buyVolume += trade.quantity; else sellVolume += trade.quantity;
      if (!Number.isFinite(cvd) || !Number.isFinite(volume)) throw new Error('价格/CVD成交量超出数值范围。');
      const point: FlowPricePoint = { tradeId: trade.id, timeMs: trade.timeMs, price: trade.price, cvd };
      const timeMs = Math.floor(trade.timeMs / barMs) * barMs;
      let bar = grouped.get(timeMs);
      if (!bar) {
        bar = { timeMs, closed: timeMs + barMs <= asOfMs, partialStart: ordered[0].timeMs > timeMs, records: 0,
          open: trade.price, high: trade.price, low: trade.price, close: trade.price, delta: 0, cvdOpen: before, cvdClose: cvd,
          highPoint: point, lowPoint: point, first: point, last: point, cvdHigh: point, cvdLow: point };
        grouped.set(timeMs, bar);
      }
      // Equal-price extrema use the last actual execution at that price.
      if (trade.price >= bar.high) { bar.high = trade.price; bar.highPoint = point; }
      if (trade.price <= bar.low) { bar.low = trade.price; bar.lowPoint = point; }
      if (cvd >= bar.cvdHigh.cvd) bar.cvdHigh = point;
      if (cvd <= bar.cvdLow.cvd) bar.cvdLow = point;
      bar.last = point; bar.close = trade.price; bar.delta += delta; bar.cvdClose = cvd; bar.records++;
    }
    const work = [...grouped.values()], bars: FlowPriceBar[] = [], path: FlowPricePoint[] = [];
    for (const { first, last, cvdHigh, cvdLow, ...bar } of work) {
      bars.push(bar);
      const vertices = new Map([first, last, cvdHigh, cvdLow, bar.highPoint, bar.lowPoint].map(p => [p.tradeId, p]));
      path.push(...[...vertices.values()].sort((a, b) => tradeOrder.get(a.tradeId)! - tradeOrder.get(b.tradeId)!));
    }
    const usable = (b: FlowPriceBar) => b.closed && !b.partialStart;
    // Missing price bars remain gaps. Neither empty candles nor pivot shoulders are invented.
    let longest = 0, length = 0;
    for (let i = 0; i < bars.length; i++) {
      length = usable(bars[i]) ? (i && bars[i].timeMs === bars[i - 1].timeMs + barMs ? length + 1 : 1) : 0;
      longest = Math.max(longest, length);
    }
    const signalState = !signalsAvailable ? 'paused' : longest < 8 ? 'insufficient-sample' : 'ready';
    const divergences: FlowDivergence[] = [];
    const volumeTolerance = volume * 1e-10;
    if (signalState === 'ready') for (const direction of ['bullish', 'bearish'] as const) {
      const field = direction === 'bullish' ? 'low' : 'high';
      let previous: { bar: FlowPriceBar; index: number } | undefined;
      for (let i = SPAN; i < bars.length - SPAN; i++) {
        const window = bars.slice(i - SPAN, i + SPAN + 1), bar = bars[i];
        if (!window.every((b, j) => usable(b) && b.timeMs === window[0].timeMs + j * barMs)) continue;
        if (!window.every(b => b === bar || (direction === 'bullish' ? b.low - bar.low : bar.high - b.high) > priceTolerance(b[field], bar[field]))) continue;
        const contiguous = previous && bars.slice(previous.index - SPAN, i + SPAN + 1).every((b, j, all) => usable(b) && b.timeMs === all[0].timeMs + j * barMs);
        if (previous && contiguous) {
          const from = direction === 'bullish' ? previous.bar.lowPoint : previous.bar.highPoint;
          const to = direction === 'bullish' ? bar.lowPoint : bar.highPoint;
          // Positive changes describe regular divergence. Both negative describe
          // hidden divergence; equality or matching price/CVD movement is neither.
          const priceMove = direction === 'bullish' ? from.price - to.price : to.price - from.price;
          const cvdMove = direction === 'bullish' ? to.cvd - from.cvd : from.cvd - to.cvd;
          const tolerance = priceTolerance(from.price, to.price);
          const kind = priceMove > tolerance && cvdMove > volumeTolerance ? 'regular'
            : priceMove < -tolerance && cvdMove < -volumeTolerance ? 'hidden' : undefined;
          if (kind) {
            const observedAtMs = bars[i + SPAN].timeMs + barMs;
            const extended = observed.find(t => t.timeMs >= observedAtMs && (direction === 'bullish' ? to.price - t.price : t.price - to.price) > priceTolerance(to.price, t.price));
            divergences.push({ id: `${kind === 'hidden' ? 'hidden:' : ''}${direction}:${from.tradeId}:${to.tradeId}`, kind, direction, status: extended ? 'invalidated' : 'candidate', from, to, observedAtMs, ...(extended ? { invalidatedAtMs: extended.timeMs } : {}), evidence: {
              schema: 1, windowStartMs: start, asOfMs, buyVolume, sellVolume, volume,
              pivotBarTimesMs: [previous.bar.timeMs, bar.timeMs], priceTolerance: tolerance, volumeTolerance,
              ...(extended ? { invalidation: { tradeId: extended.id, timeMs: extended.timeMs, price: extended.price } } : {}),
            } });
          }
        }
        previous = { bar, index: i };
      }
    }
    const reason = signalState === 'paused' ? '成交断档或采集滞后，暂停背离识别。' : signalState === 'insufficient-sample' ? '至少需要8个连续、已结束且起点未截断的成交区间，才能容纳两处左右各2区间确认的拐点。' : divergences.length ? '仅列出本样本内已观测的背离几何候选；候选失效时保留历史记录。' : '样本已足够检查，目前没有符合规则的常规或隐藏CVD背离。';
    return { status: 'available', method: 'coink-cvd-pivots-v2', barSeconds, pivotSpan: SPAN, firstTradeMs: observed[0].timeMs, lastTradeMs: observed.at(-1)!.timeMs, records: observed.length, signalState, reason, bars, path, divergences: divergences.sort((a, b) => a.observedAtMs - b.observedAtMs).slice(-4), warnings: [
      '价格与CVD只来自此处列明的同一批逐笔成交；CVD从本分析窗口0累计，与上方采集段CVD的起点和范围可能不同。价格和CVD各用独立纵轴。',
      '显示曲线为保留各区间首末笔、价格极值和CVD极值的抽样连线；中间成交未逐笔绘制，空时间区间断开，不跨空区间连接背离。',
      '价格拐点必须严格高于或低于左右各2个连续已结束区间；相邻同类拐点配对，比较价格极值那笔成交之后的CVD。同价多次出现时取最后一笔；不要求CVD自身同时形成独立拐点。',
      '常规看涨：价格更低低点、对应CVD更高；常规看跌：价格更高高点、对应CVD更低。隐藏看涨：价格低点抬高、对应CVD更低；隐藏看跌：价格高点降低、对应CVD更高。浮点容差不是显著性检验。',
      '隐藏背离仅比较上述两处价格拐点和对应CVD，未独立验证既有趋势或趋势延续；同样不能据此确认挂单吸收。',
      '右侧2区间结束后才可观测候选，不能提前到拐点发生时。按本地失效规则，确认后成交跌破第二低点（看涨）或突破第二高点（看跌）时标记失效，常规和隐藏均如此；候选不等于趋势反转、延续或入场信号。',
      '仅保留最近4条常规或隐藏背离候选及失效记录；窗口滑动后，已离开范围的记录不再列出。',
      '分析使用收到的样本，空区间不填补，断档或截断区间之间不连线。同毫秒成交保留样本顺序。',
    ] };
  } catch (error) { return { status: 'unavailable', reason: error instanceof Error ? error.message : '价格/CVD结构不可用。' }; }
}
