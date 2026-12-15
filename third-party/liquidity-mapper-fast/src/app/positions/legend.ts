/**
 * The +PnL positions' rows in the map's legend (the approved mock's), under the title and the candle's figures: which colour is which side,
 * whose positions they are and where each dot stands, the size scale (three rings of the dots' own sizes, `dotRadius`), the smallest position shown where the visitor set one, and in a sentence what
 * the group is and why a dot can stand away from the price (the help says more). The heat pane draws them in its legend's plate
 * (`positionsLegend`), so the liquidation levels' caption below the plate moves down with them; they wrap to the room the legend has beside
 * the corner tools. Each phrase is one whole text a group, so every language words it as a whole.
 */
import { t } from '../i18n.ts';
import { compactUsd } from '../format.ts';
import type { Palette } from '../theme.ts';
import { wrapText } from '../text-fit.ts';
import { sizeText } from '../sizes.ts';
import { SIZE_KEY, dotRadius, type PositionsGroup } from './model.ts';

/** A block of the legend: its size (CSS px) and how it is drawn with its top left at (`x`, `y`). */
export interface LegendBlock { width: number; height: number; paint(ctx: CanvasRenderingContext2D, x: number, y: number): void }

const FONT = '11px ui-sans-serif, system-ui, sans-serif';
/** A text row's height, and the size key's (its largest ring, $1M, is 21 px across). */
const ROW_H = 14;
const KEY_H = Math.ceil(2 * dotRadius(SIZE_KEY[SIZE_KEY.length - 1]!)) + 3;
/** The room above the rows, where a hairline sets them apart from the candle's figures. */
const TOP = 7;

/** Whose positions, and where each dot stands: one whole phrase a group. */
export function legendTitle(group: PositionsGroup): string {
  return group === 'profitable' ? t('+PnL traders\' BTC positions, at average entry price and opening time')
    : group === 'losing' ? t('−PnL traders\' BTC positions, at average entry price and opening time') : t('Everyone\'s BTC positions, at average entry price and opening time');
}
/** What the group is, and why a dot can stand away from the price: one whole text a group. */
export function legendSentence(group: PositionsGroup): string {
  return group === 'profitable' ? t('+PnL: traders in profit on Hyperliquid. Adding to a position can move its dot away from the price.')
    : group === 'losing' ? t('−PnL: traders at a loss on Hyperliquid. Adding to a position can move its dot away from the price.')
      : t('Everyone: all the traders HyperTracker records on Hyperliquid, in a group or not. Adding to a position can move its dot away from the price.');
}

/** That only the larger positions are shown ("Only $100K and larger"), or '' where every one is. */
export const onlyWords = (minUsd: number): string => minUsd > 0 ? t('Only {size} and larger', { size: `$${sizeText(minUsd)}` }) : '';

interface Item { w: number; draw(ctx: CanvasRenderingContext2D, x: number, mid: number): void }
interface Line { h: number; w: number; items: { x: number; item: Item }[] }

const rgba = (hex: string, a: number): string => {
  const h = hex.replace('#', ''), full = h.length === 3 ? [...h].map(c => c + c).join('') : h.slice(0, 6), n = parseInt(full, 16);
  return Number.isFinite(n) ? `rgba(${(n >> 16) & 255},${(n >> 8) & 255},${n & 255},${a})` : hex;
};

let held: { key: string; block: LegendBlock } | null = null;

/**
 * The rows for `group` in `room` px (the legend's width beside the corner tools), in `p`'s colours.
 * Laid out once per room, group, palette and language, then only drawn (the pointer's layer draws the legend on every move).
 */
