/**
 * A position's dot under the pointer (Karl, 2026-12-08: the dots have their own pop-up, ahead of the heatmap's): which dot it is, what its box
 * says, and the line drawn from it, which runs at its entry price from where it was first seen to the snapshot it was last seen in, then to the
 * price there, so the profit or loss the box gives is a distance on the chart. `dotAt` and `dotLines` are pure (tests/app-positions-hover.test.mts).
 */
import { clock, price as priceText, usd as usdText } from '../format.ts';
import type { InfoLine } from '../infobox.ts';
import { t } from '../i18n.ts';
import type { Palette } from '../theme.ts';
import { amount, inCoins } from '../units.ts';
import { DOT_GROUP, type PositionsDots } from './format.ts';
import { R_MAX, dotRadius, dotShown, lowerBound, type PlotMap, type PositionsGroup } from './model.ts';

/** A large dot is drawn as a ring (layer.ts): a pointer this near its rim is on it, whatever lies there. */
const RING_FROM = 9;
const RIM_PX = 2.5;

/** A dot, where it is drawn, and how many others of each side the pointer is on. */
export interface DotHit { dots: PositionsDots; i: number; x: number; y: number; r: number; longs: number; shorts: number }

/**
 * The dot a pointer at (`x`, `y`) of the plot is on, or null: a large one whose ring it is on, else the smallest of those that reach it (the small
 * are drawn over the large), then the nearest. Read from each day's times by halves, so a pointer costs only the dots within a dot's reach of it across.
 */
export function dotAt(sets: readonly PositionsDots[], m: PlotMap, group: PositionsGroup, x: number, y: number, slack = 1): DotHit | null {
  const spanT = m.t1 - m.t0, spanP = m.p1 - m.p0;
  if (!(spanT > 0) || !(spanP > 0) || !(m.pw > 0) || !(m.ph > 0)) return null;
  const reach = R_MAX + slack, from = m.t0 + (x - reach) / m.pw * spanT, to = m.t0 + (x + reach) / m.pw * spanT;
  let best: DotHit | null = null, bestD = 0, bestSize = 0, longs = 0, shorts = 0;
  for (const d of sets) {
    if (!d.n || d.t[0]! > to || d.t[d.n - 1]! < from) continue;
    for (let i = lowerBound(d.t, d.n, from); i < d.n && d.t[i]! <= to; i++) {
      if (!dotShown(d.group[i]!, group)) continue;
      const dx = (d.t[i]! - m.t0) / spanT * m.pw - x, dy = (1 - (d.price[i]! - m.p0) / spanP) * m.ph - y, r = dotRadius(d.usd[i]!), dist = dx * dx + dy * dy;
      if (dist > (r + slack) * (r + slack)) continue;
      if (d.side[i]! > 0) longs++; else shorts++;
      // A pixel of radius is one size on screen: within it the nearest is the one pointed at. A ring pointed at comes before any.
      const size = r >= RING_FROM && Math.abs(Math.sqrt(dist) - r) <= RIM_PX ? 0 : Math.floor(r);
      if (!best || size < bestSize || (size === bestSize && dist < bestD)) { best = { dots: d, i, x: x + dx, y: y + dy, r, longs: 0, shorts: 0 }; bestD = dist; bestSize = size; }
    }
  }
  if (!best) return null;
  if (best.dots.side[best.i]! > 0) longs--; else shorts--;
  return { ...best, longs, shorts };
}

/** What a position had made by the price `at` (dollars, and as a share of its entry): `usd` is what it was worth there. */
export function profitAt(usd: number, entry: number, side: number, at: number): { usd: number; share: number } {
  return { usd: side * usd * (1 - entry / at), share: side * (at / entry - 1) };
}

