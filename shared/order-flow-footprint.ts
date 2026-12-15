import type { FootprintBar, FootprintCell, FootprintOptions, OrderFlowFootprint } from './order-flow.ts';
import type { OrderFlowTrade } from './order-flow.ts';

const MAX_ROWS = 32, MAX_BARS = 6, RATIO = 3, STACK = 3;
const decimal = (value: number) => {
  const [coefficient, exponent = '0'] = value.toString().toLowerCase().split('e');
  const [whole, fraction = ''] = coefficient.split('.');
  return { integer: BigInt(whole + fraction), exponent: Number(exponent) - fraction.length };
};
const priceIndex = (price: number, step: number) => {
  const p = decimal(price), s = decimal(step), shift = p.exponent - s.exponent;
  const index = p.integer * 10n ** BigInt(Math.max(0, shift)) / (s.integer * 10n ** BigInt(Math.max(0, -shift)));
  if (index > BigInt(Number.MAX_SAFE_INTEGER - MAX_ROWS)) throw new Error('价格分组精度超出支持范围，请调大价格间隔。');
  return Number(index);
};
const levelPrice = (index: number, step: number) => {
  const s = decimal(step);
  const price = Number(`${BigInt(index) * s.integer}e${s.exponent}`);
  if (!Number.isFinite(price)) throw new Error('价格分组超出数值范围。');
  return price;
};
const niceStep = (target: number) => {
  const power = Math.floor(Math.log10(target)), magnitude = 10 ** power, normalized = target / magnitude;
  const step = (normalized <= 1 ? 1 : normalized <= 2 ? 2 : normalized <= 5 ? 5 : 10) * magnitude;
  return Number(step.toPrecision(12));
};

