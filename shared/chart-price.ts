export type ExplicitChartPrice = { value: number; start: number; end: number };
export type ExplicitChartPrices = { prices: ExplicitChartPrice[]; issue?: string };

const amount = String.raw`[+-]?(?:\d[\d.]*(?:,\d[\d.]*)*|\.\d[\d.]*)(?:e[+-]?\d*)?`;
const phrases = new RegExp(String.raw`(?:价(?:格|位)?(?:[为是到在：:=])?|移动到|移到|移至|改[为成]|调整到|在|\bprice\s*(?:of|is|at|[:=])?)\s*\$?(${amount})`, 'gi');
const continuation = new RegExp(String.raw`^\s*(?:以及|和|与|及|、)\s*\$?(${amount})`, 'i');
const plain = /^[+-]?(?:\d+(?:\.\d*)?|\.\d+)(?:e[+-]?\d+)?$/i;
const grouped = /^[+-]?\d{1,3}(?:,\d{3})+(?:\.\d*)?(?:e[+-]?\d+)?$/i;

// Compare decimal values, not their spelling or binary floating-point bits.
// Trailing zeros, grouping and scientific notation can describe the same price.
function decimalIdentity(amount: string): string {
  const [mantissa, exponent = '0'] = amount.replaceAll(',', '').replace(/^\+/, '').toLowerCase().split('e');
  const [integer, fraction = ''] = mantissa.split('.');
  const digits = (integer + fraction).replace(/^0+/, '');
  const trailing = digits.match(/0+$/)?.[0].length ?? 0;
  return `${digits.slice(0, digits.length - trailing)}e${Number(exponent) - fraction.length + trailing}`;
}

/** User price anchors must consume a complete number; a valid numeric prefix
 * cannot stand in for a malformed amount or an unsupported unit. */
export function readExplicitChartPrices(message: string): ExplicitChartPrices {
  const prices: ExplicitChartPrice[] = [];
  for (const match of message.matchAll(phrases)) {
    const candidates = [{ index: match.index!, text: match[0], amount: match[1] }];
    let cursor = match.index! + match[0].length;
    for (;;) {
      const unit = message.slice(cursor).match(/^\s*(?:USDT\b|USD\b|美元|美金)/i)?.[0] ?? '';
      const next = message.slice(cursor + unit.length).match(continuation);
      if (!next) break;
      candidates.push({ index: cursor + unit.length, text: next[0], amount: next[1] });
      cursor += unit.length + next[0].length;
    }
    for (const candidate of candidates) {
      const start = candidate.index, numberEnd = start + candidate.text.length;
      const after = message.slice(numberEnd), suffix = after.trimStart();
      if (/^(?:小时|分钟|秒|[hm]\b|日|根|条|个|倍|[%％]|像素)/i.test(suffix)) break;
      if (/线宽.{0,5}$/.test(message.slice(Math.max(0, start - 8), start))) break;
      const unit = after.match(/^\s*(?:USDT\b|USD\b|美元|美金)/i)?.[0] ?? '';
      const remainder = message.slice(numberEnd + unit.length).trimStart();
      if ((!plain.test(candidate.amount) && !grouped.test(candidate.amount)) || /^(?:[a-z\d_.]|,\d|万|亿|千)/i.test(remainder)) {
        return { prices: [], issue: '请填写完整的绘图价位；支持小数和科学记数法，千分位须按三位分组，不使用缩写单位。' };
      }
      const value = Number(candidate.amount.replaceAll(',', ''));
      if (!Number.isFinite(value) || value <= 0 || value >= 1e12) return { prices: [], issue: '绘图价位须为大于 0、小于 1,000,000,000,000 的有限数值。' };
      if (decimalIdentity(candidate.amount) !== decimalIdentity(String(value))) {
        return { prices: [], issue: '该绘图价位超出可精确保留的数值精度；请减少有效数字后重试。未创建或移动图形。' };
      }
      prices.push({ value, start, end: numberEnd + unit.length });
    }
  }
  return { prices };
}

export function withoutExplicitChartPrices(message: string): string {
  const { prices } = readExplicitChartPrices(message);
  for (const price of prices.toReversed()) message = message.slice(0, price.start) + message.slice(price.end);
  return message;
}