export function positionsLegend(ctx: CanvasRenderingContext2D, o: { room: number; palette: Palette; group: PositionsGroup; minUsd?: number }): LegendBlock {
  const p = o.palette, max = Math.max(120, Math.floor(o.room - 14)), title = legendTitle(o.group), sentence = legendSentence(o.group), only = onlyWords(o.minUsd ?? 0);
  const key = `${max}|${p.bid}|${p.ask}|${p.text}|${p.muted}|${title}|${sentence}|${only}`;
  if (held?.key === key) return held.block;
  const font = ctx.font;
  ctx.font = FONT;
  const wide = (text: string): number => ctx.measureText(text).width;
  const text = (s: string, colour: string): Item => ({ w: wide(s), draw: (c, x, mid) => { c.fillStyle = colour; c.fillText(s, x, mid + 4); } });
  // A side's swatch, the mock's: a dot of its colour at 55 % with a hairline of it, then its name in its colour.
  const side = (name: string, colour: string): Item => {
    const w = wide(name);
    return { w: 13 + w, draw: (c, x, mid) => {
      c.beginPath(); c.arc(x + 4.5, mid, 4, 0, Math.PI * 2); c.fillStyle = rgba(colour, 0.55); c.fill();
      c.lineWidth = 1; c.strokeStyle = colour; c.stroke();
      c.fillStyle = colour; c.fillText(name, x + 13, mid + 4);
    } };
  };
  // The size key: "Size", then each value's ring at the dots' own size, a faint fill and a hairline, its value after it.
  const sizeKey = ((): Item => {
    const label = t('Size'), parts = SIZE_KEY.map(usd => ({ r: dotRadius(usd), name: `$${compactUsd(usd)}` }));
    const w = wide(label) + parts.reduce((s, q) => s + 8 + 2 * q.r + 4 + wide(q.name), 0);
    return { w, draw: (c, x, mid) => {
      c.fillStyle = p.muted; c.fillText(label, x, mid + 4);
      let at = x + wide(label);
      for (const q of parts) {
        at += 8;
        c.beginPath(); c.arc(at + q.r, mid, q.r - 0.5, 0, Math.PI * 2);
        c.fillStyle = rgba(p.text, 0.09); c.fill(); c.lineWidth = 1; c.strokeStyle = rgba(p.text, 0.7); c.stroke();
        at += 2 * q.r + 4;
        c.fillStyle = p.muted; c.fillText(q.name, at, mid + 4);
        at += wide(q.name);
      }
    } };
  })();
  const rule: Item = { w: 1, draw: (c, x, mid) => { c.fillStyle = rgba(p.text, 0.18); c.fillRect(x, mid - 6, 1, 12); } };
  // The first rows: the two sides, then whose positions (on its own rows where it does not fit beside them), then the size key (beside the
  // phrase where it fits, after a hairline, else on a row of its own).
  const lines: Line[] = [];
  let line: Line = { h: ROW_H, w: 0, items: [] };
  const put = (item: Item, gap: number, h = ROW_H): void => {
    if (line.items.length && line.w + gap + item.w > max) { lines.push(line); line = { h: ROW_H, w: 0, items: [] }; gap = 0; }
    const x = line.items.length ? line.w + gap : 0;
    line.items.push({ x, item }); line.w = x + item.w; line.h = Math.max(line.h, h);
  };
  put(side(t('Longs'), p.bid), 0);
  put(side(t('Shorts'), p.ask), 10);
  if (line.w + 10 + wide(title) <= max) put(text(title, p.text), 10);
  else for (const piece of wrapText(wide, title, max)) { lines.push(line); line = { h: ROW_H, w: 0, items: [] }; put(text(piece, p.text), 0); }
  if (line.w + 21 + sizeKey.w <= max) { put(rule, 10); put(sizeKey, 10, KEY_H); }
  else { lines.push(line); line = { h: KEY_H, w: 0, items: [] }; put(sizeKey, 0, KEY_H); }
  if (only) put(text(only, p.text), 10);
  lines.push(line);
  for (const piece of wrapText(wide, sentence, max)) lines.push({ h: ROW_H, w: wide(piece), items: [{ x: 0, item: text(piece, p.muted) }] });
  ctx.font = font;
  const width = Math.max(...lines.map(l => l.w)), height = TOP + lines.reduce((s, l) => s + l.h, 0) + 2;
  const block: LegendBlock = {
    width, height,
    paint: (c, x, y) => {
      c.save();
      c.font = FONT; c.textAlign = 'left'; c.textBaseline = 'alphabetic';
      c.fillStyle = rgba(p.text, 0.12); c.fillRect(x, y + 3, width, 1);
      let top = y + TOP;
      for (const l of lines) {
        for (const { x: dx, item } of l.items) item.draw(c, x + dx, top + l.h / 2);
        top += l.h;
      }
      c.restore();
    },
  };
  held = { key, block };
  return block;
}