/** A price/volume footprint of observed taker executions, never inferred from candle direction. */
export function buildOrderFlowFootprint(trades: OrderFlowTrade[], asOfMs: number, options: FootprintOptions = {}, signalsAvailable = true): OrderFlowFootprint {
  try {
    const barSeconds = options.barSeconds ?? 60;
    if (![10, 30, 60, 300, 900].includes(barSeconds) || !Number.isSafeInteger(asOfMs) || trades.length > 5000) throw new Error('足迹时间范围无效。');
    const barMs = barSeconds * 1000, windowStart = Math.floor(asOfMs / barMs) * barMs - (MAX_BARS - 1) * barMs;
    const eligible = trades.filter(t => t.timeMs <= asOfMs).sort((a, b) => a.timeMs - b.timeMs);
    const observed = eligible.filter(t => t.timeMs >= windowStart);
    if (!observed.length) return { status: 'unavailable', reason: '当前足迹区间没有可用的逐价成交；不从K线成交量推算。' };
    if (observed.some(t => !Number.isSafeInteger(t.timeMs) || t.timeMs <= 0 || !Number.isFinite(t.price) || t.price <= 0 || !Number.isFinite(t.quantity) || t.quantity <= 0 || t.side !== 'buy' && t.side !== 'sell')) throw new Error('足迹成交字段无效。');
    const prices = observed.map(t => t.price), low = Math.min(...prices), high = Math.max(...prices);
    const autoStep = options.priceStep === undefined;
    let priceStep = options.priceStep ?? niceStep(Math.max((high - low) / (MAX_ROWS - 1), high * 1e-10, high === low ? high * 1e-5 : Number.MIN_VALUE));
    if (!Number.isFinite(priceStep) || priceStep <= 0) throw new Error('价格间隔必须为有限正数。');
    let first = priceIndex(low, priceStep), last = priceIndex(high, priceStep);
    if (autoStep && last - first + 1 > MAX_ROWS) { priceStep = niceStep(priceStep * 1.01); first = priceIndex(low, priceStep); last = priceIndex(high, priceStep); }
    if (last - first + 1 > MAX_ROWS) throw new Error('此价格间隔会超过32行，请增大价格间隔。');
    const priceLevels = Array.from({ length: last - first + 1 }, (_, i) => levelPrice(first + i, priceStep));
    const grouped = new Map<number, FootprintBar>();
    for (const trade of observed) {
      const timeMs = Math.floor(trade.timeMs / barMs) * barMs;
      let bar = grouped.get(timeMs);
      if (!bar) {
        const cells: FootprintCell[] = priceLevels.map((price, i) => ({ price, priceUpper: levelPrice(first + i + 1, priceStep), buyVolume: 0, sellVolume: 0, records: 0, buyImbalance: false, sellImbalance: false, stackedBuy: false, stackedSell: false }));
        bar = { timeMs, closed: timeMs + barMs <= asOfMs, partialStart: eligible[0].timeMs > timeMs, records: 0, buyVolume: 0, sellVolume: 0, delta: 0, cells, pocPrice: 0, valueAreaLow: 0, valueAreaHigh: 0 };
        grouped.set(timeMs, bar);
      }
      const cell = bar.cells[priceIndex(trade.price, priceStep) - first];
      if (trade.side === 'buy') { cell.buyVolume += trade.quantity; bar.buyVolume += trade.quantity; } else { cell.sellVolume += trade.quantity; bar.sellVolume += trade.quantity; }
      cell.records++; bar.records++;
    }
    const bars = [...grouped.values()].sort((a, b) => a.timeMs - b.timeMs);
    for (const bar of bars) {
      bar.delta = bar.buyVolume - bar.sellVolume;
      const volumes = bar.cells.map(c => c.buyVolume + c.sellVolume), total = bar.buyVolume + bar.sellVolume;
      if (!Number.isFinite(total) || !volumes.every(Number.isFinite)) throw new Error('足迹成交量超出数值范围。');
      const poc = volumes.indexOf(Math.max(...volumes));
      bar.pocPrice = bar.cells[poc].price;
      let left = poc, right = poc, accumulated = volumes[poc];
      while (accumulated < total * .7 && (left > 0 || right < volumes.length - 1)) {
        if (right === volumes.length - 1 || left > 0 && volumes[left - 1] >= volumes[right + 1]) accumulated += volumes[--left];
        else accumulated += volumes[++right];
      }
      bar.valueAreaLow = bar.cells[left].price; bar.valueAreaHigh = bar.cells[right].priceUpper;
      if (!signalsAvailable) continue;
      for (let i = 0; i < bar.cells.length; i++) {
        const cell = bar.cells[i], below = bar.cells[i - 1], above = bar.cells[i + 1];
        // Missing/zero opposition cannot establish a finite ratio. Outer rows
        // likewise have no diagonal comparison on the absent side.
        cell.buyImbalance = Boolean(below && below.sellVolume > 0 && cell.buyVolume > 0 && cell.buyVolume / below.sellVolume >= RATIO);
        cell.sellImbalance = Boolean(above && above.buyVolume > 0 && cell.sellVolume > 0 && cell.sellVolume / above.buyVolume >= RATIO);
      }
      for (const side of ['buy', 'sell'] as const) {
        const flag = side === 'buy' ? 'buyImbalance' : 'sellImbalance', stack = side === 'buy' ? 'stackedBuy' : 'stackedSell';
        let start = 0;
        while (start < bar.cells.length) {
          if (!bar.cells[start][flag]) { start++; continue; }
          let end = start + 1; while (end < bar.cells.length && bar.cells[end][flag]) end++;
          if (end - start >= STACK) for (let i = start; i < end; i++) bar.cells[i][stack] = true;
          start = end;
        }
      }
    }
    const warnings = ['足迹仅汇总收到的主动成交；首段可能被样本截断，当前区间尚未收盘，不代表交易所完整K线足迹。', '买方与下一低价行卖方比较；卖方与上一高价行买方比较。至少3:1才标记，连续3个相邻同侧价行标为堆叠；对侧为0或缺失不计算比值。', 'POC为单个区间内成交量最大的价格组；并列取低价。70%价值区从POC向较大邻接量扩展，邻接量相同时先低价。价格组采用下界包含、上界不含。'];
    if (autoStep) warnings.push('自动价格间隔取自当前足迹价格范围；刷新时可能变化，不是交易所最小报价单位。可手动固定间隔以比较失衡。');
    if (!signalsAvailable) warnings.push('成交有断档或采集滞后，本次保留已收到的价格分布，暂停失衡识别。');
    return { status: 'available', barSeconds, priceStep, autoStep, firstTradeMs: observed[0].timeMs, lastTradeMs: observed.at(-1)!.timeMs, records: observed.length, imbalanceRatio: RATIO, stackedLevels: STACK, signalsAvailable, priceLevels, bars, warnings };
  } catch (error) { return { status: 'unavailable', reason: error instanceof Error ? error.message : '逐价成交不足，足迹不可用。' }; }
}
