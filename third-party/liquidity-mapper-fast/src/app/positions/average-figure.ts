/**
 * The picture in the positions' help: a falling market in which 1 BTC was bought at 50,000 and 1 BTC more at 46,000, so the position's dot, which
 * stays under the candle it was opened in, stands at the average, 48,000, where that candle never traded. Drawn in the theme's colours; the
 * candles are faint and grey, so the only colour is the position's. Its width is the text's (`.help-fig`), one viewBox unit a pixel at about 350.
 */
import { t } from '../i18n.ts';

const W = 350, H = 124;
/** The closes of the candles, the first one the first candle's open. */
const PATH = [50_350, 50_150, 50_000, 49_700, 49_800, 49_100, 48_700, 48_850, 48_100, 47_400, 46_500, 46_000, 46_250];
/** The candles opened in and added in, and where the labels begin (the room right of it is theirs). */
const OPENED = 1, ADDED = 10, LABELS = 250;
const x = (i: number): number => 20 + i * 18;
const y = (price: number): number => 12 + (50_700 - price) / 5_300 * (H - 22);

type Attrs = Record<string, string | number>;
const NS = 'http://www.w3.org/2000/svg';
function mark(parent: Element, name: string, attrs: Attrs, text?: string): void {
  const node = document.createElementNS(NS, name);
  for (const [key, value] of Object.entries(attrs)) node.setAttribute(key, String(value));
  if (text !== undefined) node.textContent = text;
  parent.append(node);
}

export function averageFigure(): Element {
  const svg = document.createElementNS(NS, 'svg');
  svg.setAttribute('class', 'help-fig'); svg.setAttribute('viewBox', `0 0 ${W} ${H}`); svg.setAttribute('role', 'img');
  svg.setAttribute('aria-label', t('A position of 1 BTC opened at 50,000, with 1 BTC added at 46,000: its dot moves down to the average, 48,000.'));
  const xo = x(OPENED), xa = x(ADDED), opened = y(50_000), added = y(46_000), average = y(48_000);
  // The three prices, each a dotted line from its mark to its label.
  for (const [from, at, colour] of [[xo + 8, opened, 'var(--muted)'], [xo + 11, average, 'var(--bid)'], [xa + 8, added, 'var(--muted)']] as const) {
    mark(svg, 'line', { x1: from, x2: LABELS - 5, y1: at, y2: at, stroke: colour, 'stroke-dasharray': '2 3' });
  }
  const candles = document.createElementNS(NS, 'g');
  candles.setAttribute('opacity', '.45');
  for (let i = 1; i < PATH.length; i++) {
    const open = PATH[i - 1]!, close = PATH[i]!, at = x(i - 1), top = Math.max(open, close), low = Math.min(open, close);
    mark(candles, 'line', { x1: at, x2: at, y1: y(top + 130 + (i * 37) % 90), y2: y(low - 110 - (i * 53) % 90), stroke: 'var(--muted)' });
    mark(candles, 'rect', { x: at - 4.5, y: y(top), width: 9, height: Math.max(1.5, y(low) - y(top)), fill: close > open ? 'var(--bg)' : 'var(--muted)', stroke: 'var(--muted)' });
  }
  svg.append(candles);
  // The two purchases, dashed, and the dot: from where it was opened down to the average.
  for (const [cx, cy] of [[xo, opened], [xa, added]] as const) mark(svg, 'circle', { cx, cy, r: 6, fill: 'none', stroke: 'var(--bid)', 'stroke-width': 1.8, 'stroke-dasharray': '2.4 2.4' });
  mark(svg, 'line', { x1: xo, x2: xo, y1: opened + 8, y2: average - 11, stroke: 'var(--bid)', 'stroke-width': 1.5 });
  mark(svg, 'path', { d: `M${xo - 4} ${average - 15} l4 5 l4 -5`, fill: 'none', stroke: 'var(--bid)', 'stroke-width': 1.5 });
  mark(svg, 'circle', { cx: xo, cy: average, r: 9, fill: 'var(--bid)', 'fill-opacity': .24, stroke: 'var(--bid)', 'stroke-width': 2.2 });
  mark(svg, 'text', { x: LABELS, y: opened + 4 }, t('1 BTC at 50,000'));
  mark(svg, 'text', { x: LABELS, y: average + 4, class: 'main' }, t('Average 48,000'));
  mark(svg, 'text', { x: LABELS, y: added + 4 }, t('+1 BTC at 46,000'));
  return svg;
}