/** The box of a dot (its profit in dollars in either units: it is no size); `at`: the price at the snapshot its day was counted in, null while it is being read. */
export function dotLines(hit: DotHit, at: number | null): InfoLine[] {
  const d = hit.dots, i = hit.i, long = d.side[i]! > 0, usd = d.usd[i]!, entry = d.price[i]!, coins = inCoins();
  const size = !coins ? amount(usd) : at === null ? '' : `≈ ${amount(usd / at)}`, name = long ? t('Long') : t('Short');
  const lines: InfoLine[] = [{ text: `${long ? '▲' : '▼'} ${name}${size ? ` · ${size}` : ''}`, bold: true, color: long ? 'below' : 'above' }];
  const group = d.group[i]!;
  if (group === DOT_GROUP.profitable || group === DOT_GROUP.losing) lines.push({ label: t('Trader'), text: group === DOT_GROUP.profitable ? t('+PnL') : t('−PnL') });
  lines.push({ label: t('First seen'), text: clock(d.t[i]!, true) }, { label: t('Average entry'), text: priceText(entry, 1) }, { label: t('Still open at'), text: clock(d.anchor.asOf, true), rule: true });
  if (at !== null) {
    const made = profitAt(usd, entry, d.side[i]!, at), pct = `${made.share < 0 ? '−' : '+'}${(Math.abs(made.share) * 100).toFixed(1)}%`;
    lines.push({ label: made.usd < 0 ? t('Loss then') : t('Profit then'), text: `≈ ${made.usd < 0 ? '−' : '+'}$${usdText(Math.abs(made.usd))} · ${pct}`, bold: true });
  }
  const others = [hit.longs > 0 ? `▲ ${hit.longs}` : '', hit.shorts > 0 ? `▼ ${hit.shorts}` : ''].filter(Boolean).join('  ');
  if (others) lines.push({ label: t('Others here'), text: others, color: 'muted', rule: true });
  return lines;
}

/** The line waits this long on a dot (a pointer on its way past starts none), then runs this long. */
export const RUN_WAIT_MS = 90;
export const RUN_MS = 420;
/** How far along the line is, `ms` after the pointer came to its dot: 0 to 1, slowing down. */
export const runAt = (ms: number, still: boolean): number => still ? 1 : 1 - (1 - Math.min(1, Math.max(0, (ms - RUN_WAIT_MS) / RUN_MS))) ** 3;
/** The share of the run that goes along the entry price; the rest goes to the price it was last seen at. */
const ALONG = 0.7;

/** The dot ringed, and its line as far as `k` (0 to 1): along its entry to (`end.x`), then up or down to `end.y` (null: no price yet). */
export function paintDotRun(ctx: CanvasRenderingContext2D, hit: DotHit, end: { x: number; y: number | null }, k: number, pw: number, ph: number, p: Palette): void {
  const ink = hit.dots.side[hit.i]! > 0 ? p.bid : p.ask, gone = Math.min(1, k / ALONG), rise = end.y === null ? 0 : Math.max(0, (k - ALONG) / (1 - ALONG));
  const x0 = hit.x + hit.r + 2, x1 = Math.max(x0, end.x), x = x0 + (x1 - x0) * gone, y = end.y === null ? hit.y : hit.y + (end.y - hit.y) * rise;
  ctx.save();
  ctx.beginPath(); ctx.rect(0, 0, pw, ph); ctx.clip();
  const trace = (): void => {
    ctx.beginPath(); ctx.arc(hit.x, hit.y, hit.r + 2, 0, Math.PI * 2);
    if (gone > 0) { ctx.moveTo(x0, hit.y); ctx.lineTo(x, hit.y); }
    if (rise > 0) ctx.lineTo(x, y);
    ctx.stroke();
  };
  ctx.lineJoin = 'round'; ctx.lineCap = 'round';
  ctx.strokeStyle = p.bg; ctx.lineWidth = 5; ctx.globalAlpha = 0.85; trace();
  ctx.strokeStyle = ink; ctx.lineWidth = 2; ctx.globalAlpha = 1; trace();
  if (gone >= 1) { ctx.beginPath(); ctx.arc(x, y, 3.5, 0, Math.PI * 2); ctx.fillStyle = p.bg; ctx.fill(); ctx.stroke(); }
  ctx.restore();
}

/** Which dot the pointer is on and since when, so its line runs once as the pointer comes to it. */
export class DotRun {
  #dots: PositionsDots | null = null;
  #i = -1;
  #since = 0;
  #seen = 0;
  /** How long the pointer has been on `hit`, at `now` (a frame each while it is on one; a dot come back to after a while starts again). */
  on(hit: DotHit, now: number): number {
    if (hit.dots !== this.#dots || hit.i !== this.#i || now - this.#seen > 2 * (RUN_WAIT_MS + RUN_MS)) { this.#dots = hit.dots; this.#i = hit.i; this.#since = now; }
    this.#seen = now;
    return now - this.#since;
  }
  off(): void { this.#dots = null; this.#i = -1; }
}
