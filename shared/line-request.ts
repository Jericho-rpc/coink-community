import { readExplicitChartPrices } from './chart-price';
import { orderedLinePoints, type LineExtent, type LinePoint } from './line-geometry';

/** Geometric line segments are distinct from Chan's structural segments. */
export function requestedLineExtent(message: string, method = ''): LineExtent | undefined {
  const positive = message.split(/[，。；;\n]/).filter(clause => !/^\s*(?:请\s*)?(?:不要|不是|不用|无需|禁止|别|\b(?:not|without|don['’]t)\b)/i.test(clause)).join(' ').replace(/不是缠论线段/g, '');
  if (!/画|绘|连接|\b(?:draw|plot|connect)\b/i.test(positive)) return;
  if (/向右(?:的)?射线|右射线|\bright[ -]?(?:ward)?\s*ray\b/i.test(positive)) return 'ray-right';
  if (/无限(?:水平)?直线|无限水平线|\binfinite\s+(?:horizontal\s+)?line\b/i.test(positive)) return 'infinite';
  const chan = /缠论|chan[ -]?segment|(?:第\s*[一二三四五六七八九十\d]+|递归)\s*层.*线段|线段中枢/i.test(positive);
  if (/线段|\bline\s+segment\b/i.test(positive) && !chan && (method !== '缠论' || /几何|两点|两个.*点|UTC|时间戳/i.test(positive))) return 'segment';
}
export function explicitLineAnchors(message: string): { points?: [LinePoint, LinePoint]; issue?: string } {
  const times = [...message.matchAll(/(?:UTC\s*时间|UTC|时间戳)\s*[:：=]?\s*(\d+(?:\.\d+)?)/gi)];
  if (!times.length) return {};
  if (times.length !== 2) return { issue: '请给出两个锚点，格式为“UTC时间 1794268800 价格 100 到 UTC时间 1794268860 价格 160”。未绘图。' };
  const prices = readExplicitChartPrices(message);
  if (prices.issue) return { issue: prices.issue };
  const points: LinePoint[] = [];
  for (let i = 0; i < times.length; i++) {
    const token = times[i], time = Number(token[1]), following = prices.prices.filter(p => p.start >= token.index! + token[0].length && p.start < (times[i + 1]?.index ?? message.length));
    if (!Number.isFinite(time) || time <= 0 || time > 1e11 || following.length !== 1) return { issue: '每个UTC时间后须对应一个完整正价位；未猜测或替换锚点。' };
    points.push({ time, price: following[0].value });
  }
  try { return { points: orderedLinePoints(points[0], points[1]) }; } catch (error) { return { issue: (error as Error).message }; }
}
